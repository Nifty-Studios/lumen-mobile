// Push from Lumen's server (FCM): a share or a friend request reaches the phone while Lumen is
// closed, within seconds, instead of at the next background check (~15 minutes). Android
// shows the pushed notification itself; tapping it opens Lumen like any other.
//
// Only in builds made with a google-services.json (app.config.ts sets `extra.push`): without
// one, Android has no Firebase to hand out a token, and the background check carries on alone.

import { Platform } from "react-native";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { lumen } from "../db/lumen";
import type { NotificationData } from "./system-notifications";

export const pushAvailable = Platform.OS === "android" && !!(Constants.expoConfig?.extra as { push?: boolean } | undefined)?.push;

let listening = false;

/** Hands Android's push token to the account (after notification permission is settled). */
export async function startPush() {
  if (!pushAvailable) return;
  try {
    const token = await Notifications.getDevicePushTokenAsync();
    if (typeof token.data === "string") await lumen.push.register(token.data, "android");
  } catch (e) {
    console.warn("push token", e);
  }
  if (listening) return;
  listening = true;
  Notifications.addPushTokenListener((t) => {
    if (typeof t.data === "string") void lumen.push.register(t.data, "android");
  });
}

/** What a notification is about: Lumen's own carry it in `data`, pushed ones in the FCM message. */
export function notificationData(n: Notifications.Notification): NotificationData | undefined {
  const own = n.request.content.data as Record<string, unknown> | null | undefined;
  if (own && typeof own.kind === "string") return own as NotificationData;
  const remote = (n.request.trigger as { remoteMessage?: { data?: Record<string, string> } } | null)?.remoteMessage?.data;
  return remote?.kind ? (remote as unknown as NotificationData) : undefined;
}
