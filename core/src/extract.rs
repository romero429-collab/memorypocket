//! Rules that pull dates, times, amounts, due dates, senders, and tasks
//! out of a spoken phrase or OCR-like text.

use std::sync::LazyLock;

#[cfg(test)]
use chrono::TimeZone;
use chrono::{Datelike, Duration, NaiveDate, NaiveTime, Utc, Weekday};
use regex::Regex;

use crate::extensions::Extractor;
use crate::model::{ExtractedItem, ItemKind};

const CONF_EXPLICIT_YEAR: f64 = 0.93;
const CONF_MONTH_DAY: f64 = 0.82;
const CONF_NEXT_WEEKDAY: f64 = 0.78;
const CONF_THIS_WEEKDAY: f64 = 0.76;
const CONF_END_OF: f64 = 0.74;
const CONF_RELATIVE_DAY: f64 = 0.86;
const CONF_IN_DAYS: f64 = 0.80;
const CONF_NUMERIC: f64 = 0.70;
const CONF_ISO: f64 = 0.96;
const CONF_DUE_BOOST: f64 = 0.05;
const CONF_TIME_AMPM: f64 = 0.90;
const CONF_TIME_24H: f64 = 0.88;
const CONF_TIME_WITH_MINUTES: f64 = 0.80;
const CONF_TIME_BARE: f64 = 0.62;
const CONF_TIME_BARE_MORNING: f64 = 0.66;
const CONF_AMOUNT_CENTS: f64 = 0.92;
const CONF_AMOUNT_WHOLE: f64 = 0.86;
const CONF_AMOUNT_WORD: f64 = 0.78;
const CONF_SENDER_FROM: f64 = 0.80;
const CONF_SENDER_CAPS: f64 = 0.64;
const CONF_TASK_REMEMBER: f64 = 0.76;
const CONF_TASK_VERB: f64 = 0.72;
const CONF_TASK_TITLE: f64 = 0.58;

struct Hit {
    kind: ItemKind,
    start: usize,
    end: usize,
    raw: String,
    normalized: Option<String>,
    confidence: f64,
}

static ISO_DATE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b(\d{4})-(\d{2})-(\d{2})\b").unwrap());
static END_OF: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\bend\s+of\s+(?:the\s+)?(january|february|march|april|may|june|july|august|september|october|november|december|month)\b").unwrap()
});
static NEXT_WEEKDAY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\bnext\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b")
        .unwrap()
});
static THIS_WEEKDAY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(?:this|on)\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b")
        .unwrap()
});
static MONTH_DAY: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*((?:19|20)\d{2}))?\b").unwrap()
});
static NUMERIC_DATE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\b(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?\b").unwrap());
static RELATIVE_DAY: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(today|tonight|tomorrow)\b").unwrap());
static IN_DAYS: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\bin\s+(\d{1,3})\s+days?\b").unwrap());
static TIME_AT: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\bat\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b").unwrap()
});
static TIME_CLOCK: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)\b").unwrap());
static AMOUNT_SIGN: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\$\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})?").unwrap());
static AMOUNT_WORD: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\b(\d{1,3}(?:,\d{3})+|\d+)(\.\d{2})\s+dollars?\b").unwrap());
static DUE_KEYWORD: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)\b(?:due\s+date|payment\s+due|amount\s+due|pay\s+by|due\s+by|due\s+on|due|by)\b",
    )
    .unwrap()
});
static SENDER_FROM: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(?:from|payee|biller)\s*[:\-]?\s+((?-i:[A-Z][A-Za-z0-9&'-]*(?:\s+[A-Z][A-Za-z0-9&'-]*){0,3}))").unwrap()
});
static SENDER_CAPS: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?m)^([A-Z][A-Z0-9&.'-]{1,}(?:[ ]+[A-Z][A-Z0-9&.'-]{1,})+)\s*$").unwrap()
});
static TASK_REMEMBER: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\bremember to\s+[a-z][a-z\s]{2,80}").unwrap());
static TASK_VERB: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)\b(?:pay|call|email|send|submit|renew)\s+[a-z][a-z\s]{2,80}").unwrap()
});
static TASK_TITLE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?m)^([A-Z][a-z]{2,}(?:[ ][A-Z][a-z]{2,})?)\s+\S").unwrap());

/// The week 1 extractor. Later model backends can sit beside it.
#[derive(Debug, Default, Clone, Copy)]
pub struct RulesExtractor;

