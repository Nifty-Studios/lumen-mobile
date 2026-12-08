// Tasks on the phone: Today, Upcoming, the Inbox and each list, with a quick-add bar that reads
// days and times as you type ("call mum fri 5pm !2 #family").

import { useMemo, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { addDays, parseYmd, today as todayYmd } from "@lumen/shared/calendar";
import { bucketOf, compareTasks, dueLabel, inboxId, parseQuickAdd, PRIORITIES, type Task, type TaskList } from "@lumen/shared/tasks";
import type { IconName } from "@lumen/shared/icons";
import { lumen } from "../db/lumen";
import { useLive } from "../data/hooks";
import { Icon } from "../components/Icon";
import { NameDialog } from "../components/Sheets";
import { TaskRow } from "../components/TaskRow";
import { FONTS, useColors } from "../theme";

type Row = { kind: "head"; key: string; label: string; danger?: boolean } | { kind: "task"; key: string; task: Task; depth: number };

export function useTasks() {
  return useLive(() => lumen.tasks.load(), []) ?? { lists: [] as TaskList[], tasks: [] as Task[] };
}

export default function Tasks() {
  const c = useColors();
  const params = useLocalSearchParams<{ list?: string }>();
  const [list, setList] = useState(params.list ?? "today");
  const { lists, tasks } = useTasks();
  const space = useLive(() => lumen.getSpace(), []);
  const [text, setText] = useState("");
  const [naming, setNaming] = useState(false);
  const today = todayYmd();
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const listName = new Map(lists.map((l) => [l.id, l.name]));
  const top = tasks.filter((t) => !t.parentId);

  const rows: Row[] = useMemo(() => {
    const sort = (ts: Task[]) => [...ts].sort((a, b) => compareTasks(a, b));
    const out: Row[] = [];
    const group = (key: string, label: string, ts: Task[], danger?: boolean) => {
      if (!ts.length) return;
      out.push({ kind: "head", key: `h-${key}`, label, ...(danger ? { danger } : {}) });
      for (const t of ts) out.push({ kind: "task", key: t.id, task: t, depth: 0 });
    };
    if (list === "today") {
      group("overdue", "Overdue", sort(top.filter((t) => bucketOf(t, today) === "overdue")), true);
      group("today", "Today", sort(top.filter((t) => bucketOf(t, today) === "today")));
      group("done", "Done today", top.filter((t) => t.done && t.doneAt && todayYmd(t.doneAt) === today));
    } else if (list === "upcoming") {
      const undone = top.filter((t) => !t.done);
      group("overdue", "Overdue", sort(undone.filter((t) => t.due && t.due < today)), true);
      for (let i = 0; i < 14; i++) {
        const d = addDays(today, i);
        group(d, i === 0 ? "Today" : i === 1 ? "Tomorrow" : parseYmd(d).toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "short" }), sort(undone.filter((t) => t.due === d)));
      }
      group("later", "Later", sort(undone.filter((t) => t.due && t.due > addDays(today, 13))));
      group("someday", "Someday", sort(undone.filter((t) => !t.due)));
    } else {
      const id = list === "inbox" && space ? inboxId(space.id) : list;
      const l = lists.find((x) => x.id === id);
      const order = new Map((l?.taskIds ?? []).map((x, i) => [x, i]));
      const mine = top.filter((t) => t.listId === id).sort((a, b) => (order.get(a.id) ?? 1e9) - (order.get(b.id) ?? 1e9));
      for (const t of mine.filter((t) => !t.done)) {
        out.push({ kind: "task", key: t.id, task: t, depth: 0 });
        for (const s of t.steps.map((x) => byId.get(x)).filter((x): x is Task => !!x)) out.push({ kind: "task", key: s.id, task: s, depth: 1 });
      }
      group("done", "Completed", mine.filter((t) => t.done));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, lists, list, today, space?.id]);

  const parsed = text.trim() ? parseQuickAdd(text) : undefined;
  const add = async () => {
    if (!text.trim() || !space) return;
    const id = await lumen.tasks.quickAdd(space.id, text, list === "today" || list === "upcoming" || list === "inbox" ? undefined : list);
    if (list === "today" && !parsed?.due) await lumen.tasks.updateTask(id, { due: today });
    setText("");
  };

  const filters: { id: string; label: string; icon: IconName }[] = [
    { id: "today", label: "Today", icon: "sun-medium" },
    { id: "upcoming", label: "Upcoming", icon: "calendar-range" },
    { id: "inbox", label: "Inbox", icon: "inbox" },
    ...lists.filter((l) => !l.inbox && l.spaceId === space?.id).map((l) => ({ id: l.id, label: l.name, icon: (l.icon as IconName) || "list-checks" })),
  ];

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8, gap: 8 }}>
        {filters.map((f) => (
          <Pressable key={f.id} onPress={() => setList(f.id)} style={[styles.chip, { backgroundColor: list === f.id ? c.accent : c.hover }]}>
            <Icon name={f.icon} size={15} color={list === f.id ? c.accentText : c.muted} />
            <Text style={{ color: list === f.id ? c.accentText : c.text, fontSize: 14 }}>{f.label}</Text>
          </Pressable>
        ))}
        <Pressable onPress={() => setNaming(true)} style={[styles.chip, { backgroundColor: c.hover }]}>
          <Icon name="plus" size={15} color={c.muted} />
          <Text style={{ color: c.muted, fontSize: 14 }}>List</Text>
        </Pressable>
      </ScrollView>
      <View style={{ paddingHorizontal: 12, paddingBottom: 6 }}>
        <View style={[styles.add, { backgroundColor: c.hover }]}>
          <Icon name="plus" size={18} color={c.accent} />
          <TextInput
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => void add()}
            submitBehavior="submit"
            returnKeyType="done"
            placeholder="Add a task · “call mum fri 5pm”"
            placeholderTextColor={c.faint}
            style={{ flex: 1, color: c.text, fontSize: 16, paddingVertical: 10 }}
          />
        </View>
        {parsed && (parsed.due || parsed.priority || parsed.tags.length || parsed.repeat !== "none") ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 6, paddingHorizontal: 4 }}>
            {parsed.due ? <Chip icon="calendar" text={dueLabel(parsed.due) + (parsed.time ? ` · ${parsed.time}` : "")} /> : null}
            {parsed.repeat !== "none" ? <Chip icon="repeat" text={parsed.repeat} /> : null}
            {parsed.priority ? <Chip icon="flag" text={PRIORITIES[parsed.priority]!.label} /> : null}
            {parsed.tags.map((t) => (
              <Chip key={t} icon="hash" text={t} />
            ))}
          </View>
        ) : null}
      </View>
      <FlatList
        data={rows}
        keyExtractor={(r) => r.key}
        contentContainerStyle={{ paddingHorizontal: 6, paddingBottom: 60 }}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        renderItem={({ item }) =>
          item.kind === "head" ? (
            <Text style={[styles.head, { color: item.danger ? c.danger : c.faint }]}>{item.label.toUpperCase()}</Text>
          ) : (
            <TaskRow
              task={item.task}
              depth={item.depth}
              showDue={list !== "today" && list !== "upcoming"}
              listName={list === "today" || list === "upcoming" ? listName.get(item.task.listId) : undefined}
              steps={{ done: item.task.steps.filter((s) => byId.get(s)?.done).length, total: item.task.steps.filter((s) => byId.has(s)).length }}
              onPress={() => router.push({ pathname: "/task", params: { id: item.task.id } })}
            />
          )
        }
        ListEmptyComponent={
          <View style={{ alignItems: "center", paddingTop: 60, gap: 8 }}>
            <Icon name="sun-medium" size={34} color={c.accent} />
            <Text style={{ fontFamily: FONTS.serif, fontSize: 19, color: c.text }}>{list === "today" ? "A clear day" : "Nothing here yet"}</Text>
            <Text style={{ color: c.muted }}>Add something above.</Text>
          </View>
        }
      />
      <NameDialog
        title={naming ? "New list" : undefined}
        onSave={(name) => space && void lumen.tasks.createList(space.id, name).then(setList)}
        onClose={() => setNaming(false)}
      />
    </View>
  );
}

function Chip({ icon, text }: { icon: IconName; text: string }) {
  const c = useColors();
  return (
    <View style={[styles.mini, { backgroundColor: c.accentSoft }]}>
      <Icon name={icon} size={12} color={c.accent} />
      <Text style={{ color: c.accent, fontSize: 12.5 }}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 14 },
  add: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, borderRadius: 16 },
  mini: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  head: { fontSize: 11.5, letterSpacing: 1.4, fontWeight: "600", paddingHorizontal: 14, paddingTop: 16, paddingBottom: 4 },
});
