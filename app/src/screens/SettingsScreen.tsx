import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";

import { formatDollars } from "../money";
import {
  CALENDARS,
  WEEKDAYS,
  stepInterval,
} from "../settingsModel";
import { theme } from "../theme";
import type { AppSettings, CalendarTarget, WeekdayName } from "../types";

interface Props {
  settings: AppSettings;
  onChange: (settings: AppSettings) => void;
  onBack: () => void;
}

const WEEKDAY_LABEL: Record<WeekdayName, string> = {
  monday: "Mon",
  tuesday: "Tue",
  wednesday: "Wed",
  thursday: "Thu",
  friday: "Fri",
  saturday: "Sat",
  sunday: "Sun",
};

export function SettingsScreen({ settings, onChange, onBack }: Props) {
  function patch(partial: Partial<AppSettings>) {
    onChange({ ...settings, ...partial });
  }

  function toggleCalendar(target: CalendarTarget) {
    const has = settings.calendarTargets.includes(target);
    patch({
      calendarTargets: has
        ? settings.calendarTargets.filter((item) => item !== target)
        : [...settings.calendarTargets, target],
    });
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack}>
        <Text style={styles.back}>Back</Text>
      </Pressable>
      <Text style={styles.title}>Settings</Text>
      <Text style={styles.section}>Nudges</Text>
      <Text style={styles.help}>
        After a reminder is due, this phone nudges again. The gap is {settings.nudgeIntervalMinutes} minutes. The cap is {settings.maxNudgesPerDay} a day. Allowed gap: 5 to 180 minutes. Allowed cap: 0 to 24. Set the cap to 0 to schedule none.
      </Text>
      <Stepper
        label="Nudge interval"
        value={`${settings.nudgeIntervalMinutes} min`}
        onMinus={() =>
          patch({ nudgeIntervalMinutes: stepInterval(settings.nudgeIntervalMinutes, -1) })
        }
        onPlus={() =>
          patch({ nudgeIntervalMinutes: stepInterval(settings.nudgeIntervalMinutes, 1) })
        }
      />
      <Stepper
        label="Maximum nudges a day"
        value={String(settings.maxNudgesPerDay)}
        onMinus={() => patch({ maxNudgesPerDay: Math.max(0, settings.maxNudgesPerDay - 1) })}
        onPlus={() => patch({ maxNudgesPerDay: Math.min(24, settings.maxNudgesPerDay + 1) })}
      />

      <Text style={styles.section}>Money</Text>
      <Text style={styles.help}>
        Overdraft cushion is money you do not treat as spendable. Allowed range: $0 to $5,000. Default: $100.
      </Text>
      <Stepper
        label="Overdraft cushion"
        value={formatDollars(settings.overdraftCushionCents)}
        onMinus={() =>
          patch({
            overdraftCushionCents: Math.max(0, settings.overdraftCushionCents - 2_500),
          })
        }
        onPlus={() =>
          patch({
            overdraftCushionCents: Math.min(500_000, settings.overdraftCushionCents + 2_500),
          })
        }
      />
      <Text style={styles.blockLabel}>Payday mode</Text>
      <View style={styles.row}>
        <Choice
          label="None"
          selected={settings.paydayMode === "none"}
          onPress={() =>
            patch({ paydayMode: "none", paydayWeekday: null, paydayAmountCents: null })
          }
        />
        <Choice
          label="Regular"
          selected={settings.paydayMode === "regular"}
          onPress={() =>
            patch({
              paydayMode: "regular",
              paydayWeekday: settings.paydayWeekday ?? "friday",
              paydayAmountCents: settings.paydayAmountCents ?? 0,
            })
          }
        />
      </View>
      {settings.paydayMode === "regular" ? (
        <>
          <Text style={styles.help}>Pick the weekday and the amount you expect. Amount can be $0 to $1,000,000.</Text>
          <View style={styles.wrap}>
            {WEEKDAYS.map((day) => (
              <Choice
                key={day}
                label={WEEKDAY_LABEL[day]}
                selected={settings.paydayWeekday === day}
                onPress={() => patch({ paydayWeekday: day })}
              />
            ))}
          </View>
          <Stepper
            label="Payday amount"
            value={formatDollars(settings.paydayAmountCents ?? 0)}
            onMinus={() =>
              patch({
                paydayAmountCents: Math.max(0, (settings.paydayAmountCents ?? 0) - 5_000),
              })
            }
            onPlus={() =>
              patch({
                paydayAmountCents: Math.min(
                  100_000_000,
                  (settings.paydayAmountCents ?? 0) + 5_000,
                ),
              })
            }
          />
        </>
      ) : null}

      <Text style={styles.section}>Capture</Text>
      <Toggle
        label="Keep originals"
        help="On by default. New captures keep the photo or sound file on this device until you delete the item."
        value={settings.keepOriginals}
        onValueChange={(keepOriginals) => patch({ keepOriginals })}
      />
      <Toggle
        label="Swap slide direction"
        help="Off: slide down for sound, slide up for video. On: those sides trade places."
        value={settings.slideDirectionSwap}
        onValueChange={(slideDirectionSwap) => patch({ slideDirectionSwap })}
      />
      <Toggle
        label="One-handed mode"
        help="Moves the capture button toward the lower corner."
        value={settings.oneHandedMode}
        onValueChange={(oneHandedMode) => patch({ oneHandedMode })}
      />
      <Toggle
        label="Read reminders aloud"
        help="When this is on, opening a reminder speaks it on this device."
        value={settings.readRemindersAloud}
        onValueChange={(readRemindersAloud) => patch({ readRemindersAloud })}
      />

      <Text style={styles.section}>Calendars</Text>
      <Text style={styles.help}>
        Choose where confirmed events should be copied later. Copying into those calendar apps is not built yet. None selected means the event stays in MemoryPocket.
      </Text>
      {CALENDARS.map((target) => (
        <Toggle
          key={target}
          label={target[0].toUpperCase() + target.slice(1)}
          value={settings.calendarTargets.includes(target)}
          onValueChange={() => toggleCalendar(target)}
        />
      ))}

      <Text style={styles.section}>Coming later</Text>
      <Text style={styles.help}>These stay off. They are not available in version 0.2.0.</Text>
      <Toggle label="Local AI fallback" value={false} disabled />
      <Toggle label="Ollama connection" value={false} disabled />
      <Toggle label="AI gateway" value={false} disabled />
      <Toggle label="Video" value={false} disabled />
    </ScrollView>
  );
}

