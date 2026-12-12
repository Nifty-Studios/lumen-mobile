// A file opened with Lumen from another app (Files, a download, a mail attachment: "Open with"
// Lumen, app.json `intentFilters`) arrives as a content:// or file:// address. Expo Router would
// treat it as a route; here it's kept for the open screen, which asks the usual questions.

import { receiveFile } from "../lib/documents";

export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (/^(content|file):\/\//i.test(path)) return receiveFile(path) ? "/open" : "/";
  } catch {
    return "/";
  }
  return path;
}
