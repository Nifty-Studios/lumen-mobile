// Turning a Word, ePub or PDF file into editor blocks, in a reader webview (DOM components only).
// A copy of the desktop's (desktop/src/lib/openFile.ts: shrinkImage, withIds, fullBlocks,
// docxToBlocks, epubToBlocks): copy again when those change.

import { BlockNoteEditor, type Block as EditorBlock, type PartialBlock } from "@blocknote/core";
import { lumenSchema } from "@lumen/shared/editor/blocknote";
import { uuidv7 } from "@lumen/shared";

const MAX_IMAGE_SIDE = 1800;
async function shrinkImage(contentType: string, base64: string): Promise<string> {
  const src = `data:${contentType};base64,${base64}`;
  if (base64.length < 1_200_000) return src;
  const img = new Image();
  img.src = src;
  await img.decode().catch(() => {});
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.85);
}

/** Every block (and child) gets an id, so saving can create them. */
export function withIds(blocks: PartialBlock[]): EditorBlock[] {
  return blocks.map((b) => ({ ...b, id: b.id ?? uuidv7(), children: withIds((b.children ?? []) as PartialBlock[]) })) as unknown as EditorBlock[];
}

let filler: BlockNoteEditor<any, any, any> | undefined;
/**
 * Partial blocks (as the PDF converter makes them) made whole: every prop, style and table cell
 * filled in by Lumen's schema, ready to save. A headless editor, kept for the next time.
 */
export function fullBlocks(blocks: PartialBlock[]): EditorBlock[] {
  filler ??= BlockNoteEditor.create({ schema: lumenSchema });
  filler.replaceBlocks(filler.document, blocks.length ? (blocks as never) : [{ type: "paragraph" }]);
  return withIds(filler.document as PartialBlock[]);
}

/** A Word document's content as editor blocks. */
export async function docxToBlocks(bytes: Uint8Array): Promise<{ blocks: EditorBlock[]; warnings: string[] }> {
  const mammoth = (await import("mammoth")).default;
  const result = await mammoth.convertToHtml(
    { arrayBuffer: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer },
    {
      convertImage: mammoth.images.imgElement(async (image) => ({ src: await shrinkImage(image.contentType, await image.readAsBase64String()) })),
      styleMap: ["p[style-name='Title'] => h1:fresh", "p[style-name='Subtitle'] => h2:fresh", "p[style-name='Quote'] => blockquote:fresh", "p[style-name='Intense Quote'] => blockquote:fresh"],
    },
  );
  // A headless editor only to read the HTML with Lumen's schema.
  const editor = BlockNoteEditor.create({ schema: lumenSchema });
  const blocks = await editor.tryParseHTMLToBlocks(result.value);
  return { blocks: withIds(blocks as PartialBlock[]), warnings: result.messages.filter((m) => m.type === "warning").map((m) => m.message) };
}

const IMAGE_TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };

function toBase64(bytes: Uint8Array) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** A path inside the book, from a link written relative to `from` (a file in the book). */
const resolveIn = (from: string, href: string) => decodeURIComponent(new URL(href, `https://book/${from}`).pathname.slice(1));

/** An ePub book's chapters as editor blocks, with its title and author. */
export async function epubToBlocks(bytes: Uint8Array): Promise<{ title: string; author: string; blocks: EditorBlock[] }> {
  const { unzipSync, strFromU8 } = await import("fflate");
  const files = unzipSync(bytes);
  const read = (path: string) => (files[path] ? strFromU8(files[path]!) : null);
  const parse = (text: string, type: DOMParserSupportedType) => new DOMParser().parseFromString(text, type);

  const container = read("META-INF/container.xml");
  const opfPath = container && parse(container, "application/xml").querySelector("rootfile")?.getAttribute("full-path");
  const opfText = opfPath && read(opfPath);
  if (!opfPath || !opfText) throw new Error("This ePub has no table of contents Lumen can read.");
  const opf = parse(opfText, "application/xml");
  const meta = (name: string) => opf.getElementsByTagNameNS("*", name)[0]?.textContent?.trim() ?? "";

  const manifest = new Map<string, { path: string; type: string }>();
  for (const item of Array.from(opf.getElementsByTagNameNS("*", "item")))
    manifest.set(item.getAttribute("id") ?? "", { path: resolveIn(opfPath, item.getAttribute("href") ?? ""), type: item.getAttribute("media-type") ?? "" });
  const chapters = Array.from(opf.getElementsByTagNameNS("*", "itemref"))
    .map((ref) => manifest.get(ref.getAttribute("idref") ?? ""))
    .filter((c): c is { path: string; type: string } => !!c && /html/.test(c.type));

  const images = new Map<string, Promise<string>>();
  const image = (path: string) => {
    let src = images.get(path);
    if (!src) {
      const data = files[path];
      const type = IMAGE_TYPES[path.split(".").pop()?.toLowerCase() ?? ""] ?? "image/jpeg";
      src = data ? shrinkImage(type, toBase64(data)) : Promise.resolve("");
      images.set(path, src);
    }
    return src;
  };

  const parts: string[] = [];
  for (const chapter of chapters) {
    const text = read(chapter.path);
    if (!text) continue;
    let doc = parse(text, "application/xhtml+xml");
    if (doc.querySelector("parsererror")) doc = parse(text, "text/html");
    const body = doc.body ?? doc.getElementsByTagName("body")[0];
    if (!body) continue;
    body.querySelectorAll("script, style, link, nav[*|type='toc']").forEach((n) => n.remove());
    // Cover pages often draw their picture as <svg><image href>: make it a plain <img>.
    for (const svg of Array.from(body.querySelectorAll("svg"))) {
      const href = svg.querySelector("image")?.getAttribute("href") ?? svg.querySelector("image")?.getAttributeNS("http://www.w3.org/1999/xlink", "href");
      if (!href) continue;
      const img = doc.createElement("img");
      img.setAttribute("src", href);
      svg.replaceWith(img);
    }
    for (const img of Array.from(body.querySelectorAll("img"))) {
      const src = img.getAttribute("src");
      if (!src || src.startsWith("data:")) continue;
      const data = await image(resolveIn(chapter.path, src));
      if (data) img.setAttribute("src", data);
      else img.remove();
    }
    // Links between chapters can't be followed inside one page.
    for (const a of Array.from(body.querySelectorAll("a[href]"))) if (!/^https?:/.test(a.getAttribute("href") ?? "")) a.removeAttribute("href");
    parts.push(body.innerHTML);
  }
  if (!parts.length) throw new Error("This ePub has no chapters Lumen can read.");

  const editor = BlockNoteEditor.create({ schema: lumenSchema });
  const blocks = await editor.tryParseHTMLToBlocks(parts.join("\n"));
  return { title: meta("title"), author: meta("creator"), blocks: withIds(blocks as PartialBlock[]) };
}
