import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Stack, router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PartialBlock } from "@blocknote/core";
import { pageTitle } from "@lumen/shared/client";
import { isEditorBlock, toEditorBlock } from "@lumen/shared/editor";
import { ICON_COLORS, PAGE_ICON_NAMES, iconColor, resolveIcon, type IconColor } from "@lumen/shared/icons";
import type { Block, Space } from "@lumen/shared/schema/client";
import type { PageSession, RemoteUpdate } from "@lumen/shared/client";
import { lumen } from "../../db/lumen";
import { useLive } from "../../data/hooks";
import PageEditor, { type PageEditorRef } from "../../components/PageEditor";
import { SkyCard } from "../../ambient/SkyCard";
import { useAmbient } from "../../ambient/AmbientProvider";
import { HomeButton } from "../../components/HomeButton";
import { Icon } from "../../components/Icon";
import { ChoiceSheet, type Choice } from "../../components/Sheets";
import { useColors } from "../../theme";
import { misspelled, onSpellChange, suggest } from "../../lib/spell";
import { openInOtherApp } from "../../lib/files";

export default function PageScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const c = useColors();
  const editor = useRef<PageEditorRef>(null);
  const page = useLive(() => lumen.getBlock(id), [id]);
  const [picking, setPicking] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Bumped when the dictionary changes, so the open editor checks its words again.
  const [dictionaryVersion, setDictionaryVersion] = useState(0);
  useEffect(() => onSpellChange(() => setDictionaryVersion((v) => v + 1)), []);
  const readOnly = useLive(() => lumen.roleOf(id), [id]) === "viewer";
  // A document in a writing project: its words count towards the project's daily goal.
  const project = useLive(() => lumen.writing.projectOf(id), [id]);
  const wordsTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(wordsTimer.current), []);
  const { settings } = useAmbient();
  const glass = settings.skyBehindPage;
  const headerHeight = useSafeAreaInsets().top + 56; // Android's stack header
  const { height } = useWindowDimensions();

  // The editor's blocks load once per page; after that the editor owns the document.
  const [session, setSession] = useState<PageSession>();
  useEffect(() => {
    let open: PageSession | undefined;
    lumen.openPage(id).then((s) => setSession((open = s)), console.error);
    return () => open?.close();
  }, [id]);
  const blocks = session?.blocks;

  // Other devices' edits, handed to the editor as they arrive (seq tells it something is new).
  const [remote, setRemote] = useState<{ seq: number; update: RemoteUpdate }>();
  useEffect(() => session?.onRemote((update) => setRemote((r) => ({ seq: (r?.seq ?? 0) + 1, update }))), [session]);

  // Save pending edits whenever the screen loses focus (back, or opening a sub-page).
  // flush only exists once the webview has loaded; before that there is nothing to save.
  useFocusEffect(useCallback(() => () => editor.current?.flush?.(), []));

  const loaded = !!page && !!blocks;
  const initial = useMemo(() => {
    if (!page || !blocks) return undefined;
    const top = page.content
      .map((b) => blocks.get(b))
      .filter((b): b is Block => !!b && isEditorBlock(b.type))
      .map((b) => toEditorBlock(b, blocks));
    return { title: pageTitle(page) === "Untitled" ? "" : pageTitle(page), content: top.length ? (top as PartialBlock[]) : null };
    // Only the first load matters: later page updates come from this editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  // The editor is a DOM component: every render re-sends all of its props (the page's whole first
  // content included) into its webview, which re-renders the editor there. The page record changes
  // with every save, so the editor element is kept as long as what it shows stays the same, and its
  // callbacks read the latest session through a ref.
  const latest = useRef({ session, project });
  latest.current = { session, project };
  const icon = page?.format.icon ? resolveIcon(page.format.icon) : null;
  const iconTint = icon ? iconColor(icon.color, c.dark) : undefined;
  const t = c.tokens;
  const pdf = !!page?.format.pdf;
  // Word-style documents open in the document editor.
  const isDocument = !!page?.format.document;
  useEffect(() => {
    if (isDocument) router.replace(`/document/${id}`);
  }, [isDocument, id]);
  const script = project?.meta.kind === "screenplay";
  const editorView = useMemo(
    () =>
      !initial || pdf ? null : (
        <PageEditor
          ref={editor}
          dom={{
            style: { flex: 1, backgroundColor: "transparent" },
            containerStyle: { flex: 1, marginTop: glass ? headerHeight : 0, backgroundColor: "transparent" },
            // iPhone: no prev/next bar over the keyboard (the editor has its own toolbar), and the
            // editor may raise the keyboard when it focuses itself (a new page, Enter on the title).
            hideKeyboardAccessoryView: true,
            keyboardDisplayRequiresUserAction: false,
          }}
          title={initial.title}
          icon={icon ? { name: icon.name, ...(iconTint ? { color: iconTint } : {}) } : null}
          initialContent={initial.content}
          editable={!readOnly}
          remote={remote}
          dark={c.dark}
          colors={{
            // Over the sky the page is frosted glass, so the weather shows through while writing.
            bg: glass ? t.glass : c.bg,
            surface: t.surface,
            text: t.text,
            muted: t.muted,
            faint: t.faint,
            hover: t.hover,
            active: t.active,
            border: t.border,
            accent: t.accent,
            accentSoft: t.accentSoft,
            accentText: t.accentText,
            selection: t.selection,
            shadow: t.shadow,
            danger: t.danger,
          }}
          spellcheck={settings.spellcheck}
          dictionaryVersion={dictionaryVersion}
          onCheckWords={misspelled}
          onSuggest={suggest}
          onAddWord={(word) => lumen.dictionary.add(word)}
          onSave={async (doc) => {
            const { session, project } = latest.current;
            await session!.save(doc);
            if (project) {
              clearTimeout(wordsTimer.current);
              wordsTimer.current = setTimeout(() => void lumen.writing.recordWords(project.id), 2500);
            }
          }}
          script={script}
          onRename={(title) => lumen.renamePage(id, title)}
          onIconPress={async () => setPicking(true)}
        />
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [initial, pdf, glass, headerHeight, icon?.name, iconTint, readOnly, remote, c.dark, c.bg, t, settings.spellcheck, dictionaryVersion, script, id],
  );

  if (!page || !initial) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  const menu = (): Choice[] => [
    { label: "Read", icon: "book-open" as const, onPress: () => router.push(`/read/${page.id}`) },
    ...(lumen.account.available ? [{ label: "Share", icon: "users" as const, onPress: () => router.push(`/share/${page.id}`) }] : []),
    ...(readOnly
      ? []
      : [
          {
            label: "Add sub-page",
            icon: "plus" as const,
            onPress: async () => {
              // A page inside a shared page belongs to that page's workspace.
              router.push(`/page/${await lumen.createPage({ id: page.space_id } as Space, page.id)}`);
            },
          },
          { label: "Change icon", icon: "face-slightly-smiling" as const, onPress: () => setPicking(true) },
          page.alive
            ? { label: "Move to trash", icon: "trash" as const, danger: true, onPress: () => void lumen.setPageAlive(page.id, false).then(() => router.back()) }
            : { label: "Restore", icon: "archive-restore" as const, onPress: () => void lumen.setPageAlive(page.id, true) },
        ]),
  ];

  return (
    <View style={{ flex: 1, backgroundColor: glass ? c.tokens.skyBottom : c.bg }}>
      {glass ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <SkyCard height={height} bodyTop={headerHeight + 70} />
        </View>
      ) : null}
      <Stack.Screen
        options={{
          title: "",
          headerTransparent: glass,
          headerStyle: { backgroundColor: glass ? "transparent" : c.bg },
          headerRight: () => (
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <HomeButton />
              <Pressable onPress={() => setMenuOpen(true)} hitSlop={10} style={styles.headerButton} accessibilityLabel="Page actions">
                <Icon name="ellipsis" size={22} color={c.text} />
              </Pressable>
            </View>
          ),
        }}
      />
      {!page.alive && (
        <Pressable onPress={() => lumen.setPageAlive(page.id, true)} style={[styles.banner, { backgroundColor: c.hover }]}>
          <Icon name="archive-restore" size={18} color={c.muted} />
          <Text style={{ color: c.text, flex: 1 }}>This page is in the trash. Tap to restore.</Text>
        </Pressable>
      )}
      {page.format.pdf ? <PdfCard page={page} /> : null}
      {editorView}
      <ChoiceSheet title={menuOpen ? (readOnly ? `${pageTitle(page)} · view only` : pageTitle(page)) : undefined} choices={menu()} onClose={() => setMenuOpen(false)} />
      <IconSheet
        visible={picking}
        current={icon}
        onClose={() => setPicking(false)}
        onPick={(next) => {
          lumen.setPageIcon(page.id, next).catch(console.error);
          setPicking(false);
        }}
      />
    </View>
  );
}

/** An opened PDF on the phone: its name, reading it in Lumen, or in a PDF app. */
function PdfCard({ page }: { page: Block }) {
  const c = useColors();
  const ref = page.format.pdf as unknown as { id: string; name: string; size: number };
  const marks = Array.isArray(page.properties.pdf_marks) ? page.properties.pdf_marks.length : 0;
  const [state, setState] = useState<"idle" | "busy" | "missing">("idle");
  return (
    <View style={{ margin: 18, marginTop: 24, borderRadius: 24, padding: 20, backgroundColor: c.hover, gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: c.accentSoft }}>
          <Icon name="file-text" size={22} color={c.accent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }} numberOfLines={2}>
            {ref.name}
          </Text>
          <Text style={{ color: c.muted, fontSize: 13 }}>PDF · {Math.max(1, Math.round(ref.size / 1024))} KB</Text>
        </View>
      </View>
      <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19, marginTop: 6 }}>
        {marks
          ? `It has ${marks} ${marks === 1 ? "mark" : "marks"} from Lumen on a computer. They show in the PDF once it's saved there; here you'll see the original.`
          : "Marking up and editing PDFs is on Lumen for computers. Here you can read it over your theme, or in your PDF app."}
      </Text>
      <Pressable
        onPress={() => router.push(`/read/${page.id}`)}
        style={{ marginTop: 12, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.accent, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10 }}
      >
        <Icon name="book-open" size={16} color={c.accentText} />
        <Text style={{ color: c.accentText, fontWeight: "600" }}>Read it in Lumen</Text>
      </Pressable>
      <Pressable
        disabled={state === "busy"}
        onPress={async () => {
          setState("busy");
          const bytes = await lumen.files.get(ref.id);
          if (!bytes) return setState("missing");
          await openInOtherApp(ref.name, "application/pdf", bytes).catch(() => {});
          setState("idle");
        }}
        style={{ marginTop: 4, alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.active, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 10 }}
      >
        <Icon name="external-link" size={16} color={c.text} />
        <Text style={{ color: c.text, fontWeight: "600" }}>{state === "busy" ? "Opening…" : "Open in a PDF app"}</Text>
      </Pressable>
      {state === "missing" ? <Text style={{ color: c.danger, fontSize: 13 }}>It isn't on this phone yet. Connect to the internet and try again.</Text> : null}
    </View>
  );
}