impl Extractor for RulesExtractor {
    fn id(&self) -> &'static str {
        "rules_extractor"
    }

    fn extract(&self, text: &str, now: chrono::DateTime<Utc>) -> Vec<ExtractedItem> {
        extract_items(text, now)
    }
}

/// Pull facts from `text`. `now` is the clock the phrases are relative to.
pub fn extract_items(text: &str, now: chrono::DateTime<Utc>) -> Vec<ExtractedItem> {
    let today = now.date_naive();
    let hits = resolve(collect(text, today));
    hits.into_iter()
        .enumerate()
        .map(|(index, hit)| ExtractedItem {
            id: format!("item_{index:03}"),
            kind: hit.kind,
            raw_text: hit.raw,
            normalized: hit.normalized,
            confidence: hit.confidence,
        })
        .collect()
}

fn collect(text: &str, today: NaiveDate) -> Vec<Hit> {
    let mut hits = Vec::new();
    collect_iso(&mut hits, text);
    collect_end_of(&mut hits, text, today);
    collect_next_weekday(&mut hits, text, today);
    collect_this_weekday(&mut hits, text, today);
    collect_month_day(&mut hits, text, today);
    collect_numeric(&mut hits, text, today);
    collect_relative(&mut hits, text, today);
    collect_in_days(&mut hits, text, today);
    collect_times(&mut hits, text);
    collect_amounts(&mut hits, text);
    collect_senders(&mut hits, text);
    collect_tasks(&mut hits, text);
    mark_due_dates(text, &mut hits);
    drop_amounts_on_dates(&mut hits);
    hits
}

fn push_date(
    hits: &mut Vec<Hit>,
    raw: &str,
    start: usize,
    end: usize,
    date: NaiveDate,
    confidence: f64,
) {
    hits.push(Hit {
        kind: ItemKind::Date,
        start,
        end,
        raw: raw.to_string(),
        normalized: Some(date.format("%Y-%m-%d").to_string()),
        confidence: round2(confidence),
    });
}

fn collect_iso(hits: &mut Vec<Hit>, text: &str) {
    for matched in ISO_DATE.captures_iter(text) {
        let year: i32 = matched[1].parse().unwrap_or(0);
        let month: u32 = matched[2].parse().unwrap_or(0);
        let day: u32 = matched[3].parse().unwrap_or(0);
        let Some(date) = NaiveDate::from_ymd_opt(year, month, day) else {
            continue;
        };
        let whole = matched.get(0).unwrap();
        push_date(
            hits,
            whole.as_str(),
            whole.start(),
            whole.end(),
            date,
            CONF_ISO,
        );
    }
}

fn collect_end_of(hits: &mut Vec<Hit>, text: &str, today: NaiveDate) {
    for matched in END_OF.captures_iter(text) {
        let token = &matched[1];
        let date = if token.eq_ignore_ascii_case("month") {
            last_day(today.year(), today.month())
        } else {
            let Some(month) = month_index(token) else {
                continue;
            };
            let mut end = last_day(today.year(), month);
            if end < today {
                end = last_day(today.year() + 1, month);
            }
            end
        };
        let whole = matched.get(0).unwrap();
        push_date(
            hits,
            whole.as_str(),
            whole.start(),
            whole.end(),
            date,
            CONF_END_OF,
        );
    }
}

fn collect_next_weekday(hits: &mut Vec<Hit>, text: &str, today: NaiveDate) {
    for matched in NEXT_WEEKDAY.captures_iter(text) {
        let Some(weekday) = weekday_from(&matched[1]) else {
            continue;
        };
        let whole = matched.get(0).unwrap();
        push_date(
            hits,
            whole.as_str(),
            whole.start(),
            whole.end(),
            next_weekday(today, weekday),
            CONF_NEXT_WEEKDAY,
        );
    }
}

fn collect_this_weekday(hits: &mut Vec<Hit>, text: &str, today: NaiveDate) {
    for matched in THIS_WEEKDAY.captures_iter(text) {
        let Some(weekday) = weekday_from(&matched[1]) else {
            continue;
        };
        let whole = matched.get(0).unwrap();
        push_date(
            hits,
            whole.as_str(),
            whole.start(),
            whole.end(),
            this_weekday(today, weekday),
            CONF_THIS_WEEKDAY,
        );
    }
}

