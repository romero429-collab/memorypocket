import { useEffect, useState } from "react";
import { ActivityIndicator, SafeAreaView, StyleSheet, View } from "react-native";
import { StatusBar } from "expo-status-bar";

import { audioDraft, INITIAL_POSTS, INITIAL_STORIES, photoDraft } from "./src/mock";
import { CheckScreen } from "./src/screens/CheckScreen";
import { HomeScreen } from "./src/screens/HomeScreen";
import { MoneyScreen } from "./src/screens/MoneyScreen";
import { SettingsScreen } from "./src/screens/SettingsScreen";
import { loadSettings, saveSettings } from "./src/settings";
import { DEFAULT_SETTINGS, sanitizeSettings } from "./src/settingsModel";
import { theme } from "./src/theme";
import type { AppSettings, CheckDraft, FeedPost, StoryReminder } from "./src/types";

type ScreenName = "home" | "check" | "settings" | "money";

export default function App() {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [screen, setScreen] = useState<ScreenName>("home");
  const [posts, setPosts] = useState<FeedPost[]>(INITIAL_POSTS);
  const [stories, setStories] = useState<StoryReminder[]>(INITIAL_STORIES);
  const [selectedStoryId, setSelectedStoryId] = useState<string | null>(null);
  const [draft, setDraft] = useState<CheckDraft | null>(null);

  useEffect(() => {
    let active = true;
    loadSettings().then((loaded) => {
      if (!active) return;
      setSettings(loaded);
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  function updateSettings(next: AppSettings) {
    const clean = sanitizeSettings(next);
    setSettings(clean);
    void saveSettings(clean);
  }

  function openCapture(kind: "photo" | "audio") {
    const captureId = `cap_${Date.now()}`;
    const next = kind === "photo" ? photoDraft(captureId) : audioDraft(captureId);
    setDraft(next);
    setScreen("check");
  }

  function commitCheck() {
    if (!draft) return;
    const selected = draft.rows.filter((row) => row.selected);
    const post: FeedPost = {
      id: draft.captureId,
      kind: draft.kind,
      createdLabel: "Just now",
      text: draft.text,
      chips: selected.flatMap((row) => {
        if (row.bucket === "bill") return [row.title, row.detail];
        if (row.bucket === "event") return [row.detail];
        return ["Reminder"];
      }),
      keepOriginal: settings.keepOriginals,
    };
    const added: StoryReminder[] = selected
      .filter((row) => row.bucket === "reminder")
      .map((row) => ({
        id: row.id,
        title: row.title,
        timeLabel: "From this capture",
        readAloud: settings.readRemindersAloud,
      }));
    setPosts((current) => [post, ...current]);
    setStories((current) => [...added, ...current]);
    setDraft(null);
    setScreen("home");
  }

  function deletePost(id: string) {
    setPosts((current) => current.filter((post) => post.id !== id));
    setStories((current) => current.filter((story) => !story.id.startsWith(id)));
  }

  if (!ready || (screen === "check" && !draft)) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={theme.accent} />
      </View>
    );
  }

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" />
      {screen === "home" ? (
        <HomeScreen
          posts={posts}
          stories={stories}
          selectedStoryId={selectedStoryId}
          settings={settings}
          onOpenSettings={() => setScreen("settings")}
          onOpenMoney={() => setScreen("money")}
          onSelectStory={setSelectedStoryId}
          onDelete={deletePost}
          onPhoto={() => openCapture("photo")}
          onConfirmAudio={() => openCapture("audio")}
        />
      ) : null}
      {screen === "check" && draft ? (
        <CheckScreen
          draft={draft}
          settings={settings}
          onToggle={(id) =>
            setDraft({
              ...draft,
              rows: draft.rows.map((row) =>
                row.id === id ? { ...row, selected: !row.selected } : row,
              ),
            })
          }
          onCheck={commitCheck}
          onBack={() => {
            setDraft(null);
            setScreen("home");
          }}
        />
      ) : null}
      {screen === "settings" ? (
        <SettingsScreen
          settings={settings}
          onChange={updateSettings}
          onBack={() => setScreen("home")}
        />
      ) : null}
      {screen === "money" ? (
        <MoneyScreen settings={settings} onBack={() => setScreen("home")} />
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
