// A project's binder on the phone: folders and documents with words, status and label; today's
// goal at the top. Tap a document to write in it; hold for its details (synopsis, status, label,
// include) and to add documents.

import { useLayoutEffect, useMemo, useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import type { BinderNode } from "@lumen/shared/client";
import { iconColor, type IconName } from "@lumen/shared/icons";
import { lumen } from "../../db/lumen";
import { useLive } from "../../data/hooks";
import { useAmbient } from "../../ambient/AmbientProvider";
import { Icon } from "../../components/Icon";
import { ChoiceSheet, NameDialog, type Choice } from "../../components/Sheets";
import { FONTS, useColors } from "../../theme";
import { Tap } from "../../components/Tap";

type Row = { node: BinderNode; depth: number; root: boolean };

export default function Binder() {
  const c = useColors();
  const { theme } = useAmbient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const navigation = useNavigation();
  const data = useLive(async () => ({ binder: await lumen.writing.binder(id), goal: await lumen.writing.progress(id) }), [id]);
  const binder = data?.binder;
  const goal = data?.goal;
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [sheet, setSheet] = useState<{ title: string; choices: Choice[] }>();
  const [naming, setNaming] = useState<{ title: string; initial?: string; save: (v: string) => void }>();

  useLayoutEffect(() => navigation.setOptions({ title: binder?.project.title ?? "" }), [navigation, binder?.project.title]);

  const rows = useMemo(() => {
    if (!binder) return [] as Row[];
    const out: Row[] = [];
    const walk = (n: BinderNode, depth: number, root: boolean) => {
      out.push({ node: n, depth, root });
      if (!closed.has(n.id)) n.children.forEach((ch) => walk(ch, depth + 1, false));
    };
    for (const r of ["draft", "research", "notes"] as const) if (binder.roots[r]) walk(binder.roots[r]!, 0, true);
    return out;
  }, [binder, closed]);

  if (!binder) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  const { labels, statuses } = binder.project.meta;
  const editable = binder.project.editable;

  const details = (n: BinderNode) => {
    const parent = rows.find((r) => r.node.children.some((ch) => ch.id === n.id))?.node;
    const choices: Choice[] = [
      { label: n.details.synopsis ? `Synopsis: ${n.details.synopsis.slice(0, 40)}${n.details.synopsis.length > 40 ? "…" : ""}` : "Write a synopsis", icon: "sticky-note", onPress: () => setTimeout(() => setNaming({ title: "Synopsis", initial: n.details.synopsis, save: (v) => void lumen.writing.setDetails(n.id, { synopsis: v }) }), 50) },
      {
        label: `Status: ${statuses.find((s) => s.id === n.details.status)?.name ?? "none"}`,
        icon: "flag",
        onPress: () =>
          setTimeout(
            () =>
              setSheet({
                title: "Status",
                choices: [{ label: "No status", checked: !n.details.status, onPress: () => void lumen.writing.setDetails(n.id, { status: null }) }, ...statuses.map((s) => ({ label: s.name, checked: s.id === n.details.status, onPress: () => void lumen.writing.setDetails(n.id, { status: s.id }) }))],
              }),
            50,
          ),
      },
      {
        label: `Label: ${labels.find((l) => l.id === n.details.label)?.name ?? "none"}`,
        icon: "tag",
        onPress: () =>
          setTimeout(
            () =>
              setSheet({
                title: "Label",
                choices: [{ label: "No label", checked: !n.details.label, onPress: () => void lumen.writing.setDetails(n.id, { label: null }) }, ...labels.map((l) => ({ label: l.name, checked: l.id === n.details.label, onPress: () => void lumen.writing.setDetails(n.id, { label: l.id }) }))],
              }),
            50,
          ),
      },
      { label: n.details.include ? "Leave out of the manuscript" : "Include in the manuscript", icon: n.details.include ? "eye-off" : "eye", onPress: () => void lumen.writing.setDetails(n.id, { include: !n.details.include }) },
      { label: "Rename", icon: "pencil", onPress: () => setTimeout(() => setNaming({ title: "Rename", initial: n.title, save: (v) => void lumen.renamePage(n.id, v) }), 50) },
      ...(n.folder ? [{ label: "New document inside", icon: "file-plus" as IconName, onPress: () => void lumen.writing.addDocument(n.id).then((d) => router.push(`/page/${d}`)) }] : []),
      ...(parent ? [{ label: "New document after", icon: "file-plus" as IconName, onPress: () => void lumen.writing.addDocument(parent.id, {}, { after: n.id }).then((d) => router.push(`/page/${d}`)) }] : []),
      { label: "Take a snapshot", icon: "camera", onPress: () => void lumen.writing.takeSnapshot(n.id) },
      { label: "Move to trash", icon: "trash", danger: true, onPress: () => void lumen.setPageAlive(n.id, false) },
    ];
    setSheet({ title: n.title, choices });
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.node.id}
        contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 60 }}
        ListHeaderComponent={
          <View style={[styles.goal, { backgroundColor: c.hover }]}>
            <Ring value={goal?.todayTarget ? goal.today / goal.todayTarget : goal?.today ? 1 : 0} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontFamily: FONTS.serif, fontSize: 22 }}>{(goal?.today ?? 0).toLocaleString()} words today</Text>
              <Text style={{ color: c.muted, fontSize: 13, marginTop: 2 }}>
                {goal?.todayTarget ? `Goal ${goal.todayTarget.toLocaleString()} · ` : ""}
                {binder.draftWords.toLocaleString()} in the draft
                {binder.project.target.words ? ` of ${binder.project.target.words.toLocaleString()}` : ""}
                {goal?.streak ? ` · ${goal.streak}-day streak` : ""}
              </Text>
            </View>
          </View>
        }
        renderItem={({ item: { node, depth, root } }) => {
          const label = labels.find((l) => l.id === node.details.label);
          const status = statuses.find((s) => s.id === node.details.status);
          if (root)
            return (
              <Pressable onPress={() => setClosed((s) => (s.has(node.id) ? new Set([...s].filter((x) => x !== node.id)) : new Set(s).add(node.id)))} onLongPress={editable ? () => details(node) : undefined} style={styles.root}>
                <Icon name={closed.has(node.id) ? "chevron-right" : "chevron-down"} size={14} color={c.faint} />
                <Text style={{ color: c.faint, fontSize: 12, letterSpacing: 1.4, fontWeight: "600", flex: 1 }}>{node.title.toUpperCase()}</Text>
                {node.root === "draft" ? <Text style={{ color: c.faint, fontSize: 12 }}>{binder.draftWords.toLocaleString()}</Text> : null}
                {editable ? (
                  <Pressable hitSlop={10} onPress={() => void lumen.writing.addDocument(node.id).then((d) => router.push(`/page/${d}`))}>
                    <Icon name="plus" size={17} color={c.faint} />
                  </Pressable>
                ) : null}
              </Pressable>
            );
          return (
            <Tap
              onPress={() => (node.folder && !node.words ? setClosed((s) => (s.has(node.id) ? new Set([...s].filter((x) => x !== node.id)) : new Set(s).add(node.id))) : router.push(`/page/${node.id}`))}
              onLongPress={editable ? () => details(node) : undefined}
              android_ripple={{ color: c.hover }}
              style={[styles.row, { paddingLeft: 8 + (depth - 1) * 18, opacity: node.details.include ? 1 : 0.55 }]}
            >
              <View>
                <Icon name={node.folder ? (closed.has(node.id) ? "folder" : "folder-open") : node.words ? "file-text" : "file"} size={18} color={node.folder ? c.faint : c.muted} />
                {label ? <View style={[styles.dot, { backgroundColor: iconColor(label.color, theme.dark), borderColor: c.bg }]} /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontSize: 15.5 }} numberOfLines={1}>
                  {node.title}
                </Text>
                {node.details.synopsis ? (
                  <Text style={{ color: c.faint, fontSize: 12.5, marginTop: 1 }} numberOfLines={1}>
                    {node.details.synopsis}
                  </Text>
                ) : null}
              </View>
              {status ? <Text style={[styles.status, { color: c.muted, backgroundColor: c.hover }]}>{status.name}</Text> : null}
              <Text style={{ color: c.faint, fontSize: 12, minWidth: 34, textAlign: "right" }}>{(node.folder ? node.totalWords : node.words).toLocaleString()}</Text>
            </Tap>
          );
        }}
      />
      <ChoiceSheet title={sheet?.title} choices={sheet?.choices ?? []} onClose={() => setSheet(undefined)} />
      <NameDialog title={naming?.title} initial={naming?.initial} onSave={(v) => naming?.save(v)} onClose={() => setNaming(undefined)} />
    </View>
  );
}

/** Today's goal as a ring. */
function Ring({ value }: { value: number }) {
  const c = useColors();
  const v = Math.max(0, Math.min(1, value || 0));
  const size = 52;
  const r = (size - 5) / 2;
  const len = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
      <Svg width={size} height={size} style={{ position: "absolute", transform: [{ rotate: "-90deg" }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.active} strokeWidth={5} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={c.accent} strokeWidth={5} fill="none" strokeLinecap="round" strokeDasharray={`${len}`} strokeDashoffset={len * (1 - v)} />
      </Svg>
      <Text style={{ color: c.muted, fontSize: 11 }}>{Math.round(v * 100)}%</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  goal: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 20, padding: 16, margin: 6, marginBottom: 4 },
  root: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingTop: 18, paddingBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingRight: 12, paddingVertical: 10, borderRadius: 14 },
  dot: { position: "absolute", right: -3, bottom: -2, width: 9, height: 9, borderRadius: 5, borderWidth: 2 },
  status: { fontSize: 11, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 7, overflow: "hidden" },
});