fn collect_month_day(hits: &mut Vec<Hit>, text: &str, today: NaiveDate) {
    for matched in MONTH_DAY.captures_iter(text) {
        let Some(month) = month_index(&matched[1]) else {
            continue;
        };
        let Ok(day) = matched[2].parse::<u32>() else {
            continue;
        };
        let year = matched
            .get(3)
            .and_then(|value| value.as_str().parse::<i32>().ok());
        let Some(date) = roll_month_day(today, year, month, day) else {
            continue;
        };
        let confidence = if year.is_some() {
            CONF_EXPLICIT_YEAR
        } else {
            CONF_MONTH_DAY
        };
        let whole = matched.get(0).unwrap();
        push_date(
            hits,
            whole.as_str(),
            whole.start(),
            whole.end(),
            date,
            confidence,
        );
    }
}

fn collect_numeric(hits: &mut Vec<Hit>, text: &str, today: NaiveDate) {
    for matched in NUMERIC_DATE.captures_iter(text) {
        let Ok(month) = matched[1].parse::<u32>() else {
            continue;
        };
        let Ok(day) = matched[2].parse::<u32>() else {
            continue;
        };
        let year = matched.get(3).and_then(|value| parse_year(value.as_str()));
        let Some(date) = roll_month_day(today, year, month, day) else {
            continue;
        };
        let whole = matched.get(0).unwrap();
        push_date(
            hits,
            whole.as_str(),
            whole.start(),
            whole.end(),
            date,
            CONF_NUMERIC,
        );
    }
}

fn collect_relative(hits: &mut Vec<Hit>, text: &str, today: NaiveDate) {
    for matched in RELATIVE_DAY.captures_iter(text) {
        let word = matched[1].to_ascii_lowercase();
        let date = if word == "tomorrow" {
            today + Duration::days(1)
        } else {
            today
        };
        let whole = matched.get(0).unwrap();
        push_date(
            hits,
            whole.as_str(),
            whole.start(),
            whole.end(),
            date,
            CONF_RELATIVE_DAY,
        );
    }
}

fn collect_in_days(hits: &mut Vec<Hit>, text: &str, today: NaiveDate) {
    for matched in IN_DAYS.captures_iter(text) {
        let Ok(days) = matched[1].parse::<i64>() else {
            continue;
        };
        let whole = matched.get(0).unwrap();
        push_date(
            hits,
            whole.as_str(),
            whole.start(),
            whole.end(),
            today + Duration::days(days),
            CONF_IN_DAYS,
        );
    }
}

fn collect_times(hits: &mut Vec<Hit>, text: &str) {
    for matched in TIME_AT.captures_iter(text) {
        push_time(hits, &matched);
    }
    for matched in TIME_CLOCK.captures_iter(text) {
        push_time(hits, &matched);
    }
}

fn push_time(hits: &mut Vec<Hit>, matched: &regex::Captures<'_>) {
    let Ok(hour) = matched[1].parse::<u32>() else {
        return;
    };
    let minute = match matched.get(2) {
        Some(value) => match value.as_str().parse::<u32>() {
            Ok(minute) if minute <= 59 => minute,
            _ => return,
        },
        None => 0,
    };
    let has_minute = matched.get(2).is_some();
    let ampm = matched
        .get(3)
        .map(|value| value.as_str().to_ascii_lowercase().replace('.', ""));
    let Some((hour, confidence)) = resolve_hour(hour, has_minute, ampm.as_deref()) else {
        return;
    };
    let Some(time) = NaiveTime::from_hms_opt(hour, minute, 0) else {
        return;
    };
    let whole = matched.get(0).unwrap();
    hits.push(Hit {
        kind: ItemKind::Time,
        start: whole.start(),
        end: whole.end(),
        raw: whole.as_str().to_string(),
        normalized: Some(time.format("%H:%M").to_string()),
        confidence: round2(confidence),
    });
}

/// Bare hours 1 through 7 mean afternoon. Bare hours 8 through 11 mean morning.
/// A bare 12 means noon. Explicit am or pm, and 24-hour times, score higher.
fn resolve_hour(hour: u32, has_minute: bool, ampm: Option<&str>) -> Option<(u32, f64)> {
    match ampm {
        Some(marker) if marker.starts_with('a') => {
            if !(1..=12).contains(&hour) {
                return None;
            }
            let hour = if hour == 12 { 0 } else { hour };
            Some((hour, CONF_TIME_AMPM))
        }
        Some(marker) if marker.starts_with('p') => {
            if !(1..=12).contains(&hour) {
                return None;
            }
            let hour = if hour == 12 { 12 } else { hour + 12 };
            Some((hour, CONF_TIME_AMPM))
        }
        Some(_) => None,
        None if (13..=23).contains(&hour) => Some((hour, CONF_TIME_24H)),
        None if hour == 0 => Some((0, CONF_TIME_24H)),
        None if (1..=7).contains(&hour) => Some((
            hour + 12,
            if has_minute {
                CONF_TIME_WITH_MINUTES
            } else {
                CONF_TIME_BARE
            },
        )),
        None if (8..=11).contains(&hour) => Some((
            hour,
            if has_minute {
                0.84
            } else {
                CONF_TIME_BARE_MORNING
            },
        )),
        None if hour == 12 => Some((
            12,
            if has_minute {
                CONF_TIME_WITH_MINUTES
            } else {
                CONF_TIME_BARE
            },
        )),
        None => None,
    }
}

