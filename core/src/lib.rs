#![cfg_attr(test, allow(clippy::field_reassign_with_default))]
//! On-device core for MemoryPocket.
//!
//! This crate is the operator. It owns the data model, the capture pipeline,
//! the rules engine, scheduling, the money planner, and the versioned store.
//! The phone UI talks to it with the JSON messages in `schemas/`.

mod bridge;
mod extensions;
mod extract;
mod ffi;
mod json_schema;
mod messages;
mod model;
mod money;
mod pipeline;
mod schedule;
mod store;
mod zone;

pub use bridge::dispatch;
pub use extensions::{capabilities, Capability, Extractor};
pub use extract::{extract_items, RulesExtractor};
pub use json_schema::validate_instance;
pub use messages::{
    CaptureMessageType, CaptureSubmitted, ExtractionMessageType, ExtractionResult, ScheduleCreate,
    ScheduleMessageType,
};
pub use model::{
    Bill, CalendarCopy, CalendarCopyKind, CalendarTarget, Capture, CaptureKind, CoreError, Event,
    ExtractedItem, IncomeEntry, ItemKind, PaydayMode, Reminder, Settings, WeekdayName,
};
pub use money::{plan, PlannerInput, PlannerSnapshot};
pub use pipeline::{PipelineOutcome, TaskManager};
pub use schedule::{build_schedule, build_schedule_at, plan_nudges};
pub use store::{load_document, migrate, Document, CURRENT_SCHEMA};
pub use zone::{clamped_offset_minutes, local_to_utc, zoned_reference};

#[cfg(test)]
mod schema_check;
