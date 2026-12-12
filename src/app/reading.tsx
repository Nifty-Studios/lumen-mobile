// Reading on the phone: open a file to read, pick up what was read lately (each entry removable)
// and the rest of the library (files opened to read; a long press puts one in the trash).

import { useCallback, useState } from "react";
import { FlatList, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect } from "expo-router";
import { pageTitle } from "@lumen/shared/client";
import { lumen } from "../db/lumen";
import { useLive } from "../data/hooks";
import { Icon } from "../components/Icon";
import { PageRow } from "../components/PageRow";
import { ReadingRows, useReadingList } from "../components/ReadingList";
import { ChoiceSheet, type Choice } from "../components/Sheets";
import { Tap } from "../components/Tap";
import { listLibrary, openToRead } from "../lib/documents";
import { FONTS, useColors } from "../theme";

export default function Reading() {
  const c = useColors();
  const recent = useReadingList();
  const [version, setVersion] = useState(0);
  useFocusEffect(useCallback(() => setVersion((v) => v + 1), []));
  const books = useLive(listLibrary, [version]);
  const [sheet, setSheet] = useState<{ title: string; choices: Choice[] }>();
  const seen = new Set((recent ?? []).map((r) => r.pageId));
  const shelf = (books ?? []).filter((b) => !seen.has(b.id));

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <FlatList
        data={shelf}
        keyExtractor={(b) => b.id}
        contentContainerStyle={{ padding: 12, paddingBottom: 60 }}
        ListHeaderComponent={
          <>
            <Tap onPress={() => void openToRead("read")} style={[styles.open, { backgroundColor: c.accent }]}>
              <Icon name="folder-open" size={18} color={c.accentText} />
              <Text style={{ color: c.accentText, fontSize: 15.5, fontWeight: "600" }}>Open a file to read</Text>
            </Tap>
            <Text style={{ color: c.muted, fontSize: 13.5, lineHeight: 19, textAlign: "center", marginTop: 8, marginBottom: 6 }}>PDF, ePub or Word. Read over your theme; Lumen keeps your place.</Text>
            {recent?.length ? (
              <>
                <Text style={[styles.section, { color: c.faint }]}>CONTINUE READING</Text>
                <View style={[styles.card, { backgroundColor: c.hover }]}>
                  <ReadingRows list={recent} />
                </View>
              </>
            ) : null}
            {shelf.length ? <Text style={[styles.section, { color: c.faint }]}>LIBRARY</Text> : null}
          </>
        }
        renderItem={({ item }) => (
          <PageRow
            page={item}
            subtitle={(item.format.book as { author?: string } | undefined)?.author || undefined}
            onPress={() => router.push(`/read/${item.id}`)}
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
        ListEmptyComponent={
          books && recent && !recent.length ? (
            <View style={{ alignItems: "center", padding: 30 }}>
              <Icon name="library" size={30} color={c.faint} />
              <Text style={{ color: c.text, fontFamily: FONTS.serif, fontSize: 18, marginTop: 10 }}>Nothing here yet</Text>
              <Text style={{ color: c.muted, textAlign: "center", lineHeight: 20, marginTop: 4 }}>Open a book or a document, choose Read, and it lands in your library.</Text>
            </View>
          ) : undefined
        }
      />
      <ChoiceSheet title={sheet?.title} choices={sheet?.choices ?? []} onClose={() => setSheet(undefined)} />
    </View>
  );
}

const styles = StyleSheet.create({
  open: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 16, paddingVertical: 13, marginTop: 4 },
  section: { fontSize: 11, letterSpacing: 1.5, fontWeight: "600", paddingHorizontal: 12, paddingTop: 18, paddingBottom: 6 },
  card: { borderRadius: 18, paddingVertical: 4 },
});