fn collect_amounts(hits: &mut Vec<Hit>, text: &str) {
    for matched in AMOUNT_SIGN.captures_iter(text) {
        push_amount(hits, &matched, true);
    }
    for matched in AMOUNT_WORD.captures_iter(text) {
        push_amount(hits, &matched, false);
    }
}

fn push_amount(hits: &mut Vec<Hit>, matched: &regex::Captures<'_>, signed: bool) {
    let Some(cents) = parse_cents(&matched[1], matched.get(2).map(|value| value.as_str())) else {
        return;
    };
    let has_cents = matched.get(2).is_some();
    let confidence = if !signed {
        CONF_AMOUNT_WORD
    } else if has_cents {
        CONF_AMOUNT_CENTS
    } else {
        CONF_AMOUNT_WHOLE
    };
    let whole = matched.get(0).unwrap();
    hits.push(Hit {
        kind: ItemKind::Amount,
        start: whole.start(),
        end: whole.end(),
        raw: whole.as_str().to_string(),
        normalized: Some(format_cents(cents)),
        confidence: round2(confidence),
    });
}

fn collect_senders(hits: &mut Vec<Hit>, text: &str) {
    for matched in SENDER_FROM.captures_iter(text) {
        let Some(name) = matched.get(1) else {
            continue;
        };
        let cleaned = trim_name(name.as_str());
        if cleaned.is_empty() {
            continue;
        }
        let offset = name.as_str().find(cleaned).unwrap_or(0);
        hits.push(Hit {
            kind: ItemKind::Sender,
            start: name.start() + offset,
            end: name.start() + offset + cleaned.len(),
            raw: cleaned.to_string(),
            normalized: Some(cleaned.to_string()),
            confidence: round2(CONF_SENDER_FROM),
        });
    }
    for matched in SENDER_CAPS.captures_iter(text) {
        let line = matched[1].trim();
        if !header_name_ok(line) {
            continue;
        }
        let whole = matched.get(1).unwrap();
        let trimmed = line;
        let offset = whole.as_str().find(trimmed).unwrap_or(0);
        hits.push(Hit {
            kind: ItemKind::Sender,
            start: whole.start() + offset,
            end: whole.start() + offset + trimmed.len(),
            raw: trimmed.to_string(),
            normalized: Some(trimmed.to_string()),
            confidence: round2(CONF_SENDER_CAPS),
        });
    }
}

fn collect_tasks(hits: &mut Vec<Hit>, text: &str) {
    for matched in TASK_REMEMBER.captures_iter(text) {
        push_task(hits, matched.get(0).unwrap(), CONF_TASK_REMEMBER);
    }
    for matched in TASK_VERB.captures_iter(text) {
        push_task(hits, matched.get(0).unwrap(), CONF_TASK_VERB);
    }
    for matched in TASK_TITLE.captures_iter(text) {
        let Some(title) = matched.get(1) else {
            continue;
        };
        if is_month_name(title.as_str()) || title_is_label(title.as_str()) {
            continue;
        }
        let rest = &text[title.end()..];
        let rest_line = rest.lines().next().unwrap_or("");
        if !line_has_date_cue(rest_line) {
            continue;
        }
        hits.push(Hit {
            kind: ItemKind::Task,
            start: title.start(),
            end: title.end(),
            raw: title.as_str().to_string(),
            normalized: Some(title.as_str().to_string()),
            confidence: round2(CONF_TASK_TITLE),
        });
    }
}

fn push_task(hits: &mut Vec<Hit>, whole: regex::Match<'_>, confidence: f64) {
    let raw = trim_task(whole.as_str());
    if raw.is_empty() {
        return;
    }
    hits.push(Hit {
        kind: ItemKind::Task,
        start: whole.start(),
        end: whole.start() + raw.len(),
        raw: raw.to_string(),
        normalized: Some(raw.to_string()),
        confidence: round2(confidence),
    });
}

