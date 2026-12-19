"use dom";

// A document on the phone, set up like Word: the page on a desk (the whole page as it prints, or
// fitted to the phone to write comfortably), a ribbon along the bottom with Home, Insert, Layout
// and View, and a bar on top with the name, undo, redo and the menu. It runs in a webview; the
// native screen (app/document/[id].tsx) owns the database and gets changes through its actions.
//
// Buttons never take the focus from the text: they act on touchend with the default cancelled
// (a tap on anything that isn't text makes Android hide the keyboard, and the jump can swallow
// the tap), so the caret and the keyboard stay where they were.

import "./editor.css";
import "./toggleState";
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import { en } from "@blocknote/core/locales";
import type { BlockNoteEditor, Block as EditorBlock, PartialBlock } from "@blocknote/core";
import type { RemoteUpdate } from "@lumen/shared/client";
import { useDOMImperativeHandle, type DOMImperativeFactory, type DOMProps } from "expo/dom";
import { applyRemoteUpdate, attachSpellcheck, FONT_CHOICES, lumenSchema, SIZE_CHOICES, snapshot, type Misspelling, type Snapshot, type SpellcheckHandle } from "@lumen/shared/editor/blocknote";
import { HIGHLIGHT, INK, sheetOf, type PageLayout } from "@lumen/shared/compile/layout";
import { iconSvg, type IconName } from "@lumen/shared/icons";
import { EDITOR_FONT_CSS } from "./editorFonts";

const SAVE_DELAY = 300;
const MAX_IMAGE_SIDE = 1600;
/** CSS pixels in an inch, as Word and the desktop count them. */
const PX = 96;
/** Whether a CSS colour (hex or rgb) is light, i.e. text meant for a dark background. */
function isLightColor(c: string): boolean {
  let r = 0, g = 0, b = 0;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})/i.exec(c.trim());
  if (hex) {
    const h = hex[1]!.length === 3 ? hex[1]!.replace(/./g, "$&$&") : hex[1]!;
    [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
  } else {
    const m = c.match(/[\d.]+/g);
    if (!m || m.length < 3) return false;
    [r, g, b] = m.slice(0, 3).map(Number) as [number, number, number];
  }
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 140;
}

/** Fitted to the phone: px per point of text size (12pt → 14px). */
const PHONE_PX = 1.17;

export interface DocumentEditorRef extends DOMImperativeFactory {
  flush: () => void;
}

export interface DocColors {
  text: string;
  muted: string;
  faint: string;
  hover: string;
  active: string;
  surface: string;
  glass: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  selection: string;
  shadow: string;
  danger: string;
  bg: string;
}

export type DocView = "phone" | "print";

interface Props {
  ref?: Ref<DocumentEditorRef>;
  dom?: DOMProps;
  title: string;
  initialContent: PartialBlock[] | null;
  editable: boolean;
  remote: { seq: number; update: RemoteUpdate } | undefined;
  dark: boolean;
  colors: DocColors;
  layout: PageLayout;
  /** White paper (true) or the theme's own page. */
  paper: boolean;
  view: DocView;
  /** Print layout's zoom, in percent of "fit the phone". */
  zoom: number;
  top: number;
  bottom: number;
  spellcheck: boolean;
  dictionaryVersion: number;
  onCheckWords: (words: string[]) => Promise<string[]>;
  onSuggest: (word: string) => Promise<string[]>;
  onAddWord: (word: string) => Promise<void>;
  onSave: (doc: EditorBlock[]) => Promise<void>;
  onRename: (title: string) => Promise<void>;
  onBack: () => Promise<void>;
  onMenu: () => Promise<void>;
  onLayout: (patch: Partial<PageLayout>) => Promise<void>;
  onView: (view: DocView, zoom: number) => Promise<void>;
  onPaper: (paper: boolean) => Promise<void>;
  /** A picture from the phone, as a data URL (null when none was picked). */
  onPickImage: () => Promise<string | null>;
  onRead: () => Promise<void>;
}

type Tab = "home" | "insert" | "layout" | "view";
type Pop = null | "more" | "style" | "font" | "size" | "color" | "highlight" | "table" | "link" | "spacing" | "margins" | "pagesize" | "words";
type LumenEditor = BlockNoteEditor<typeof lumenSchema.blockSchema, typeof lumenSchema.inlineContentSchema, typeof lumenSchema.styleSchema>;
type AnyBlock = LumenEditor["document"][number];

const svg = (name: string, size: number, color = "currentColor") => ({ __html: iconSvg(name as IconName, { size, color }) });

async function shrinkImage(file: Blob): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(file.type === "image/png" ? "image/png" : "image/webp", 0.85);
}

/** The font a document's text is set in, as CSS. */
function fontStack(font: string) {
  if (!font || font === "Default") return 'system-ui, Roboto, "Segoe UI", sans-serif';
  if (font === "Fraunces") return '"Fraunces Variable", Georgia, serif';
  if (/Times|Cambria|Garamond|Georgia/.test(font)) return `"${font}", Georgia, "Noto Serif", serif`;
  if (/Courier/.test(font)) return `"${font}", "Courier Prime", monospace`;
  return `"${font}", Roboto, sans-serif`;
}

/** A tap that keeps the editor's focus: on touchend (ignored when the finger moved, i.e. scrolled). */
function useTap() {
  const start = useRef<{ x: number; y: number } | null>(null);
  return (fn: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => e.preventDefault(),
    onTouchStart: (e: React.TouchEvent) => {
      const t = e.touches[0];
      start.current = t ? { x: t.clientX, y: t.clientY } : null;
    },
    onTouchEnd: (e: React.TouchEvent) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      const s = start.current;
      if (t && s && Math.hypot(t.clientX - s.x, t.clientY - s.y) < 10) fn();
    },
    onClick: fn,
  });
}

