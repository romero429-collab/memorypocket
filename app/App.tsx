import { ActivityIndicator, SafeAreaView, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";

import { CheckScreen } from "./src/screens/CheckScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { MoneyScreen } from "./src/screens/MoneyScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { theme } from "./src/theme";
import { usePocket } from "./src/usePocket";

export default function App() {
  const pocket = usePocket();

  if (!pocket.ready || (pocket.screen === "check" && !pocket.draft)) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      {pocket.screen === "home" ? (
        <HomeScreen
          posts={pocket.posts}
          stories={pocket.stories}
          openReminders={pocket.openReminders}
          selectedStoryId={pocket.selectedStoryId}
          settings={pocket.settings}
          safeToSpendCents={pocket.money?.safe_to_spend_cents ?? null}
          banner={pocket.banner}
          onOpenSettings={() => pocket.setScreen("settings")}
          onOpenMoney={() => pocket.setScreen("money")}
          onSelectStory={pocket.selectStory}
          onMarkDone={(id) => void pocket.markReminderDone(id)}
          onDelete={(id) => void pocket.deletePost(id)}
          onPhoto={() => void pocket.onPhoto()}
          onLatchAudio={() => void pocket.onLatchAudio()}
          onConfirmAudio={() => void pocket.onConfirmAudio()}
          onDiscardAudio={() => void pocket.onDiscardAudio()}
        />
      ) : null}
      {pocket.screen === "check" && pocket.draft ? (
        <CheckScreen
          draft={pocket.draft}
          settings={pocket.settings}
          onToggle={(id) =>
            pocket.setDraft((current) =>
              current
                ? {
                    ...current,
                    rows: current.rows.map((row) =>
                      row.id === id ? { ...row, selected: !row.selected } : row,
                    ),
                  }
                : current,
            )
          }
          onChangeText={pocket.onDraftText}
          onCheck={() => void pocket.commitCheck()}
          onBack={() => void pocket.leaveCheck()}
        />
      ) : null}
      {pocket.screen === "settings" ? (
        <SettingsScreen
          settings={pocket.settings}
          eventCalendars={pocket.eventCalendars}
          reminderCalendars={pocket.reminderCalendars}
          selectedEventCalendarIds={pocket.selectedEventCalendarIds}
          selectedReminderCalendarIds={pocket.selectedReminderCalendarIds}
          onChange={(next) => void pocket.updateSettings(next)}
          onCalendars={(eventIds, reminderIds) => void pocket.setSelectedCalendars(eventIds, reminderIds)}
          onLoadCalendars={() => pocket.refreshCalendars()}
          onBack={() => pocket.setScreen("home")}
        />
      ) : null}
      {pocket.screen === "money" ? (
        <MoneyScreen
          settings={pocket.settings}
          cashOnHandCents={pocket.cashOnHandCents}
          money={pocket.money}
          bills={pocket.document.bills}
          income={pocket.document.income}
          onCash={(cents) => void pocket.setCash(cents)}
          onAddIncome={(entry) => void pocket.addIncome(entry)}
          onDeleteIncome={(id) => void pocket.deleteIncome(id)}
          onBack={() => pocket.setScreen("home")}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: theme.paper },
  loading: {
    flex: 1,
    backgroundColor: theme.paper,
    alignItems: "center",
    justifyContent: "center",
  },
});
