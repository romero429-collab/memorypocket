import { Platform } from "react-native";

import type { CoreDocument, CoreEvent, CoreReminder } from "./bridgeLogic";
import {
  calendarDeleteNote,
  planCalendarCopies,
  writableCalendars,
  type DeviceCalendar,
  type StoredCalendarCopy,
} from "./calendarPlan";

export interface CalendarWriteResult {
  copies: StoredCalendarCopy[];
  note: string | null;
}

async function calendarApi() {
  if (Platform.OS === "web") return null;
  try {
    return await import("expo-calendar");
  } catch {
    return null;
  }
}

function asDeviceCalendar(
  calendar: {
    id: string;
    title: string;
    allowsModifications: boolean;
    source?: { name?: string; type?: string };
    ownerAccount?: string;
  },
  entityType: "event" | "reminder",
): DeviceCalendar {
  return {
    id: calendar.id,
    title: calendar.title,
    allowsModifications: calendar.allowsModifications,
    sourceName: calendar.source?.name ?? "",
    sourceType: String(calendar.source?.type ?? ""),
    ownerAccount: calendar.ownerAccount,
    entityType,
  };
}

export async function listWritableCalendars(): Promise<{
  events: DeviceCalendar[];
  reminders: DeviceCalendar[];
  permission: "granted" | "denied" | "unavailable";
}> {
  const Calendar = await calendarApi();
  if (!Calendar) {
    return { events: [], reminders: [], permission: "unavailable" };
  }
  try {
    const current = await Calendar.getCalendarPermissionsAsync();
    let granted = current.granted;
    if (!granted) {
      const asked = await Calendar.requestCalendarPermissionsAsync();
      granted = asked.granted;
    }
    if (!granted) return { events: [], reminders: [], permission: "denied" };
    const events = writableCalendars(
      (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)).map((calendar) =>
        asDeviceCalendar(calendar, "event"),
      ),
    );
    let reminders: DeviceCalendar[] = [];
    if (Platform.OS === "ios") {
      const reminderPermission = await Calendar.requestRemindersPermissionsAsync();
      if (reminderPermission.granted) {
        reminders = writableCalendars(
          (await Calendar.getCalendarsAsync(Calendar.EntityTypes.REMINDER)).map((calendar) =>
            asDeviceCalendar(calendar, "reminder"),
          ),
        );
      }
    }
    return { events, reminders, permission: "granted" };
  } catch {
    return { events: [], reminders: [], permission: "unavailable" };
  }
}

export async function copyConfirmedItems(input: {
  document: CoreDocument;
  events: CoreEvent[];
  reminders: CoreReminder[];
  eventCalendarIds: string[];
  reminderCalendarIds: string[];
}): Promise<CalendarWriteResult> {
  const Calendar = await calendarApi();
  if (!Calendar || Platform.OS === "web") {
    return {
      copies: [],
      note:
        input.eventCalendarIds.length + input.reminderCalendarIds.length > 0
          ? "Calendar copies need a phone build. The items stay in MemoryPocket."
          : null,
    };
  }
  const planned = planCalendarCopies({
    events: input.events,
    reminders: input.reminders,
    eventCalendarIds: input.eventCalendarIds,
    reminderCalendarIds: input.reminderCalendarIds,
    existing: input.document.calendar_copies ?? [],
    platform: Platform.OS === "ios" ? "ios" : "android",
  });
  if (planned.length === 0) return { copies: [], note: null };

  const permission = await Calendar.requestCalendarPermissionsAsync();
  if (!permission.granted) {
    return {
      copies: [],
      note: "Calendar permission is off. The items stay in MemoryPocket.",
    };
  }
  if (Platform.OS === "ios" && planned.some((item) => item.itemKind === "reminder")) {
    const reminders = await Calendar.requestRemindersPermissionsAsync();
    if (!reminders.granted) {
      // Events can still copy. Reminders stay local notifications.
    }
  }

  const copies: StoredCalendarCopy[] = [];
  let failed = 0;
  for (const item of planned) {
    try {
      if (item.itemKind === "event") {
        const event = input.events.find((row) => row.id === item.itemId);
        if (!event) continue;
        const nativeId = await Calendar.createEventAsync(item.calendarId, {
          title: event.title,
          startDate: new Date(event.starts_at),
          endDate: new Date(event.ends_at),
          notes: "Saved from MemoryPocket",
        });
        copies.push({
          item_id: event.id,
          item_kind: "event",
          calendar_id: item.calendarId,
          native_id: nativeId,
        });
      } else if (Platform.OS === "ios") {
        const reminder = input.reminders.find((row) => row.id === item.itemId);
        if (!reminder) continue;
        const nativeId = await Calendar.createReminderAsync(item.calendarId, {
          title: reminder.title,
          dueDate: new Date(reminder.due_at),
          notes: "Saved from MemoryPocket",
        });
        copies.push({
          item_id: reminder.id,
          item_kind: "reminder",
          calendar_id: item.calendarId,
          native_id: nativeId,
        });
      }
    } catch {
      failed += 1;
    }
  }
  return {
    copies,
    note:
      failed > 0
        ? "Some calendar copies were not written. Those items stay in MemoryPocket."
        : copies.length > 0
          ? "Copied into the calendars you selected."
          : null,
  };
}

export async function deleteNativeCopies(copies: StoredCalendarCopy[]): Promise<string | null> {
  if (copies.length === 0) return null;
  const Calendar = await calendarApi();
  if (!Calendar) return calendarDeleteNote(copies.length);
  let failed = 0;
  for (const copy of copies) {
    try {
      if (copy.item_kind === "reminder" && Platform.OS === "ios") {
        await Calendar.deleteReminderAsync(copy.native_id);
      } else {
        await Calendar.deleteEventAsync(copy.native_id);
      }
    } catch {
      failed += 1;
    }
  }
  return calendarDeleteNote(failed);
}

export async function completeNativeReminders(copies: StoredCalendarCopy[]): Promise<void> {
  if (Platform.OS !== "ios" || copies.length === 0) return;
  const Calendar = await calendarApi();
  if (!Calendar) return;
  for (const copy of copies) {
    if (copy.item_kind !== "reminder") continue;
    try {
      await Calendar.updateReminderAsync(copy.native_id, { completed: true });
    } catch {
      // The MemoryPocket reminder is already marked done.
    }
  }
}
