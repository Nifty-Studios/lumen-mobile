// Documents on the phone: Word-style documents (pages with `format.document`), made here or on a
// computer, or opened from Word and PDF files. They open in the editor, which takes the screen.

import { useCallback, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { pageTitle } from "@lumen/shared/client";
import { lumen } from "../db/lumen";
import { useLive } from "../data/hooks";
import { Icon } from "../components/Icon";
import { PageRow } from "../components/PageRow";
import { ChoiceSheet, type Choice } from "../components/Sheets";
import { Tap } from "../components/Tap";
import { createDocument, listDocuments, openToRead } from "../lib/documents";
import { useColors } from "../theme";

function edited(t: number) {
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export default function Documents() {
  const c = useColors();
  const [version, setVersion] = useState(0);
  useFocusEffect(useCallback(() => setVersion((v) => v + 1), []));
  const docs = useLive(listDocuments, [version]);
  const [sheet, setSheet] = useState<{ title: string; choices: Choice[] }>();
  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={docs ?? []}
        keyExtractor={(d) => d.id}
        contentContainerStyle={{ padding: 12, paddingBottom: 60 }}
        ListHeaderComponent={
          <View style={{ flexDirection: "row", gap: 10, marginBottom: 10, marginTop: 4 }}>
            <Tap onPress={() => void createDocument().then((id) => router.push(`/document/${id}`))} style={[styles.button, { backgroundColor: c.accent }]}>
              <Icon name="file-plus" size={18} color={c.accentText} />
              <Text style={{ color: c.accentText, fontSize: 15, fontWeight: "600" }}>New document</Text>
            </Tap>
            <Tap onPress={() => void openToRead("edit")} style={[styles.button, { backgroundColor: c.hover }]}>
              <Icon name="folder-open" size={18} color={c.text} />
              <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }}>Open a file</Text>
            </Tap>
          </View>
        }
        renderItem={({ item }) => (
          <PageRow
            page={item}
            subtitle={edited(item.last_edited_time)}
            onPress={() => router.push(`/document/${item.id}`)}
            onLongPress={() =>
              setSheet({
                title: pageTitle(item),
                choices: [
                  { label: "Read", icon: "book-open", onPress: () => router.push(`/read/${item.id}`) },
                  { label: "Move to trash", icon: "trash", danger: true, onPress: () => void lumen.setPageAlive(item.id, false).then(() => setVersion((v) => v + 1)) },
                ],
              })
            }
          />
        )}
        ListEmptyComponent={docs ? <Text style={{ color: c.muted, textAlign: "center", padding: 30, lineHeight: 21 }}>Documents you make, or open from Word and PDF files, show up here.</Text> : undefined}
      />
      <ChoiceSheet title={sheet?.title} choices={sheet?.choices ?? []} onClose={() => setSheet(undefined)} />
    </View>
  );
}

const styles = StyleSheet.create({
  button: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 16, paddingVertical: 13 },
});
