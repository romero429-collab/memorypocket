//! JSON envelope between the phone and the core.
//!
//! The three bridge messages (`capture.submitted`, `extraction.result`,
//! `schedule.create`) stay as specified in `schemas/`. This module wraps them
//! in a `core.request` / `core.response` pair so one call can carry the
//! document, the device time zone, and the result. The core does not touch
//! the filesystem. The phone saves the returned document.

use chrono::{DateTime, NaiveDate, Utc};
use serde_json::{json, Map, Value};

use crate::messages::CaptureSubmitted;
use crate::model::{Capture, CoreError, IncomeEntry, Settings};
use crate::money::{plan, PlannerInput};
use crate::pipeline::TaskManager;
use crate::schedule::plan_nudges;
use crate::store::{load_document, Document};

const RESPONSE_TYPE: &str = "core.response";
const RESPONSE_VERSION: &str = "1";

/// Run one request. Always returns a JSON object. Failures set `ok` to false.
pub fn dispatch(request_json: &str) -> String {
    let value = match dispatch_value(request_json) {
        Ok(value) => value,
        Err(err) => error_value(&err.to_string()),
    };
    serde_json::to_string(&value).unwrap_or_else(|_| {
        "{\"type\":\"core.response\",\"version\":\"1\",\"ok\":false,\"error\":\"could not encode the response\"}"
            .to_string()
    })
}

fn dispatch_value(request_json: &str) -> Result<Value, CoreError> {
    let request: Value =
        serde_json::from_str(request_json).map_err(|err| CoreError::Message(err.to_string()))?;
    let obj = request
        .as_object()
        .ok_or_else(|| CoreError::Message("request must be a JSON object".into()))?;
    let kind = obj.get("type").and_then(Value::as_str).unwrap_or("");
    if kind != "core.request" {
        return Err(CoreError::Message("type must be core.request".into()));
    }
    let version = obj.get("version").and_then(Value::as_str).unwrap_or("");
    if version != "1" {
        return Err(CoreError::Message("version must be 1".into()));
    }
    let op = obj.get("op").and_then(Value::as_str).unwrap_or("");
    match op {
        "store.empty" => Ok(ok_body(json!({ "document": Document::empty() }))),
        "capture.submitted" => capture_submitted(obj),
        "schedule.commit" => schedule_commit(obj),
        "capture.delete" => capture_delete(obj),
        "settings.save" => settings_save(obj),
        "income.upsert" => income_upsert(obj),
        "income.delete" => income_delete(obj),
        "money.plan" => money_plan(obj),
        "nudges.plan" => nudges_plan(obj),
        "reminder.done" => reminder_done(obj),
        "calendar.copies.save" => calendar_copies_save(obj),
        other => Err(CoreError::Message(format!("unknown op {other}"))),
    }
}

fn capture_submitted(obj: &Map<String, Value>) -> Result<Value, CoreError> {
    let document = read_document(obj)?;
    document.settings.validate()?;
    let message = obj
        .get("message")
        .ok_or_else(|| CoreError::Message("message is required".into()))?;
    let submitted: CaptureSubmitted = serde_json::from_value(message.clone())
        .map_err(|err| CoreError::Message(err.to_string()))?;
    let now = read_now(obj, submitted.created_at)?;
    let offset = read_i32(obj.get("utc_offset_minutes"), 0);
    let outcome = TaskManager::new().run_at(submitted, now, &document.settings, offset)?;
    Ok(ok_body(json!({
        "document": document,
        "capture": outcome.capture,
        "extraction": outcome.extraction,
        "schedule": outcome.schedule,
    })))
}

