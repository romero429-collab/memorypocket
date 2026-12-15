import assert from "node:assert/strict";
import { test } from "node:test";

import {
  HOLD_STILL_MS,
  RECORDING_NUDGE_MS,
  dialHighlight,
  formatTimer,
  initialCaptureState,
  reduceCapture,
} from "./gestures.ts";
import { exampleCycle, planMoney } from "./money.ts";
import { sanitizeSettings, stepInterval } from "./settingsModel.ts";

test("worked example safe to spend is $475", () => {
  const snapshot = exampleCycle(10_000);
  assert.equal(snapshot.horizon, "2026-12-18");
  assert.equal(snapshot.expectedIncomeCents, 80_000);
  assert.equal(snapshot.billsDueCents, 64_500);
  assert.equal(snapshot.safeToSpendCents, 47_500);
});

test("a larger cushion lowers safe to spend by the same amount", () => {
  assert.equal(exampleCycle(20_000).safeToSpendCents, 37_500);
});

test("no payday mode counts bills inside 30 days", () => {
  const snapshot = planMoney({
    today: "2026-12-15",
    cashOnHandCents: 42_000,
    bills: [
      { amountCents: 60_000, on: "2026-12-16" },
      { amountCents: 4_500, on: "2026-12-18" },
      { amountCents: 12_000, on: "2026-12-28" },
    ],
    income: [{ amountCents: 80_000, on: "2026-12-18" }],
    paydayMode: "none",
    paydayWeekday: null,
    paydayAmountCents: null,
    cushionCents: 10_000,
  });
  assert.equal(snapshot.horizon, "2027-01-14");
  assert.equal(snapshot.billsDueCents, 76_500);
  assert.equal(snapshot.safeToSpendCents, 35_500);
});

test("a shortfall stays negative", () => {
  const snapshot = planMoney({
    today: "2026-12-15",
    cashOnHandCents: 0,
    bills: [{ amountCents: 20_000, on: "2026-12-16" }],
    income: [],
    paydayMode: "none",
    paydayWeekday: null,
    paydayAmountCents: null,
    cushionCents: 10_000,
  });
  assert.equal(snapshot.safeToSpendCents, -30_000);
});

test("tap takes a photo", () => {
  let state = initialCaptureState();
  state = reduceCapture(state, { type: "press" }, false).state;
  state = reduceCapture(
    state,
    { type: "tick", heldMs: 120, recordingMs: 0 },
    false,
  ).state;
  const released = reduceCapture(state, { type: "release" }, false);
  assert.deepEqual(released.effects, [{ type: "capture_photo" }]);
  assert.equal(released.state.phase, "idle");
});

test("holding still for half a second latches sound and release keeps it", () => {
  let state = initialCaptureState();
  state = reduceCapture(state, { type: "press" }, false).state;
  const latched = reduceCapture(
    state,
    { type: "tick", heldMs: HOLD_STILL_MS, recordingMs: 0 },
    false,
  );
  assert.equal(latched.state.phase, "latched");
  assert.ok(latched.effects.some((effect) => effect.type === "latch_audio"));
  const released = reduceCapture(latched.state, { type: "release" }, false);
  assert.equal(released.state.phase, "latched");
  assert.deepEqual(released.effects, []);
});

test("slide down latches sound and slide up is coming soon", () => {
  const down = reduceCapture(
    { ...initialCaptureState(), phase: "pressing" },
    { type: "move", dx: 0, dy: 80 },
    false,
  );
  assert.equal(down.state.phase, "latched");
  assert.equal(down.state.arm, "audio");
  const up = reduceCapture(
    { ...initialCaptureState(), phase: "pressing" },
    { type: "move", dx: 0, dy: -80 },
    false,
  );
  assert.equal(up.state.phase, "coming_soon");
  assert.ok(up.effects.some((effect) => effect.type === "show_coming_soon"));
});

test("slide direction swap flips the sides", () => {
  const up = reduceCapture(
    { ...initialCaptureState(), phase: "pressing" },
    { type: "move", dx: 0, dy: -90 },
    true,
  );
  assert.equal(up.state.phase, "latched");
  const down = reduceCapture(
    { ...initialCaptureState(), phase: "pressing" },
    { type: "move", dx: 0, dy: 90 },
    true,
  );
  assert.equal(down.state.phase, "coming_soon");
});

test("a sideways drag does not pick a mode", () => {
  const moved = reduceCapture(
    { ...initialCaptureState(), phase: "pressing" },
    { type: "move", dx: 90, dy: 20 },
    false,
  );
  assert.equal(moved.state.phase, "pressing");
  assert.equal(moved.state.arm, "none");
});

test("confirm ends a latched recording and cancel drops it", () => {
  const latched = {
    ...initialCaptureState(),
    phase: "latched" as const,
    arm: "audio" as const,
  };
  const confirmed = reduceCapture(latched, { type: "confirm" }, false);
  assert.deepEqual(confirmed.effects, [{ type: "finish" }]);
  const cancelled = reduceCapture(latched, { type: "cancel" }, false);
  assert.deepEqual(cancelled.effects, [{ type: "discard" }]);
  assert.equal(cancelled.state.phase, "idle");
});

test("the 30 minute reminder fires once", () => {
  const latched = { ...initialCaptureState(), phase: "latched" as const };
  const first = reduceCapture(
    latched,
    { type: "tick", heldMs: 0, recordingMs: RECORDING_NUDGE_MS },
    false,
  );
  assert.deepEqual(first.effects, [{ type: "recording_nudge" }]);
  assert.equal(first.state.nudged, true);
  const second = reduceCapture(
    first.state,
    { type: "tick", heldMs: 0, recordingMs: RECORDING_NUDGE_MS + 1000 },
    false,
  );
  assert.deepEqual(second.effects, []);
});

test("timer format and dial highlight", () => {
  assert.equal(formatTimer(0), "00:00");
  assert.equal(formatTimer(65_000), "01:05");
  assert.equal(formatTimer(3_600_000), "01:00:00");
  assert.equal(
    dialHighlight({ ...initialCaptureState(), phase: "latched" }),
    "audio",
  );
});

test("settings fall back to defaults and keep coming-later switches off", () => {
  const clean = sanitizeSettings({
    nudgeIntervalMinutes: 4,
    maxNudgesPerDay: 0,
    overdraftCushionCents: 9_000_000,
    videoEnabled: true,
    localAiFallback: true,
    keepOriginals: false,
    paydayMode: "regular",
  });
  assert.equal(clean.nudgeIntervalMinutes, 15);
  assert.equal(clean.maxNudgesPerDay, 0);
  assert.equal(clean.overdraftCushionCents, 500_000);
  assert.equal(clean.videoEnabled, false);
  assert.equal(clean.localAiFallback, false);
  assert.equal(clean.keepOriginals, false);
  assert.equal(clean.paydayMode, "regular");
  assert.equal(clean.paydayWeekday, "friday");
  assert.equal(clean.paydayAmountCents, 0);
  assert.equal(stepInterval(15, 1), 30);
  assert.equal(stepInterval(5, -1), 5);
});