export default function DocumentEditor(props: Props) {
  const { ref, title, initialContent, editable, remote, dark, colors, layout, paper, view, zoom, top, bottom } = props;
  const { spellcheck, dictionaryVersion, onCheckWords, onAddWord, onSave, onRename } = props;
  const editor = useCreateBlockNote(
    {
      schema: lumenSchema,
      initialContent: (initialContent ?? undefined) as never,
      uploadFile: (f: File) => shrinkImage(f),
      dictionary: { ...en, placeholders: { ...en.placeholders, default: "", emptyDocument: "Start typing your document" } },
      domAttributes: { editor: { spellcheck: "false" } },
    },
    [],
  ) as unknown as LumenEditor;

  // ---- saving, other devices' edits, spelling (as in the notes editor) ----
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dirty = useRef(false);
  const known = useRef<Snapshot | undefined>(undefined);
  const applyingRemote = useRef(false);
  const spell = useRef<SpellcheckHandle>(undefined);
  const [misspelling, setMisspelling] = useState<Misspelling>();
  const [saved, setSaved] = useState(true);

  useEffect(() => {
    if (!spellcheck || !editable) return;
    const handle = attachSpellcheck({ root: () => editor.domElement, view: () => editor.prosemirrorView, check: onCheckWords, delay: 700 });
    spell.current = handle;
    handle.invalidate();
    return () => {
      handle.destroy();
      spell.current = undefined;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spellcheck, editable]);
  useEffect(() => {
    if (dictionaryVersion) spell.current?.invalidate();
  }, [dictionaryVersion]);

  const flush = () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    known.current = snapshot(editor as never);
    onSave(editor.document as never).then(() => setSaved(true), console.error);
  };
  useEffect(() => {
    known.current ??= snapshot(editor as never);
    if (!remote) return;
    applyingRemote.current = true;
    try {
      known.current = applyRemoteUpdate(editor as never, remote.update, known.current);
    } finally {
      applyingRemote.current = false;
    }
    spell.current?.changed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote?.seq]);
  useDOMImperativeHandle(ref as Ref<DocumentEditorRef>, () => ({ flush }), []);
  useEffect(() => {
    addEventListener("pagehide", flush);
    return () => removeEventListener("pagehide", flush);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- the selection, so the ribbon shows what's on ----
  const [, setTick] = useState(0);
  useEffect(() => {
    let frame = 0;
    const bump = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setTick((t) => t + 1));
    };
    const a = editor.onSelectionChange(bump);
    const b = editor.onChange(bump);
    return () => {
      cancelAnimationFrame(frame);
      a?.();
      (b as (() => void) | undefined)?.();
    };
  }, [editor]);

  // ---- words and pages ----
  const sheetRef = useRef<HTMLDivElement>(null);
  const [words, setWords] = useState(0);
  const [pages, setPages] = useState(1);
  const [breakCount, setBreakCount] = useState(0);
  const sheet = sheetOf(layout.size, layout.landscape);
  const pageW = Math.round(sheet.w * PX);
  const pageH = Math.round(sheet.h * PX);
  // Fitted to the phone, big sizes come down gently (a 72pt title would fill the screen a word
  // at a time); the whole page keeps them true. The sizes in use are read from the page.
  const [sizes, setSizes] = useState<string[]>([]);
  const count = () => {
    const used = [...new Set([...(editor.domElement?.querySelectorAll<HTMLElement>("[data-size]") ?? [])].map((el) => el.dataset.size ?? ""))].filter(Boolean).sort();
    setSizes((old) => (old.join() === used.join() ? old : used));
    const text = editor.domElement?.innerText ?? "";
    setWords((text.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length);
    const el = sheetRef.current;
    if (el && view === "print") setPages(Math.max(1, Math.ceil(el.scrollHeight / pageH)));
    else {
      // Fitted to the phone: as many pages as the words would fill on paper.
      const perPage = Math.max(150, Math.round(((sheet.w - layout.margins.left - layout.margins.right) * (sheet.h - layout.margins.top - layout.margins.bottom) * 72 * 72) / ((layout.fontSize * layout.fontSize * layout.lineHeight * 1.2) * 5.4)));
      const breaks = sheetRef.current?.querySelectorAll('[data-content-type="pageBreak"]').length ?? 0;
      setPages(Math.max(1, Math.ceil(((text.match(/\S+/g) ?? []).length || 1) / perPage)) + breaks);
    }
  };
  useEffect(() => {
    const t = setTimeout(count, 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, layout.size, layout.landscape, layout.fontSize, layout.lineHeight, breakCount]);

  // ---- page breaks: on the whole page, what follows a break starts at the top of the next page,
  // as in Word. Each break grows to fill the rest of its page (measured in order, since each one
  // moves the ones after it). Fitted to the phone, a break is a short gap between pages.
  const paginate = () => {
    const el = sheetRef.current;
    if (!el) return;
    const list = Array.from(el.querySelectorAll<HTMLElement>('[data-content-type="pageBreak"]'));
    setBreakCount((n) => (n === list.length ? n : list.length));
    for (const b of list) b.style.height = "";
    if (view !== "print") return;
    const topMargin = layout.margins.top * PX;
    for (const b of list) {
      let y = 0;
      let n: HTMLElement | null = b;
      while (n && n !== el) {
        y += n.offsetTop;
        n = n.offsetParent as HTMLElement | null;
      }
      const next = (Math.floor(y / pageH) + 1) * pageH + topMargin;
      b.style.height = `${Math.max(22, next - y)}px`;
    }
    setPages(Math.max(1, Math.ceil(el.scrollHeight / pageH)));
  };
  const paginateRef = useRef(paginate);
  paginateRef.current = paginate;
  useEffect(() => {
    let frame = 0;
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => paginateRef.current());
    };
    soon();
    const off = editor.onChange(soon);
    // Pictures change the height of what's above a break once they load.
    const el = sheetRef.current;
    el?.addEventListener("load", soon, true);
    return () => {
      cancelAnimationFrame(frame);
      (off as (() => void) | undefined)?.();
      el?.removeEventListener("load", soon, true);
    };
  }, [editor, view, pageH, layout.margins.top]);

  // The sizes in use, read again whenever the page's content changes (the first look can come
  // before the editor has drawn anything).
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    let t = 0;
    const scan = () => {
      const used = [...new Set([...el.querySelectorAll<HTMLElement>("[data-size]")].map((n) => n.dataset.size ?? ""))].filter(Boolean).sort();
      setSizes((old) => (old.join() === used.join() ? old : used));
    };
    const soon = () => {
      clearTimeout(t);
      t = window.setTimeout(scan, 80);
    };
    const mo = new MutationObserver(soon);
    mo.observe(el, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-size"] });
    soon();
    return () => {
      clearTimeout(t);
      mo.disconnect();
    };
  }, []);

  // The whole page is shrunk with a transform, not CSS zoom: Android's WebView drew the spelling
  // squiggles a line below their words inside a zoomed page. A transform leaves the layout box at
  // full size, so the frame around it takes the page's height times the scale.
  const [sheetH, setSheetH] = useState(0);
  useEffect(() => {
    const el = sheetRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSheetH(el.offsetHeight));
    ro.observe(el);
    setSheetH(el.offsetHeight);
    return () => ro.disconnect();
  }, []);

  // ---- the desk: fitting the page to the phone ----
  const [vw, setVw] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setVw(window.innerWidth);
    addEventListener("resize", on);
    return () => removeEventListener("resize", on);
  }, []);
  const fit = (vw - 16) / pageW;

  // ---- the keyboard: Android lays the page out behind it, so the editor follows the part of
  // the screen that's left (the visual viewport), and the ribbon rides on top of the keyboard.
  const [vv, setVv] = useState(() => ({ h: window.visualViewport?.height ?? window.innerHeight, top: window.visualViewport?.offsetTop ?? 0 }));
  useEffect(() => {
    const v = window.visualViewport;
    if (!v) return;
    const on = () => setVv({ h: v.height, top: v.offsetTop });
    v.addEventListener("resize", on);
    v.addEventListener("scroll", on);
    return () => {
      v.removeEventListener("resize", on);
      v.removeEventListener("scroll", on);
    };
  }, []);
  const keyboard = vv.h < window.innerHeight - 120;
  const under = keyboard ? 0 : bottom;

  // ---- an empty page says where to start ----
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const check = () => setFocused(!!editor.domElement && editor.domElement.contains(document.activeElement));
    document.addEventListener("focusin", check);
    document.addEventListener("focusout", check);
    return () => {
      document.removeEventListener("focusin", check);
      document.removeEventListener("focusout", check);
    };
  }, [editor]);
  const blank = editor.document.length === 1 && editor.document[0]!.type === "paragraph" && Array.isArray(editor.document[0]!.content) && editor.document[0]!.content.length === 0;
  const scale = view === "print" ? fit * (zoom / 100) : 1;

  // ---- the ribbon ----
  const [tab, setTab] = useState<Tab>("home");
  const [pop, setPop] = useState<Pop>(null);
  const [linkText, setLinkText] = useState("");
  const tap = useTap();
  const can = editable;
  const styles = (editor.getActiveStyles?.() ?? {}) as Record<string, unknown>;
  let first: AnyBlock | undefined;
  try {
    first = (editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block])[0];
  } catch {
    first = undefined;
  }
  const selected = (): AnyBlock[] => {
    try {
      return editor.getSelection()?.blocks ?? [editor.getTextCursorPosition().block];
    } catch {
      return [];
    }
  };
  const run = (fn: () => void) => {
    if (!can) return;
    try {
      fn();
    } catch (e) {
      console.error(e);
    }
    editor.focus();
  };
  const toggle = (style: string) => run(() => editor.toggleStyles({ [style]: true } as never));
  const setStyle = (style: string, value: string | null) =>
    run(() => {
      if (value === null || value === "default" || value === "") editor.removeStyles({ [style]: (styles[style] as string) ?? "" } as never);
      else editor.addStyles({ [style]: value } as never);
    });
  const setType = (type: string, extra: Record<string, unknown> = {}) => run(() => selected().forEach((b) => editor.updateBlock(b, { type, props: extra } as never)));
  const toggleList = (type: string) =>
    run(() => {
      const bs = selected();
      const all = bs.every((b) => b.type === type);
      bs.forEach((b) => editor.updateBlock(b, { type: all ? "paragraph" : type } as never));
    });
  const align = (a: "left" | "center" | "right" | "justify") =>
    run(() => selected().forEach((b) => b.props && "textAlignment" in b.props && editor.updateBlock(b, { props: { textAlignment: a } } as never)));
  const insert = (blocks: unknown[]) =>
    run(() => {
      let at: AnyBlock;
      try {
        at = editor.getTextCursorPosition().block;
      } catch {
        at = editor.document[editor.document.length - 1]!;
      }
      const empty = at.type === "paragraph" && Array.isArray(at.content) && at.content.length === 0;
      if (empty) editor.replaceBlocks([at], blocks as never);
      else editor.insertBlocks(blocks as never, at, "after");
    });
  const sizeNow = typeof styles.size === "string" && styles.size ? Number(styles.size) : layout.fontSize;
  const stepSize = (dir: 1 | -1) => {
    const list = SIZE_CHOICES as readonly number[];
    const next = dir > 0 ? list.find((s) => s > sizeNow) : [...list].reverse().find((s) => s < sizeNow);
    if (next) setStyle("size", next === layout.fontSize ? null : String(next));
  };
  const font = typeof styles.font === "string" && styles.font ? styles.font : layout.font;
  const heading = first?.type === "heading" ? Number((first.props as { level?: number }).level ?? 1) : 0;
  const styleName = heading ? `Heading ${heading}` : first?.type === "quote" ? "Quote" : "Normal";
  const alignment = (first?.props as { textAlignment?: string } | undefined)?.textAlignment ?? "left";
  const indentable = !!first && ["bulletListItem", "numberedListItem", "checkListItem"].includes(first.type as string);
  const close = () => setPop(null);

  const addPicture = async () => {
    const url = await props.onPickImage();
    if (!url) return;
    let small = url;
    try {
      small = await shrinkImage(await (await fetch(url)).blob());
    } catch {
      // Kept as it came.
    }
    insert([{ type: "image", props: { url: small, name: "Picture" } }, { type: "paragraph" }]);
  };

  // ---- colors ----
  // The words keep a document's own colours, as in Word: near-black, or near-white on dark glass,
  // never the theme's tinted text (that is for Lumen's own buttons and menus).
  const darkSheet = !paper && isLightColor(colors.text);
  const ink = darkSheet ? "#ededef" : "#1d1d1f";
  const desk = paper ? (dark ? "#26272c" : "#e6e7eb") : "transparent";
  const sheetBg = paper ? "#ffffff" : colors.glass;
  const vars = {
    "--text": colors.text,
    "--muted": colors.muted,
    "--faint": colors.faint,
    "--hover": colors.hover,
    "--active": colors.active,
    "--surface": colors.surface,
    "--accent": colors.accent,
    "--accent-soft": colors.accentSoft,
    "--accent-text": colors.accentText,
    "--selection": colors.selection,
    "--shadow": colors.shadow,
    "--danger": colors.danger,
    "--bg": colors.bg,
    "--ink": ink,
    "--ink-faint": darkSheet ? "#8c8c92" : "#9a9aa0",
    "--desk": desk,
    "--sheet": sheetBg,
    "--doc-font": fontStack(layout.font),
    // The whole page shows true sizes (1pt = 4/3 px, then zoomed). Fitted to the phone, the text
    // is compact like Word's mobile view: 12pt comes out at about 14px, not 16.
    "--doc-size": view === "phone" ? `${(layout.fontSize * PHONE_PX).toFixed(1)}px` : `${(layout.fontSize * 4) / 3}px`,
    "--doc-leading": String(Math.max(1, layout.lineHeight) * (view === "phone" ? 1.18 : 1.25)),
  };
  // Like Word's Mobile View and WPS's reading mode: the text reflows to the phone, sizes keep
  // their order but big ones are pulled toward the body size, and nothing grows past ~1.6× it
  // (a 40pt title takes a line or two, not three screens' worth). Every size choice gets a rule,
  // plus any odd size found on the page (converted PDFs bring sizes like 38.5).
  const fitSizes =
    view === "phone"
      ? [...new Set([...(SIZE_CHOICES as readonly number[]).map(String), ...sizes])]
          .map((v) => {
            const pt = Number(v) || 12;
            const body = layout.fontSize * PHONE_PX;
            const px = Math.min(body * 1.6, body * Math.pow(pt / layout.fontSize, pt > layout.fontSize ? 0.45 : 0.9));
            return `.dk-desk.phone [data-size="${CSS.escape(v)}"]{font-size:${px.toFixed(1)}px !important}`;
          })
          .join("")
      : "";
  const rootVars = `:root{${Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(";")}}`;

  const margins = layout.margins;
  const sheetStyle: CSSProperties =
    view === "print"
      ? { width: pageW, minHeight: pageH, padding: `${margins.top * PX}px ${margins.right * PX}px ${margins.bottom * PX}px ${margins.left * PX}px`, transform: `scale(${scale})`, transformOrigin: "top left" }
      : { width: "auto", minHeight: "calc(100vh - 160px)", padding: "18px 16px 36px" };
  const breaks = view === "print" ? Math.max(0, pages - 1) : 0;

  return (
    <Can.Provider value={can}>
    <div className="dk" style={{ paddingTop: top, top: vv.top, height: vv.h }}>
      <style>{EDITOR_FONT_CSS + rootVars + css + fitSizes}</style>

      {/* The top bar: back, the name, undo and redo, the menu. */}
      <div className="dk-top">
        <button type="button" className="dk-round" aria-label="Back" {...tap(() => (flush(), void props.onBack()))}>
          <span dangerouslySetInnerHTML={svg("arrow-left", 21)} />
        </button>
        <div className="dk-name">
          <Name initial={title} readOnly={!editable} onRename={onRename} />
          <div className="dk-sub">{`${saved ? "Saved" : "Saving…"} · ${words.toLocaleString()} ${words === 1 ? "word" : "words"} · ${pages === 1 ? "1 page" : `${pages} pages`}`}</div>
        </div>
        <button type="button" className="dk-round" aria-label="Undo" disabled={!can} {...tap(() => run(() => editor.undo()))}>
          <span dangerouslySetInnerHTML={svg("undo-2", 19)} />
        </button>
        <button type="button" className="dk-round" aria-label="Redo" disabled={!can} {...tap(() => run(() => editor.redo()))}>
          <span dangerouslySetInnerHTML={svg("redo-2", 19)} />
        </button>
        <button type="button" className="dk-round" aria-label="More" {...tap(() => (flush(), void props.onMenu()))}>
          <span dangerouslySetInnerHTML={svg("ellipsis", 21)} />
        </button>
      </div>

      {/* The ribbon, under the name as in Word. */}
      <div className="dk-ribbon">
        <div className="dk-tabs">
          {(["home", "insert", "layout", "view"] as Tab[]).map((t) => (
            <button key={t} type="button" className={`dk-tab ${tab === t ? "on" : ""}`} {...tap(() => (setTab(t), close()))}>
              {t === "home" ? "Home" : t === "insert" ? "Insert" : t === "layout" ? "Layout" : "View"}
            </button>
          ))}
        </div>
        <div className="dk-toolrow">
        <div className="dk-tools">
          {/* Each tab shows what's used every day; the rest of it is under More. */}
          {tab === "home" && (
            <>
              <B label="Style" act={() => setPop(pop === "style" ? null : "style")} text={<>{styleName}<span dangerouslySetInnerHTML={svg("chevron-down", 13)} /></>} wide />
              <B icon="bold" label="Bold" on={!!styles.bold} act={() => toggle("bold")} />
              <B icon="italic" label="Italic" on={!!styles.italic} act={() => toggle("italic")} />
              <B icon="underline" label="Underline" on={!!styles.underline} act={() => toggle("underline")} />
              <B icon="list" label="Bullets" on={first?.type === "bulletListItem"} act={() => toggleList("bulletListItem")} />
            </>
          )}
          {tab === "insert" && (
            <>
              <B icon="table" label="Table" text="Table" act={() => setPop(pop === "table" ? null : "table")} />
              <B icon="image" label="Picture" text="Picture" act={() => void addPicture()} />
              <B icon="link" label="Link" text="Link" act={() => setPop(pop === "link" ? null : "link")} />
            </>
          )}
          {tab === "layout" && (
            <>
              <B icon="file" label="Page size" text={sheet.name} act={() => setPop(pop === "pagesize" ? null : "pagesize")} />
              <B icon="panel-top" label="Margins" text="Margins" act={() => setPop(pop === "margins" ? null : "margins")} />
            </>
          )}
          {tab === "view" && (
            <>
              <B icon="smartphone" label="Fit to phone" text="Fit to phone" on={view === "phone"} act={() => void props.onView("phone", zoom)} disabled={false} />
              <B icon="file-text" label="Whole page" text="Whole page" on={view === "print"} act={() => void props.onView("print", zoom)} disabled={false} />
            </>
          )}
        </div>
          {/* Always in reach at the right end, however the buttons scroll. */}
          <div className="dk-more">
            <B label="More options" on={pop === "more"} act={() => setPop(pop === "more" ? null : "more")} text={<>More<span dangerouslySetInnerHTML={svg("chevron-down", 13)} /></>} disabled={false} />
          </div>
        </div>
      </div>

      {/* The desk, with the page on it. */}
      <div className={`dk-desk ${view}`} style={{ paddingBottom: under }} onClick={(e) => setMisspelling(spell.current?.at(e.clientX, e.clientY))}>
        <div className="dk-zoom" style={view === "print" ? { width: pageW * scale, height: sheetH * scale, overflow: "hidden" } : undefined}>
          <div ref={sheetRef} className={`dk-sheet ${paper ? "paper" : "theme"}`} style={sheetStyle}>
            {Array.from({ length: breaks }, (_, i) => (
              <div key={i} className="dk-break" style={{ top: (i + 1) * pageH }}>
                <span>{`Page ${i + 2}`}</span>
              </div>
            ))}
            {blank && !focused && editable && (
              <div className="dk-start" style={view === "print" ? { top: margins.top * PX, left: margins.left * PX } : undefined}>
                Tap here to start writing
              </div>
            )}
            <BlockNoteView
              editor={editor as never}
              editable={editable}
              theme={paper ? "light" : dark ? "dark" : "light"}
              slashMenu={false}
              sideMenu={false}
              formattingToolbar={false}
              emojiPicker={false}
              onChange={() => {
                if (applyingRemote.current) return;
                spell.current?.changed();
                dirty.current = true;
                setSaved(false);
                clearTimeout(timer.current);
                timer.current = setTimeout(() => {
                  flush();
                  count();
                }, SAVE_DELAY);
              }}
            />
          </div>
        </div>
        <div style={{ height: 40 }} />
      </div>

      {/* Lists and menus that open from the ribbon, just below it. */}
      {pop && <div className="dk-scrim" {...tap(close)} />}
      {pop && (
        <div className="dk-pop" style={{ top: top + RIBBON_BOTTOM, maxHeight: Math.max(200, vv.h - top - RIBBON_BOTTOM - 16) }}>
          {pop === "more" && tab === "home" && (
            <>
              <div className="dk-pop-title">Text</div>
              <Row icon="type" label="Font" hint={font === "Default" ? "Phone's font" : font} act={() => setPop("font")} disabled={!can} />
              <Row icon="ruler" label="Text size" hint={String(sizeNow)} act={() => setPop("size")} disabled={!can} />
              <Row icon="a-arrow-up" label="Bigger text" act={() => (stepSize(1), close())} disabled={!can} />
              <Row icon="a-arrow-down" label="Smaller text" act={() => (stepSize(-1), close())} disabled={!can} />
              <Row icon="strikethrough" label="Strikethrough" on={!!styles.strike} act={() => (toggle("strike"), close())} disabled={!can} />
              <Row icon="baseline" label="Text colour" act={() => setPop("color")} disabled={!can} />
              <Row icon="highlighter" label="Highlight" act={() => setPop("highlight")} disabled={!can} />
              <Row icon="remove-formatting" label="Clear formatting" act={() => (run(() => Object.keys(styles).length && editor.removeStyles(styles as never)), close())} disabled={!can} />
              <div className="dk-pop-title">Paragraph</div>
              <Row icon="text-align-start" label="Align left" on={alignment === "left"} act={() => (align("left"), close())} disabled={!can} />
              <Row icon="text-align-center" label="Centre" on={alignment === "center"} act={() => (align("center"), close())} disabled={!can} />
              <Row icon="text-align-end" label="Align right" on={alignment === "right"} act={() => (align("right"), close())} disabled={!can} />
              <Row icon="text-align-justify" label="Justify" on={alignment === "justify"} act={() => (align("justify"), close())} disabled={!can} />
              <Row icon="list-ordered" label="Numbering" on={first?.type === "numberedListItem"} act={() => (toggleList("numberedListItem"), close())} disabled={!can} />
              <Row icon="list-checks" label="Checklist" on={first?.type === "checkListItem"} act={() => (toggleList("checkListItem"), close())} disabled={!can} />
              <Row icon="list-indent-increase" label="Indent" act={() => (run(() => editor.nestBlock()), close())} disabled={!can || !indentable} />
              <Row icon="list-indent-decrease" label="Outdent" act={() => (run(() => editor.unnestBlock()), close())} disabled={!can || !indentable} />
            </>
          )}
          {pop === "more" && tab === "insert" && (
            <>
              <div className="dk-pop-title">Insert</div>
              <Row icon="square-dashed-bottom" label="Page break" act={() => (insert([{ type: "pageBreak" }, { type: "paragraph" }]), close())} disabled={!can} />
              <Row icon="separator-horizontal" label="Line" act={() => (insert([{ type: "divider" }, { type: "paragraph" }]), close())} disabled={!can} />
              <Row icon="list-tree" label="Contents" act={() => (insert([{ type: "toc" }, { type: "paragraph" }]), close())} disabled={!can} />
              <Row icon="text-quote" label="Quote" act={() => (setType("quote"), close())} disabled={!can} />
              <Row icon="lightbulb" label="Box" act={() => (insert([{ type: "callout" }]), close())} disabled={!can} />
              <Row
                icon="calendar"
                label="Today's date"
                act={() => (run(() => editor.insertInlineContent(new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) as never)), close())}
                disabled={!can}
              />
            </>
          )}
          {pop === "more" && tab === "layout" && (
            <>
              <div className="dk-pop-title">Layout</div>
              <Row icon="rotate-ccw" label="Orientation" hint={layout.landscape ? "Landscape" : "Portrait"} act={() => (void props.onLayout({ landscape: !layout.landscape }), close())} disabled={!can} />
              <Row icon="rows-3" label="Line spacing" hint={String(layout.lineHeight)} act={() => setPop("spacing")} disabled={!can} />
              <Row icon="hash" label="Page numbers" hint={layout.pageNumbers ? "On" : "Off"} act={() => (void props.onLayout({ pageNumbers: !layout.pageNumbers }), close())} disabled={!can} />
            </>
          )}
          {pop === "more" && tab === "view" && (
            <>
              {view === "print" && (
                <>
                  <div className="dk-pop-title">{`Zoom · ${zoom}%`}</div>
                  <Row icon="zoom-in" label="Zoom in" act={() => void props.onView("print", Math.min(260, zoom + 20))} />
                  <Row icon="zoom-out" label="Zoom out" act={() => void props.onView("print", Math.max(60, zoom - 20))} />
                  <Row icon="file-text" label="Back to 100%" act={() => (void props.onView("print", 100), close())} />
                </>
              )}
              <div className="dk-pop-title">Page</div>
              <Row icon="file" label="White paper" on={paper} act={() => (void props.onPaper(true), close())} />
              <Row icon="sparkles" label="On the theme" on={!paper} act={() => (void props.onPaper(false), close())} />
              <div className="dk-pop-title">Document</div>
              <Row icon="letters" label="Word count" act={() => setPop("words")} />
              <Row icon="book-open" label="Read" act={() => (close(), flush(), void props.onRead())} />
            </>
          )}
          {pop === "style" && (
            <>
              <div className="dk-pop-title">Styles</div>
              <Row label="Normal text" on={styleName === "Normal"} act={() => (setType("paragraph"), close())} />
              <Row label={<span style={{ fontSize: 22, fontWeight: 700 }}>Heading 1</span>} on={heading === 1} act={() => (setType("heading", { level: 1 }), close())} />
              <Row label={<span style={{ fontSize: 19, fontWeight: 700 }}>Heading 2</span>} on={heading === 2} act={() => (setType("heading", { level: 2 }), close())} />
              <Row label={<span style={{ fontSize: 17, fontWeight: 600 }}>Heading 3</span>} on={heading === 3} act={() => (setType("heading", { level: 3 }), close())} />
              <Row label={<span style={{ fontStyle: "italic" }}>Quote</span>} on={styleName === "Quote"} act={() => (setType("quote"), close())} />
            </>
          )}
          {pop === "font" && (
            <>
              <div className="dk-pop-title">Font</div>
              {FONT_CHOICES.map((f) => (
                <Row key={f} label={f === "Default" ? "Phone's font" : f} on={f === font} style={{ fontFamily: fontStack(f) }} act={() => (setStyle("font", f === layout.font ? null : f), close())} />
              ))}
            </>
          )}
          {pop === "size" && (
            <>
              <div className="dk-pop-title">Size</div>
              <div className="dk-grid">
                {SIZE_CHOICES.map((sz) => (
                  <button key={sz} type="button" className={`dk-cell ${sz === sizeNow ? "on" : ""}`} {...tap(() => (setStyle("size", sz === layout.fontSize ? null : String(sz)), close()))}>
                    {sz}
                  </button>
                ))}
              </div>
            </>
          )}
          {pop === "color" && (
            <>
              <div className="dk-pop-title">Text colour</div>
              <Swatches palette={INK} current={(styles.textColor as string) ?? "default"} none="Automatic" onPick={(c) => (setStyle("textColor", c), close())} />
            </>
          )}
          {pop === "highlight" && (
            <>
              <div className="dk-pop-title">Highlight</div>
              <Swatches palette={HIGHLIGHT} current={(styles.backgroundColor as string) ?? "default"} none="No highlight" onPick={(c) => (setStyle("backgroundColor", c), close())} />
            </>
          )}
          {pop === "table" && (
            <>
              <div className="dk-pop-title">Insert a table</div>
              <div className="dk-grid">
                {[
                  [2, 2],
                  [3, 2],
                  [3, 3],
                  [4, 3],
                  [4, 4],
                  [5, 3],
                ].map(([r, cl]) => (
                  <button
                    key={`${r}x${cl}`}
                    type="button"
                    className="dk-cell"
                    {...tap(() => {
                      insert([{ type: "table", content: { type: "tableContent", rows: Array.from({ length: r! }, () => ({ cells: Array.from({ length: cl! }, () => "") })) } }, { type: "paragraph" }]);
                      close();
                    })}
                  >
                    {`${cl} × ${r}`}
                  </button>
                ))}
              </div>
            </>
          )}
          {pop === "link" && (
            <>
              <div className="dk-pop-title">Add a link</div>
              <input className="dk-input" autoFocus inputMode="url" placeholder="Paste or type a web address" value={linkText} onChange={(e) => setLinkText(e.target.value)} />
              <button
                type="button"
                className="dk-primary"
                {...tap(() => {
                  const url = linkText.trim();
                  const href = /^[a-z]+:/i.test(url) ? url : `https://${url}`;
                  // With nothing selected, the address itself becomes the link's text.
                  if (url) run(() => editor.createLink(href, editor.getSelectedText() || url));
                  setLinkText("");
                  close();
                })}
              >
                Add link
              </button>
            </>
          )}
          {pop === "spacing" && (
            <>
              <div className="dk-pop-title">Line spacing</div>
              {[1, 1.15, 1.5, 2].map((v) => (
                <Row key={v} label={v === 1 ? "Single" : v === 2 ? "Double" : String(v)} on={layout.lineHeight === v} act={() => (void props.onLayout({ lineHeight: v }), close())} />
              ))}
            </>
          )}
          {pop === "margins" && (
            <>
              <div className="dk-pop-title">Margins</div>
              {[
                ["Normal", 1, "1 in all round"],
                ["Narrow", 0.5, "½ in"],
                ["Moderate", 0.75, "¾ in"],
                ["Wide", 1.25, "1¼ in"],
              ].map(([name, m, hint]) => (
                <Row key={name as string} label={name as string} hint={hint as string} on={margins.left === m && margins.top === m} act={() => (void props.onLayout({ margins: { top: m as number, right: m as number, bottom: m as number, left: m as number } }), close())} />
              ))}
            </>
          )}
          {pop === "pagesize" && (
            <>
              <div className="dk-pop-title">Page size</div>
              {(["a4", "letter", "legal", "a5"] as const).map((sz) => (
                <Row key={sz} label={sheetOf(sz).name} hint={`${sheetOf(sz).w} × ${sheetOf(sz).h} in`} on={layout.size === sz} act={() => (void props.onLayout({ size: sz }), close())} />
              ))}
            </>
          )}
          {pop === "words" && (
            <>
              <div className="dk-pop-title">Word count</div>
              <Row label="Words" hint={words.toLocaleString()} act={close} />
              <Row label="Characters" hint={(editor.domElement?.innerText ?? "").replace(/\s/g, "").length.toLocaleString()} act={close} />
              <Row label="Pages" hint={String(pages)} act={close} />
              <Row label="Reading time" hint={`${Math.max(1, Math.round(words / 230))} min`} act={close} />
            </>
          )}
        </div>
      )}

      {misspelling && (
        <SpellPopup
          misspelling={misspelling}
          suggest={props.onSuggest}
          onPick={(text) => {
            spell.current?.replace(misspelling, text);
            setMisspelling(undefined);
          }}
          onAdd={() => {
            void onAddWord(misspelling.word);
            setMisspelling(undefined);
          }}
          onClose={() => setMisspelling(undefined)}
        />
      )}
    </div>
    </Can.Provider>
  );
}

