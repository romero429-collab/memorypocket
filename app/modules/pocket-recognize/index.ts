import { NativeModule, requireNativeModule } from "expo-modules-core";

export interface RecognizeResult {
  ok: boolean;
  text: string;
  reason: string;
}

declare class PocketRecognizeModule extends NativeModule {
  recognizeImage(uri: string): Promise<RecognizeResult>;
  transcribeAudio(uri: string): Promise<RecognizeResult>;
  recognitionStatus(): Promise<{ speech: boolean; photos: boolean }>;
}

let cached: PocketRecognizeModule | null | undefined;

export function getPocketRecognize(): PocketRecognizeModule | null {
  if (cached !== undefined) return cached;
  try {
    cached = requireNativeModule<PocketRecognizeModule>("PocketRecognize");
  } catch {
    cached = null;
  }
  return cached;
}
