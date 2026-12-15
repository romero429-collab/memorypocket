//! JSON messages that cross the bridge between the core and adapters.
//!
//! Field names match `schemas/capture.submitted.schema.json`,
//! `schemas/extraction.result.schema.json`, and
//! `schemas/schedule.create.schema.json`.

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

use crate::model::{Bill, CaptureKind, Event, ExtractedItem, Reminder};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CaptureMessageType {
    #[serde(rename = "capture.submitted")]
    CaptureSubmitted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ExtractionMessageType {
    #[serde(rename = "extraction.result")]
    ExtractionResult,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ScheduleMessageType {
    #[serde(rename = "schedule.create")]
    ScheduleCreate,
}

/// Sent by an adapter when the person taps Confirm.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CaptureSubmitted {
    #[serde(rename = "type")]
    pub message_type: CaptureMessageType,
    pub version: String,
    pub id: String,
    pub kind: CaptureKind,
    pub created_at: DateTime<Utc>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub local_path: Option<String>,
    pub keep_original: bool,
}

/// Facts the rules engine pulled from one capture.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ExtractionResult {
    #[serde(rename = "type")]
    pub message_type: ExtractionMessageType,
    pub version: String,
    pub capture_id: String,
    pub items: Vec<ExtractedItem>,
}

/// Events, reminders, and bills proposed for the Check screen.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ScheduleCreate {
    #[serde(rename = "type")]
    pub message_type: ScheduleMessageType,
    pub version: String,
    pub capture_id: String,
    pub events: Vec<Event>,
    pub reminders: Vec<Reminder>,
    pub bills: Vec<Bill>,
}

pub(crate) const MESSAGE_VERSION: &str = "1";
