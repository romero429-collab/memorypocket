# MemoryPocket

MemoryPocket is a free iPhone and Android app for people whose memory is unreliable. One large button captures a photo or a sound. Confirm turns that capture into calendar events, reminders, and bills. The app is local-first: it works offline, and the capture, the extracted facts, and the settings stay on the device.

Version 0.1.0 is the first slice. The Rust core can extract facts and plan a schedule. The Expo app is a shell that shows the profile, the button, the Check screen, and Settings, using sample results until the phone is wired to that core. Video capture, on-device models, and network gateways are later work. Those switches exist in Settings and stay off.

## Who it helps

Someone who needs to get a fact out of their head before it disappears. A bill on the counter, a time someone just said, a task they will not remember by the evening. The capture should take one gesture. The review should take one tap. Nothing in that path should require an account or a network connection.

## The capture button

The home screen keeps one round button at the bottom. A ring of labels around it shows the modes. Moving into a mode gives a short haptic tick.

| Gesture | Result in 0.1.0 |
| --- | --- |
| Tap | Photo. A short press that stays inside a small movement slop (under half a second, under 16 pixels). |
| Press and hold, then slide down | Sound. Recording latches. |
| Press and hold, then slide up | Coming soon. No recording starts. This slot is video in version 1.1. |
| Hold still for 0.5 seconds | Sound. Recording latches, same as a downward slide. |

A slide counts when the finger moves at least 48 pixels and the motion is more vertical than horizontal. A sideways drag does not pick a mode.

**Slide direction swap**, in Settings, trades the two sides. Slide up becomes sound. Slide down becomes the coming soon slot. Hold still is still sound.

### Latched recording

Once sound starts, lifting the finger does not stop it. The button turns red and reads REC. A red dot pulses beside a timer (`00:00`, then minutes and seconds). Two actions are available:

- **Confirm** ends the session and opens Check.
- **Cancel** drops the take. Nothing is extracted and nothing is added to the feed.

If a recording is still going after 30 minutes, the app shows a gentle note: you have been recording for 30 minutes, and you can Confirm or Cancel. In this version that note is on screen. A system notification is not sent yet. The core's separate nudge plan (below) is for reminders after they are due, not for this recording timer.

## What happens after Confirm

Confirm is the handoff to the task manager in the Rust core.

1. The phone sends a `capture.submitted` message: an id, photo or audio, the time, whether to keep the original, and the text. Text is the transcript for a sound, or the OCR-like text for a photo. Media bytes stay in a file on the device. The message carries a path, not the file.
2. The core checks Settings. A value outside the allowed range stops the run.
3. The rules engine reads the text and returns an `extraction.result`: dates, times, amounts, due dates, senders, and tasks. Each item has the words it matched, a normalized value, and a confidence score from 0 to 1.
4. The scheduler builds a `schedule.create` message: zero or one event, zero or one reminder, and zero or one bill for that capture.
5. Check shows those proposals. Each row can be included or left out. The confidence is shown as a percent.
6. **Check** keeps the included rows. In the phone shell they appear on the feed and, for reminders, on the stories strip. In the core, the same step appends them to the on-device document. The shell does not call the core yet, so the feed is session state plus the sample posts. Settings are the part the shell already saves.

### What the rules notice

Phrases are resolved against the clock time you pass in. The examples below use Tuesday 15 December 2026 at 12:00 UTC.

| Phrase | What comes out |
| --- | --- |
| next Tuesday at 3 | Date 22 December 2026, and 15:00. |
| end of January | 31 January. If that day has already passed, the next January. |
| end of the month | The last day of the current month. |
| Jan 5 | 5 January. If that day has passed this year, next year. |
| Jan 5, 2026 | 5 January 2026, even if that day is in the past, because the year was written down. |
| tomorrow, today, tonight, in 3 days | A date that many days from the reference day. |
| $45.20, $1,234.56, 12.50 dollars | An amount. |
| Due Jan 5, Due date: Jan 5, pay by end of January | The date is a due date, not a loose appointment. |
| from North Grid, or a line like NORTH GRID | A sender. |
| Remember to pay the water bill, Pay the electric bill, Dentist next Tuesday | A task title. |

