import AsyncStorage from "@react-native-async-storage/async-storage";

import { parsePocket, POCKET_KEY, serializePocket, type PocketFile } from "./bridgeLogic";
import { saveSettings } from "./settings";
import { SETTINGS_KEY } from "./settingsModel";
import type { AppSettings } from "./types";

export async function loadPocketFile(): Promise<PocketFile> {
  let raw: string | null = null;
  let legacy: unknown = null;
  try {
    raw = await AsyncStorage.getItem(POCKET_KEY);
  } catch {
    raw = null;
  }
  try {
    const saved = await AsyncStorage.getItem(SETTINGS_KEY);
    legacy = saved ? (JSON.parse(saved) as unknown) : null;
  } catch {
    legacy = null;
  }
  return parsePocket(raw, legacy);
}

export async function savePocketFile(pocket: PocketFile, settings: AppSettings): Promise<void> {
  await AsyncStorage.setItem(POCKET_KEY, serializePocket(pocket));
  await saveSettings(settings);
}
