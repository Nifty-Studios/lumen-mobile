// The first-run question on the phone: "What do you need Lumen for?" Tick any of Tasks, Notes,
// Writing, Documents and Reading; the choice is saved to the account, so the desktop shows the same.

import { useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { modeOn, type Mode, type Modes } from "@lumen/shared/client";
import type { IconName } from "@lumen/shared/icons";
import { SkyCard } from "../ambient/SkyCard";
import { FONTS, useColors } from "../theme";
import { Icon } from "./Icon";

export const MODE_INFO: { id: Mode; icon: IconName; title: string; promise: string }[] = [
  { id: "tasks", icon: "circle-check-big", title: "Tasks", promise: "A calm to-do list with reminders. Type “call mum fri 5pm”." },
  { id: "notes", icon: "notebook-pen", title: "Notes", promise: "Pages for everything you want to keep, shared with friends." },
  { id: "writing", icon: "feather", title: "Writing", promise: "Books, scripts, theses and posts, with goals and a binder." },
  { id: "documents", icon: "file-text", title: "Documents", promise: "Edit Word documents, and open .docx and PDF files to change them." },
  { id: "reading", icon: "library", title: "Reading", promise: "Novels, PDFs and papers over your theme. Lumen keeps your page." },
];

export function ModeToggles({ value, onChange }: { value: Modes; onChange: (m: Modes) => void }) {
  const c = useColors();
  return (
    <View style={{ gap: 10 }}>
      {MODE_INFO.map((m) => {
        const on = modeOn(value, m.id);
        return (
          <Pressable
            key={m.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            onPress={() => onChange({ ...value, [m.id]: !on })}
            style={[styles.card, { backgroundColor: on ? c.accentSoft : c.hover }]}
          >
            <View style={[styles.icon, { backgroundColor: on ? c.accent : c.active }]}>
              <Icon name={m.icon} size={21} color={on ? c.accentText : c.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: FONTS.serif, fontSize: 19, color: c.text }}>{m.title}</Text>
              <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19, marginTop: 2 }}>{m.promise}</Text>
            </View>
            <View style={[styles.tick, { backgroundColor: on ? c.accent : c.active }]}>{on ? <Icon name="check" size={14} color={c.accentText} /> : null}</View>
          </Pressable>
        );
      })}
    </View>
  );
}

export function ModePicker({ initial, returning, onDone }: { initial: Modes; returning: boolean; onDone: (m: Modes) => Promise<void> }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const any = MODE_INFO.some((m) => modeOn(value, m.id));
  return (
    <View style={{ flex: 1, backgroundColor: c.tokens.skyBottom }}>
      <SkyCard height={insets.top + 190} bodyTop={insets.top + 60}>
        <View style={{ paddingHorizontal: 22, paddingTop: insets.top + 56 }}>
          <Text style={{ color: "#fff", opacity: 0.8, fontSize: 11.5, letterSpacing: 1.6, fontWeight: "600" }}>{returning ? "LUMEN 2.0" : "WELCOME"}</Text>
          <Text style={{ color: "#fff", fontFamily: FONTS.serif, fontSize: 30, lineHeight: 36, marginTop: 4 }}>What do you need Lumen for?</Text>
        </View>
      </SkyCard>
      <View style={[styles.sheet, { backgroundColor: c.bg }]}>
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 24 }}>
          <Text style={{ color: c.muted, fontSize: 14.5, lineHeight: 21, marginBottom: 16 }}>
            {returning ? "Lumen can now do more than notes. Tick what you'd like; your pages stay where they are." : "Tick as many as you like. You can change this any time in Settings."}
          </Text>
          <ModeToggles value={value} onChange={setValue} />
          <Pressable
            disabled={!any || busy}
            onPress={async () => {
              setBusy(true);
              try {
                await onDone(value);
              } finally {
                setBusy(false);
              }
            }}
            style={[styles.go, { backgroundColor: c.accent, opacity: any && !busy ? 1 : 0.4 }]}
          >
            <Text style={{ color: c.accentText, fontSize: 16, fontWeight: "600" }}>Continue</Text>
            <Icon name="arrow-right" size={17} color={c.accentText} />
          </Pressable>
          {!any ? <Text style={{ color: c.faint, textAlign: "center", marginTop: 10 }}>Pick at least one.</Text> : null}
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 22, padding: 16 },
  icon: { width: 44, height: 44, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  tick: { width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  sheet: { flex: 1, marginTop: -26, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: "hidden", elevation: 12 },
  go: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 18, paddingVertical: 15, marginTop: 22 },
});
