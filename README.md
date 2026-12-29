# MemoryPocket

MemoryPocket is a free iPhone and Android app for people whose memory is unreliable. One large button captures a photo or a sound. Confirm turns that capture into calendar events, reminders, and bills. The app is local-first: it works offline, and the capture, the extracted facts, and the settings stay on the device.

Version 0.3.0 reads a photo or a recording on the phone, still offline, and puts the words on Check so you can edit them. Confirm still sends `capture.submitted` and shows the `extraction.result` and `schedule.create` the core returns. After you approve Check, MemoryPocket can copy the included events into calendars you picked, and on iPhone it can copy reminders into Apple Reminders. You can mark a reminder done so its nudges stop. The document store stays on the device across restarts. Video capture, local models, and network gateways are later work. Those switches exist in Settings and stay off.

## Who it helps

Someone who needs to get a fact out of their head before it disappears. A bill on the counter, a time someone just said, a task they will not remember by the evening. The capture should take one gesture. The review should take one tap. Nothing in that path should require an account or a network connection.

## The capture button

The home screen keeps one round button at the bottom. A ring of labels around it shows the modes. Moving into a mode gives a short haptic tick.

| Gesture | Result in 0.3.0 |
| --- | --- |
| Tap | Photo. Opens the camera. If the camera is unavailable, it opens the photo library. A short press that stays inside a small movement slop (under half a second, under 16 pixels). |
| Press and hold, then slide down | Sound. Recording latches. |
| Press and hold, then slide up | Coming soon. No recording starts. This slot is video in version 1.1. |
| Hold still for 0.5 seconds | Sound. Recording latches, same as a downward slide. |

A slide counts when the finger moves at least 48 pixels and the motion is more vertical than horizontal. A sideways drag does not pick a mode.

**Slide direction swap**, in Settings, trades the two sides. Slide up becomes sound. Slide down becomes the coming soon slot. Hold still is still sound.

### Latched recording

Once sound starts, lifting the finger does not stop it. The button turns red and reads REC. A red dot pulses beside a timer (`00:00`, then minutes and seconds). Two actions are available:

- **Confirm** ends the session and opens Check.
- **Cancel** drops the take. Nothing is extracted and nothing is added to the feed.

If a recording is still going after 30 minutes, the app shows a gentle note: you have been recording for 30 minutes, and you can Confirm or Cancel. On iPhone and Android it also schedules a local notification for that moment when recording starts, and cancels it on Confirm or Cancel. The web preview keeps the on-screen note. The core's separate nudge plan (below) is for reminders after they are due, not for this recording timer.

## What happens after Confirm

Confirm is the handoff to the task manager in the Rust core.

1. The phone reads the capture on the device. A photo is read with Apple Vision on iPhone, or with on-device ML Kit text recognition on Android. A recording is transcribed with Apple Speech on iPhone, or with Android on-device speech recognition. Nothing is sent to a cloud recognizer. If reading is unavailable, denied, or fails, the capture stays and Check offers a text field.
2. The phone sends a `capture.submitted` message: an id, photo or audio, the time, whether to keep the original, and the text. Text is the transcript for a sound, or the words read from a photo. Media bytes stay in a file on the device. The message carries a path, not the file.
3. The core checks Settings. A value outside the allowed range stops the run.
4. The rules engine reads the text and returns an `extraction.result`: dates, times, amounts, due dates, senders, and tasks. Each item has the words it matched, a normalized value, and a confidence score from 0 to 1.
5. The scheduler builds a `schedule.create` message: zero or one event, zero or one reminder, and zero or one bill for that capture.
6. Check shows those proposals. Each row can be included or left out. The confidence is shown as a percent. A text field holds the words. You can edit them. Typing is optional when the phone already filled the field. The rules run again as the words change. Nothing is saved until you tap Check.
7. **Check** keeps the included rows. The core appends the capture, its extracted items, and the included events, reminders, and bills to the on-device document. The phone saves that document. If you picked writable calendars, the phone then copies included events into those calendars. On iPhone it can also copy included reminders into Apple Reminders lists you picked. On Android, reminders stay MemoryPocket notifications. If permission is denied or a write fails, the MemoryPocket copy stays. Reminders land on the stories strip when they are due today in the device time zone. If "Keep originals" is off, the file is deleted and the path is not stored.

