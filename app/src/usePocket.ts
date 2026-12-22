import { useEffect, useRef, useState } from "react";

import {
  appSettingsFromCore,
  callCore,
  captureRequest,
  coreSettingsFromApp,
  deviceTimeZone,
  emptyDocument,
  localDay,
  moneyRequest,
  newId,
  postsFromDocument,
  rowsFromSchedule,
  shouldReadAloud,
  storiesFromDocument,
  type CoreDocument,
  type CoreMoney,
  type PocketFile,
} from "./bridgeLogic";
import { loadDispatch } from "./loadCore";
import { cancelRecording, deleteFile, startRecording, stopRecording, takePhoto } from "./media";
import { cancelRecordingReminder, scheduleRecordingReminder, syncReminderNotifications } from "./notify";
import { DEFAULT_SETTINGS, sanitizeSettings } from "./settingsModel";
import { speakReminder } from "./speak";
import { loadPocketFile, savePocketFile } from "./storage";
import type { AppSettings, CheckDraft, FeedPost, StoryReminder } from "./types";

const CHECK_NOTE =
  "Times use this device's time zone. Type the words from the photo or the sound. Reading them automatically comes later.";

export type ScreenName = "home" | "check" | "settings" | "money";

export function usePocket() {
  const [ready, setReady] = useState(false);
  const [pocket, setPocket] = useState<PocketFile>({
    cash_on_hand_cents: 0,
    document: emptyDocument(),
  });
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [money, setMoney] = useState<CoreMoney | null>(null);
  const [screen, setScreen] = useState<ScreenName>("home");
  const [draft, setDraft] = useState<CheckDraft | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const dispatchRef = useRef<((request: string) => string) | null>(null);
  const pocketRef = useRef(pocket);
  const settingsRef = useRef(settings);
  const zoneRef = useRef(deviceTimeZone());
  const draftRef = useRef<CheckDraft | null>(null);
  const textTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewTicket = useRef(0);
  pocketRef.current = pocket;
  settingsRef.current = settings;
  draftRef.current = draft;

  function dispatch(request: unknown) {
    const fn = dispatchRef.current;
    if (!fn) {
      return { type: "core.response", version: "1", ok: false, error: "The core is still loading." };
    }
    return callCore(fn, request);
  }

  async function remember(next: PocketFile, clean: AppSettings) {
    pocketRef.current = next;
    settingsRef.current = clean;
    setPocket(next);
    setSettings(clean);
    await savePocketFile(next, clean);
    const today = localDay(new Date(), zoneRef.current);
    const planned = dispatch(moneyRequest(next, today));
    if (planned.ok && planned.money) setMoney(planned.money);
    await syncReminderNotifications(next.document, clean, zoneRef.current);
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const loaded = await loadDispatch();
        const stored = await loadPocketFile();
        if (!active) return;
        dispatchRef.current = loaded;
        const clean = sanitizeSettings(appSettingsFromCore(stored.document.settings));
        stored.document.settings = coreSettingsFromApp(clean);
        const today = localDay(new Date(), zoneRef.current);
        const probed = callCore(loaded, moneyRequest(stored, today));
        let next = stored;
        let note: string | null = null;
        if (!probed.ok || !probed.document) {
          const empty = callCore(loaded, { type: "core.request", version: "1", op: "store.empty" });
          const saved = callCore(loaded, {
            type: "core.request",
            version: "1",
            op: "settings.save",
            document: empty.document ?? emptyDocument(),
            settings: coreSettingsFromApp(clean),
          });
          next = {
            cash_on_hand_cents: 0,
            document: saved.document ?? empty.document ?? emptyDocument(),
          };
          note = "The saved pocket could not be read. Settings were kept and the feed starts empty.";
        } else {
          next = { ...stored, document: probed.document };
        }
        if (!active) return;
        setBanner(note);
        await remember(next, clean);
        if (probed.ok && probed.money) setMoney(probed.money);
      } catch {
        if (active) setBanner("The on-device core did not load. Check your connection and open the app again.");
      } finally {
        if (active) setReady(true);
      }
    })();
    return () => {
      active = false;
      if (textTimer.current) clearTimeout(textTimer.current);
    };
  }, []);

  function preview(input: {
    id: string;
    kind: "photo" | "audio";
    createdAt: string;
    text: string;
    localPath: string | null;
    keepOriginal: boolean;
  }): CheckDraft {
    const response = dispatch(
      captureRequest({
        document: pocketRef.current.document,
        id: input.id,
        kind: input.kind,
        createdAt: input.createdAt,
        text: input.text,
        localPath: input.localPath,
        keepOriginal: input.keepOriginal,
        timeZone: zoneRef.current,
      }),
    );
    const previous = draftRef.current?.captureId === input.id ? draftRef.current.rows : [];
    const rows = rowsFromSchedule(response.schedule, zoneRef.current).map((row) => {
      const prior = previous.find((item) => item.id === row.id);
      return prior ? { ...row, selected: prior.selected } : row;
    });
    return {
      captureId: input.id,
      kind: input.kind,
      text: input.text,
      note: CHECK_NOTE,
      rows,
      localPath: input.localPath,
      keepOriginal: input.keepOriginal,
      createdAt: input.createdAt,
      capture: response.capture ?? null,
      schedule: response.schedule ?? null,
      error: response.ok ? null : response.error ?? "The core could not read this capture.",
    };
  }

  function openDraft(kind: "photo" | "audio", localPath: string | null) {
    const next = preview({
      id: newId("cap"),
      kind,
      createdAt: new Date().toISOString(),
      text: "",
      localPath,
      keepOriginal: settingsRef.current.keepOriginals,
    });
    setDraft(next);
    setScreen("check");
    setBanner(null);
  }

  async function onPhoto() {
    const taken = await takePhoto();
    if (!taken.ok) {
      if (!taken.cancelled && taken.message) setBanner(taken.message);
      return;
    }
    openDraft("photo", taken.uri);
  }

  async function onLatchAudio() {
    const startedAt = Date.now();
    const started = await startRecording();
    if (!started.ok) setBanner(started.message);
    if (started.ok) await scheduleRecordingReminder(startedAt);
  }

  async function onConfirmAudio() {
    const uri = await stopRecording();
    await cancelRecordingReminder();
    openDraft("audio", uri);
  }

  async function onDiscardAudio() {
    await cancelRecording();
    await cancelRecordingReminder();
    setBanner(null);
  }

  function onDraftText(text: string) {
    const current = draftRef.current;
    if (!current) return;
    setDraft({ ...current, text });
    if (textTimer.current) clearTimeout(textTimer.current);
    textTimer.current = setTimeout(() => {
      const latest = draftRef.current;
      if (!latest) return;
      const ticket = ++previewTicket.current;
      const next = preview({
        id: latest.captureId,
        kind: latest.kind,
        createdAt: latest.createdAt,
        text,
        localPath: latest.localPath,
        keepOriginal: latest.keepOriginal,
      });
      if (ticket !== previewTicket.current) return;
      setDraft(next);
    }, 250);
  }

  async function commitCheck() {
    let current = draftRef.current;
    if (textTimer.current) {
      clearTimeout(textTimer.current);
      textTimer.current = null;
      if (current) {
        current = preview({
          id: current.captureId,
          kind: current.kind,
          createdAt: current.createdAt,
          text: current.text,
          localPath: current.localPath,
          keepOriginal: current.keepOriginal,
        });
        draftRef.current = current;
        setDraft(current);
      }
    }
    if (!current || !current.capture || !current.schedule) return;
    const includeIds = current.rows.filter((row) => row.selected).map((row) => row.id);
    const response = dispatch({
      type: "core.request",
      version: "1",
      op: "schedule.commit",
      document: pocketRef.current.document,
      capture: current.capture,
      schedule: current.schedule,
      include_ids: includeIds,
    });
    if (!response.ok || !response.document) {
      setDraft({ ...current, error: response.error ?? "This capture was not saved." });
      return;
    }
    if (!current.keepOriginal) await deleteFile(current.localPath);
    await remember(
      { ...pocketRef.current, document: response.document },
      settingsRef.current,
    );
    setDraft(null);
    setScreen("home");
  }

  async function leaveCheck() {
    const current = draftRef.current;
    if (textTimer.current) clearTimeout(textTimer.current);
    if (current?.localPath) await deleteFile(current.localPath);
    setDraft(null);
    setScreen("home");
  }

  async function deletePost(id: string) {
    const capture = pocketRef.current.document.captures.find((item) => item.id === id);
    const response = dispatch({
      type: "core.request",
      version: "1",
      op: "capture.delete",
      document: pocketRef.current.document,
      id,
    });
    if (!response.ok || !response.document) {
      setBanner(response.error ?? "That capture was not deleted.");
      return;
    }
    await deleteFile(capture?.local_path);
    if (selectedStoryId?.startsWith(id)) setSelectedStoryId(null);
    await remember(
      { ...pocketRef.current, document: response.document },
      settingsRef.current,
    );
  }

  async function updateSettings(next: AppSettings) {
    const clean = sanitizeSettings(next);
    const response = dispatch({
      type: "core.request",
      version: "1",
      op: "settings.save",
      document: pocketRef.current.document,
      settings: coreSettingsFromApp(clean),
    });
    if (!response.ok || !response.document) {
      setBanner(response.error ?? "Those settings were not saved.");
      return;
    }
    await remember({ ...pocketRef.current, document: response.document }, clean);
  }

  async function setCash(cents: number) {
    await remember({ ...pocketRef.current, cash_on_hand_cents: cents }, settingsRef.current);
  }

  async function addIncome(entry: { label: string; amountCents: number; expectedOn: string }) {
    const response = dispatch({
      type: "core.request",
      version: "1",
      op: "income.upsert",
      document: pocketRef.current.document,
      income: {
        id: newId("inc"),
        label: entry.label,
        amount_cents: entry.amountCents,
        expected_on: entry.expectedOn,
        recurring: false,
      },
    });
    if (!response.ok || !response.document) {
      setBanner(response.error ?? "That income was not saved.");
      return;
    }
    await remember(
      { ...pocketRef.current, document: response.document },
      settingsRef.current,
    );
  }

  async function deleteIncome(id: string) {
    const response = dispatch({
      type: "core.request",
      version: "1",
      op: "income.delete",
      document: pocketRef.current.document,
      id,
    });
    if (!response.ok || !response.document) {
      setBanner(response.error ?? "That income was not removed.");
      return;
    }
    await remember(
      { ...pocketRef.current, document: response.document },
      settingsRef.current,
    );
  }

  const now = new Date();
  const zone = zoneRef.current;
  const today = localDay(now, zone);
  const posts: FeedPost[] = postsFromDocument(pocket.document, zone, now);
  const stories: StoryReminder[] = storiesFromDocument(pocket.document, zone, today);

  function selectStory(id: string) {
    setSelectedStoryId(id);
    const story = stories.find((item) => item.id === id);
    if (story && shouldReadAloud(settingsRef.current.readRemindersAloud)) {
      speakReminder(story.title, story.timeLabel);
    }
  }

  return {
    ready,
    settings,
    money,
    screen,
    setScreen,
    draft,
    setDraft,
    banner,
    posts,
    stories,
    selectedStoryId,
    selectStory,
    document: pocket.document as CoreDocument,
    cashOnHandCents: pocket.cash_on_hand_cents,
    onPhoto,
    onLatchAudio,
    onConfirmAudio,
    onDiscardAudio,
    onDraftText,
    commitCheck,
    leaveCheck,
    deletePost,
    updateSettings,
    setCash,
    addIncome,
    deleteIncome,
  };
}
