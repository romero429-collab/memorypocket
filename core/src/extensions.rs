//! Extension points for later phases.
//!
//! Week 1 ships the rules extractor only. The registry lists the later
//! capabilities so adapters can ask what this build can do, without those
//! features being present.

use chrono::{DateTime, Utc};

use crate::model::ExtractedItem;

/// A stage that turns capture text into extracted items.
pub trait Extractor {
    fn id(&self) -> &'static str;
    fn extract(&self, text: &str, now: DateTime<Utc>) -> Vec<ExtractedItem>;
}

/// One named capability of this build.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Capability {
    pub id: &'static str,
    pub available: bool,
    pub note: &'static str,
}

/// Capabilities this binary actually has.
pub fn capabilities() -> Vec<Capability> {
    vec![
        Capability {
            id: "rules_extractor",
            available: true,
            note: "Phrase and OCR rules that run on the device.",
        },
        Capability {
            id: "local_llm",
            available: false,
            note: "Planned local model fallback.",
        },
        Capability {
            id: "ollama",
            available: false,
            note: "Planned connection to Ollama on the same network.",
        },
        Capability {
            id: "mcp_server",
            available: false,
            note: "Planned in-app MCP server.",
        },
        Capability {
            id: "mcp_gateway",
            available: false,
            note: "Planned HTTP gateway. Each item needs its own consent.",
        },
        Capability {
            id: "a2a",
            available: false,
            note: "Planned agent-to-agent link.",
        },
        Capability {
            id: "on_device_recognition",
            available: true,
            note: "Phone adapters read photos and speech on the device. The core still extracts from the text.",
        },
        Capability {
            id: "calendar_copy",
            available: true,
            note: "Phone adapters copy confirmed events and reminders into calendars the person selected.",
        },
        Capability {
            id: "video_capture",
            available: false,
            note: "Planned in version 1.1.",
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules_capability_is_available() {
        let rules = capabilities()
            .into_iter()
            .find(|cap| cap.id == "rules_extractor")
            .unwrap();
        assert!(rules.available);
    }

    #[test]
    fn future_capabilities_are_unavailable() {
        let later = [
            "local_llm",
            "ollama",
            "mcp_server",
            "mcp_gateway",
            "a2a",
            "video_capture",
        ];
        let caps = capabilities();
        for id in later {
            let cap = caps.iter().find(|cap| cap.id == id).unwrap();
            assert!(!cap.available, "{id} should stay off in this version");
        }
    }
}
