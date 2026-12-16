# Changelog

All notable changes to MemoryPocket are recorded here.

The format is based on Keep a Changelog, and this project follows semantic versioning. Each published release gets one git tag, named `v` plus the version, for example `v0.1.0`. Tags are created when a release is published. Pull requests are not tagged on their own.

## [0.1.0] - 2026-12-15

### Added

- Rust core with the data model, rules engine, capture pipeline, money planner, and reversible store migrations.
- JSON Schemas for `capture.submitted`, `extraction.result`, and `schedule.create`, plus examples and a validation test.
- Cargo build and a Bazel workspace that builds the same core with rules_rust.
- Expo TypeScript shell: profile feed, stories strip, capture button, Check screen, money example, and Settings.
- GitHub Actions workflow that runs the Rust tests and the TypeScript typecheck. No secrets.
