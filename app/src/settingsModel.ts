import type {
  AppSettings,
  CalendarTarget,
  PaydayMode,
  WeekdayName,
} from "./types";

export const SETTINGS_KEY = "memorypocket.settings.v1";

export const NUDGE_INTERVALS = [5, 10, 15, 30, 45, 60, 90, 120, 180] as const;

export const WEEKDAYS: WeekdayName[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

export const CALENDARS: CalendarTarget[] = ["apple", "google", "samsung"];

export const DEFAULT_SETTINGS: AppSettings = {
  nudgeIntervalMinutes: 15,
  maxNudgesPerDay: 8,
  overdraftCushionCents: 10_000,
  paydayMode: "none",
  paydayWeekday: null,
  paydayAmountCents: null,
  keepOriginals: true,
  slideDirectionSwap: false,
  oneHandedMode: false,
  readRemindersAloud: false,
  calendarTargets: [],
  localAiFallback: false,
  ollamaConnection: false,
  aiGateway: false,
  videoEnabled: false,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readCalendars(value: unknown): CalendarTarget[] {
  if (!Array.isArray(value)) return [];
  return CALENDARS.filter((target) => value.includes(target));
}

function readMaxNudges(value: unknown): number {
  if (value === undefined || value === null || value === "") {
    return DEFAULT_SETTINGS.maxNudgesPerDay;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return DEFAULT_SETTINGS.maxNudgesPerDay;
  return clamp(parsed, 0, 24);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export function sanitizeSettings(value: unknown): AppSettings {
  const raw = isRecord(value) ? value : {};
  const interval = Number(raw.nudgeIntervalMinutes);
  const nudgeIntervalMinutes = NUDGE_INTERVALS.includes(
    interval as (typeof NUDGE_INTERVALS)[number],
  )
    ? interval
    : DEFAULT_SETTINGS.nudgeIntervalMinutes;
  const paydayMode: PaydayMode = raw.paydayMode === "regular" ? "regular" : "none";
  const maxNudgesPerDay = readMaxNudges(raw.maxNudgesPerDay);
  const weekday = WEEKDAYS.includes(raw.paydayWeekday as WeekdayName)
    ? (raw.paydayWeekday as WeekdayName)
    : null;
  const targets = readCalendars(raw.calendarTargets);
  return {
    nudgeIntervalMinutes,
    maxNudgesPerDay,
    overdraftCushionCents: clamp(
      Number.isFinite(Number(raw.overdraftCushionCents))
        ? Number(raw.overdraftCushionCents)
        : DEFAULT_SETTINGS.overdraftCushionCents,
      0,
      500_000,
    ),
    paydayMode,
    paydayWeekday: paydayMode === "regular" ? weekday ?? "friday" : null,
    paydayAmountCents:
      paydayMode === "regular"
        ? clamp(
            Number.isFinite(Number(raw.paydayAmountCents))
              ? Number(raw.paydayAmountCents)
              : 0,
            0,
            100_000_000,
          )
        : null,
    keepOriginals: raw.keepOriginals !== false,
    slideDirectionSwap: raw.slideDirectionSwap === true,
    oneHandedMode: raw.oneHandedMode === true,
    readRemindersAloud: raw.readRemindersAloud === true,
    calendarTargets: targets,
    localAiFallback: false,
    ollamaConnection: false,
    aiGateway: false,
    videoEnabled: false,
  };
}

export function stepInterval(current: number, direction: 1 | -1): number {
  const index = NUDGE_INTERVALS.indexOf(current as (typeof NUDGE_INTERVALS)[number]);
  const start = index === -1 ? NUDGE_INTERVALS.indexOf(15) : index;
  const next = Math.min(NUDGE_INTERVALS.length - 1, Math.max(0, start + direction));
  return NUDGE_INTERVALS[next];
}
