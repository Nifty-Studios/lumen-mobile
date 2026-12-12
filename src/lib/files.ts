// Backups leave the phone through the share sheet (Drive, Files, a chat...); imports come in
// through the document picker.

import { File, Paths } from "expo-file-system";
import * as DocumentPicker from "expo-document-picker";
import * as Sharing from "expo-sharing";
import { Platform } from "react-native";

export async function shareBytes(name: string, bytes: Uint8Array) {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  await file.write(bytes);
  await Sharing.shareAsync(file.uri, { mimeType: "application/zip", dialogTitle: "Save your Lumen backup" });
}

export async function pickZip(): Promise<{ name: string; bytes: Uint8Array } | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: ["application/zip", "application/x-zip-compressed", "application/octet-stream"], copyToCacheDirectory: true });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  return { name: asset.name, bytes: await new File(asset.uri).bytes() };
}

/** Apple's type ids for the files Lumen opens elsewhere. */
const UTIS: Record<string, string> = {
  "application/pdf": "com.adobe.pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "org.openxmlformats.wordprocessingml.document",
};

/**
 * Opens one of Lumen's files (an opened PDF or Word document) in an app that can show it,
 * falling back to the share sheet when no app takes it directly.
 */
export async function openInOtherApp(name: string, type: string, bytes: Uint8Array) {
  const file = new File(Paths.cache, name.replace(/[\/:*?"<>|]+/g, "_"));
  if (file.exists) file.delete();
  await file.write(bytes);
  // iPhone: the share sheet is where "Open in…" (Books, Files, Pages, Acrobat) lives.
  if (Platform.OS === "ios") return void (await Sharing.shareAsync(file.uri, { mimeType: type, UTI: UTIS[type], dialogTitle: name }));
  const { getContentUriAsync } = await import("expo-file-system/legacy");
  const IntentLauncher = await import("expo-intent-launcher");
  try {
    const uri = await getContentUriAsync(file.uri);
    await IntentLauncher.startActivityAsync("android.intent.action.VIEW", { data: uri, type, flags: 1 });
  } catch {
    await Sharing.shareAsync(file.uri, { mimeType: type, dialogTitle: name });
  }
}

/** A picture from the phone, as a data URL for a document (null when none was picked). */
export async function pickImageDataUrl(): Promise<string | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: ["image/*"], copyToCacheDirectory: true });
  const asset = result.canceled ? undefined : result.assets[0];
  if (!asset) return null;
  const type = asset.mimeType ?? (/\.png$/i.test(asset.name) ? "image/png" : "image/jpeg");
  return `data:${type};base64,${await new File(asset.uri).base64()}`;
}
