//! Turn extracted facts into events, reminders, and bills.

use chrono::{DateTime, Duration, NaiveDate, NaiveTime, Utc};

use crate::messages::{ScheduleCreate, ScheduleMessageType, MESSAGE_VERSION};
use crate::model::{Bill, Event, ExtractedItem, ItemKind, Reminder, Settings};
use crate::zone::local_to_utc;

/// Build the Check-screen proposal for one capture.
///
/// A spoken clock time becomes an event that lasts one hour, plus a reminder.
/// A date with no clock time becomes a reminder at 09:00, or at 19:00 when the
/// phrase says "tonight". Those clock times are civil times. This function
/// stores them as UTC (offset 0). [`build_schedule_at`] applies the device offset.
///
/// An amount plus a due date becomes a bill. A bill with no separate task and
/// no clock time does not also become a reminder.
pub fn build_schedule(
    capture_id: &str,
    text: &str,
    items: &[ExtractedItem],
    settings: &Settings,
) -> ScheduleCreate {
    build_schedule_at(capture_id, text, items, settings, 0)
}

/// Same as [`build_schedule`], with the device offset in minutes east of UTC.
pub fn build_schedule_at(
    capture_id: &str,
    text: &str,
    items: &[ExtractedItem],
    settings: &Settings,
    utc_offset_minutes: i32,
) -> ScheduleCreate {
    let due = best(items, ItemKind::DueDate);
    let date = best(items, ItemKind::Date);
    let time = best(items, ItemKind::Time);
    let amount = best(items, ItemKind::Amount);
    let sender = best(items, ItemKind::Sender);
    let task = best(items, ItemKind::Task);

    let mut events = Vec::new();
    let mut reminders = Vec::new();
    let mut bills = Vec::new();

    if let (Some(amount), Some(when)) = (amount, due.or(date)) {
        if let (Some(cents), Some(due_on)) = (amount_cents(amount), parse_date(when)) {
            let payee = sender
                .map(|item| crate::model::clip(&item.raw_text, 80))
                .filter(|name| !name.is_empty())
                .unwrap_or_else(|| "Bill".into());
            bills.push(Bill {
                id: format!("{capture_id}_bill"),
                capture_id: capture_id.to_string(),
                payee,
                amount_cents: cents,
                due_on,
                paid: false,
                confidence: round2(amount.confidence.min(when.confidence)),
            });
        }
    }

    // A bill with only a due date stays a bill. Any other date, including a
    // due date with no amount, becomes a reminder.
    let bill_only = !bills.is_empty() && task.is_none() && time.is_none() && date.is_none();
    let appointment = if bill_only { None } else { date.or(due) };
    if let Some(when) = appointment {
        if let Some(day) = parse_date(when) {
            let (clock, clock_confidence) = if let Some(time) = time {
                (
                    parse_clock(time).unwrap_or_else(default_morning),
                    time.confidence,
                )
            } else if when.raw_text.to_ascii_lowercase().contains("tonight") {
                (
                    NaiveTime::from_hms_opt(19, 0, 0).unwrap(),
                    when.confidence * 0.85,
                )
            } else {
                (default_morning(), when.confidence * 0.85)
            };
            let start = local_to_utc(day, clock, utc_offset_minutes);
            let confidence = round2(when.confidence.min(clock_confidence));
            let title = title_for(text, task, sender, !bills.is_empty());
            if time.is_some() {
                events.push(Event {
                    id: format!("{capture_id}_event"),
                    capture_id: capture_id.to_string(),
                    title: title.clone(),
                    starts_at: start,
                    ends_at: start + Duration::hours(1),
                    targets: settings.calendar_targets.clone(),
                    confidence,
                });
            }
            reminders.push(Reminder {
                id: format!("{capture_id}_reminder"),
                capture_id: capture_id.to_string(),
                title,
                due_at: start,
                read_aloud: settings.read_reminders_aloud,
                done: false,
                confidence,
            });
        }
    }

    ScheduleCreate {
        message_type: ScheduleMessageType::ScheduleCreate,
        version: MESSAGE_VERSION.to_string(),
        capture_id: capture_id.to_string(),
        events,
        reminders,
        bills,
    }
}

