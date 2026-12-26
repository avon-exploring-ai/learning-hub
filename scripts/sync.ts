/**
 * One command to publish note changes to every device:
 * pull the vault repo (the phone may have saved videos), re-encrypt the
 * notes, then commit and push. If the notes folder is a git repo, a
 * snapshot of it is committed first so every sync can be undone.
 *
 *   npm run sync
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { DEFAULT_NOTES, DEFAULT_VAULT } from "./vault-cli.ts";

const vault = process.env.LH_VAULT_DIR ?? DEFAULT_VAULT;

function run(cmd: string, args: string[], cwd: string, allowFail = false) {
  const r = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if (r.status !== 0 && !allowFail) {
    console.error(`\nStopped: "${cmd} ${args.join(" ")}" failed.`);
    process.exit(r.status ?? 1);
  }
  return r.status === 0;
}

if (spawnSync("git", ["rev-parse", "--git-dir"], { cwd: DEFAULT_NOTES, stdio: "ignore" }).status === 0) {
  run("git", ["add", "-A"], DEFAULT_NOTES);
  const clean = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: DEFAULT_NOTES }).status === 0;
  if (!clean) run("git", ["commit", "--quiet", "-m", `Sync ${new Date().toISOString().slice(0, 16).replace("T", " ")}`], DEFAULT_NOTES);
}
run("git", ["pull", "--rebase", "--quiet"], vault);
run(process.execPath, [path.join(import.meta.dirname, "build-vault.ts"), "--out", vault], process.cwd());
run("git", ["add", "vault.json", "notes.bin"], vault);
const nothing = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: vault }).status === 0;
if (nothing) {
  console.log("Notes unchanged; nothing to push.");
} else {
  run("git", ["commit", "--quiet", "-m", "Update notes"], vault);
  run("git", ["push", "--quiet"], vault);
  console.log("Pushed. Devices pick up the change next time they open online.");
}
