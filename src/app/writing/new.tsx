// A new writing project: pick a template (or a blank one), see what its Draft holds, name it.

import { useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { KINDS, PROJECT_TEMPLATES, TEMPLATE_GROUPS, templateOutline, type ProjectKind } from "@lumen/shared/writing";
import type { IconName } from "@lumen/shared/icons";
import { lumen } from "../../db/lumen";
import { Icon } from "../../components/Icon";
import { Tap } from "../../components/Tap";
import { FONTS, useColors } from "../../theme";
import { friendlyError } from "../../lib/errors";

export default function NewProject() {
  const c = useColors();
  const [templateId, setTemplateId] = useState("novel-chapters");
  const [blankKind, setBlankKind] = useState<ProjectKind>("novel");
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const create = async () => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      const space = await lumen.getSpace();
      if (!space) throw new Error("No workspace yet.");
      const blank = templateId === "blank";
      const id = await lumen.writing.createProject(space.id, { title: title.trim() || "Untitled project", template: templateId, ...(blank ? { kind: blankKind } : {}) });
      router.replace(`/writing/${id}`);
    } catch (e) {
      setError(friendlyError(e));
      setBusy(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 110 }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="Working title"
          placeholderTextColor={c.faint}
          returnKeyType="done"
          style={[styles.title, { backgroundColor: c.hover, color: c.text, fontFamily: FONTS.serif }]}
        />
        <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19, marginTop: 10, marginBottom: 4, paddingHorizontal: 4 }}>
          Start from a template or a blank project. You can rename, move or delete anything in it later.
        </Text>

        {TEMPLATE_GROUPS.map((g) => (
          <View key={g.id}>
            {g.id !== "blank" && <Text style={[styles.group, { color: c.faint }]}>{g.name.toUpperCase()}</Text>}
            {PROJECT_TEMPLATES.filter((t) => t.group === g.id).map((t) => {
              const picked = t.id === templateId;
              const outline = picked ? templateOutline(t, 10) : [];
              return (
                <Tap
                  key={t.id}
                  onPress={() => setTemplateId(t.id)}
                  android_ripple={{ color: c.active }}
                  style={[styles.card, { backgroundColor: picked ? c.accentSoft : c.hover, marginTop: g.id === "blank" ? 12 : 0 }]}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <Icon name={t.icon as IconName} size={20} color={picked ? c.accent : c.muted} />
                    <Text style={{ flex: 1, color: c.text, fontSize: 15.5, fontWeight: "600" }}>{t.name}</Text>
                    {picked ? <Icon name="check" size={17} color={c.accent} /> : null}
                  </View>
                  {picked ? (
                    <View style={{ marginTop: 8, paddingLeft: 32 }}>
                      <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19 }}>{t.blurb}</Text>
                      {t.group === "blank" ? (
                        <View style={styles.kinds}>
                          {KINDS.map((k) => (
                            <Pressable key={k.id} onPress={() => setBlankKind(k.id)} style={[styles.kind, { backgroundColor: blankKind === k.id ? c.accent : c.hover }]}>
                              <Icon name={k.icon as IconName} size={14} color={blankKind === k.id ? c.accentText : c.muted} />
                              <Text style={{ fontSize: 13, color: blankKind === k.id ? c.accentText : c.text }}>{k.short}</Text>
                            </Pressable>
                          ))}
                        </View>
                      ) : null}
                      {outline.map((l, i) => (
                        <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 7, paddingVertical: 2, paddingLeft: l.depth * 16, marginTop: i ? 0 : 8 }}>
                          <Icon name={l.folder ? "folder" : "file-text"} size={13} color={l.folder ? c.accent : c.faint} />
                          <Text style={{ color: c.text, fontSize: 13.5, fontWeight: l.folder ? "600" : "400" }} numberOfLines={1}>
                            {l.title}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : null}
                </Tap>
              );
            })}
          </View>
        ))}
        <Text style={{ color: c.faint, fontSize: 12.5, lineHeight: 18, marginTop: 14, paddingHorizontal: 4 }}>
          Folders group things; documents are where you write.
        </Text>
      </ScrollView>

      <View style={[styles.bar, { backgroundColor: c.bg }]}>
        {error ? <Text style={{ color: c.danger, fontSize: 13, marginBottom: 8 }}>{error}</Text> : null}
        <Pressable onPress={() => void create()} disabled={busy} style={[styles.create, { backgroundColor: c.accent, opacity: busy ? 0.6 : 1 }]}>
          {busy ? <ActivityIndicator color={c.accentText} /> : <Text style={{ color: c.accentText, fontSize: 15.5, fontWeight: "600" }}>Create project</Text>}
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { borderRadius: 16, paddingHorizontal: 16, paddingVertical: 13, fontSize: 19 },
  group: { fontSize: 11.5, fontWeight: "700", letterSpacing: 0.8, marginTop: 18, marginBottom: 6, paddingHorizontal: 4 },
  card: { borderRadius: 16, paddingHorizontal: 14, paddingVertical: 13, marginBottom: 6, overflow: "hidden" },
  kinds: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  kind: { flexDirection: "row", alignItems: "center", gap: 5, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 7 },
  bar: { position: "absolute", left: 0, right: 0, bottom: 0, padding: 14, paddingBottom: 18 },
  create: { borderRadius: 16, paddingVertical: 14, alignItems: "center", justifyContent: "center" },
});