A recording of "Dentist next Tuesday at 3" should fill that phrase, and the rules should produce the matching date and time. A photo of a bill should fill the amount, due date, and sender when those words are on the page.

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

Check always shows the percent for that row. Leave a row out if the guess is wrong. The core does not write a calendar itself. Creation happens when the person taps Check. The phone then copies included events, and on iPhone included reminders, into the calendars picked in Settings.

### What gets created

- **Event**, only when a date and a spoken clock time are both present. It lasts one hour. The title is the task if there is one ("Dentist"), otherwise a short clip of the text. Calendar kinds from Settings are stored on the event. The actual copy uses the writable calendars you picked. An empty pick means the event stays inside MemoryPocket.
- **Reminder**, when there is a date that is not only the due date of a bill. If nobody said a clock time, the reminder is at 09:00. If the phrase is "tonight" and there is no clock time, it is at 19:00. Those default times lower the confidence. "Read reminders aloud" is copied from Settings onto the reminder.
- **Bill**, when there is an amount and a date or due date. The payee is the sender, or "Bill" if none was found. The amount is stored in cents. A bill that has no separate task and no clock time does not also become a reminder.

Spoken clock times are civil times in the device time zone. The phone sends `utc_offset_minutes` (minutes east of UTC) with the capture. US Pacific in December is -480, so "at 3" on 22 December 2026 is stored as `2026-12-22T23:00:00Z` and shown as 3:00 PM. "Today" and "tomorrow" use the device's calendar date, including late evening when UTC has already rolled forward. An offset of 0 keeps the older UTC behavior.

### Calendar copies

Settings lists writable calendars from the phone's own calendar store. On iPhone that is EventKit: Apple Calendar, Apple Reminders, and Google calendars already synced to the iPhone. On Android that is the calendar provider, including Google and Samsung calendars. There is no Google Calendar sign-in and no Google Calendar API.

A retry does not write a second copy. MemoryPocket stores the native id of each successful copy. If you delete a capture, MemoryPocket deletes its own events, reminders, and bills, and it tries to delete the matching calendar copies. If the phone cannot remove a calendar copy, the MemoryPocket item is still gone and the app says the calendar copy may still be there. Deleting the capture does not remove a calendar event you later edited by hand beyond that stored id.

Android reminders are not copied into a calendar. They stay local notifications inside MemoryPocket.

The same phrases still resolve the same way. With the clock set to Tuesday 15 December 2026 at 12:00 UTC and offset 0:

- Sound: "Dentist next Tuesday at 3" becomes an event and a reminder on Tuesday 22 December 2026 at 15:00 UTC, confidence 62%.
- Photo: a North Grid bill for $45.20 due 5 January 2027. That is a bill only.

## The feed and the stories strip

Home is laid out like a profile, not a stack of forms.

- The header shows an avatar, the name "My pocket", the line "On this device", and a gear that opens Settings.
- A stories strip under the header is today's reminders. Tap one to read the title and time. If read aloud is on for that reminder, the story says so. Mark done stops the remaining nudges for that reminder.
- Open reminders lists every reminder that is not done, including ones due after today. Mark done on that list does the same thing.
- A card shows safe to spend for the sample money cycle and opens the Money planner.
- The feed lists captures like posts: photo or sound, the words that were captured, chips for what was extracted, and whether the original file is kept. Delete asks once, then removes the post. In the core, delete also removes events, reminders, and bills that came from that capture.

A fresh install starts empty. Captures you confirm stay in the document store (`memorypocket.store.v2`) and come back after a restart. A 0.2.0 store is upgraded in place: captures, reminders, and settings stay, and the new calendar-copy list starts empty. A settings file from 0.1.0 (`memorypocket.settings.v1`) is read once when the store is missing, then saved into the document. Delete asks once, then the core removes the capture and the events, reminders, bills, and calendar-copy records linked to it, and the phone deletes the file and tries to delete the calendar copies.