/// Nudges after a reminder is due. The first is at `due_at`, then one every
/// `nudge_interval_minutes`, stopping at `max_nudges_per_day`.
pub fn plan_nudges(due_at: DateTime<Utc>, settings: &Settings) -> Vec<DateTime<Utc>> {
    let step = Duration::minutes(i64::from(settings.nudge_interval_minutes));
    let mut cursor = due_at;
    let mut planned = Vec::new();
    for _ in 0..settings.max_nudges_per_day {
        planned.push(cursor);
        cursor += step;
    }
    planned
}

fn best(items: &[ExtractedItem], kind: ItemKind) -> Option<&ExtractedItem> {
    items
        .iter()
        .filter(|item| item.kind == kind)
        .max_by(|left, right| {
            left.confidence
                .total_cmp(&right.confidence)
                .then_with(|| right.id.cmp(&left.id))
        })
}

fn title_for(
    text: &str,
    task: Option<&ExtractedItem>,
    sender: Option<&ExtractedItem>,
    has_bill: bool,
) -> String {
    if let Some(task) = task {
        return crate::model::clip(&task.raw_text, 80);
    }
    if has_bill {
        if let Some(sender) = sender {
            return crate::model::clip(&sender.raw_text, 80);
        }
        return "Bill".into();
    }
    let clipped = crate::model::clip(text, 60);
    if clipped.is_empty() {
        "Reminder".into()
    } else {
        clipped
    }
}

fn parse_date(item: &ExtractedItem) -> Option<NaiveDate> {
    let text = item.normalized.as_deref()?;
    NaiveDate::parse_from_str(text, "%Y-%m-%d").ok()
}

fn parse_clock(item: &ExtractedItem) -> Option<NaiveTime> {
    let text = item.normalized.as_deref()?;
    NaiveTime::parse_from_str(text, "%H:%M").ok()
}

fn amount_cents(item: &ExtractedItem) -> Option<i64> {
    let text = item.normalized.as_deref()?;
    let (dollars, cents) = text.split_once('.')?;
    if cents.len() != 2 {
        return None;
    }
    let dollars: i64 = dollars.parse().ok()?;
    let cents: i64 = cents.parse().ok()?;
    Some(dollars * 100 + cents)
}

