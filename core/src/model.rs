//! Domain types stored on the device.

use serde::{Deserialize, Serialize};

/// How a capture was taken.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CaptureKind {
    Photo,
    Audio,
    Video,
}

/// What the rules engine found in a capture.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ItemKind {
    Date,
    Time,
    Amount,
    DueDate,
    Sender,
    Task,
}

/// Calendar app a confirmed event can be copied to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CalendarTarget {
    Apple,
    Google,
    Samsung,
}

/// Payday setting. `None` means no regular payday.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PaydayMode {
    None,
    Regular,
}

/// Weekday name stored in settings and JSON.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum WeekdayName {
    Monday,
    Tuesday,
    Wednesday,
    Thursday,
    Friday,
    Saturday,
    Sunday,
}

/// One photo, sound, or (later) video kept on the device.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Capture {
    pub id: String,
    pub kind: CaptureKind,
    pub created_at: chrono::DateTime<chrono::Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_path: Option<String>,
    pub keep_original: bool,
    pub items: Vec<ExtractedItem>,
}

/// One fact pulled from a capture, with a confidence score from 0 to 1.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExtractedItem {
    pub id: String,
    pub kind: ItemKind,
    pub raw_text: String,
    pub normalized: Option<String>,
    pub confidence: f64,
}

/// Whether a calendar copy is an event or a reminder.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CalendarCopyKind {
    Event,
    Reminder,
}

/// A confirmed event or reminder copied into a calendar on this phone.
/// `native_id` is the id the phone calendar store assigned. It stays on the
/// device and is used so a retry does not write a second copy.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CalendarCopy {
    pub item_id: String,
    pub item_kind: CalendarCopyKind,
    pub calendar_id: String,
    pub native_id: String,
}

/// A calendar event created from a capture.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Event {
    pub id: String,
    pub capture_id: String,
    pub title: String,
    pub starts_at: chrono::DateTime<chrono::Utc>,
    pub ends_at: chrono::DateTime<chrono::Utc>,
    pub targets: Vec<CalendarTarget>,
    pub confidence: f64,
}

/// A reminder created from a capture.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reminder {
    pub id: String,
    pub capture_id: String,
    pub title: String,
    pub due_at: chrono::DateTime<chrono::Utc>,
    pub read_aloud: bool,
    pub done: bool,
    pub confidence: f64,
}

/// A bill created from a capture.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Bill {
    pub id: String,
    pub capture_id: String,
    pub payee: String,
    pub amount_cents: i64,
    pub due_on: chrono::NaiveDate,
    pub paid: bool,
    pub confidence: f64,
}

/// Money the person expects to receive.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IncomeEntry {
    pub id: String,
    pub label: String,
    pub amount_cents: i64,
    pub expected_on: chrono::NaiveDate,
    /// Stored for a later release. Week 1 counts the dated row only.
    pub recurring: bool,
}

/// Choices saved on the device. See the README for ranges.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Settings {
    pub nudge_interval_minutes: u32,
    pub max_nudges_per_day: u32,
    pub overdraft_cushion_cents: i64,
    pub payday_mode: PaydayMode,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payday_weekday: Option<WeekdayName>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub payday_amount_cents: Option<i64>,
    pub keep_originals: bool,
    pub slide_direction_swap: bool,
    pub one_handed_mode: bool,
    pub read_reminders_aloud: bool,
    pub calendar_targets: Vec<CalendarTarget>,
    /// Coming later. Must stay false in this version.
    pub local_ai_fallback: bool,
    /// Coming later. Must stay false in this version.
    pub ollama_connection: bool,
    /// Coming later. Must stay false in this version.
    pub ai_gateway: bool,
    /// Coming later (v1.1). Must stay false in this version.
    pub video_enabled: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            nudge_interval_minutes: 15,
            max_nudges_per_day: 8,
            overdraft_cushion_cents: 10_000,
            payday_mode: PaydayMode::None,
            payday_weekday: None,
            payday_amount_cents: None,
            keep_originals: true,
            slide_direction_swap: false,
            one_handed_mode: false,
            read_reminders_aloud: false,
            calendar_targets: Vec::new(),
            local_ai_fallback: false,
            ollama_connection: false,
            ai_gateway: false,
            video_enabled: false,
        }
    }
}

/// Why the core rejected a call.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CoreError {
    InvalidSettings(String),
    Migration(String),
    Message(String),
}

impl std::fmt::Display for CoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            CoreError::InvalidSettings(msg) => write!(f, "invalid settings: {msg}"),
            CoreError::Migration(msg) => write!(f, "migration: {msg}"),
            CoreError::Message(msg) => write!(f, "message: {msg}"),
        }
    }
}

