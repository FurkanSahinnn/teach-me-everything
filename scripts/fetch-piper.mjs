#!/usr/bin/env node
// Phase 11.A automation: download the platform-specific Piper TTS engine
// distribution and place its runtime files under
//   src-tauri/binaries/piper-<rust-target-triple>/
//
// Piper isn't a single static binary — the Windows release ships
// `piper.exe` plus `onnxruntime.dll`, `espeak-ng.dll`,
// `piper_phonemize.dll`, `libtashkeel_model.ort`, and the
// `espeak-ng-data/` dictionary. macOS/Linux mirror this with .dylib/.so
// equivalents. The engine only loads when those companions sit next to
// the executable, so we preserve the upstream folder layout and ship it
// to Tauri's resource directory via `bundle.resources` in
// `src-tauri/tauri.conf.json`. At runtime, `tts.rs` resolves
// `BaseDirectory::Resource` + `binaries/piper-<triple>/piper[.exe]` and
// spawns from inside that folder so the OS loader picks the DLLs up.
//
// Idempotent — exits fast if the binary is already present. Runs via the
// `postinstall` hook (so contributors and CI runners get it on
// `npm install`) and as a prefix to `tauri:dev` / `tauri:build`.
//
// Failure handling: on a non-CI machine exit 0 so a non-TTS contributor
// stays unblocked; in CI (`process.env.CI === "true"`) exit non-zero so a
// broken release build fails loudly instead of shipping without the
// engine.

