// Reading together: a book read in a channel with friends. Opened from the reader (with the
// book's page) or from Friends and notifications (with the channel). Everyone sees how far the
// others are; the person who started it shares their theme, which anyone can decline, or suggest
// their own instead (the starter approves).

import { useMemo, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, router, useLocalSearchParams } from "expo-router";
import type { Channel, ChannelMember } from "@lumen/shared";
import { AccountError, channelFor, memberOf } from "@lumen/shared/client";
import { lumen } from "../db/lumen";
import { Icon } from "../components/Icon";
import { Tap } from "../components/Tap";
import { ChoiceSheet } from "../components/Sheets";
import { personHue, useChannels, useFriends } from "../lib/friends";
import { useAccount } from "../data/hooks";
import { useColors } from "../theme";
import { Face } from "../components/Face";
import { friendlyError } from "../lib/errors";

export default function Together() {
  const { channel: channelParam, page, title } = useLocalSearchParams<{ channel?: string; page?: string; title?: string }>();
  const c = useColors();
  const { user } = useAccount();
  const { channels, me } = useChannels();
  const [friends] = useFriends();
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [confirmLeave, setConfirmLeave] = useState(false);

  const channel: Channel | undefined = useMemo(
    () => (channelParam ? channels.find((ch) => ch.id === channelParam) : page ? channelFor(channels, page, me) : undefined),
    [channels, channelParam, page, me],
  );
  const open = channel && !channel.closed_at ? channel : undefined;
  const mine = open ? memberOf(open, me) : undefined;
  const owner = open?.owner_id === me;
  const joined = mine?.status === "joined";

  if (!user)
    return (
      <View style={[styles.wrap, { backgroundColor: c.bg, flex: 1 }]}>
        <Stack.Screen options={{ title: "Read together" }} />
        <Text style={{ color: c.muted, fontSize: 15, lineHeight: 21 }}>Sign in to read with friends.</Text>
        <Tap onPress={() => router.replace("/signin")} style={[styles.primary, { backgroundColor: c.accent }]}>
          <Text style={{ color: c.accentText, fontWeight: "600", fontSize: 15 }}>Sign in or create an account</Text>
        </Tap>
      </View>
    );

  const act = async (task: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await task();
      setPicked([]);
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setBusy(false);
    }
  };

  const inChannel = new Set(open?.members.filter((m) => m.status !== "left").map((m) => m.user.id) ?? []);
  const canAsk = (friends ?? []).filter((f) => f.status === "accepted" && !inChannel.has(f.user.id));
  const bookTitle = open?.title ?? channel?.title ?? title ?? "this book";
  const sharer = open?.members.find((m) => m.user.id === open.theme_from);
  const suggestions = owner ? (open?.members.filter((m) => m.suggested && m.status === "joined" && m.user.id !== open.theme_from) ?? []) : [];

  const picker = (
    <>
      <Text style={[styles.section, { color: c.faint }]}>{open ? "INVITE MORE FRIENDS" : "CHOOSE FRIENDS"}</Text>
      {!friends ? <ActivityIndicator color={c.muted} /> : null}
      {friends && canAsk.length === 0 ? (
        <Text style={{ color: c.muted, lineHeight: 20 }}>{(friends ?? []).some((f) => f.status === "accepted") ? "All your friends are here already." : "Add friends first, by the email they use for Lumen."}</Text>
      ) : null}
      <View style={styles.chips}>
        {canAsk.map((f) => {
          const on = picked.includes(f.user.id);
          return (
            <Tap key={f.id} onPress={() => setPicked((p) => (on ? p.filter((x) => x !== f.user.id) : [...p, f.user.id]))} style={[styles.chip, { backgroundColor: on ? c.accent : c.hover }]}>
              <Face name={f.user.name} id={f.user.id} size={24} />
              <Text style={{ color: on ? c.accentText : c.text, fontSize: 14.5 }}>{f.user.name}</Text>
              {on ? <Icon name="check" size={15} color={c.accentText} /> : null}
            </Tap>
          );
        })}
      </View>
      {friends && !(friends ?? []).some((f) => f.status === "accepted") ? (
        <Tap onPress={() => router.push("/friends")} style={[styles.primary, { backgroundColor: c.hover }]}>
          <Text style={{ color: c.text, fontWeight: "600", fontSize: 15 }}>Add friends</Text>
        </Tap>
      ) : null}
      {picked.length ? (
        <Tap
          disabled={busy}
          onPress={() => void act(async () => (open ? lumen.channels.invite(open.id, picked) : lumen.channels.start(page ?? "", title ?? "Untitled", picked)))}
          style={[styles.primary, { backgroundColor: c.accent, opacity: busy ? 0.6 : 1 }]}
        >
          {busy ? <ActivityIndicator color={c.accentText} /> : <Text style={{ color: c.accentText, fontWeight: "600", fontSize: 15 }}>{open ? `Invite ${picked.length === 1 ? "them" : picked.length}` : "Start reading together"}</Text>}
        </Tap>
      ) : null}
    </>
  );

  return (
    <ScrollView style={{ backgroundColor: c.bg }} contentContainerStyle={styles.wrap}>
      <Stack.Screen options={{ title: "Read together" }} />
      <Text style={{ color: c.text, fontSize: 21, fontWeight: "600" }} numberOfLines={2}>
        {bookTitle}
      </Text>

      {!open ? (
        <>
          <Text style={{ color: c.muted, fontSize: 14.5, lineHeight: 21, marginTop: 8 }}>
            {channel?.closed_at
              ? "This reading channel was closed."
              : "Invite friends to read this book with you. Everyone sees how far the others are, and while they read it here they see your theme, Shuffle and all. They can keep their own, or suggest theirs."}
          </Text>
          {!channel?.closed_at && page ? picker : null}
        </>
      ) : mine?.status === "invited" ? (
        <>
          <Text style={{ color: c.muted, fontSize: 14.5, lineHeight: 21, marginTop: 8 }}>
            {`${open.members.find((m) => m.user.id === open.owner_id)?.user.name ?? "A friend"} invited you to read this together.`}
          </Text>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <Tap disabled={busy} onPress={() => void act(() => lumen.channels.join(open.id))} style={[styles.primary, { flex: 1, backgroundColor: c.accent }]}>
              <Text style={{ color: c.accentText, fontWeight: "600", fontSize: 15 }}>Join</Text>
            </Tap>
            <Tap disabled={busy} onPress={() => void act(() => lumen.channels.leave(open.id))} style={[styles.primary, { flex: 1, backgroundColor: c.hover }]}>
              <Text style={{ color: c.text, fontWeight: "600", fontSize: 15 }}>Decline</Text>
            </Tap>
          </View>
        </>
      ) : null}

      {open ? (
        <>
          <Text style={[styles.section, { color: c.faint }]}>READING</Text>
          {open.members
            .filter((m) => m.status !== "left")
            .sort((a, b) => b.progress - a.progress)
            .map((m) => (
              <MemberRow key={m.user.id} m={m} me={me} owner={open.owner_id} sharer={open.theme_from} />
            ))}

          {joined ? (
            <>
              <Text style={[styles.section, { color: c.faint }]}>THEME</Text>
              <Text style={{ color: c.muted, fontSize: 14, lineHeight: 20 }}>
                {open.theme_from === me ? "Everyone reading here sees your theme while they read it." : `${sharer?.user.name ?? "Their"}'s theme shows while you read this book.`}
              </Text>
              {open.theme_from !== me ? (
                <View style={styles.seg}>
                  <Tap onPress={() => void act(() => lumen.channels.follow(open.id, true))} style={[styles.segBtn, { backgroundColor: mine.follow ? c.accent : c.hover }]}>
                    <Text style={{ color: mine.follow ? c.accentText : c.text, fontWeight: "600" }}>Use theirs</Text>
                  </Tap>
                  <Tap onPress={() => void act(() => lumen.channels.follow(open.id, false))} style={[styles.segBtn, { backgroundColor: !mine.follow ? c.accent : c.hover }]}>
                    <Text style={{ color: !mine.follow ? c.accentText : c.text, fontWeight: "600" }}>Keep mine</Text>
                  </Tap>
                </View>
              ) : null}
              {owner && open.theme_from !== me ? (
                <Tap onPress={() => void act(() => lumen.channels.useThemeOf(open.id, me ?? ""))} style={[styles.row, { backgroundColor: c.hover }]}>
                  <Icon name="palette" size={17} color={c.muted} />
                  <Text style={{ color: c.text, flex: 1 }}>Share my theme again</Text>
                </Tap>
              ) : null}
              {!owner && open.theme_from !== me ? (
                <Tap onPress={() => void act(() => lumen.channels.suggest(open.id, !mine.suggested))} style={[styles.row, { backgroundColor: c.hover }]}>
                  <Icon name="palette" size={17} color={c.muted} />
                  <Text style={{ color: c.text, flex: 1 }}>{mine.suggested ? "Suggested: waiting for them (tap to take back)" : "Suggest everyone uses my theme"}</Text>
                </Tap>
              ) : null}
              {suggestions.map((m) => (
                <View key={m.user.id} style={[styles.row, { backgroundColor: c.accentSoft }]}>
                  <Face name={m.user.name} id={m.user.id} size={26} />
                  <Text style={{ color: c.text, flex: 1 }}>{`${m.user.name} suggests their theme`}</Text>
                  <Tap onPress={() => void act(() => lumen.channels.useThemeOf(open.id, m.user.id))} style={[styles.small, { backgroundColor: c.accent }]}>
                    <Text style={{ color: c.accentText, fontWeight: "600" }}>Approve</Text>
                  </Tap>
                </View>
              ))}
              {picker}
              <Tap onPress={() => setConfirmLeave(true)} style={[styles.row, { marginTop: 26 }]}>
                <Icon name="log-out" size={17} color={c.danger} />
                <Text style={{ color: c.danger }}>{owner ? "Close this channel" : "Leave this channel"}</Text>
              </Tap>
            </>
          ) : null}
        </>
      ) : null}
      {error ? <Text style={{ color: c.danger, marginTop: 12, lineHeight: 19 }}>{error}</Text> : null}

      <ChoiceSheet
        title={confirmLeave && open ? (owner ? "Close it for everyone?" : "Leave this channel?") : undefined}
        choices={
          open
            ? [
                { label: owner ? "Close it" : "Leave", icon: "log-out", danger: true, onPress: () => void act(() => lumen.channels.leave(open.id)) },
                { label: "Stay", icon: "x", onPress: () => {} },
              ]
            : []
        }
        onClose={() => setConfirmLeave(false)}
      />
    </ScrollView>
  );
}

