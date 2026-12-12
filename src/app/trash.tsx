import { useState } from "react";
import { FlatList, Pressable, Text, View } from "react-native";
import { Stack, router } from "expo-router";
import { ChoiceSheet } from "../components/Sheets";
import { lumen } from "../db/lumen";
import { useLive } from "../data/hooks";
import { PageRow } from "../components/PageRow";
import { HomeButton } from "../components/HomeButton";
import { Icon } from "../components/Icon";
import { useColors } from "../theme";

export default function Trash() {
  const c = useColors();
  const pages = useLive(() => lumen.trashedPages(), []);
  // What "delete forever" is about to remove: every page in the trash, or one.
  const [forever, setForever] = useState<{ ids: string[] | "all"; title: string }>();

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {pages?.length ? (
                <Pressable onPress={() => setForever({ ids: "all", title: `Delete ${pages.length === 1 ? "this page" : `all ${pages.length} pages`} forever?` })} hitSlop={10} style={{ paddingHorizontal: 6, paddingVertical: 4 }}>
                  <Text style={{ color: c.danger, fontWeight: "600", fontSize: 15 }}>Empty</Text>
                </Pressable>
              ) : null}
              <HomeButton />
            </View>
          ),
        }}
      />
      <FlatList
        data={pages ?? []}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ paddingHorizontal: 8, paddingTop: 4 }}
        renderItem={({ item }) => (
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <View style={{ flex: 1 }}>
              <PageRow page={item} onPress={() => router.push(`/page/${item.id}`)} />
            </View>
            <Pressable
              onPress={() => lumen.setPageAlive(item.id, true)}
              hitSlop={8}
              style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, marginRight: 6, borderRadius: 12, backgroundColor: c.accentSoft }}
            >
              <Icon name="archive-restore" size={16} color={c.accent} />
              <Text style={{ color: c.accent, fontWeight: "600" }}>Restore</Text>
            </Pressable>
            <Pressable onPress={() => setForever({ ids: [item.id], title: "Delete this page forever?" })} hitSlop={8} style={{ padding: 8, marginRight: 4, borderRadius: 12 }} accessibilityLabel="Delete forever">
              <Icon name="x" size={18} color={c.muted} />
            </Pressable>
          </View>
        )}
        ListEmptyComponent={
          pages ? (
            <View style={{ alignItems: "center", padding: 40, gap: 10 }}>
              <Icon name="trash" size={28} color={c.faint} />
              <Text style={{ color: c.muted }}>Nothing in the trash.</Text>
            </View>
          ) : undefined
        }
      />
      <ChoiceSheet
        title={forever?.title}
        choices={[
          { label: "Delete forever, on every device", icon: "trash", danger: true, onPress: () => void (forever?.ids === "all" ? lumen.emptyTrash() : lumen.deleteForever(forever?.ids ?? [])) },
          { label: "Keep them", icon: "x", onPress: () => {} },
        ]}
        onClose={() => setForever(undefined)}
      />
    </View>
  );
}
