# lumen-spell

Lumen's spellchecker on Android: the Rust crate in `rust/` (the `spellbook` crate with the
bundled Hunspell dictionaries, the same as desktop's `src-tauri/src/spell.rs`) built into
`android/src/main/jniLibs/<abi>/liblumen_spell.so`, called from Kotlin over JNI.

The `.so` files are committed, so app builds (and EAS) need no Rust. After changing the crate
or its dictionaries, rebuild them from `mobile/`:

    pnpm spell-native

(needs `rustup target add aarch64-linux-android armv7-linux-androideabi x86_64-linux-android`,
`cargo install cargo-ndk`, and an NDK under `%LOCALAPPDATA%/Android/Sdk/ndk`).
