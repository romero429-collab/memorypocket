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
  openRemindersFromDocument,
  postsFromDocument,
  rowsFromSchedule,
  shouldReadAloud,
  storiesFromDocument,
  type CoreDocument,
  type CoreMoney,
  type PocketFile,
} from "./bridgeLogic";
import {
  completeNativeReminders,
  copyConfirmedItems,
  deleteNativeCopies,
  listWritableCalendars,
} from "./calendars";
import type { DeviceCalendar } from "./calendarPlan";
import { loadDispatch } from "./loadCore";
import { cancelRecording, deleteFile, startRecording, stopRecording, takePhoto } from "./media";
import { cancelRecordingReminder, scheduleRecordingReminder, syncReminderNotifications } from "./notify";
import { recognizeCapture } from "./recognize";
import { DEFAULT_SETTINGS, sanitizeSettings } from "./settingsModel";
import { speakReminder } from "./speak";
import { loadPocketFile, savePocketFile } from "./storage";
import type { AppSettings, CheckDraft, FeedPost, OpenReminder, StoryReminder } from "./types";

const CHECK_NOTE =
  "Times use this device's time zone. Reading the photo or the recording happens on this device. You can edit the words. Nothing is saved until you tap Check.";

export type ScreenName = "home" | "check" | "settings" | "money";

function blankPocket(): PocketFile {
  return {
    cash_on_hand_cents: 0,
    document: emptyDocument(),
    selected_event_calendar_ids: [],
    selected_reminder_calendar_ids: [],
  };
}

export function usePocket() {
  const [ready, setReady] = useState(false);
  const [pocket, setPocket] = useState<PocketFile>(blankPocket());
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [money, setMoney] = useState<CoreMoney | null>(null);
  const [screen, setScreen] = useState<ScreenName>("home");
  const [draft, setDraft] = useState<CheckDraft | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const [eventCalendars, setEventCalendars] = useState<DeviceCalendar[]>([]);
  const [reminderCalendars, setReminderCalendars] = useState<DeviceCalendar[]>([]);
  const dispatchRef = useRef<((request: string) => string) | null>(null);
  const pocketRef = useRef(pocket);
  const settingsRef = useRef(settings);
  const zoneRef = useRef(deviceTimeZone());
  const draftRef = useRef<CheckDraft | null>(null);
  const textTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewTicket = useRef(0);
  const recognizeTicket = useRef(0);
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

  async function refreshCalendars() {
    const listed = await listWritableCalendars();
    setEventCalendars(listed.events);
    setReminderCalendars(listed.reminders);
    return listed;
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
            ...blankPocket(),
            document: saved.document ?? empty.document ?? emptyDocument(),
            selected_event_calendar_ids: stored.selected_event_calendar_ids,
            selected_reminder_calendar_ids: stored.selected_reminder_calendar_ids,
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
    note?: string;
    recognizing?: boolean;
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
      note: input.note ?? CHECK_NOTE,
      rows,
      localPath: input.localPath,
      keepOriginal: input.keepOriginal,
      createdAt: input.createdAt,
      capture: response.capture ?? null,
      schedule: response.schedule ?? null,
      error: response.ok ? null : response.error ?? "The core could not read this capture.",
      recognizing: input.recognizing === true,
    };
  }

  function openDraft(kind: "photo" | "audio", localPath: string | null) {
    const id = newId("cap");
    const createdAt = new Date().toISOString();
    const next = preview({
      id,
      kind,
      createdAt,
      text: "",
      localPath,
      keepOriginal: settingsRef.current.keepOriginals,
      note: "Reading this capture on this device. You can type while it works.",
      recognizing: true,
    });
    setDraft(next);
    setScreen("check");
    setBanner(null);
    const ticket = ++recognizeTicket.current;
    void recognizeCapture(kind, localPath).then((outcome) => {
      if (ticket !== recognizeTicket.current) return;
      const current = draftRef.current;
      if (!current || current.captureId !== id) return;
      const text = current.text.trim() ? current.text : outcome.text;
      const filled = preview({
        id: current.captureId,
        kind: current.kind,
        createdAt: current.createdAt,
        text,
        localPath: current.localPath,
        keepOriginal: current.keepOriginal,
        note: current.text.trim() ? current.note : outcome.note,
        recognizing: false,
      });
      setDraft(filled);
    });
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
    setDraft({ ...current, text, recognizing: false });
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
        note: latest.note,
        recognizing: false,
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
          note: current.note,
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
    const includedEvents = (response.document.events ?? []).filter((event) =>
      includeIds.includes(event.id),
    );
    const includedReminders = (response.document.reminders ?? []).filter((reminder) =>
      includeIds.includes(reminder.id),
    );
    const copied = await copyConfirmedItems({
      document: response.document,
      events: includedEvents,
      reminders: includedReminders,
      eventCalendarIds: pocketRef.current.selected_event_calendar_ids,
      reminderCalendarIds: pocketRef.current.selected_reminder_calendar_ids,
    });
    let document = response.document;
    if (copied.copies.length > 0) {
      const saved = dispatch({
        type: "core.request",
        version: "1",
        op: "calendar.copies.save",
        document,
        copies: copied.copies,
      });
      if (saved.ok && saved.document) document = saved.document;
    }
    await remember({ ...pocketRef.current, document }, settingsRef.current);
    if (copied.note) setBanner(copied.note);
    setDraft(null);
    setScreen("home");
  }

  async function leaveCheck() {
    const current = draftRef.current;
    recognizeTicket.current += 1;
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
    const copyNote = await deleteNativeCopies(response.calendar_copies ?? []);
    await deleteFile(capture?.local_path);
    if (selectedStoryId?.startsWith(id)) setSelectedStoryId(null);
    await remember(
      { ...pocketRef.current, document: response.document },
      settingsRef.current,
    );
    if (copyNote) setBanner(copyNote);
  }

  async function markReminderDone(id: string) {
    const response = dispatch({
      type: "core.request",
      version: "1",
      op: "reminder.done",
      document: pocketRef.current.document,
      id,
      done: true,
    });
    if (!response.ok || !response.document) {
      setBanner(response.error ?? "That reminder was not marked done.");
      return;
    }
    const copies = (pocketRef.current.document.calendar_copies ?? []).filter(
      (copy) => copy.item_id === id && copy.item_kind === "reminder",
    );
    await completeNativeReminders(copies);
    if (selectedStoryId === id) setSelectedStoryId(null);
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

  async function setSelectedCalendars(eventIds: string[], reminderIds: string[]) {
    await remember(
      {
        ...pocketRef.current,
        selected_event_calendar_ids: eventIds,
        selected_reminder_calendar_ids: reminderIds,
      },
      settingsRef.current,
    );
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
  const openReminders: OpenReminder[] = openRemindersFromDocument(pocket.document, zone);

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
    openReminders,
    selectedStoryId,
    selectStory,
    document: pocket.document as CoreDocument,
    cashOnHandCents: pocket.cash_on_hand_cents,
    selectedEventCalendarIds: pocket.selected_event_calendar_ids,
    selectedReminderCalendarIds: pocket.selected_reminder_calendar_ids,
    eventCalendars,
    reminderCalendars,
    refreshCalendars,
    setSelectedCalendars,
    onPhoto,
    onLatchAudio,
    onConfirmAudio,
    onDiscardAudio,
    onDraftText,
    commitCheck,
    leaveCheck,
    deletePost,
    markReminderDone,
    updateSettings,
    setCash,
    addIncome,
    deleteIncome,
  };
}
