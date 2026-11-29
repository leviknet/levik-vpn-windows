import { readFile, writeFile } from "node:fs/promises";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const preflight = await readFile(new URL("../build/check-installation.ps1", import.meta.url), "utf8");
const encodedPreflight = Buffer.from(preflight, "utf16le").toString("base64");

const require = createRequire(import.meta.url);
const template = join(dirname(require.resolve("app-builder-lib/package.json")), "templates", "nsis", "installSection.nsh");
const builder = join(dirname(require.resolve("electron-builder/package.json")), "cli.js");
const original = await readFile(template, "utf8");
const legacy = /\$\{if\} \$installMode == "all"\r?\n  !insertmacro uninstallOldVersion HKEY_CURRENT_USER\r?\n  !insertmacro handleUninstallResult HKEY_CURRENT_USER\r?\n\$\{endIf\}/g;
if ([...original.matchAll(legacy)].length !== 1) throw new Error("The pinned NSIS legacy uninstall section has changed");
// A machine installer cannot run a previous per-user uninstaller elevated.
// Leave its files and the existing per-user profile intact.
const confined = original.replace(legacy, "; Never execute HKCU uninstall commands from the machine installer.");
try {
  await writeFile(template, confined);
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [builder, "--win", "nsis", "--x64", ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, LEVIK_NSIS_CHECK: encodedPreflight } });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`NSIS packaging exited with code ${code}`)));
  });
} finally {
  await writeFile(template, original);
}
