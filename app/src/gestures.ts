export const HOLD_STILL_MS = 500;
export const SLIDE_THRESHOLD_PX = 48;
export const TAP_SLOP_PX = 16;
export const RECORDING_NUDGE_MS = 30 * 60 * 1000;

export type Arm = "none" | "audio" | "video";
export type DialMode = "none" | "photo" | "audio" | "video";

export interface CaptureState {
  phase: "idle" | "pressing" | "latched" | "coming_soon";
  arm: Arm;
  dx: number;
  dy: number;
  heldMs: number;
  recordingMs: number;
  nudged: boolean;
}

export type CaptureEffect =
  | { type: "haptic" }
  | { type: "latch_audio" }
  | { type: "show_coming_soon" }
  | { type: "capture_photo" }
  | { type: "finish" }
  | { type: "discard" }
  | { type: "recording_nudge" };

export type CaptureEvent =
  | { type: "press" }
  | { type: "move"; dx: number; dy: number }
  | { type: "tick"; heldMs: number; recordingMs: number }
  | { type: "release" }
  | { type: "confirm" }
  | { type: "cancel" };

export function initialCaptureState(): CaptureState {
  return {
    phase: "idle",
    arm: "none",
    dx: 0,
    dy: 0,
    heldMs: 0,
    recordingMs: 0,
    nudged: false,
  };
}

export function armForDelta(dx: number, dy: number, swapped: boolean): Arm {
  if (Math.abs(dy) < SLIDE_THRESHOLD_PX) return "none";
  if (Math.abs(dy) <= Math.abs(dx)) return "none";
  const upward = dy < 0;
  const upIsVideo = !swapped;
  if (upward) return upIsVideo ? "video" : "audio";
  return upIsVideo ? "audio" : "video";
}

export function reduceCapture(
  state: CaptureState,
  event: CaptureEvent,
  swapped: boolean,
): { state: CaptureState; effects: CaptureEffect[] } {
  const effects: CaptureEffect[] = [];
  switch (event.type) {
    case "press":
      if (state.phase === "latched" || state.phase === "coming_soon") {
        return { state, effects };
      }
      return { state: { ...initialCaptureState(), phase: "pressing" }, effects };
    case "move": {
      if (state.phase !== "pressing") {
        return { state: { ...state, dx: event.dx, dy: event.dy }, effects };
      }
      const arm = armForDelta(event.dx, event.dy, swapped);
      const next = { ...state, dx: event.dx, dy: event.dy, arm };
      if (arm !== "none" && arm !== state.arm) {
        effects.push({ type: "haptic" });
      }
      if (arm === "audio") {
        effects.push({ type: "latch_audio" });
        return { state: { ...next, phase: "latched", recordingMs: 0 }, effects };
      }
      if (arm === "video") {
        effects.push({ type: "show_coming_soon" });
        return { state: { ...next, phase: "coming_soon" }, effects };
      }
      return { state: next, effects };
    }
    case "tick": {
      if (state.phase === "pressing") {
        const next = { ...state, heldMs: event.heldMs };
        if (event.heldMs >= HOLD_STILL_MS && state.arm === "none") {
          effects.push({ type: "haptic" }, { type: "latch_audio" });
          return { state: { ...next, phase: "latched", recordingMs: 0 }, effects };
        }
        return { state: next, effects };
      }
      if (state.phase === "latched") {
        const next = { ...state, recordingMs: event.recordingMs };
        if (!state.nudged && event.recordingMs >= RECORDING_NUDGE_MS) {
          effects.push({ type: "recording_nudge" });
          return { state: { ...next, nudged: true }, effects };
        }
        return { state: next, effects };
      }
      return { state, effects };
    }
    case "release": {
      if (state.phase === "latched") return { state, effects };
      if (state.phase === "coming_soon") {
        return { state: initialCaptureState(), effects };
      }
      if (state.phase !== "pressing") return { state, effects };
      if (state.heldMs >= HOLD_STILL_MS && state.arm === "none") {
        effects.push({ type: "haptic" }, { type: "latch_audio" });
        return { state: { ...state, phase: "latched", recordingMs: 0 }, effects };
      }
      const withinSlop =
        Math.abs(state.dx) < TAP_SLOP_PX && Math.abs(state.dy) < TAP_SLOP_PX;
      if (state.heldMs < HOLD_STILL_MS && withinSlop) {
        effects.push({ type: "capture_photo" });
      }
      return { state: initialCaptureState(), effects };
    }
    case "confirm":
      if (state.phase !== "latched") return { state, effects };
      effects.push({ type: "finish" });
      return { state: initialCaptureState(), effects };
    case "cancel":
      if (state.phase === "idle") return { state, effects };
      effects.push({ type: "discard" });
      return { state: initialCaptureState(), effects };
    default:
      return { state, effects };
  }
}

export function dialHighlight(state: CaptureState): DialMode {
  if (state.phase === "latched") return "audio";
  if (state.phase === "coming_soon") return "video";
  if (state.phase === "pressing") return state.arm === "none" ? "photo" : state.arm;
  return "none";
}

export function formatTimer(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (value: number) => value.toString().padStart(2, "0");
  if (hours > 0) return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}
