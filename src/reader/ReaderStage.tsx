"use dom";

// Reading on the phone: the document over the theme, in one webview. The theme's live stage fills
// the screen (Stage.tsx: the backdrop or the city, the tower, the rail's characters, the floor and
// the weather), the words sit on a card above it, and the street stays open below the card: tap a
// character there and its story plays, as on the home card and the desktop. "Look around" slides
// the card away to show the whole world; a tap on the book brings it back.
//
// Pages are turned with a swipe or a tap on either side of the card; a tap in the middle shows or
// hides the controls. The text is Lumen's (the words lifted off the page, at a size the reader
// picks) on the theme's glass, or on white paper; a PDF kept as its pages shows those pages.
//
// The settings button in the card's corner stays when the controls hide: the look, the text's
// size, spacing and typeface, the theme and light or dark, changed without leaving the book.

import { READER_SIZES } from "./sizes";
import "./reader.css";
import { createContext, memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type TouchEvent } from "react";
import type { DOMProps } from "expo/dom";
import { BlockNoteEditor, type PartialBlock } from "@blocknote/core";
import { lumenSchema } from "@lumen/shared/editor/blocknote";
import { iconSvg, type IconName } from "@lumen/shared/icons";
import { SCENES, type SceneId, type SceneLook } from "@lumen/shared/scenes";
import { Stage } from "../stage/Stage";
import { EDITOR_FONT_CSS } from "../components/editorFonts";
import { loadPdfJs, type PdfDoc } from "./pdfjs";

export interface ReaderColors {
  dark: boolean;
  text: string;
  muted: string;
  solid: string;
  accent: string;
  accentText: string;
  shadow: string;
  sky: [string, string, string];
}

export interface ReaderStageProps {
  dom?: DOMProps;
  scene: SceneId | null;
  look: SceneLook;
  /** Changes only when the moment does (the stage redraws then). */
  moment: string;
  motion: "full" | "calm" | "still";
  paused: boolean;
  colors: ReaderColors;
  title: string;
  /** Lumen's text of the document, as editor blocks; null for a PDF kept as its pages. */
  blocks: PartialBlock[] | null;
  /** The original PDF (base64), when its own pages are to be shown. */
  pdf: string | null;
  /** "lumen": the words on the theme's glass; "paper": on white. */
  reading: "lumen" | "paper";
  /** Where to start, from 0 (the beginning) to 1 (the end). */
  start: number;
  size: number;
  /** The phone's safe area at the top and bottom, in px. */
  top: number;
  bottom: number;
  canEdit: boolean;
  /** Original and Lumen can both be shown (a PDF with its words lifted, or a Word file). */
  canSwitch: boolean;
  onSpot: (progress: number, page: number, pages: number) => Promise<void>;
  /** The first page is on screen (or there's nothing to show): the native loader can go. */
  onReady?: () => Promise<void>;
  onBack: () => Promise<void>;
  onEdit: () => Promise<void>;
  onLook: (look: "lumen" | "paper") => Promise<void>;
  onSize: (size: number) => Promise<void>;
  /** Line spacing and typeface for Lumen's text, kept on the phone. */
  leading: "snug" | "comfy" | "airy";
  face: "serif" | "sans";
  onTypo: (leading: "snug" | "comfy" | "airy", face: "serif" | "sans") => Promise<void>;
  /** "pages": turned sideways one at a time; "scroll": one long column, scrolled up and down. */
  flow: "pages" | "scroll";
  onFlow: (flow: "pages" | "scroll") => Promise<void>;
  /** Auto scroll's speed, 1 (slow) to 10, kept on the phone; and whether it is running. */
  speed: number;
  onSpeed: (speed: number) => Promise<void>;
  onAuto: (on: boolean) => Promise<void>;
  /** The theme as chosen (not the shuffle's pick), whether it shuffles, and light or dark. */
  chosenScene: SceneId | null;
  shuffle: boolean;
  mode: "system" | "light" | "dark";
  onAmbient: (change: { scene?: SceneId | null; shuffle?: boolean; theme?: "system" | "light" | "dark" }) => Promise<void>;
  /** Reading together: friends reading this book in its channel, where they are, and their colour. */
  friends: { id: string; name: string; progress: number; color: string }[];
  /** "invited": an invite waits (a dot on the button); "joined": reading in a channel. */
  together: "none" | "invited" | "joined";
  onTogether: () => Promise<void>;
  /** A friend's theme is showing, by their name (said under Theme in the settings). */
  borrowedFrom: string | null;
}

