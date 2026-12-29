# Changelog

All notable changes to MemoryPocket are recorded here.

The format is based on Keep a Changelog, and this project follows semantic versioning. Each published release gets one git tag, named `v` plus the version, for example `v0.1.0`. Tags are created when a release is published. Pull requests are not tagged on their own.

## [0.3.0] - 2026-12-29

### Added

- On-device reading of captured photos and recordings. iPhone uses Apple Vision and Apple Speech. Android uses on-device ML Kit text recognition and on-device speech recognition. There is no cloud fallback.
- Check fills the words when reading works. Typing stays available. You can edit the words. Nothing is saved until Check.
- Copies of confirmed events into writable calendars the person picks, using the phone calendar store. iPhone can also copy reminders into Apple Reminders. Android reminders stay local notifications.
- Mark done on a reminder. Remaining nudges for that reminder are cancelled, and the done flag survives a restart.
- Schema version 3 stores calendar copy ids so a retry does not write a duplicate. A 0.2.0 store upgrades in place.

### Changed

- Deleting a capture also tries to delete the matching calendar copies. If that delete fails, MemoryPocket still removes its own copy and says the calendar copy may remain.
- Settings lists writable calendars from the phone instead of treating calendar kinds as a later copy.

### Still later

- Video, local AI, Ollama, the AI gateway, and agent-to-agent.

## [0.2.0] - 2026-12-21

### Added

- `core.request` / `core.response` dispatch so the phone runs the Rust core. Ops cover preview, commit, delete, settings, income, the money plan, and nudge times.
- Device time zone support. Spoken dates use the local calendar day, and spoken clock times are stored as UTC instants shifted by `utc_offset_minutes`.
- WASM build of the core for the web, and a JavaScript build of that same module (`app/assets/coreFallback.txt`) for Expo Go when WebAssembly is missing.
- On-device persistence for the schema v2 document: captures, extracted items, events, reminders, bills, income, and settings. Cash on hand is saved beside the document.
- Photo capture with the camera, and the photo library when the camera is unavailable. Sound capture with the microphone, latched from the same button.
- Local notifications for reminder nudges and for the 30 minute recording reminder.
- Read aloud through the device speech API when that setting is on.

### Changed

- Check shows the core's `extraction.result` and `schedule.create` for the words you type. The feed starts empty and survives a restart.
- The Money screen uses the live plan. The $475 worked example stays on that screen as a sample.

### Still later

- Video, calendar app copies, on-device transcription, local AI, Ollama, the AI gateway, and agent-to-agent.

## [0.1.0] - 2026-12-15

### Added

- Rust core with the data model, rules engine, capture pipeline, money planner, and reversible store migrations.
- JSON Schemas for `capture.submitted`, `extraction.result`, and `schedule.create`, plus examples and a validation test.
- Cargo build and a Bazel workspace that builds the same core with rules_rust.
- Expo TypeScript shell: profile feed, stories strip, capture button, Check screen, money example, and Settings.
- GitHub Actions workflow that runs the Rust tests and the TypeScript typecheck. No secrets.
