// Notes: the workspace's pages and groups, pages shared with you, and the trash. Groups and pages
// you fold stay folded (kept on this phone, in folds.json).

import { useCallback, useState } from "react";
import { Alert, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Stack, router, useFocusEffect } from "expo-router";
import { File, Paths } from "expo-file-system";
import { canEdit } from "@lumen/shared";
import { isGroup, pageTitle, type PageNode } from "@lumen/shared/client";
import type { Space } from "@lumen/shared/schema/client";
import { lumen } from "../db/lumen";
import { useLive } from "../data/hooks";
import { PageRow } from "../components/PageRow";
import { Icon } from "../components/Icon";
import { ChoiceSheet, NameDialog, type Choice } from "../components/Sheets";
import { Tap } from "../components/Tap";
import { HomeButton } from "../components/HomeButton";
import { useColors } from "../theme";

interface Row {
  node: PageNode;
  depth: number;
  /** Can add and remove pages here. */
  editable: boolean;
  /** First row of "Shared with me". */
  sharedStart?: boolean;
}

/** Pages open when expanded; groups are open unless folded (both kept in `toggled`). */
const isOpen = (node: PageNode, toggled: Set<string>) => (isGroup(node.page) ? !toggled.has(node.page.id) : toggled.has(node.page.id));
const flatten = (nodes: PageNode[], toggled: Set<string>, editable: boolean, depth = 0): Row[] =>
  nodes.flatMap((node) => [
    { node, depth, editable },
    ...(isOpen(node, toggled) ? flatten(node.children, toggled, editable, isGroup(node.page) ? depth : depth + 1) : []),
  ]);

/** What's folded or opened in the list, kept on this phone so it's the same next time. */
const foldsFile = new File(Paths.document, "folds.json");
function readFolds(): Set<string> {
  try {
    if (foldsFile.exists) return new Set(JSON.parse(foldsFile.textSync()) as string[]);
  } catch {
    // Unreadable: start with everything as it comes.
  }
  return new Set();
}
function saveFolds(set: Set<string>) {
  try {
    foldsFile.write(JSON.stringify([...set]));
  } catch {
    // Kept for this time only.
  }
}

export async function newPage(parentId: string | null, spaceId?: string) {
  // A page inside a shared page belongs to that page's workspace, which may not be on this phone.
  const space = spaceId ? ({ id: spaceId } as Space) : await lumen.getSpace();
  if (!space) return;
  const id = await lumen.createPage(space, parentId);
  router.push(`/page/${id}`);
}

