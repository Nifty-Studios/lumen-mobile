// Writing projects on the phone: each with its words, today's progress and streak. The full
// studio (corkboard, outliner, compile) is on the desktop; here you write and keep track.

import { useState } from "react";
import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { KINDS, type ProjectKind } from "@lumen/shared/writing";
import type { IconName } from "@lumen/shared/icons";
import { lumen } from "../../db/lumen";
import { useLive } from "../../data/hooks";
import { Icon } from "../../components/Icon";
import { ChoiceSheet, NameDialog } from "../../components/Sheets";
import { FONTS, useColors } from "../../theme";
import { Tap } from "../../components/Tap";

export default function WritingHome() {
  const c = useColors();
  const data = useLive(async () => {
    const projects = await lumen.writing.projects();
    return Promise.all(projects.map(async (p) => ({ p, g: await lumen.writing.progress(p.id) })));
  }, []);
  const [picking, setPicking] = useState(false);
  const [kind, setKind] = useState<ProjectKind>();

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={data ?? []}
        keyExtractor={(d) => d.p.id}
        contentContainerStyle={{ padding: 14, paddingBottom: 60, gap: 10 }}
        ListHeaderComponent={
          <Pressable onPress={() => setPicking(true)} style={[styles.new, { backgroundColor: c.accent }]}>
            <Icon name="plus" size={18} color={c.accentText} />
            <Text style={{ color: c.accentText, fontSize: 15.5, fontWeight: "600" }}>New project</Text>
          </Pressable>
        }
        renderItem={({ item: { p, g } }) => (
          <Tap onPress={() => router.push(`/writing/${p.id}`)} android_ripple={{ color: c.active }} style={[styles.card, { backgroundColor: c.hover }]}>
            <View style={[styles.spine, { backgroundColor: c.accent }]} />
            <View style={[styles.icon, { backgroundColor: c.accentSoft }]}>
              <Icon name={(p.icon as IconName) ?? "book-open"} size={20} color={c.accent} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontFamily: FONTS.serif, fontSize: 19, color: c.text }} numberOfLines={1}>
                {p.title}
              </Text>
              <Text style={{ color: c.muted, fontSize: 13, marginTop: 2 }}>
                {(g?.total ?? 0).toLocaleString()} words
                {g?.todayTarget ? ` · ${g.today.toLocaleString()} / ${g.todayTarget.toLocaleString()} today` : g?.today ? ` · +${g.today.toLocaleString()} today` : ""}
                {g?.streak && g.streak > 1 ? ` · ${g.streak}-day streak` : ""}
              </Text>
            </View>
            <Icon name="chevron-right" size={18} color={c.faint} />
          </Tap>
        )}
        ListEmptyComponent={
          data ? (
            <Text style={{ color: c.muted, textAlign: "center", padding: 30, lineHeight: 21 }}>
              No projects yet. Start one here or on your computer: a novel, a thesis, a screenplay or your blog.
            </Text>
          ) : undefined
        }
      />
      <ChoiceSheet
        title={picking ? "What are you writing?" : undefined}
        choices={KINDS.map((k) => ({ label: k.name, icon: k.icon as IconName, onPress: () => setTimeout(() => setKind(k.id), 50) }))}
        onClose={() => setPicking(false)}
      />
      <NameDialog
        title={kind ? "Working title" : undefined}
        onSave={async (title) => {
          const space = await lumen.getSpace();
          if (!space || !kind) return;
          const id = await lumen.writing.createProject(space.id, { title, kind });
          router.push(`/writing/${id}`);
        }}
        onClose={() => setKind(undefined)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  new: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 16, paddingVertical: 13, marginBottom: 6 },
  card: { flexDirection: "row", alignItems: "center", gap: 14, borderRadius: 20, padding: 16, paddingLeft: 20, overflow: "hidden" },
  spine: { position: "absolute", left: 0, top: 0, bottom: 0, width: 5, opacity: 0.7 },
  icon: { width: 42, height: 42, borderRadius: 15, alignItems: "center", justifyContent: "center" },
});
