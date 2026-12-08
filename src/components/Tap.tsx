// A Pressable that answers a touch on both platforms: Android's ripple (android_ripple, as
// given), and on iPhone, which has no ripple, a quick dim while it's held.

import { Platform, Pressable, type PressableProps, type PressableStateCallbackType, type StyleProp, type ViewStyle } from "react-native";

const PRESSED = { opacity: 0.6 };

export function Tap({ style, ...props }: PressableProps) {
  if (Platform.OS !== "ios") return <Pressable style={style} {...props} />;
  const pressedStyle = (state: PressableStateCallbackType): StyleProp<ViewStyle> => [typeof style === "function" ? style(state) : style, state.pressed && PRESSED];
  return <Pressable style={pressedStyle} {...props} />;
}