function MemberRow({ m, me, owner, sharer }: { m: ChannelMember; me: string | undefined; owner: string; sharer: string }) {
  const c = useColors();
  const pct = Math.round(m.progress * 100);
  const notes = [m.user.id === owner ? "started it" : null, m.user.id === sharer ? "theme" : null, m.status === "invited" ? "invited" : null].filter(Boolean).join(" · ");
  return (
    <View style={styles.member}>
      <Face name={m.user.name} id={m.user.id} />
      <View style={{ flex: 1, gap: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}>
          <Text style={{ color: c.text, fontSize: 15, flexShrink: 1 }} numberOfLines={1}>
            {m.user.id === me ? `${m.user.name} (you)` : m.user.name}
          </Text>
          {notes ? <Text style={{ color: c.faint, fontSize: 12 }}>{notes}</Text> : null}
        </View>
        {m.status === "joined" ? (
          <>
            <View style={[styles.bar, { backgroundColor: c.hover }]}>
              <View style={{ width: `${Math.max(2, pct)}%`, height: "100%", borderRadius: 3, backgroundColor: personHue(m.user.id) }} />
            </View>
            <Text style={{ color: c.muted, fontSize: 12.5 }}>{m.finished_at ? "Finished" : m.position ? `${m.position} · ${pct}%` : `${pct}%`}</Text>
          </>
        ) : null}
      </View>
      {m.finished_at ? <Icon name="trophy" size={18} color={c.accent} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { padding: 18, paddingBottom: 48 },
  primary: { borderRadius: 14, paddingVertical: 13, alignItems: "center", marginTop: 14 },
  section: { fontSize: 11, letterSpacing: 1.5, fontWeight: "600", marginTop: 26, marginBottom: 8 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 5, paddingRight: 12, paddingVertical: 5, borderRadius: 20 },
  member: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  bar: { height: 6, borderRadius: 3, overflow: "hidden" },
  seg: { flexDirection: "row", gap: 8, marginTop: 10 },
  segBtn: { flex: 1, alignItems: "center", paddingVertical: 11, borderRadius: 12 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 12, marginTop: 10 },
  small: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
});