## Reminders and nudges

A reminder has a title, a due time, a done flag, and a read aloud flag.

**Nudges** are repeats after the due time. The first is at the due time. The next ones follow every nudge interval, and they stop at the maximum per day. Defaults are 15 minutes and 8 nudges. Set the maximum to 0 and the plan is empty. The core function is `plan_nudges`. On iPhone and Android the phone schedules those future times as local notifications, and it reschedules them when you change the gap, the cap, or the list. Times that have already passed are not scheduled. Mark done sets the reminder's done flag, saves it, and cancels every remaining nudge for that reminder. The done flag survives a restart. The 30 minute recording note above is separate and is not counted in this daily cap. The web preview does not post system notifications.

**Read aloud** is a saved choice. When it is on, new reminders are marked to be spoken. Opening one on the home screen speaks the title and the time with the device's speech API. Nothing is sent to a network speech service.

## Money planner

Safe to spend is:

`cash on hand + income expected in the window - unpaid bills in the window - overdraft cushion`

The cushion is money you do not treat as spendable. It is the buffer before an overdraft. The default is $100. Safe to spend can be negative. That means the cycle is short by that amount. The number is not clamped to zero.

**Payday mode none.** The window is 30 days starting today. Only income rows whose date falls in the window are counted.

**Payday mode regular.** The window ends on the next payday, including today if today is that weekday. The amount in Settings is added for that day, unless an income row is already dated on that same day (it is not counted twice). Bills due after that payday wait for the next cycle.

The `recurring` flag on an income row is stored and not used yet. The dated row is what counts.

The Money screen's big number is this formula on your device: cash you enter, income rows, bills from captures, your payday setting, and your cushion, using today's date in the device time zone. The worked example below stays on that screen as a labeled sample so the $475 figure is easy to check. It does not replace the live number.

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
| Read reminders aloud | Off | Off or on. On speaks a reminder when you open it. |
| Calendar targets | None | Filled from the writable calendars you pick. Apple, Google, Samsung. None means events stay in MemoryPocket. |
| Writable calendars | None | Event calendars on this phone. On iPhone, reminder lists too. Copies are written only after Check. |
| Local AI fallback | Off | Coming later. Cannot be turned on. |
| Ollama connection | Off | Coming later. Cannot be turned on. |
| AI gateway | Off | Coming later. Cannot be turned on. |
| Video | Off | Coming later, planned for version 1.1. Cannot be turned on. |

The core rejects a document that breaks these ranges, repeats a calendar, or turns a coming later switch on.

## Privacy and data

MemoryPocket is local-first.

- The core store is a JSON document on the device. There is no account and no MemoryPocket server in this design.
- Captures, extracted items, events, reminders, bills, income rows, and settings stay in that document.
- Original photo and sound files stay on the device when "Keep originals" is on, which is the default. Delete on a feed item removes the post and, in the core, the capture plus the events, reminders, and bills linked to it. The phone also tries to delete calendar copies of those items.
- Speech recognition and photo text recognition run on the device. The app does not fall back to a cloud recognizer if on-device reading is missing.
- The bridge messages may contain the words that were seen or heard, because the rules need that text. They are not uploaded by anything in this repository.
- This version does not call a model, an Ollama server, or a gateway. Those paths are extension points and they are marked unavailable. Calendar copies use the phone calendar store, not a network calendar API.
- A later gateway, if it is built, must ask for consent per item before any capture leaves the device. That code is not in this version.
- The repository holds no secrets, tokens, serials, or personal identifiers. Expo project ids and EAS credentials are not committed. Add those in your own Expo account when you are ready to build a binary.

## Architecture

