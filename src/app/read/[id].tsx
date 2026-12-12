// Reading a document on the phone, over the theme (reader/ReaderStage.tsx draws it all in one
// webview: the stage with its characters, the book's card, the controls). This screen feeds it
// the words (or a PDF's own pages), remembers the spot (`lumen.reading`, on this phone) and
// changes the look.

import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState, StyleSheet, View } from "react-native";
import { Stack, router, useIsFocused, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { File, Paths } from "expo-file-system";
import type { PartialBlock } from "@blocknote/core";
import { channelFor, followedLook, lookNow, memberOf, pageTitle, sharesTheme, type PageSession } from "@lumen/shared/client";
import { personHue, useChannels } from "../../lib/friends";
import { isEditorBlock, toEditorBlock } from "@lumen/shared/editor";
import type { Block } from "@lumen/shared/schema/client";
import { lumen } from "../../db/lumen";
import { useLive } from "../../data/hooks";
import { useAmbient } from "../../ambient/AmbientProvider";
import type { SceneId } from "@lumen/shared/scenes";
import { useSceneLook } from "../../ambient/SceneLayer";
import ReaderStage from "../../reader/ReaderStage";
import { ReaderLoading } from "../../reader/ReaderLoading";
import { READER_SIZES } from "../../reader/sizes";
import { bytesToBase64, documentKind } from "../../lib/documents";
import { useColors } from "../../theme";

/** The text's size, line spacing and typeface, kept on this phone. */
const prefs = new File(Paths.document, "reader.json");
type Leading = "snug" | "comfy" | "airy";
type Face = "serif" | "sans";
type Flow = "pages" | "scroll";
interface Prefs {
  size: number;
  leading: Leading;
  face: Face;
  /** Scrolling down (the default) or turning pages sideways. Kept as `turning`: the old `flow`
   * key was written with "pages" even when nobody chose it, so it is ignored. */
  flow: Flow;
  /** Auto scroll's speed, 1 to 10. */
  speed: number;
}
function readPrefs(): Prefs {
  const out: Prefs = { size: 2, leading: "comfy", face: "serif", flow: "scroll", speed: 3 };
  try {
    if (!prefs.exists) return out;
    const saved = JSON.parse(prefs.textSync()) as Partial<Prefs>;
    out.size = Math.max(0, Math.min(READER_SIZES.length - 1, Number(saved.size ?? 2)));
    if (saved.leading === "snug" || saved.leading === "airy") out.leading = saved.leading;
    if (saved.face === "sans") out.face = "sans";
    const turning = (saved as { turning?: Flow }).turning;
    if (turning === "pages") out.flow = "pages";
    if (saved.speed) out.speed = Math.max(1, Math.min(10, Math.round(Number(saved.speed) || 3)));
  } catch {
    // Unreadable: the defaults.
  }
  return out;
}
function writePrefs(next: Prefs) {
  try {
    const { flow, ...rest } = next;
    prefs.write(JSON.stringify({ ...rest, turning: flow }));
  } catch {
    // Kept for this time only.
  }
}

export default function ReadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { settings, update, borrow, borrowed, own, sky } = useAmbient();
  const motion = settings.motion;
  const { scene, look: sceneLook, key } = useSceneLook(motion !== "still");
  const page = useLive(() => lumen.getBlock(id), [id]);
  const saved = useLive(async () => (await lumen.reading.get(id)) ?? null, [id]);
  const readOnly = useLive(() => lumen.roleOf(id), [id]) === "viewer";
  const [typo, setTypo] = useState(readPrefs);
  const [round, setRound] = useState(0);
  const { size, leading, face, flow } = typo;

  const format = (page?.format ?? {}) as Record<string, unknown>;
  const isPdf = !!format.pdf;
  const converted = !!format.converted;
  const look: "lumen" | "paper" = format.reading === "theme" ? "lumen" : "paper";
  // A PDF on paper shows its own pages; everything else is Lumen's text (on the theme or on white).
  const showPdf = isPdf && (look === "paper" || !converted);

  // The words, once (the reader is for reading: edits elsewhere show next time).
  const [blocks, setBlocks] = useState<PartialBlock[] | null>();
  useEffect(() => {
    let open: PageSession | undefined;
    let live = true;
    Promise.all([lumen.openPage(id), lumen.getBlock(id)])
      .then(([s, p]) => {
        open = s;
        const top = (p?.content ?? [])
          .map((b) => s.blocks.get(b))
          .filter((b): b is Block => !!b && isEditorBlock(b.type))
          .map((b) => toEditorBlock(b, s.blocks));
        if (live) setBlocks(top as PartialBlock[]);
      })
      .catch(() => live && setBlocks([]));
    return () => {
      live = false;
      open?.close();
    };
  }, [id]);

  // The original PDF, for its own pages (downloaded the first time if it isn't on the phone).
  const pdfRef = (format.pdf as { id?: string } | undefined)?.id;
  const [pdf, setPdf] = useState<string | null>();
  useEffect(() => {
    if (!showPdf || !pdfRef) return void setPdf(null);
    let live = true;
    void lumen.files
      .get(pdfRef)
      .then((bytes) => live && setPdf(bytes ? bytesToBase64(bytes) : null))
      .catch(() => live && setPdf(null));
    return () => {
      live = false;
    };
  }, [showPdf, pdfRef]);

  // Off screen or in the background, everything holds still.
  const focused = useIsFocused();
  const [awake, setAwake] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setAwake(s === "active"));
    return () => sub.remove();
  }, []);
  const paused = !focused || !awake;

  const title = page ? pageTitle(page) : "";
  const kind = documentKind(format);

  // Reading together: the channel for this book, a friend's theme while it's followed (only on
  // this screen), this person's own look sent while it's the channel's, and their progress.
  const { channels, me } = useChannels();
  const channel = useMemo(() => channelFor(channels, id, me), [channels, id, me]);
  const status = channel && !channel.closed_at ? memberOf(channel, me)?.status : undefined;
  const joined = status === "joined";
  const followKey = JSON.stringify(followedLook(channel, me) ?? null);
  useEffect(() => borrow(JSON.parse(followKey)), [followKey, borrow]);
  useEffect(() => () => borrow(null), [borrow]);
  const sharing = channel && sharesTheme(channel, me) ? channel.id : null;
  const outKey = JSON.stringify(lookNow(own, sky));
  useEffect(() => {
    if (sharing) lumen.channels.shareLook(sharing, JSON.parse(outKey));
  }, [sharing, outKey]);
  const friendsKey = JSON.stringify(
    joined && channel ? channel.members.filter((m) => m.user.id !== me && m.status === "joined").map((m) => ({ id: m.user.id, name: m.user.name, progress: m.progress, color: personHue(m.user.id) })) : [],
  );
  const friends = useMemo(() => JSON.parse(friendsKey) as { id: string; name: string; progress: number; color: string }[], [friendsKey]);
  const borrowedFrom = borrowed && channel ? (channel.members.find((m) => m.user.id === channel.theme_from)?.user.name ?? null) : null;
  const channelId = joined ? channel?.id : undefined;
  const onTogether = useCallback(async () => void router.push({ pathname: "/together", params: { page: id, title } }), [id, title]);
  // Where the reader is now: a new text size or look lays the pages out again from here.
  const progressRef = useRef<number | null>(null);
  const onSpot = useCallback(
    async (progress: number, at: number, pages: number) => {
      progressRef.current = progress;
      await lumen.reading.remember({ pageId: id, title, kind, look: showPdf ? "paper" : look, progress, page: at, pages });
      if (channelId) lumen.channels.progress(channelId, { progress, position: pages > 1 ? `Page ${at + 1} of ${pages}` : undefined, finished: pages > 1 && at >= pages - 1 });
    },
    [id, title, kind, look, showPdf, channelId],
  );
  // Opened straight from another app, there's nothing behind: the library.
  const onBack = useCallback(async () => (router.canGoBack() ? router.back() : router.replace("/reading")), []);
  const onEdit = useCallback(async () => {
    const p = await lumen.getBlock(id);
    // Edited from the library: it becomes a document too (and stays in the library).
    if (p && !p.format.document) await lumen.store.write([{ table: "block", id, changes: [{ path: ["format", "document"], value: true as never }] }]);
    router.replace(`/document/${id}`);
  }, [id]);
  const onLook = useCallback(
    async (l: "lumen" | "paper") => {
      if (!readOnly) await lumen.store.write([{ table: "block", id, changes: [{ path: ["format", "reading"], value: (l === "lumen" ? "theme" : "paper") as never }] }]);
    },
    [id, readOnly],
  );
  const onSize = useCallback(async (s: number) => {
    setTypo((t) => {
      const next = { ...t, size: Math.max(0, Math.min(READER_SIZES.length - 1, s)) };
      writePrefs(next);
      return next;
    });
  }, []);
  const onTypo = useCallback(async (l: Leading, f: Face) => {
    setTypo((t) => {
      const next = { ...t, leading: l, face: f };
      writePrefs(next);
      return next;
    });
  }, []);
  const onFlow = useCallback(async (f: Flow) => {
    setTypo((t) => {
      const next = { ...t, flow: f };
      writePrefs(next);
      return next;
    });
  }, []);
  const onSpeed = useCallback(async (sp: number) => {
    setTypo((t) => {
      const next = { ...t, speed: Math.max(1, Math.min(10, sp)) };
      writePrefs(next);
      return next;
    });
  }, []);
  // The screen stays on while the book scrolls by itself.
  const onAuto = useCallback(async (on: boolean) => {
    if (on) await activateKeepAwakeAsync("lumen-auto-scroll").catch(() => {});
    else deactivateKeepAwake("lumen-auto-scroll").catch(() => {});
  }, []);
  useEffect(() => () => void deactivateKeepAwake("lumen-auto-scroll").catch(() => {}), []);
  const onAmbient = useCallback(async (change: { scene?: SceneId | null; shuffle?: boolean; theme?: "system" | "light" | "dark" }) => void (await update(change)), [update]);

  const t = c.tokens;
  const colors = useMemo(
    () => ({ dark: c.dark, text: c.text, muted: c.muted, solid: c.bg, accent: c.accent, accentText: c.accentText, shadow: c.shadow, sky: [t.skyTop, t.skyMid, t.skyBottom] as [string, string, string] }),
    [c.dark, c.text, c.muted, c.bg, c.accent, c.accentText, c.shadow, t.skyTop, t.skyMid, t.skyBottom],
  );
  const shownLook = showPdf ? "paper" : look;
  const start = progressRef.current ?? (saved && saved.look === shownLook ? saved.progress : 0);
  const ready = !!page && saved !== undefined && blocks !== undefined && (!showPdf || pdf !== undefined);
  const words = showPdf ? null : (blocks ?? []);

  // The theme's loader stays up until the reader says its first page is on (a webview that never
  // says so, after a while, is shown anyway). A new start of the webview shows it again.
  const [opened, setOpened] = useState(false);
  const onReady = useCallback(async () => setOpened(true), []);
  useEffect(() => {
    setOpened(false);
    const t = setTimeout(() => setOpened(true), 15000);
    return () => clearTimeout(t);
  }, [round, id]);

  // A DOM component re-sends all its props into the webview on every render: only make a new
  // element when what it shows changes.
  const skyKey = sceneLook.sky.join();
  const stage = useMemo(
    () =>
      ready ? (
        <ReaderStage
          key={round}
          dom={{
            style: { flex: 1, backgroundColor: "transparent" },
            containerStyle: [StyleSheet.absoluteFill, { backgroundColor: "transparent" }],
            nestedScrollEnabled: false,
            showsVerticalScrollIndicator: false,
            showsHorizontalScrollIndicator: false,
            webviewDebuggingEnabled: __DEV__ || process.env.EXPO_PUBLIC_STAGE_DEBUG === "1",
            // Ended by Android (short of memory): start it again where the reader was.
            onRenderProcessGone: () => setRound((r) => r + 1),
          }}
          scene={scene}
          look={sceneLook}
          moment={key}
          motion={motion}
          paused={paused}
          colors={colors}
          title={title}
          blocks={words}
          pdf={showPdf ? (pdf ?? null) : null}
          reading={shownLook}
          start={start}
          size={size}
          top={insets.top}
          bottom={insets.bottom}
          canEdit={!readOnly}
          canSwitch={!readOnly && (!isPdf || converted)}
          onSpot={onSpot}
          onReady={onReady}
          onBack={onBack}
          onEdit={onEdit}
          onLook={onLook}
          onSize={onSize}
          leading={leading}
          face={face}
          onTypo={onTypo}
          flow={flow}
          onFlow={onFlow}
          speed={typo.speed}
          onSpeed={onSpeed}
          onAuto={onAuto}
          chosenScene={settings.scene}
          shuffle={settings.shuffle}
          mode={settings.theme}
          onAmbient={onAmbient}
          friends={friends}
          together={status === "invited" ? "invited" : joined ? "joined" : "none"}
          onTogether={onTogether}
          borrowedFrom={borrowedFrom}
        />
      ) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ready, round, scene, key, skyKey, motion, paused, colors, title, words, pdf, shownLook, size, leading, face, flow, typo.speed, settings.scene, settings.shuffle, settings.theme, insets.top, insets.bottom, readOnly, onSpot, friends, status, borrowedFrom],
  );

  return (
    <View style={{ flex: 1, backgroundColor: t.skyBottom }}>
      <Stack.Screen options={{ headerShown: false, animation: "fade" }} />
      {stage}
      <ReaderLoading scene={scene} accent={c.accent} text={c.text} muted={c.muted} sky={[t.skyTop, t.skyMid, t.skyBottom]} title={title} still={motion === "still"} visible={!opened} />
    </View>
  );
}
