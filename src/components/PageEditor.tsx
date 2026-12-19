"use dom";

// The page body (icon, title, BlockNote editor) running in a webview. It only edits; the
// native side owns the database and receives changes through the onSave/onRename actions.

// BlockNote's own styles, flattened: Metro drops the @imports in @blocknote/mantine/style.css.
import "./editor.css";
import "./toggleState";
import { useEffect, useRef, useState, type Ref } from "react";
import { SuggestionMenuController, useCreateBlockNote, type SuggestionMenuProps } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import { en } from "@blocknote/core/locales";
import type { Block as EditorBlock, PartialBlock } from "@blocknote/core";
import type { RemoteUpdate } from "@lumen/shared/client";
import { useDOMImperativeHandle, type DOMImperativeFactory, type DOMProps } from "expo/dom";
import {
  applyRemoteUpdate,
  attachSpellcheck,
  filterSlashItems,
  lumenSchema,
  SCRIPT_ELEMENTS,
  SCRIPT_LABEL,
  SCRIPT_NEXT,
  slashItems,
  snapshot,
  type Misspelling,
  type SlashItem,
  type Snapshot,
  type SpellcheckHandle,
} from "@lumen/shared/editor/blocknote";
import { iconSvg, type IconName } from "@lumen/shared/icons";
import { EDITOR_FONT_CSS } from "./editorFonts";

const SAVE_DELAY = 300;
const MAX_IMAGE_SIDE = 1600;

export interface PageEditorRef extends DOMImperativeFactory {
  flush: () => void;
}

/** CSS colors from the native theme (shared/ambient/theme.ts). */
export interface EditorColors {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  faint: string;
  hover: string;
  active: string;
  border: string;
  accent: string;
  accentSoft: string;
  accentText: string;
  selection: string;
  shadow: string;
  danger: string;
}

interface Props {
  ref?: Ref<PageEditorRef>;
  dom?: DOMProps;
  title: string;
  icon: { name: string; color?: string } | null;
  initialContent: PartialBlock[] | null;
  /** False for people who can only view the page. */
  editable: boolean;
  /** Other devices' latest edits; `seq` grows with each one. */
  remote: { seq: number; update: RemoteUpdate } | undefined;
  dark: boolean;
  colors: EditorColors;
  onSave: (doc: EditorBlock[]) => Promise<void>;
  onRename: (title: string) => Promise<void>;
  onIconPress: () => Promise<void>;
  /** Underline misspelled words (the checker runs on the native side). */
  spellcheck: boolean;
  /** Grows when the dictionary changes, so words are checked again. */
  dictionaryVersion: number;
  onCheckWords: (words: string[]) => Promise<string[]>;
  onSuggest: (word: string) => Promise<string[]>;
  onAddWord: (word: string) => Promise<void>;
  /** A screenplay document: start empty pages as a scene heading and show the element bar. */
  script?: boolean;
}

const svg = (name: string, size: number, color = "currentColor") => ({ __html: iconSvg(name as IconName, { size, color }) });

async function imageToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(file.type === "image/png" ? "image/png" : "image/webp", 0.85);
}

