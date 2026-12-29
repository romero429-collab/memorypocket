import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  appSettingsFromCore,
  bindCore,
  callCore,
  captureRequest,
  coreSettingsFromApp,
  dollarsToCents,
  emptyDocument,
  formatCents,
  instantiateWasm,
  localDay,
  offsetMinutes,
  parsePocket,
  planRecordingNotification,
  planReminderNotifications,
  reminderSpeech,
  rowsFromSchedule,
  serializePocket,
  shouldReadAloud,
  type CoreDocument,
  type CoreSchedule,
} from "./bridgeLogic.ts";
import { sanitizeSettings } from "./settingsModel.ts";
import type { AppSettings } from "./types.ts";

const wasmBytes = readFileSync(new URL("../assets/memorypocket_core.wasm", import.meta.url));
const fallbackSource = readFileSync(new URL("../assets/coreFallback.txt", import.meta.url), "utf8");

function fallbackDispatch(): (request: string) => string {
  const instantiate = new Function(`${fallbackSource}\nreturn instantiate;`)() as (info: Record<string, unknown>) => {
    memory: { buffer: ArrayBuffer };
    mp_begin: (len: number) => number;
    mp_dispatch: (len: number) => number;
  };
  return bindCore(instantiate({}));
}

function sampleSettings(partial: Partial<AppSettings> = {}): AppSettings {
  return sanitizeSettings({ ...partial });
}

test("December in Los Angeles is UTC-8 and July is UTC-7", () => {
  const winter = new Date("2026-12-15T20:00:00Z");
  const summer = new Date("2026-07-15T19:00:00Z");
  assert.equal(offsetMinutes(winter, "America/Los_Angeles"), -480);
  assert.equal(localDay(winter, "America/Los_Angeles"), "2026-12-15");
  assert.equal(offsetMinutes(summer, "America/Los_Angeles"), -420);
  assert.equal(localDay(summer, "America/Los_Angeles"), "2026-07-15");
});

test("a late UTC clock is still the previous day in Los Angeles", () => {
  const now = new Date("2026-12-16T07:30:00Z");
  assert.equal(localDay(now, "America/Los_Angeles"), "2026-12-15");
  assert.equal(offsetMinutes(now, "America/Los_Angeles"), -480);
});

test("settings map both ways and keep coming-later switches off", () => {
  const app = sampleSettings({
    nudgeIntervalMinutes: 30,
    maxNudgesPerDay: 2,
    readRemindersAloud: true,
    paydayMode: "regular",
    paydayWeekday: "friday",
    paydayAmountCents: 80_000,
    calendarTargets: ["apple", "google"],
  });
  const core = coreSettingsFromApp(app);
  assert.equal(core.nudge_interval_minutes, 30);
  assert.equal(core.read_reminders_aloud, true);
  assert.equal(core.payday_weekday, "friday");
  assert.equal(core.local_ai_fallback, false);
  assert.equal(core.video_enabled, false);
  const back = sanitizeSettings(appSettingsFromCore(core));
  assert.equal(back.nudgeIntervalMinutes, 30);
  assert.equal(back.readRemindersAloud, true);
  assert.deepEqual(back.calendarTargets, ["apple", "google"]);
});

