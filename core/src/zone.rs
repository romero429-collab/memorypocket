//! Device time zone, expressed as minutes east of UTC.
//!
//! Week 1 treated a spoken clock time as UTC. Week 2 shifts that civil time by
//! the device offset before it is stored as a UTC instant. US Pacific in
//! December is -480. India (no daylight saving) is 330.

use chrono::{DateTime, FixedOffset, NaiveDate, NaiveTime, TimeZone, Utc};

/// Keep offsets inside the range `FixedOffset` accepts, and inside real zones.
pub fn clamped_offset_minutes(minutes: i32) -> i32 {
    minutes.clamp(-14 * 60, 14 * 60)
}

fn fixed_offset(minutes: i32) -> FixedOffset {
    FixedOffset::east_opt(clamped_offset_minutes(minutes) * 60)
        .unwrap_or_else(|| FixedOffset::east_opt(0).expect("zero offset is valid"))
}

/// Combine a calendar day and a clock time in the device zone into a UTC instant.
pub fn local_to_utc(day: NaiveDate, clock: NaiveTime, utc_offset_minutes: i32) -> DateTime<Utc> {
    let offset = fixed_offset(utc_offset_minutes);
    let local = day.and_time(clock);
    match offset.from_local_datetime(&local) {
        chrono::LocalResult::Single(instant) => instant.with_timezone(&Utc),
        chrono::LocalResult::Ambiguous(earliest, _) => earliest.with_timezone(&Utc),
        chrono::LocalResult::None => Utc.from_utc_datetime(&local),
    }
}

/// A UTC timestamp whose calendar date is the device's local date for `now`.
///
/// The rules engine reads "today" from `DateTime::date_naive`. Passing this
/// value makes "today" and "tomorrow" follow the device, not UTC.
pub fn zoned_reference(now: DateTime<Utc>, utc_offset_minutes: i32) -> DateTime<Utc> {
    let offset = fixed_offset(utc_offset_minutes);
    let local_date = now.with_timezone(&offset).date_naive();
    Utc.from_utc_datetime(
        &local_date
            .and_hms_opt(12, 0, 0)
            .expect("noon is a valid time"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utc(y: i32, m: u32, d: u32, h: u32, min: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(y, m, d, h, min, 0).unwrap()
    }

    #[test]
    fn pacific_afternoon_is_late_utc() {
        let day = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
        let clock = NaiveTime::from_hms_opt(15, 0, 0).unwrap();
        assert_eq!(local_to_utc(day, clock, -480), utc(2026, 12, 22, 23, 0));
    }

    #[test]
    fn india_afternoon_is_morning_utc() {
        let day = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
        let clock = NaiveTime::from_hms_opt(15, 0, 0).unwrap();
        assert_eq!(local_to_utc(day, clock, 330), utc(2026, 12, 22, 9, 30));
    }

    #[test]
    fn zero_offset_stays_utc() {
        let day = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
        let clock = NaiveTime::from_hms_opt(15, 0, 0).unwrap();
        assert_eq!(local_to_utc(day, clock, 0), utc(2026, 12, 22, 15, 0));
    }

    #[test]
    fn evening_utc_is_still_the_previous_local_day() {
        // 07:30Z is 23:30 the previous day in US Pacific (UTC-8).
        let now = utc(2026, 12, 16, 7, 30);
        assert_eq!(
            zoned_reference(now, -480).date_naive(),
            NaiveDate::from_ymd_opt(2026, 12, 15).unwrap()
        );
        assert_eq!(
            now.date_naive(),
            NaiveDate::from_ymd_opt(2026, 12, 16).unwrap()
        );
    }

    #[test]
    fn extreme_offsets_are_clamped() {
        let day = NaiveDate::from_ymd_opt(2026, 12, 22).unwrap();
        let clock = NaiveTime::from_hms_opt(12, 0, 0).unwrap();
        let far = local_to_utc(day, clock, 24 * 60);
        let edge = local_to_utc(day, clock, 14 * 60);
        assert_eq!(far, edge);
    }
}