import {
  createReadStream,
  existsSync,
  mkdirSync,
  chmodSync,
  rmSync,
  cpSync,
  createWriteStream,
} from "node:fs";
import { join, dirname, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";

// Pinned Piper release. When upstream cuts a new release, bump this and
// verify the asset filenames in `TARGETS` still match. The version is the
// GitHub tag without the leading "v".
const PIPER_VERSION = "2023.11.14-2";
const RELEASE_BASE = `https://github.com/rhasspy/piper/releases/download/${PIPER_VERSION}`;

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = join(SCRIPT_DIR, "..");
const BINARIES_DIR = join(ROOT_DIR, "src-tauri", "binaries");

// `process.platform-process.arch`  →  release asset metadata.
//   archive = filename on the GitHub release
//   sha256  = digest of that archive; upstream publishes none, so these were
//             computed from the 2023-11-14 assets. Update them with the version.
//   triple  = Rust target triple (used as the folder suffix)
//   exe     = name of the executable inside the extracted `piper/` folder
const TARGETS = {
  "win32-x64": {
    archive: "piper_windows_amd64.zip",
    sha256: "f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea",
    triple: "x86_64-pc-windows-msvc",
    exe: "piper.exe",
  },
  "darwin-arm64": {
    archive: "piper_macos_aarch64.tar.gz",
    sha256: "6b1eb03b3735946cb35216e063e7eebcc33a6bbf5dd96ec0217959bf1cdcb0cc",
    triple: "aarch64-apple-darwin",
    exe: "piper",
  },
  "darwin-x64": {
    archive: "piper_macos_x64.tar.gz",
    sha256: "ced85c0a3df13945b1e623b878a48fdc2854d5c485b4b67f62857cf551deaf8b",
    triple: "x86_64-apple-darwin",
    exe: "piper",
  },
  "linux-x64": {
    archive: "piper_linux_x86_64.tar.gz",
    sha256: "a50cb45f355b7af1f6d758c1b360717877ba0a398cc8cbe6d2a7a3a26e225992",
    triple: "x86_64-unknown-linux-gnu",
    exe: "piper",
  },
  "linux-arm64": {
    archive: "piper_linux_aarch64.tar.gz",
    sha256: "fea0fd2d87c54dbc7078d0f878289f404bd4d6eea6e7444a77835d1537ab88eb",
    triple: "aarch64-unknown-linux-gnu",
    exe: "piper",
  },
};

const IS_CI = process.env.CI === "true";

function log(msg) {
  console.log(`[fetch-piper] ${msg}`);
}

function warn(msg) {
  console.warn(`[fetch-piper] ! ${msg}`);
}

function fail(msg) {
  console.error(`[fetch-piper] x ${msg}`);
  process.exitCode = IS_CI ? 1 : 0;
}

async function downloadFile(url, destPath) {
  log(`downloading ${url}`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${res.statusText} for ${url}`);
  }
  const total = Number(res.headers.get("content-length") ?? 0);
  let received = 0;
  let lastPct = -10;

  const reader = res.body.getReader();
  const out = createWriteStream(destPath);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.length;
      out.write(Buffer.from(value));
      if (total > 0) {
        const pct = Math.floor((received / total) * 100);
        if (pct - lastPct >= 10) {
          log(`  ${pct}%  (${(received / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB)`);
          lastPct = pct;
        }
      }
    }
  } finally {
    out.end();
    await new Promise((resolve) => out.on("close", resolve));
  }
}

async function verifyArchive(archivePath, expected) {
  const hash = createHash("sha256");
  await pipeline(createReadStream(archivePath), hash);
  const actual = hash.digest("hex");
  if (actual !== expected) {
    throw new Error(`checksum mismatch for ${basename(archivePath)}: expected ${expected}, got ${actual}`);
  }
}

function extractArchive(archivePath, destDir) {
  log(`extracting ${basename(archivePath)}`);
  // Git for Windows puts GNU tar on PATH, so use Windows' ZIP-capable bsdtar explicitly.
  const command = process.platform === "win32"
    ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe")
    : "tar";
  const flags = archivePath.endsWith(".zip") ? "-xf" : "-xzf";
  const result = spawnSync(command, [flags, archivePath, "-C", destDir], { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} could not extract ${basename(archivePath)} (${result.signal ?? `exit ${result.status}`})`);
  }
}

function removeUnusedPiperTools(directory) {
  // The standalone eSpeak CLI lacks a library runpath on Linux. Piper
  // loads the adjacent eSpeak library directly and only needs its data.
  if (process.platform === "linux") {
    rmSync(join(directory, "espeak-ng"), { force: true });
  }
}

async function main() {
  const platformKey = `${process.platform}-${process.arch}`;
  const target = TARGETS[platformKey];

  if (!target) {
    warn(`Platform ${platformKey} not in target map; skipping Piper download.`);
    warn(`TTS will be unavailable at runtime on this platform.`);
    return;
  }

  const finalDir = join(BINARIES_DIR, `piper-${target.triple}`);
  const piperExePath = join(finalDir, target.exe);

  if (existsSync(piperExePath)) {
    removeUnusedPiperTools(finalDir);
    log(`already present: piper-${target.triple}/${target.exe} — skipping.`);
    return;
  }

  if (!existsSync(BINARIES_DIR)) {
    mkdirSync(BINARIES_DIR, { recursive: true });
  }

  const stagingDir = join(tmpdir(), `tme-piper-${Date.now()}`);
  mkdirSync(stagingDir, { recursive: true });

  try {
    const archivePath = join(stagingDir, target.archive);
    const archiveUrl = `${RELEASE_BASE}/${target.archive}`;

    await downloadFile(archiveUrl, archivePath);
    await verifyArchive(archivePath, target.sha256);
    extractArchive(archivePath, stagingDir);

    // Every official Piper archive extracts a top-level `piper/` folder
    // containing the executable plus its companion shared libraries and
    // `espeak-ng-data/` dictionary.
    const extractedRoot = join(stagingDir, "piper");
    if (!existsSync(extractedRoot)) {
      throw new Error(
        `expected 'piper/' folder inside ${target.archive} but found none — ` +
          `upstream archive layout may have changed`,
      );
    }
    if (!existsSync(join(extractedRoot, target.exe))) {
      throw new Error(
        `expected '${target.exe}' inside the extracted piper/ folder — ` +
          `upstream layout may have changed`,
      );
    }

    if (existsSync(finalDir)) {
      rmSync(finalDir, { recursive: true, force: true });
    }
    removeUnusedPiperTools(extractedRoot);
    // Keep relative library links pointed inside the copied Piper distribution.
    cpSync(extractedRoot, finalDir, { recursive: true, verbatimSymlinks: true });

    if (process.platform !== "win32") {
      chmodSync(piperExePath, 0o755);
    }

    log(`OK installed piper-${target.triple}/  (engine + libs + espeak-ng-data)`);
  } catch (e) {
    fail(
      `${e instanceof Error ? e.message : String(e)}\n` +
        `  Retry with: node scripts/fetch-piper.mjs`,
    );
  } finally {
    try {
      rmSync(stagingDir, { recursive: true, force: true });
    } catch {
      // best-effort cleanup
    }
  }
}

main();
