import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  callCore,
  captureRequest,
  emptyDocument,
  instantiateWasm,
  parsePocket,
  planReminderNotifications,
  serializePocket,
} from "./bridgeLogic.ts";
import {
  calendarDeleteNote,
  calendarKind,
  planCalendarCopies,
  writableCalendars,
} from "./calendarPlan.ts";
import { manualEntryOutcome, normalizeRecognizeResult, noteForRecognition } from "./recognizeLogic.ts";

const wasmBytes = readFileSync(new URL("../assets/memorypocket_core.wasm", import.meta.url));

test("recognized speech fills text and a failed read keeps manual entry", () => {
  const heard = normalizeRecognizeResult("audio", {
    ok: true,
    text: "  Dentist next Tuesday at 3  ",
    reason: "ok",
  });
  assert.equal(heard.ok, true);
  assert.equal(heard.text, "Dentist next Tuesday at 3");
  assert.match(heard.note, /transcribed/);
  const failed = normalizeRecognizeResult("photo", { ok: false, text: "", reason: "denied" });
  assert.equal(failed.ok, false);
  assert.equal(failed.text, "");
  assert.match(failed.note, /Type the words/);
  assert.match(noteForRecognition("photo", { ok: false, reason: "unavailable" }), /cannot read/);
  assert.equal(manualEntryOutcome("audio").ok, false);
});

test("calendar copies skip retries and leave Android reminders local", () => {
  const calendars = writableCalendars([
    {
      id: "home",
      title: "Home",
      allowsModifications: true,
      sourceName: "iCloud",
      sourceType: "caldav",
    },
    {
      id: "readonly",
      title: "Holidays",
      allowsModifications: false,
      sourceName: "Google",
      sourceType: "caldav",
    },
  ]);
  assert.equal(calendars.length, 1);
  assert.equal(calendarKind(calendars[0]), "apple");
  assert.equal(
    calendarKind({
      id: "g",
      title: "Work",
      allowsModifications: true,
      sourceName: "Google",
      sourceType: "com.google",
      ownerAccount: "calendar",
    }),
    "google",
  );
  const first = planCalendarCopies({
    events: [{ id: "cap_event" }],
    reminders: [{ id: "cap_reminder" }],
    eventCalendarIds: ["home"],
    reminderCalendarIds: ["lists"],
    existing: [],
    platform: "ios",
  });
  assert.equal(first.length, 2);
  const retry = planCalendarCopies({
    events: [{ id: "cap_event" }],
    reminders: [{ id: "cap_reminder" }],
    eventCalendarIds: ["home"],
    reminderCalendarIds: ["lists"],
    existing: [
      {
        item_id: "cap_event",
        item_kind: "event",
        calendar_id: "home",
        native_id: "native_1",
      },
    ],
    platform: "ios",
  });
  assert.deepEqual(
    retry.map((item) => item.itemKind),
    ["reminder"],
  );
  const android = planCalendarCopies({
    events: [{ id: "cap_event" }],
    reminders: [{ id: "cap_reminder" }],
    eventCalendarIds: ["home"],
    reminderCalendarIds: ["lists"],
    existing: [],
    platform: "android",
  });
  assert.equal(android.length, 1);
  assert.equal(android[0].itemKind, "event");
  assert.match(calendarDeleteNote(1) ?? "", /calendar app/);
  assert.equal(calendarDeleteNote(0), null);
});

test("a done reminder is left out of the nudge plan", () => {
  const due = Date.parse("2026-12-22T23:00:00Z");
  const plan = planReminderNotifications({
    reminders: [{ id: "r1", title: "Dentist", dueAt: "2026-12-22T23:00:00Z", done: true }],
    intervalMinutes: 15,
    maxPerDay: 8,
    nowMs: due - 1_000,
    timeZone: "UTC",
  });
  assert.equal(plan.length, 0);
});

