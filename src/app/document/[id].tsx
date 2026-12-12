// A document, opened like in Word (components/DocumentEditor.tsx draws it all in one webview).
// This screen owns the data: it loads the page, saves the editor's changes, keeps the layout on
// the page (format.layout, shared with the computer) and the view on this phone. A PDF kept as
// its pages can be turned into a document here.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { Stack, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { File, Paths } from "expo-file-system";
import type { PartialBlock } from "@blocknote/core";
import { pageTitle, type PageSession, type RemoteUpdate } from "@lumen/shared/client";
import { isEditorBlock, toEditorBlock } from "@lumen/shared/editor";
import { DEFAULT_LAYOUT, readLayout, type PageLayout } from "@lumen/shared/compile/layout";
import type { Block } from "@lumen/shared/schema/client";
import { lumen } from "../../db/lumen";
import { useLive } from "../../data/hooks";
import DocumentEditor, { type DocumentEditorRef, type DocView } from "../../components/DocumentEditor";
import FileConverter, { type ConvertResult } from "../../reader/convert/FileConverter";
import { ChoiceSheet, type Choice } from "../../components/Sheets";
import { Icon } from "../../components/Icon";
import { Tap } from "../../components/Tap";
import { goHome } from "../../components/HomeButton";
import { useAmbient } from "../../ambient/AmbientProvider";
import { misspelled, onSpellChange, suggest } from "../../lib/spell";
import { openInOtherApp, pickImageDataUrl } from "../../lib/files";
import { bytesToBase64, makeEditable } from "../../lib/documents";
import { friendlyError } from "../../lib/errors";
import { FONTS, useColors } from "../../theme";

/** Fit to the phone or the whole page, and the zoom: kept on this phone for every document. */
const viewFile = new File(Paths.document, "docview.json");
function readView(): { view: DocView; zoom: number } {
  try {
    if (viewFile.exists) {
      const v = JSON.parse(viewFile.textSync()) as { view?: DocView; zoom?: number };
      return { view: v.view === "print" ? "print" : "phone", zoom: Math.max(60, Math.min(260, Number(v.zoom) || 100)) };
    }
  } catch {
    // Unreadable: the defaults.
  }
  return { view: "phone", zoom: 100 };
}

