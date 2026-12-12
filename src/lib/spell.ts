// One spellchecker for the app, on the native side: every page's editor is its own webview,
// and loading the dictionary there each time would stall the page. The editor asks
// `misspelled` and `suggest` through its async actions instead.

import { defaultSpelling, loadSpellchecker, type Spellchecker, type SpellingVariant } from "@lumen/shared/spell";
import { nativeSpell } from "../../modules/lumen-spell";
import { lumen } from "../db/lumen";

// In release builds the checker is Rust (modules/lumen-spell): the dictionary is parsed in
// native code and checks run off the JavaScript thread, so typing and scrolling never wait
// for it. The JavaScript checker below is only for builds without the module.

const listeners = new Set<() => void>();
let current: { variant: SpellingVariant; ready: Promise<Spellchecker> } | undefined;

const variant = (): SpellingVariant => {
  const s = lumen.getSettings().spelling;
  return s === "auto" ? defaultSpelling() : s;
};

export function spellchecker() {
  const v = variant();
  if (current?.variant !== v)
    current = {
      variant: v,
      // A beat after the page opens, so the parse doesn't hold up its first frames.
      ready: new Promise<void>((r) => setTimeout(r, 400))
        .then(() => loadSpellchecker(v))
        .then((s) => {
          s.setPersonal(lumen.dictionary.words());
          return s;
        }),
    };
  return current.ready;
}

lumen.dictionary.onChange((words) => {
  void current?.ready.then((s) => {
    s.setPersonal(words);
    listeners.forEach((l) => l());
  });
});
let lastSpelling = lumen.getSettings().spelling;
lumen.onSettings((s) => {
  if (s.spelling === lastSpelling) return;
  lastSpelling = s.spelling;
  listeners.forEach((l) => l());
});

/** The dictionary or the spelling changed: open editors check their words again. */
export function onSpellChange(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

let nativeReady: Promise<void> | undefined;
let nativeVariant: SpellingVariant | undefined;
function native() {
  const v = variant();
  if (!nativeReady || nativeVariant !== v) {
    nativeVariant = v;
    nativeReady = nativeSpell!.personal(lumen.dictionary.words()).then(() => nativeSpell!.warm(v));
  }
  return nativeReady.then(() => v);
}
if (nativeSpell) lumen.dictionary.onChange((words) => void nativeSpell!.personal(words).then(() => listeners.forEach((l) => l())));

/** Starts the dictionary loading ahead of the first page (a moment after Lumen opens). */
export function warmSpelling() {
  if (nativeSpell) void native().catch(() => {});
}

export const misspelled = async (words: string[]) => {
  if (!nativeSpell) return (await spellchecker()).misspelled(words);
  const v = await native();
  return nativeSpell.misspelled(v, words);
};
export const suggest = async (word: string) => {
  if (!nativeSpell) return (await spellchecker()).suggest(word);
  const v = await native();
  return nativeSpell.suggest(v, word, 5);
};
