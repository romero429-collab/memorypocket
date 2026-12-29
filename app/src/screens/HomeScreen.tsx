import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { CaptureButton } from "../components/CaptureButton";
import { FeedPost } from "../components/FeedPost";
import { ProfileHeader } from "../components/ProfileHeader";
import { StoriesStrip } from "../components/StoriesStrip";
import { formatDollars } from "../money";
import { theme } from "../theme";
import type { AppSettings, FeedPost as FeedPostData, OpenReminder, StoryReminder } from "../types";

interface Props {
  posts: FeedPostData[];
  stories: StoryReminder[];
  openReminders: OpenReminder[];
  selectedStoryId: string | null;
  settings: AppSettings;
  safeToSpendCents: number | null;
  banner: string | null;
  onOpenSettings: () => void;
  onOpenMoney: () => void;
  onSelectStory: (id: string) => void;
  onMarkDone: (id: string) => void;
  onDelete: (id: string) => void;
  onPhoto: () => void;
  onLatchAudio: () => void;
  onConfirmAudio: () => void;
  onDiscardAudio: () => void;
}

export function HomeScreen({
  posts,
  stories,
  openReminders,
  selectedStoryId,
  settings,
  safeToSpendCents,
  banner,
  onOpenSettings,
  onOpenMoney,
  onSelectStory,
  onMarkDone,
  onDelete,
  onPhoto,
  onLatchAudio,
  onConfirmAudio,
  onDiscardAudio,
}: Props) {
  const selected = stories.find((story) => story.id === selectedStoryId);
  return (
    <View style={styles.screen}>
      <ScrollView style={styles.list} contentContainerStyle={styles.scroll}>
        <ProfileHeader
          captures={posts.length}
          reminders={stories.length}
          onOpenSettings={onOpenSettings}
        />
        <StoriesStrip
          stories={stories}
          selectedId={selectedStoryId}
          onSelect={onSelectStory}
        />
        {banner ? <Text style={styles.banner}>{banner}</Text> : null}
        {selected ? (
          <View style={styles.storyBox}>
            <Text style={styles.storyDetail}>
              {selected.title}. {selected.timeLabel}.
              {selected.readAloud ? " Marked to read aloud." : ""}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Mark ${selected.title} done`}
              onPress={() => onMarkDone(selected.id)}
              style={styles.done}
            >
              <Text style={styles.doneText}>Mark done</Text>
            </Pressable>
          </View>
        ) : null}
        {openReminders.length > 0 ? (
          <View style={styles.reminderList}>
            <Text style={styles.reminderHeading}>Open reminders</Text>
            {openReminders.map((reminder) => (
              <View key={reminder.id} style={styles.reminderRow}>
                <View style={styles.reminderText}>
                  <Text style={styles.reminderTitle}>{reminder.title}</Text>
                  <Text style={styles.reminderWhen}>
                    {reminder.dayLabel}, {reminder.timeLabel}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Mark ${reminder.title} done`}
                  onPress={() => onMarkDone(reminder.id)}
                  style={styles.done}
                >
                  <Text style={styles.doneText}>Mark done</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open money planner"
          onPress={onOpenMoney}
          style={styles.money}
        >
          <Text style={styles.moneyLabel}>Safe to spend</Text>
          <Text style={styles.moneyValue}>
            {safeToSpendCents == null ? "..." : formatDollars(safeToSpendCents)}
          </Text>
          <Text style={styles.moneyNote}>
            From cash, income, and bills on this device. Tap for the breakdown.
          </Text>
        </Pressable>
        {posts.length === 0 ? (
          <Text style={styles.empty}>No captures yet. Use the button below.</Text>
        ) : (
          posts.map((post) => <FeedPost key={post.id} post={post} onDelete={onDelete} />)
        )}
      </ScrollView>
      <CaptureButton
        swapped={settings.slideDirectionSwap}
        oneHanded={settings.oneHandedMode}
        onPhoto={onPhoto}
        onLatchAudio={onLatchAudio}
        onConfirmAudio={onConfirmAudio}
        onDiscardAudio={onDiscardAudio}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.paper },
  list: { flex: 1 },
  scroll: { paddingBottom: 16 },
  storyBox: { marginHorizontal: 20, marginTop: 8 },
  storyDetail: { color: theme.ink },
  reminderList: { marginHorizontal: 16, marginTop: 16 },
  reminderHeading: { color: theme.ink, fontWeight: "700", marginBottom: 8 },
  reminderRow: {
    backgroundColor: theme.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.line,
    padding: 12,
    marginBottom: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  reminderText: { flex: 1 },
  reminderTitle: { color: theme.ink, fontWeight: "700" },
  reminderWhen: { color: theme.muted, marginTop: 2 },
  done: {
    marginTop: 8,
    alignSelf: "flex-start",
    backgroundColor: theme.accent,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  doneText: { color: theme.white, fontWeight: "700" },
  banner: {
    marginHorizontal: 16,
    marginTop: 12,
    backgroundColor: "#fff7ed",
    color: theme.ink,
    borderRadius: 12,
    padding: 12,
    lineHeight: 20,
  },
  money: {
    marginHorizontal: 16,
    marginTop: 16,
    backgroundColor: theme.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.line,
    padding: 14,
  },
  moneyLabel: { color: theme.muted, fontWeight: "600" },
  moneyValue: { fontSize: 28, fontWeight: "700", color: theme.ink, marginTop: 4 },
  moneyNote: { color: theme.muted, marginTop: 4 },
  empty: { margin: 20, color: theme.muted },
});
