import type { PaydayMode, WeekdayName } from "./types";

const WEEKDAY_INDEX: Record<WeekdayName, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

export interface DatedAmount {
  amountCents: number;
  on: string;
  paid?: boolean;
}

export interface MoneyInput {
  today: string;
  cashOnHandCents: number;
  bills: DatedAmount[];
  income: DatedAmount[];
  paydayMode: PaydayMode;
  paydayWeekday: WeekdayName | null;
  paydayAmountCents: number | null;
  cushionCents: number;
}

export interface MoneySnapshot {
  horizon: string;
  cashOnHandCents: number;
  expectedIncomeCents: number;
  billsDueCents: number;
  cushionCents: number;
  safeToSpendCents: number;
}

function parseDay(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

function formatDay(utc: number): string {
  const date = new Date(utc);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(iso: string, days: number): string {
  return formatDay(parseDay(iso) + days * 86_400_000);
}

export function nextOrSame(today: string, weekday: WeekdayName): string {
  const current = new Date(parseDay(today)).getUTCDay();
  const target = WEEKDAY_INDEX[weekday];
  const delta = (target - current + 7) % 7;
  return addDays(today, delta);
}

function inWindow(day: string, today: string, horizon: string): boolean {
  return day >= today && day <= horizon;
}

/** Same formula as `plan` in the Rust core. */
export function planMoney(input: MoneyInput): MoneySnapshot {
  const horizon =
    input.paydayMode === "regular" && input.paydayWeekday
      ? nextOrSame(input.today, input.paydayWeekday)
      : addDays(input.today, 30);
  let expectedIncomeCents = 0;
  for (const entry of input.income) {
    if (inWindow(entry.on, input.today, horizon)) {
      expectedIncomeCents += entry.amountCents;
    }
  }
  if (
    input.paydayMode === "regular" &&
    input.paydayWeekday &&
    input.paydayAmountCents != null
  ) {
    const payday = nextOrSame(input.today, input.paydayWeekday);
    const already = input.income.some((entry) => entry.on === payday);
    if (!already && inWindow(payday, input.today, horizon)) {
      expectedIncomeCents += input.paydayAmountCents;
    }
  }
  let billsDueCents = 0;
  for (const bill of input.bills) {
    if (!bill.paid && inWindow(bill.on, input.today, horizon)) {
      billsDueCents += bill.amountCents;
    }
  }
  return {
    horizon,
    cashOnHandCents: input.cashOnHandCents,
    expectedIncomeCents,
    billsDueCents,
    cushionCents: input.cushionCents,
    safeToSpendCents:
      input.cashOnHandCents +
      expectedIncomeCents -
      billsDueCents -
      input.cushionCents,
  };
}

export function formatDollars(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.trunc(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const withCommas = dollars
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}$${withCommas}.${rem.toString().padStart(2, "0")}`;
}

/** The worked example in the README, with the cushion passed in. */
export function exampleCycle(cushionCents: number): MoneySnapshot {
  return planMoney({
    today: "2026-12-15",
    cashOnHandCents: 42_000,
    bills: [
      { amountCents: 60_000, on: "2026-12-16" },
      { amountCents: 4_500, on: "2026-12-18" },
      { amountCents: 12_000, on: "2026-12-28" },
    ],
    income: [],
    paydayMode: "regular",
    paydayWeekday: "friday",
    paydayAmountCents: 80_000,
    cushionCents,
  });
}