test("the pocket file keeps captures, items, events, reminders, bills, income, and settings", () => {
  const document: CoreDocument = {
    ...emptyDocument(),
    captures: [
      {
        id: "cap_1",
        kind: "photo",
        created_at: "2026-12-15T20:00:00Z",
        text: "NORTH GRID",
        local_path: "file:///pocket/bill.jpg",
        keep_original: true,
        items: [
          {
            id: "cap_1_item_000",
            kind: "sender",
            raw_text: "NORTH GRID",
            normalized: "NORTH GRID",
            confidence: 0.64,
          },
        ],
      },
    ],
    events: [],
    reminders: [
      {
        id: "cap_1_reminder",
        capture_id: "cap_1",
        title: "NORTH GRID",
        due_at: "2026-12-22T17:00:00Z",
        read_aloud: true,
        done: false,
        confidence: 0.7,
      },
    ],
    bills: [
      {
        id: "cap_1_bill",
        capture_id: "cap_1",
        payee: "NORTH GRID",
        amount_cents: 4520,
        due_on: "2027-01-05",
        paid: false,
        confidence: 0.87,
      },
    ],
    income: [
      {
        id: "inc_side",
        label: "Side work",
        amount_cents: 15_000,
        expected_on: "2026-12-20",
        recurring: false,
      },
    ],
    settings: coreSettingsFromApp(sampleSettings({ readRemindersAloud: true })),
    calendar_copies: [],
  };
  const again = parsePocket(
    serializePocket({
      cash_on_hand_cents: 42_000,
      document,
      selected_event_calendar_ids: [],
      selected_reminder_calendar_ids: [],
    }),
    null,
  );
  assert.equal(again.cash_on_hand_cents, 42_000);
  assert.equal(again.document.captures[0].items[0].raw_text, "NORTH GRID");
  assert.equal(again.document.reminders[0].read_aloud, true);
  assert.equal(again.document.bills[0].amount_cents, 4520);
  assert.equal(again.document.income[0].label, "Side work");
  assert.equal(again.document.settings.read_reminders_aloud, true);
  assert.equal(again.document.events.length, 0);
});

test("a broken pocket file falls back and still reads legacy settings", () => {
  const pocket = parsePocket("{", { nudgeIntervalMinutes: 45, readRemindersAloud: true });
  assert.equal(pocket.document.captures.length, 0);
  assert.equal(pocket.document.settings.nudge_interval_minutes, 45);
  assert.equal(pocket.document.settings.read_reminders_aloud, true);
  assert.equal(pocket.cash_on_hand_cents, 0);
});

test("nudge times follow the interval and cap, and skip the past", () => {
  const due = Date.parse("2026-12-22T23:00:00Z");
  const plan = planReminderNotifications({
    reminders: [{ id: "r1", title: "Dentist", dueAt: "2026-12-22T23:00:00Z", done: false }],
    intervalMinutes: 15,
    maxPerDay: 8,
    nowMs: due - 1_000,
    timeZone: "UTC",
  });
  assert.equal(plan.length, 8);
  assert.equal(plan[0].atMs, due);
  assert.equal(plan[1].atMs, due + 15 * 60_000);
  assert.equal(plan[7].atMs, due + 15 * 7 * 60_000);
  assert.equal(plan[0].id, "mp-nudge-r1-0");
  assert.equal(plan[0].title, "Dentist");

  const later = planReminderNotifications({
    reminders: [{ id: "r1", title: "Dentist", dueAt: "2026-12-22T23:00:00Z", done: false }],
    intervalMinutes: 15,
    maxPerDay: 8,
    nowMs: due + 20 * 60_000,
    timeZone: "UTC",
  });
  assert.equal(later[0].atMs, due + 30 * 60_000);
  assert.equal(
    planReminderNotifications({
      reminders: [{ id: "r1", title: "Dentist", dueAt: "2026-12-22T23:00:00Z", done: true }],
      intervalMinutes: 15,
      maxPerDay: 8,
      nowMs: due - 1_000,
      timeZone: "UTC",
    }).length,
    0,
  );
  assert.equal(
    planReminderNotifications({
      reminders: [{ id: "r1", title: "Dentist", dueAt: "2026-12-22T23:00:00Z", done: false }],
      intervalMinutes: 15,
      maxPerDay: 0,
      nowMs: due - 1_000,
      timeZone: "UTC",
    }).length,
    0,
  );
});

