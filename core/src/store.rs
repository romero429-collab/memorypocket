//! On-device JSON document with versioned, reversible migrations.
//!
//! Version 0 is an empty object. Version 1 adds the collections. Version 2
//! adds settings. Moving down drops the fields that version introduced.
//! Captures survive a round trip between version 1 and version 2. Settings do
//! not: the downward step removes them, and the upward step writes defaults.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::model::{Bill, Capture, CoreError, Event, IncomeEntry, Reminder, Settings};

pub const CURRENT_SCHEMA: u32 = 2;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Document {
    pub schema_version: u32,
    pub captures: Vec<Capture>,
    pub events: Vec<Event>,
    pub reminders: Vec<Reminder>,
    pub bills: Vec<Bill>,
    pub income: Vec<IncomeEntry>,
    pub settings: Settings,
}

impl Document {
    pub fn empty() -> Self {
        Self {
            schema_version: CURRENT_SCHEMA,
            captures: Vec::new(),
            events: Vec::new(),
            reminders: Vec::new(),
            bills: Vec::new(),
            income: Vec::new(),
            settings: Settings::default(),
        }
    }

    /// Delete a capture and the events, reminders, and bills that came from it.
    pub fn delete_capture(&mut self, id: &str) -> bool {
        let before = self.captures.len();
        self.captures.retain(|capture| capture.id != id);
        if self.captures.len() == before {
            return false;
        }
        self.events.retain(|event| event.capture_id != id);
        self.reminders.retain(|reminder| reminder.capture_id != id);
        self.bills.retain(|bill| bill.capture_id != id);
        true
    }
}

/// Move `doc` to `target`. `target` cannot be newer than [`CURRENT_SCHEMA`].
pub fn migrate(doc: &mut Value, target: u32) -> Result<(), CoreError> {
    if target > CURRENT_SCHEMA {
        return Err(CoreError::Migration(format!(
            "schema version {target} is newer than this build ({CURRENT_SCHEMA})"
        )));
    }
    if !doc.is_object() {
        return Err(CoreError::Migration(
            "the store document must be a JSON object".into(),
        ));
    }
    let mut current = match doc.get("schema_version") {
        None => 0,
        Some(value) => value
            .as_u64()
            .ok_or_else(|| CoreError::Migration("schema_version must be an integer".into()))?
            as u32,
    };
    if current > CURRENT_SCHEMA {
        return Err(CoreError::Migration(format!(
            "document schema {current} is newer than this build ({CURRENT_SCHEMA})"
        )));
    }
    while current < target {
        step_up(doc, current)?;
        current += 1;
    }
    while current > target {
        step_down(doc, current)?;
        current -= 1;
    }
    Ok(())
}

/// Read a document, migrating it forward to [`CURRENT_SCHEMA`].
pub fn load_document(bytes: &str) -> Result<Document, CoreError> {
    let mut value: Value =
        serde_json::from_str(bytes).map_err(|err| CoreError::Message(err.to_string()))?;
    migrate(&mut value, CURRENT_SCHEMA)?;
    serde_json::from_value(value).map_err(|err| CoreError::Message(err.to_string()))
}

fn step_up(doc: &mut Value, from: u32) -> Result<(), CoreError> {
    let object = object_mut(doc)?;
    match from {
        0 => {
            object.insert("schema_version".into(), json!(1));
            for key in ["captures", "events", "reminders", "bills", "income"] {
                object.entry(key.to_string()).or_insert_with(|| json!([]));
            }
            Ok(())
        }
        1 => {
            object.insert("schema_version".into(), json!(2));
            if !object.contains_key("settings") {
                let settings = serde_json::to_value(Settings::default())
                    .map_err(|err| CoreError::Migration(err.to_string()))?;
                object.insert("settings".into(), settings);
            }
            Ok(())
        }
        other => Err(CoreError::Migration(format!(
            "no upward step from version {other}"
        ))),
    }
}

