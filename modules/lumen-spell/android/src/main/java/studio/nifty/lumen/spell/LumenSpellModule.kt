package studio.nifty.lumen.spell

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Spellchecking for the editors, in native code. Every call is an AsyncFunction, so it runs on
 * Expo's background queue and the screen never waits for the dictionary.
 */
class LumenSpellModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("LumenSpell")

    AsyncFunction("warm") { variant: String -> NativeSpell.warm(variant) }

    AsyncFunction("misspelled") { variant: String, words: List<String> ->
      NativeSpell.misspelled(variant, words.toTypedArray()).toList()
    }

    AsyncFunction("suggest") { variant: String, word: String, max: Int ->
      NativeSpell.suggest(variant, word, max).toList()
    }

    AsyncFunction("personal") { words: List<String> -> NativeSpell.personal(words.toTypedArray()) }
  }
}
