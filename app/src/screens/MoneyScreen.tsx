import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { exampleCycle, formatDollars } from "../money";
import { theme } from "../theme";
import type { AppSettings } from "../types";

interface Props {
  settings: AppSettings;
  onBack: () => void;
}

export function MoneyScreen({ settings, onBack }: Props) {
  const snapshot = exampleCycle(settings.overdraftCushionCents);
  const payday =
    settings.paydayMode === "regular"
      ? `Your payday setting is regular, ${settings.paydayWeekday}, ${formatDollars(settings.paydayAmountCents ?? 0)}.`
      : "Your payday setting is none.";
  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.kicker}>Money planner</Text>
      <Text style={styles.title}>Safe to spend</Text>
      <Text style={styles.big}>{formatDollars(snapshot.safeToSpendCents)}</Text>
      <Text style={styles.lead}>
        Cash on hand, plus income you expect before the next payday, minus bills due by then, minus the cushion you do not want to touch.
      </Text>
      <View style={styles.card}>
        <Line label="Cash on hand" value="$420.00" />
        <Line label="Payday Friday, Dec 18" value="$800.00" />
        <Line label="Rent, due Dec 16" value="-$600.00" />
        <Line label="Phone, due Dec 18" value="-$45.00" />
        <Line label="Insurance, due Dec 28" value="After payday, not counted" />
        <Line label="Overdraft cushion" value={formatDollars(-snapshot.cushionCents)} />
        <Line label="Safe to spend" value={formatDollars(snapshot.safeToSpendCents)} strong />
      </View>
      <Text style={styles.note}>
        This table is one sample cycle. It always uses a regular Friday payday of $800, so the insurance bill on Dec 28 stays outside the cycle. Your saved cushion is the amount subtracted above. With the default $100 cushion, safe to spend is $475.00.
      </Text>
      <Text style={styles.note}>
        {payday} That setting does not change this sample. On a real cycle, payday mode none uses 30 days and only the income rows you enter. Bills after the window wait.
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} style={styles.back}>
        <Text style={styles.backText}>Back</Text>
      </Pressable>
    </ScrollView>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <Text style={[styles.lineLabel, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.lineValue, strong && styles.strong]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.paper },
  content: { padding: 20, paddingBottom: 40 },
  kicker: { color: theme.accent, fontWeight: "700" },
  title: { fontSize: 32, fontWeight: "700", color: theme.ink },
  big: { fontSize: 40, fontWeight: "700", color: theme.ink, marginTop: 8 },
  lead: { marginTop: 8, color: theme.ink, lineHeight: 22 },
  card: {
    marginTop: 16,
    backgroundColor: theme.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.line,
    padding: 14,
    gap: 10,
  },
  line: { flexDirection: "row", justifyContent: "space-between", gap: 12 },
  lineLabel: { color: theme.ink, flex: 1 },
  lineValue: { color: theme.ink, fontWeight: "600" },
  strong: { fontWeight: "700" },
  note: { marginTop: 12, color: theme.muted, lineHeight: 20 },
  back: { marginTop: 16, minHeight: 44, justifyContent: "center" },
  backText: { color: theme.accent, fontSize: 16, fontWeight: "700" },
});
