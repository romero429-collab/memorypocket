//! Income-flexible money planner.
//!
//! Safe to spend is cash on hand, plus income expected inside the window,
//! minus unpaid bills inside the window, minus the overdraft cushion.
//!
//! When payday mode is regular, the window ends on the next payday (today, if
//! today is that weekday). The configured payday amount is added when no
//! income row is already dated on that day. When payday mode is none, the
//! window is 30 days and only dated income rows count.

use chrono::{Datelike, Duration, NaiveDate, Weekday};

use crate::model::{Bill, IncomeEntry, PaydayMode, Settings, WeekdayName};

/// Inputs for one safe-to-spend calculation.
pub struct PlannerInput<'a> {
    pub today: NaiveDate,
    pub cash_on_hand_cents: i64,
    pub bills: &'a [Bill],
    pub income: &'a [IncomeEntry],
    pub settings: &'a Settings,
}

/// The numbers the Money planner shows.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlannerSnapshot {
    pub horizon: NaiveDate,
    pub cash_on_hand_cents: i64,
    pub expected_income_cents: i64,
    pub bills_due_cents: i64,
    pub cushion_cents: i64,
    pub safe_to_spend_cents: i64,
}

pub fn plan(input: PlannerInput<'_>) -> PlannerSnapshot {
    let horizon = horizon_for(input.today, input.settings);
    let mut expected = 0;
    for entry in input.income {
        if in_window(entry.expected_on, input.today, horizon) {
            expected += entry.amount_cents;
        }
    }
    if input.settings.payday_mode == PaydayMode::Regular {
        if let (Some(weekday), Some(amount)) = (
            input.settings.payday_weekday,
            input.settings.payday_amount_cents,
        ) {
            let payday = next_or_same(input.today, to_chrono(weekday));
            let already = input.income.iter().any(|entry| entry.expected_on == payday);
            if !already && in_window(payday, input.today, horizon) {
                expected += amount;
            }
        }
    }
    let mut bills_due = 0;
    for bill in input.bills {
        if !bill.paid && in_window(bill.due_on, input.today, horizon) {
            bills_due += bill.amount_cents;
        }
    }
    let cushion = input.settings.overdraft_cushion_cents;
    PlannerSnapshot {
        horizon,
        cash_on_hand_cents: input.cash_on_hand_cents,
        expected_income_cents: expected,
        bills_due_cents: bills_due,
        cushion_cents: cushion,
        safe_to_spend_cents: input.cash_on_hand_cents + expected - bills_due - cushion,
    }
}

fn horizon_for(today: NaiveDate, settings: &Settings) -> NaiveDate {
    match settings.payday_mode {
        PaydayMode::Regular => {
            let weekday = settings
                .payday_weekday
                .map(to_chrono)
                .unwrap_or(Weekday::Fri);
            next_or_same(today, weekday)
        }
        PaydayMode::None => today + Duration::days(30),
    }
}

fn in_window(day: NaiveDate, today: NaiveDate, horizon: NaiveDate) -> bool {
    day >= today && day <= horizon
}

fn next_or_same(today: NaiveDate, target: Weekday) -> NaiveDate {
    let mut date = today;
    for _ in 0..7 {
        if date.weekday() == target {
            return date;
        }
        date += Duration::days(1);
    }
    date
}