test("a 0.2.0 pocket file keeps captures and starts with no calendar copies", () => {
  const raw = JSON.stringify({
    cash_on_hand_cents: 42000,
    document: {
      schema_version: 2,
      captures: [
        {
          id: "cap_1",
          kind: "audio",
          created_at: "2026-12-15T20:00:00Z",
          text: "Dentist next Tuesday at 3",
          keep_original: true,
          items: [],
        },
      ],
      events: [],
      reminders: [
        {
          id: "cap_1_reminder",
          capture_id: "cap_1",
          title: "Dentist",
          due_at: "2026-12-22T23:00:00Z",
          read_aloud: false,
          done: false,
          confidence: 0.62,
        },
      ],
      bills: [],
      income: [],
      settings: emptyDocument().settings,
    },
  });
  const pocket = parsePocket(raw, null);
  assert.equal(pocket.cash_on_hand_cents, 42000);
  assert.equal(pocket.document.captures[0].text, "Dentist next Tuesday at 3");
  assert.equal(pocket.document.reminders[0].done, false);
  assert.deepEqual(pocket.document.calendar_copies, []);
  assert.deepEqual(pocket.selected_event_calendar_ids, []);
  const again = parsePocket(serializePocket(pocket), null);
  assert.equal(again.document.captures.length, 1);
});

test("marking a reminder done survives a reload of the core document", async () => {
  const dispatch = await instantiateWasm(wasmBytes);
  const preview = callCore(
    dispatch,
    captureRequest({
      document: emptyDocument(),
      id: "cap_dentist",
      kind: "audio",
      createdAt: "2026-12-15T12:00:00Z",
      text: "Dentist next Tuesday at 3",
      localPath: null,
      keepOriginal: true,
      timeZone: "UTC",
    }),
  );
  const reminderId = preview.schedule?.reminders[0]?.id;
  const committed = callCore(dispatch, {
    type: "core.request",
    version: "1",
    op: "schedule.commit",
    document: preview.document,
    capture: preview.capture,
    schedule: preview.schedule,
    include_ids: [reminderId],
  });
  const marked = callCore(dispatch, {
    type: "core.request",
    version: "1",
    op: "reminder.done",
    document: committed.document,
    id: reminderId,
  });
  assert.equal(marked.ok, true);
  assert.equal(marked.document?.reminders[0]?.done, true);
  const reloaded = parsePocket(
    serializePocket({
      cash_on_hand_cents: 0,
      document: marked.document!,
      selected_event_calendar_ids: [],
      selected_reminder_calendar_ids: [],
    }),
    null,
  );
  assert.equal(reloaded.document.reminders[0].done, true);
  const nudges = planReminderNotifications({
    reminders: reloaded.document.reminders.map((reminder) => ({
      id: reminder.id,
      title: reminder.title,
      dueAt: reminder.due_at,
      done: reminder.done,
    })),
    intervalMinutes: 15,
    maxPerDay: 8,
    nowMs: Date.parse("2026-12-22T14:00:00Z"),
    timeZone: "UTC",
  });
  assert.equal(nudges.length, 0);
});

test("recognized bill text still becomes amount, due date, and sender", async () => {
  const dispatch = await instantiateWasm(wasmBytes);
  const preview = callCore(
    dispatch,
    captureRequest({
      document: emptyDocument(),
      id: "cap_bill",
      kind: "photo",
      createdAt: "2026-12-15T12:00:00Z",
      text: "NORTH GRID\nAmount due $45.20\nDue date: Jan 5",
      localPath: "file:///pocket/bill.jpg",
      keepOriginal: true,
      timeZone: "UTC",
    }),
  );
  assert.equal(preview.ok, true);
  assert.equal(preview.schedule?.bills[0]?.amount_cents, 4520);
  assert.equal(preview.schedule?.bills[0]?.due_on, "2027-01-05");
  assert.equal(preview.schedule?.bills[0]?.payee, "NORTH GRID");
});
