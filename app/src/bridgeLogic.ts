import type {
  AppSettings,
  CalendarTarget,
  CheckRow,
  FeedPost,
  PaydayMode,
  StoryReminder,
  WeekdayName,
} from "./types";

export const POCKET_KEY = "memorypocket.store.v2";
export const RECORDING_NOTIFICATION_ID = "mp-recording-30m";
export const RECORDING_REMINDER_MS = 30 * 60 * 1000;
export const MAX_MONEY_CENTS = 100_000_000;

const WEEKDAYS: WeekdayName[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

const CALENDARS: CalendarTarget[] = ["apple", "google", "samsung"];

export interface CoreItem {
  id: string;
  kind: string;
  raw_text: string;
  normalized: string | null;
  confidence: number;
}

export interface CoreCapture {
  id: string;
  kind: "photo" | "audio" | "video";
  created_at: string;
  text?: string;
  local_path?: string;
  keep_original: boolean;
  items: CoreItem[];
}

export interface CoreEvent {
  id: string;
  capture_id: string;
  title: string;
  starts_at: string;
  ends_at: string;
  targets: string[];
  confidence: number;
}

export interface CoreReminder {
  id: string;
  capture_id: string;
  title: string;
  due_at: string;
  read_aloud: boolean;
  done: boolean;
  confidence: number;
}

export interface CoreCalendarCopy {
  item_id: string;
  item_kind: "event" | "reminder";
  calendar_id: string;
  native_id: string;
}

export interface CoreBill {
  id: string;
  capture_id: string;
  payee: string;
  amount_cents: number;
  due_on: string;
  paid: boolean;
  confidence: number;
}

export interface CoreIncome {
  id: string;
  label: string;
  amount_cents: number;
  expected_on: string;
  recurring: boolean;
}

export interface CoreSettings {
  nudge_interval_minutes: number;
  max_nudges_per_day: number;
  overdraft_cushion_cents: number;
  payday_mode: PaydayMode;
  payday_weekday?: WeekdayName;
  payday_amount_cents?: number;
  keep_originals: boolean;
  slide_direction_swap: boolean;
  one_handed_mode: boolean;
  read_reminders_aloud: boolean;
  calendar_targets: CalendarTarget[];
  local_ai_fallback: boolean;
  ollama_connection: boolean;
  ai_gateway: boolean;
  video_enabled: boolean;
}

export interface CoreDocument {
  schema_version: number;
  captures: CoreCapture[];
  events: CoreEvent[];
  reminders: CoreReminder[];
  bills: CoreBill[];
  income: CoreIncome[];
  settings: CoreSettings;
  calendar_copies: CoreCalendarCopy[];
}

export interface CoreSchedule {
  type: string;
  version: string;
  capture_id: string;
  events: CoreEvent[];
  reminders: CoreReminder[];
  bills: CoreBill[];
}

export interface CoreMoney {
  horizon: string;
  cash_on_hand_cents: number;
  expected_income_cents: number;
  bills_due_cents: number;
  cushion_cents: number;
  safe_to_spend_cents: number;
}

export interface CoreResponse {
  type: string;
  version: string;
  ok: boolean;
  error?: string;
  document?: CoreDocument;
  capture?: CoreCapture;
  extraction?: { type: string; capture_id: string; items: CoreItem[] };
  schedule?: CoreSchedule;
  deleted?: boolean;
  nudges?: string[];
  money?: CoreMoney;
  updated?: boolean;
  calendar_copies?: CoreCalendarCopy[];
}

export interface PocketFile {
  cash_on_hand_cents: number;
  document: CoreDocument;
  selected_event_calendar_ids: string[];
  selected_reminder_calendar_ids: string[];
}

export interface CoreExports {
  memory: { buffer: ArrayBuffer };
  mp_begin: (len: number) => number;
  mp_dispatch: (len: number) => number;
}

export interface PlannedNotification {
  id: string;
  title: string;
  body: string;
  atMs: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function emptySettings(): CoreSettings {
  return {
    nudge_interval_minutes: 15,
    max_nudges_per_day: 8,
    overdraft_cushion_cents: 10_000,
    payday_mode: "none",
    keep_originals: true,
    slide_direction_swap: false,
    one_handed_mode: false,
    read_reminders_aloud: false,
    calendar_targets: [],
    local_ai_fallback: false,
    ollama_connection: false,
    ai_gateway: false,
    video_enabled: false,
  };
}

export function emptyDocument(): CoreDocument {
  return {
    schema_version: 3,
    captures: [],
    events: [],
    reminders: [],
    bills: [],
    income: [],
    settings: emptySettings(),
    calendar_copies: [],
  };
}

export function clampMoneyCents(value: unknown): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(MAX_MONEY_CENTS, Math.max(0, Math.trunc(parsed)));
}

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function zoneParts(now: Date, timeZone: string): Record<string, string> {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(now);
  const parts: Record<string, string> = {};
  for (const part of formatted) {
    if (part.type !== "literal") parts[part.type] = part.value;
  }
  return parts;
}

/** Minutes east of UTC. US Pacific in December is -480. */
export function offsetMinutes(now: Date, timeZone: string): number {
  const parts = zoneParts(now, timeZone);
  let hour = Number(parts.hour);
  if (hour === 24) hour = 0;
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    hour,
    Number(parts.minute),
    Number(parts.second),
  );
  const minutes = Math.round((asUtc - now.getTime()) / 60_000);
  if (!Number.isFinite(minutes)) return 0;
  return Math.min(14 * 60, Math.max(-14 * 60, minutes));
}