export default function PageEditor(props: Props) {
  const { ref, title, icon, initialContent, editable, remote, dark, colors, onSave, onRename, onIconPress } = props;
  const { spellcheck, dictionaryVersion, onCheckWords, onSuggest, onAddWord, script } = props;
  const editor = useCreateBlockNote(
    {
      schema: lumenSchema,
      initialContent: (initialContent ?? undefined) as never,
      uploadFile: imageToDataUrl,
      dictionary: { ...en, placeholders: { ...en.placeholders, default: "Write, or type / to add a heading, list, table…", emptyDocument: "Start writing, or type / for headings, lists and more" } },
      // Lumen draws its own squiggles (with the person's dictionary), so the keyboard's are off.
      domAttributes: { editor: { spellcheck: "false" } },
    },
    [],
  );
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const dirty = useRef(false);
  // The blocks as last saved or received; anything else in the editor is unsaved typing.
  const known = useRef<Snapshot | undefined>(undefined);
  const applyingRemote = useRef(false);
  const [remoteTitle, setRemoteTitle] = useState<string>();
  const spell = useRef<SpellcheckHandle>(undefined);
  const [misspelling, setMisspelling] = useState<Misspelling>();

  useEffect(() => {
    if (!spellcheck || !editable) return;
    const handle = attachSpellcheck({ root: () => editor.domElement, view: () => editor.prosemirrorView, check: onCheckWords, delay: 600 });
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
    known.current = snapshot(editor);
    onSave(editor.document as never).catch(console.error);
  };

  useEffect(() => {
    known.current ??= snapshot(editor);
    if (!remote) return;
    applyingRemote.current = true;
    try {
      known.current = applyRemoteUpdate(editor, remote.update, known.current);
    } finally {
      applyingRemote.current = false;
    }
    spell.current?.changed();
    setRemoteTitle(remote.update.title);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remote?.seq]);

  // The native screen calls flush() before it leaves; pagehide covers the app going away.
  useDOMImperativeHandle(ref as Ref<PageEditorRef>, () => ({ flush }), []);
  useEffect(() => {
    addEventListener("pagehide", flush);
    return () => removeEventListener("pagehide", flush);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Screenplays: an empty document starts as a scene heading; Enter after a line starts the
  // element that usually follows; the bar above the keyboard changes the current line's element.
  const [element, setElement] = useState<string>();
  useEffect(() => {
    if (!script || !editable) return;
    const doc = editor.document;
    const first = doc[0];
    if (doc.length === 1 && first?.type === "paragraph" && Array.isArray(first.content) && !first.content.length)
      editor.updateBlock(first, { type: "script", props: { element: "scene" } } as never);
    const sync = () => {
      try {
        const b = editor.getTextCursorPosition().block;
        setElement((b.type as string) === "script" ? String((b.props as { element?: string }).element) : undefined);
      } catch {
        setElement(undefined);
      }
    };
    const offSel = editor.onSelectionChange(sync);
    const dom = editor.domElement;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.shiftKey) return;
      const b = editor.getTextCursorPosition().block;
      if ((b.type as string) !== "script") return;
      const from = String((b.props as { element?: string }).element ?? "action") as keyof typeof SCRIPT_NEXT;
      setTimeout(() => {
        const now = editor.getTextCursorPosition().block;
        if (now.id !== b.id && ((now.type as string) === "script" || now.type === "paragraph"))
          editor.updateBlock(now, { type: "script", props: { element: SCRIPT_NEXT[from] } } as never);
        sync();
      }, 0);
    };
    dom?.addEventListener("keydown", onKey, true);
    return () => {
      offSel?.();
      dom?.removeEventListener("keydown", onKey, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script, editable]);
  const setScriptElement = (next: string) => {
    const b = editor.getTextCursorPosition().block;
    editor.updateBlock(b, { type: "script", props: { element: next } } as never);
    setElement(next);
    editor.focus();
  };

  /** Tapping empty space puts the caret at the end, adding a line if the last one has text. */
  const focusEnd = () => {
    const blocks = editor.document;
    const last = blocks[blocks.length - 1];
    const empty = last && last.type === "paragraph" && Array.isArray(last.content) && last.content.length === 0 && last.children.length === 0;
    const target = last && !empty ? editor.insertBlocks([{ type: "paragraph" }], last, "after")[0]?.id : last?.id;
    if (target) editor.setTextCursorPosition(target, "end");
    editor.focus();
  };

  // On :root rather than the page: BlockNote draws its menus and toolbars in a separate layer.
  const vars = {
    "--bg": colors.bg,
    "--surface": colors.surface,
    "--text": colors.text,
    "--muted": colors.muted,
    "--faint": colors.faint,
    "--hover": colors.hover,
    "--active": colors.active,
    "--border": colors.border,
    "--accent": colors.accent,
    "--accent-soft": colors.accentSoft,
    "--accent-text": colors.accentText,
    "--selection": colors.selection,
    "--shadow": colors.shadow,
    "--danger": colors.danger,
  };
  const rootVars = `:root{${Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(";")}}`;

  return (
    <div
      className="page"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget && editable) {
          e.preventDefault();
          focusEnd();
        }
      }}
    >
      <style>{rootVars + css}</style>
      <button className="icon-tile" onClick={() => editable && onIconPress()} aria-label="Change icon">
        <span dangerouslySetInnerHTML={svg(icon?.name ?? "file-text", 28, icon?.color ?? colors.muted)} />
      </button>
      <Title initial={title} remote={remoteTitle} readOnly={!editable} onRename={onRename} onEnter={() => editor.focus()} />
      <div className="editor-wrap" onClick={(e) => setMisspelling(spell.current?.at(e.clientX, e.clientY))}>
      <BlockNoteView
        editor={editor}
        editable={editable}
        theme={dark ? "dark" : "light"}
        slashMenu={false}
        emojiPicker={false}
        onChange={() => {
          if (applyingRemote.current) return;
          spell.current?.changed();
          dirty.current = true;
          clearTimeout(timer.current);
          timer.current = setTimeout(flush, SAVE_DELAY);
        }}
      >
        <SuggestionMenuController<(query: string) => Promise<SlashItem[]>>
          triggerCharacter="/"
          getItems={async (query) => filterSlashItems(slashItems(editor), query)}
          suggestionMenuComponent={SlashMenu}
          onItemClick={(item) => item.onItemClick()}
        />
      </BlockNoteView>
      </div>
      <div
        className="filler"
        onPointerDown={(e) => {
          e.preventDefault();
          focusEnd();
        }}
      />
      {script && element ? (
        <div className="script-bar">
          {SCRIPT_ELEMENTS.map((e) => (
            <button
              key={e}
              className={e === element ? "on" : ""}
              // On touchend: a tap that hides the keyboard can otherwise be swallowed (see SlashMenu).
              onTouchEnd={(ev) => {
                ev.preventDefault();
                setScriptElement(e);
              }}
              onClick={() => setScriptElement(e)}
            >
              {SCRIPT_LABEL[e] === "Parenthetical" ? "Paren" : SCRIPT_LABEL[e].replace(" heading", "")}
            </button>
          ))}
        </div>
      ) : null}
      {misspelling && (
        <SpellPopup
          misspelling={misspelling}
          suggest={onSuggest}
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
  );
}

/** Corrections for a tapped misspelled word, floating next to it. Taps act on touchend (see SlashMenu). */
function SpellPopup(props: { misspelling: Misspelling; suggest: (w: string) => Promise<string[]>; onPick: (t: string) => void; onAdd: () => void; onClose: () => void }) {
  const { misspelling, suggest, onPick, onAdd, onClose } = props;
  const [items, setItems] = useState<string[]>();
  const box = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState<number>();
  const { word, rect } = misspelling;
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
  useEffect(() => {
    const h = box.current?.offsetHeight ?? 0;
    setTop(rect.top - h - 10 > 8 ? rect.top - h - 10 + scrollY : rect.bottom + 10 + scrollY);
  }, [rect, items]);
  useEffect(() => {
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [onClose]);
  const tap = (fn: () => void) => ({
    onTouchEnd: (e: React.TouchEvent) => {
      e.preventDefault();
      fn();
    },
    onClick: fn,
  });
  return (
    <div ref={box} className="spell" style={{ top: top ?? -9999 }} onPointerDown={(e) => e.preventDefault()}>
      <div className="spell-row">
        {!items && <span className="spell-note">Looking…</span>}
        {items?.length === 0 && <span className="spell-note">No suggestions</span>}
        {items?.map((s) => (
          <button key={s} className="spell-chip" {...tap(() => onPick(s))}>
            {s}
          </button>
        ))}
      </div>
      <button className="spell-add" {...tap(onAdd)}>
        <span dangerouslySetInnerHTML={svg("book-a", 16)} /> Add “{word}” to dictionary
      </button>
    </div>
  );
}

function SlashMenu({ items, selectedIndex, onItemClick }: SuggestionMenuProps<SlashItem>) {
  const list = useRef<HTMLDivElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    list.current?.querySelector(`[data-index="${selectedIndex}"]`)?.scrollIntoView({ block: "nearest" });
  }, [selectedIndex]);
  if (!items.length) return <div className="slash empty">Nothing matches</div>;
  // A tap on anything that isn't text makes Android hide the keyboard, and the jump that follows
  // can swallow the tap. So taps are handled on touchend with the default cancelled: the editor
  // keeps focus and the keyboard stays up. A finger that moved was scrolling the list instead.
  const tapped = (e: React.TouchEvent, item: SlashItem) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    const start = touch.current;
    if (t && start && Math.hypot(t.clientX - start.x, t.clientY - start.y) < 10) onItemClick?.(item);
  };
  let group = "";
  return (
    <div
      ref={list}
      className="slash"
      onPointerDown={(e) => e.preventDefault()}
      onTouchStart={(e) => {
        const t = e.touches[0];
        touch.current = t ? { x: t.clientX, y: t.clientY } : null;
      }}
    >
      {items.map((item, i) => {
        const header = item.group !== group ? item.group : null;
        group = item.group;
        return (
          <div key={item.key}>
            {header && <div className="slash-group">{header}</div>}
            <button
              data-index={i}
              className={i === selectedIndex ? "slash-item selected" : "slash-item"}
              onTouchEnd={(e) => tapped(e, item)}
              onClick={() => onItemClick?.(item)}
            >
              <span className="slash-icon" dangerouslySetInnerHTML={svg(item.icon, 18)} />
              <span className="slash-text">
                <span className="slash-title">{item.title}</span>
                <span className="slash-sub">{item.subtext}</span>
              </span>
              {item.shortcut && <span className="slash-key">{item.shortcut}</span>}
            </button>
          </div>
        );
      })}
    </div>
  );
}