export default function DocumentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { settings } = useAmbient();
  const editor = useRef<DocumentEditorRef>(null);
  const page = useLive(() => lumen.getBlock(id), [id]);
  const readOnly = useLive(() => lumen.roleOf(id), [id]) === "viewer";
  const [dictionaryVersion, setDictionaryVersion] = useState(0);
  useEffect(() => onSpellChange(() => setDictionaryVersion((v) => v + 1)), []);
  const [menuOpen, setMenuOpen] = useState(false);
  const [{ view, zoom }, setViewState] = useState(readView);

  const [session, setSession] = useState<PageSession>();
  const [round, setRound] = useState(0);
  useEffect(() => {
    let open: PageSession | undefined;
    lumen.openPage(id).then((s) => setSession((open = s)), console.error);
    return () => open?.close();
  }, [id, round]);
  const blocks = session?.blocks;
  const [remote, setRemote] = useState<{ seq: number; update: RemoteUpdate }>();
  useEffect(() => session?.onRemote((update) => setRemote((r) => ({ seq: (r?.seq ?? 0) + 1, update }))), [session]);
  useFocusEffect(useCallback(() => () => editor.current?.flush?.(), []));

  const loaded = !!page && !!blocks;
  const initial = useMemo(() => {
    if (!page || !blocks) return undefined;
    const top = page.content
      .map((b) => blocks.get(b))
      .filter((b): b is Block => !!b && isEditorBlock(b.type))
      .map((b) => toEditorBlock(b, blocks));
    return { title: pageTitle(page) === "Untitled" ? "" : pageTitle(page), content: top.length ? (top as PartialBlock[]) : null };
    // Once per opening (a new session after "Make it editable" or a restart), not on every save.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, session]);

  const format = (page?.format ?? {}) as Record<string, unknown>;
  const layout: PageLayout = readLayout(format) ?? DEFAULT_LAYOUT;
  const layoutKey = JSON.stringify(layout);
  const paper = format.reading !== "theme";
  const pdf = format.pdf as { id: string; name: string; size: number } | undefined;
  const latest = useRef({ session, layout });
  latest.current = { session, layout };

  const onLayout = useCallback(
    async (patch: Partial<PageLayout>) => {
      const now = latest.current.layout;
      const next = { ...now, ...patch, margins: { ...now.margins, ...(patch.margins ?? {}) } };
      await lumen.store.write([{ table: "block", id, changes: [{ path: ["format", "layout"], value: next as never }] }]);
    },
    [id],
  );
  const onView = useCallback(async (v: DocView, z: number) => {
    setViewState({ view: v, zoom: z });
    try {
      viewFile.write(JSON.stringify({ view: v, zoom: z }));
    } catch {
      // Kept for this time only.
    }
  }, []);
  const onPaper = useCallback(
    async (p: boolean) => void (await lumen.store.write([{ table: "block", id, changes: [{ path: ["format", "reading"], value: (p ? "paper" : "theme") as never }] }])),
    [id],
  );

  const t = c.tokens;
  const colors = useMemo(
    () => ({
      text: t.text,
      muted: t.muted,
      faint: t.faint,
      hover: t.hover,
      active: t.active,
      surface: t.surface,
      glass: t.glass,
      accent: t.accent,
      accentSoft: t.accentSoft,
      accentText: t.accentText,
      selection: t.selection,
      shadow: t.shadow,
      danger: t.danger,
      bg: c.bg,
    }),
    [t, c.bg],
  );

  // A DOM component re-sends every prop on each render: only make a new element when what it shows changes.
  const view$ = useMemo(
    () =>
      !initial || pdf ? null : (
        <DocumentEditor
          key={round}
          ref={editor}
          dom={{
            style: { flex: 1, backgroundColor: "transparent" },
            containerStyle: { flex: 1, backgroundColor: "transparent" },
            hideKeyboardAccessoryView: true,
            keyboardDisplayRequiresUserAction: false,
            webviewDebuggingEnabled: __DEV__,
            // Ended by Android (short of memory): open it again from what's saved.
            onRenderProcessGone: () => setRound((r) => r + 1),
          }}
          title={initial.title}
          initialContent={initial.content}
          editable={!readOnly}
          remote={remote}
          dark={c.dark}
          colors={colors}
          layout={layout}
          paper={paper}
          view={view}
          zoom={zoom}
          top={insets.top}
          bottom={insets.bottom}
          spellcheck={settings.spellcheck}
          dictionaryVersion={dictionaryVersion}
          onCheckWords={misspelled}
          onSuggest={suggest}
          onAddWord={(word) => lumen.dictionary.add(word)}
          onSave={async (doc) => void (await latest.current.session!.save(doc))}
          onRename={(title) => lumen.renamePage(id, title)}
          onBack={async () => (router.canGoBack() ? router.back() : goHome())}
          onMenu={async () => setMenuOpen(true)}
          onLayout={onLayout}
          onView={onView}
          onPaper={onPaper}
          onPickImage={pickImageDataUrl}
          onRead={async () => router.push(`/read/${id}`)}
        />
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initial, pdf?.id, round, readOnly, remote, c.dark, colors, layoutKey, paper, view, zoom, insets.top, insets.bottom, settings.spellcheck, dictionaryVersion, id],
  );

  if (!page) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  const menu: Choice[] = [
    { label: "Read it", icon: "book-open", onPress: () => router.push(`/read/${id}`) },
    ...(lumen.account.available ? [{ label: "Share with people", icon: "users" as const, onPress: () => router.push(`/share/${id}`) }] : []),
    { label: "Home", icon: "house", onPress: goHome },
    ...(readOnly
      ? []
      : [
          page.alive
            ? { label: "Move to trash", icon: "trash" as const, danger: true, onPress: () => void lumen.setPageAlive(id, false).then(() => router.back()) }
            : { label: "Take it out of the trash", icon: "archive-restore" as const, onPress: () => void lumen.setPageAlive(id, true) },
        ]),
  ];

  return (
    <View style={{ flex: 1, backgroundColor: paper ? (c.dark ? "#26272c" : "#e6e7eb") : c.bg }}>
      <Stack.Screen options={{ headerShown: false, animation: "fade_from_bottom" }} />
      {pdf ? <KeptPdf page={page} pdf={pdf} readOnly={readOnly} onDone={() => setRound((r) => r + 1)} /> : (view$ ?? <View style={{ flex: 1 }} />)}
      <ChoiceSheet title={menuOpen ? pageTitle(page) : undefined} choices={menu} onClose={() => setMenuOpen(false)} />
    </View>
  );
}

/** A PDF kept as its pages: read it, open it elsewhere, or turn it into a document to edit. */
function KeptPdf({ page, pdf, readOnly, onDone }: { page: Block; pdf: { id: string; name: string; size: number }; readOnly: boolean; onDone: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { settings } = useAmbient();
  const [state, setState] = useState<"idle" | "loading" | "converting" | "missing" | "error">("idle");
  const [data, setData] = useState<string>();
  const [error, setError] = useState<string>();
  const t = c.tokens;
  const colors = useMemo(() => ({ text: c.text, muted: c.muted, solid: c.bg, accent: c.accent, shadow: c.shadow, hover: c.hover, sky: [t.skyTop, t.skyMid, t.skyBottom] as [string, string, string] }), [c.text, c.muted, c.bg, c.accent, c.shadow, c.hover, t.skyTop, t.skyMid, t.skyBottom]);
  const onConverted = useCallback(
    async (r: ConvertResult) => {
      if (!r.blocks.length) {
        setState("error");
        setError("This PDF is pictures of pages (a scan), so there are no words to edit. You can still read it.");
        return;
      }
      await makeEditable(page.id, r.blocks);
      onDone();
    },
    [page.id, onDone],
  );
  const onFail = useCallback(async (m: string) => {
    setState("error");
    setError(friendlyError(m));
  }, []);
  const converter = useMemo(
    () =>
      data ? (
        <FileConverter
          dom={{ style: { flex: 1, backgroundColor: "transparent" }, containerStyle: { flex: 1, backgroundColor: "transparent" }, onRenderProcessGone: () => void onFail("Your phone ran short of memory. Close a few apps and try again.") }}
          name={pdf.name}
          data={data}
          title="Lifting the words off the page"
          colors={colors}
          still={settings.motion === "still"}
          onDone={onConverted}
          onError={onFail}
        />
      ) : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data],
  );
  if (state === "converting" && converter) return <View style={{ flex: 1, backgroundColor: t.skyBottom }}>{converter}</View>;

  const convert = async () => {
    setState("loading");
    const bytes = await lumen.files.get(pdf.id).catch(() => null);
    if (!bytes) return setState("missing");
    setData(bytesToBase64(bytes));
    setState("converting");
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 8 }}>
      <View style={styles.bar}>
        <Tap onPress={() => (router.canGoBack() ? router.back() : goHome())} style={styles.round} accessibilityLabel="Back">
          <Icon name="arrow-left" size={21} color={c.text} />
        </Tap>
        <Text style={{ color: c.text, fontSize: 16.5, fontWeight: "600", flex: 1 }} numberOfLines={1}>
          {pageTitle(page)}
        </Text>
      </View>
      <View style={[styles.card, { backgroundColor: c.hover }]}>
        <View style={[styles.tile, { backgroundColor: c.accentSoft }]}>
          <Icon name="file-text" size={26} color={c.accent} />
        </View>
        <Text style={{ color: c.text, fontFamily: FONTS.serif, fontSize: 22, marginTop: 14 }}>This is a PDF</Text>
        <Text style={{ color: c.muted, fontSize: 14.5, lineHeight: 21, marginTop: 6 }}>
          {readOnly
            ? "You can read it here, or open it in another app."
            : "To change it, Lumen lifts its words off the page and turns it into a document like a Word file. The PDF itself stays as it is."}
        </Text>
        {!readOnly ? (
          <Tap disabled={state === "loading"} onPress={() => void convert()} style={[styles.button, { backgroundColor: c.accent }]}>
            {state === "loading" ? <ActivityIndicator color={c.accentText} /> : <Icon name="pencil" size={17} color={c.accentText} />}
            <Text style={{ color: c.accentText, fontSize: 15.5, fontWeight: "600" }}>Make it editable</Text>
          </Tap>
        ) : null}
        <Tap onPress={() => router.push(`/read/${page.id}`)} style={[styles.button, { backgroundColor: c.active }]}>
          <Icon name="book-open" size={17} color={c.text} />
          <Text style={{ color: c.text, fontSize: 15.5, fontWeight: "600" }}>Read it</Text>
        </Tap>
        <Tap
          onPress={async () => {
            const bytes = await lumen.files.get(pdf.id).catch(() => null);
            if (!bytes) return setState("missing");
            await openInOtherApp(pdf.name, "application/pdf", bytes).catch(() => {});
          }}
          style={[styles.button, { backgroundColor: "transparent" }]}
        >
          <Icon name="external-link" size={17} color={c.muted} />
          <Text style={{ color: c.muted, fontSize: 15 }}>Open in another app</Text>
        </Tap>
        {state === "missing" ? <Text style={{ color: c.danger, fontSize: 13.5, marginTop: 8 }}>It isn&apos;t on this phone yet. Connect to the internet and try again.</Text> : null}
        {state === "error" && error ? <Text style={{ color: c.danger, fontSize: 13.5, marginTop: 8, lineHeight: 19 }}>{error}</Text> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 6, height: 54 },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center" },
  card: { margin: 16, borderRadius: 26, padding: 22 },
  tile: { width: 52, height: 52, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  button: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingVertical: 13, borderRadius: 16, marginTop: 12 },
});