export default function Notes() {
  const c = useColors();
  // Bumped when the workspace is switched (a phone-local choice, not a data change).
  const [picked, setPicked] = useState(0);
  const data = useLive(async () => {
    const space = await lumen.getSpace();
    const spaces = await lumen.listSpaces();
    const shared = await lumen.sharedPages();
    return {
      space,
      spaces,
      role: spaces.find((s) => s.space.id === space?.id)?.role,
      // Writing projects live under Writing, documents under Documents, books under Reading.
      tree: space ? (await lumen.pageTree(space)).filter((n) => !n.page.format.project && !n.page.format.document && !n.page.format.library) : [],
      // pageTree only reads `pages`, so shared pages make a little tree of their own.
      shared: (await lumen.pageTree({ pages: shared.map((s) => s.page.id) } as Space)).map((node) => ({
        node,
        role: shared.find((s) => s.page.id === node.page.id)?.role,
      })),
    };
  }, [picked]);
  useFocusEffect(useCallback(() => setPicked((n) => n + 1), []));
  const trashCount = useLive(async () => (await lumen.trashedPages()).length, [picked]) ?? 0;
  const [open, setOpen] = useState<Set<string>>(readFolds);
  const change = (fn: (prev: Set<string>) => Set<string>) =>
    setOpen((prev) => {
      const next = fn(prev);
      saveFolds(next);
      return next;
    });
  const toggle = (id: string) =>
    change((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const [sheet, setSheet] = useState<{ title: string; choices: Choice[] }>();
  const [naming, setNaming] = useState<{ title: string; initial?: string; save: (name: string) => void }>();

  /** Everywhere a page can go: the top level, groups and other pages (not itself or inside it). */
  const moveTargets = (node: PageNode): Choice[] => {
    const out: Choice[] = node.page.parent_table === "space" ? [] : [{ label: "Top level", icon: "layers", onPress: () => void lumen.movePage(node.page.id, null) }];
    const walk = (nodes: PageNode[], depth: number) => {
      for (const n of nodes) {
        if (n.page.id === node.page.id) continue;
        out.push({
          label: pageTitle(n.page),
          icon: isGroup(n.page) ? "folder" : "file-text",
          depth,
          checked: n.page.id === node.page.parent_id,
          onPress: () => void lumen.movePage(node.page.id, n.page.id).catch((e) => Alert.alert("Can't move it there", String(e?.message ?? e))),
        });
        walk(n.children, depth + 1);
      }
    };
    walk(data?.tree ?? [], 0);
    return out;
  };

  const actions = (node: PageNode) => {
    const group = isGroup(node.page);
    setSheet({
      title: pageTitle(node.page),
      choices: group
        ? [
            { label: "Add a page to this group", icon: "plus", onPress: () => void newPage(node.page.id, node.page.space_id) },
            { label: "Rename group", icon: "pencil", onPress: () => setNaming({ title: "Rename group", initial: pageTitle(node.page), save: (n) => void lumen.renamePage(node.page.id, n) }) },
            {
              label: "Remove group (its pages stay)",
              icon: "trash",
              danger: true,
              onPress: async () => {
                for (const child of node.children) await lumen.movePage(child.page.id, null);
                await lumen.setPageAlive(node.page.id, false);
              },
            },
          ]
        : [
            { label: "Add sub-page", icon: "plus", onPress: () => void newPage(node.page.id, node.page.space_id).then(() => change((p) => new Set(p).add(node.page.id))) },
            { label: "Move to…", icon: "folder", onPress: () => setTimeout(() => setSheet({ title: `Move “${pageTitle(node.page)}” to`, choices: moveTargets(node) }), 50) },
            { label: "Move to trash", icon: "trash", danger: true, onPress: () => void lumen.setPageAlive(node.page.id, false) },
          ],
    });
  };

  const editable = canEdit(data?.role);
  const rows = data
    ? [
        ...flatten(data.tree, open, editable),
        ...data.shared.flatMap(({ node, role }, i) => flatten([node], open, canEdit(role)).map((r, j) => ({ ...r, sharedStart: i === 0 && j === 0 }))),
      ]
    : [];
  const groups = data?.tree.filter((n) => isGroup(n.page)).map((n) => n.page.id) ?? [];
  const allFolded = groups.length > 0 && groups.every((id) => open.has(id));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen
        options={{
          title: "Notes",
          headerRight: () => (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Pressable onPress={() => router.push("/search")} hitSlop={8} style={styles.headerButton} accessibilityLabel="Search">
                <Icon name="search" size={20} color={c.text} />
              </Pressable>
              <HomeButton />
            </View>
          ),
        }}
      />
      <FlatList
        data={rows}
        keyExtractor={(r) => r.node.page.id}
        contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 4, paddingBottom: 110 }}
        initialNumToRender={24}
        windowSize={9}
        ListHeaderComponent={
          <>
            {data && data.spaces.length > 1 && data.space ? (
              <Pressable
                onPress={() =>
                  setSheet({
                    title: "Workspaces",
                    choices: data.spaces.map((s) => ({
                      label: `${s.space.name}${s.role === "owner" ? "" : s.role === "editor" ? " · can edit" : " · can view"}`,
                      icon: "layers",
                      checked: s.space.id === data.space?.id,
                      onPress: () => void lumen.setCurrentSpace(s.space.id).then(() => setPicked((n) => n + 1)),
                    })),
                  })
                }
                style={styles.spaceRow}
              >
                <Text style={{ color: c.text, fontSize: 16, fontWeight: "600" }} numberOfLines={1}>
                  {data.space.name}
                </Text>
                <Icon name="chevrons-up-down" size={15} color={c.faint} />
              </Pressable>
            ) : null}
            <View style={styles.pagesHeader}>
              <Text style={[styles.section, { color: c.faint, flex: 1 }]}>PAGES</Text>
              {groups.length ? (
                <Pressable hitSlop={8} onPress={() => change((prev) => {
                  const next = new Set(prev);
                  for (const id of groups) allFolded ? next.delete(id) : next.add(id);
                  return next;
                })} style={styles.headerChip}>
                  <Icon name={allFolded ? "chevrons-up-down" : "chevrons-down-up"} size={15} color={c.faint} />
                  <Text style={{ color: c.faint, fontSize: 12.5 }}>{allFolded ? "Open all" : "Fold all"}</Text>
                </Pressable>
              ) : null}
              {data?.space && editable ? (
                <Pressable hitSlop={8} onPress={() => setNaming({ title: "New group", save: (name) => void lumen.createGroup(data.space!, name) })} style={styles.headerChip}>
                  <Icon name="folder" size={15} color={c.faint} />
                  <Text style={{ color: c.faint, fontSize: 12.5 }}>New group</Text>
                </Pressable>
              ) : null}
            </View>
          </>
        }
        renderItem={({ item: { node, depth, editable: canChange, sharedStart } }) => (
          <>
            {sharedStart ? <Text style={[styles.section, { color: c.faint, marginTop: 14 }]}>SHARED WITH ME</Text> : null}
            {isGroup(node.page) ? (
              <Pressable onPress={() => toggle(node.page.id)} onLongPress={canChange ? () => actions(node) : undefined} style={styles.groupRow}>
                <Icon name={isOpen(node, open) ? "chevron-down" : "chevron-right"} size={14} color={c.faint} />
                <Text style={{ color: c.faint, fontSize: 12, letterSpacing: 1.4, fontWeight: "600", flex: 1 }} numberOfLines={1}>
                  {pageTitle(node.page).toUpperCase()}
                </Text>
                <Text style={{ color: c.faint, fontSize: 12 }}>{node.children.length === 0 ? "empty" : isOpen(node, open) ? "" : String(node.children.length)}</Text>
              </Pressable>
            ) : (
              <PageRow
                page={node.page}
                depth={depth}
                expanded={open.has(node.page.id)}
                hasChildren={node.children.length > 0}
                onToggle={() => toggle(node.page.id)}
                onPress={() => router.push(`/page/${node.page.id}`)}
                onLongPress={canChange ? () => actions(node) : undefined}
              />
            )}
          </>
        )}
        ListEmptyComponent={data ? <Text style={{ color: c.muted, padding: 24, textAlign: "center", lineHeight: 21 }}>No pages yet. Tap New page to start one.</Text> : undefined}
        ListFooterComponent={
          <Tap onPress={() => router.push("/trash")} android_ripple={{ color: c.hover }} style={styles.trash}>
            <Icon name="trash" size={18} color={c.muted} />
            <Text style={{ color: c.muted, fontSize: 15 }}>Trash{trashCount ? ` · ${trashCount}` : ""}</Text>
          </Tap>
        }
      />
      {editable ? (
        <Tap onPress={() => void newPage(null)} style={[styles.fab, { backgroundColor: c.accent, shadowColor: c.shadow }]} accessibilityLabel="New page">
          <Icon name="plus" size={20} color={c.accentText} />
          <Text style={{ color: c.accentText, fontSize: 15, fontWeight: "600" }}>New page</Text>
        </Tap>
      ) : null}
      <ChoiceSheet title={sheet?.title} choices={sheet?.choices ?? []} onClose={() => setSheet(undefined)} />
      <NameDialog title={naming?.title} initial={naming?.initial} onSave={(n) => naming?.save(n)} onClose={() => setNaming(undefined)} />
    </View>
  );
}

const styles = StyleSheet.create({
  pagesHeader: { flexDirection: "row", alignItems: "center", gap: 14, paddingRight: 8 },
  headerChip: { flexDirection: "row", alignItems: "center", gap: 5, paddingVertical: 4 },
  headerButton: { padding: 8 },
  groupRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingTop: 14, paddingBottom: 6 },
  section: { fontSize: 11, letterSpacing: 1.5, fontWeight: "600", paddingHorizontal: 12, paddingTop: 8, paddingBottom: 6 },
  spaceRow: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingTop: 6 },
  trash: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 14, marginTop: 10, borderRadius: 14 },
  fab: { position: "absolute", right: 18, bottom: 70, flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 18, paddingVertical: 14, borderRadius: 22, elevation: 6 },
});
