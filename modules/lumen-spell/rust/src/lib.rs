//! Lumen's spellchecker on Android, the same engine as on the computer (`spellbook`, Hunspell
//! dictionaries). The phone used to parse the dictionary in JavaScript on the thread that draws
//! the screen, which froze Lumen for seconds the first time a page opened, and checked words
//! there too. Here the dictionary is parsed once in native code, and Kotlin calls in from a
//! background thread (expo AsyncFunction), so nothing waits on it.

use std::collections::HashSet;
use std::sync::{OnceLock, RwLock};

use spellbook::Dictionary;

static EN_GB: OnceLock<Dictionary> = OnceLock::new();
static EN_US: OnceLock<Dictionary> = OnceLock::new();
/// The person's own words (kept in step with their account by the app).
static PERSONAL: RwLock<Option<HashSet<String>>> = RwLock::new(None);

pub fn dictionary(variant: &str) -> &'static Dictionary {
    if variant == "en-US" {
        EN_US.get_or_init(|| {
            Dictionary::new(include_str!("../dictionaries/en-us.aff"), include_str!("../dictionaries/en-us.dic"))
                .expect("the bundled en-US dictionary parses")
        })
    } else {
        EN_GB.get_or_init(|| {
            Dictionary::new(include_str!("../dictionaries/en-gb.aff"), include_str!("../dictionaries/en-gb.dic"))
                .expect("the bundled en-GB dictionary parses")
        })
    }
}

/// Curly apostrophes are typed far more often than the dictionary has them.
fn normal(word: &str) -> String {
    word.replace('\u{2019}', "'")
}

/// Words not worth checking: one letter, or anything with digits or underscores.
fn checkable(word: &str) -> bool {
    word.chars().count() > 1 && !word.chars().any(|c| c.is_ascii_digit() || c == '_')
}

fn known(dict: &Dictionary, personal: Option<&HashSet<String>>, word: &str) -> bool {
    personal.is_some_and(|p| p.contains(word) || p.contains(&word.to_lowercase())) || dict.check(word)
}

fn correct(dict: &Dictionary, personal: Option<&HashSet<String>>, word: &str) -> bool {
    let word = normal(word);
    known(dict, personal, &word) || (word.contains('-') && word.split('-').all(|part| part.is_empty() || known(dict, personal, part)))
}

/// The words in `words` that are misspelled.
pub fn misspelled(variant: &str, words: Vec<String>) -> Vec<String> {
    let dict = dictionary(variant);
    let personal = PERSONAL.read().ok();
    let personal = personal.as_ref().and_then(|p| p.as_ref());
    words.into_iter().filter(|w| checkable(w) && !correct(dict, personal, w)).collect()
}

/// Up to `max` corrections, best first.
pub fn suggest(variant: &str, word: &str, max: usize) -> Vec<String> {
    let mut out = Vec::new();
    dictionary(variant).suggest(&normal(word), &mut out);
    out.truncate(max);
    out
}

/// Replaces the person's own words.
pub fn set_personal(words: Vec<String>) {
    let set: HashSet<String> = words.iter().map(|w| normal(w)).collect();
    if let Ok(mut personal) = PERSONAL.write() {
        *personal = Some(set);
    }
}

// ---- JNI: studio.nifty.lumen.spell.NativeSpell -------------------------------------------------

mod jni_api {
    use jni::objects::{JClass, JObjectArray, JString};
    use jni::sys::{jint, jobjectArray};
    use jni::JNIEnv;

    fn strings(env: &mut JNIEnv, array: &JObjectArray) -> Vec<String> {
        let len = env.get_array_length(array).unwrap_or(0);
        let mut out = Vec::with_capacity(len as usize);
        for i in 0..len {
            if let Ok(obj) = env.get_object_array_element(array, i) {
                let s: JString = obj.into();
                if let Ok(v) = env.get_string(&s) {
                    out.push(v.into());
                }
                let _ = env.delete_local_ref(s);
            }
        }
        out
    }

    fn to_array(env: &mut JNIEnv, items: Vec<String>) -> jobjectArray {
        let Ok(class) = env.find_class("java/lang/String") else { return std::ptr::null_mut() };
        let Ok(array) = env.new_object_array(items.len() as i32, &class, jni::objects::JObject::null()) else { return std::ptr::null_mut() };
        for (i, item) in items.into_iter().enumerate() {
            if let Ok(s) = env.new_string(item) {
                let _ = env.set_object_array_element(&array, i as i32, &s);
                let _ = env.delete_local_ref(s);
            }
        }
        array.into_raw()
    }

    fn text(env: &mut JNIEnv, s: &JString) -> String {
        env.get_string(s).map(|v| v.into()).unwrap_or_default()
    }

    #[no_mangle]
    pub extern "system" fn Java_studio_nifty_lumen_spell_NativeSpell_warm(mut env: JNIEnv, _class: JClass, variant: JString) {
        let v = text(&mut env, &variant);
        super::dictionary(&v);
    }

    #[no_mangle]
    pub extern "system" fn Java_studio_nifty_lumen_spell_NativeSpell_misspelled(mut env: JNIEnv, _class: JClass, variant: JString, words: JObjectArray) -> jobjectArray {
        let v = text(&mut env, &variant);
        let list = strings(&mut env, &words);
        let out = super::misspelled(&v, list);
        to_array(&mut env, out)
    }

    #[no_mangle]
    pub extern "system" fn Java_studio_nifty_lumen_spell_NativeSpell_suggest(mut env: JNIEnv, _class: JClass, variant: JString, word: JString, max: jint) -> jobjectArray {
        let v = text(&mut env, &variant);
        let w = text(&mut env, &word);
        let out = super::suggest(&v, &w, max.max(0) as usize);
        to_array(&mut env, out)
    }

    #[no_mangle]
    pub extern "system" fn Java_studio_nifty_lumen_spell_NativeSpell_personal(mut env: JNIEnv, _class: JClass, words: JObjectArray) {
        let list = strings(&mut env, &words);
        super::set_personal(list);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn checks_both_spellings() {
        assert!(misspelled("en-GB", vec!["colour".into()]).is_empty());
        assert_eq!(misspelled("en-US", vec!["colour".into()]), vec!["colour".to_string()]);
        assert_eq!(misspelled("en-GB", vec!["helo".into(), "Hello".into(), "a".into(), "v2".into()]), vec!["helo".to_string()]);
        assert!(misspelled("en-GB", vec!["don\u{2019}t".into(), "well-known".into()]).is_empty());
    }

    #[test]
    fn personal_words_and_suggestions() {
        set_personal(vec!["niftyish".into()]);
        assert!(misspelled("en-GB", vec!["niftyish".into()]).is_empty());
        assert!(suggest("en-GB", "helo", 5).iter().any(|s| s == "hello"));
    }
}
