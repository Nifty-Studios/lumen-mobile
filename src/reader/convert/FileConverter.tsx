"use dom";

// Opening a Word, ePub or PDF file on the phone: the conversion runs in this webview (mammoth,
// fflate, pdf.js and BlockNote need a browser), under the loader that lifts the words off a white
// page. The blocks go back to the native side, which saves them as a page.

import "./lifting.css";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { DOMProps } from "expo/dom";
import type { PartialBlock } from "@blocknote/core";
import { EDITOR_FONT_CSS } from "../../components/editorFonts";
import { LiftingWords } from "./LiftingWords";
import { docxToBlocks, epubToBlocks, fullBlocks } from "./files";
import { pdfToBlocks, type ConvertProgress } from "./pdfConvert";
import { openPdfDoc } from "../pdfjs";

export interface ConvertResult {
  title: string;
  author: string;
  /** Full editor blocks, ready to save (empty when a PDF has no text: scanned pages). */
  blocks: PartialBlock[];
}

export interface FileConverterProps {
  dom?: DOMProps;
  name: string;
  /** The file, base64. */
  data: string;
  title: string;
  colors: { text: string; muted: string; solid: string; accent: string; shadow: string; hover: string; sky: [string, string, string] };
  still: boolean;
  onDone: (result: ConvertResult) => Promise<void>;
  onError: (message: string) => Promise<void>;
}

export default function FileConverter({ name, data, title, colors, still, onDone, onError }: FileConverterProps) {
  const [progress, setProgress] = useState<ConvertProgress>();
  const started = useRef(false);

  // The webview opens while the screen around it is still settling (the header going away), so
  // its size changes in the first moments and a centred loader would jump. It shows once the
  // size has held still, and the work waits for that, so the first frame is already in place.
  const [ready, setReady] = useState(false);
  const settled = useRef<Promise<void>>(null as unknown as Promise<void>);
  if (!settled.current) {
    settled.current = new Promise<void>((resolve) => {
      let t = 0;
      let size = "";
      const check = () => {
        const now = `${window.innerWidth}x${window.innerHeight}`;
        if (now !== size || window.innerHeight < 50) {
          size = now;
          clearTimeout(t);
          t = window.setTimeout(check, 140);
          return;
        }
        removeEventListener("resize", poke);
        resolve();
      };
      const poke = () => {
        clearTimeout(t);
        t = window.setTimeout(check, 140);
      };
      addEventListener("resize", poke);
      poke();
    });
  }
  useEffect(() => {
    void settled.current.then(() => setReady(true));
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void (async () => {
      try {
        // Let the loader settle and draw before the work takes the thread.
        await settled.current;
        await new Promise((r) => setTimeout(r, 80));
        const bytes = Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0));
        const base = name.replace(/\.[^.]+$/, "");
        if (/\.docx$/i.test(name)) {
          const { blocks } = await docxToBlocks(bytes);
          await onDone({ title: base, author: "", blocks: blocks as PartialBlock[] });
        } else if (/\.epub$/i.test(name)) {
          const book = await epubToBlocks(bytes);
          await onDone({ title: book.title || base, author: book.author, blocks: book.blocks as PartialBlock[] });
        } else if (/\.pdf$/i.test(name)) {
          const parts = await pdfToBlocks(await openPdfDoc(bytes), setProgress);
          await onDone({ title: base, author: "", blocks: parts.length ? (fullBlocks(parts) as PartialBlock[]) : [] });
        } else throw new Error("Lumen opens Word (.docx), PDF and ePub files.");
      } catch (e) {
        await onError(e instanceof Error ? e.message : String(e));
      }
    })();
  }, [name, data, onDone, onError]);

  const known = !!progress?.pages;
  const pct = known ? Math.round((progress!.done / progress!.pages) * 100) : 0;
  const vars = {
    "--text": colors.text,
    "--muted": colors.muted,
    "--solid": colors.solid,
    "--accent": colors.accent,
    "--shadow": colors.shadow,
    "--hover": colors.hover,
    "--font-serif": '"Fraunces Variable", Georgia, serif',
  } as CSSProperties;

  return (
    <div style={{ ...vars, position: "fixed", inset: 0, display: "grid", placeItems: "center", color: colors.text, fontFamily: "system-ui, Roboto, sans-serif", textAlign: "center", padding: 24, boxSizing: "border-box", opacity: ready ? 1 : 0, transition: "opacity 220ms ease" }}>
      <style>{`${EDITOR_FONT_CSS} html,body,#root{margin:0;height:100%;background:transparent;overflow:hidden}`}</style>
      <div role="status" aria-live="polite" style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
        <LiftingWords size={210} still={still} />
        <div style={{ marginTop: 14, fontFamily: "var(--font-serif)", fontSize: 22, fontWeight: 600 }}>{title}</div>
        <div style={{ marginTop: 6, minHeight: 20, fontSize: 14, color: colors.muted }}>{known ? `Page ${Math.min(progress!.done + 1, progress!.pages)} of ${progress!.pages}` : name}</div>
        <div className={`lw-bar${known ? "" : " lw-bar-wait"}`} style={{ marginTop: 16, width: 230 }}>
          <span style={{ width: `${pct}%` }} />
        </div>
      </div>
    </div>
  );
}
