// The way back Home from anywhere: a house in the top bar of every screen.

import { Pressable } from "react-native";
import { router } from "expo-router";
import { Icon } from "./Icon";
import { useColors } from "../theme";

export function goHome() {
  if (router.canDismiss()) router.dismissAll();
  else router.replace("/");
}

export function HomeButton({ color }: { color?: string }) {
  const c = useColors();
  return (
    <Pressable onPress={goHome} hitSlop={8} accessibilityLabel="Home" style={({ pressed }) => ({ padding: 8, borderRadius: 20, opacity: pressed ? 0.6 : 1 })}>
      <Icon name="house" size={20} color={color ?? c.text} />
    </Pressable>
  );
}
