// EAS cloud builds upload only this folder, but the app depends on ../shared ("link:../shared").
// Before EAS installs packages, this fetches lumen-shared next to the project, at the ref in
// LUMEN_SHARED_REF (a branch, tag or commit; main by default). Push shared first, so the build
// gets the same code as your machine. Local builds have ../shared already and skip this.

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const target = resolve(join(here, "..", "..", "shared"));
if (!process.env.EAS_BUILD) {
  console.log("Not an EAS build: using the local ../shared.");
  process.exit(0);
}
if (existsSync(join(target, "package.json"))) {
  console.log(`shared is already at ${target}`);
  process.exit(0);
}
const ref = process.env.LUMEN_SHARED_REF || "main";
const run = (...args) => execFileSync("git", args, { stdio: "inherit" });
run("init", "-q", target);
run("-C", target, "fetch", "-q", "--depth", "1", "https://github.com/Nifty-Studios/lumen-shared.git", ref);
run("-C", target, "checkout", "-q", "FETCH_HEAD");
console.log(`Fetched lumen-shared ${ref} into ${target}`);
