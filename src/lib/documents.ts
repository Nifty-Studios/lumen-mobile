// Files opened on the phone (PDF, Word, ePub), the reading library and documents, as on the
// desktop (desktop/src/lib/openFile.ts, documents.ts):
// - read: the page goes to the reading library (`format.library`), shown in Reading, not in the
//   page list; in the Lumen look its words are lifted off the page (reader/convert), in the
//   original look a PDF keeps its own pages;
// - edit: the words become a document (`format.document`), in Documents, on white paper;
// - markup: a PDF kept as its pages, as a document (marked up on a computer).
// The original file is always kept with the page (synced through Lumen's file storage).

import { displayName } from "../../modules/lumen-files";
import { Alert } from "react-native";
import { router } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { richText, titleFromFileName } from "@lumen/shared";
import type { Block, Space } from "@lumen/shared/schema/client";
import type { PartialBlock } from "@blocknote/core";
import { lumen } from "../db/lumen";

export type OpenIntent = "read" | "edit" | "markup";
export type Look = "lumen" | "paper";

export interface PickedFile {
  name: string;
  uri: string;
  type: string;
}

/** The desktop's DEFAULT_LAYOUT (compile/index.ts) without the title on the page. */
const LAYOUT = { size: "a4", margins: { top: 1, right: 1, bottom: 1, left: 1 }, header: "", footer: "", pageNumbers: true, lineHeight: 1.15, font: "Default", fontSize: 12, showTitle: false };

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  epub: "application/epub+zip",
};
export const extOf = (name: string) => name.split(".").pop()?.toLowerCase() ?? "";
export const kindOf = (name: string): "PDF" | "book" | "document" => (extOf(name) === "pdf" ? "PDF" : extOf(name) === "epub" ? "book" : "document");

/** The file waiting on the open screen (too big to pass in a route). */
let pending: PickedFile | null = null;
export const takePending = () => pending;

/** A file another app opened with Lumen (+native-intent.tsx): kept for the open screen. False when
 * it isn't one Lumen opens. Content addresses rarely carry the file's name: the last part of the
 * address is used when it has a known ending, else a name from the file's type. */
export function receiveFile(uri: string): boolean {
  let type = "";
  try {
    type = (new File(uri) as unknown as { type?: string | null }).type ?? "";
  } catch {
    // No type: the name decides.
  }
  // A content:// link has no name in it: ask Android for the one the sharing app shows.
  const tail = displayName(uri) ?? decodeURIComponent(uri.split("?")[0]!).split(/[/:]/).pop() ?? "";
  const byType = Object.keys(TYPES).find((k) => TYPES[k] === type);
  const ext = TYPES[extOf(tail)] ? extOf(tail) : byType;
  if (!ext) return false;
  const name = extOf(tail) === ext ? tail : `${ext === "epub" ? "Book" : "Document"}.${ext}`;
  pending = { name, uri, type: TYPES[ext]! };
  return true;
}

/** Picks a PDF, Word or ePub file; null if cancelled. Throws for files Lumen can't open. */
export async function pickDocument(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: [...Object.values(TYPES), "application/msword", "application/octet-stream"], copyToCacheDirectory: true });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const ext = extOf(asset.name);
  if (ext === "doc") throw new Error("Old .doc files can't be opened. Save it as .docx in Word first.");
  if (!TYPES[ext]) throw new Error("Lumen opens Word (.docx), PDF and ePub files.");
  pending = { name: asset.name, uri: asset.uri, type: TYPES[ext]! };
  return pending;
}

/** Picks a file, then asks what to do with it (app/open.tsx); `intent` skips that question. */
export async function openToRead(intent?: "read" | "edit") {
  try {
    if (await pickDocument()) router.push({ pathname: "/open", params: intent ? { intent } : {} });
  } catch (e) {
    Alert.alert("Can't open that file", e instanceof Error ? e.message : String(e));
  }
}

export const fileBase64 = (file: PickedFile) => new File(file.uri).base64();

