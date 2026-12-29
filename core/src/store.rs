//! On-device JSON document with versioned, reversible migrations.
//!
//! Version 0 is an empty object. Version 1 adds the collections. Version 2
//! adds settings. Version 3 adds calendar copies. Moving down drops the
//! fields that version introduced. Captures survive a round trip. Settings
//! do not survive a drop to version 1: the downward step removes them, and
//! the upward step writes defaults. Calendar copies do not survive a drop
//! to version 2.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use crate::model::{
    Bill, CalendarCopy, Capture, CoreError, Event, IncomeEntry, Reminder, Settings,
};

pub const CURRENT_SCHEMA: u32 = 3;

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
    #[serde(default)]
    pub calendar_copies: Vec<CalendarCopy>,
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
            calendar_copies: Vec::new(),
        }
    }

    /// Delete a capture and the events, reminders, bills, and calendar copies
    /// that came from it. Native calendar rows are removed by the phone, using
    /// the copies returned before this call.
    pub fn delete_capture(&mut self, id: &str) -> bool {
        let before = self.captures.len();
        self.captures.retain(|capture| capture.id != id);
        if self.captures.len() == before {
            return false;
        }
        let mut removed_ids: Vec<String> = self
            .events
            .iter()
            .filter(|event| event.capture_id == id)
            .map(|event| event.id.clone())
            .collect();
        removed_ids.extend(
            self.reminders
                .iter()
                .filter(|reminder| reminder.capture_id == id)
                .map(|reminder| reminder.id.clone()),
        );
        self.events.retain(|event| event.capture_id != id);
        self.reminders.retain(|reminder| reminder.capture_id != id);
        self.bills.retain(|bill| bill.capture_id != id);
        self.calendar_copies
            .retain(|copy| !removed_ids.iter().any(|item_id| item_id == &copy.item_id));
        true
    }

    /// Mark a reminder done or not done. Returns false when the id is missing.
    pub fn set_reminder_done(&mut self, id: &str, done: bool) -> bool {
        if let Some(reminder) = self.reminders.iter_mut().find(|reminder| reminder.id == id) {
            reminder.done = done;
            true
        } else {
            false
        }
    }

    /// Remember a native calendar id. A retry with the same item and calendar
    /// replaces the stored native id instead of adding a second row.
    pub fn upsert_calendar_copy(&mut self, copy: CalendarCopy) -> Result<(), CoreError> {
        if copy.item_id.trim().is_empty()
            || copy.calendar_id.trim().is_empty()
            || copy.native_id.trim().is_empty()
        {
            return Err(CoreError::Message(
                "calendar copy needs an item id, a calendar id, and a native id".into(),
            ));
        }
        let item_exists = match copy.item_kind {
            crate::model::CalendarCopyKind::Event => {
                self.events.iter().any(|event| event.id == copy.item_id)
            }
            crate::model::CalendarCopyKind::Reminder => self
                .reminders
                .iter()
                .any(|reminder| reminder.id == copy.item_id),
        };
        if !item_exists {
            return Err(CoreError::Message(
                "calendar copy item is not in this pocket".into(),
            ));
        }
        if let Some(existing) = self.calendar_copies.iter_mut().find(|row| {
            row.item_id == copy.item_id
                && row.calendar_id == copy.calendar_id
                && row.item_kind == copy.item_kind
        }) {
            *existing = copy;
        } else {
            self.calendar_copies.push(copy);
        }
        Ok(())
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
        2 => {
            object.insert("schema_version".into(), json!(3));
            object
                .entry("calendar_copies".to_string())
                .or_insert_with(|| json!([]));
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
        3 => {
            object.remove("calendar_copies");
            object.insert("schema_version".into(), json!(2));
            Ok(())
        }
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
        migrate(&mut doc, 3).unwrap();
        doc["captures"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::to_value(sample_capture()).unwrap());
        doc["settings"]["read_reminders_aloud"] = json!(true);
        migrate(&mut doc, 1).unwrap();
        assert!(doc.get("settings").is_none());
        assert!(doc.get("calendar_copies").is_none());
        assert_eq!(doc["captures"][0]["id"], "cap_keep");
        migrate(&mut doc, 3).unwrap();
        let loaded: Document = serde_json::from_value(doc).unwrap();
        assert_eq!(loaded.schema_version, 3);
        assert_eq!(loaded.captures.len(), 1);
        assert_eq!(loaded.captures[0].id, "cap_keep");
        assert!(loaded.captures[0].keep_original);
        assert_eq!(loaded.settings, Settings::default());
        assert!(loaded.calendar_copies.is_empty());
    }

    #[test]
    fn version_two_store_keeps_captures_when_upgraded() {
        let mut doc = json!({
            "schema_version": 2,
            "captures": [serde_json::to_value(sample_capture()).unwrap()],
            "events": [],
            "reminders": [],
            "bills": [],
            "income": [],
            "settings": Settings::default()
        });
        migrate(&mut doc, 3).unwrap();
        assert_eq!(doc["schema_version"], 3);
        assert_eq!(doc["captures"][0]["id"], "cap_keep");
        assert!(doc["calendar_copies"].as_array().unwrap().is_empty());
        migrate(&mut doc, 2).unwrap();
        assert_eq!(doc["schema_version"], 2);
        assert!(doc.get("calendar_copies").is_none());
        assert_eq!(doc["captures"][0]["id"], "cap_keep");
        assert!(doc.get("settings").is_some());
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
        migrate(&mut doc, 3).unwrap();
        assert_eq!(doc["schema_version"], 3);
        assert!(doc["captures"].as_array().unwrap().is_empty());
        assert!(doc.get("settings").is_some());
        assert!(doc["calendar_copies"].as_array().unwrap().is_empty());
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
        document.calendar_copies.push(crate::model::CalendarCopy {
            item_id: "cap_keep_reminder".into(),
            item_kind: crate::model::CalendarCopyKind::Reminder,
            calendar_id: "cal_home".into(),
            native_id: "native_r".into(),
        });
        assert!(document.delete_capture("cap_keep"));
        assert!(document.captures.is_empty());
        assert!(document.reminders.is_empty());
        assert!(document.calendar_copies.is_empty());
        assert_eq!(document.bills.len(), 1);
        assert!(!document.delete_capture("cap_keep"));
    }

    #[test]
    fn load_document_upgrades_version_one() {
        let raw = r#"{"schema_version":1,"captures":[],"events":[],"reminders":[],"bills":[],"income":[]}"#;
        let document = load_document(raw).unwrap();
        assert_eq!(document.schema_version, 3);
        assert_eq!(document.settings.nudge_interval_minutes, 15);
        assert_eq!(document.settings.overdraft_cushion_cents, 10_000);
        assert!(document.calendar_copies.is_empty());
    }

    #[test]
    fn load_document_upgrades_version_two() {
        let raw = r#"{"schema_version":2,"captures":[],"events":[],"reminders":[{"id":"r1","capture_id":"c1","title":"Dentist","due_at":"2026-12-22T15:00:00Z","read_aloud":false,"done":false,"confidence":0.62}],"bills":[],"income":[],"settings":{"nudge_interval_minutes":15,"max_nudges_per_day":8,"overdraft_cushion_cents":10000,"payday_mode":"none","keep_originals":true,"slide_direction_swap":false,"one_handed_mode":false,"read_reminders_aloud":false,"calendar_targets":[],"local_ai_fallback":false,"ollama_connection":false,"ai_gateway":false,"video_enabled":false}}"#;
        let document = load_document(raw).unwrap();
        assert_eq!(document.schema_version, 3);
        assert_eq!(document.reminders.len(), 1);
        assert!(!document.reminders[0].done);
        assert!(document.calendar_copies.is_empty());
    }
}