A bare hour from 1 to 7, with no am or pm, is read as afternoon. "at 3" becomes 15:00. That guess has a lower score than "at 3pm" or "at 15:00". Hours 8 through 11 with no am or pm stay in the morning. A written am or pm, or a 24-hour time, scores higher.

### Confidence

The score is how sure the rule is, not a promise.

- A full date with a year, an ISO date, or a clock time with am or pm sits near 0.9.
- "Jan 5" or "next Tuesday" sits in the middle, around 0.75 to 0.85.
- "at 3" with no am or pm is about 0.62, because afternoon is a guess.
- A dollar amount with a `$` and cents is about 0.92.

Check always shows the percent for that row. Leave a row out if the guess is wrong. The core does not auto-post anything to a calendar. Creation happens when the person taps Check.

### What gets created

- **Event**, only when a date and a spoken clock time are both present. It lasts one hour. The title is the task if there is one ("Dentist"), otherwise a short clip of the text. Calendar targets are copied from Settings. An empty list means the event stays inside MemoryPocket.
- **Reminder**, when there is a date that is not only the due date of a bill. If nobody said a clock time, the reminder is at 09:00. If the phrase is "tonight" and there is no clock time, it is at 19:00. Those default times lower the confidence. "Read reminders aloud" is copied from Settings onto the reminder.
- **Bill**, when there is an amount and a date or due date. The payee is the sender, or "Bill" if none was found. The amount is stored in cents. A bill that has no separate task and no clock time does not also become a reminder.

Week 1 stores spoken clock times as UTC. A later phone adapter will apply the device time zone before anything is written to Apple, Google, or Samsung calendar apps.

The shell's Check screen uses two fixed samples so you can walk the path without the bridge:

- Sound: "Dentist next Tuesday at 3" becomes an event and a reminder on Tuesday 22 December 2026 at 15:00 UTC, confidence 62%.
- Photo: a North Grid bill for $45.20 due 5 January 2027. That is a bill only.

## The feed and the stories strip

Home is laid out like a profile, not a stack of forms.

- The header shows an avatar, the name "My pocket", the line "On this device", and a gear that opens Settings.
- A stories strip under the header is today's reminders. Tap one to read the title and time. If read aloud is on for that reminder, the story says so.
- A card shows safe to spend for the sample money cycle and opens the Money planner.
- The feed lists captures like posts: photo or sound, the words that were captured, chips for what was extracted, and whether the original file is kept. Delete asks once, then removes the post. In the core, delete also removes events, reminders, and bills that came from that capture.

The two posts and three stories you see on a fresh launch are samples so the profile is not empty. Captures you confirm in this session are added above them. They last until you leave the app. Wiring this list to the core store is week 2 work.

## Reminders and nudges

A reminder has a title, a due time, a done flag, and a read aloud flag.

**Nudges** are repeats after the due time. The first is at the due time. The next ones follow every nudge interval, and they stop at the maximum per day. Defaults are 15 minutes and 8 nudges. Set the maximum to 0 and the plan is empty. The core function is `plan_nudges`. The phone does not schedule system alarms yet. The 30 minute recording note above is separate and is not counted in this daily cap.

**Read aloud** is a saved choice. When it is on, new reminders are marked to be spoken, and Check says so. Playback itself is a later update. Nothing is sent to a speech service in this version.

## Money planner

Safe to spend is:

`cash on hand + income expected in the window - unpaid bills in the window - overdraft cushion`

The cushion is money you do not treat as spendable. It is the buffer before an overdraft. The default is $100. Safe to spend can be negative. That means the cycle is short by that amount. The number is not clamped to zero.

**Payday mode none.** The window is 30 days starting today. Only income rows whose date falls in the window are counted.

