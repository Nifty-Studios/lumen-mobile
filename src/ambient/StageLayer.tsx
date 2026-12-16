// The story theme's live stage on the home card (the Medieval ballad, the Cyberpunk street):
// the desktop's drawings, moving parts and stories in a webview (stage/SceneStage.tsx) behind
// the clock. The clock and the buttons sit on top; a tap anywhere else reaches the stage.

import { useEffect, useMemo, useState } from "react";
import { AppState, StyleSheet } from "react-native";
import { useIsFocused } from "expo-router";
import { sceneHasView } from "@lumen/shared/scenes";
import { textOnSky } from "@lumen/shared/ambient";
import SceneStage from "../stage/SceneStage";
import { useAmbient } from "./AmbientProvider";
import { useSceneLook } from "./SceneLayer";
import { homeScroll } from "../lib/scrolling";

/** Turns on remote debugging for the stage's webview in a release build (for testing on a phone). */
const DEBUG = process.env.EXPO_PUBLIC_STAGE_DEBUG === "1";

/**
 * `foot`: how far the home sheet comes up over the card's bottom edge; `top`: where the card's
 * buttons end, so the art keeps what matters below them.
 */
export function StageLayer({ foot, top }: { foot: number; top: number }) {
  const { theme, settings } = useAmbient();
  const motion = settings.motion;
  const { scene, look, key } = useSceneLook(motion !== "still");

  // Off screen (a page is open) or in the background, everything holds still.
  const focused = useIsFocused();
  const [awake, setAwake] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setAwake(s === "active"));
    return () => sub.remove();
  }, []);
  const [scrolling, setScrolling] = useState(false);
  useEffect(() => homeScroll.subscribe(setScrolling), []);
  const paused = !focused || !awake || scrolling;

  // The city behind the clock is busy: a tint of the sky's own darkness (or light) under the words.
  const light = textOnSky(theme.skyMid, theme.dark) !== "#1f2230";
  const veil = scene && (sceneHasView(scene) || scene === "express") ? (light ? "rgba(8,10,24,0.55)" : "rgba(255,255,255,0.42)") : null;

  // If the system takes the webview's renderer away (low memory), the stage starts over.
  const [round, setRound] = useState(0);
  const skyKey = [...look.sky, look.fog, look.intensity, look.wind, look.clouds].join();
  // A DOM component re-sends all its props into the webview on every render: only make a new
  // element when what it shows changes.
  return useMemo(
    () =>
      scene ? (
        <SceneStage
          key={round}
          dom={{
            style: { flex: 1, backgroundColor: "transparent" },
            containerStyle: [StyleSheet.absoluteFill, { backgroundColor: "transparent" }],
            nestedScrollEnabled: false,
            showsVerticalScrollIndicator: false,
            showsHorizontalScrollIndicator: false,
            webviewDebuggingEnabled: __DEV__ || DEBUG,
            onRenderProcessGone: () => setRound((r) => r + 1),
          }}
          scene={scene}
          look={look}
          moment={key}
          motion={motion}
          foot={foot}
          top={top}
          veil={veil}
          paused={paused}
        />
      ) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene, key, skyKey, motion, foot, top, veil, paused, round],
  );
}