fn to_chrono(day: WeekdayName) -> Weekday {
    match day {
        WeekdayName::Monday => Weekday::Mon,
        WeekdayName::Tuesday => Weekday::Tue,
        WeekdayName::Wednesday => Weekday::Wed,
        WeekdayName::Thursday => Weekday::Thu,
        WeekdayName::Friday => Weekday::Fri,
        WeekdayName::Saturday => Weekday::Sat,
        WeekdayName::Sunday => Weekday::Sun,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::{PaydayMode, WeekdayName};

    fn day(iso: &str) -> NaiveDate {
        NaiveDate::parse_from_str(iso, "%Y-%m-%d").unwrap()
    }

    fn sample_bill(id: &str, cents: i64, due: &str) -> Bill {
        Bill {
            id: id.into(),
            capture_id: "sample".into(),
            payee: id.into(),
            amount_cents: cents,
            due_on: day(due),
            paid: false,
            confidence: 0.9,
        }
    }

    fn regular_settings(cushion: i64) -> Settings {
        Settings {
            payday_mode: PaydayMode::Regular,
            payday_weekday: Some(WeekdayName::Friday),
            payday_amount_cents: Some(80_000),
            overdraft_cushion_cents: cushion,
            ..Settings::default()
        }
    }

    fn sample_bills() -> Vec<Bill> {
        vec![
            sample_bill("rent", 60_000, "2026-12-16"),
            sample_bill("phone", 4_500, "2026-12-18"),
            sample_bill("insurance", 12_000, "2026-12-28"),
        ]
    }

    #[test]
    fn worked_example_safe_to_spend() {
        let settings = regular_settings(10_000);
        let bills = sample_bills();
        let snapshot = plan(PlannerInput {
            today: day("2026-12-15"),
            cash_on_hand_cents: 42_000,
            bills: &bills,
            income: &[],
            settings: &settings,
        });
        assert_eq!(snapshot.horizon, day("2026-12-18"));
        assert_eq!(snapshot.expected_income_cents, 80_000);
        assert_eq!(snapshot.bills_due_cents, 64_500);
        assert_eq!(snapshot.cushion_cents, 10_000);
        assert_eq!(snapshot.safe_to_spend_cents, 47_500);
    }

    #[test]
    fn bill_after_payday_is_excluded() {
        let settings = regular_settings(10_000);
        let bills = sample_bills();
        let snapshot = plan(PlannerInput {
            today: day("2026-12-15"),
            cash_on_hand_cents: 42_000,
            bills: &bills,
            income: &[],
            settings: &settings,
        });
        assert_eq!(snapshot.bills_due_cents, 60_000 + 4_500);
    }

    #[test]
    fn cushion_reduces_safe_to_spend() {
        let settings = regular_settings(20_000);
        let bills = sample_bills();
        let snapshot = plan(PlannerInput {
            today: day("2026-12-15"),
            cash_on_hand_cents: 42_000,
            bills: &bills,
            income: &[],
            settings: &settings,
        });
        assert_eq!(snapshot.safe_to_spend_cents, 37_500);
    }

    #[test]
    fn shortfall_can_be_negative() {
        let settings = Settings::default();
        let bills = vec![sample_bill("rent", 20_000, "2026-12-16")];
        let snapshot = plan(PlannerInput {
            today: day("2026-12-15"),
            cash_on_hand_cents: 0,
            bills: &bills,
            income: &[],
            settings: &settings,
        });
        assert_eq!(snapshot.safe_to_spend_cents, -30_000);
    }

    #[test]
    fn payday_is_not_double_counted() {
        let settings = regular_settings(10_000);
        let income = vec![IncomeEntry {
            id: "pay".into(),
            label: "Payday".into(),
            amount_cents: 80_000,
            expected_on: day("2026-12-18"),
            recurring: true,
        }];
        let snapshot = plan(PlannerInput {
            today: day("2026-12-15"),
            cash_on_hand_cents: 42_000,
            bills: &[],
            income: &income,
            settings: &settings,
        });
        assert_eq!(snapshot.expected_income_cents, 80_000);
        assert_eq!(snapshot.safe_to_spend_cents, 42_000 + 80_000 - 10_000);
    }

    #[test]
    fn no_payday_mode_uses_a_thirty_day_window() {
        let settings = Settings::default();
        let bills = sample_bills();
        let income = vec![IncomeEntry {
            id: "side".into(),
            label: "Side work".into(),
            amount_cents: 80_000,
            expected_on: day("2026-12-18"),
            recurring: false,
        }];
        let snapshot = plan(PlannerInput {
            today: day("2026-12-15"),
            cash_on_hand_cents: 42_000,
            bills: &bills,
            income: &income,
            settings: &settings,
        });
        assert_eq!(snapshot.horizon, day("2027-01-14"));
        assert_eq!(snapshot.bills_due_cents, 60_000 + 4_500 + 12_000);
        assert_eq!(snapshot.safe_to_spend_cents, 35_500);
    }

    #[test]
    fn paid_bills_are_skipped() {
        let settings = regular_settings(10_000);
        let mut bills = sample_bills();
        bills[0].paid = true;
        let snapshot = plan(PlannerInput {
            today: day("2026-12-15"),
            cash_on_hand_cents: 42_000,
            bills: &bills,
            income: &[],
            settings: &settings,
        });
        assert_eq!(snapshot.bills_due_cents, 4_500);
    }
}
