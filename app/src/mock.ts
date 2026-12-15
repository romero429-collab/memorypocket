import type { CheckDraft, FeedPost, StoryReminder } from "./types";

export const INITIAL_POSTS: FeedPost[] = [
  {
    id: "post_dentist",
    kind: "audio",
    createdLabel: "Today, 9:10 AM",
    text: "Dentist next Tuesday at 3",
    chips: ["Tue Dec 22, 3:00 PM", "Reminder"],
    keepOriginal: true,
  },
  {
    id: "post_grid",
    kind: "photo",
    createdLabel: "Yesterday",
    text: "NORTH GRID. Amount due $45.20. Due date: Jan 5",
    chips: ["North Grid", "$45.20", "Due Jan 5, 2027"],
    keepOriginal: true,
  },
];

export const INITIAL_STORIES: StoryReminder[] = [
  {
    id: "story_dentist",
    title: "Dentist",
    timeLabel: "3:00 PM",
    readAloud: false,
  },
  {
    id: "story_water",
    title: "Water bill",
    timeLabel: "Due today",
    readAloud: false,
  },
  {
    id: "story_pharmacy",
    title: "Call pharmacy",
    timeLabel: "5:00 PM",
    readAloud: false,
  },
];

const PREVIEW_NOTE =
  "Preview for December 15, 2026. The on-device rules in the Rust core produce this shape. This shell shows that sample until the phone is wired to the core.";

export function audioDraft(captureId: string): CheckDraft {
  return {
    captureId,
    kind: "audio",
    text: "Dentist next Tuesday at 3",
    note: PREVIEW_NOTE,
    rows: [
      {
        id: `${captureId}_event`,
        bucket: "event",
        title: "Dentist",
        detail: "Tue Dec 22, 2026, 3:00 PM to 4:00 PM",
        confidence: 0.62,
        selected: true,
      },
      {
        id: `${captureId}_reminder`,
        bucket: "reminder",
        title: "Dentist",
        detail: "Tue Dec 22, 2026, 3:00 PM",
        confidence: 0.62,
        selected: true,
      },
    ],
  };
}

export function photoDraft(captureId: string): CheckDraft {
  return {
    captureId,
    kind: "photo",
    text: "NORTH GRID. Amount due $45.20. Due date: Jan 5",
    note: PREVIEW_NOTE,
    rows: [
      {
        id: `${captureId}_bill`,
        bucket: "bill",
        title: "North Grid",
        detail: "$45.20 due Tue Jan 5, 2027",
        confidence: 0.87,
        selected: true,
      },
    ],
  };
}
