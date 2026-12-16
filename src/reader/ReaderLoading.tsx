// While a book opens on the phone: a little scene in the theme's own dress, drawn natively so it
// shows at once (the reading webview takes a moment to start and lay the book out). An open book
// turns its pages in the middle; around it, the theme: steam off the Workstation's mug, leaves and
// fireflies in the Forest, the diner's cup and its glow, a candle and embers for the Medieval
// ballad, neon and rain for the Cyberpunk city, stars on the plain sky. It fades away once the
// reader has drawn the first page.

import { useEffect, useMemo, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, Text, View } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle, Ellipse, G, Path, Rect } from "react-native-svg";
import type { SceneId } from "@lumen/shared/scenes";
import { FONTS } from "../theme";

/** The drawing's own space; it is scaled to fit. */
const W = 260;
const H = 200;
/** The open book. */
const BOOK = { x: 36, y: 58, w: 188, h: 100 };
const PAGE = { y: 62, h: 88, w: 88, left: 42, spine: 130 };

interface Dress {
  cover: string;
  edge: string;
  page: string;
  line: string;
  /** Neon outline (Cyberpunk). */
  glow?: string;
  words: string;
}

function dressFor(scene: SceneId | null, accent: string): Dress {
  switch (scene) {
    case "express":
      return { cover: "#573025", edge: "#34211b", page: "#ebd6b8", line: "#bd8d5d", words: "Finding a window seat…" };
    case "workstation":
      return { cover: "#6e4326", edge: "#4c2c18", page: "#f5ecdc", line: "#cdbfa8", words: "Clearing a spot on the desk…" };
    case "forest":
      return { cover: "#2f5d3a", edge: "#1e3f27", page: "#eef0dc", line: "#bfc8a8", words: "Finding a quiet spot under the trees…" };
    case "restaurant":
      return { cover: "#a8325f", edge: "#78213f", page: "#fff5ec", line: "#e2cbbd", words: "Pouring a fresh cup first…" };
    case "medieval":
      return { cover: "#5a2e1e", edge: "#3a1c12", page: "#e9d8ae", line: "#b9a27a", words: "The bard unrolls the tale…" };
    case "cyberpunk":
      return { cover: "#14122e", edge: "#0a0920", page: "#1d1b42", line: "#ff4fb0", glow: "#3ff0ff", words: "Pulling it from the city's archive…" };
    default:
      return { cover: accent, edge: "rgba(0,0,0,0.25)", page: "#f6f6f8", line: "#cfd0d8", words: "Opening your book…" };
  }
}

type Kind = "steam" | "leaf" | "blink" | "ember" | "rain" | "spark" | "glow";
interface Bit {
  kind: Kind;
  x: number;
  y: number;
  dx: number;
  dy: number;
  dur: number;
  delay: number;
  size: number;
  color: string;
  turn?: number;
}

function bitsFor(scene: SceneId | null, accent: string): Bit[] {
  switch (scene) {
    case "express":
    case "workstation":
      return [0, 1, 2].map((i) => ({ kind: "steam" as const, x: 11 + i * 5, y: 104, dx: (i - 1) * 4, dy: -46, dur: 2600, delay: i * 800, size: 16, color: "rgba(255,255,255,0.75)" }));
    case "restaurant":
      return [
        { kind: "glow", x: 130, y: 104, dx: 0, dy: 0, dur: 2400, delay: 0, size: 150, color: "#ff8ad1" },
        ...[0, 1].map((i) => ({ kind: "steam" as const, x: 238 + i * 6, y: 108, dx: (i ? 3 : -3), dy: -44, dur: 2400, delay: i * 1100, size: 15, color: "rgba(255,255,255,0.8)" })),
      ];
    case "forest":
      return [
        ...[
          [30, 0, "#c8892e"],
          [90, 900, "#9fbf4a"],
          [170, 400, "#d9a640"],
          [220, 1500, "#7fae58"],
          [130, 2100, "#c06a2e"],
        ].map(([x, delay, color], i) => ({ kind: "leaf" as const, x: x as number, y: -10, dx: i % 2 ? -26 : 24, dy: 205, dur: 4200 + i * 300, delay: delay as number, size: 11, color: color as string, turn: i % 2 ? -260 : 300 })),
        ...[
          [18, 40, 0],
          [236, 70, 700],
          [210, 26, 1300],
          [40, 172, 400],
          [244, 168, 1800],
        ].map(([x, y, delay]) => ({ kind: "blink" as const, x: x!, y: y!, dx: 0, dy: 0, dur: 1900, delay: delay!, size: 4, color: "#f4f19a" })),
      ];
    case "medieval":
      return [0, 1, 2, 3].map((i) => ({ kind: "ember" as const, x: 15 + (i % 2) * 3, y: 92, dx: (i % 2 ? 1 : -1) * (6 + i * 2), dy: -60, dur: 2200, delay: i * 550, size: 3, color: i % 2 ? "#ffb347" : "#ff7a2e" }));
    case "cyberpunk":
      return [
        { kind: "glow", x: 130, y: 106, dx: 0, dy: 0, dur: 2000, delay: 0, size: 170, color: "#3ff0ff" },
        ...[12, 44, 78, 170, 204, 238, 252, 26].map((x, i) => ({ kind: "rain" as const, x, y: -20, dx: -6, dy: 230, dur: 900 + (i % 3) * 180, delay: i * 140, size: 14, color: i % 3 ? "rgba(140,220,255,0.55)" : "rgba(255,110,200,0.5)" })),
      ];
    default:
      return [
        [22, 30, 0],
        [238, 44, 600],
        [200, 18, 1200],
        [52, 176, 900],
        [236, 170, 300],
        [128, 14, 1500],
      ].map(([x, y, delay]) => ({ kind: "spark" as const, x: x!, y: y!, dx: 0, dy: 0, dur: 2200, delay: delay!, size: 9, color: accent }));
  }
}

