// One task on the phone: a round tick, the title, and its day, repeat and tags underneath.

import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { dueLabel, PRIORITIES, type Task } from "@lumen/shared/tasks";
import { iconColor } from "@lumen/shared/icons";
import { today as todayYmd } from "@lumen/shared/calendar";
import { lumen } from "../db/lumen";
import { useAmbient } from "../ambient/AmbientProvider";
import { useColors } from "../theme";
import { formatHm } from "./Sticker";
import { Icon } from "./Icon";
import { Tap } from "./Tap";

export function Tick({ task, toggle }: { task: Pick<Task, "id" | "done" | "priority" | "editable">; toggle?: () => Promise<unknown> }) {
  const c = useColors();
  const { theme } = useAmbient();
  const [popping, setPopping] = useState(false);
  const on = task.done || popping;
  const color = PRIORITIES[task.priority]?.color;
  const ring = color ? iconColor(color, theme.dark) : c.faint;
  return (
    <Pressable
      hitSlop={10}
      disabled={task.editable === false}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: task.done }}
      onPress={() => {
        const run = toggle ?? (() => lumen.tasks.toggleTask(task.id));
        if (task.done) return void run();
        setPopping(true);
        setTimeout(() => void run().finally(() => setPopping(false)), 240);
      }}
      style={[styles.tick, on ? { backgroundColor: c.accent } : { borderWidth: 1.6, borderColor: ring }]}
    >
      {on ? <Icon name="check" size={13} color={c.accentText} /> : null}
    </Pressable>
  );
}

export function TaskRow({ task, onPress, listName, showDue = true, depth = 0, steps }: { task: Task; onPress: () => void; listName?: string; showDue?: boolean; depth?: number; steps?: { done: number; total: number } }) {
  const c = useColors();
  const { settings } = useAmbient();
  const today = todayYmd();
  const overdue = !task.done && !!task.due && task.due < today;
  const meta: { icon: Parameters<typeof Icon>[0]["name"]; text: string; color?: string }[] = [];
  if (showDue && task.due) meta.push({ icon: "calendar", text: dueLabel(task.due, today) + (task.time ? ` · ${formatHm(task.time, settings.clock)}` : ""), ...(overdue ? { color: c.danger } : {}) });
  if (!showDue && task.time) meta.push({ icon: "clock", text: formatHm(task.time, settings.clock) });
  if (task.repeat !== "none") meta.push({ icon: "repeat", text: { daily: "Daily", weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" }[task.repeat] });
  if (steps?.total) meta.push({ icon: "list-checks", text: `${steps.done}/${steps.total}` });
  if (listName) meta.push({ icon: "list", text: listName });
  return (
    <Tap onPress={onPress} android_ripple={{ color: c.hover }} style={[styles.row, { paddingLeft: 14 + depth * 28 }]}>
      <View style={{ paddingTop: 1 }}>
        <Tick task={task} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={{ color: task.done ? c.faint : c.text, fontSize: 16, textDecorationLine: task.done ? "line-through" : "none" }}>{task.title || "Untitled task"}</Text>
        {meta.length || task.tags.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 10, rowGap: 2, marginTop: 3 }}>
            {meta.map((m) => (
              <View key={m.icon + m.text} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <Icon name={m.icon} size={12} color={m.color ?? c.muted} />
                <Text style={{ color: m.color ?? c.muted, fontSize: 12.5 }}>{m.text}</Text>
              </View>
            ))}
            {task.tags.map((t) => (
              <Text key={t} style={{ color: c.accent, fontSize: 12.5 }}>
                #{t}
              </Text>
            ))}
          </View>
        ) : null}
      </View>
    </Tap>
  );
}

const styles = StyleSheet.create({
  tick: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "flex-start", gap: 13, paddingRight: 14, paddingVertical: 11, borderRadius: 16 },
});