**Payday mode regular.** The window ends on the next payday, including today if today is that weekday. The amount in Settings is added for that day, unless an income row is already dated on that same day (it is not counted twice). Bills due after that payday wait for the next cycle.

The `recurring` flag on an income row is stored and not used yet. Week 1 counts the dated row only.

### Worked example

Today is Tuesday 15 December 2026. Payday mode is regular, Friday, $800. The cushion is the $100 default.

| Row | Amount |
| --- | --- |
| Cash on hand | $420.00 |
| Payday, Friday 18 December | $800.00 |
| Rent, due 16 December | -$600.00 |
| Phone, due 18 December | -$45.00 |
| Insurance, due 28 December | not in this cycle |
| Overdraft cushion | -$100.00 |
| **Safe to spend** | **$475.00** |

420 + 800 - 600 - 45 - 100 = 475.

If the cushion is $200 instead, safe to spend is $375. The Money screen uses your saved cushion in this same sample, so the big number moves when you change the cushion. The Friday payday in the sample is the example, not a copy of your payday setting. The screen also states your saved payday mode.

A paid bill is skipped. With payday mode none, the same insurance bill on 28 December falls inside the 30 day window and is subtracted.

## Settings

The gear in the profile header opens Settings. Values are saved on the device under the key `memorypocket.settings.v1`. A broken or unknown file falls back to the defaults. Coming later switches are forced off even if a file tries to turn them on.

| Setting | Default | Allowed |
| --- | --- | --- |
| Nudge interval | 15 minutes | 5, 10, 15, 30, 45, 60, 90, 120, or 180 minutes |
| Maximum nudges per day | 8 | 0 through 24 |
| Overdraft cushion | $100 | $0 through $5,000, in $25 steps in the shell |
| Payday mode | None | None, or Regular |
| Payday weekday | unset | Required when mode is Regular. The shell starts at Friday. |
| Payday amount | unset | $0 through $1,000,000 when mode is Regular. The shell steps by $50. |
| Keep originals | On | On or off. Applies to captures you take after the change. |
| Slide direction swap | Off | Off or on |
| One-handed mode | Off | Off or on. Moves the capture button toward the lower corner. |
| Read reminders aloud | Off | Off or on. The choice is saved. Speech playback is later. |
| Calendar targets | None | Apple, Google, Samsung. Any combination. None means events stay in MemoryPocket. |
| Local AI fallback | Off | Coming later. Cannot be turned on. |
| Ollama connection | Off | Coming later. Cannot be turned on. |
| AI gateway | Off | Coming later. Cannot be turned on. |
| Video | Off | Coming later, planned for version 1.1. Cannot be turned on. |

The core rejects a document that breaks these ranges, repeats a calendar, or turns a coming later switch on.

## Privacy and data

MemoryPocket is local-first.

- The core store is a JSON document on the device. There is no account and no MemoryPocket server in this design.
- Captures, extracted items, events, reminders, bills, income rows, and settings stay in that document.
- Original photo and sound files stay on the device when "Keep originals" is on, which is the default. Delete on a feed item removes the post and, in the core, the capture plus the events, reminders, and bills linked to it.
- The bridge messages may contain the words that were seen or heard, because the rules need that text. They are not uploaded by anything in this repository.
- Week 1 does not call a model, an Ollama server, or a gateway. Those paths are extension points and they are marked unavailable.
- A later gateway, if it is built, must ask for consent per item before any capture leaves the device. That code is not in this version.
- The repository holds no secrets, tokens, serials, or personal identifiers. Expo project ids and EAS credentials are not committed. Add those in your own Expo account when you are ready to build a binary.

## Architecture

The Rust core is the operator. It owns the data model, the capture pipeline, the rules engine, scheduling, the money planner, and storage with versioned migrations. The Expo app is the interface. Small native adapters, for the camera, the microphone, calendars, and notifications, come later. They will talk to the core with JSON only.