The Rust core is the operator. It owns the data model, the capture pipeline, the rules engine, scheduling, the money planner, and storage with versioned migrations. The Expo app is the interface. Camera, microphone, on-device reading, local notifications, speech, and the phone calendar store are device adapters. They talk to the core with JSON only.

```mermaid
flowchart TB
  subgraph phone [On the device]
    UI[Expo UI]
    Adapters[Camera mic reading notifications calendar]
    Core[Rust core]
    Store[(JSON store schema v3)]
    UI -->|core.request JSON| Core
    Adapters --> UI
    Core --> Rules[Rules extractor]
    Core --> Schedule[Scheduler and nudges]
    Core --> Money[Money planner]
    Core --> Store
  end
  Calendars[Apple Google Samsung calendars]
  Adapters -->|copy of a confirmed event or iPhone reminder| Calendars
```

Extension points already in the core:

- The `Extractor` trait. `RulesExtractor` is the only implementation. A local model or an Ollama client can be added beside it without changing the message shapes.
- `capabilities()` lists `rules_extractor`, `on_device_recognition`, and `calendar_copy` as available, and lists local model, Ollama, in-app MCP, the HTTP gateway, agent-to-agent, and video as unavailable.

Not in this version, on purpose: an in-app MCP server, a llama.cpp fallback, an Ollama client, an HTTP gateway, and agent-to-agent messaging. Do not stub those as if they worked.

### JSON bridge

Three messages are specified. Schemas live in `schemas/`. Examples live in `schemas/examples/`. The Rust types use the same field names, and tests reject a document that does not match.

The phone does not call those messages by themselves. It sends one `core.request` and reads one `core.response`. The request carries the current document, the op, and, for a capture, the device offset. The response carries the document to save, plus `extraction.result` and `schedule.create` when the op is `capture.submitted`. Preview does not write the document. `schedule.commit` does, and only for ids in `include_ids`. Other ops are `store.empty`, `capture.delete`, `settings.save`, `income.upsert`, `income.delete`, `money.plan`, `nudges.plan`, `reminder.done`, and `calendar.copies.save`. The core never reads or writes a file. The phone does.

```json
{
  "type": "core.request",
  "version": "1",
  "op": "capture.submitted",
  "utc_offset_minutes": -480,
  "now": "2026-12-15T20:00:00Z",
  "document": { "schema_version": 3 },
  "message": { "type": "capture.submitted", "version": "1" }
}
```

The `document` in that sketch is the full store. The `message` is a complete `capture.submitted` object. `utc_offset_minutes` is minutes east of UTC.

On the web, the app runs the core as WASM (`app/assets/memorypocket_core.wasm`). Expo Go and other hosts without WebAssembly load `app/assets/coreFallback.txt`, which is the same WASM turned into JavaScript. Both export `mp_begin` and `mp_dispatch`. Tests check that the two builds return the same JSON for the dentist phrase. Rebuild both with `sh scripts/build-core.sh` after a core change. CI fails if the committed files drift. The script needs Rust 1.83.0, the `wasm32-unknown-unknown` target, and Node.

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
| 2 | Settings. |
| 3 | Calendar copies, current version. |

`migrate` moves up or down one version at a time. Going from 3 down to 2 drops calendar copies. Going from 2 down to 1 drops settings. Coming back up writes defaults or an empty copy list. Captures survive that round trip. A 0.2.0 document is version 2 and upgrades to version 3 on load. A document newer than this build is refused, so an older app does not guess at a future shape.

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

`npm test` checks the gesture state machine, the money formula, settings sanitizing, the time zone offset, pocket persistence, nudge and recording schedules, speech lines, recognition notes, calendar copy planning, reminder done, and the WASM bridge against the JavaScript fallback. It does not need a phone. `npm start` opens the Expo dev tools. Phone binaries are meant to be built with Expo Application Services (EAS), because a Mac is not required:

```bash
cd app
npx eas build --platform android --profile preview
npx eas build --platform ios --profile production
```

`app/eas.json` only names profiles. It has no credentials, no tokens, and no Expo project id. `eas build` will ask you to log in and will store credentials in your Expo account, not in git. Do not commit them.