/// Cut a task phrase before a date cue or a sentence end.
fn trim_task(raw: &str) -> &str {
    let lower = raw.to_ascii_lowercase();
    let mut end = raw.len();
    for stop in [
        " by ",
        " on ",
        " next ",
        " tomorrow",
        " today",
        " tonight",
        " at ",
    ] {
        if let Some(index) = lower.find(stop) {
            end = end.min(index);
        }
    }
    if let Some(index) = raw.find(['.', '!', '\n']) {
        end = end.min(index);
    }
    raw[..end].trim()
}

fn mark_due_dates(text: &str, hits: &mut [Hit]) {
    for hit in hits.iter_mut() {
        if hit.kind != ItemKind::Date {
            continue;
        }
        let start = hit.start.saturating_sub(48);
        let prefix = &text[start..hit.start];
        let Some(keyword) = DUE_KEYWORD.find_iter(prefix).last() else {
            continue;
        };
        let between = &prefix[keyword.end()..];
        if between
            .chars()
            .all(|ch| ch.is_whitespace() || matches!(ch, ':' | '-' | ',' | '.'))
        {
            hit.kind = ItemKind::DueDate;
            hit.confidence = round2((hit.confidence + CONF_DUE_BOOST).min(0.95));
        }
    }
}

fn drop_amounts_on_dates(hits: &mut Vec<Hit>) {
    let dates: Vec<(usize, usize)> = hits
        .iter()
        .filter(|hit| hit.kind == ItemKind::Date || hit.kind == ItemKind::DueDate)
        .map(|hit| (hit.start, hit.end))
        .collect();
    hits.retain(|hit| {
        if hit.kind != ItemKind::Amount {
            return true;
        }
        !dates
            .iter()
            .any(|(start, end)| spans_overlap(hit.start, hit.end, *start, *end))
    });
}

fn resolve(mut hits: Vec<Hit>) -> Vec<Hit> {
    hits.sort_by(|left, right| {
        right
            .confidence
            .total_cmp(&left.confidence)
            .then((right.end - right.start).cmp(&(left.end - left.start)))
            .then(left.start.cmp(&right.start))
    });
    let mut kept: Vec<Hit> = Vec::new();
    for hit in hits {
        if kept
            .iter()
            .any(|other| spans_overlap(hit.start, hit.end, other.start, other.end))
        {
            continue;
        }
        kept.push(hit);
    }
    kept.sort_by_key(|hit| hit.start);
    kept
}

fn spans_overlap(a_start: usize, a_end: usize, b_start: usize, b_end: usize) -> bool {
    a_start < b_end && b_start < a_end
}

fn roll_month_day(today: NaiveDate, year: Option<i32>, month: u32, day: u32) -> Option<NaiveDate> {
    if let Some(year) = year {
        return NaiveDate::from_ymd_opt(year, month, day);
    }
    let this_year = NaiveDate::from_ymd_opt(today.year(), month, day)?;
    if this_year < today {
        NaiveDate::from_ymd_opt(today.year() + 1, month, day)
    } else {
        Some(this_year)
    }
}

fn parse_year(raw: &str) -> Option<i32> {
    let year: i32 = raw.parse().ok()?;
    if raw.len() <= 2 {
        Some(2000 + year)
    } else {
        Some(year)
    }
}

fn last_day(year: i32, month: u32) -> NaiveDate {
    let first_next = if month == 12 {
        NaiveDate::from_ymd_opt(year + 1, 1, 1).unwrap()
    } else {
        NaiveDate::from_ymd_opt(year, month + 1, 1).unwrap()
    };
    first_next - Duration::days(1)
}

fn next_weekday(today: NaiveDate, target: Weekday) -> NaiveDate {
    let mut date = today + Duration::days(1);
    for _ in 0..7 {
        if date.weekday() == target {
            return date;
        }
        date += Duration::days(1);
    }
    date
}

fn this_weekday(today: NaiveDate, target: Weekday) -> NaiveDate {
    let mut date = today;
    for _ in 0..7 {
        if date.weekday() == target {
            return date;
        }
        date += Duration::days(1);
    }
    date
}

