import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { theme } from "../theme";
import type { StoryReminder } from "../types";

interface Props {
  stories: StoryReminder[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

export function StoriesStrip({ stories, selectedId, onSelect }: Props) {
  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Today</Text>
      {stories.length === 0 ? (
        <Text style={styles.empty}>No reminders for today.</Text>
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          {stories.map((story) => {
            const selected = story.id === selectedId;
            return (
              <Pressable
                key={story.id}
                accessibilityRole="button"
                accessibilityLabel={`${story.title}, ${story.timeLabel}`}
                onPress={() => onSelect(story.id)}
                style={styles.item}
              >
                <View style={[styles.ring, selected && styles.ringOn]}>
                  <View style={styles.inner}>
                    <Text style={styles.mark}>{story.title.slice(0, 1)}</Text>
                  </View>
                </View>
                <Text style={styles.title} numberOfLines={2}>
                  {story.title}
                </Text>
                <Text style={styles.time}>{story.timeLabel}</Text>
                {story.readAloud ? <Text style={styles.aloud}>Read aloud</Text> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 18 },
  label: {
    marginLeft: 20,
    marginBottom: 8,
    color: theme.muted,
    fontSize: 13,
    fontWeight: "600",
  },
  empty: { marginLeft: 20, color: theme.muted },
  item: { width: 104, alignItems: "center", marginLeft: 12 },
  ring: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 2,
    borderColor: theme.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  ringOn: { backgroundColor: theme.accentSoft },
  inner: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: theme.card,
    alignItems: "center",
    justifyContent: "center",
  },
  mark: { fontWeight: "700", color: theme.accent, fontSize: 18 },
  title: { marginTop: 6, fontSize: 12, color: theme.ink, fontWeight: "600" },
  time: { fontSize: 11, color: theme.muted },
  aloud: { fontSize: 10, color: theme.accent },
});
