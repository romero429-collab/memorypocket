import type { CalendarTarget } from "./types";

export interface DeviceCalendar {
  id: string;
  title: string;
  allowsModifications: boolean;
  sourceName: string;
  sourceType: string;
  ownerAccount?: string;
  entityType?: "event" | "reminder";
}

export interface CalendarCopyPlan {
  itemId: string;
  itemKind: "event" | "reminder";
  calendarId: string;
}

export interface StoredCalendarCopy {
  item_id: string;
  item_kind: "event" | "reminder";
  calendar_id: string;
  native_id: string;
}

export function calendarKind(calendar: DeviceCalendar): CalendarTarget | "other" {
  const haystack = `${calendar.sourceName} ${calendar.sourceType} ${calendar.ownerAccount ?? ""} ${calendar.title}`.toLowerCase();
  if (haystack.includes("samsung")) return "samsung";
  if (haystack.includes("google") || haystack.includes("gmail") || calendar.sourceType === "com.google") {
    return "google";
  }
  if (
    haystack.includes("icloud") ||
    haystack.includes("apple") ||
    calendar.sourceType === "local" ||
    calendar.sourceType === "mobileme" ||
    calendar.sourceType === "birthdays"
  ) {
    return "apple";
  }
  return "other";
}

export function writableCalendars(calendars: DeviceCalendar[]): DeviceCalendar[] {
  return calendars.filter((calendar) => calendar.allowsModifications && calendar.id.trim() !== "");
}

export function planCalendarCopies(input: {
  events: { id: string }[];
  reminders: { id: string }[];
  eventCalendarIds: string[];
  reminderCalendarIds: string[];
  existing: StoredCalendarCopy[];
  platform: "ios" | "android" | "web";
}): CalendarCopyPlan[] {
  if (input.platform === "web") return [];
  const planned: CalendarCopyPlan[] = [];
  const already = (itemId: string, calendarId: string, kind: "event" | "reminder") =>
    input.existing.some(
      (copy) => copy.item_id === itemId && copy.calendar_id === calendarId && copy.item_kind === kind,
    );
  for (const event of input.events) {
    for (const calendarId of input.eventCalendarIds) {
      if (!calendarId || already(event.id, calendarId, "event")) continue;
      planned.push({ itemId: event.id, itemKind: "event", calendarId });
    }
  }
  if (input.platform === "ios") {
    for (const reminder of input.reminders) {
      for (const calendarId of input.reminderCalendarIds) {
        if (!calendarId || already(reminder.id, calendarId, "reminder")) continue;
        planned.push({ itemId: reminder.id, itemKind: "reminder", calendarId });
      }
    }
  }
  return planned;
}

export function copiesForCapture(
  copies: StoredCalendarCopy[],
  itemIds: string[],
): StoredCalendarCopy[] {
  return copies.filter((copy) => itemIds.includes(copy.item_id));
}

export function calendarDeleteNote(failed: number): string | null {
  if (failed <= 0) return null;
  return "The capture was deleted in MemoryPocket. A copy in a calendar app could not be removed. You can delete that copy in the calendar app.";
}
