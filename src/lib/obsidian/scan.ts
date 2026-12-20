import { parseMarkdown, buildVaultIndex, parent } from "./markdown";
import { sha256Hex } from "@/lib/vault/hash";

function joinPath(root: string, path: string) {
  return path ? root.replace(/[\\/]+$/, "") + "/" + path : root;
}

export function overlaps(a: string | null, b: string | null) {
  if (!a || !b) return false;
  const normalize = (s: string) => s.replace(/\\/g, "/").replace(/\/+$/, "").normalize("NFC").toLowerCase() + "/";
  return normalize(a).startsWith(normalize(b)) || normalize(b).startsWith(normalize(a));
}

export type Entry = {
  path: string;
  size: number;
  modified: number;
  created?: number;
  read: () => Promise<Blob>;
};

export type Folder = {
  name: string;
  root: string | null;
  entries: Entry[];
  skipped: string[];
};

const formats: Record<string, string> = {
  md: "text/markdown", png: "image/png", jpeg: "image/jpeg", jpg: "image/jpeg",
  gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp", pdf: "application/pdf",
};

export function safePath(path: string): boolean {
  return path.split("/").every((part) => !!part && !part.startsWith(".") && !/[\\:\0]/.test(part));
}

export function webFolder(files: File[]): Folder {
  const name = files[0]?.webkitRelativePath.split("/")[0] ?? "";
  const entries: Entry[] = [];
  for (const file of files) {
    if (!name || !file.webkitRelativePath.startsWith(name + "/")) continue;
    const path = file.webkitRelativePath.slice(name.length + 1);
    if (safePath(path)) entries.push({ path, size: file.size, modified: file.lastModified, read: async () => file });
  }
  return { name, root: null, entries, skipped: [] };
}

function included(path: string, selection: Selection) {
  return !selection.excluded.some((dir) => dir === "" ? !parent(path) : path.startsWith(dir + "/"));
}

export async function desktopFolder(root: string, signal?: AbortSignal, selection?: Selection): Promise<Folder> {
  const fs = await import("@tauri-apps/plugin-fs");
  const entries: Entry[] = [];
  const skipped: string[] = [];
  const queue = [""];
  const name = root.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || "Obsidian";
  if ((await fs.lstat(root)).isSymlink) throw new Error("Select the original folder.");
  while (queue.length) {
    signal?.throwIfAborted();
    const dir = queue.pop()!;
    const children = await fs.readDir(joinPath(root, dir)).catch((error) => {
      if (!dir) throw error;
      skipped.push(dir);
      return [];
    });
    for (const child of children) {
      signal?.throwIfAborted();
      const path = dir ? dir + "/" + child.name : child.name;
      if (!safePath(path) || child.name.includes("/")) continue;
      if (selection && (child.isDirectory ? selection.excluded.includes(path) : !included(path, selection))) continue;
      if (child.isSymlink) { skipped.push(path); continue; }
      if (child.isDirectory) { queue.push(path); continue; }
      if (!child.isFile) continue;
      const full = joinPath(root, path);
      const info = await fs.lstat(full).catch(() => null);
      if (!info?.isFile || info.isSymlink) { skipped.push(path); continue; }
      entries.push({
        path, size: info.size, modified: info.mtime?.getTime() ?? 0,
        ...(info.birthtime ? { created: info.birthtime.getTime() } : {}),
        read: async () => {
          const now = await fs.lstat(full);
          if (now.isSymlink || !now.isFile || now.size !== info.size ||
            now.mtime?.getTime() !== info.mtime?.getTime()) throw new Error("File changed");
          return new Blob([Uint8Array.from(await fs.readFile(full))]);
        },
      });
    }
  }
  return { root, name, entries, skipped };
}

export type Scanned = Entry & {
  mime: string;
  content?: string;
  hash?: string;
  aliases: string[];
  tags: string[];
  refs: string[];
};

export type Issue = {
  path: string;
  // "missing" is a link target absent from the selection. "gone" never comes
  // from a scan: it labels files a connected vault's last sync no longer found.
  reason: "read" | "unsupported" | "canvas" | "bases" | "large" | "yaml" | "missing" | "gone" | "ambiguous" | "changed";
  ref?: string;
};

// Only the file name carries an extension: a dotted folder such as
// "v1.2/README", or a file named just "md", has none.
function extension(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

// Obsidian's own formats get a named reason so the report can say what was
// left out instead of lumping them in with arbitrary unsupported files.
function unsupportedReason(ext: string): Issue["reason"] {
  if (ext === "canvas") return "canvas";
  if (ext === "base") return "bases";
  return "unsupported";
}

export type Scan = Pick<Folder, "name" | "root"> & { files: Scanned[]; issues: Issue[] };

export async function scanFolder(folder: Folder, signal?: AbortSignal, progress?: (done: number) => void): Promise<Scan> {
  const files: Scanned[] = [];
  const issues: Issue[] = folder.skipped.map((path) => ({ path, reason: "read" }));
  const unique = new Set<string>();
  for (const [i, entry] of folder.entries.entries()) {
    signal?.throwIfAborted();
    if (i % 32 === 0) progress?.(i);
    const { path, size } = entry;
    if (!safePath(path) || unique.has(path)) continue;
    unique.add(path);
    const ext = extension(path);
    const mime = Object.hasOwn(formats, ext) ? formats[ext] : undefined;
    if (!mime) { issues.push({ path, reason: unsupportedReason(ext) }); continue; }
    if (size > (ext === "md" ? 5 : 50) * 1024 * 1024) {
      issues.push({ path, reason: "large" });
      continue;
    }
    if (ext !== "md") {
      files.push({ ...entry, mime, tags: [], aliases: [], refs: [] });
      continue;
    }
    try {
      const content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true })
        .decode(await (await entry.read()).arrayBuffer());
      const { invalidYaml, ...meta } = parseMarkdown(content);
      if (invalidYaml) issues.push({ path, reason: "yaml" });
      files.push({ ...entry, mime, content, hash: await sha256Hex(content), ...meta });
    } catch {
      issues.push({ path, reason: "read" });
    }
  }
  return { name: folder.name, root: folder.root, files, issues };
}

export type Selection = { excluded: string[]; attachments: boolean };

export function selectFiles(scan: Scan, selection: Selection): Scan {
  const selected = (path: string) => included(path, selection);
  const files = scan.files.filter((f) => selected(f.path) && (f.content !== undefined || selection.attachments));
  const issues = scan.issues.filter((i) => selected(i.path));
  const resolve = buildVaultIndex(files);
  for (const file of files) {
    for (const ref of file.refs) {
      const hits = resolve(file.path, ref);
      if (hits.length !== 1) issues.push({ path: file.path, reason: hits.length ? "ambiguous" : "missing", ref });
    }
  }
  return { ...scan, files, issues };
}