impl std::error::Error for CoreError {}

impl Settings {
    /// Check ranges. Coming-later switches cannot be turned on yet.
    pub fn validate(&self) -> Result<(), CoreError> {
        if !(5..=180).contains(&self.nudge_interval_minutes) {
            return Err(CoreError::InvalidSettings(
                "nudge interval must be from 5 to 180 minutes".into(),
            ));
        }
        if self.max_nudges_per_day > 24 {
            return Err(CoreError::InvalidSettings(
                "maximum nudges per day must be from 0 to 24".into(),
            ));
        }
        if !(0..=500_000).contains(&self.overdraft_cushion_cents) {
            return Err(CoreError::InvalidSettings(
                "overdraft cushion must be from $0 to $5000".into(),
            ));
        }
        match self.payday_mode {
            PaydayMode::None => {
                if self.payday_weekday.is_some() || self.payday_amount_cents.is_some() {
                    return Err(CoreError::InvalidSettings(
                        "payday weekday and amount are only used when payday mode is regular"
                            .into(),
                    ));
                }
            }
            PaydayMode::Regular => {
                if self.payday_weekday.is_none() {
                    return Err(CoreError::InvalidSettings(
                        "regular payday needs a weekday".into(),
                    ));
                }
                match self.payday_amount_cents {
                    Some(amount) if (0..=100_000_000).contains(&amount) => {}
                    _ => {
                        return Err(CoreError::InvalidSettings(
                            "regular payday amount must be from $0 to $1000000".into(),
                        ));
                    }
                }
            }
        }
        if self.calendar_targets.len()
            != self
                .calendar_targets
                .iter()
                .collect::<std::collections::BTreeSet<_>>()
                .len()
        {
            return Err(CoreError::InvalidSettings(
                "calendar targets must not repeat".into(),
            ));
        }
        if self.local_ai_fallback || self.ollama_connection || self.ai_gateway || self.video_enabled
        {
            return Err(CoreError::InvalidSettings(
                "local AI, Ollama, the AI gateway, and video are not available in this version"
                    .into(),
            ));
        }
        Ok(())
    }
}

pub(crate) fn clip(text: &str, max_chars: usize) -> String {
    let trimmed = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let count = trimmed.chars().count();
    if count <= max_chars {
        return trimmed;
    }
    let cropped: String = trimmed.chars().take(max_chars.saturating_sub(3)).collect();
    format!("{cropped}...")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_settings_are_valid() {
        Settings::default().validate().unwrap();
    }

    #[test]
    fn nudge_interval_rejects_out_of_range() {
        let mut settings = Settings::default();
        settings.nudge_interval_minutes = 4;
        assert!(settings.validate().is_err());
        settings.nudge_interval_minutes = 181;
        assert!(settings.validate().is_err());
    }

    #[test]
    fn max_nudges_reject_above_24() {
        let mut settings = Settings::default();
        settings.max_nudges_per_day = 25;
        assert!(settings.validate().is_err());
        settings.max_nudges_per_day = 0;
        assert!(settings.validate().is_ok());
    }

    #[test]
    fn cushion_rejects_out_of_range() {
        let mut settings = Settings::default();
        settings.overdraft_cushion_cents = -1;
        assert!(settings.validate().is_err());
        settings.overdraft_cushion_cents = 500_001;
        assert!(settings.validate().is_err());
    }

    #[test]
    fn regular_payday_needs_weekday_and_amount() {
        let mut settings = Settings::default();
        settings.payday_mode = PaydayMode::Regular;
        assert!(settings.validate().is_err());
        settings.payday_weekday = Some(WeekdayName::Friday);
        settings.payday_amount_cents = Some(80_000);
        assert!(settings.validate().is_ok());
    }

    #[test]
    fn coming_later_flags_must_stay_off() {
        let mut settings = Settings::default();
        settings.video_enabled = true;
        assert!(settings.validate().is_err());
        settings.video_enabled = false;
        settings.local_ai_fallback = true;
        assert!(settings.validate().is_err());
    }

    #[test]
    fn settings_json_roundtrip() {
        let settings = Settings::default();
        let json = serde_json::to_string(&settings).unwrap();
        let back: Settings = serde_json::from_str(&json).unwrap();
        assert_eq!(back, settings);
        assert!(json.contains("\"nudge_interval_minutes\":15"));
        assert!(json.contains("\"overdraft_cushion_cents\":10000"));
        assert!(json.contains("\"keep_originals\":true"));
    }
}
