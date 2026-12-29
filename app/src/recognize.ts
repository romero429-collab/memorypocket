import { Platform } from "react-native";

import { getPocketRecognize } from "../modules/pocket-recognize";
import {
  manualEntryOutcome,
  normalizeRecognizeResult,
  type RecognizeOutcome,
} from "./recognizeLogic";

export async function recognizeCapture(
  kind: "photo" | "audio",
  uri: string | null,
): Promise<RecognizeOutcome> {
  if (!uri) {
    return normalizeRecognizeResult(kind, { ok: false, text: "", reason: "missing" });
  }
  if (Platform.OS === "web") {
    return manualEntryOutcome(kind);
  }
  const native = getPocketRecognize();
  if (!native) {
    return manualEntryOutcome(kind);
  }
  try {
    const raw =
      kind === "photo" ? await native.recognizeImage(uri) : await native.transcribeAudio(uri);
    return normalizeRecognizeResult(kind, raw);
  } catch {
    return normalizeRecognizeResult(kind, { ok: false, text: "", reason: "failed" });
  }
}
