// The spellchecker in native code (Rust, through the LumenSpell module), the same engine the
// computer uses. Android only; elsewhere, and in builds without the module, `available` is
// false and lib/spell.ts falls back to the JavaScript checker.

import { requireOptionalNativeModule } from "expo-modules-core";

interface NativeSpell {
  warm(variant: string): Promise<void>;
  misspelled(variant: string, words: string[]): Promise<string[]>;
  suggest(variant: string, word: string, max: number): Promise<string[]>;
  personal(words: string[]): Promise<void>;
}

export const nativeSpell = requireOptionalNativeModule<NativeSpell>("LumenSpell");