/** One moving bit, looping on the native driver. */
function Drift({ bit, still }: { bit: Bit; still: boolean }) {
  const p = useRef(new Animated.Value(still ? 0.5 : 0)).current;
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(
      Animated.sequence([Animated.delay(bit.delay), Animated.timing(p, { toValue: 1, duration: bit.dur, easing: bit.kind === "rain" ? Easing.linear : Easing.inOut(Easing.sin), useNativeDriver: true }), Animated.timing(p, { toValue: 0, duration: 0, useNativeDriver: true })]),
    );
    loop.start();
    return () => loop.stop();
  }, [p, bit, still]);

  const sway = bit.kind === "leaf" || bit.kind === "steam" || bit.kind === "ember";
  const translateX = p.interpolate({ inputRange: [0, 0.5, 1], outputRange: sway ? [0, bit.dx, -bit.dx * 0.4] : [0, bit.dx / 2, bit.dx] });
  const translateY = p.interpolate({ inputRange: [0, 1], outputRange: [0, bit.dy] });
  const pulsing = bit.kind === "blink" || bit.kind === "spark" || bit.kind === "glow";
  const opacity = pulsing
    ? p.interpolate({ inputRange: [0, 0.5, 1], outputRange: bit.kind === "glow" ? [0.18, 0.4, 0.18] : [0.1, 1, 0.1] })
    : p.interpolate({ inputRange: [0, 0.15, 0.75, 1], outputRange: [0, 1, 0.8, 0] });
  const scale = pulsing ? p.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.8, 1.15, 0.8] }) : p.interpolate({ inputRange: [0, 1], outputRange: [0.8, bit.kind === "steam" ? 1.5 : 1] });
  const rotate = p.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${bit.turn ?? 0}deg`] });
  const s = bit.size;
  return (
    <Animated.View pointerEvents="none" style={{ position: "absolute", left: bit.x - s / 2, top: bit.y - s / 2, width: s, height: s, opacity, transform: [{ translateX }, { translateY }, { rotate }, { scale }] }}>
      <Svg width={s} height={s} viewBox="0 0 20 20">
        {bit.kind === "steam" && <Path d="M10 20 C4 15 16 11 10 6 C7 3 12 1 10 0" stroke={bit.color} strokeWidth={2.2} fill="none" strokeLinecap="round" />}
        {bit.kind === "leaf" && <Path d="M10 1 C17 5 17 14 10 19 C3 14 3 5 10 1 Z M10 3 L10 18" fill={bit.color} stroke="rgba(0,0,0,0.18)" strokeWidth={1} />}
        {bit.kind === "blink" && (
          <>
            <Circle cx={10} cy={10} r={9} fill={bit.color} opacity={0.3} />
            <Circle cx={10} cy={10} r={4} fill={bit.color} />
          </>
        )}
        {bit.kind === "ember" && <Rect x={4} y={4} width={12} height={12} fill={bit.color} />}
        {bit.kind === "rain" && <Path d="M14 0 L6 20" stroke={bit.color} strokeWidth={2} strokeLinecap="round" />}
        {bit.kind === "spark" && <Path d="M10 0 C11 7 13 9 20 10 C13 11 11 13 10 20 C9 13 7 11 0 10 C7 9 9 7 10 0 Z" fill={bit.color} />}
        {bit.kind === "glow" && <Ellipse cx={10} cy={10} rx={10} ry={7} fill={bit.color} opacity={0.35} />}
      </Svg>
    </Animated.View>
  );
}

/** The things that stand beside the book, still. */
function Beside({ scene }: { scene: SceneId | null }) {
  switch (scene) {
    case "express":
    case "workstation":
      // A mug of coffee by the book.
      return (
        <G>
          <Ellipse cx={16} cy={157} rx={17} ry={3} fill="rgba(0,0,0,0.22)" />
          <Rect x={3} y={118} width={26} height={38} rx={5} fill="#e8e1d4" />
          <Rect x={3} y={118} width={26} height={7} rx={3} fill="#5a3a22" />
          <Path d="M29 126 C39 126 39 146 29 146" stroke="#e8e1d4" strokeWidth={4} fill="none" />
          <Rect x={7} y={132} width={4} height={18} rx={2} fill="rgba(255,255,255,0.5)" />
        </G>
      );
    case "restaurant":
      // The diner's cup on its saucer.
      return (
        <G>
          <Ellipse cx={242} cy={156} rx={18} ry={4} fill="#f2ece4" />
          <Path d="M228 126 L256 126 L252 152 Q242 156 232 152 Z" fill="#fbf7f1" />
          <Rect x={228} y={126} width={28} height={5} rx={2} fill="#7a4a2a" />
          <Path d="M255 132 C263 132 263 144 253 145" stroke="#fbf7f1" strokeWidth={3} fill="none" />
          <Rect x={231} y={136} width={24} height={3} fill="#e0447c" opacity={0.7} />
        </G>
      );
    case "medieval":
      // A candle, in chunky pixels like the ballad.
      return (
        <G>
          <Rect x={4} y={152} width={26} height={6} fill="#6a4a3a" />
          <Rect x={10} y={110} width={14} height={42} fill="#efe2c0" />
          <Rect x={10} y={110} width={4} height={42} fill="#fff6dc" />
          <Rect x={16} y={104} width={2} height={6} fill="#2a1a10" />
        </G>
      );
    default:
      return null;
  }
}

/** A Medieval candle's flame, flickering. */
function Flame({ still }: { still: boolean }) {
  const p = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(p, { toValue: 1, duration: 180, useNativeDriver: true }),
        Animated.timing(p, { toValue: 0.3, duration: 140, useNativeDriver: true }),
        Animated.timing(p, { toValue: 0.8, duration: 220, useNativeDriver: true }),
        Animated.timing(p, { toValue: 0, duration: 160, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [p, still]);
  const scaleY = p.interpolate({ inputRange: [0, 1], outputRange: [0.85, 1.15] });
  const opacity = p.interpolate({ inputRange: [0, 1], outputRange: [0.8, 1] });
  return (
    <Animated.View pointerEvents="none" style={{ position: "absolute", left: 7, top: 82, width: 20, height: 24, opacity, transform: [{ translateY: 12 }, { scaleY }, { translateY: -12 }] }}>
      <Svg width={20} height={24} viewBox="0 0 10 12">
        <Rect x={0} y={2} width={10} height={10} fill="#ffb347" opacity={0.3} />
        <Rect x={3} y={3} width={4} height={8} fill="#ff8a2e" />
        <Rect x={4} y={1} width={2} height={4} fill="#ffd56a" />
        <Rect x={4} y={6} width={2} height={4} fill="#fff2b0" />
      </Svg>
    </Animated.View>
  );
}

/** A page's lines of text. */
function Lines({ x, d, flip }: { x: number; d: Dress; flip?: boolean }) {
  const widths = [70, 62, 74, 58, 68, 40, 66, 54];
  return (
    <>
      {widths.map((w, i) => (
        <Rect key={i} x={flip ? x + 80 - w : x} y={PAGE.y + 12 + i * 9} width={w} height={3} rx={1.5} fill={d.line} opacity={d.glow ? 0.85 : 1} />
      ))}
    </>
  );
}

export function ReaderLoading({ scene, accent, text, muted, sky, title, still, visible }: { scene: SceneId | null; accent: string; text: string; muted: string; sky: [string, string, string]; title: string; still: boolean; visible: boolean }) {
  const d = useMemo(() => dressFor(scene, accent), [scene, accent]);
  const bits = useMemo(() => bitsFor(scene, accent), [scene, accent]);

  // The page turning over the spine, again and again.
  const turn = useRef(new Animated.Value(still ? 0.35 : 0)).current;
  useEffect(() => {
    if (still) return;
    const loop = Animated.loop(Animated.sequence([Animated.delay(350), Animated.timing(turn, { toValue: 1, duration: 1300, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }), Animated.timing(turn, { toValue: 0, duration: 0, useNativeDriver: true })]));
    loop.start();
    return () => loop.stop();
  }, [turn, still]);
  const rotateY = turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "-180deg"] });
  const shade = turn.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0.35, 0] });

  // Fading in at once, and out when the book is ready (then gone).
  const fade = useRef(new Animated.Value(1)).current;
  const [gone, setGone] = useState(false);
  useEffect(() => {
    if (visible) {
      fade.setValue(1);
      setGone(false);
      return;
    }
    Animated.timing(fade, { toValue: 0, duration: 380, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(({ finished }) => finished && setGone(true));
  }, [visible, fade]);
  if (gone) return null;

  const scale = 1.15;
  return (
    <Animated.View pointerEvents={visible ? "auto" : "none"} style={[StyleSheet.absoluteFill, { opacity: fade }]}>
      <LinearGradient colors={sky} style={StyleSheet.absoluteFill} />
      <View style={styles.center}>
        <View style={{ width: W * scale, height: H * scale }}>
          <View style={{ width: W, height: H, transform: [{ scale }], transformOrigin: "top left" }}>
            {bits.filter((b) => b.kind === "glow").map((b, i) => <Drift key={`g${i}`} bit={b} still={still} />)}
            <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={StyleSheet.absoluteFill}>
              <Beside scene={scene} />
              {/* The book: its shadow, the cover, the two pages and their words. */}
              <Ellipse cx={130} cy={162} rx={98} ry={6} fill="rgba(0,0,0,0.25)" />
              <Rect x={BOOK.x} y={BOOK.y} width={BOOK.w} height={BOOK.h} rx={6} fill={d.cover} stroke={d.glow} strokeWidth={d.glow ? 1.5 : 0} />
              <Rect x={BOOK.x} y={BOOK.y + BOOK.h - 6} width={BOOK.w} height={6} rx={3} fill={d.edge} />
              <Path d={`M${PAGE.left} ${PAGE.y} Q86 ${PAGE.y - 4} ${PAGE.spine} ${PAGE.y + 2} L${PAGE.spine} ${PAGE.y + PAGE.h} Q86 ${PAGE.y + PAGE.h - 5} ${PAGE.left} ${PAGE.y + PAGE.h} Z`} fill={d.page} />
              <Path d={`M${PAGE.spine} ${PAGE.y + 2} Q174 ${PAGE.y - 4} ${PAGE.spine + PAGE.w} ${PAGE.y} L${PAGE.spine + PAGE.w} ${PAGE.y + PAGE.h} Q174 ${PAGE.y + PAGE.h - 5} ${PAGE.spine} ${PAGE.y + PAGE.h} Z`} fill={d.page} />
              <Rect x={PAGE.spine - 1} y={PAGE.y + 2} width={2} height={PAGE.h - 2} fill="rgba(0,0,0,0.15)" />
              <Lines x={PAGE.left + 4} d={d} />
              <Lines x={PAGE.spine + 4} d={d} flip />
              {scene === "medieval" && <Rect x={124} y={150} width={12} height={8} fill="#d8a330" />}
              {d.glow && <Rect x={BOOK.x - 3} y={BOOK.y - 3} width={BOOK.w + 6} height={BOOK.h + 6} rx={8} fill="none" stroke={d.glow} strokeWidth={1} opacity={0.35} />}
            </Svg>
            {/* The page turning: it swings from the right over the spine to the left. */}
            <Animated.View
              pointerEvents="none"
              style={{ position: "absolute", left: PAGE.spine, top: PAGE.y, width: PAGE.w, height: PAGE.h, transformOrigin: "left center", transform: [{ perspective: 700 }, { rotateY }] }}
            >
              <Svg width={PAGE.w} height={PAGE.h} viewBox={`${PAGE.spine} ${PAGE.y} ${PAGE.w} ${PAGE.h}`}>
                <Rect x={PAGE.spine} y={PAGE.y + 1} width={PAGE.w} height={PAGE.h - 1} fill={d.page} />
                <Lines x={PAGE.spine + 4} d={d} flip />
              </Svg>
              <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "#000", opacity: shade }]} />
            </Animated.View>
            {scene === "medieval" && <Flame still={still} />}
            {bits.filter((b) => b.kind !== "glow").map((b, i) => <Drift key={i} bit={b} still={still} />)}
          </View>
        </View>
        <Text style={{ color: text, fontFamily: FONTS.serif, fontSize: 20, marginTop: 18, textAlign: "center", paddingHorizontal: 32 }} numberOfLines={2}>
          {title || "Your book"}
        </Text>
        <Text style={{ color: muted, fontSize: 14, marginTop: 6, textAlign: "center" }}>{d.words}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: 40 },
});