interface TitleProps {
  initial: string;
  /** A rename from another device. */
  remote: string | undefined;
  readOnly: boolean;
  onRename: (t: string) => Promise<void>;
  onEnter: () => void;
}

function Title({ initial, remote, readOnly, onRename, onEnter }: TitleProps) {
  const [value, setValue] = useState(initial);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (remote !== undefined && document.activeElement !== ref.current) setValue(remote === "Untitled" ? "" : remote);
  }, [remote]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      rows={1}
      value={value}
      readOnly={readOnly}
      placeholder="Untitled"
      className="title"
      onChange={(e) => {
        const next = e.target.value.replace(/\n/g, "");
        setValue(next);
        clearTimeout(timer.current);
        timer.current = setTimeout(() => onRename(next).catch(console.error), 300);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          onEnter();
        }
      }}
    />
  );
}

// BlockNote positions its menus for a page that shrinks when the keyboard opens.
if (typeof document !== "undefined") {
  const viewport = document.querySelector('meta[name="viewport"]');
  const content = viewport?.getAttribute("content") ?? "";
  if (viewport && !content.includes("interactive-widget")) viewport.setAttribute("content", `${content}, interactive-widget=resizes-content`);
}

// Body text uses the phone's own font, like the native screens; titles and headings use Fraunces.
const css = EDITOR_FONT_CSS + `
  html, body { margin: 0; background: var(--bg); -webkit-tap-highlight-color: transparent; }
  *, *:focus, *:focus-visible { outline: none !important; }
  ::selection { background: var(--selection); }
  .page { min-height: 100vh; padding: 6px 0 0; background: transparent; color: var(--text); font-family: system-ui, Roboto, sans-serif; }
  .icon-tile { display: grid; place-items: center; width: 56px; height: 56px; margin: 8px 0 14px 22px; border: 0; border-radius: 18px; background: var(--hover); }
  .title { box-sizing: border-box; display: block; width: 100%; padding: 0 22px; margin: 0 0 14px; border: 0; resize: none; overflow: hidden;
    background: transparent; color: inherit; font: 600 32px/1.18 "Fraunces Variable", Georgia, serif; letter-spacing: -0.01em; font-variation-settings: "SOFT" 60; }
  .title::placeholder { color: var(--faint); }
  .filler { min-height: 45vh; }

  .bn-root.bn-root {
    --bn-colors-editor-background: transparent; --bn-colors-editor-text: var(--text);
    --bn-colors-menu-background: var(--surface); --bn-colors-menu-text: var(--text);
    --bn-colors-tooltip-background: var(--surface); --bn-colors-tooltip-text: var(--text);
    --bn-colors-hovered-background: var(--hover); --bn-colors-hovered-text: var(--text);
    --bn-colors-selected-background: var(--accent-soft); --bn-colors-selected-text: var(--text);
    --bn-colors-disabled-background: var(--hover); --bn-colors-disabled-text: var(--faint);
    --bn-colors-shadow: var(--shadow); --bn-colors-border: transparent; --bn-colors-side-menu: var(--faint);
    --bn-border-radius: 12px; --mantine-color-default-border: transparent; --bn-font-family: system-ui, Roboto, sans-serif;
  }
  .bn-container .bn-editor { padding-inline: 22px; background: transparent; font-size: 16.5px; line-height: 1.65; }
  /* Let long links shrink with their block, including quotes and toggle titles. */
  .bn-editor .bn-inline-content { overflow-wrap: anywhere; }
  .bn-container [data-is-empty-and-focused] .bn-inline-content::before { color: var(--faint); }
  .bn-block-content[data-content-type="heading"] h1, .bn-block-content[data-content-type="heading"] h2, .bn-block-content[data-content-type="heading"] h3 {
    font-family: "Fraunces Variable", Georgia, serif; font-weight: 600; font-variation-settings: "SOFT" 60; }
  .bn-block-content[data-content-type="quote"] blockquote { border-left: 3px solid var(--accent-soft); color: var(--muted); font-style: italic; }
  .bn-block-content[data-content-type="codeBlock"] { background: var(--hover); border-radius: 12px; }
  .bn-block-content[data-content-type="checkListItem"] input[type="checkbox"] { accent-color: var(--accent); }
  .bn-block-content[data-content-type="checkListItem"][data-checked="true"] .bn-inline-content { color: var(--faint); }
  .bn-root .mantine-Menu-dropdown, .bn-root .bn-toolbar, .bn-root .mantine-Popover-dropdown { border: none !important; box-shadow: 0 18px 40px -18px var(--shadow) !important;
    -webkit-backdrop-filter: blur(24px) saturate(1.3); backdrop-filter: blur(24px) saturate(1.3); }
  /* The formatting bar docked above the keyboard: full width, lifted by a soft shadow. */
  .bn-root .bn-mobile-formatting-toolbar .bn-toolbar { width: 100%; padding: 4px 8px; gap: 2px; border-radius: 0;
    box-shadow: 0 -14px 30px -20px var(--shadow) !important; }
  .bn-root .bn-mobile-formatting-toolbar .bn-toolbar button { border-radius: 10px; color: var(--muted); }
  .bn-root .bn-mobile-formatting-toolbar .bn-toolbar button[data-selected="true"] { color: var(--text); background: var(--hover); }
  body:has(.slash) .bn-mobile-formatting-toolbar { display: none; }

  .lumen-script { position: relative; width: 100%; font-family: "Courier Prime", "Courier New", Courier, monospace; font-size: 15px; line-height: 1.5; }
  .lumen-script[data-element="scene"] { margin-top: 1em; text-transform: uppercase; font-weight: 700; }
  .lumen-script[data-element="action"] { margin-top: .5em; }
  .lumen-script[data-element="character"] { margin-top: .7em; padding-left: 30%; text-transform: uppercase; }
  .lumen-script[data-element="parenthetical"] { padding-left: 22%; padding-right: 14%; }
  .lumen-script[data-element="parenthetical"] .lumen-script-content::before { content: "("; color: var(--faint); }
  .lumen-script[data-element="parenthetical"] .lumen-script-content::after { content: ")"; color: var(--faint); }
  .lumen-script[data-element="dialogue"] { padding-left: 12%; padding-right: 8%; }
  .lumen-script[data-element="transition"] { margin-top: .7em; text-align: right; text-transform: uppercase; }
  .lumen-comment { background: color-mix(in srgb, #f5c542 28%, transparent); border-radius: 3px; }
  .lumen-footnote { text-decoration: underline dotted var(--accent); text-underline-offset: 3px; }
  .lumen-footnote::after { content: "•"; color: var(--accent); font-size: .7em; vertical-align: super; }
  .script-bar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 30; display: flex; gap: 6px; overflow-x: auto; padding: 8px 10px; background: var(--surface);
    -webkit-backdrop-filter: blur(20px); backdrop-filter: blur(20px); box-shadow: 0 -10px 30px -18px var(--shadow); }
  .script-bar button { flex: none; border: 0; border-radius: 12px; padding: 8px 12px; background: var(--hover); color: var(--text); font: 13px system-ui, Roboto, sans-serif; }
  .script-bar button.on { background: var(--accent); color: var(--accent-text); }

  .bn-editor table { border-collapse: separate; border-spacing: 2px; }
  .bn-editor table td, .bn-editor table th { border: 0 !important; background: var(--hover); padding: 6px 8px; border-radius: 6px; }
  .bn-editor table tr:first-child td, .bn-editor table th { background: var(--active); font-weight: 600; }
  .bn-block-content[data-content-type="pageBreak"] { height: 24px; display: grid; place-items: center; }
  .bn-block-content[data-content-type="pageBreak"] > * { display: none; }
  .bn-block-content[data-content-type="pageBreak"]::after { content: "Page break"; font: 10px system-ui, Roboto, sans-serif; letter-spacing: .12em; text-transform: uppercase;
    color: var(--faint); background: var(--hover); padding: 2px 10px; border-radius: 99px; }
  .lumen-toc { display: flex; flex-direction: column; gap: 2px; width: 100%; padding: 12px 14px; border-radius: 14px; background: var(--hover); }
  .lumen-toc-title { font: 600 11px system-ui, Roboto, sans-serif; letter-spacing: .14em; text-transform: uppercase; color: var(--faint); margin-bottom: 4px; }
  .lumen-toc-empty { font-size: 13px; color: var(--faint); }
  .lumen-toc-item { color: var(--text); text-decoration: none; padding: 2px 4px; }
  .lumen-toc-item.level-2 { padding-left: 18px; }
  .lumen-toc-item.level-3 { padding-left: 32px; color: var(--muted); }
  .lumen-cite { color: var(--accent); background: color-mix(in srgb, var(--accent) 10%, transparent); border-radius: 4px; padding: 0 2px; }

  .lumen-callout { display: flex; gap: 10px; align-items: flex-start; width: 100%; padding: 12px 14px 12px 10px; border-radius: 14px; background: var(--accent-soft); }
  .lumen-callout-icon { flex: none; display: grid; place-items: center; width: 28px; height: 28px; border: 0; border-radius: 9px; background: transparent; color: var(--accent); }
  .lumen-callout-content { flex: 1; min-width: 0; }

  .slash { width: min(330px, 88vw); max-height: min(380px, 50vh); overflow-y: auto; padding: 6px; border-radius: 18px; background: var(--surface);
    -webkit-backdrop-filter: blur(24px) saturate(1.3); backdrop-filter: blur(24px) saturate(1.3);
    color: var(--text); box-shadow: 0 24px 60px -18px var(--shadow), 0 4px 14px -6px var(--shadow); font-family: system-ui, Roboto, sans-serif; }
  .slash.empty { padding: 12px 16px; font-size: 13px; color: var(--muted); }
  .slash-group { padding: 10px 10px 4px; font-size: 11px; font-weight: 600; letter-spacing: 0.12em; text-transform: uppercase; color: var(--faint); }
  .slash-item { display: flex; align-items: center; gap: 12px; width: 100%; padding: 6px 8px; border: 0; border-radius: 12px; background: transparent; color: inherit; text-align: left; font: inherit; }
  .slash-item.selected { background: var(--hover); }
  .slash-icon { display: grid; place-items: center; flex: none; width: 36px; height: 36px; border-radius: 10px; background: var(--hover); color: var(--muted); }
  .slash-item.selected .slash-icon { background: var(--accent); color: var(--accent-text); }
  .slash-text { flex: 1; min-width: 0; }
  .slash-title { display: block; font-size: 14px; }
  .slash-sub { display: block; font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .slash-key { font: 11px ui-monospace, monospace; color: var(--faint); }
  ::highlight(lumen-misspelled) { text-decoration: underline wavy var(--danger); text-decoration-thickness: 1.5px; text-underline-offset: 3px; }
  .spell { position: absolute; left: 12px; right: 12px; z-index: 30; padding: 8px; border-radius: 18px; background: var(--surface);
    -webkit-backdrop-filter: blur(24px) saturate(1.3); backdrop-filter: blur(24px) saturate(1.3);
    color: var(--text); box-shadow: 0 24px 60px -18px var(--shadow), 0 4px 14px -6px var(--shadow); font-family: system-ui, Roboto, sans-serif; }
  .spell-row { display: flex; flex-wrap: wrap; gap: 6px; padding: 2px 2px 6px; }
  .spell-note { padding: 6px 8px; font-size: 13px; color: var(--muted); }
  .spell-chip { padding: 8px 14px; border: 0; border-radius: 12px; background: var(--hover); color: var(--text); font: 600 14.5px system-ui, Roboto, sans-serif; }
  .spell-add { display: flex; align-items: center; gap: 10px; width: 100%; padding: 10px; border: 0; border-radius: 12px; background: transparent; color: var(--muted); font: 14px system-ui, Roboto, sans-serif; text-align: left; }
`;
