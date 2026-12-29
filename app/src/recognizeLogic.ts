export type RecognizeReason =
  | "ok"
  | "empty"
  | "unavailable"
  | "denied"
  | "failed"
  | "missing";

export interface RecognizeOutcome {
  ok: boolean;
  text: string;
  reason: RecognizeReason;
  note: string;
}

const REASONS: RecognizeReason[] = [
  "ok",
  "empty",
  "unavailable",
  "denied",
  "failed",
  "missing",
];

export function noteForRecognition(
  kind: "photo" | "audio",
  outcome: Pick<RecognizeOutcome, "ok" | "reason">,
): string {
  if (outcome.ok) {
    return kind === "photo"
      ? "These words were read from the photo on this device. Edit them if something is wrong. Nothing is saved until you tap Check."
      : "These words were transcribed from the recording on this device. Edit them if something is wrong. Nothing is saved until you tap Check.";
  }
  if (outcome.reason === "denied") {
    return "Recognition permission is off. The capture is still here. Type the words, then tap Check.";
  }
  if (outcome.reason === "unavailable" || outcome.reason === "missing") {
    return "This build cannot read the capture automatically. The capture is still here. Type the words, then tap Check.";
  }
  if (outcome.reason === "empty") {
    return "No words were found in this capture. Type them if you want the rules to run, then tap Check.";
  }
  return "This device could not read the capture. The capture is still here. Type the words, then tap Check.";
}

export function normalizeRecognizeResult(
  kind: "photo" | "audio",
  raw: unknown,
): RecognizeOutcome {
  const record = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const text = typeof record.text === "string" ? record.text.trim() : "";
  const reason = REASONS.includes(record.reason as RecognizeReason)
    ? (record.reason as RecognizeReason)
    : text
      ? "ok"
      : "failed";
  const ok = record.ok === true && text.length > 0;
  const outcome: Pick<RecognizeOutcome, "ok" | "text" | "reason"> = {
    ok,
    text: ok ? text : "",
    reason: ok ? "ok" : reason === "ok" ? "empty" : reason,
  };
  return { ...outcome, note: noteForRecognition(kind, outcome) };
}

export function manualEntryOutcome(kind: "photo" | "audio"): RecognizeOutcome {
  return normalizeRecognizeResult(kind, { ok: false, text: "", reason: "unavailable" });
}
