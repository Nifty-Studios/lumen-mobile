// One task, to change: its title, day and time, repeat, reminder, priority, list, steps and notes.

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { addDays, parseYmd, today as todayYmd, ymd } from "@lumen/shared/calendar";
import { dueLabel, PRIORITIES, type Task } from "@lumen/shared/tasks";
import type { IconName } from "@lumen/shared/icons";
import { lumen } from "../db/lumen";
import { useLive } from "../data/hooks";
import { useAmbient } from "../ambient/AmbientProvider";
import { Icon } from "../components/Icon";
import { ChoiceSheet, type Choice } from "../components/Sheets";
import { formatHm } from "../components/Sticker";
import { Tick } from "../components/TaskRow";
import { FONTS, useColors } from "../theme";

const pad = (n: number) => String(n).padStart(2, "0");
const REMINDERS = [
  { value: 0, label: "At the time" },
  { value: 10, label: "10 minutes before" },
  { value: 60, label: "1 hour before" },
  { value: 1440, label: "1 day before" },
];

export default function TaskScreen() {
  const c = useColors();
  const { settings } = useAmbient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const data = useLive(async () => {
    const { lists, tasks } = await lumen.tasks.load();
    return { task: tasks.find((t) => t.id === id), lists, byId: new Map(tasks.map((t) => [t.id, t])) };
  }, [id]);
  const task = data?.task;
  const [title, setTitle] = useState<string>();
  const [notes, setNotes] = useState<string>();
  const [step, setStep] = useState("");
  const [sheet, setSheet] = useState<{ title: string; choices: Choice[] }>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!task || !data) return <View style={{ flex: 1, backgroundColor: c.bg }} />;

  const save = (input: Parameters<typeof lumen.tasks.updateTask>[1]) => void lumen.tasks.updateTask(task.id, input);
  const later = (input: Parameters<typeof lumen.tasks.updateTask>[1]) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => save(input), 400);
  };
  const editable = task.editable !== false;
  const steps = task.steps.map((s) => data.byId.get(s)).filter((s): s is Task => !!s);
  const today = todayYmd();

  const pickDay = () =>
    DateTimePickerAndroid.open({ value: task.due ? parseYmd(task.due) : new Date(), mode: "date", onChange: (e, d) => e.type === "set" && d && save({ due: ymd(d) }) });
  const pickTime = () => {
    const base = new Date();
    if (task.time) base.setHours(Number(task.time.slice(0, 2)), Number(task.time.slice(3)), 0, 0);
    DateTimePickerAndroid.open({ value: base, mode: "time", is24Hour: settings.clock === "24h", onChange: (e, d) => e.type === "set" && d && save({ time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }) });
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: c.bg }} contentContainerStyle={{ padding: 18, paddingBottom: 60 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <View style={{ flexDirection: "row", gap: 14, alignItems: "flex-start" }}>
        <View style={{ paddingTop: 8 }}>
          <Tick task={task} />
        </View>
        <TextInput
          value={title ?? task.title}
          editable={editable}
          multiline
          onChangeText={(t) => {
            setTitle(t);
            later({ title: t.replace(/\n/g, " ") });
          }}
          placeholder="Task"
          placeholderTextColor={c.faint}
          style={{ flex: 1, color: c.text, fontFamily: FONTS.serif, fontSize: 24, lineHeight: 30 }}
        />
      </View>

      <Prop icon="calendar" label="Day">
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {[
            ["Today", today],
            ["Tomorrow", addDays(today, 1)],
            ["Next week", addDays(today, 7)],
          ].map(([label, d]) => (
            <Pill key={label} on={task.due === d} label={label!} onPress={() => save({ due: d! })} />
          ))}
          <Pill on={!!task.due && ![today, addDays(today, 1), addDays(today, 7)].includes(task.due)} label={task.due ? dueLabel(task.due, today) : "Pick a day"} icon="calendar" onPress={pickDay} />
          {task.due ? <Pill on={false} label="No day" onPress={() => save({ due: null, time: null })} /> : null}
        </View>
      </Prop>
      {task.due ? (
        <Prop icon="clock" label="Time">
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pill on={!!task.time} label={task.time ? formatHm(task.time, settings.clock) : "Any time"} icon="clock" onPress={pickTime} />
            {task.time ? <Pill on={false} label="Any time" onPress={() => save({ time: null })} /> : null}
          </View>
        </Prop>
      ) : null}
      {task.due ? (
        <Prop icon="repeat" label="Repeat">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {(["none", "daily", "weekly", "monthly", "yearly"] as const).map((r) => (
              <Pill key={r} on={task.repeat === r} label={{ none: "Never", daily: "Daily", weekly: "Weekly", monthly: "Monthly", yearly: "Yearly" }[r]} onPress={() => save({ repeat: r })} />
            ))}
          </View>
        </Prop>
      ) : null}
      {task.due ? (
        <Prop icon="bell" label="Remind me">
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {REMINDERS.map((r) => {
              const on = task.reminders.includes(r.value);
              return <Pill key={r.value} on={on} label={r.label} onPress={() => save({ reminders: on ? task.reminders.filter((m) => m !== r.value) : [...task.reminders, r.value] })} />;
            })}
          </View>
        </Prop>
      ) : null}
      <Prop icon="flag" label="Priority">
        <View style={{ flexDirection: "row", gap: 8 }}>
          {PRIORITIES.map((p) => (
            <Pill key={p.value} on={task.priority === p.value} label={p.value ? p.label : "None"} onPress={() => save({ priority: p.value })} />
          ))}
        </View>
      </Prop>
      {!task.parentId ? (
        <Prop icon="list" label="List">
          <Pill
            on
            label={data.lists.find((l) => l.id === task.listId)?.name ?? "List"}
            icon="chevron-down"
            onPress={() =>
              setSheet({
                title: "Move to list",
                choices: data.lists
                  .filter((l) => l.spaceId === task.spaceId && l.editable !== false)
                  .map((l) => ({ label: l.name, icon: "list" as IconName, checked: l.id === task.listId, onPress: () => void lumen.tasks.moveTask(task.id, l.id) })),
              })
            }
          />
        </Prop>
      ) : null}
      {!task.parentId ? (
        <Prop icon="list-checks" label="Steps">
          {steps.map((s) => (
            <View key={s.id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 7 }}>
              <Tick task={s} />
              <Text style={{ flex: 1, color: s.done ? c.faint : c.text, fontSize: 15.5, textDecorationLine: s.done ? "line-through" : "none" }}>{s.title}</Text>
            </View>
          ))}
          {editable ? (
            <TextInput
              value={step}
              onChangeText={setStep}
              onSubmitEditing={() => {
                if (step.trim()) void lumen.tasks.createTask(task.id, { title: step.trim() });
                setStep("");
              }}
              submitBehavior="submit"
              placeholder="Add a step"
              placeholderTextColor={c.faint}
              style={[styles.input, { backgroundColor: c.hover, color: c.text }]}
            />
          ) : null}
        </Prop>
      ) : null}
      <Prop icon="sticky-note" label="Notes">
        <TextInput
          value={notes ?? task.notes}
          editable={editable}
          multiline
          onChangeText={(t) => {
            setNotes(t);
            later({ notes: t });
          }}
          placeholder="Anything to remember"
          placeholderTextColor={c.faint}
          style={[styles.input, { backgroundColor: c.hover, color: c.text, minHeight: 90, textAlignVertical: "top" }]}
        />
      </Prop>
      {editable ? (
        <Pressable
          onPress={() => {
            void lumen.tasks.deleteTask(task.id);
            router.back();
          }}
          style={{ flexDirection: "row", alignItems: "center", gap: 8, marginTop: 28, alignSelf: "flex-start", padding: 8 }}
        >
          <Icon name="trash" size={16} color={c.danger} />
          <Text style={{ color: c.danger, fontSize: 15 }}>Delete task</Text>
        </Pressable>
      ) : null}
      <ChoiceSheet title={sheet?.title} choices={sheet?.choices ?? []} onClose={() => setSheet(undefined)} />
    </ScrollView>
  );
}

function Prop({ icon, label, children }: { icon: IconName; label: string; children: ReactNode }) {
  const c = useColors();
  return (
    <View style={{ marginTop: 22 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 8 }}>
        <Icon name={icon} size={13} color={c.faint} />
        <Text style={{ color: c.faint, fontSize: 11.5, letterSpacing: 1.3, fontWeight: "600" }}>{label.toUpperCase()}</Text>
      </View>
      {children}
    </View>
  );
}

function Pill({ on, label, icon, onPress }: { on: boolean; label: string; icon?: IconName; onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} style={[styles.pill, { backgroundColor: on ? c.accentSoft : c.hover }]}>
      {icon ? <Icon name={icon} size={14} color={on ? c.accent : c.muted} /> : null}
      <Text style={{ color: on ? c.accent : c.text, fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 13 },
  input: { borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, fontSize: 15.5 },
});
