// Rebuilds the Rust spellchecker for Android (modules/lumen-spell) into its jniLibs folder.
// Needs the Android Rust targets, cargo-ndk and an NDK (see modules/lumen-spell/README.md).

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"));
const crate = path.join(here, "..", "modules", "lumen-spell", "rust");
const sdk = process.env.ANDROID_HOME ?? path.join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk");
const ndkRoot = path.join(sdk, "ndk");
const ndk = process.env.ANDROID_NDK_HOME ?? (existsSync(ndkRoot) ? path.join(ndkRoot, readdirSync(ndkRoot).sort().at(-1)) : undefined);
if (!ndk) throw new Error("No Android NDK found: set ANDROID_NDK_HOME.");
execFileSync("cargo", ["ndk", "-t", "arm64-v8a", "-t", "armeabi-v7a", "-t", "x86_64", "-P", "24", "-o", "../android/src/main/jniLibs", "build", "--release"], {
  cwd: crate,
  stdio: "inherit",
  env: { ...process.env, ANDROID_NDK_HOME: ndk },
});