fn step_down(doc: &mut Value, from: u32) -> Result<(), CoreError> {
    let object = object_mut(doc)?;
    match from {
        2 => {
            object.remove("settings");
            object.insert("schema_version".into(), json!(1));
            Ok(())
        }
        1 => {
            for key in ["captures", "events", "reminders", "bills", "income"] {
                object.remove(key);
            }
            object.insert("schema_version".into(), json!(0));
            Ok(())
        }
        other => Err(CoreError::Migration(format!(
            "no downward step from version {other}"
        ))),
    }
}

fn object_mut(doc: &mut Value) -> Result<&mut serde_json::Map<String, Value>, CoreError> {
    doc.as_object_mut()
        .ok_or_else(|| CoreError::Migration("the store document must be a JSON object".into()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::extract::fixed_now;
    use crate::model::CaptureKind;
    use chrono::NaiveDate;
    use serde_json::json;

    fn sample_capture() -> Capture {
        Capture {
            id: "cap_keep".into(),
            kind: CaptureKind::Audio,
            created_at: fixed_now(),
            text: Some("next Tuesday".into()),
            local_path: Some("file://local/note.m4a".into()),
            keep_original: true,
            items: Vec::new(),
        }
    }

    #[test]
    fn migrate_up_and_down_keeps_captures() {
        let mut doc = json!({"schema_version": 0});
        migrate(&mut doc, 2).unwrap();
        doc["captures"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::to_value(sample_capture()).unwrap());
        doc["settings"]["read_reminders_aloud"] = json!(true);
        migrate(&mut doc, 1).unwrap();
        assert!(doc.get("settings").is_none());
        assert_eq!(doc["captures"][0]["id"], "cap_keep");
        migrate(&mut doc, 2).unwrap();
        let loaded: Document = serde_json::from_value(doc).unwrap();
        assert_eq!(loaded.schema_version, 2);
        assert_eq!(loaded.captures.len(), 1);
        assert_eq!(loaded.captures[0].id, "cap_keep");
        assert!(loaded.captures[0].keep_original);
        assert_eq!(loaded.settings, Settings::default());
    }

    #[test]
    fn migrate_rejects_a_future_version() {
        let mut doc = json!({"schema_version": 9});
        let error = migrate(&mut doc, CURRENT_SCHEMA).unwrap_err();
        assert!(error.to_string().contains("newer"));
    }

    #[test]
    fn missing_version_migrates_from_zero() {
        let mut doc = json!({});
        migrate(&mut doc, 2).unwrap();
        assert_eq!(doc["schema_version"], 2);
        assert!(doc["captures"].as_array().unwrap().is_empty());
        assert!(doc.get("settings").is_some());
    }

    #[test]
    fn delete_capture_removes_linked_items() {
        let mut document = Document::empty();
        document.captures.push(sample_capture());
        document.reminders.push(Reminder {
            id: "cap_keep_reminder".into(),
            capture_id: "cap_keep".into(),
            title: "next Tuesday".into(),
            due_at: fixed_now(),
            read_aloud: false,
            done: false,
            confidence: 0.66,
        });
        document.bills.push(Bill {
            id: "other_bill".into(),
            capture_id: "cap_other".into(),
            payee: "City Water".into(),
            amount_cents: 3000,
            due_on: NaiveDate::from_ymd_opt(2026, 12, 20).unwrap(),
            paid: false,
            confidence: 0.9,
        });
        assert!(document.delete_capture("cap_keep"));
        assert!(document.captures.is_empty());
        assert!(document.reminders.is_empty());
        assert_eq!(document.bills.len(), 1);
        assert!(!document.delete_capture("cap_keep"));
    }

    #[test]
    fn load_document_upgrades_version_one() {
        let raw = r#"{"schema_version":1,"captures":[],"events":[],"reminders":[],"bills":[],"income":[]}"#;
        let document = load_document(raw).unwrap();
        assert_eq!(document.schema_version, 2);
        assert_eq!(document.settings.nudge_interval_minutes, 15);
        assert_eq!(document.settings.overdraft_cushion_cents, 10_000);
    }
}