There is no iOS or Android project directory yet. Expo generates the native projects in the cloud when you build. On-device reading, calendar copies, and the extra permission prompts need that development or store build. Expo Go can still open the web-style preview path for typing, Check, and the store, but it does not include the local recognition module.

### Bazel

The Bazel workspace uses rules_rust 0.75.0 and bzlmod (`MODULE.bazel`). It builds the same crate as Cargo.

First time, with network access, generate the crate repo and run the tests:

```bash
CARGO_BAZEL_REPIN=1 bazel sync --only=crates
bazel test //core:memorypocket_core_test
```

The Rust toolchain pinned for Bazel and for the WASM build is 1.83.0, edition 2021. Schema files are compile inputs so the validation tests can `include_str!` them. If Bazel cannot download toolchains, use Cargo. Do not let a Bazel failure block other work.

### The on-device core binary

```bash
sh scripts/build-core.sh
```

That writes `app/assets/memorypocket_core.wasm` and `app/assets/coreFallback.txt`. Commit both when the core changes. The script uses `binaryen` 132 for `wasm2js`. It remaps the Cargo home to `/cargo` so the bytes do not depend on where crates were downloaded. The text file is an asset, not a source module, so the app bundler does not parse it.

### GitHub Actions

`.github/workflows/ci.yml` runs on pull requests and on pushes to `main`.

- Rust job: Rust 1.83.0, `cargo test --workspace --locked`, then `scripts/build-core.sh` must leave the committed WASM and JS fallback unchanged
- App job: `npm ci`, `npm run typecheck`, `npm test`

The workflow sets `contents: read` and uses no secrets.

## Versioning and releases

The version is **0.3.0** in all of these places:

- `core/Cargo.toml` (via the workspace)
- `app/package.json`
- `app/app.json`
- `CHANGELOG.md`

Releases follow semantic versioning. The changelog is the human record. When a release is published, create **one git tag** on the release commit on `main`, named `v` plus the version (`v0.3.0`). Do not tag every pull request. This tree is 0.3.0. The tag is added at publish time, not by the pull request itself.

## Roadmap

| When | What |
| --- | --- |
| 0.1.0 | Rules engine, JSON messages, store migrations, Expo shell, Settings, sample Check and Money screens. |
| 0.2.0 | The phone calls the core. The store survives restarts. Photo and sound capture. Device time zone. Local nudges, the 30 minute recording notification, and read aloud. |
| 0.3.0 (this tree) | On-device reading of photos and recordings. Optional typing. Calendar copies through the phone calendar store. Mark a reminder done. |
| 1.1 | Video in the slide-up slot. The "coming soon" label goes away. |
| Later | Local model fallback, then an Ollama connection, for words the rules still miss. |
| Later | In-app MCP server. |
| Later | HTTP gateway that asks for consent on each item before it leaves the device. |
| Later | Agent-to-agent link. |

Each later item should land behind the capability list, off until it works on device, with originals still local by default.

## What 0.3.0 still leaves for later

- Video capture. The slide slot and the Settings switch stay off.
- Local AI, Ollama, the AI gateway, in-app MCP, and agent-to-agent. The capability list marks them unavailable.
- Recurring income. The flag is stored. The planner counts the dated row.
- The web preview does not read photos or recordings, does not copy calendars, and does not schedule system notifications. iPhone and Android development builds do.
- Android on-device file transcription needs Android 13 or later and an installed on-device speech model. Older Android phones keep the capture and ask you to type.
- Haptics use the platform vibrate API. A device with no vibrator simply does not tick.

## Layout

```
core/                 Rust crate, including the JSON dispatch and WASM entry
schemas/              JSON Schemas and examples
app/                  Expo TypeScript shell
app/modules/          Local Expo module for on-device reading
app/assets/           WASM build of the core
scripts/build-core.sh Rebuild WASM and the JS fallback
MODULE.bazel          Bazel workspace
.github/workflows/    CI
CHANGELOG.md
```