/** Whether the document can be changed (ribbon buttons are off when it can't). */
const Can = createContext(true);

/** A ribbon button. */
function B({ icon, label, on, act, disabled, text, wide }: { icon?: IconName; label: string; on?: boolean; act: () => void; disabled?: boolean; text?: ReactNode; wide?: boolean }) {
  const can = useContext(Can);
  const tap = useTap();
  return (
    <button type="button" aria-label={label} aria-pressed={on} disabled={disabled ?? !can} className={`dk-b ${on ? "on" : ""} ${text ? "dk-bt" : ""} ${wide ? "dk-bw" : ""}`} {...tap(act)}>
      {icon && <span className="dk-i" dangerouslySetInnerHTML={svg(icon, 19)} />}
      {text !== undefined && <span className="dk-l">{text}</span>}
    </button>
  );
}


/** A row in a list that opens from the ribbon. */
function Row({ label, on, act, style, hint, icon, disabled }: { label: ReactNode; on?: boolean; act: () => void; style?: CSSProperties; hint?: string; icon?: IconName; disabled?: boolean }) {
  const tap = useTap();
  return (
    <button type="button" className={`dk-row ${on ? "on" : ""}`} style={style} disabled={disabled} {...tap(act)}>
      <span className="dk-row-l">
        {icon && <span className="dk-i" dangerouslySetInnerHTML={svg(icon, 18)} />}
        {label}
      </span>
      {hint ? <span className="dk-hint">{hint}</span> : on ? <span dangerouslySetInnerHTML={svg("check", 16)} /> : null}
    </button>
  );
}