/** The loader on the native side waits for the book; these say why there is none. */
const Ready = createContext<() => void>(() => {});
function Said({ text }: { text: string }) {
  const ready = useContext(Ready);
  useEffect(() => ready(), [ready]);
  return <div className="rd-empty">{text}</div>;
}

const LEADINGS = { snug: 1.42, comfy: 1.62, airy: 1.86 } as const;
const FACES = { serif: "var(--font-serif)", sans: 'system-ui, -apple-system, "Roboto", sans-serif' } as const;


let html: BlockNoteEditor<any, any, any> | undefined;
/** The document's words as HTML, by a headless editor with Lumen's schema. */
async function toHtml(blocks: PartialBlock[]) {
  if (!blocks.length) return "";
  html ??= BlockNoteEditor.create({ schema: lumenSchema });
  return await html.blocksToHTMLLossy(blocks as never);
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

const Glyph = memo(function Glyph({ name, size = 18 }: { name: IconName; size?: number }) {
  const svg = useMemo(() => ({ __html: iconSvg(name, { size }) }), [name, size]);
  return <span className="rd-glyph" aria-hidden dangerouslySetInnerHTML={svg} />;
});

export default function ReaderStage(props: ReaderStageProps) {
  const { scene, look, moment, motion, paused, colors, title, blocks, pdf, reading, start, size, top, bottom, canEdit, canSwitch, leading, face, flow } = props;
  const scrolling = flow === "scroll";
  const { w: W, h: H } = useViewport();
  const [chrome, setChrome] = useState(true);
  const [scenery, setScenery] = useState(false);
  const [sizing, setSizing] = useState(false);
  const [spot, setSpot] = useState<{ view: number; views: number } | null>(null);
  const speed = Math.max(1, Math.min(10, props.speed || 3));
  const [autoOn, setAutoState] = useState(false);
  // Auto scroll belongs to reading top to bottom: switching to side to side stops it.
  const auto = autoOn && scrolling;
  const setAuto = (on: boolean) => {
    setAutoState(on);
    void props.onAuto(on);
  };
  useEffect(() => {
    if (!scrolling && autoOn) setAuto(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrolling]);
  /** Auto scroll waits while a finger is on the book, and a moment after. */
  const holdUntil = useRef(0);
  const stepRef = useRef<(px: number) => boolean>(() => false);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.dataset.motion = motion;
    if (scene) root.dataset.scene = scene;
    else delete root.dataset.scene;
  }, [scene, motion]);

  // Where the card goes: under the bar at the top, over the street at the bottom (the characters
  // stand on it), with a little more street on a theme with a story to tap.
  const bar = 54;
  const street = scene ? Math.round(Math.min(190, Math.max(118, H * 0.2))) : 28;
  const card = { left: 12, right: 12, top: top + bar, bottom: street + bottom };
  const cardW = Math.max(200, W - card.left - card.right);
  const cardH = Math.max(200, H - card.top - card.bottom);

  // Tell the native side where the reader is, a moment after the page stops turning.
  const spotTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const told = useRef(false);
  const ready = useCallback(() => {
    if (told.current) return;
    told.current = true;
    // After the page has been painted, not just laid out.
    requestAnimationFrame(() => requestAnimationFrame(() => void props.onReady?.()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const onSpot = useCallback(
    (view: number, views: number) => {
      ready();
      setSpot({ view, views });
      clearTimeout(spotTimer.current);
      spotTimer.current = setTimeout(() => void props.onSpot(views > 1 ? view / (views - 1) : 0, view, views), 450);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(() => () => clearTimeout(spotTimer.current), []);

  const turnRef = useRef<(by: number) => void>(() => {});
  const vars = {
    "--text": reading === "paper" ? "#1d1d1f" : colors.text,
    "--muted": colors.muted,
    "--solid": colors.solid,
    "--accent": colors.accent,
    "--accent-text": colors.accentText,
    "--shadow": colors.shadow,
    "--ink": colors.text,
    background: `linear-gradient(180deg, ${colors.sky[0]}, ${colors.sky[1]} 55%, ${colors.sky[2]})`,
  } as CSSProperties;

  // Swipes turn pages; a tap on either side of the card turns one; in the middle, the controls.
  const touch = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: TouchEvent) => {
    holdUntil.current = Infinity;
    const t = e.touches[0];
    if (t) touch.current = { x: t.clientX, y: t.clientY, t: Date.now() };
  };
  const onTouchEnd = (e: TouchEvent) => {
    holdUntil.current = performance.now() + 1500;
    const from = touch.current;
    const t = e.changedTouches[0];
    touch.current = null;
    if (!from || !t) return;
    if (scrolling) {
      // Scrolling reads on; only a still tap shows or hides the controls.
      if (Math.abs(t.clientX - from.x) < 10 && Math.abs(t.clientY - from.y) < 10 && Date.now() - from.t < 500) setChrome((c) => !c);
      return;
    }
    const dx = t.clientX - from.x;
    const dy = t.clientY - from.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      turnRef.current(dx < 0 ? 1 : -1);
      return;
    }
    if (Math.abs(dx) > 12 || Math.abs(dy) > 12 || Date.now() - from.t > 600) return;
    const x = t.clientX - card.left;
    if (x < cardW * 0.28) turnRef.current(-1);
    else if (x > cardW * 0.72) turnRef.current(1);
    else setChrome((c) => !c);
  };

  // Auto scroll: a smooth crawl down the column. Speed 1 to 10, scaled by the text size so a
  // line passes at about the same pace whatever the size.
  useEffect(() => {
    if (!auto || paused || scenery) return;
    const perSecond = (4 + speed * 4) * ((READER_SIZES[size] ?? 17) / 17);
    let last = performance.now();
    let carry = 0;
    let frame = 0;
    const tick = (now: number) => {
      const dt = Math.min(100, now - last);
      last = now;
      if (now >= holdUntil.current) {
        carry += (perSecond * dt) / 1000;
        const whole = Math.floor(carry);
        if (whole >= 1) {
          carry -= whole;
          if (!stepRef.current(whole)) return setAuto(false);
        }
      } else carry = 0;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, speed, paused, scenery, size]);

  const pct = spot && spot.views > 1 ? Math.round((spot.view / (spot.views - 1)) * 100) : 0;

  return (
    <div className={`rd rd-${reading}`} style={vars} data-chrome={chrome || undefined} data-scenery={scenery || undefined}>
      <style>{EDITOR_FONT_CSS}</style>
      {scene && <Stage scene={scene} look={look} moment={moment} motion={motion} foot={0} top={top + bar} veil={null} paused={paused} />}

      {/* The book. */}
      <div className="rd-card" style={{ left: card.left, right: card.right, top: card.top, bottom: card.bottom }} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <Ready.Provider value={ready}>
        {blocks && scrolling ? (
          <TextScroll key={`s-${reading}-${size}-${leading}-${face}`} blocks={blocks} width={cardW} height={cardH} size={READER_SIZES[size] ?? 17} leading={LEADINGS[leading]} face={FACES[face]} start={start} onSpot={onSpot} turnRef={turnRef} stepRef={stepRef} />
        ) : blocks ? (
          <TextPages key={`${reading}-${size}-${leading}-${face}`} blocks={blocks} width={cardW} height={cardH} size={READER_SIZES[size] ?? 17} leading={LEADINGS[leading]} face={FACES[face]} start={start} onSpot={onSpot} turnRef={turnRef} />
        ) : pdf && scrolling ? (
          <PdfScroll key="pdf-s" pdf={pdf} width={cardW} height={cardH} start={start} onSpot={onSpot} turnRef={turnRef} stepRef={stepRef} />
        ) : pdf ? (
          <PdfPages key="pdf" pdf={pdf} width={cardW} height={cardH} start={start} onSpot={onSpot} turnRef={turnRef} />
        ) : (
          <Said text="There are no words in this document yet." />
        )}
        </Ready.Provider>
      </div>

      {/* Back to the book, while looking around. */}
      {scenery && (
        <button className="rd-return" style={{ bottom: bottom + 18 }} onClick={() => setScenery(false)}>
          <Glyph name="book-open" size={17} /> Back to the book
        </button>
      )}

      {/* While it scrolls by itself: the speed, a step slower or faster, and stop. */}
      {auto && !scenery && (
        <div className="rd-auto" style={{ bottom: card.bottom + 12 }}>
          <button className="rd-auto-b" disabled={speed <= 1} onClick={() => void props.onSpeed(speed - 1)} aria-label="Slower">
            <Glyph name="minus" size={16} />
          </button>
          <span className="rd-auto-l">
            <Glyph name="gauge" size={15} /> {`Speed ${speed}`}
          </span>
          <button className="rd-auto-b" disabled={speed >= 10} onClick={() => void props.onSpeed(speed + 1)} aria-label="Faster">
            <Glyph name="plus" size={16} />
          </button>
          <button className="rd-auto-b rd-auto-stop" onClick={() => setAuto(false)} aria-label="Stop auto scroll">
            <Glyph name="pause" size={15} />
          </button>
        </div>
      )}

      {/* The controls. */}
      <div className="rd-bar" style={{ paddingTop: top, height: top + bar }}>
        <button className="rd-round" onClick={() => void props.onBack()} aria-label="Back">
          <Glyph name="arrow-left" />
        </button>
        <div className="rd-title">
          <div className="rd-name">{title}</div>
          {spot && spot.views > 1 && <div className="rd-where">{`Page ${spot.view + 1} of ${spot.views}`}</div>}
        </div>
        {scrolling && (blocks || pdf) && (
          <button className={`rd-round ${auto ? "rd-accent" : ""}`} onClick={() => setAuto(!auto)} aria-label={auto ? "Stop auto scroll" : "Auto scroll"}>
            <Glyph name={auto ? "pause" : "play"} size={16} />
          </button>
        )}
        <button className="rd-round rd-together" onClick={() => void props.onTogether()} aria-label="Read together">
          {props.friends.length ? (
            <span className="rd-faces">
              {props.friends.slice(0, 2).map((f) => (
                <span key={f.id} className="rd-face" style={{ background: f.color }}>
                  {f.name.trim()[0]?.toUpperCase()}
                </span>
              ))}
            </span>
          ) : (
            <Glyph name="users" size={17} />
          )}
          {props.together === "invited" && <span className="rd-dot" />}
        </button>
        {scene && (
          <button className="rd-round" onClick={() => setScenery(true)} aria-label="Look around">
            <Glyph name="sparkles" />
          </button>
        )}
        {canEdit && (
          <button className="rd-round rd-accent" onClick={() => void props.onEdit()} aria-label="Edit">
            <Glyph name="pencil" size={16} />
          </button>
        )}
      </div>

      {/* Settings, in the card's corner: it stays when the controls hide. */}
      {!scenery && (
        <button className="rd-corner" data-open={sizing || undefined} style={{ right: card.right + 10, bottom: card.bottom + 12 }} onClick={() => setSizing((v) => !v)} aria-label="Reading settings">
          <Glyph name={sizing ? "x" : "settings"} size={18} />
        </button>
      )}
      {sizing && !scenery && (
        <div className="rd-sheet rd-settings" style={{ bottom: card.bottom + 62, maxHeight: Math.max(200, cardH - 74) }}>
          {canSwitch && (
            <>
              <div className="rd-label">Look</div>
              <div className="rd-row">
                <button className={`rd-seg ${reading === "lumen" ? "on" : ""}`} onClick={() => void props.onLook("lumen")}>
                  <Glyph name="sparkles" size={15} /> On the theme
                </button>
                <button className={`rd-seg ${reading === "paper" ? "on" : ""}`} onClick={() => void props.onLook("paper")}>
                  <Glyph name="file" size={15} /> On white
                </button>
              </div>
            </>
          )}
          {(blocks || pdf) && (
            <>
              <div className="rd-label">Page turning</div>
              <div className="rd-row">
                <button className={`rd-seg ${!scrolling ? "on" : ""}`} onClick={() => void props.onFlow("pages")}>
                  <Glyph name="book-open" size={15} /> Side to side
                </button>
                <button className={`rd-seg ${scrolling ? "on" : ""}`} onClick={() => void props.onFlow("scroll")}>
                  <Glyph name="scroll-text" size={15} /> Scroll down
                </button>
              </div>
              {scrolling && (
                <>
                  <div className="rd-label">Auto scroll speed</div>
                  <div className="rd-row">
                    <button className="rd-chip" disabled={speed <= 1} onClick={() => void props.onSpeed(speed - 1)} aria-label="Slower">
                      <Glyph name="minus" size={15} />
                    </button>
                    <div className="rd-speed">
                      {Array.from({ length: 10 }, (_, i) => (
                        <button key={i} className={i < speed ? "on" : ""} onClick={() => void props.onSpeed(i + 1)} aria-label={`Speed ${i + 1}`} />
                      ))}
                    </div>
                    <button className="rd-chip" disabled={speed >= 10} onClick={() => void props.onSpeed(speed + 1)} aria-label="Faster">
                      <Glyph name="plus" size={15} />
                    </button>
                  </div>
                  <button className={`rd-seg ${auto ? "on" : ""}`} onClick={() => (setAuto(!auto), setSizing(false))}>
                    <Glyph name={auto ? "pause" : "play"} size={15} /> {auto ? "Stop auto scroll" : "Start auto scroll"}
                  </button>
                </>
              )}
            </>
          )}
          {blocks && (
            <>
              <div className="rd-label">Text size</div>
              <div className="rd-row">
                <button className="rd-chip" disabled={size <= 0} onClick={() => void props.onSize(size - 1)}>
                  A−
                </button>
                <div className="rd-dots">
                  {READER_SIZES.map((_, i) => (
                    <span key={i} className={i === size ? "on" : ""} onClick={() => void props.onSize(i)} />
                  ))}
                </div>
                <button className="rd-chip" disabled={size >= READER_SIZES.length - 1} onClick={() => void props.onSize(size + 1)}>
                  A+
                </button>
              </div>
              <div className="rd-label">Line spacing</div>
              <div className="rd-row">
                {(["snug", "comfy", "airy"] as const).map((l) => (
                  <button key={l} className={`rd-seg ${leading === l ? "on" : ""}`} onClick={() => void props.onTypo(l, face)}>
                    {l === "snug" ? "Snug" : l === "comfy" ? "Comfy" : "Airy"}
                  </button>
                ))}
              </div>
              <div className="rd-label">Typeface</div>
              <div className="rd-row">
                <button className={`rd-seg ${face === "serif" ? "on" : ""}`} style={{ fontFamily: FACES.serif }} onClick={() => void props.onTypo(leading, "serif")}>
                  Book
                </button>
                <button className={`rd-seg ${face === "sans" ? "on" : ""}`} style={{ fontFamily: FACES.sans }} onClick={() => void props.onTypo(leading, "sans")}>
                  Clean
                </button>
              </div>
            </>
          )}
          <div className="rd-label">Theme</div>
          <div className="rd-wrap">
            {props.borrowedFrom && <div className="rd-note">{`${props.borrowedFrom}'s theme is showing for this book. Choose Keep mine under Read together to see yours.`}</div>}
            <button className={`rd-pill ${!props.shuffle && props.chosenScene === null ? "on" : ""}`} onClick={() => void props.onAmbient({ scene: null, shuffle: false })}>
              <Glyph name="cloud-sun" size={14} /> Just the sky
            </button>
            {SCENES.map((sc) => (
              <button key={sc.id} className={`rd-pill ${!props.shuffle && props.chosenScene === sc.id ? "on" : ""}`} onClick={() => void props.onAmbient({ scene: sc.id, shuffle: false })}>
                <Glyph name={sc.icon} size={14} /> {sc.name}
              </button>
            ))}
            <button className={`rd-pill ${props.shuffle ? "on" : ""}`} onClick={() => void props.onAmbient({ shuffle: true })}>
              <Glyph name="shuffle" size={14} /> Shuffle
            </button>
          </div>
          <div className="rd-label">Light or dark</div>
          <div className="rd-row">
            {(["system", "light", "dark"] as const).map((m) => (
              <button key={m} className={`rd-seg ${props.mode === m ? "on" : ""}`} onClick={() => void props.onAmbient({ theme: m })}>
                <Glyph name={m === "system" ? "smartphone" : m === "light" ? "sun" : "moon"} size={15} /> {m === "system" ? "Phone" : m === "light" ? "Light" : "Dark"}
              </button>
            ))}
          </div>
        </div>
      )}

      {spot && spot.views > 1 && (
        <div className="rd-progress" style={{ bottom: card.bottom - 10, left: card.left + 22, right: card.right + 22 }}>
          <span style={{ width: `${Math.max(2, pct)}%` }} />
        </div>
      )}
      {spot && spot.views > 1 && props.friends.length > 0 && (
        <div className="rd-friends" style={{ bottom: card.bottom - 9, left: card.left + 22, right: card.right + 22 }}>
          {props.friends.map((f) => (
            <span key={f.id} className="rd-face" style={{ left: `${Math.round(f.progress * 100)}%`, background: f.color }}>
              {f.name.trim()[0]?.toUpperCase()}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

interface PagedProps {
  width: number;
  height: number;
  start: number;
  onSpot: (view: number, views: number) => void;
  turnRef: React.MutableRefObject<(by: number) => void>;
  /** Scrolled columns: moves down by some pixels, false once at the end (for auto scroll). */
  stepRef?: React.MutableRefObject<(px: number) => boolean>;
}

/** Lumen's text laid out in pages: CSS columns one card wide, slid sideways a page at a time. */
function TextPages({ blocks, width, height, size, leading, face, start, onSpot, turnRef }: PagedProps & { blocks: PartialBlock[]; size: number; leading: number; face: string }) {
  const [text, setText] = useState<string>();
  useEffect(() => {
    let live = true;
    void toHtml(blocks).then((h) => live && setText(h), () => live && setText(""));
    return () => {
      live = false;
    };
  }, [blocks]);

  const pad = Math.round(Math.min(30, Math.max(20, width * 0.06)));
  const col = width - 2 * pad;
  // The last line ends above the settings button in the corner.
  const h = height - 2 * pad - 50;
  const gap = 2 * pad;
  const flow = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLSpanElement>(null);
  const [views, setViews] = useState(1);
  const [view, setView] = useState(0);
  const [counted, setCounted] = useState(false);
  const progress = useRef(start);

  useLayoutEffect(() => {
    const el = flow.current;
    const marker = end.current;
    if (!el || !marker || text === undefined) return;
    const count = () => {
      const v = Math.max(1, Math.floor((marker.offsetLeft + 1) / (col + gap)) + 1);
      setViews(v);
      setView(Math.min(v - 1, Math.max(0, Math.round(progress.current * (v - 1)))));
      setCounted(true);
    };
    count();
    const imgs = Array.from(el.querySelectorAll("img"));
    imgs.forEach((img) => img.complete || img.addEventListener("load", count, { once: true }));
    return () => imgs.forEach((img) => img.removeEventListener("load", count));
  }, [text, col, gap, h]);

  useEffect(() => {
    if (!counted) return;
    progress.current = views > 1 ? view / (views - 1) : 0;
    onSpot(view, views);
  }, [view, views, counted, onSpot]);
  turnRef.current = (by) => setView((v) => Math.max(0, Math.min(views - 1, v + by)));

  const inner = useMemo(() => ({ __html: text ?? "" }), [text]);
  if (text === undefined) return <div className="rd-empty">Opening…</div>;
  if (!text.trim()) return <Said text="There are no words in this document yet." />;
  return (
    <div className="rd-window" style={{ left: 0, top: pad, width, height: h }}>
      <div
        ref={flow}
        className="rd-flow rd-turn"
        style={{ marginLeft: pad, width: col, height: h, columnWidth: col, columnGap: gap, transform: `translateX(${-view * (col + gap)}px)`, fontSize: size, lineHeight: leading, fontFamily: face, ["--rd-h" as string]: `${h}px` }}
      >
        <div dangerouslySetInnerHTML={inner} />
        <span ref={end} style={{ display: "inline-block", width: 1, height: 1 }} />
      </div>
    </div>
  );
}

/** A PDF's own pages, one at a time, drawn by pdf.js to fit the card. */
function PdfPages({ pdf, width, height, start, onSpot, turnRef }: PagedProps & { pdf: string }) {
  const [doc, setDoc] = useState<PdfDoc | null>();
  const [view, setView] = useState(0);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const lib = await loadPdfJs();
        const bytes = Uint8Array.from(atob(pdf), (ch) => ch.charCodeAt(0));
        const d = await lib.getDocument({ data: bytes }).promise;
        if (!live) return;
        setDoc(d);
        setView(Math.min(d.numPages - 1, Math.max(0, Math.round(start * (d.numPages - 1)))));
      } catch (e) {
        console.error(e);
        if (live) setDoc(null);
      }
    })();
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pdf]);
  const views = doc?.numPages ?? 1;
  useEffect(() => {
    if (doc) onSpot(view, views);
  }, [doc, view, views, onSpot]);
  turnRef.current = (by) => setView((v) => Math.max(0, Math.min(views - 1, v + by)));

  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!doc) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | undefined;
    void (async () => {
      const page = await doc.getPage(view + 1);
      if (cancelled || !canvas.current) return;
      const base = page.getViewport({ scale: 1 });
      // Clear of the settings button in the corner.
      const fit = Math.min((width - 16) / base.width, (height - 64) / base.height);
      const dpr = window.devicePixelRatio || 2;
      const vp = page.getViewport({ scale: fit * dpr });
      const c = canvas.current;
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      c.style.width = `${Math.round(vp.width / dpr)}px`;
      c.style.height = `${Math.round(vp.height / dpr)}px`;
      task = page.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp });
      await task.promise.catch(() => {});
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, view, width, height]);

  if (doc === undefined) return <div className="rd-empty">Opening the PDF…</div>;
  if (doc === null) return <Said text="This PDF couldn't be opened here." />;
  return (
    <div className="rd-pdf">
      <canvas ref={canvas} />
    </div>
  );
}

/** Where a scrolled column is, as a fraction, and as "screens" for the page count. */
function useScrollSpot(box: React.RefObject<HTMLDivElement | null>, ready: boolean, start: number, onSpot: (view: number, views: number) => void, turnRef: PagedProps["turnRef"], stepRef?: PagedProps["stepRef"]) {
  const placed = useRef(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !ready || placed.current) return;
    placed.current = true;
    el.scrollTop = start * Math.max(0, el.scrollHeight - el.clientHeight);
  }, [ready, start, box]);
  useEffect(() => {
    const el = box.current;
    if (!el || !ready) return;
    let frame = 0;
    const report = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const max = Math.max(1, el.scrollHeight - el.clientHeight);
        const views = Math.max(1, Math.ceil(el.scrollHeight / Math.max(1, el.clientHeight)));
        const at = el.scrollHeight <= el.clientHeight ? 0 : el.scrollTop / max;
        onSpot(Math.round(at * (views - 1)), views);
      });
    };
    report();
    el.addEventListener("scroll", report, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener("scroll", report);
    };
  }, [ready, box, onSpot]);
  turnRef.current = (by) => box.current?.scrollBy({ top: by * (box.current.clientHeight - 60), behavior: "smooth" });
  if (stepRef)
    stepRef.current = (px) => {
      const el = box.current;
      if (!el) return false;
      const max = el.scrollHeight - el.clientHeight;
      if (el.scrollTop >= max - 1) return false;
      el.scrollTop = Math.min(max, el.scrollTop + px);
      return true;
    };
}

