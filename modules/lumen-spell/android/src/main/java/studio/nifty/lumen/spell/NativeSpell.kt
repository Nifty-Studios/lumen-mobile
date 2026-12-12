package studio.nifty.lumen.spell

/** The Rust spellchecker (rust/src/lib.rs), loaded once. */
internal object NativeSpell {
  init {
    System.loadLibrary("lumen_spell")
  }

  @JvmStatic external fun warm(variant: String)
  @JvmStatic external fun misspelled(variant: String, words: Array<String>): Array<String>
  @JvmStatic external fun suggest(variant: String, word: String, max: Int): Array<String>
  @JvmStatic external fun personal(words: Array<String>)
}
