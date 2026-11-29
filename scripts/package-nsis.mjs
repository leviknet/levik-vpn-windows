import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";

const require = createRequire(import.meta.url);
const template = join(dirname(require.resolve("app-builder-lib/package.json")), "templates", "nsis", "installSection.nsh");
const builder = join(dirname(require.resolve("electron-builder/package.json")), "cli.js");
const original = await readFile(template, "utf8");
const legacy = /\$\{if\} \$installMode == "all"\r?\n  !insertmacro uninstallOldVersion HKEY_CURRENT_USER\r?\n  !insertmacro handleUninstallResult HKEY_CURRENT_USER\r?\n\$\{endIf\}/g;
if ([...original.matchAll(legacy)].length !== 1) throw new Error("The pinned NSIS legacy uninstall section has changed");
// A machine installer cannot run a previous per-user uninstaller elevated.
// Leave its files and the existing per-user profile intact.
const confined = original.replace(legacy, "; Never execute HKCU uninstall commands from the machine installer.");
const preflight = await readFile(new URL("../build/check-installation.ps1", import.meta.url));
const compressed = gzipSync(preflight).toString("base64");
const head = compressed.slice(0, 700);
const tail = compressed.slice(700);
const launch = [
  "$ErrorActionPreference='Stop';$env:PSModulePath=$PSHOME+'\\Modules'",
  "$d=[Convert]::FromBase64String($env:LEVIK_PF_A+$env:LEVIK_PF_B)",
  "$s=[IO.Compression.GZipStream]::new([IO.MemoryStream]::new($d),[IO.Compression.CompressionMode]0)",
  "try{&([ScriptBlock]::Create([IO.StreamReader]::new($s).ReadToEnd()))}catch{exit 42}",
].join("\n");
const encodedPreflight = Buffer.from(launch, "utf16le").toString("base64");
if (encodedPreflight.length > 840 || tail.length > 700) throw new Error("The compiled NSIS preflight exceeds its safe length");
if (process.argv[2] === "--verify-preflight") {
  if (process.platform !== "win32") throw new Error("The installer preflight requires Windows PowerShell");
  const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
  execFileSync(powershell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", encodedPreflight], {
    env: { ...process.env, LEVIK_PF_A: head, LEVIK_PF_B: tail }, stdio: "inherit",
  });
  process.exit(0);
}
const temp = await mkdtemp(join(tmpdir(), "levik-nsis-"));
const include = join(temp, "preflight.nsh");
try {
  // The command is part of the installer. Elevated execution never reads a
  // PowerShell script from a directory writable by the current user.
  await writeFile(include, [
    `!define LEVIK_NSIS_CHECK "${encodedPreflight}"`,
    `!define LEVIK_NSIS_CHECK_HEAD "${head}"`,
    `!define LEVIK_NSIS_CHECK_TAIL "${tail}"`,
    "",
  ].join("\n"));
  await writeFile(template, confined);
  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [builder, "--win", "nsis", "--x64", ...process.argv.slice(2)], {
      stdio: "inherit", env: { ...process.env, LEVIK_NSIS_CHECK_INCLUDE: include },
    });
    child.once("error", reject);
    child.once("exit", (code) => code === 0 ? resolve() : reject(new Error(`NSIS packaging exited with code ${code}`)));
  });
} finally {
  try { await writeFile(template, original); }
  finally { await rm(temp, { recursive: true, force: true }); }
}
