// What Android knows about a file another app hands Lumen (a content:// link carries no name of
// its own). Android only; elsewhere, and in builds without the module, it answers null.

import { requireOptionalNativeModule } from "expo-modules-core";

const native = requireOptionalNativeModule<{ displayName(uri: string): string | null }>("LumenFiles");

/** The file's name as the app that shared it shows it ("River Story.pdf"), or null. */
export function displayName(uri: string): string | null {
  try {
    return native?.displayName(uri) ?? null;
  } catch {
    return null;
  }
}
