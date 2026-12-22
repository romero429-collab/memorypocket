import { Platform } from "react-native";

import {
  planRecordingNotification,
  planReminderNotifications,
  RECORDING_NOTIFICATION_ID,
  type CoreDocument,
  type PlannedNotification,
} from "./bridgeLogic";
import type { AppSettings } from "./types";

function plansFor(document: CoreDocument, settings: AppSettings, timeZone: string, nowMs: number) {
  return planReminderNotifications({
    reminders: (document.reminders ?? []).map((reminder) => ({
      id: reminder.id,
      title: reminder.title,
      dueAt: reminder.due_at,
      done: reminder.done,
    })),
    intervalMinutes: settings.nudgeIntervalMinutes,
    maxPerDay: settings.maxNudgesPerDay,
    nowMs,
    timeZone,
  });
}

async function nativeNotifications() {
  if (Platform.OS === "web") return null;
  try {
    return await import("expo-notifications");
  } catch {
    return null;
  }
}

async function ensureChannel(notifications: typeof import("expo-notifications")): Promise<boolean> {
  const current = await notifications.getPermissionsAsync();
  let granted = current.granted;
  if (!granted) {
    const asked = await notifications.requestPermissionsAsync();
    granted = asked.granted;
  }
  if (!granted) return false;
  if (Platform.OS === "android") {
    await notifications.setNotificationChannelAsync("memorypocket", {
      name: "Reminders",
      importance: notifications.AndroidImportance.DEFAULT,
    });
  }
  return true;
}

async function replace(planned: PlannedNotification[], prefix: string): Promise<void> {
  try {
    const notifications = await nativeNotifications();
    if (!notifications) return;
    notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
    const ready = await ensureChannel(notifications);
    const existing = await notifications.getAllScheduledNotificationsAsync();
    for (const item of existing) {
      if (item.identifier.startsWith(prefix)) {
        await notifications.cancelScheduledNotificationAsync(item.identifier);
      }
    }
    if (!ready) return;
    for (const item of planned) {
      await notifications.scheduleNotificationAsync({
        identifier: item.id,
        content: { title: item.title, body: item.body, sound: true },
        trigger: {
          type: notifications.SchedulableTriggerInputTypes.DATE,
          date: new Date(item.atMs),
          channelId: "memorypocket",
        },
      });
    }
  } catch {
    // Notifications are unavailable. The on-screen 30 minute note still appears.
  }
}

export async function syncReminderNotifications(
  document: CoreDocument,
  settings: AppSettings,
  timeZone: string,
): Promise<void> {
  const planned = plansFor(document, settings, timeZone, Date.now());
  await replace(planned, "mp-nudge-");
}

export async function scheduleRecordingReminder(startedAtMs: number): Promise<void> {
  const planned = planRecordingNotification(startedAtMs, Date.now());
  if (!planned) return;
  await replace([planned], RECORDING_NOTIFICATION_ID);
}

export async function cancelRecordingReminder(): Promise<void> {
  const notifications = await nativeNotifications();
  if (!notifications) return;
  try {
    await notifications.cancelScheduledNotificationAsync(RECORDING_NOTIFICATION_ID);
  } catch {
    // It was not scheduled.
  }
}