```mermaid
flowchart TB
  subgraph phone [On the device]
    UI[Expo UI]
    Adapters[Platform adapters later]
    Core[Rust core]
    Store[(JSON store schema v2)]
    UI -->|JSON messages| Core
    Adapters --> UI
    Core --> Rules[Rules extractor]
    Core --> Schedule[Scheduler and nudges]
    Core --> Money[Money planner]
    Core --> Store
  end
  Calendars[Apple Google Samsung calendars]
  Adapters -.->|later copy of a confirmed event| Calendars
```

Extension points already in the core:

- The `Extractor` trait. `RulesExtractor` is the only implementation. A local model or an Ollama client can be added beside it without changing the message shapes.
- `capabilities()` lists `rules_extractor` as available, and lists local model, Ollama, in-app MCP, the HTTP gateway, agent-to-agent, and video as unavailable.

Not in this version, on purpose: an in-app MCP server, a llama.cpp fallback, an Ollama client, an HTTP gateway, and agent-to-agent messaging. Do not stub those as if they worked.

### JSON bridge

Three messages are specified. Schemas live in `schemas/`. Examples live in `schemas/examples/`. The Rust types use the same field names, and tests reject a document that does not match.

`capture.submitted`, from the phone to the core:

```json
{
  "type": "capture.submitted",
  "version": "1",
  "id": "cap_dentist",
  "kind": "audio",
  "created_at": "2026-12-15T12:00:00Z",
  "text": "Dentist next Tuesday at 3",
  "keep_original": true
}
```

`kind` is `photo`, `audio`, or `video`. `text` and `local_path` may be omitted.

`extraction.result`, from the core:

```json
{
  "type": "extraction.result",
  "version": "1",
  "capture_id": "cap_dentist",
  "items": [
    {
      "id": "cap_dentist_item_000",
      "kind": "task",
      "raw_text": "Dentist",
      "normalized": "Dentist",
      "confidence": 0.58
    },
    {
      "id": "cap_dentist_item_001",
      "kind": "date",
      "raw_text": "next Tuesday",
      "normalized": "2026-12-22",
      "confidence": 0.78
    },
    {
      "id": "cap_dentist_item_002",
      "kind": "time",
      "raw_text": "at 3",
      "normalized": "15:00",
      "confidence": 0.62
    }
  ]
}
```

`kind` on an item is `date`, `time`, `amount`, `due_date`, `sender`, or `task`. Amounts are normalized as dollar strings such as `"45.20"`. Dates are `YYYY-MM-DD`. Times are `HH:MM`.

`schedule.create`, from the core, for Check:

```json
{
  "type": "schedule.create",
  "version": "1",
  "capture_id": "cap_dentist",
  "events": [
    {
      "id": "cap_dentist_event",
      "capture_id": "cap_dentist",
      "title": "Dentist",
      "starts_at": "2026-12-22T15:00:00Z",
      "ends_at": "2026-12-22T16:00:00Z",
      "targets": ["apple"],
      "confidence": 0.62
    }
  ],
  "reminders": [
    {
      "id": "cap_dentist_reminder",
      "capture_id": "cap_dentist",
      "title": "Dentist",
      "due_at": "2026-12-22T15:00:00Z",
      "read_aloud": false,
      "done": false,
      "confidence": 0.62
    }
  ],
  "bills": []
}
```

A bill looks like this: `payee`, `amount_cents`, `due_on` (`YYYY-MM-DD`), `paid`, and `confidence`.

### Store migrations

The on-device document has `schema_version`.

| Version | Contents |
| --- | --- |
| 0 | Empty object. |
| 1 | `captures`, `events`, `reminders`, `bills`, `income`. |
| 2 | Settings, current version. |

`migrate` moves up or down one version at a time. Going from 2 down to 1 drops settings. Coming back to 2 writes default settings. Captures survive that round trip. A document newer than this build is refused, so an older app does not guess at a future shape.

## Build, test, and CI

You need Rust (stable, edition 2021) and Node.js 22. Bazel is optional. Cargo is enough to build and test the core, and CI uses Cargo so a Bazel outage does not block the project.