/** Colour swatches, and a row for none. */
function Swatches({ palette, current, onPick, none }: { palette: Record<string, string>; current: string; onPick: (c: string) => void; none: string }) {
  const tap = useTap();
  return (
    <>
      <div className="dk-swatches">
        {Object.entries(palette).map(([name, hex]) => (
          <button key={name} type="button" aria-label={name} className={`dk-sw ${current === name ? "on" : ""}`} style={{ background: hex }} {...tap(() => onPick(name))} />
        ))}
      </div>
      <Row label={none} on={current === "default"} act={() => onPick("default")} />
    </>
  );
}

/** Where the ribbon ends, below the status bar (the top bar, then the tabs and the tools). */
const RIBBON_BOTTOM = 54 + 100;

function Name({ initial, readOnly, onRename }: { initial: string; readOnly: boolean; onRename: (t: string) => Promise<void> }) {
  const [value, setValue] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  return (
    <input
      className="dk-title"
      value={value}
      readOnly={readOnly}
      placeholder="Untitled document"
      enterKeyHint="done"
      onChange={(e) => {
        setValue(e.target.value);
        clearTimeout(timer.current);
        const next = e.target.value;
        timer.current = setTimeout(() => onRename(next).catch(console.error), 400);
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
    />
  );
}

/** Corrections for a tapped misspelled word. */
function SpellPopup(props: { misspelling: Misspelling; suggest: (w: string) => Promise<string[]>; onPick: (t: string) => void; onAdd: () => void; onClose: () => void }) {
  const { misspelling, suggest, onPick, onAdd, onClose } = props;
  const [items, setItems] = useState<string[]>();
  const box = useRef<HTMLDivElement>(null);
  const [topPx, setTop] = useState<number>();
  const { word, rect } = misspelling;
  const tap = useTap();
  useEffect(() => {
    let alive = true;
    suggest(word).then(
      (s) => alive && setItems(s),
      () => alive && setItems([]),
    );
    return () => {
      alive = false;
    };
  }, [word, suggest]);
  useLayoutEffect(() => {
    const h = box.current?.offsetHeight ?? 0;
    setTop(rect.top - h - 10 > 70 ? rect.top - h - 10 : rect.bottom + 10);
  }, [rect, items]);
  useEffect(() => {
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [onClose]);
  return (
    <div ref={box} className="dk-spell" style={{ top: topPx ?? -9999 }}>
      <div className="dk-spell-row">
        {!items && <span className="dk-hint">Looking…</span>}
        {items?.length === 0 && <span className="dk-hint">No suggestions</span>}
        {items?.map((s) => (
          <button key={s} type="button" className="dk-cell" {...tap(() => onPick(s))}>
            {s}
          </button>
        ))}
      </div>
      <button type="button" className="dk-row" {...tap(onAdd)}>
        <span>{`Add “${word}” to my dictionary`}</span>
      </button>
    </div>
  );
}

// BlockNote positions its menus for a page that shrinks when the keyboard opens.
if (typeof document !== "undefined") {
  const viewport = document.querySelector('meta[name="viewport"]');
  const content = viewport?.getAttribute("content") ?? "";
  if (viewport && !content.includes("interactive-widget")) viewport.setAttribute("content", `${content}, interactive-widget=resizes-content`);
}

const css = `
  html, body { margin: 0; background: var(--bg); -webkit-tap-highlight-color: transparent; overscroll-behavior: none; }
  *, *:focus, *:focus-visible { outline: none !important; }
  ::selection { background: var(--selection); }
  button { font: inherit; color: inherit; }
  .dk { position: fixed; left: 0; right: 0; display: flex; flex-direction: column; background: var(--bg); color: var(--text); font-family: system-ui, Roboto, sans-serif; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }

  .dk-top { position: relative; flex: none; height: 54px; z-index: 20; box-sizing: border-box; display: flex; align-items: center; gap: 2px; padding: 0 6px;
    background: var(--bg); }
  .dk-round { flex: none; display: grid; place-items: center; width: 42px; height: 42px; border: 0; border-radius: 21px; background: transparent; color: var(--text); }
  .dk-round:disabled { opacity: .35; }
  .dk-round:active { background: var(--hover); }
  .dk-name { flex: 1; min-width: 0; padding: 0 4px; }
  .dk-title { display: block; width: 100%; box-sizing: border-box; padding: 0; border: 0; background: transparent; color: var(--text); font: 600 16.5px/1.25 system-ui, Roboto, sans-serif; text-overflow: ellipsis; }
  .dk-title::placeholder { color: var(--faint); }
  .dk-sub { font-size: 11.5px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 1px; }

  .dk-desk { flex: 1; overflow: auto; background: var(--desk); padding: 8px 6px 0; -webkit-overflow-scrolling: touch; }
  .dk-desk.print { padding-top: 12px; }
  .dk-zoom { margin: 0 auto; }
  .dk-sheet { position: relative; box-sizing: border-box; margin: 0 auto; border-radius: 3px; background: var(--sheet); color: var(--ink);
    box-shadow: 0 1px 2px rgba(0,0,0,.08), 0 14px 34px -18px rgba(0,0,0,.45); }
  .dk-desk.phone .dk-sheet { border-radius: 12px; }
  .dk-desk.phone .dk-start { top: 20px; left: 16px; }
  .dk-desk.phone [data-content-type="heading"] { --level: 1.4em; padding-top: 16px; line-height: 1.3; }
  .dk-desk.phone [data-content-type="heading"][data-level="2"] { --level: 1.2em; }
  .dk-desk.phone [data-content-type="heading"][data-level="3"] { --level: 1.08em; }
  .dk-desk.phone [data-content-type="heading"] [data-size] { line-height: 1.25; }
  .dk-desk.phone .bn-block-content { padding: 1px 0; }
  .dk-sheet.theme { -webkit-backdrop-filter: blur(24px) saturate(1.25); backdrop-filter: blur(24px) saturate(1.25); }
  .dk-start { position: absolute; top: 28px; left: 20px; pointer-events: none; color: var(--ink-faint); font-family: var(--doc-font); font-size: var(--doc-size); }
  .dk-break { position: absolute; left: 0; right: 0; height: 0; border-top: 1px dashed color-mix(in srgb, var(--ink) 22%, transparent); pointer-events: none; }
  .dk-break span { position: absolute; right: 8px; top: 3px; font-size: 10px; letter-spacing: .08em; color: var(--ink-faint); }

  .bn-root.bn-root {
    --bn-colors-editor-background: transparent; --bn-colors-editor-text: var(--ink);
    --bn-colors-menu-background: var(--surface); --bn-colors-menu-text: var(--text);
    --bn-colors-hovered-background: var(--hover); --bn-colors-selected-background: var(--accent-soft);
    --bn-colors-shadow: var(--shadow); --bn-colors-border: transparent; --bn-colors-side-menu: transparent;
    --bn-border-radius: 10px; --mantine-color-default-border: transparent; --bn-font-family: var(--doc-font);
  }
  .dk-sheet .bn-container .bn-editor { padding-inline: 0; background: transparent; font-family: var(--doc-font); font-size: var(--doc-size); line-height: var(--doc-leading); color: var(--ink); }
  .dk-sheet .bn-inline-content { overflow-wrap: anywhere; }
  .dk-sheet .bn-block-outer:not(:first-child) .bn-block-content { margin-top: 0; }
  .dk-sheet .bn-block-content { padding: 2px 0; }
  /* BlockNote sizes a heading on its block (--level: 3em, 2em, 1.3em); the h1 inside inherits it.
     Word's own proportions instead: Heading 1 is about 1.45× the body, 2 about 1.2×, 3 about 1.1×. */
  .dk-sheet [data-content-type="heading"] { --level: 1.6em; padding-top: 20px; }
  .dk-sheet [data-content-type="heading"][data-level="2"] { --level: 1.3em; }
  .dk-sheet [data-content-type="heading"][data-level="3"] { --level: 1.15em; }
  .dk-sheet [data-content-type="heading"] :is(h1, h2, h3) { font-size: 1em; }
  .dk-sheet [data-content-type="heading"] h3 { font-weight: 600; }
  .dk-sheet [data-is-empty-and-focused] .bn-inline-content::before { color: var(--ink-faint); }
  .dk-sheet [data-content-type="quote"] blockquote { border-left: 3px solid color-mix(in srgb, var(--accent) 45%, transparent); color: color-mix(in srgb, var(--ink) 72%, transparent); font-style: italic; }
  .dk-sheet [data-content-type="checkListItem"] input[type="checkbox"] { accent-color: var(--accent); }
  .dk-sheet table { border-collapse: collapse; }
  .dk-sheet table td, .dk-sheet table th { border: 1px solid color-mix(in srgb, var(--ink) 28%, transparent) !important; padding: 4px 6px; background: transparent; }
  .dk-sheet [data-content-type="pageBreak"] { box-sizing: border-box; height: 22px; display: grid; place-items: center; }
  .dk-desk.print [data-content-type="pageBreak"] { align-content: start; }
  .dk-desk.phone [data-content-type="pageBreak"] { height: 30px; margin: 14px -16px; background: var(--desk); }
  .dk-sheet [data-content-type="pageBreak"] > * { display: none; }
  .dk-sheet [data-content-type="pageBreak"]::after { content: "Page break"; font: 10px system-ui, Roboto, sans-serif; letter-spacing: .12em; text-transform: uppercase;
    color: var(--ink-faint); padding: 1px 10px; border-top: 1px dashed currentColor; width: 100%; text-align: center; }
  .lumen-toc { display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 10px 0; }
  .lumen-toc-title { font-weight: 700; margin-bottom: 4px; }
  .lumen-toc-empty { font-size: .85em; color: var(--ink-faint); }
  .lumen-toc-item { color: inherit; text-decoration: none; }
  .lumen-toc-item.level-2 { padding-left: 1.2em; }
  .lumen-toc-item.level-3 { padding-left: 2.4em; }
  .lumen-callout { display: flex; gap: 10px; align-items: flex-start; width: 100%; padding: 10px 12px; border-radius: 10px; background: color-mix(in srgb, var(--accent) 12%, transparent); }
  .lumen-callout-icon { flex: none; display: grid; place-items: center; width: 26px; height: 26px; border: 0; border-radius: 8px; background: transparent; color: var(--accent); }
  .lumen-callout-content { flex: 1; min-width: 0; }
  .lumen-comment { background: color-mix(in srgb, #f5c542 30%, transparent); }
  .lumen-footnote { text-decoration: underline dotted var(--accent); }
  .lumen-cite { color: var(--accent); }
  ::highlight(lumen-misspelled) { text-decoration: underline wavy #d44c47; text-decoration-thickness: 1.5px; text-underline-offset: 3px; }

  .dk-ribbon { position: relative; z-index: 19; flex: none; background: var(--bg); box-shadow: 0 12px 28px -22px var(--shadow); }
  .dk-tabs { display: flex; gap: 2px; padding: 6px 8px 0; }
  .dk-tab { flex: 1; border: 0; background: transparent; padding: 7px 0 8px; border-radius: 12px; color: var(--muted); font-size: 13.5px; font-weight: 500; }
  .dk-tab.on { color: var(--accent); background: var(--accent-soft); font-weight: 600; }
  .dk-tools { display: flex; align-items: center; gap: 4px; overflow-x: auto; padding: 6px 8px 8px; scrollbar-width: none; }
  .dk-tools::-webkit-scrollbar { display: none; }
  .dk-b { flex: none; display: flex; align-items: center; justify-content: center; gap: 6px; min-width: 42px; height: 42px; padding: 0 9px; border: 0; border-radius: 12px; background: var(--hover); color: var(--text); }
  .dk-b.dk-bt { padding: 0 12px; }
  .dk-b.dk-bw { max-width: 150px; }
  .dk-b.on { background: var(--accent); color: var(--accent-text); }
  .dk-b:disabled { opacity: .35; }
  .dk-b:active { transform: scale(.96); }
  .dk-i { display: grid; place-items: center; }
  .dk-l { font-size: 13.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: flex; align-items: center; gap: 4px; }
  .dk-sep { flex: none; width: 1px; height: 26px; margin: 0 4px; background: var(--active); }

  .dk-scrim { position: absolute; inset: 0; z-index: 25; }
  .dk-pop { position: absolute; left: 8px; right: 8px; z-index: 30; max-height: 52vh; overflow-y: auto; padding: 8px; border-radius: 20px; background: var(--surface);
    -webkit-backdrop-filter: blur(24px) saturate(1.3); backdrop-filter: blur(24px) saturate(1.3); box-shadow: 0 24px 60px -18px var(--shadow), 0 4px 14px -6px var(--shadow); }
  .dk-pop-title { padding: 6px 10px 8px; font-size: 11px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; color: var(--faint); }
  .dk-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 11px 12px; border: 0; border-radius: 14px; background: transparent; color: var(--text); font-size: 15px; text-align: left; }
  .dk-row.on { color: var(--accent); }
  .dk-row:disabled { opacity: .4; }
  .dk-row-l { display: flex; align-items: center; gap: 12px; min-width: 0; }
  .dk-row-l .dk-i { display: grid; place-items: center; color: var(--muted); }
  .dk-row.on .dk-row-l .dk-i { color: var(--accent); }
  .dk-toolrow { display: flex; align-items: center; }
  .dk-toolrow .dk-tools { flex: 1; min-width: 0; padding-right: 4px; }
  .dk-more { flex: none; padding: 6px 8px 8px 2px; }
  .dk-more .dk-b { padding: 0 10px; gap: 3px; }
  .dk-row:active { background: var(--hover); }
  .dk-hint { color: var(--muted); font-size: 13px; }
  .dk-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(64px, 1fr)); gap: 6px; padding: 2px; }
  .dk-cell { border: 0; border-radius: 12px; padding: 11px 6px; background: var(--hover); color: var(--text); font-size: 14.5px; }
  .dk-cell.on { background: var(--accent); color: var(--accent-text); }
  .dk-swatches { display: grid; grid-template-columns: repeat(5, 1fr); gap: 8px; padding: 4px 4px 8px; }
  .dk-sw { height: 38px; border: 0; border-radius: 12px; box-shadow: 0 2px 8px -3px var(--shadow); }
  .dk-sw.on { box-shadow: 0 0 0 3px var(--accent); }
  .dk-input { width: 100%; box-sizing: border-box; padding: 12px 14px; border: 0; border-radius: 14px; background: var(--hover); color: var(--text); font-size: 15px; }
  .dk-primary { width: 100%; margin-top: 8px; padding: 12px; border: 0; border-radius: 14px; background: var(--accent); color: var(--accent-text); font-weight: 600; font-size: 15px; }

  .dk-spell { position: fixed; left: 12px; right: 12px; z-index: 40; padding: 8px; border-radius: 18px; background: var(--surface); color: var(--text);
    -webkit-backdrop-filter: blur(24px); backdrop-filter: blur(24px); box-shadow: 0 24px 60px -18px var(--shadow); }
  .dk-spell-row { display: flex; flex-wrap: wrap; gap: 6px; padding: 2px 2px 6px; }
`;
