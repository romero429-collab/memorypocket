import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { theme } from "../theme";
import type { AppSettings, CheckDraft } from "../types";

interface Props {
  draft: CheckDraft;
  settings: AppSettings;
  onToggle: (id: string) => void;
  onChangeText: (text: string) => void;
  onCheck: () => void;
  onBack: () => void;
}

const CALENDAR_LABEL: Record<string, string> = {
  apple: "Apple",
  google: "Google",
  samsung: "Samsung",
};

export function CheckScreen({ draft, settings, onToggle, onChangeText, onCheck, onBack }: Props) {
  const targets =
    settings.calendarTargets.length === 0
      ? "Saved in MemoryPocket only."
      : `Calendars: ${settings.calendarTargets.map((target) => CALENDAR_LABEL[target]).join(", ")}.`;
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.backTop}>
          <Text style={styles.backText}>Back</Text>
        </Pressable>
        <Text style={styles.kicker}>{draft.kind === "photo" ? "Photo" : "Sound"}</Text>
        {draft.kind === "photo" && draft.localPath ? (
          <Image
            source={{ uri: draft.localPath }}
            accessibilityLabel="Captured photo"
            resizeMode="cover"
            style={styles.photo}
          />
        ) : null}
        <Text style={styles.title}>Check</Text>
        <Text style={styles.fieldLabel}>Words in this capture</Text>
        <TextInput
          accessibilityLabel="Words in this capture"
          value={draft.text}
          onChangeText={onChangeText}
          multiline
          placeholder="Type what the photo shows or what you said."
          placeholderTextColor={theme.muted}
          style={styles.input}
        />
        <Text style={styles.note}>{draft.note}</Text>
        {draft.error ? <Text style={styles.error}>{draft.error}</Text> : null}
        <Text style={styles.targets}>{targets} Calendar apps are not opened yet.</Text>
        {settings.readRemindersAloud ? (
          <Text style={styles.note}>
            Read aloud is on. Open a reminder on the home screen and this device speaks it.
          </Text>
        ) : null}
        {draft.rows.length === 0 ? (
          <Text style={styles.note}>Nothing to add yet. The words above are what the rules read.</Text>
        ) : null}
        {draft.rows.map((row) => (
          <Pressable
            key={row.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: row.selected }}
            accessibilityLabel={`${row.title}, ${Math.round(row.confidence * 100)} percent`}
            onPress={() => onToggle(row.id)}
            style={[styles.row, !row.selected && styles.rowOff]}
          >
            <Text style={styles.bucket}>{row.bucket}</Text>
            <Text style={styles.rowTitle}>{row.title}</Text>
            <Text style={styles.detail}>{row.detail}</Text>
            <Text style={styles.conf}>{Math.round(row.confidence * 100)}% confidence</Text>
            <Text style={styles.toggle}>{row.selected ? "Included" : "Left out"}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Check and save on this device"
        onPress={onCheck}
        disabled={!draft.capture}
        style={[styles.check, !draft.capture && styles.checkOff]}
      >
        <Text style={styles.checkText}>Check</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
        <Text style={styles.backText}>Back</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.paper, padding: 20 },
  scroll: { paddingBottom: 12 },
  kicker: { color: theme.accent, fontWeight: "700" },
  title: { fontSize: 32, fontWeight: "700", color: theme.ink, marginTop: 4 },
  photo: { marginTop: 12, width: "100%", height: 180, borderRadius: 12, backgroundColor: "#efe7dc" },
  fieldLabel: { marginTop: 16, color: theme.ink, fontWeight: "600" },
  input: {
    marginTop: 8,
    minHeight: 88,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.line,
    backgroundColor: theme.card,
    padding: 12,
    color: theme.ink,
    fontSize: 18,
    textAlignVertical: "top",
  },
  note: { marginTop: 8, color: theme.muted, lineHeight: 20 },
  error: { marginTop: 8, color: theme.record, lineHeight: 20 },
  targets: { marginTop: 8, color: theme.ink },
  row: {
    marginTop: 12,
    backgroundColor: theme.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.accent,
    padding: 12,
  },
  rowOff: { borderColor: theme.line, opacity: 0.7 },
  bucket: { color: theme.accent, fontWeight: "700", textTransform: "capitalize" },
  rowTitle: { fontSize: 18, fontWeight: "700", color: theme.ink, marginTop: 4 },
  detail: { color: theme.ink, marginTop: 2 },
  conf: { color: theme.muted, marginTop: 4 },
  toggle: { marginTop: 6, fontWeight: "600", color: theme.ink },
  check: {
    backgroundColor: theme.accent,
    borderRadius: 14,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
  },
  checkOff: { opacity: 0.45 },
  checkText: { color: theme.white, fontSize: 18, fontWeight: "700" },
  backTop: { alignSelf: "flex-start", marginBottom: 12, minHeight: 32, justifyContent: "center" },
  back: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  backText: { color: theme.muted, fontSize: 16 },
});