function IconSheet(props: {
  visible: boolean;
  current: { name: string; color?: string | undefined } | null;
  onClose: () => void;
  onPick: (icon: { type: "icon"; name: string; color?: string } | null) => void;
}) {
  const { visible, current, onClose, onPick } = props;
  const c = useColors();
  const [color, setColor] = useState<IconColor>((current?.color as IconColor) ?? "default");
  const pick = (name: string, col = color) => onPick({ type: "icon", name, ...(col !== "default" ? { color: col } : {}) });
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={[styles.backdrop, { backgroundColor: c.scrim }]} onPress={onClose}>
        <Pressable style={[styles.sheet, { backgroundColor: c.surface }]} onPress={() => {}}>
          <View style={styles.swatches}>
            {ICON_COLORS.map((col) => (
              <Pressable
                key={col}
                onPress={() => {
                  setColor(col);
                  if (current) pick(current.name, col);
                }}
                style={[styles.swatch, { backgroundColor: col === "default" ? c.text : iconColor(col, c.dark) }]}
              >
                {col === color ? <Icon name="check" size={13} strokeWidth={2.6} color={c.dark ? "#111" : "#fff"} /> : null}
              </Pressable>
            ))}
          </View>
          <FlatList
            data={PAGE_ICON_NAMES as readonly string[]}
            numColumns={6}
            keyExtractor={(n) => n}
            style={{ maxHeight: 330 }}
            renderItem={({ item }) => (
              <Pressable style={[styles.iconCell, current?.name === item && { backgroundColor: c.hover }]} onPress={() => pick(item)}>
                <Icon name={item as never} size={24} color={iconColor(color, c.dark) ?? c.text} />
              </Pressable>
            )}
          />
          {current ? (
            <Pressable style={styles.remove} onPress={() => onPick(null)}>
              <Text style={{ color: c.muted }}>Remove icon</Text>
            </Pressable>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  headerButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  banner: { flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: 14, marginVertical: 8, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 14 },
  backdrop: { flex: 1, justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 26, borderTopRightRadius: 26, padding: 14, paddingBottom: 26 },
  swatches: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingHorizontal: 4, paddingBottom: 12 },
  swatch: { width: 26, height: 26, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  iconCell: { flex: 1, aspectRatio: 1, alignItems: "center", justifyContent: "center", borderRadius: 14 },
  remove: { alignItems: "center", paddingTop: 14 },
});
