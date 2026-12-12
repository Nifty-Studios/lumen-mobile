import { memo } from "react";
import { parse, SvgAst, type JsxAST } from "react-native-svg";
import { iconSvg, type IconName } from "@lumen/shared/icons";

// SvgXml parses its text on every mount, and a screen shows dozens of icons (a list row has two
// or three), so lists and screens spent their first frames parsing the same few icons. Parsed
// drawings are kept by name, size, colour and stroke and reused.
const cache = new Map<string, JsxAST | null>();
const MAX = 600;

function drawing(name: IconName, size: number, color: string, strokeWidth: number) {
  const key = `${name}|${size}|${color}|${strokeWidth}`;
  let ast = cache.get(key);
  if (ast === undefined) {
    ast = parse(iconSvg(name, { size, color, strokeWidth }));
    if (cache.size >= MAX) cache.delete(cache.keys().next().value!);
    cache.set(key, ast);
  }
  return ast;
}

/** An outline icon from the shared set. */
export const Icon = memo(function Icon({ name, size = 20, color, strokeWidth = 1.75 }: { name: IconName; size?: number; color: string; strokeWidth?: number }) {
  return <SvgAst ast={drawing(name, size, color, strokeWidth)} override={{ width: size, height: size }} />;
});
