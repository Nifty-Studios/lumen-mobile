// The inbox as React state, and what tapping a notification does.

import { useEffect, useState } from "react";
import { router } from "expo-router";
import type { LumenNotification } from "@lumen/shared";
import { lumen } from "../db/lumen";
import type { NotificationData } from "./system-notifications";

export function useInbox() {
  const [, render] = useState(0);
  useEffect(() => lumen.inbox.onChange(() => render((n) => n + 1)), []);
  return { items: lumen.inbox.items, unread: lumen.inbox.unread() };
}

export function ago(t: number) {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)} d ago`;
  return new Date(t).toLocaleDateString();
}

/** A reading channel (an invite, a friend finishing the book...): its page, else Friends. */
export async function openChannel(id: string | undefined) {
  if (!id) return router.push("/friends");
  if (!lumen.channels.list.some((c) => c.id === id)) await lumen.channels.refresh();
  router.push({ pathname: "/together", params: { channel: id } });
}

/** Opens what a notification in the bar (or the in-app banner) is about. */
export async function openNotificationData(data: NotificationData | undefined) {
  if (!data) return;
  // A task's reminder opens the task; an event's opens its day.
  if (data.kind === "reminder" && data.eventId.startsWith("task:")) return router.push({ pathname: "/task", params: { id: data.eventId.slice(5) } });
  if (data.kind === "reminder") return router.push({ pathname: "/calendar", params: { date: data.date } });
  if (data.notificationId) void lumen.inbox.markRead([data.notificationId]);
  if (data.noticeKind === "friend_request" || data.noticeKind === "friend_accepted") return router.push("/friends");
  if (data.noticeKind?.startsWith("channel_")) return openChannel(data.channelId);
  if (data.noticeKind === "space_shared" && data.spaceId) {
    if (!(await lumen.listSpaces()).some((s) => s.space.id === data.spaceId)) await lumen.connect().catch(() => {});
    await lumen.setCurrentSpace(data.spaceId);
    return router.dismissTo("/");
  }
  if (data.pageId) {
    if (!(await lumen.getBlock(data.pageId))) await lumen.connect().catch(() => {});
    if (await lumen.getBlock(data.pageId)) router.push(`/page/${data.pageId}`);
  }
}

/** Opens what a notification is about. Shared a moment ago? Syncs first so it's on the phone. */
export async function openNotification(n: LumenNotification) {
  void lumen.inbox.markRead([n.id]);
  if (n.kind === "friend_request" || n.kind === "friend_accepted") return router.push("/friends");
  if (n.kind.startsWith("channel_")) return openChannel(n.channel_id);
  if (n.kind === "space_shared" && n.space_id) {
    if (!(await lumen.listSpaces()).some((s) => s.space.id === n.space_id)) await lumen.connect().catch(() => {});
    await lumen.setCurrentSpace(n.space_id);
    return router.dismissTo("/");
  }
  if (n.page_id) {
    if (!(await lumen.getBlock(n.page_id))) await lumen.connect().catch(() => {});
    if (await lumen.getBlock(n.page_id)) router.push(`/page/${n.page_id}`);
  }
}
