import { useEffect, useState } from "react";
import type { Friend } from "@lumen/shared";
import { lumen } from "../db/lumen";
import { useAccount } from "../data/hooks";

/** The account's friends and requests, kept current (undefined while loading or signed out). */
export function useFriends() {
  const { user } = useAccount();
  const [friends, setFriends] = useState<Friend[]>();
  useEffect(() => {
    if (!user) return setFriends(undefined);
    const load = () => lumen.account.friends().then(setFriends, () => setFriends((f) => f ?? []));
    load();
    return lumen.onFriendsChanged(load);
  }, [user]);
  return [friends, setFriends] as const;
}

/** Reading channels (kept by lumen.channels, offline too), refreshed when signed in. */
export function useChannels() {
  const { user } = useAccount();
  const [, render] = useState(0);
  useEffect(() => {
    const off = lumen.channels.onChange(() => render((n) => n + 1));
    if (user) void lumen.channels.refresh();
    return off;
  }, [user]);
  return { channels: lumen.channels.list, stats: lumen.channels.stats, invites: lumen.channels.invites(), me: user?.id };
}

/** A soft colour per person, so faces are told apart (the same on the computer). */
export function personHue(id: string) {
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h} 62% 58%)`;
}
