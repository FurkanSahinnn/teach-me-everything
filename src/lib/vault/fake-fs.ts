// In-memory, case-insensitive (like NTFS/APFS) file system for tests.
// Plugged in through `_setVaultFsForTests`; never imported by the app.

import type { VaultFsImpl } from "./fs-adapter";

type Entry = { path: string; content: string; mtimeMs: number };

const clean = (p: string): string => p.replace(/[\\/]+/g, "/").replace(/\/+$/, "");
const key = (p: string): string => clean(p).normalize("NFC").toLowerCase();
const parent = (p: string): string => clean(p).slice(0, clean(p).lastIndexOf("/"));

export function createFakeFs() {
  const files = new Map<string, Entry>();
  const dirs = new Map<string, string>([["", ""]]);
  let clock = 1_000;
  /** Links and junctions: everything but `lstat` follows them. */
  const links = new Map<string, { path: string; target: string }>();
  const follow = (path: string, last = true): string => {
    let parts = clean(path).split("/");
    for (let i = 1; i <= parts.length - (last ? 0 : 1); i++) {
      const hit = links.get(key(parts.slice(0, i).join("/")));
      if (hit) {
        parts = [...hit.target.split("/"), ...parts.slice(i)];
        i = 0;
      }
    }
    return parts.join("/");
  };

  const mkdirAll = (path: string): void => {
    const parts = clean(path).split("/");
    for (let i = 1; i <= parts.length; i++) {
      const dir = parts.slice(0, i).join("/");
      if (dir && !dirs.has(key(dir))) dirs.set(key(dir), dir);
    }
  };
  const put = (path: string, content: string, mtimeMs?: number): void => {
    mkdirAll(parent(path));
    clock += 1;
    files.set(key(path), { path: files.get(key(path))?.path ?? clean(path), content, mtimeMs: mtimeMs ?? clock });
  };
  const missing = (path: string): never => {
    throw new Error(`no such file: ${path} (os error 2)`);
  };

  const impl: VaultFsImpl = {
    writeTextFile: async (path, content) => {
      if (!dirs.has(key(parent(path)))) missing(parent(path));
      put(path, content);
    },
    mkdir: async (path) => mkdirAll(path),
    exists: async (path) => files.has(key(path)) || dirs.has(key(path)),
    readTextFile: async (path) => files.get(key(path))?.content ?? missing(path),
    stat: async (path) => {
      const file = files.get(key(path));
      if (!file && !dirs.has(key(path))) missing(path);
      return {
        size: file?.content.length ?? 0,
        mtimeMs: file?.mtimeMs ?? null,
        isDirectory: !file,
        isFile: !!file,
        isSymlink: false,
      };
    },
    lstat: async (path) => impl.stat(path), // replaced below, once links exist
    readDir: async (path) => {
      if (!dirs.has(key(path))) missing(path);
      const under = (p: string): boolean => key(parent(p)) === key(path);
      const entry = (p: string, isFile: boolean) => ({
        name: clean(p).slice(clean(p).lastIndexOf("/") + 1),
        isFile,
        isDirectory: !isFile,
        isSymlink: false,
      });
      return [
        ...[...dirs.values()].filter((d) => d && under(d)).map((d) => entry(d, false)),
        ...[...files.values()].filter((f) => under(f.path)).map((f) => entry(f.path, true)),
      ];
    },
    remove: async (path) => {
      if (!files.delete(key(path))) missing(path);
    },
    rename: async (from, to) => {
      const file = files.get(key(from)) ?? missing(from);
      if (!dirs.has(key(parent(to)))) missing(parent(to));
      files.delete(key(from));
      files.set(key(to), { ...file, path: clean(to) });
    },
    openDirectoryDialog: async () => null,
    documentDir: async () => "/docs",
    homeDir: async () => "/home",
    sep: () => "/",
  };

  const direct = { ...impl };
  impl.writeTextFile = (path, content) => direct.writeTextFile(follow(path), content);
  impl.mkdir = (path) => direct.mkdir(follow(path));
  impl.exists = (path) => direct.exists(follow(path));
  impl.readTextFile = (path) => direct.readTextFile(follow(path));
  impl.stat = (path) => direct.stat(follow(path));
  impl.rename = (from, to) => direct.rename(follow(from, false), follow(to, false));
  impl.remove = (path) => direct.remove(follow(path, false));
  impl.lstat = async (path) => {
    const at = follow(path, false);
    if (links.has(key(at))) {
      return { size: 0, mtimeMs: null, isDirectory: false, isFile: false, isSymlink: true };
    }
    return direct.stat(at);
  };
  impl.readDir = async (path) => {
    const at = follow(path);
    const here = [...links.values()]
      .filter((l) => key(parent(l.path)) === key(at))
      .map((l) => ({ name: l.path.slice(l.path.lastIndexOf("/") + 1), isFile: false, isDirectory: false, isSymlink: true }));
    return [...(await direct.readDir(at)), ...here];
  };

  return {
    impl,
    put,
    /** Puts a link at `path`, replacing whatever was there. */
    link: (path: string, target: string): void => {
      mkdirAll(parent(path));
      for (const k of [...files.keys()]) if (k === key(path) || k.startsWith(`${key(path)}/`)) files.delete(k);
      for (const k of [...dirs.keys()]) if (k === key(path) || k.startsWith(`${key(path)}/`)) dirs.delete(k);
      links.set(key(path), { path: clean(path), target: clean(target) });
    },
    read: (path: string): string | undefined => files.get(key(path))?.content,
    has: (path: string): boolean => files.has(key(path)),
    paths: (): string[] => [...files.values()].map((f) => f.path).sort(),
    del: (path: string): void => {
      for (const k of [...files.keys()]) if (k === key(path) || k.startsWith(`${key(path)}/`)) files.delete(k);
      for (const k of [...dirs.keys()]) if (k === key(path) || k.startsWith(`${key(path)}/`)) dirs.delete(k);
    },
    move: (from: string, to: string): void => {
      const file = files.get(key(from)) ?? missing(from);
      mkdirAll(parent(to));
      files.delete(key(from));
      files.set(key(to), { ...file, path: clean(to) });
    },
  };
}
