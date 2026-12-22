import { Audio } from "expo-av";
import * as FileSystem from "expo-file-system";
import * as ImagePicker from "expo-image-picker";

let active: Audio.Recording | null = null;

export type PhotoResult =
  | { ok: true; uri: string }
  | { ok: false; cancelled: boolean; message: string };

async function pickFromLibrary(): Promise<PhotoResult> {
  const library = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!library.granted) {
    return {
      ok: false,
      cancelled: false,
      message: "Camera permission is off, and the photo library is not available.",
    };
  }
  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.7,
  });
  const uri = picked.canceled ? null : picked.assets[0]?.uri;
  if (!uri) return { ok: false, cancelled: true, message: "" };
  return { ok: true, uri };
}

export async function takePhoto(): Promise<PhotoResult> {
  try {
    const camera = await ImagePicker.requestCameraPermissionsAsync();
    if (camera.granted) {
      const shot = await ImagePicker.launchCameraAsync({
        mediaTypes: ["images"],
        quality: 0.7,
      });
      const uri = shot.canceled ? null : shot.assets[0]?.uri;
      if (uri) return { ok: true, uri };
      if (shot.canceled) return { ok: false, cancelled: true, message: "" };
    }
  } catch {
    // The camera is missing. Fall through to the library.
  }
  try {
    return await pickFromLibrary();
  } catch {
    return { ok: false, cancelled: false, message: "The photo could not be opened." };
  }
}

export async function startRecording(): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const permission = await Audio.requestPermissionsAsync();
    if (!permission.granted) {
      return {
        ok: false,
        message: "Microphone permission is off, so this take has no sound file. You can still type the words.",
      };
    }
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: true,
      playsInSilentModeIOS: true,
    });
    const recording = new Audio.Recording();
    await recording.prepareToRecordAsync(Audio.RecordingOptionsPresets.HIGH_QUALITY);
    await recording.startAsync();
    active = recording;
    return { ok: true };
  } catch {
    active = null;
    return { ok: false, message: "The microphone did not start. You can still type the words." };
  }
}

export async function stopRecording(): Promise<string | null> {
  const recording = active;
  active = null;
  if (!recording) return null;
  try {
    await recording.stopAndUnloadAsync();
    await Audio.setAudioModeAsync({ allowsRecordingIOS: false });
    return recording.getURI();
  } catch {
    return null;
  }
}

export async function cancelRecording(): Promise<void> {
  const uri = await stopRecording();
  await deleteFile(uri);
}

export async function deleteFile(uri: string | null | undefined): Promise<void> {
  if (!uri) return;
  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // The file may already be gone, or the web preview cannot delete it.
  }
}
