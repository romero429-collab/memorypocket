import * as Speech from "expo-speech";

import { reminderSpeech } from "./bridgeLogic";

export function speakReminder(title: string, timeLabel: string): void {
  const line = reminderSpeech(title, timeLabel);
  try {
    Speech.stop();
    Speech.speak(line, {
      language: "en-US",
      rate: 0.95,
      onError: () => {
        // A device with no voice still keeps the words on screen.
      },
    });
  } catch {
    // Speech is unavailable on this device. The words stay on screen.
  }
}
