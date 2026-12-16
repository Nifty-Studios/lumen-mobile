// The theme's live stage, drawn in a webview: the desktop's own drawings, moving parts and
// stories (a story theme's tower at the left, its rail at the right, the backdrop or the city
// behind, the floor along the bottom and the theme's own weather). Used by the home card
// (SceneStage.tsx) and the reader (reader/ReaderStage.tsx), both DOM components.
// On the home card, the knight and the oak or the noodle stall stand at the right (the desktop page's rail), the
// princess's tower at the left (the desktop sidebar), the city or the hills behind, the ground
// along the bottom and the theme's own rain and snow over it all. Tap anyone for their story.
//
// It is laid out like the desktop page sheet, which the stories (storybook.ts) expect: they find
// the drawing's `.scene-page` and fly in its parent. The art is drawn here, not on the native
// side: the webview's JavaScript engine draws it many times faster than Hermes.

import "./scene.css";
import "./stage.css";
import { Express } from "./Express";
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import {
  dayPart,
  sceneBackdrop,
  sceneFloor,
  sceneHasView,
  scenePanel,
  sceneRail,
  sceneRailWidth,
  sceneView,
  sceneWeather,
  SCENE_FLOOR_HEIGHT,
  SCENE_PANEL_WIDTH,
  type SceneId,
  type SceneLook,
} from "@lumen/shared/scenes";
import { liftMovingParts } from "./sprites";
import { playStory } from "./storybook";

export interface StageProps {
  scene: SceneId;
  look: SceneLook;
  /** Changes only when the moment does, not with the sky's drift through the minutes. */
  moment: string;
  motion: "full" | "calm" | "still";
  /** How far the home sheet comes up over the bottom of the card, in px. */
  foot: number;
  /** Where the card's buttons end at the top, in px: the princess's window stays below them. */
  top: number;
  /** The tint behind the clock (the city is busy there), or null for none. */
  veil: string | null;
  /** Off screen or in the background: everything holds still. */
  paused: boolean;
}

const LIGHTS = "lumen.scene.lights";
/** The theme and moment the stories draw their characters in. */
let current: { scene: SceneId; look: SceneLook } | undefined;

/** How far a tap may miss a character and still poke it (the art is small under a finger). */
const REACH = 26;

/** What a tap pokes: whatever is under it, or else the nearest thing within reach. */
export function pick(x: number, y: number): HTMLElement | SVGElement | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const hit = el.closest<HTMLElement | SVGElement>("[data-poke]");
    if (hit) return hit;
  }
  let best: HTMLElement | SVGElement | null = null;
  let near = REACH;
  for (const el of document.querySelectorAll<HTMLElement | SVGElement>(".stage [data-poke]")) {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (d < near) {
      near = d;
      best = el;
    }
  }
  return best;
}

/** A character with a story plays it; the others hop; the lamp, the lantern and the neon sign switch the lights. */
export function pokeAt(el: HTMLElement | SVGElement) {
  const who = el.closest<HTMLElement | SVGElement>("[data-actor]") ?? el;
  if (current && playStory(who, current.scene, current.look)) return;
  el.classList.remove("is-poked");
  void el.getBoundingClientRect();
  el.classList.add("is-poked");
  if (el.dataset.poke === "light") {
    const root = document.documentElement;
    const off = root.dataset.lights !== "off";
    if (off) root.dataset.lights = "off";
    else delete root.dataset.lights;
    try {
      localStorage.setItem(LIGHTS, off ? "off" : "on");
    } catch {
      // No storage: the lights just come back on next time.
    }
  }
}

const Art = memo(function Art({ svg, className, style }: { svg: string; className: string; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null);
  // Each new drawing's moving parts go onto GPU layers, so they never cost the page a frame.
  useLayoutEffect(() => (ref.current ? liftMovingParts(ref.current) : undefined), [svg]);
  return <div ref={ref} className={className} style={style} aria-hidden dangerouslySetInnerHTML={{ __html: svg }} />;
});

/**
 * The colour along the bottom of a drawing (the most common one in its last row), for the strip
 * under the ground that the home sheet's rounded corners leave showing.
 */
function bottomColor(svg: string, width: number, height: number): Promise<string | null> {
  return new Promise((done) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return done(null);
        ctx.drawImage(img, 0, 0, width, height);
        const row = ctx.getImageData(0, height - 1, width, 1).data;
        const count = new Map<string, number>();
        for (let i = 0; i < row.length; i += 4) {
          if (row[i + 3]! < 200) continue;
          const k = `${row[i]},${row[i + 1]},${row[i + 2]}`;
          count.set(k, (count.get(k) ?? 0) + 1);
        }
        let best: string | null = null;
        let most = 0;
        for (const [k, n] of count)
          if (n > most) {
            most = n;
            best = k;
          }
        done(best ? `rgb(${best})` : null);
      } catch {
        done(null);
      }
    };
    img.onerror = () => done(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

function useViewport() {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const measure = () => setSize((s) => (s.w === window.innerWidth && s.h === window.innerHeight ? s : { w: window.innerWidth, h: window.innerHeight }));
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);
  return size;
}