### Cargo

From the repository root:

```bash
cargo test --workspace --locked
```

That runs the core unit tests, including schema checks against the JSON files. `cargo fmt` and `cargo clippy --workspace --all-targets -- -D warnings` are clean on the versions pinned in `core/Cargo.toml`.

The library crate is `core/` (`memorypocket_core`). The workspace manifest is the root `Cargo.toml`. Dependencies are small: `serde`, `serde_json`, `chrono`, and `regex`.

### The Expo app

```bash
cd app
npm ci
npm run typecheck
npm test
npm start
```

`npm test` checks the gesture state machine, the money formula, and settings sanitizing. It does not need a phone. `npm start` opens the Expo dev tools. Phone binaries are meant to be built with Expo Application Services (EAS), because a Mac is not required:

```bash
cd app
npx eas build --platform android --profile preview
npx eas build --platform ios --profile production
```

`app/eas.json` only names profiles. It has no credentials, no tokens, and no Expo project id. `eas build` will ask you to log in and will store credentials in your Expo account, not in git. Do not commit them.

There is no iOS or Android project directory yet. Expo generates the native projects in the cloud when you build.

### Bazel

The Bazel workspace uses rules_rust 0.75.0 and bzlmod (`MODULE.bazel`). It builds the same crate as Cargo.

First time, with network access, generate the crate repo and run the tests:

```bash
CARGO_BAZEL_REPIN=1 bazel sync --only=crates
bazel test //core:memorypocket_core_test
```

The Rust toolchain pinned for Bazel is 1.83.0, edition 2021. Schema files are compile inputs so the validation tests can `include_str!` them. If Bazel cannot download toolchains, use Cargo. Do not let a Bazel failure block other work.

### GitHub Actions

`.github/workflows/ci.yml` runs on pull requests and on pushes to `main`.

- Rust job: `cargo test --workspace --locked`
- App job: `npm ci`, `npm run typecheck`, `npm test`

The workflow sets `contents: read` and uses no secrets.

## Versioning and releases

The version is **0.1.0** in all of these places:

- `core/Cargo.toml` (via the workspace)
- `app/package.json`
- `app/app.json`
- `CHANGELOG.md`

Releases follow semantic versioning. The changelog is the human record. When a release is published, create **one git tag** on the release commit on `main`, named `v` plus the version (`v0.1.0`). Do not tag every pull request. This pull request lands the 0.1.0 tree. The tag is added at publish time, not by the pull request itself.

## Roadmap

| When | What |
| --- | --- |
| 0.1.0 (this tree) | Rules engine, JSON bridge, store migrations, Expo shell, Settings, sample Check and Money screens. |
| Next | Wire the Expo shell to the core over the JSON bridge. Persist the feed. Apply the device time zone. Real photo and microphone capture. System nudges. |
| 1.1 | Video in the slide-up slot. The "coming soon" label goes away. |
| Later | Local model fallback, then an Ollama connection, for text the rules cannot read. |
| Later | In-app MCP server. |
| Later | HTTP gateway that asks for consent on each item before it leaves the device. |
| Later | Agent-to-agent link. |

Each later item should land behind the capability list, off until it works on device, with originals still local by default.

## What 0.1.0 stubs

- Camera, microphone, and file bytes. Confirm uses the two sample phrases instead of a real take.
- The phone does not call the Rust core yet. Extraction on Check is the sample the core produces for those phrases on 15 December 2026.
- Feed and stories last for the session. Settings are the data the shell persists.
- Read aloud is stored, not spoken.
- Calendar apps are not opened. Targets are saved and shown.
- The 30 minute recording reminder is an on-screen note, not a push notification.
- Haptics use the platform vibrate API. A device with no vibrator simply does not tick.
- Video is a label and a disabled setting.

## Layout

```
core/                 Rust crate
schemas/              JSON Schemas and examples
app/                  Expo TypeScript shell
MODULE.bazel          Bazel workspace
.github/workflows/    CI
CHANGELOG.md
```
