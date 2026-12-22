import { useEffect, useRef, useState } from "react";
import {
  Animated,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
} from "react-native";

import {
  dialHighlight,
  formatTimer,
  initialCaptureState,
  reduceCapture,
  type CaptureEvent,
  type CaptureState,
} from "../gestures";
import { theme } from "../theme";

interface Props {
  swapped: boolean;
  oneHanded: boolean;
  onPhoto: () => void;
  onLatchAudio: () => void;
  onConfirmAudio: () => void;
  onDiscardAudio: () => void;
}

export function CaptureButton({
  swapped,
  oneHanded,
  onPhoto,
  onLatchAudio,
  onConfirmAudio,
  onDiscardAudio,
}: Props) {
  const [snapshot, setSnapshot] = useState<CaptureState>(initialCaptureState());
  const [banner, setBanner] = useState<string | null>(null);
  const stateRef = useRef(snapshot);
  const swappedRef = useRef(swapped);
  const applyRef = useRef<(event: CaptureEvent) => void>(() => {});
  const pressAt = useRef(0);
  const latchedAt = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const pulse = useRef(new Animated.Value(1)).current;
  swappedRef.current = swapped;

  const stopClock = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  const startClock = () => {
    stopClock();
    pressAt.current = Date.now();
    latchedAt.current = null;
    timer.current = setInterval(() => {
      const heldMs = Date.now() - pressAt.current;
      const recordingMs = latchedAt.current ? Date.now() - latchedAt.current : 0;
      applyRef.current({ type: "tick", heldMs, recordingMs });
    }, 200);
  };

  applyRef.current = (event: CaptureEvent) => {
    if (event.type === "press") setBanner(null);
    const result = reduceCapture(stateRef.current, event, swappedRef.current);
    stateRef.current = result.state;
    setSnapshot(result.state);
    for (const effect of result.effects) {
      if (effect.type === "haptic") Vibration.vibrate(12);
      if (effect.type === "latch_audio") {
        latchedAt.current = Date.now();
        onLatchAudio();
      }
      if (effect.type === "show_coming_soon") {
        setBanner("Video is coming in version 1.1.");
      }
      if (effect.type === "capture_photo") onPhoto();
      if (effect.type === "finish") {
        stopClock();
        latchedAt.current = null;
        setBanner(null);
        onConfirmAudio();
      }
      if (effect.type === "discard") {
        stopClock();
        latchedAt.current = null;
        setBanner(null);
        onDiscardAudio();
      }
      if (effect.type === "recording_nudge") {
        setBanner(
          "You have been recording for 30 minutes. Tap Confirm when you are done, or Cancel to drop it.",
        );
      }
    }
    if (result.state.phase === "idle") {
      stopClock();
      latchedAt.current = null;
    }
  };

  useEffect(() => stopClock, []);

  useEffect(() => {
    if (snapshot.phase !== "latched") return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 0.3,
          duration: 700,
          useNativeDriver: Platform.OS !== "web",
        }),
        Animated.timing(pulse, {
          toValue: 1,
          duration: 700,
          useNativeDriver: Platform.OS !== "web",
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse, snapshot.phase]);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => stateRef.current.phase !== "latched",
      onMoveShouldSetPanResponder: () => stateRef.current.phase === "pressing",
      onPanResponderGrant: () => {
        applyRef.current({ type: "press" });
        startClock();
      },
      onPanResponderMove: (_event, gesture) => {
        applyRef.current({ type: "move", dx: gesture.dx, dy: gesture.dy });
      },
      onPanResponderRelease: () => {
        applyRef.current({ type: "release" });
        if (stateRef.current.phase !== "latched") stopClock();
      },
      onPanResponderTerminate: () => {
        applyRef.current({ type: "cancel" });
      },
    }),
  ).current;

  const highlight = dialHighlight(snapshot);
  const upLabel = swapped ? "Sound" : "Coming soon";
  const downLabel = swapped ? "Coming soon" : "Sound";
  const latched = snapshot.phase === "latched";
  const hint = swapped
    ? "Tap: photo. Hold still or slide up: sound. Slide down: coming soon."
    : "Tap: photo. Hold still or slide down: sound. Slide up: coming soon.";

  return (
    <View style={styles.dock}>
      {banner ? <Text style={styles.banner}>{banner}</Text> : null}
      {latched ? (
        <View style={styles.timerRow}>
          <Animated.View style={[styles.dot, { opacity: pulse }]} />
          <Text style={styles.timer} accessibilityLabel="Recording timer">
            {formatTimer(snapshot.recordingMs)}
          </Text>
        </View>
      ) : null}
      <View style={[styles.stage, oneHanded && styles.stageHand]}>
        <Text style={[styles.side, highlight === (swapped ? "audio" : "video") && styles.sideOn]}>
          {upLabel}
        </Text>
        <View
          {...pan.panHandlers}
          accessibilityRole="button"
          accessibilityLabel="Capture"
          accessibilityHint={hint}
          style={[styles.button, latched && styles.buttonLive]}
        >
          <Text style={styles.buttonText}>{latched ? "REC" : "Photo"}</Text>
        </View>
        <Text style={[styles.side, highlight === (swapped ? "video" : "audio") && styles.sideOn]}>
          {downLabel}
        </Text>
      </View>
      <Text style={styles.hint}>{hint}</Text>
      {latched ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Confirm recording"
            onPress={() => applyRef.current({ type: "confirm" })}
            style={styles.confirm}
          >
            <Text style={styles.confirmText}>Confirm</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel recording"
            onPress={() => applyRef.current({ type: "cancel" })}
            style={styles.cancel}
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </Pressable>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 10,
    backgroundColor: theme.paper,
    borderTopWidth: 1,
    borderTopColor: theme.line,
  },
  banner: {
    backgroundColor: "#fff7ed",
    color: theme.ink,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    lineHeight: 20,
  },
  timerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginBottom: 6,
  },
  dot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: theme.record,
  },
  timer: { fontSize: 28, fontWeight: "700", color: theme.record, fontVariant: ["tabular-nums"] },
  stage: { alignItems: "center" },
  stageHand: { alignItems: "flex-end", paddingRight: 12 },
  side: { color: theme.muted, fontSize: 12, fontWeight: "600", marginVertical: 1 },
  sideOn: { color: theme.accent },
  button: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: theme.ink,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 6,
    borderColor: theme.accentSoft,
  },
  buttonLive: { backgroundColor: theme.record, borderColor: "#fecaca" },
  buttonText: { color: theme.white, fontWeight: "700" },
  hint: { textAlign: "center", color: theme.muted, marginTop: 4, fontSize: 12, lineHeight: 16 },
  confirm: {
    marginTop: 12,
    backgroundColor: theme.accent,
    borderRadius: 14,
    minHeight: 56,
    alignItems: "center",
    justifyContent: "center",
  },
  confirmText: { color: theme.white, fontSize: 18, fontWeight: "700" },
  cancel: { marginTop: 8, minHeight: 44, alignItems: "center", justifyContent: "center" },
  cancelText: { color: theme.muted, fontSize: 16 },
});