/** Lumen's text as one long column, read by scrolling down. */
function TextScroll({ blocks, width, height, size, leading, face, start, onSpot, turnRef, stepRef }: PagedProps & { blocks: PartialBlock[]; size: number; leading: number; face: string }) {
  const [text, setText] = useState<string>();
  useEffect(() => {
    let live = true;
    void toHtml(blocks).then((h) => live && setText(h), () => live && setText(""));
    return () => {
      live = false;
    };
  }, [blocks]);
  const box = useRef<HTMLDivElement>(null);
  useScrollSpot(box, text !== undefined, start, onSpot, turnRef, stepRef);
  const pad = Math.round(Math.min(30, Math.max(20, width * 0.06)));
  const inner = useMemo(() => ({ __html: text ?? "" }), [text]);
  if (text === undefined) return <div className="rd-empty">Opening…</div>;
  if (!text.trim()) return <Said text="There are no words in this document yet." />;
  return (
    <div ref={box} className="rd-scroll" style={{ width, height }}>
      <div className="rd-flow rd-flow-scroll" style={{ padding: `${pad}px ${pad}px 90px`, fontSize: size, lineHeight: leading, fontFamily: face }} dangerouslySetInnerHTML={inner} />
    </div>
  );
}

/** A PDF's pages one under another, each drawn when it comes near the screen. */
function PdfScroll({ pdf, width, height, start, onSpot, turnRef, stepRef }: PagedProps & { pdf: string }) {
  const [doc, setDoc] = useState<PdfDoc | null>();
  const [ratio, setRatio] = useState(1.414);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const lib = await loadPdfJs();
        const bytes = Uint8Array.from(atob(pdf), (ch) => ch.charCodeAt(0));
        const d = await lib.getDocument({ data: bytes }).promise;
        const first = await d.getPage(1);
        const vp = first.getViewport({ scale: 1 });
        if (!live) return;
        setRatio(vp.height / vp.width);
        setDoc(d);
      } catch (e) {
        console.error(e);
        if (live) setDoc(null);
      }
    })();
    return () => {
      live = false;
    };
  }, [pdf]);
  const box = useRef<HTMLDivElement>(null);
  useScrollSpot(box, !!doc, start, onSpot, turnRef, stepRef);
  const pageW = width - 16;
  if (doc === undefined) return <div className="rd-empty">Opening the PDF…</div>;
  if (doc === null) return <Said text="This PDF couldn't be opened here." />;
  return (
    <div ref={box} className="rd-scroll" style={{ width, height }}>
      <div style={{ padding: "8px 8px 90px", display: "flex", flexDirection: "column", gap: 10 }}>
        {Array.from({ length: doc.numPages }, (_, i) => (
          <PdfSheet key={i} doc={doc} index={i} width={pageW} height={Math.round(pageW * ratio)} root={box} />
        ))}
      </div>
    </div>
  );
}

/** One PDF page in the scrolled column: drawn when near the screen, let go when far away. */
function PdfSheet({ doc, index, width, height, root }: { doc: PdfDoc; index: number; width: number; height: number; root: React.RefObject<HTMLDivElement | null> }) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), { root: root.current, rootMargin: "120% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);
  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<unknown> } | undefined;
    void (async () => {
      const page = await doc.getPage(index + 1);
      const c = canvas.current;
      if (cancelled || !c) return;
      const base = page.getViewport({ scale: 1 });
      const dpr = Math.min(2, window.devicePixelRatio || 2);
      const vp = page.getViewport({ scale: (width / base.width) * dpr });
      c.width = Math.round(vp.width);
      c.height = Math.round(vp.height);
      task = page.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: vp });
      await task.promise.catch(() => {});
    })();
    return () => {
      cancelled = true;
      task?.cancel();
      const c = canvas.current;
      // Far away again: give the memory back.
      if (c) c.width = c.height = 0;
    };
  }, [near, doc, index, width]);
  return (
    <div ref={holder} className="rd-pdfpage" style={{ width, height }}>
      <canvas ref={canvas} style={{ width, height }} />
    </div>
  );
}

