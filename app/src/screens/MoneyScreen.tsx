import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";

import { clampMoneyCents, dollarsToCents, formatCents, formatDayLabel, localDay, deviceTimeZone, type CoreBill, type CoreIncome, type CoreMoney } from "../bridgeLogic";
import { exampleCycle, formatDollars } from "../money";
import { theme } from "../theme";
import type { AppSettings } from "../types";

interface Props {
  settings: AppSettings;
  cashOnHandCents: number;
  money: CoreMoney | null;
  bills: CoreBill[];
  income: CoreIncome[];
  onCash: (cents: number) => void;
  onAddIncome: (entry: { label: string; amountCents: number; expectedOn: string }) => void;
  onDeleteIncome: (id: string) => void;
  onBack: () => void;
}

export function MoneyScreen({
  settings,
  cashOnHandCents,
  money,
  bills,
  income,
  onCash,
  onAddIncome,
  onDeleteIncome,
  onBack,
}: Props) {
  const sample = exampleCycle(settings.overdraftCushionCents);
  const today = localDay(new Date(), deviceTimeZone());
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [expectedOn, setExpectedOn] = useState(today);
  const [formError, setFormError] = useState<string | null>(null);
  const payday =
    settings.paydayMode === "regular"
      ? `Your payday setting is regular, ${settings.paydayWeekday}, ${formatDollars(settings.paydayAmountCents ?? 0)}.`
      : "Your payday setting is none. The window is 30 days, and only dated income rows count.";

  function add() {
    const cents = dollarsToCents(amount);
    if (!label.trim()) {
      setFormError("Add a label.");
      return;
    }
    if (cents == null) {
      setFormError("Enter an amount from $0 to $1,000,000, with up to two decimals.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expectedOn)) {
      setFormError("Enter the date as YYYY-MM-DD.");
      return;
    }
    setFormError(null);
    onAddIncome({ label: label.trim(), amountCents: cents, expectedOn });
    setLabel("");
    setAmount("");
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Text style={styles.kicker}>Money planner</Text>
      <Text style={styles.title}>Safe to spend</Text>
      <Text style={styles.big}>{money ? formatCents(money.safe_to_spend_cents) : "..."}</Text>
      <Text style={styles.lead}>
        Cash on hand, plus income you expect before the window ends, minus unpaid bills in that window, minus the cushion you do not want to touch.
      </Text>
      <Text style={styles.note}>{payday} Window ends {money ? formatDayLabel(money.horizon) : "when the plan loads"}.</Text>
      <View style={styles.card}>
        <Line label="Cash on hand" value={formatCents(money?.cash_on_hand_cents ?? cashOnHandCents)} />
        <Line label="Income in the window" value={formatCents(money?.expected_income_cents ?? 0)} />
        <Line label="Bills in the window" value={formatCents(-(money?.bills_due_cents ?? 0))} />
        <Line label="Overdraft cushion" value={formatCents(-(money?.cushion_cents ?? settings.overdraftCushionCents))} />
        <Line label="Safe to spend" value={formatCents(money?.safe_to_spend_cents ?? 0)} strong />
      </View>
      <View style={styles.stepper}>
        <Text style={styles.label}>Cash on hand</Text>
        <View style={styles.row}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Decrease cash on hand"
            onPress={() => onCash(clampMoneyCents(cashOnHandCents - 2_500))}
            style={styles.step}
          >
            <Text style={styles.stepText}>-</Text>
          </Pressable>
          <Text style={styles.value}>{formatDollars(cashOnHandCents)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Increase cash on hand"
            onPress={() => onCash(clampMoneyCents(cashOnHandCents + 2_500))}
            style={styles.step}
          >
            <Text style={styles.stepText}>+</Text>
          </Pressable>
        </View>
      </View>

      <Text style={styles.section}>Bills on this device</Text>
      {bills.length === 0 ? <Text style={styles.note}>No bills yet. A photo or sound with an amount and a date adds one.</Text> : null}
      {bills.map((bill) => (
        <Text key={bill.id} style={styles.item}>
          {bill.payee}, {formatCents(bill.amount_cents)}, due {formatDayLabel(bill.due_on)}
          {bill.paid ? ", paid" : ""}
        </Text>
      ))}

      <Text style={styles.section}>Income</Text>
      {income.length === 0 ? <Text style={styles.note}>No income rows yet.</Text> : null}
      {income.map((entry) => (
        <View key={entry.id} style={styles.income}>
          <Text style={styles.item}>
            {entry.label}, {formatCents(entry.amount_cents)}, {formatDayLabel(entry.expected_on)}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${entry.label}`} onPress={() => onDeleteIncome(entry.id)}>
            <Text style={styles.remove}>Remove</Text>
          </Pressable>
        </View>
      ))}
      <TextInput
        accessibilityLabel="Income label"
        value={label}
        onChangeText={setLabel}
        placeholder="Label"
        placeholderTextColor={theme.muted}
        style={styles.input}
      />
      <TextInput
        accessibilityLabel="Income amount"
        value={amount}
        onChangeText={setAmount}
        placeholder="Amount, such as 800"
        placeholderTextColor={theme.muted}
        keyboardType="decimal-pad"
        style={styles.input}
      />
      <TextInput
        accessibilityLabel="Income date"
        value={expectedOn}
        onChangeText={setExpectedOn}
        placeholder="YYYY-MM-DD"
        placeholderTextColor={theme.muted}
        autoCapitalize="none"
        style={styles.input}
      />
      {formError ? <Text style={styles.error}>{formError}</Text> : null}
      <Pressable accessibilityRole="button" accessibilityLabel="Add income" onPress={add} style={styles.add}>
        <Text style={styles.addText}>Add income</Text>
      </Pressable>

      <Text style={styles.section}>Sample cycle</Text>
      <Text style={styles.bigSample}>{formatDollars(sample.safeToSpendCents)}</Text>
      <View style={styles.card}>
        <Line label="Cash on hand" value="$420.00" />
        <Line label="Payday Friday, Dec 18" value="$800.00" />
        <Line label="Rent, due Dec 16" value="-$600.00" />
        <Line label="Phone, due Dec 18" value="-$45.00" />
        <Line label="Insurance, due Dec 28" value="After payday, not counted" />
        <Line label="Overdraft cushion" value={formatDollars(-sample.cushionCents)} />
        <Line label="Safe to spend" value={formatDollars(sample.safeToSpendCents)} strong />
      </View>
      <Text style={styles.note}>
        This table is the worked example for Tuesday 15 December 2026. Payday in the sample is Friday 18 December, $800, so the insurance bill on Dec 28 stays outside the cycle. Your saved cushion is the amount subtracted. With the default $100 cushion, safe to spend is $475.00. The number at the top is your device, not this sample.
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
  section: { marginTop: 22, fontSize: 18, fontWeight: "700", color: theme.ink },
  big: { fontSize: 40, fontWeight: "700", color: theme.ink, marginTop: 8 },
  bigSample: { fontSize: 28, fontWeight: "700", color: theme.ink, marginTop: 8 },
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
  item: { marginTop: 8, color: theme.ink },
  income: { marginTop: 8 },
  remove: { color: theme.record, fontWeight: "600", marginTop: 2 },
  input: {
    marginTop: 8,
    borderWidth: 1,
    borderColor: theme.line,
    borderRadius: 12,
    backgroundColor: theme.card,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: theme.ink,
  },
  error: { marginTop: 8, color: theme.record },
  add: {
    marginTop: 12,
    backgroundColor: theme.accent,
    borderRadius: 12,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  addText: { color: theme.white, fontWeight: "700" },
  stepper: { marginTop: 16 },
  label: { color: theme.ink, fontWeight: "600" },
  row: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  step: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.line,
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: { fontSize: 22, color: theme.ink },
  value: { minWidth: 96, textAlign: "center", fontWeight: "700", color: theme.ink },
  back: { marginTop: 16, minHeight: 44, justifyContent: "center" },
  backText: { color: theme.accent, fontSize: 16, fontWeight: "700" },
});