test("the recording reminder is 30 minutes after the start", () => {
  const started = 1_000_000;
  const planned = planRecordingNotification(started, started);
  assert.equal(planned?.atMs, started + 30 * 60 * 1000);
  assert.equal(planned?.id, "mp-recording-30m");
  assert.match(planned?.body ?? "", /30 minutes/);
  assert.equal(planRecordingNotification(started, started + 30 * 60 * 1000), null);
});

test("read aloud builds a spoken line only when the setting is on", () => {
  assert.equal(shouldReadAloud(true), true);
  assert.equal(shouldReadAloud(false), false);
  assert.equal(reminderSpeech("Dentist", "3:00 PM"), "Dentist. 3:00 PM.");
  assert.equal(reminderSpeech("  ", ""), "Reminder.");
});

test("dollar text becomes cents", () => {
  assert.equal(dollarsToCents("$1,234.50"), 123_450);
  assert.equal(dollarsToCents("12"), 1_200);
  assert.equal(dollarsToCents("nope"), null);
  assert.equal(formatCents(4520), "$45.20");
});

test("wasm and the JS fallback return the same dentist schedule", async () => {
  const wasm = await instantiateWasm(wasmBytes);
  const js = fallbackDispatch();
  const request = captureRequest({
    document: emptyDocument(),
    id: "cap_dentist",
    kind: "audio",
    createdAt: "2026-12-15T12:00:00Z",
    text: "Dentist next Tuesday at 3",
    localPath: null,
    keepOriginal: true,
    timeZone: "UTC",
  });
  assert.equal(request.utc_offset_minutes, 0);
  const wasmResponse = callCore(wasm, request);
  const jsResponse = callCore(js, request);
  assert.equal(wasmResponse.ok, true);
  assert.equal(wasmResponse.extraction?.type, "extraction.result");
  assert.equal(wasmResponse.schedule?.type, "schedule.create");
  assert.equal(wasmResponse.schedule?.events[0]?.starts_at, "2026-12-22T15:00:00Z");
  assert.equal(JSON.stringify(jsResponse), JSON.stringify(wasmResponse));
});

test("the device offset moves 3pm off UTC and commit keeps the chosen rows", async () => {
  const dispatch = await instantiateWasm(wasmBytes);
  const losAngeles = captureRequest({
    document: emptyDocument(),
    id: "cap_dentist",
    kind: "audio",
    createdAt: "2026-12-15T20:00:00Z",
    text: "Dentist next Tuesday at 3",
    localPath: "file:///pocket/note.m4a",
    keepOriginal: true,
    timeZone: "America/Los_Angeles",
  });
  assert.equal(losAngeles.utc_offset_minutes, -480);
  const preview = callCore(dispatch, losAngeles);
  assert.equal(preview.schedule?.events[0]?.starts_at, "2026-12-22T23:00:00Z");
  assert.equal(preview.schedule?.reminders[0]?.due_at, "2026-12-22T23:00:00Z");
  const rows = rowsFromSchedule(preview.schedule as CoreSchedule, "America/Los_Angeles");
  assert.equal(rows.length, 2);
  assert.match(rows[0].detail, /3:00/);
  const committed = callCore(dispatch, {
    type: "core.request",
    version: "1",
    op: "schedule.commit",
    document: preview.document,
    capture: preview.capture,
    schedule: preview.schedule,
    include_ids: [preview.schedule?.reminders[0]?.id],
  });
  assert.equal(committed.document?.captures.length, 1);
  assert.equal(committed.document?.events.length, 0);
  assert.equal(committed.document?.reminders.length, 1);
  assert.equal(committed.document?.captures[0]?.items.length, preview.extraction?.items.length);
  const nudges = callCore(dispatch, {
    type: "core.request",
    version: "1",
    op: "nudges.plan",
    document: committed.document,
    due_at: "2026-12-22T23:00:00Z",
  });
  assert.equal(nudges.nudges?.length, 8);
  assert.equal(nudges.nudges?.[1], "2026-12-22T23:15:00Z");
});
