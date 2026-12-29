export type CaptureKind = "photo" | "audio";

export type CalendarTarget = "apple" | "google" | "samsung";

export type WeekdayName =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

export type PaydayMode = "none" | "regular";

export interface AppSettings {
  nudgeIntervalMinutes: number;
  maxNudgesPerDay: number;
  overdraftCushionCents: number;
  paydayMode: PaydayMode;
  paydayWeekday: WeekdayName | null;
  paydayAmountCents: number | null;
  keepOriginals: boolean;
  slideDirectionSwap: boolean;
  oneHandedMode: boolean;
  readRemindersAloud: boolean;
  calendarTargets: CalendarTarget[];
  localAiFallback: boolean;
  ollamaConnection: boolean;
  aiGateway: boolean;
  videoEnabled: boolean;
}

export interface FeedPost {
  id: string;
  kind: CaptureKind;
  createdLabel: string;
  text: string;
  chips: string[];
  keepOriginal: boolean;
  imageUri?: string | null;
  audioUri?: string | null;
}

export interface StoryReminder {
  id: string;
  title: string;
  timeLabel: string;
  readAloud: boolean;
}

export interface CheckRow {
  id: string;
  bucket: "event" | "reminder" | "bill";
  title: string;
  detail: string;
  confidence: number;
  selected: boolean;
}

export interface CheckDraft {
  captureId: string;
  kind: CaptureKind;
  text: string;
  rows: CheckRow[];
  note: string;
  localPath: string | null;
  keepOriginal: boolean;
  createdAt: string;
  capture: unknown;
  schedule: unknown;
  error: string | null;
  recognizing: boolean;
}

export interface OpenReminder {
  id: string;
  title: string;
  timeLabel: string;
  dayLabel: string;
}
