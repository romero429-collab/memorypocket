import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { theme } from "../theme";
import type { AppSettings, CheckDraft } from "../types";

interface Props {
  draft: CheckDraft;
  settings: AppSettings;
  onToggle: (id: string) => void;
  onCheck: () => void;
  onBack: () => void;
}

const CALENDAR_LABEL: Record<string, string> = {
  apple: "Apple",
  google: "Google",
  samsung: "Samsung",
};

export function CheckScreen({ draft, settings, onToggle, onCheck, onBack }: Props) {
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
        <Text style={styles.title}>Check</Text>
        <Text style={styles.phrase}>{draft.text}</Text>
        <Text style={styles.note}>{draft.note}</Text>
        <Text style={styles.targets}>{targets}</Text>
        {settings.readRemindersAloud ? (
          <Text style={styles.note}>
            Read aloud is on. Speech plays on the phone in a later update. The choice is saved on this device.
          </Text>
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
        style={styles.check}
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
  phrase: { marginTop: 12, fontSize: 18, color: theme.ink, lineHeight: 24 },
  note: { marginTop: 8, color: theme.muted, lineHeight: 20 },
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
  checkText: { color: theme.white, fontSize: 18, fontWeight: "700" },
  backTop: { alignSelf: "flex-start", marginBottom: 12, minHeight: 32, justifyContent: "center" },
  back: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  backText: { color: theme.muted, fontSize: 16 },
});