function Stepper({
  label,
  value,
  onMinus,
  onPlus,
}: {
  label: string;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
}) {
  return (
    <View style={styles.stepper}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Decrease ${label}`} onPress={onMinus} style={styles.step}>
          <Text style={styles.stepText}>-</Text>
        </Pressable>
        <Text style={styles.value}>{value}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`Increase ${label}`} onPress={onPlus} style={styles.step}>
          <Text style={styles.stepText}>+</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Choice({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.choice, selected && styles.choiceOn]}
    >
      <Text style={[styles.choiceText, selected && styles.choiceTextOn]}>{label}</Text>
    </Pressable>
  );
}

function Toggle({
  label,
  help,
  value,
  onValueChange,
  disabled,
}: {
  label: string;
  help?: string;
  value: boolean;
  onValueChange?: (value: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.toggle}>
      <View style={styles.toggleText}>
        <Text style={styles.label}>{label}</Text>
        {help ? <Text style={styles.help}>{help}</Text> : null}
        {disabled ? <Text style={styles.later}>Coming later</Text> : null}
      </View>
      <Switch
        accessibilityLabel={label}
        accessibilityState={{ checked: value, disabled: !!disabled }}
        value={value}
        disabled={disabled}
        onValueChange={onValueChange}
        trackColor={{ false: theme.line, true: theme.accent }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.paper },
  content: { padding: 20, paddingBottom: 48 },
  back: { color: theme.accent, fontWeight: "700", fontSize: 16 },
  title: { fontSize: 32, fontWeight: "700", color: theme.ink, marginTop: 8 },
  section: { marginTop: 22, fontSize: 18, fontWeight: "700", color: theme.ink },
  help: { color: theme.muted, marginTop: 4, lineHeight: 20 },
  label: { color: theme.ink, fontWeight: "600" },
  blockLabel: { color: theme.ink, fontWeight: "600", marginTop: 16 },
  stepper: { marginTop: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8, flexWrap: "wrap" },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 8 },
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
  choice: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.line,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: theme.card,
  },
  choiceOn: { backgroundColor: theme.accent, borderColor: theme.accent },
  choiceText: { color: theme.ink, fontWeight: "600" },
  choiceTextOn: { color: theme.white },
  toggle: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  toggleText: { flex: 1 },
  later: { color: theme.muted, marginTop: 2, fontSize: 12 },
});