fn schedule_commit(obj: &Map<String, Value>) -> Result<Value, CoreError> {
    let mut document = read_document(obj)?;
    document.settings.validate()?;
    let mut capture: Capture = read_typed(obj, "capture")?;
    let schedule_value = obj
        .get("schedule")
        .ok_or_else(|| CoreError::Message("schedule is required".into()))?
        .clone();
    let schedule: crate::messages::ScheduleCreate = serde_json::from_value(schedule_value)
        .map_err(|err| CoreError::Message(err.to_string()))?;
    if schedule.capture_id != capture.id {
        return Err(CoreError::Message(
            "schedule capture_id must match the capture".into(),
        ));
    }
    let include = read_ids(obj.get("include_ids"));
    if !capture.keep_original {
        capture.local_path = None;
    }
    document.delete_capture(&capture.id);
    document.captures.push(capture);
    for event in schedule.events {
        if event.capture_id == schedule.capture_id && include.contains(&event.id) {
            document.events.push(event);
        }
    }
    for reminder in schedule.reminders {
        if reminder.capture_id == schedule.capture_id && include.contains(&reminder.id) {
            document.reminders.push(reminder);
        }
    }
    for bill in schedule.bills {
        if bill.capture_id == schedule.capture_id && include.contains(&bill.id) {
            document.bills.push(bill);
        }
    }
    Ok(ok_body(json!({ "document": document })))
}

fn capture_delete(obj: &Map<String, Value>) -> Result<Value, CoreError> {
    let mut document = read_document(obj)?;
    let id = read_id(obj)?;
    let copies: Vec<crate::model::CalendarCopy> = document
        .events
        .iter()
        .filter(|event| event.capture_id == id)
        .flat_map(|event| {
            document
                .calendar_copies
                .iter()
                .filter(move |copy| copy.item_id == event.id)
                .cloned()
        })
        .chain(
            document
                .reminders
                .iter()
                .filter(|reminder| reminder.capture_id == id)
                .flat_map(|reminder| {
                    document
                        .calendar_copies
                        .iter()
                        .filter(move |copy| copy.item_id == reminder.id)
                        .cloned()
                }),
        )
        .collect();
    let deleted = document.delete_capture(&id);
    Ok(ok_body(json!({
        "document": document,
        "deleted": deleted,
        "calendar_copies": copies,
    })))
}

fn reminder_done(obj: &Map<String, Value>) -> Result<Value, CoreError> {
    let mut document = read_document(obj)?;
    let id = read_id(obj)?;
    let done = obj.get("done").and_then(Value::as_bool).unwrap_or(true);
    let updated = document.set_reminder_done(&id, done);
    if !updated {
        return Err(CoreError::Message("reminder id was not found".into()));
    }
    Ok(ok_body(json!({ "document": document, "updated": updated })))
}

fn calendar_copies_save(obj: &Map<String, Value>) -> Result<Value, CoreError> {
    let mut document = read_document(obj)?;
    let copies: Vec<crate::model::CalendarCopy> = match obj.get("copies") {
        Some(value) => serde_json::from_value(value.clone())
            .map_err(|err| CoreError::Message(err.to_string()))?,
        None => {
            return Err(CoreError::Message("copies is required".into()));
        }
    };
    for copy in copies {
        document.upsert_calendar_copy(copy)?;
    }
    Ok(ok_body(json!({ "document": document })))
}

fn settings_save(obj: &Map<String, Value>) -> Result<Value, CoreError> {
    let mut document = read_document(obj)?;
    let settings: Settings = read_typed(obj, "settings")?;
    settings.validate()?;
    document.settings = settings;
    Ok(ok_body(json!({ "document": document })))
}

fn income_upsert(obj: &Map<String, Value>) -> Result<Value, CoreError> {
    let mut document = read_document(obj)?;
    let entry: IncomeEntry = read_typed(obj, "income")?;
    if entry.id.trim().is_empty() {
        return Err(CoreError::Message("income id is required".into()));
    }
    if entry.label.trim().is_empty() {
        return Err(CoreError::Message("income label is required".into()));
    }
    if !(0..=100_000_000).contains(&entry.amount_cents) {
        return Err(CoreError::Message(
            "income amount must be from $0 to $1000000".into(),
        ));
    }
    if let Some(existing) = document.income.iter_mut().find(|row| row.id == entry.id) {
        *existing = entry;
    } else {
        document.income.push(entry);
    }
    Ok(ok_body(json!({ "document": document })))
}

fn income_delete(obj: &Map<String, Value>) -> Result<Value, CoreError> {
    let mut document = read_document(obj)?;
    let id = read_id(obj)?;
    let before = document.income.len();
    document.income.retain(|row| row.id != id);
    let deleted = document.income.len() != before;
    Ok(ok_body(json!({ "document": document, "deleted": deleted })))
}