export function bytesToBase64(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

async function newPage(title: string, format: Record<string, unknown>) {
  const space = await lumen.getSpace();
  if (!space) throw new Error("There's no workspace on this phone yet.");
  const id = await lumen.createPage(space, null);
  await lumen.store.write([
    {
      table: "block",
      id,
      changes: [{ path: ["properties"], value: { title: richText(title) } }, ...Object.entries(format).map(([k, v]) => ({ path: ["format", k], value: v as never }))],
    },
  ]);
  return { id, space };
}

async function saveBlocks(id: string, blocks: PartialBlock[]) {
  const session = await lumen.openPage(id);
  try {
    await session.save(blocks as never);
  } finally {
    session.close();
  }
}

const ICONS: Record<string, unknown> = {
  pdf: { type: "icon", name: "file-text", color: "red" },
  docx: { type: "icon", name: "file-text", color: "blue" },
  epub: { type: "icon", name: "book-open", color: "purple" },
};

/**
 * Saves an opened file as a page. `converted` holds its words (null when a PDF keeps only its
 * pages: the original look, marking up, or no text in it). Returns the page id.
 */
export async function saveOpened(file: PickedFile, intent: OpenIntent, look: Look, converted: { title: string; author: string; blocks: PartialBlock[] } | null): Promise<string> {
  const ext = extOf(file.name);
  const isPdf = ext === "pdf";
  const words = converted?.blocks.length ? converted : null;
  const asText = intent === "edit" || !isPdf || !!words;
  const format: Record<string, unknown> = {
    ...(intent === "read" ? { library: true } : { document: true }),
    icon: ICONS[ext],
    reading: intent === "read" && look === "lumen" && (words || !isPdf) ? "theme" : "paper",
  };
  if (asText && (!isPdf || words)) format.layout = LAYOUT;
  if (ext === "epub" && converted?.author) format.book = { author: converted.author };
  // A book's own title when the ePub has one; otherwise a tidy version of the file's name.
  const raw = file.name.replace(/\.[^.]+$/, "");
  const { id, space } = await newPage(converted?.title && converted.title !== raw ? converted.title : titleFromFileName(file.name), format);
  const data = await new File(file.uri).bytes();
  const ref = await lumen.files.add({ spaceId: space.id, blockId: id, name: file.name, type: file.type, data });
  // A PDF that's read or marked up keeps showing its own pages; one turned into a document keeps it as the source.
  const keepPages = isPdf && intent !== "edit";
  await lumen.store.write([{ table: "block", id, changes: [{ path: ["format", keepPages ? "pdf" : "source"], value: keepPages ? { ...ref, mode: "view" } : { ...ref } }] }]);
  if (words) {
    await saveBlocks(id, words.blocks);
    if (isPdf) await lumen.store.write([{ table: "block", id, changes: [{ path: ["format", "converted"], value: { at: Date.now(), from: "pdf" } }] }]);
  }
  return id;
}

/** Pages of a workspace with a format flag, newest first. */
async function pagesWith(flag: "library" | "document"): Promise<Block[]> {
  const space = await lumen.getSpace();
  if (!space) return [];
  const out: Block[] = [];
  for (const id of space.pages) {
    const b = await lumen.getBlock(id);
    if (b?.alive && b.format[flag]) out.push(b);
  }
  return out;
}
export const listLibrary = async () => (await pagesWith("library")).sort((a, b) => b.created_time - a.created_time);
export const listDocuments = async () => (await pagesWith("document")).sort((a, b) => b.last_edited_time - a.last_edited_time);

/** A blank document. */
export async function createDocument(): Promise<string> {
  const { id } = await newPage("Untitled document", { document: true, layout: LAYOUT, reading: "paper", icon: { type: "icon", name: "file-text", color: "blue" } });
  return id;
}

/** What a page was opened from, for icons and the reading list (as the desktop's documentKind). */
export function documentKind(format: Record<string, unknown>): "pdf" | "docx" | "epub" | "page" {
  if (format.pdf) return "pdf";
  const src = format.source as { name?: string } | undefined;
  if (src?.name && /\.epub$/i.test(src.name)) return "epub";
  if (src?.name && /\.docx$/i.test(src.name)) return "docx";
  return "page";
}

export type { Space };

/** A PDF kept as its pages, turned into a document you can edit (the PDF stays as its source). */
export async function makeEditable(id: string, blocks: PartialBlock[]) {
  const page = await lumen.getBlock(id);
  if (!page) return;
  const ref = page.format.pdf as Record<string, unknown> | undefined;
  await saveBlocks(id, blocks);
  await lumen.store.write([
    {
      table: "block",
      id,
      changes: [
        { path: ["format", "pdf"], value: null as never },
        ...(ref ? [{ path: ["format", "source"], value: { ...ref, mode: undefined } as never }] : []),
        { path: ["format", "converted"], value: { at: Date.now(), from: "pdf" } as never },
        { path: ["format", "document"], value: true as never },
        ...(page.format.layout ? [] : [{ path: ["format", "layout"], value: LAYOUT as never }]),
      ],
    },
  ]);
}

/** Where a document opens: Word-style documents in the document editor, everything else as a page. */
export const pageRoute = (page: { id: string; format: Record<string, unknown> }) => (page.format.document ? `/document/${page.id}` : `/page/${page.id}`);