export function localDay(now: Date | string, timeZone: string): string {
  const date = typeof now === "string" ? new Date(now) : now;
  if (Number.isNaN(date.getTime())) return "1970-01-01";
  const parts = zoneParts(date, timeZone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function formatWhen(iso: string, timeZone: string, withTime: boolean): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
  }).format(date);
}

export function formatClock(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

export function formatDayLabel(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return ymd;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12));
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const withCommas = dollars.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}$${withCommas}.${rem.toString().padStart(2, "0")}`;
}

export function createdLabel(iso: string, timeZone: string, now: Date): string {
  const clock = formatClock(iso, timeZone);
  if (localDay(iso, timeZone) === localDay(now, timeZone)) return `Today, ${clock}`;
  return `${formatWhen(iso, timeZone, false)}, ${clock}`;
}

export function dollarsToCents(text: string): number | null {
  const cleaned = text.replace(/[$,\s]/g, "");
  if (!/^\d+(\.\d{0,2})?$/.test(cleaned)) return null;
  const [dollars, fraction = ""] = cleaned.split(".");
  const cents = Number(dollars) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isFinite(cents) || cents > MAX_MONEY_CENTS) return null;
  return cents;
}

export function newId(prefix: string, now = Date.now()): string {
  const rand = Math.floor(Math.random() * 1_000_000).toString(36);
  return `${prefix}_${now.toString(36)}_${rand}`;
}

export function appSettingsFromCore(value: unknown): Record<string, unknown> {
  const raw = isRecord(value) ? value : {};
  const pick = (camel: string, snake: string) =>
    raw[camel] !== undefined ? raw[camel] : raw[snake];
  return {
    nudgeIntervalMinutes: pick("nudgeIntervalMinutes", "nudge_interval_minutes"),
    maxNudgesPerDay: pick("maxNudgesPerDay", "max_nudges_per_day"),
    overdraftCushionCents: pick("overdraftCushionCents", "overdraft_cushion_cents"),
    paydayMode: pick("paydayMode", "payday_mode"),
    paydayWeekday: pick("paydayWeekday", "payday_weekday"),
    paydayAmountCents: pick("paydayAmountCents", "payday_amount_cents"),
    keepOriginals: pick("keepOriginals", "keep_originals"),
    slideDirectionSwap: pick("slideDirectionSwap", "slide_direction_swap"),
    oneHandedMode: pick("oneHandedMode", "one_handed_mode"),
    readRemindersAloud: pick("readRemindersAloud", "read_reminders_aloud"),
    calendarTargets: pick("calendarTargets", "calendar_targets"),
  };
}

export function coreSettingsFromApp(settings: AppSettings): CoreSettings {
  const core: CoreSettings = {
    nudge_interval_minutes: settings.nudgeIntervalMinutes,
    max_nudges_per_day: settings.maxNudgesPerDay,
    overdraft_cushion_cents: settings.overdraftCushionCents,
    payday_mode: settings.paydayMode,
    keep_originals: settings.keepOriginals,
    slide_direction_swap: settings.slideDirectionSwap,
    one_handed_mode: settings.oneHandedMode,
    read_reminders_aloud: settings.readRemindersAloud,
    calendar_targets: settings.calendarTargets.filter((target) => CALENDARS.includes(target)),
    local_ai_fallback: false,
    ollama_connection: false,
    ai_gateway: false,
    video_enabled: false,
  };
  if (settings.paydayMode === "regular") {
    core.payday_weekday = WEEKDAYS.includes(settings.paydayWeekday as WeekdayName)
      ? (settings.paydayWeekday as WeekdayName)
      : "friday";
    core.payday_amount_cents = settings.paydayAmountCents ?? 0;
  }
  return core;
}

function normalizeSettings(value: unknown): CoreSettings {
  const base = emptySettings();
  if (!isRecord(value)) return base;
  const camel = appSettingsFromCore(value);
  const merged: CoreSettings = { ...base };
  if (typeof camel.nudgeIntervalMinutes === "number") {
    merged.nudge_interval_minutes = camel.nudgeIntervalMinutes;
  }
  if (typeof camel.maxNudgesPerDay === "number") merged.max_nudges_per_day = camel.maxNudgesPerDay;
  if (typeof camel.overdraftCushionCents === "number") {
    merged.overdraft_cushion_cents = camel.overdraftCushionCents;
  }
  if (camel.paydayMode === "regular" || camel.paydayMode === "none") {
    merged.payday_mode = camel.paydayMode;
  }
  if (typeof camel.keepOriginals === "boolean") merged.keep_originals = camel.keepOriginals;
  if (typeof camel.slideDirectionSwap === "boolean") {
    merged.slide_direction_swap = camel.slideDirectionSwap;
  }
  if (typeof camel.oneHandedMode === "boolean") merged.one_handed_mode = camel.oneHandedMode;
  if (typeof camel.readRemindersAloud === "boolean") {
    merged.read_reminders_aloud = camel.readRemindersAloud;
  }
  if (Array.isArray(camel.calendarTargets)) {
    merged.calendar_targets = camel.calendarTargets.filter(
      (target): target is CalendarTarget =>
        target === "apple" || target === "google" || target === "samsung",
    );
  }
  if (merged.payday_mode === "regular") {
    const weekday = camel.paydayWeekday;
    merged.payday_weekday = WEEKDAYS.includes(weekday as WeekdayName)
      ? (weekday as WeekdayName)
      : "friday";
    merged.payday_amount_cents =
      typeof camel.paydayAmountCents === "number" ? camel.paydayAmountCents : 0;
  }
  return merged;
}

export function normalizeDocument(value: unknown): CoreDocument {
  const raw = isRecord(value) ? value : {};
  return {
    schema_version: typeof raw.schema_version === "number" ? raw.schema_version : 3,
    captures: asArray(raw.captures),
    events: asArray(raw.events),
    reminders: asArray(raw.reminders),
    bills: asArray(raw.bills),
    income: asArray(raw.income),
    settings: normalizeSettings(raw.settings),
    calendar_copies: asArray(raw.calendar_copies),
  };
}

function readIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}

export function parsePocket(raw: string | null, legacy: unknown): PocketFile {
  const fallback = (): PocketFile => ({
    cash_on_hand_cents: 0,
    document: normalizeDocument({
      ...emptyDocument(),
      settings: isRecord(legacy) ? legacy : emptySettings(),
    }),
    selected_event_calendar_ids: [],
    selected_reminder_calendar_ids: [],
  });
  if (!raw) return fallback();
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return fallback();
    if (isRecord(parsed.document)) {
      return {
        cash_on_hand_cents: clampMoneyCents(parsed.cash_on_hand_cents),
        document: normalizeDocument(parsed.document),
        selected_event_calendar_ids: readIds(parsed.selected_event_calendar_ids),
        selected_reminder_calendar_ids: readIds(parsed.selected_reminder_calendar_ids),
      };
    }
    if (typeof parsed.schema_version === "number") {
      return {
        cash_on_hand_cents: 0,
        document: normalizeDocument(parsed),
        selected_event_calendar_ids: [],
        selected_reminder_calendar_ids: [],
      };
    }
  } catch {
    return fallback();
  }
  return fallback();
}

export function serializePocket(pocket: PocketFile): string {
  return JSON.stringify({
    cash_on_hand_cents: clampMoneyCents(pocket.cash_on_hand_cents),
    document: pocket.document,
    selected_event_calendar_ids: pocket.selected_event_calendar_ids ?? [],
    selected_reminder_calendar_ids: pocket.selected_reminder_calendar_ids ?? [],
  });
}

export function bindCore(exports: CoreExports): (request: string) => string {
  return (request: string) => {
    const bytes = new TextEncoder().encode(request);
    const ptr = exports.mp_begin(bytes.length);
    new Uint8Array(exports.memory.buffer, ptr, bytes.length).set(bytes);
    const outPtr = exports.mp_dispatch(bytes.length);
    const size = new DataView(exports.memory.buffer, outPtr, 4).getUint32(0, true);
    return new TextDecoder().decode(new Uint8Array(exports.memory.buffer, outPtr + 4, size));
  };
}

export async function instantiateWasm(bytes: BufferSource): Promise<(request: string) => string> {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return bindCore(instance.exports as unknown as CoreExports);
}

export function callCore(dispatch: (request: string) => string, request: unknown): CoreResponse {
  try {
    const parsed = JSON.parse(dispatch(JSON.stringify(request))) as CoreResponse;
    if (!parsed || typeof parsed !== "object") {
      return { type: "core.response", version: "1", ok: false, error: "The core returned an empty response." };
    }
    return parsed;
  } catch {
    return { type: "core.response", version: "1", ok: false, error: "The core bridge did not answer." };
  }
}

export function captureRequest(input: {
  document: CoreDocument;
  id: string;
  kind: "photo" | "audio";
  createdAt: string;
  text: string;
  localPath: string | null;
  keepOriginal: boolean;
  timeZone: string;
}): Record<string, unknown> {
  const message: Record<string, unknown> = {
    type: "capture.submitted",
    version: "1",
    id: input.id,
    kind: input.kind,
    created_at: input.createdAt,
    text: input.text,
    keep_original: input.keepOriginal,
  };
  if (input.localPath) message.local_path = input.localPath;
  return {
    type: "core.request",
    version: "1",
    op: "capture.submitted",
    document: input.document,
    utc_offset_minutes: offsetMinutes(new Date(input.createdAt), input.timeZone),
    now: input.createdAt,
    message,
  };
}

export function rowsFromSchedule(schedule: CoreSchedule | undefined, timeZone: string): CheckRow[] {
  if (!schedule) return [];
  const rows: CheckRow[] = [];
  for (const event of schedule.events ?? []) {
    rows.push({
      id: event.id,
      bucket: "event",
      title: event.title,
      detail: `${formatWhen(event.starts_at, timeZone, true)} to ${formatClock(event.ends_at, timeZone)}`,
      confidence: event.confidence,
      selected: true,
    });
  }
  for (const reminder of schedule.reminders ?? []) {
    rows.push({
      id: reminder.id,
      bucket: "reminder",
      title: reminder.title,
      detail: formatWhen(reminder.due_at, timeZone, true),
      confidence: reminder.confidence,
      selected: true,
    });
  }
  for (const bill of schedule.bills ?? []) {
    rows.push({
      id: bill.id,
      bucket: "bill",
      title: bill.payee,
      detail: `${formatCents(bill.amount_cents)} due ${formatDayLabel(bill.due_on)}`,
      confidence: bill.confidence,
      selected: true,
    });
  }
  return rows;
}

export function postsFromDocument(document: CoreDocument, timeZone: string, now: Date): FeedPost[] {
  const captures = [...(document.captures ?? [])].sort((left, right) =>
    left.created_at < right.created_at ? 1 : left.created_at > right.created_at ? -1 : 0,
  );
  return captures.map((capture) => {
    const events = (document.events ?? []).filter((event) => event.capture_id === capture.id);
    const reminders = (document.reminders ?? []).filter((reminder) => reminder.capture_id === capture.id);
    const bills = (document.bills ?? []).filter((bill) => bill.capture_id === capture.id);
    const chips: string[] = [];
    for (const event of events) chips.push(formatWhen(event.starts_at, timeZone, true));
    if (reminders.length > 0) chips.push("Reminder");
    for (const bill of bills) {
      chips.push(bill.payee, formatCents(bill.amount_cents), `Due ${formatDayLabel(bill.due_on)}`);
    }
    const kind = capture.kind === "audio" ? "audio" : "photo";
    return {
      id: capture.id,
      kind,
      createdLabel: createdLabel(capture.created_at, timeZone, now),
      text: capture.text ?? "",
      chips,
      keepOriginal: capture.keep_original,
      imageUri: kind === "photo" && capture.keep_original ? capture.local_path ?? null : null,
      audioUri: kind === "audio" && capture.keep_original ? capture.local_path ?? null : null,
    };
  });
}

export function storiesFromDocument(
  document: CoreDocument,
  timeZone: string,
  today: string,
): StoryReminder[] {
  return (document.reminders ?? [])
    .filter((reminder) => !reminder.done && localDay(reminder.due_at, timeZone) === today)
    .map((reminder) => ({
      id: reminder.id,
      title: reminder.title,
      timeLabel: formatClock(reminder.due_at, timeZone),
      readAloud: reminder.read_aloud,
    }));
}

export function openRemindersFromDocument(
  document: CoreDocument,
  timeZone: string,
): { id: string; title: string; timeLabel: string; dayLabel: string }[] {
  return (document.reminders ?? [])
    .filter((reminder) => !reminder.done)
    .sort((left, right) => (left.due_at < right.due_at ? -1 : left.due_at > right.due_at ? 1 : 0))
    .map((reminder) => ({
      id: reminder.id,
      title: reminder.title,
      timeLabel: formatClock(reminder.due_at, timeZone),
      dayLabel: formatWhen(reminder.due_at, timeZone, false),
    }));
}

export function planReminderNotifications(input: {
  reminders: { id: string; title: string; dueAt: string; done: boolean }[];
  intervalMinutes: number;
  maxPerDay: number;
  nowMs: number;
  timeZone: string;
}): PlannedNotification[] {
  const max = Math.max(0, Math.trunc(input.maxPerDay));
  const step = input.intervalMinutes > 0 ? input.intervalMinutes * 60_000 : 0;
  const planned: PlannedNotification[] = [];
  for (const reminder of input.reminders) {
    if (reminder.done) continue;
    const due = Date.parse(reminder.dueAt);
    if (!Number.isFinite(due)) continue;
    const slots = step === 0 ? Math.min(max, 1) : max;
    for (let index = 0; index < slots; index += 1) {
      const atMs = due + index * step;
      if (atMs <= input.nowMs) continue;
      planned.push({
        id: `mp-nudge-${reminder.id}-${index}`,
        title: reminder.title,
        body: formatWhen(reminder.dueAt, input.timeZone, true),
        atMs,
      });
    }
  }
  return planned;
}

export function planRecordingNotification(
  startedAtMs: number,
  nowMs: number,
): PlannedNotification | null {
  const atMs = startedAtMs + RECORDING_REMINDER_MS;
  if (!Number.isFinite(atMs) || atMs <= nowMs) return null;
  return {
    id: RECORDING_NOTIFICATION_ID,
    title: "MemoryPocket",
    body: "You have been recording for 30 minutes. Tap Confirm when you are done, or Cancel to drop it.",
    atMs,
  };
}

export function reminderSpeech(title: string, timeLabel: string): string {
  const cleanTitle = title.trim() || "Reminder";
  const cleanTime = timeLabel.trim();
  return cleanTime ? `${cleanTitle}. ${cleanTime}.` : `${cleanTitle}.`;
}

export function shouldReadAloud(enabled: boolean): boolean {
  return enabled === true;
}

export function moneyRequest(pocket: PocketFile, today: string): Record<string, unknown> {
  return {
    type: "core.request",
    version: "1",
    op: "money.plan",
    document: pocket.document,
    today,
    cash_on_hand_cents: pocket.cash_on_hand_cents,
  };
}
