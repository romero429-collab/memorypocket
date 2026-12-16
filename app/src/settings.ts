import AsyncStorage from "@react-native-async-storage/async-storage";

import { sanitizeSettings, SETTINGS_KEY } from "./settingsModel";
import type { AppSettings } from "./types";

export async function loadSettings(): Promise<AppSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    if (!raw) return sanitizeSettings(undefined);
    return sanitizeSettings(JSON.parse(raw) as unknown);
  } catch {
    return sanitizeSettings(undefined);
  }
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const clean = sanitizeSettings(settings);
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(clean));
}