fn money_plan(obj: &Map<String, Value>) -> Result<Value, CoreError> {
    let document = read_document(obj)?;
    document.settings.validate()?;
    let today = read_day(obj, "today")?;
    let cash = read_i64(obj.get("cash_on_hand_cents"), 0);
    let snapshot = plan(PlannerInput {
        today,
        cash_on_hand_cents: cash,
        bills: &document.bills,
        income: &document.income,
        settings: &document.settings,
    });
    Ok(ok_body(json!({
        "document": document,
        "money": {
            "horizon": snapshot.horizon,
            "cash_on_hand_cents": snapshot.cash_on_hand_cents,
            "expected_income_cents": snapshot.expected_income_cents,
            "bills_due_cents": snapshot.bills_due_cents,
            "cushion_cents": snapshot.cushion_cents,
            "safe_to_spend_cents": snapshot.safe_to_spend_cents,
        }
    })))
}

fn nudges_plan(obj: &Map<String, Value>) -> Result<Value, CoreError> {
    let document = read_document(obj)?;
    document.settings.validate()?;
    let due_at = read_due(obj)?;
    let planned = plan_nudges(due_at, &document.settings);
    Ok(ok_body(json!({
        "document": document,
        "nudges": planned,
    })))
}

fn read_document(obj: &Map<String, Value>) -> Result<Document, CoreError> {
    match obj.get("document") {
        None | Some(Value::Null) => Ok(Document::empty()),
        Some(value) => {
            let bytes =
                serde_json::to_string(value).map_err(|err| CoreError::Message(err.to_string()))?;
            load_document(&bytes)
        }
    }
}

fn read_typed<T: serde::de::DeserializeOwned>(
    obj: &Map<String, Value>,
    key: &str,
) -> Result<T, CoreError> {
    let value = obj
        .get(key)
        .ok_or_else(|| CoreError::Message(format!("{key} is required")))?;
    serde_json::from_value(value.clone()).map_err(|err| CoreError::Message(err.to_string()))
}

fn read_now(obj: &Map<String, Value>, fallback: DateTime<Utc>) -> Result<DateTime<Utc>, CoreError> {
    match obj.get("now") {
        None | Some(Value::Null) => Ok(fallback),
        Some(value) => {
            serde_json::from_value(value.clone()).map_err(|err| CoreError::Message(err.to_string()))
        }
    }
}

fn read_due(obj: &Map<String, Value>) -> Result<DateTime<Utc>, CoreError> {
    let value = obj
        .get("due_at")
        .ok_or_else(|| CoreError::Message("due_at is required".into()))?;
    serde_json::from_value(value.clone()).map_err(|err| CoreError::Message(err.to_string()))
}

fn read_day(obj: &Map<String, Value>, key: &str) -> Result<NaiveDate, CoreError> {
    let value = obj
        .get(key)
        .ok_or_else(|| CoreError::Message(format!("{key} is required")))?;
    serde_json::from_value(value.clone()).map_err(|err| CoreError::Message(err.to_string()))
}

fn read_id(obj: &Map<String, Value>) -> Result<String, CoreError> {
    let id = obj
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    if id.is_empty() {
        return Err(CoreError::Message("id is required".into()));
    }
    Ok(id)
}