fn month_index(name: &str) -> Option<u32> {
    let name = name.trim_end_matches('.').to_ascii_lowercase();
    Some(match name.as_str() {
        "jan" | "january" => 1,
        "feb" | "february" => 2,
        "mar" | "march" => 3,
        "apr" | "april" => 4,
        "may" => 5,
        "jun" | "june" => 6,
        "jul" | "july" => 7,
        "aug" | "august" => 8,
        "sep" | "sept" | "september" => 9,
        "oct" | "october" => 10,
        "nov" | "november" => 11,
        "dec" | "december" => 12,
        _ => return None,
    })
}

fn is_month_name(name: &str) -> bool {
    month_index(name).is_some()
}

fn title_is_label(title: &str) -> bool {
    title.split_whitespace().any(|word| {
        matches!(
            word.to_ascii_lowercase().as_str(),
            "due"
                | "amount"
                | "date"
                | "from"
                | "payee"
                | "biller"
                | "total"
                | "invoice"
                | "payment"
                | "the"
                | "remember"
                | "please"
        )
    })
}

fn weekday_from(name: &str) -> Option<Weekday> {
    Some(match name.to_ascii_lowercase().as_str() {
        "monday" => Weekday::Mon,
        "tuesday" => Weekday::Tue,
        "wednesday" => Weekday::Wed,
        "thursday" => Weekday::Thu,
        "friday" => Weekday::Fri,
        "saturday" => Weekday::Sat,
        "sunday" => Weekday::Sun,
        _ => return None,
    })
}

fn parse_cents(dollars: &str, fraction: Option<&str>) -> Option<i64> {
    let whole: i64 = dollars.replace(',', "").parse().ok()?;
    let cents = if let Some(fraction) = fraction {
        let digits = fraction.trim_start_matches('.');
        if digits.len() != 2 {
            return None;
        }
        digits.parse::<i64>().ok()?
    } else {
        0
    };
    Some(whole * 100 + cents)
}

fn format_cents(cents: i64) -> String {
    format!("{}.{:02}", cents / 100, cents.abs() % 100)
}

fn trim_name(name: &str) -> &str {
    name.trim_matches(|ch: char| matches!(ch, '.' | ',' | ':' | ';' | ' '))
}

fn header_name_ok(line: &str) -> bool {
    const BAN: &[&str] = &[
        "DUE", "AMOUNT", "TOTAL", "DATE", "INVOICE", "PAYMENT", "FROM", "BILL",
    ];
    !line
        .split_whitespace()
        .any(|word| BAN.iter().any(|banned| word.eq_ignore_ascii_case(banned)))
}

fn line_has_date_cue(rest: &str) -> bool {
    let lower = rest.to_ascii_lowercase();
    [
        "next ",
        "this ",
        "tomorrow",
        "today",
        "tonight",
        "end of",
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
        "sunday",
        "jan",
        "feb",
        "mar",
        "apr",
        "jun",
        "jul",
        "aug",
        "sep",
        "oct",
        "nov",
        "dec",
    ]
    .iter()
    .any(|cue| lower.contains(cue))
}

