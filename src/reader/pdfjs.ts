// pdf.js in a reader webview (DOM components only), loaded from data URLs the first time a PDF
// is shown or converted. Its worker runs on the page's own thread (`globalThis.pdfjsWorker`):
// a webview can't start a worker from a data URL everywhere, and these are one-off jobs.

import type * as PdfJs from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";

export type PdfDoc = PDFDocumentProxy;

// Metro rewrites import(); this one is left for the webview to do.
const importUrl = new Function("url", "return import(url)") as (url: string) => Promise<unknown>;

let loading: Promise<typeof PdfJs> | undefined;
export function loadPdfJs(): Promise<typeof PdfJs> {
  loading ??= (async () => {
    const { PDFJS_URL, PDFJS_WORKER_URL } = await import("./pdfjsSource");
    (globalThis as { pdfjsWorker?: unknown }).pdfjsWorker = await importUrl(PDFJS_WORKER_URL);
    return (await importUrl(PDFJS_URL)) as typeof PdfJs;
  })();
  loading.catch(() => (loading = undefined));
  return loading;
}

export async function openPdfDoc(bytes: Uint8Array): Promise<PdfDoc> {
  const lib = await loadPdfJs();
  return lib.getDocument({ data: bytes.slice() }).promise;
}