fn default_morning() -> NaiveTime {
    NaiveTime::from_hms_opt(9, 0, 0).unwrap()
}

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::extract::{extract_items, fixed_now};
    use crate::model::{CalendarTarget, PaydayMode};
    use chrono::TimeZone;

    fn scheduled(text: &str, settings: &Settings) -> ScheduleCreate {
        let items = extract_items(text, fixed_now());
        build_schedule("cap_test", text, &items, settings)
    }

    #[test]
    fn dentist_phrase_creates_event_and_reminder() {
        let schedule = scheduled("Dentist next Tuesday at 3", &Settings::default());
        assert!(schedule.bills.is_empty());
        assert_eq!(schedule.events.len(), 1);
        assert_eq!(schedule.reminders.len(), 1);
        let event = &schedule.events[0];
        assert_eq!(event.title, "Dentist");
        assert_eq!(
            event.starts_at,
            Utc.from_utc_datetime(
                &NaiveDate::from_ymd_opt(2026, 12, 22)
                    .unwrap()
                    .and_hms_opt(15, 0, 0)
                    .unwrap()
            )
        );
        assert_eq!(event.ends_at, event.starts_at + Duration::hours(1));
        assert!(event.targets.is_empty());
        assert!((event.confidence - 0.62).abs() < 0.001);
        assert_eq!(schedule.reminders[0].due_at, event.starts_at);
        assert!(!schedule.reminders[0].read_aloud);
    }

    #[test]
    fn bill_ocr_creates_a_bill_only() {
        let text = "NORTH GRID\nAmount due $45.20\nDue date: Jan 5\n";
        let schedule = scheduled(text, &Settings::default());
        assert!(schedule.events.is_empty());
        assert!(schedule.reminders.is_empty());
        assert_eq!(schedule.bills.len(), 1);
        let bill = &schedule.bills[0];
        assert_eq!(bill.payee, "NORTH GRID");
        assert_eq!(bill.amount_cents, 4520);
        assert_eq!(bill.due_on, NaiveDate::from_ymd_opt(2027, 1, 5).unwrap());
        assert!(!bill.paid);
    }

    #[test]
    fn reminder_defaults_to_nine_when_no_clock_time() {
        let schedule = scheduled("next Tuesday", &Settings::default());
        assert!(schedule.events.is_empty());
        assert_eq!(schedule.reminders.len(), 1);
        assert_eq!(
            schedule.reminders[0].due_at,
            Utc.from_utc_datetime(
                &NaiveDate::from_ymd_opt(2026, 12, 22)
                    .unwrap()
                    .and_hms_opt(9, 0, 0)
                    .unwrap()
            )
        );
        assert!((schedule.reminders[0].confidence - 0.66).abs() < 0.001);
    }

    #[test]
    fn tonight_defaults_to_seven() {
        let schedule = scheduled("tonight", &Settings::default());
        assert_eq!(
            schedule.reminders[0].due_at.time(),
            NaiveTime::from_hms_opt(19, 0, 0).unwrap()
        );
    }

    #[test]
    fn read_aloud_and_calendar_targets_follow_settings() {
        let mut settings = Settings::default();
        settings.read_reminders_aloud = true;
        settings.calendar_targets = vec![CalendarTarget::Apple, CalendarTarget::Google];
        let schedule = scheduled("Dentist next Tuesday at 3", &settings);
        assert!(schedule.reminders[0].read_aloud);
        assert_eq!(
            schedule.events[0].targets,
            vec![CalendarTarget::Apple, CalendarTarget::Google]
        );
    }

    #[test]
    fn due_date_without_amount_is_a_reminder() {
        let schedule = scheduled("pay by end of January", &Settings::default());
        assert!(schedule.bills.is_empty());
        assert_eq!(schedule.reminders.len(), 1);
        assert_eq!(
            schedule.reminders[0].due_at.date_naive(),
            NaiveDate::from_ymd_opt(2027, 1, 31).unwrap()
        );
    }

    #[test]
    fn default_nudge_plan_is_eight_steps_of_fifteen_minutes() {
        let due = fixed_now();
        let planned = plan_nudges(due, &Settings::default());
        assert_eq!(planned.len(), 8);
        assert_eq!(planned[0], due);
        assert_eq!(planned[1], due + Duration::minutes(15));
        assert_eq!(planned[7], due + Duration::minutes(15 * 7));
    }

    #[test]
    fn zero_nudges_plans_nothing() {
        let mut settings = Settings::default();
        settings.max_nudges_per_day = 0;
        assert!(plan_nudges(fixed_now(), &settings).is_empty());
    }

    #[test]
    fn device_offset_shifts_a_spoken_clock_off_utc() {
        let text = "Dentist next Tuesday at 3";
        let items = extract_items(text, fixed_now());
        let schedule = build_schedule_at("cap_test", text, &items, &Settings::default(), -480);
        assert_eq!(
            schedule.events[0].starts_at,
            Utc.with_ymd_and_hms(2026, 12, 22, 23, 0, 0).unwrap()
        );
        assert_eq!(schedule.reminders[0].due_at, schedule.events[0].starts_at);
    }

    #[test]
    fn schedule_message_type_tag() {
        let schedule = scheduled("next Tuesday", &Settings::default());
        let json = serde_json::to_value(&schedule).unwrap();
        assert_eq!(json["type"], "schedule.create");
        assert_eq!(json["version"], "1");
        let _ = PaydayMode::None;
    }
}
