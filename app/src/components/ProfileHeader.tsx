import { Pressable, StyleSheet, Text, View } from "react-native";

import { theme } from "../theme";

interface Props {
  captures: number;
  reminders: number;
  onOpenSettings: () => void;
}

export function ProfileHeader({ captures, reminders, onOpenSettings }: Props) {
  return (
    <View style={styles.wrap}>
      <View style={styles.top}>
        <View style={styles.avatar}>
          <Text style={styles.initials}>MP</Text>
        </View>
        <View style={styles.identity}>
          <Text style={styles.name}>My pocket</Text>
          <Text style={styles.sub}>On this device</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          onPress={onOpenSettings}
          style={styles.gear}
        >
          <Text style={styles.gearMark}>⚙</Text>
        </Pressable>
      </View>
      <Text style={styles.bio}>
        Photos and sounds stay on this phone. Confirm turns them into events,
        reminders, and bills.
      </Text>
      <View style={styles.stats}>
        <Text style={styles.stat}>
          <Text style={styles.statNum}>{captures}</Text> captures
        </Text>
        <Text style={styles.stat}>
          <Text style={styles.statNum}>{reminders}</Text> reminders
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 20, paddingTop: 8 },
  top: { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: theme.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  initials: { color: theme.white, fontSize: 24, fontWeight: "700" },
  identity: { flex: 1 },
  name: { fontSize: 22, fontWeight: "700", color: theme.ink },
  sub: { color: theme.muted, marginTop: 2 },
  gear: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.line,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.card,
  },
  gearMark: { fontSize: 20, color: theme.ink },
  bio: { marginTop: 14, color: theme.ink, lineHeight: 20 },
  stats: { flexDirection: "row", gap: 18, marginTop: 12 },
  stat: { color: theme.muted },
  statNum: { color: theme.ink, fontWeight: "700" },
});