fn round2(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

#[cfg(test)]
pub(crate) fn fixed_now() -> chrono::DateTime<Utc> {
    Utc.from_utc_datetime(
        &NaiveDate::from_ymd_opt(2026, 12, 15)
            .unwrap()
            .and_hms_opt(12, 0, 0)
            .unwrap(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn items(text: &str) -> Vec<ExtractedItem> {
        extract_items(text, fixed_now())
    }

    fn one(text: &str, kind: ItemKind) -> ExtractedItem {
        let found: Vec<_> = items(text)
            .into_iter()
            .filter(|item| item.kind == kind)
            .collect();
        assert_eq!(
            found.len(),
            1,
            "expected one {kind:?} in {text:?}, got {found:?}"
        );
        found.into_iter().next().unwrap()
    }

    fn assert_conf(actual: f64, expected: f64) {
        assert!(
            (actual - expected).abs() < 0.001,
            "confidence {actual} != {expected}"
        );
    }

    #[test]
    fn reference_day_is_tuesday() {
        assert_eq!(fixed_now().weekday(), Weekday::Tue);
    }

    #[test]
    fn next_tuesday_at_3() {
        let date = one("next Tuesday at 3", ItemKind::Date);
        let time = one("next Tuesday at 3", ItemKind::Time);
        assert_eq!(date.normalized.as_deref(), Some("2026-12-22"));
        assert_eq!(date.raw_text, "next Tuesday");
        assert_conf(date.confidence, CONF_NEXT_WEEKDAY);
        assert_eq!(time.normalized.as_deref(), Some("15:00"));
        assert_eq!(time.raw_text, "at 3");
        assert_conf(time.confidence, CONF_TIME_BARE);
    }

    #[test]
    fn end_of_january_rolls_to_next_year() {
        let date = one("end of January", ItemKind::Date);
        assert_eq!(date.normalized.as_deref(), Some("2027-01-31"));
        assert_conf(date.confidence, CONF_END_OF);
    }

    #[test]
    fn end_of_january_stays_when_still_ahead() {
        let now = Utc.from_utc_datetime(
            &NaiveDate::from_ymd_opt(2026, 1, 10)
                .unwrap()
                .and_hms_opt(9, 0, 0)
                .unwrap(),
        );
        let found = extract_items("end of January", now);
        assert_eq!(found[0].normalized.as_deref(), Some("2026-01-31"));
    }

    #[test]
    fn end_of_the_month() {
        let date = one("end of the month", ItemKind::Date);
        assert_eq!(date.normalized.as_deref(), Some("2026-12-31"));
        assert_eq!(date.raw_text, "end of the month");
    }

    #[test]
    fn jan_5_rolls_forward() {
        let date = one("Jan 5", ItemKind::Date);
        assert_eq!(date.normalized.as_deref(), Some("2027-01-05"));
        assert_conf(date.confidence, CONF_MONTH_DAY);
    }

    #[test]
    fn explicit_year_stays_in_the_past() {
        let date = one("Jan 5, 2026", ItemKind::Date);
        assert_eq!(date.normalized.as_deref(), Some("2026-01-05"));
        assert_conf(date.confidence, CONF_EXPLICIT_YEAR);
    }

    #[test]
    fn tomorrow_and_today_at_5pm() {
        let tomorrow = one("tomorrow", ItemKind::Date);
        assert_eq!(tomorrow.normalized.as_deref(), Some("2026-12-16"));
        let date = one("today at 5pm", ItemKind::Date);
        let time = one("today at 5pm", ItemKind::Time);
        assert_eq!(date.normalized.as_deref(), Some("2026-12-15"));
        assert_eq!(time.normalized.as_deref(), Some("17:00"));
        assert_conf(time.confidence, CONF_TIME_AMPM);
    }

    #[test]
    fn in_three_days() {
        let date = one("in 3 days", ItemKind::Date);
        assert_eq!(date.normalized.as_deref(), Some("2026-12-18"));
        assert_conf(date.confidence, CONF_IN_DAYS);
    }

    #[test]
    fn numeric_us_date() {
        let date = one("meet on 1/5/2027", ItemKind::Date);
        assert_eq!(date.normalized.as_deref(), Some("2027-01-05"));
        assert_conf(date.confidence, CONF_NUMERIC);
    }

    #[test]
    fn iso_date() {
        let date = one("hold 2026-12-20 for me", ItemKind::Date);
        assert_eq!(date.normalized.as_deref(), Some("2026-12-20"));
        assert_conf(date.confidence, CONF_ISO);
    }

    #[test]
    fn dollar_amount_with_cents() {
        let amount = one("total $45.20", ItemKind::Amount);
        assert_eq!(amount.normalized.as_deref(), Some("45.20"));
        assert_eq!(amount.raw_text, "$45.20");
        assert_conf(amount.confidence, CONF_AMOUNT_CENTS);
    }

    #[test]
    fn dollar_amount_with_commas() {
        let amount = one("balance $1,234.56", ItemKind::Amount);
        assert_eq!(amount.normalized.as_deref(), Some("1234.56"));
    }

    #[test]
    fn dollars_word() {
        let amount = one("that was 12.50 dollars", ItemKind::Amount);
        assert_eq!(amount.normalized.as_deref(), Some("12.50"));
        assert_conf(amount.confidence, CONF_AMOUNT_WORD);
    }

    #[test]
    fn whole_dollar_amount() {
        let amount = one("about $20", ItemKind::Amount);
        assert_eq!(amount.normalized.as_deref(), Some("20.00"));
        assert_conf(amount.confidence, CONF_AMOUNT_WHOLE);
    }

    #[test]
    fn bill_due_date_and_amount() {
        let text = "Amount due: $45.20. Due Jan 5";
        let amount = one(text, ItemKind::Amount);
        let due = one(text, ItemKind::DueDate);
        assert_eq!(amount.normalized.as_deref(), Some("45.20"));
        assert_eq!(due.normalized.as_deref(), Some("2027-01-05"));
        assert_conf(due.confidence, CONF_MONTH_DAY + CONF_DUE_BOOST);
        assert!(items(text).iter().all(|item| item.kind != ItemKind::Date));
    }

    #[test]
    fn due_by_end_of_january() {
        let due = one("pay by end of January", ItemKind::DueDate);
        assert_eq!(due.normalized.as_deref(), Some("2027-01-31"));
    }

    #[test]
    fn sender_from_line() {
        let sender = one("Electric bill from North Grid.", ItemKind::Sender);
        assert_eq!(sender.raw_text, "North Grid");
        assert_conf(sender.confidence, CONF_SENDER_FROM);
    }

    #[test]
    fn sender_all_caps_header() {
        let sender = one("NORTH GRID\nAmount due $10.00", ItemKind::Sender);
        assert_eq!(sender.raw_text, "NORTH GRID");
        assert_conf(sender.confidence, CONF_SENDER_CAPS);
    }

    #[test]
    fn task_remember_to() {
        let task = one("Remember to pay the water bill", ItemKind::Task);
        assert_eq!(task.raw_text, "Remember to pay the water bill");
        assert_conf(task.confidence, CONF_TASK_REMEMBER);
    }

    #[test]
    fn task_leading_title_dentist() {
        let text = "Dentist next Tuesday at 3";
        let task = one(text, ItemKind::Task);
        assert_eq!(task.raw_text, "Dentist");
        assert_conf(task.confidence, CONF_TASK_TITLE);
        assert_eq!(
            one(text, ItemKind::Date).normalized.as_deref(),
            Some("2026-12-22")
        );
    }

    #[test]
    fn verb_task_stops_before_a_date() {
        let task = one("Pay the electric bill by Jan 5", ItemKind::Task);
        assert_eq!(task.raw_text, "Pay the electric bill");
        assert_eq!(
            one("Pay the electric bill by Jan 5", ItemKind::DueDate)
                .normalized
                .as_deref(),
            Some("2027-01-05")
        );
    }

    #[test]
    fn empty_text_extracts_nothing() {
        assert!(items("   ").is_empty());
    }

    #[test]
    fn confidence_stays_inside_zero_and_one() {
        let text =
            "Dentist next Tuesday at 3pm. From North Grid. Amount due $45.20. Due Jan 5, 2026.";
        let found = items(text);
        assert!(found.len() >= 4);
        for item in found {
            assert!((0.0..=1.0).contains(&item.confidence));
        }
    }

    #[test]
    fn explicit_am_and_pm() {
        assert_eq!(
            one("at 3pm", ItemKind::Time).normalized.as_deref(),
            Some("15:00")
        );
        assert_eq!(
            one("at 3am", ItemKind::Time).normalized.as_deref(),
            Some("03:00")
        );
        assert_eq!(
            one("at 15:00", ItemKind::Time).normalized.as_deref(),
            Some("15:00")
        );
        assert_conf(one("at 15:00", ItemKind::Time).confidence, CONF_TIME_24H);
    }

    #[test]
    fn minutes_raise_bare_afternoon_confidence() {
        let time = one("at 3:30", ItemKind::Time);
        assert_eq!(time.normalized.as_deref(), Some("15:30"));
        assert_conf(time.confidence, CONF_TIME_WITH_MINUTES);
    }

    #[test]
    fn no_amount_false_positive_on_a_year() {
        let found = items("Jan 5, 2026");
        assert!(found.iter().all(|item| item.kind != ItemKind::Amount));
        assert_eq!(found.len(), 1);
    }

    #[test]
    fn multiline_ocr_bill() {
        let text = "NORTH GRID\nAmount due $45.20\nDue date: Jan 5\n";
        let found = items(text);
        assert_eq!(one(text, ItemKind::Sender).raw_text, "NORTH GRID");
        assert_eq!(
            one(text, ItemKind::Amount).normalized.as_deref(),
            Some("45.20")
        );
        assert_eq!(
            one(text, ItemKind::DueDate).normalized.as_deref(),
            Some("2027-01-05")
        );
        assert!(found.iter().any(|item| item.kind == ItemKind::DueDate));
    }

    #[test]
    fn tonight_is_today() {
        let date = one("tonight", ItemKind::Date);
        assert_eq!(date.normalized.as_deref(), Some("2026-12-15"));
    }

    #[test]
    fn on_friday_is_upcoming_friday() {
        let date = one("on Friday", ItemKind::Date);
        assert_eq!(date.normalized.as_deref(), Some("2026-12-18"));
    }
}
