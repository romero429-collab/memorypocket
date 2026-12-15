use serde_json::json;

use crate::extract::{extract_items, fixed_now};
use crate::json_schema::validate_instance;
use crate::messages::{
    CaptureMessageType, CaptureSubmitted, ExtractionMessageType, ExtractionResult,
    ScheduleMessageType,
};
use crate::model::{CalendarTarget, CaptureKind, Settings};
use crate::schedule::build_schedule;
use crate::validate_instance as validate;

const CAPTURE_SCHEMA: &str = include_str!("../../schemas/capture.submitted.schema.json");
const EXTRACTION_SCHEMA: &str = include_str!("../../schemas/extraction.result.schema.json");
const SCHEDULE_SCHEMA: &str = include_str!("../../schemas/schedule.create.schema.json");
const CAPTURE_EXAMPLE: &str = include_str!("../../schemas/examples/capture.submitted.json");
const EXTRACTION_EXAMPLE: &str = include_str!("../../schemas/examples/extraction.result.json");
const SCHEDULE_EXAMPLE: &str = include_str!("../../schemas/examples/schedule.create.json");

fn schema(text: &str) -> serde_json::Value {
    serde_json::from_str(text).unwrap()
}

#[test]
fn example_messages_match_their_schemas() {
    validate(&schema(CAPTURE_SCHEMA), &schema(CAPTURE_EXAMPLE)).unwrap();
    validate(&schema(EXTRACTION_SCHEMA), &schema(EXTRACTION_EXAMPLE)).unwrap();
    validate(&schema(SCHEDULE_SCHEMA), &schema(SCHEDULE_EXAMPLE)).unwrap();
}

#[test]
fn example_messages_deserialize() {
    let capture: CaptureSubmitted = serde_json::from_str(CAPTURE_EXAMPLE).unwrap();
    assert_eq!(capture.message_type, CaptureMessageType::CaptureSubmitted);
    assert_eq!(capture.kind, CaptureKind::Audio);
    let extraction: ExtractionResult = serde_json::from_str(EXTRACTION_EXAMPLE).unwrap();
    assert_eq!(
        extraction.message_type,
        ExtractionMessageType::ExtractionResult
    );
    assert_eq!(extraction.items.len(), 3);
    let schedule: crate::ScheduleCreate = serde_json::from_str(SCHEDULE_EXAMPLE).unwrap();
    assert_eq!(schedule.message_type, ScheduleMessageType::ScheduleCreate);
    assert_eq!(schedule.events[0].targets, vec![CalendarTarget::Apple]);
}

#[test]
fn live_pipeline_json_matches_the_schemas() {
    let capture = CaptureSubmitted {
        message_type: CaptureMessageType::CaptureSubmitted,
        version: "1".into(),
        id: "cap_dentist".into(),
        kind: CaptureKind::Audio,
        created_at: fixed_now(),
        text: Some("Dentist next Tuesday at 3".into()),
        local_path: None,
        keep_original: true,
    };
    let capture_json = serde_json::to_value(&capture).unwrap();
    validate_instance(&schema(CAPTURE_SCHEMA), &capture_json).unwrap();

    let mut settings = Settings::default();
    settings.calendar_targets = vec![CalendarTarget::Apple];
    let items = extract_items(capture.text.as_deref().unwrap(), fixed_now());
    let extraction = ExtractionResult {
        message_type: ExtractionMessageType::ExtractionResult,
        version: "1".into(),
        capture_id: capture.id.clone(),
        items: items.clone(),
    };
    validate_instance(
        &schema(EXTRACTION_SCHEMA),
        &serde_json::to_value(&extraction).unwrap(),
    )
    .unwrap();
    let schedule = build_schedule(
        &capture.id,
        capture.text.as_deref().unwrap(),
        &items,
        &settings,
    );
    validate_instance(
        &schema(SCHEDULE_SCHEMA),
        &serde_json::to_value(&schedule).unwrap(),
    )
    .unwrap();
}

#[test]
fn extra_property_is_rejected() {
    let mut message = schema(CAPTURE_EXAMPLE);
    message["note"] = json!("nope");
    let error = validate(&schema(CAPTURE_SCHEMA), &message).unwrap_err();
    assert!(error.contains("note"), "{error}");
}

#[test]
fn confidence_above_one_is_rejected() {
    let mut message = schema(EXTRACTION_EXAMPLE);
    message["items"][0]["confidence"] = json!(1.4);
    let error = validate(&schema(EXTRACTION_SCHEMA), &message).unwrap_err();
    assert!(error.contains("maximum"), "{error}");
}

#[test]
fn missing_required_field_is_rejected() {
    let mut message = schema(SCHEDULE_EXAMPLE);
    message.as_object_mut().unwrap().remove("bills");
    let error = validate(&schema(SCHEDULE_SCHEMA), &message).unwrap_err();
    assert!(error.contains("bills"), "{error}");
}

#[test]
fn unknown_schema_keyword_is_rejected() {
    let schema = json!({"type": "object", "oneOf": []});
    let error = validate_instance(&schema, &json!({})).unwrap_err();
    assert!(error.contains("oneOf"), "{error}");
}