fn read_ids(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

fn read_i32(value: Option<&Value>, default: i32) -> i32 {
    let Some(value) = value else {
        return default;
    };
    value
        .as_i64()
        .map(|n| n.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32)
        .unwrap_or(default)
}

fn read_i64(value: Option<&Value>, default: i64) -> i64 {
    value.and_then(Value::as_i64).unwrap_or(default)
}

fn ok_body(mut body: Value) -> Value {
    let obj = body.as_object_mut().expect("response body is an object");
    obj.insert("type".into(), json!(RESPONSE_TYPE));
    obj.insert("version".into(), json!(RESPONSE_VERSION));
    obj.insert("ok".into(), json!(true));
    body
}

fn error_value(message: &str) -> Value {
    json!({
        "type": RESPONSE_TYPE,
        "version": RESPONSE_VERSION,
        "ok": false,
        "error": message,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::json_schema::validate_instance;
    use crate::model::{Bill, PaydayMode, WeekdayName};
    use chrono::NaiveDate;
    use serde_json::json;

    const EXTRACTION_SCHEMA: &str = include_str!("../../schemas/extraction.result.schema.json");
    const SCHEDULE_SCHEMA: &str = include_str!("../../schemas/schedule.create.schema.json");

    fn call(value: Value) -> Value {
        let raw = serde_json::to_string(&value).unwrap();
        serde_json::from_str(&dispatch(&raw)).unwrap()
    }

    fn dentist_message() -> Value {
        json!({
            "type": "capture.submitted",
            "version": "1",
            "id": "cap_dentist",
            "kind": "audio",
            "created_at": "2026-12-15T12:00:00Z",
            "text": "Dentist next Tuesday at 3",
            "keep_original": true
        })
    }

    #[test]
    fn empty_store_is_schema_v3() {
        let response = call(json!({"type": "core.request", "version": "1", "op": "store.empty"}));
        assert_eq!(response["ok"], true);
        assert_eq!(response["document"]["schema_version"], 3);
        assert!(response["document"]["captures"]
            .as_array()
            .unwrap()
            .is_empty());
        assert_eq!(
            response["document"]["settings"]["nudge_interval_minutes"],
            15
        );
        assert_eq!(response["document"]["settings"]["max_nudges_per_day"], 8);
    }

    #[test]
    fn capture_submitted_matches_the_message_schemas() {
        let response = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "capture.submitted",
            "utc_offset_minutes": 0,
            "now": "2026-12-15T12:00:00Z",
            "message": dentist_message(),
        }));
        assert_eq!(response["ok"], true);
        assert_eq!(response["extraction"]["type"], "extraction.result");
        assert_eq!(response["schedule"]["type"], "schedule.create");
        let extraction_schema: Value = serde_json::from_str(EXTRACTION_SCHEMA).unwrap();
        let schedule_schema: Value = serde_json::from_str(SCHEDULE_SCHEMA).unwrap();
        validate_instance(&extraction_schema, &response["extraction"]).unwrap();
        validate_instance(&schedule_schema, &response["schedule"]).unwrap();
        assert_eq!(
            response["schedule"]["events"][0]["starts_at"],
            "2026-12-22T15:00:00Z"
        );
        assert!(response["document"]["captures"]
            .as_array()
            .unwrap()
            .is_empty());
    }

    #[test]
    fn device_offset_moves_the_dentist_off_utc() {
        let response = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "capture.submitted",
            "utc_offset_minutes": -480,
            "now": "2026-12-15T12:00:00Z",
            "message": dentist_message(),
        }));
        assert_eq!(
            response["schedule"]["events"][0]["starts_at"],
            "2026-12-22T23:00:00Z"
        );
        assert_eq!(
            response["schedule"]["reminders"][0]["due_at"],
            "2026-12-22T23:00:00Z"
        );
    }

    #[test]
    fn local_evening_keeps_today_on_the_device_day() {
        let response = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "capture.submitted",
            "utc_offset_minutes": -480,
            "now": "2026-12-16T07:30:00Z",
            "message": {
                "type": "capture.submitted",
                "version": "1",
                "id": "cap_tomorrow",
                "kind": "audio",
                "created_at": "2026-12-16T07:30:00Z",
                "text": "tomorrow",
                "keep_original": false
            }
        }));
        let items = response["extraction"]["items"].as_array().unwrap();
        let date = items.iter().find(|item| item["kind"] == "date").unwrap();
        assert_eq!(date["normalized"], "2026-12-16");
    }

    #[test]
    fn commit_keeps_only_included_rows() {
        let preview = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "capture.submitted",
            "utc_offset_minutes": -480,
            "message": dentist_message(),
        }));
        let reminder_id = preview["schedule"]["reminders"][0]["id"].as_str().unwrap();
        let committed = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "schedule.commit",
            "document": preview["document"],
            "capture": preview["capture"],
            "schedule": preview["schedule"],
            "include_ids": [reminder_id],
        }));
        assert_eq!(committed["ok"], true);
        assert_eq!(
            committed["document"]["captures"].as_array().unwrap().len(),
            1
        );
        assert!(committed["document"]["events"]
            .as_array()
            .unwrap()
            .is_empty());
        assert_eq!(
            committed["document"]["reminders"].as_array().unwrap().len(),
            1
        );
        assert_eq!(
            committed["document"]["reminders"][0]["due_at"],
            "2026-12-22T23:00:00Z"
        );
        let deleted = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "capture.delete",
            "document": committed["document"],
            "id": "cap_dentist",
        }));
        assert_eq!(deleted["deleted"], true);
        assert!(deleted["document"]["captures"]
            .as_array()
            .unwrap()
            .is_empty());
        assert!(deleted["document"]["reminders"]
            .as_array()
            .unwrap()
            .is_empty());
    }

    #[test]
    fn marking_a_reminder_done_persists_and_clears_nudges() {
        let preview = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "capture.submitted",
            "utc_offset_minutes": 0,
            "now": "2026-12-15T12:00:00Z",
            "message": dentist_message(),
        }));
        let reminder_id = preview["schedule"]["reminders"][0]["id"].as_str().unwrap();
        let committed = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "schedule.commit",
            "document": preview["document"],
            "capture": preview["capture"],
            "schedule": preview["schedule"],
            "include_ids": [reminder_id],
        }));
        let marked = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "reminder.done",
            "document": committed["document"],
            "id": reminder_id,
        }));
        assert_eq!(marked["ok"], true);
        assert_eq!(marked["document"]["reminders"][0]["done"], true);
        let again = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "reminder.done",
            "document": marked["document"],
            "id": reminder_id,
            "done": true,
        }));
        assert_eq!(again["document"]["reminders"][0]["done"], true);
        let missing = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "reminder.done",
            "document": marked["document"],
            "id": "missing",
        }));
        assert_eq!(missing["ok"], false);
    }

    #[test]
    fn calendar_copies_upsert_and_leave_with_the_capture() {
        let preview = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "capture.submitted",
            "utc_offset_minutes": 0,
            "now": "2026-12-15T12:00:00Z",
            "message": dentist_message(),
        }));
        let event_id = preview["schedule"]["events"][0]["id"].as_str().unwrap();
        let reminder_id = preview["schedule"]["reminders"][0]["id"].as_str().unwrap();
        let committed = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "schedule.commit",
            "document": preview["document"],
            "capture": preview["capture"],
            "schedule": preview["schedule"],
            "include_ids": [event_id, reminder_id],
        }));
        let saved = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "calendar.copies.save",
            "document": committed["document"],
            "copies": [{
                "item_id": event_id,
                "item_kind": "event",
                "calendar_id": "cal_home",
                "native_id": "native_1"
            }],
        }));
        assert_eq!(saved["ok"], true);
        assert_eq!(
            saved["document"]["calendar_copies"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        let retry = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "calendar.copies.save",
            "document": saved["document"],
            "copies": [{
                "item_id": event_id,
                "item_kind": "event",
                "calendar_id": "cal_home",
                "native_id": "native_1"
            }],
        }));
        assert_eq!(
            retry["document"]["calendar_copies"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
        let deleted = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "capture.delete",
            "document": retry["document"],
            "id": "cap_dentist",
        }));
        assert_eq!(deleted["deleted"], true);
        assert_eq!(deleted["calendar_copies"][0]["native_id"], "native_1");
        assert!(deleted["document"]["calendar_copies"]
            .as_array()
            .unwrap()
            .is_empty());
    }

    #[test]
    fn version_two_document_loads_through_dispatch() {
        let response = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "money.plan",
            "today": "2026-12-15",
            "cash_on_hand_cents": 0,
            "document": {
                "schema_version": 2,
                "captures": [],
                "events": [],
                "reminders": [],
                "bills": [],
                "income": [],
                "settings": {
                    "nudge_interval_minutes": 15,
                    "max_nudges_per_day": 8,
                    "overdraft_cushion_cents": 10000,
                    "payday_mode": "none",
                    "keep_originals": true,
                    "slide_direction_swap": false,
                    "one_handed_mode": false,
                    "read_reminders_aloud": false,
                    "calendar_targets": [],
                    "local_ai_fallback": false,
                    "ollama_connection": false,
                    "ai_gateway": false,
                    "video_enabled": false
                }
            }
        }));
        assert_eq!(response["ok"], true);
        assert_eq!(response["document"]["schema_version"], 3);
        assert!(response["document"]["calendar_copies"]
            .as_array()
            .unwrap()
            .is_empty());
    }

    #[test]
    fn dropping_the_original_clears_the_path() {
        let mut message = dentist_message();
        message["keep_original"] = json!(false);
        message["local_path"] = json!("file:///tmp/note.m4a");
        let preview = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "capture.submitted",
            "message": message,
        }));
        let committed = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "schedule.commit",
            "capture": preview["capture"],
            "schedule": preview["schedule"],
            "include_ids": [],
        }));
        assert!(committed["document"]["captures"][0]
            .get("local_path")
            .is_none());
        assert_eq!(committed["document"]["captures"][0]["keep_original"], false);
    }

    #[test]
    fn invalid_settings_stop_the_request() {
        let response = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "settings.save",
            "settings": {
                "nudge_interval_minutes": 1,
                "max_nudges_per_day": 8,
                "overdraft_cushion_cents": 10000,
                "payday_mode": "none",
                "keep_originals": true,
                "slide_direction_swap": false,
                "one_handed_mode": false,
                "read_reminders_aloud": false,
                "calendar_targets": [],
                "local_ai_fallback": false,
                "ollama_connection": false,
                "ai_gateway": false,
                "video_enabled": false
            }
        }));
        assert_eq!(response["ok"], false);
        assert!(response["error"].as_str().unwrap().contains("nudge"));
    }

    #[test]
    fn nudge_plan_uses_saved_settings() {
        let mut document = Document::empty();
        document.settings.max_nudges_per_day = 2;
        document.settings.nudge_interval_minutes = 30;
        let response = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "nudges.plan",
            "document": document,
            "due_at": "2026-12-22T23:00:00Z",
        }));
        assert_eq!(
            response["nudges"],
            json!(["2026-12-22T23:00:00Z", "2026-12-22T23:30:00Z"])
        );
    }

    #[test]
    fn money_plan_matches_the_worked_example() {
        let mut document = Document::empty();
        document.settings.payday_mode = PaydayMode::Regular;
        document.settings.payday_weekday = Some(WeekdayName::Friday);
        document.settings.payday_amount_cents = Some(80_000);
        document.settings.overdraft_cushion_cents = 10_000;
        for (id, cents, due) in [
            ("rent", 60_000, "2026-12-16"),
            ("phone", 4_500, "2026-12-18"),
            ("insurance", 12_000, "2026-12-28"),
        ] {
            document.bills.push(Bill {
                id: id.into(),
                capture_id: "sample".into(),
                payee: id.into(),
                amount_cents: cents,
                due_on: NaiveDate::parse_from_str(due, "%Y-%m-%d").unwrap(),
                paid: false,
                confidence: 0.9,
            });
        }
        let response = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "money.plan",
            "document": document,
            "today": "2026-12-15",
            "cash_on_hand_cents": 42000,
        }));
        assert_eq!(response["money"]["safe_to_spend_cents"], 47_500);
        assert_eq!(response["money"]["horizon"], "2026-12-18");
    }

    #[test]
    fn income_round_trip() {
        let saved = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "income.upsert",
            "income": {
                "id": "inc_side",
                "label": "Side work",
                "amount_cents": 15000,
                "expected_on": "2026-12-20",
                "recurring": false
            }
        }));
        assert_eq!(saved["document"]["income"][0]["label"], "Side work");
        let removed = call(json!({
            "type": "core.request",
            "version": "1",
            "op": "income.delete",
            "document": saved["document"],
            "id": "inc_side",
        }));
        assert_eq!(removed["deleted"], true);
        assert!(removed["document"]["income"].as_array().unwrap().is_empty());
    }

    #[test]
    fn unknown_op_is_an_error() {
        let response = call(json!({"type": "core.request", "version": "1", "op": "nope"}));
        assert_eq!(response["ok"], false);
    }
}
