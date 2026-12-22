//! Capture pipeline. Confirm hands the core a `capture.submitted` message.
//! The task manager extracts facts and proposes a schedule.

use chrono::{DateTime, Utc};

use crate::extensions::Extractor;
use crate::extract::RulesExtractor;
use crate::messages::{
    CaptureSubmitted, ExtractionMessageType, ExtractionResult, ScheduleCreate, MESSAGE_VERSION,
};
use crate::model::{Capture, CoreError, Settings};
use crate::schedule::build_schedule_at;
use crate::zone::zoned_reference;

/// What Confirm produces: the stored capture, the extraction message, and the
/// schedule message.
#[derive(Debug, Clone, PartialEq)]
pub struct PipelineOutcome {
    pub capture: Capture,
    pub extraction: ExtractionResult,
    pub schedule: ScheduleCreate,
}

/// Orchestrates one confirmed capture.
#[derive(Debug, Default, Clone, Copy)]
pub struct TaskManager {
    extractor: RulesExtractor,
}

impl TaskManager {
    pub fn new() -> Self {
        Self {
            extractor: RulesExtractor,
        }
    }

    pub fn run(
        &self,
        submitted: CaptureSubmitted,
        now: DateTime<Utc>,
        settings: &Settings,
    ) -> Result<PipelineOutcome, CoreError> {
        self.run_at(submitted, now, settings, 0)
    }

    /// Run one capture. `utc_offset_minutes` is the device zone, minutes east of UTC.
    pub fn run_at(
        &self,
        submitted: CaptureSubmitted,
        now: DateTime<Utc>,
        settings: &Settings,
        utc_offset_minutes: i32,
    ) -> Result<PipelineOutcome, CoreError> {
        settings.validate()?;
        let text = submitted.text.clone().unwrap_or_default();
        let reference = zoned_reference(now, utc_offset_minutes);
        let mut items = self.extractor.extract(&text, reference);
        for (index, item) in items.iter_mut().enumerate() {
            item.id = format!("{}_item_{index:03}", submitted.id);
        }
        let schedule =
            build_schedule_at(&submitted.id, &text, &items, settings, utc_offset_minutes);
        let extraction = ExtractionResult {
            message_type: ExtractionMessageType::ExtractionResult,
            version: MESSAGE_VERSION.to_string(),
            capture_id: submitted.id.clone(),
            items: items.clone(),
        };
        let capture = Capture {
            id: submitted.id,
            kind: submitted.kind,
            created_at: submitted.created_at,
            text: submitted.text,
            local_path: submitted.local_path,
            keep_original: submitted.keep_original,
            items,
        };
        Ok(PipelineOutcome {
            capture,
            extraction,
            schedule,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::extract::fixed_now;
    use crate::messages::{CaptureMessageType, MESSAGE_VERSION};
    use crate::model::{CaptureKind, ItemKind};

    fn submitted(kind: CaptureKind, text: &str) -> CaptureSubmitted {
        CaptureSubmitted {
            message_type: CaptureMessageType::CaptureSubmitted,
            version: MESSAGE_VERSION.into(),
            id: "cap_pipe".into(),
            kind,
            created_at: fixed_now(),
            text: Some(text.into()),
            local_path: None,
            keep_original: true,
        }
    }

    #[test]
    fn submitted_audio_runs_the_task_manager() {
        let outcome = TaskManager::new()
            .run(
                submitted(CaptureKind::Audio, "Dentist next Tuesday at 3"),
                fixed_now(),
                &Settings::default(),
            )
            .unwrap();
        assert_eq!(outcome.extraction.capture_id, "cap_pipe");
        assert!(outcome
            .extraction
            .items
            .iter()
            .any(|item| item.kind == ItemKind::Task));
        assert_eq!(outcome.schedule.events.len(), 1);
        assert_eq!(outcome.schedule.reminders.len(), 1);
        assert!(outcome.capture.keep_original);
        assert_eq!(outcome.capture.items.len(), outcome.extraction.items.len());
        let json = serde_json::to_value(&outcome.extraction).unwrap();
        assert_eq!(json["type"], "extraction.result");
    }

    #[test]
    fn submitted_photo_bill_creates_a_bill() {
        let text = "From North Grid. Amount due $45.20. Due date: Jan 5";
        let outcome = TaskManager::new()
            .run(
                submitted(CaptureKind::Photo, text),
                fixed_now(),
                &Settings::default(),
            )
            .unwrap();
        assert_eq!(outcome.schedule.bills.len(), 1);
        assert_eq!(outcome.schedule.bills[0].payee, "North Grid");
        assert_eq!(outcome.schedule.bills[0].amount_cents, 4520);
    }

    #[test]
    fn invalid_settings_stop_the_pipeline() {
        let mut settings = Settings::default();
        settings.nudge_interval_minutes = 1;
        let error = TaskManager::new()
            .run(
                submitted(CaptureKind::Audio, "tomorrow"),
                fixed_now(),
                &settings,
            )
            .unwrap_err();
        assert!(error.to_string().contains("nudge"));
    }

    #[test]
    fn capture_submitted_message_roundtrip() {
        let message = submitted(CaptureKind::Photo, "Jan 5");
        let json = serde_json::to_value(&message).unwrap();
        assert_eq!(json["type"], "capture.submitted");
        assert_eq!(json["kind"], "photo");
        let back: CaptureSubmitted = serde_json::from_value(json).unwrap();
        assert_eq!(back, message);
    }
}
