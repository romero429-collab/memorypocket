import { useState } from "react";
import { Audio } from "expo-av";
import { Image, Pressable, StyleSheet, Text, View } from "react-native";

import { theme } from "../theme";
import type { FeedPost as FeedPostData } from "../types";

interface Props {
  post: FeedPostData;
  onDelete: (id: string) => void;
}

export function FeedPost({ post, onDelete }: Props) {
  const [confirming, setConfirming] = useState(false);
  return (
    <View style={styles.card}>
      <View style={styles.meta}>
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{post.kind === "photo" ? "Photo" : "Sound"}</Text>
        </View>
        <Text style={styles.time}>{post.createdLabel}</Text>
      </View>
      {post.imageUri ? (
        <Image
          source={{ uri: post.imageUri }}
          accessibilityLabel="Captured photo"
          resizeMode="cover"
          style={styles.photo}
        />
      ) : (
        <View style={[styles.preview, post.kind === "audio" && styles.previewAudio]}>
          <Text style={styles.previewText}>
            {post.kind === "photo" ? "Photo on this device" : "Sound on this device"}
          </Text>
        </View>
      )}
      {post.audioUri ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Play sound"
          onPress={() => {
            void Audio.Sound.createAsync({ uri: post.audioUri as string }).then(async ({ sound }) => {
              sound.setOnPlaybackStatusUpdate((status) => {
                if (status.isLoaded && status.didJustFinish) void sound.unloadAsync();
              });
              await sound.playAsync();
            });
          }}
          style={styles.play}
        >
          <Text style={styles.playText}>Play sound</Text>
        </Pressable>
      ) : null}
      <Text style={styles.body}>{post.text}</Text>
      <View style={styles.chips}>
        {post.chips.map((chip, index) => (
          <View key={`${chip}-${index}`} style={styles.chip}>
            <Text style={styles.chipText}>{chip}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.keep}>
        {post.keepOriginal
          ? "Original kept on this device."
          : "Original was not kept."}
      </Text>
      {confirming ? (
        <View style={styles.confirmRow}>
          <Text style={styles.confirmCopy}>Delete this, including the original?</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Confirm delete"
            onPress={() => onDelete(post.id)}
            style={styles.delete}
          >
            <Text style={styles.deleteText}>Delete</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Keep this capture"
            onPress={() => setConfirming(false)}
          >
            <Text style={styles.keepBtn}>Keep</Text>
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Delete capture"
          onPress={() => setConfirming(true)}
        >
          <Text style={styles.deleteQuiet}>Delete</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginTop: 14,
    backgroundColor: theme.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.line,
    padding: 14,
  },
  meta: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  badge: {
    backgroundColor: theme.accentSoft,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  badgeText: { color: theme.accent, fontWeight: "700", fontSize: 12 },
  time: { color: theme.muted, fontSize: 12 },
  preview: {
    marginTop: 12,
    height: 72,
    borderRadius: 12,
    backgroundColor: "#efe7dc",
    alignItems: "center",
    justifyContent: "center",
  },
  previewAudio: { backgroundColor: "#d7efe9" },
  previewText: { color: theme.ink, fontWeight: "600" },
  photo: { marginTop: 12, height: 180, borderRadius: 12, backgroundColor: "#efe7dc" },
  play: { marginTop: 8, alignSelf: "flex-start" },
  playText: { color: theme.accent, fontWeight: "700" },
  body: { marginTop: 12, color: theme.ink, fontSize: 16, lineHeight: 22 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  chip: {
    borderRadius: 999,
    backgroundColor: theme.paper,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  chipText: { color: theme.ink, fontSize: 12 },
  keep: { marginTop: 10, color: theme.muted, fontSize: 12 },
  deleteQuiet: { marginTop: 8, color: theme.record, fontWeight: "600" },
  confirmRow: { marginTop: 10, gap: 8 },
  confirmCopy: { color: theme.ink },
  delete: {
    backgroundColor: theme.record,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  deleteText: { color: theme.white, fontWeight: "700" },
  keepBtn: { textAlign: "center", color: theme.muted, paddingVertical: 6 },
});