export function Stage(props: StageProps) {
  return props.scene === "express" ? <Express {...props} /> : <SvgStage {...props} />;
}

function SvgStage({ scene, look, moment, motion, foot, top, veil, paused }: StageProps) {
  current = { scene, look };
  const { w: W, h: H } = useViewport();

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.scene = scene;
    root.dataset.motion = motion;
    try {
      if (localStorage.getItem(LIGHTS) === "off") root.dataset.lights = "off";
    } catch {
      // No storage, no memory of the switch.
    }
  }, [scene, motion]);

  // Off screen, everything holds still; back on, it carries on from where it would be now (the
  // clocks keep the time, and a story that ran out meanwhile is over).
  useEffect(() => {
    if (!paused) return;
    const at = performance.now();
    const held = document.getAnimations();
    for (const a of held) a.pause();
    return () => {
      const gone = performance.now() - at;
      for (const a of held) {
        try {
          if (a.currentTime !== null) a.currentTime = Number(a.currentTime) + gone;
          a.play();
        } catch {
          // Gone with an old drawing.
        }
      }
    };
  }, [paused]);

  // One pixel of the art (2 units) is a whole number of the screen's own pixels: 3 on a phone
  // at 2x, 4 at 2.75x and 3x. About three quarters of the desktop's size.
  const dpr = window.devicePixelRatio || 2;
  const scale = Math.max(2, Math.floor(1.5 * dpr + 0.25)) / (2 * dpr);
  const street = Math.max(0, H - foot); // from the top down to where the sheet starts
  const railPx = Math.round(sceneRailWidth(scene) * scale);
  const units = Math.round(street / scale / 2) * 2;
  const skyKey = look.sky.join();
  const ready = W > 0 && street > 120;

  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rail = useMemo(() => (ready ? sceneRail(scene, look, units).svg : ""), [ready, scene, moment, skyKey, units]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const floor = useMemo(() => (ready ? sceneFloor(scene, look, Math.round(W / scale)).svg : ""), [ready, scene, moment, W, scale]);
  // The tower fills the left for a theme with one, unless there's a view through the page to show.
  const view = ready && sceneHasView(scene);
  // The panel stands on the street (drawn at least 320 units tall, its top cut off when the card is
  // shorter); what it shows up high goes below the buttons.
  const clearTop = Math.max(0, top - (street - Math.max(320, units) * scale)) / scale;
  const panel = useMemo(
    () => (ready && !view ? (scenePanel(scene, look, units, { clearTop })?.svg ?? "") : ""),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, view, scene, moment, units, Math.round(clearTop)],
  );
  // The view is drawn 12 px wider than the card, off its right edge: the city puts the rail that
  // far in from the edge (as on the desktop), and here it stands at the edge. The clock's side
  // stays low and quiet.
  const back = useMemo(
    () =>
      !ready ? "" : view ? (sceneView(scene, look, W + 12, street, railPx, [16, Math.max(120, W - railPx - 8)])?.svg ?? "") : sceneBackdrop(scene, look).svg,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, view, scene, moment, view ? "" : skyKey, W, street, railPx],
  );
  // Only what the rain looks like redraws it, so it doesn't start over when the light shifts.
  const part = dayPart(look);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const weather = useMemo(() => (ready ? (sceneWeather(scene, look, W, H)?.svg ?? "") : ""), [ready, scene, part, look.rain, look.snow, look.storm, look.animated, W, H]);

  const [ground, setGround] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (floor) void bottomColor(floor, Math.round(W / scale), SCENE_FLOOR_HEIGHT).then((c) => live && setGround(c));
    return () => {
      live = false;
    };
  }, [floor, W, scale]);

  const onTap = (e: MouseEvent) => {
    const hit = pick(e.clientX, e.clientY);
    if (hit) pokeAt(hit);
  };

  if (!ready) return null;
  return (
    <div
      className="stage"
      style={{ "--foot": `${foot}px`, ...(ground ? { "--ground": ground } : {}), ...(veil ? { "--veil": veil } : {}) } as CSSProperties}
      onClick={onTap}
      onAnimationEnd={(e) => e.animationName === "lm-poke" && (e.target as Element).classList.remove("is-poked")}
    >
      {back && <Art key={`${scene}-back`} svg={back} className={`scene ${view ? "stage-view" : "stage-backdrop"}`} style={view ? { width: W + 12, height: street } : undefined} />}
      {veil && <div className="stage-veil" />}
      <div className="stage-ground" />
      {panel && <Art key={`${scene}-panel`} svg={panel} className="scene stage-panel" style={{ width: SCENE_PANEL_WIDTH * scale, height: units * scale }} />}
      <div className="scene-page">
        {floor && <Art key={`${scene}-floor`} svg={floor} className="scene scene-floor" style={{ height: SCENE_FLOOR_HEIGHT * scale }} />}
        {rail && <Art key={`${scene}-rail`} svg={rail} className="scene scene-rail" style={{ width: railPx, height: units * scale }} />}
      </div>
      {weather && <Art key={`${scene}-weather`} svg={weather} className="scene scene-weather" style={{ width: W, height: H }} />}
    </div>
  );
}
