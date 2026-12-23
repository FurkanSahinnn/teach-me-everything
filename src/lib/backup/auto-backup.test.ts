import { describe, expect, it, vi } from "vitest";
import { exportBackup } from "./export";
import { DEFAULT_AUTO_BACKUP_PREFS, type AutoBackupPrefs } from "./auto-backup-prefs";
import { isDue, runAutoBackup, type AutoBackupFs } from "./auto-backup";

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 23, 14, 5, 9).getTime();
const NEW_NAME = "tme-auto-2026-12-23_14-05-09.tmebak";
const DIR = "C:\\Users\\a\\Documents\\yedek";
const at = (name: string): string => `${DIR}\\${name}`;
const OLD = [1, 2, 3].map((d) => `tme-auto-2026-12-0${d}_10-00-00.tmebak`);

const prefs = (patch: Partial<AutoBackupPrefs> = {}): AutoBackupPrefs => ({
  ...DEFAULT_AUTO_BACKUP_PREFS,
  enabled: true,
  folder: DIR,
  ...patch,
});

type Disk = AutoBackupFs & {
  files: Map<string, string>;
  dirs: Set<string>;
  removed: string[];
  mtimes: Map<string, number>;
};

function disk(names: string[] = []): Disk {
  const files = new Map(names.map((n) => [at(n), "old"]));
  const dirs = new Set([DIR]);
  const removed: string[] = [];
  const mtimes = new Map<string, number>();
  const entry = (isDirectory: boolean, p: string) => ({
    isDirectory,
    isFile: !isDirectory,
    isSymlink: false,
    size: files.get(p)?.length ?? 0,
    mtimeMs: mtimes.get(p) ?? NOW,
  });
  return {
    files,
    dirs,
    removed,
    mtimes,
    stat: async (p) => (dirs.has(p) ? entry(true, p) : files.has(p) ? entry(false, p) : null),
    readDir: async (dir) =>
      [...files.keys(), ...dirs].filter((p) => p.startsWith(`${dir}\\`)).map((p) => p.slice(dir.length + 1)),
    writeTextFile: async (p, c) => void files.set(p, c),
    readTextFile: async (p) => {
      const c = files.get(p);
      if (c === undefined) throw new Error("missing");
      return c;
    },
    rename: async (a, b) => {
      files.set(b, files.get(a)!);
      files.delete(a);
    },
    remove: async (p) => {
      removed.push(p);
      files.delete(p);
    },
  };
}

// A real export with a matching hash, so the real import check runs.
async function payload(workspaces: number): Promise<Blob> {
  const { db } = await import("@/lib/db/schema");
  await db.workspaces.clear();
  for (let i = 0; i < workspaces; i += 1) {
    await db.workspaces.add({ id: `w${i}`, name: "n", createdAt: 1, updatedAt: 1 } as never);
  }
  return exportBackup();
}

const run = async (
  fs: AutoBackupFs,
  p: AutoBackupPrefs,
  opts: { workspaces?: number; exporter?: () => Promise<Blob> } = {},
) =>
  runAutoBackup({
    fs,
    now: NOW,
    prefs: p,
    exportBackup: opts.exporter ?? (() => payload(opts.workspaces ?? 1)),
  });

const finals = (d: Disk): string[] => [...d.files.keys()].sort();

describe("isDue", () => {
  it("is false when disabled or without a folder", () => {
    expect(isDue(prefs({ enabled: false }), NOW)).toBe(false);
    expect(isDue(prefs({ folder: "" }), NOW)).toBe(false);
  });
  it("is due without a previous run and after the interval", () => {
    expect(isDue(prefs(), NOW)).toBe(true);
    expect(isDue(prefs({ lastRunAt: NOW - 7 * DAY }), NOW)).toBe(true);
    expect(isDue(prefs({ lastRunAt: NOW - 7 * DAY + 1 }), NOW)).toBe(false);
  });
  it("is due when the clock moved backwards", () => {
    expect(isDue(prefs({ lastRunAt: NOW + DAY }), NOW)).toBe(true);
  });
});

describe("runAutoBackup", () => {
  it("writes a verified, timestamped file and records it", async () => {
    const d = disk();
    const result = await run(d, prefs());
    expect(result).toMatchObject({ ok: true, fileName: NEW_NAME });
    expect(result.patch).toEqual({ lastRunAt: NOW, lastError: null, files: [NEW_NAME], protectedFile: null });
    expect(finals(d)).toEqual([at(NEW_NAME)]);
    expect(JSON.parse(d.files.get(at(NEW_NAME))!).workspaces).toHaveLength(1);
  });

  it("never overwrites an existing file", async () => {
    const d = disk([NEW_NAME]);
    const result = await run(d, prefs());
    expect(result).toMatchObject({ ok: true, fileName: "tme-auto-2026-12-23_14-05-09-2.tmebak" });
    expect(d.files.get(at(NEW_NAME))).toBe("old");
  });

  it("prunes only listed files, oldest first, down to keep", async () => {
    const d = disk([...OLD, "mine.tmebak", "tme-auto-2020-01-01_00-00-00.tmebak"]);
    const result = await run(d, prefs({ keep: 2, files: OLD }));
    expect(d.removed).toEqual([at(OLD[0]!), at(OLD[1]!)]);
    expect(result.patch.files).toEqual([OLD[2], NEW_NAME]);
    expect(d.files.has(at("mine.tmebak"))).toBe(true);
  });

  it("forgets files the user moved, without counting them", async () => {
    const d = disk([OLD[2]!]);
    const result = await run(d, prefs({ keep: 2, files: OLD }));
    expect(d.removed).toEqual([]);
    expect(result.patch.files).toEqual([OLD[2], NEW_NAME]);
  });

  it("never deletes a directory or a name it could not have written", async () => {
    const d = disk(["notes.md"]);
    d.dirs.add(at(OLD[0]!));
    d.files.set(at("..\\x.tmebak"), "x");
    const result = await run(d, prefs({ keep: 1, files: [OLD[0]!, "notes.md", "..\\x.tmebak"] }));
    expect(d.removed).toEqual([]);
    expect(result.patch.files).toEqual([NEW_NAME]);
  });

  it("keeps everything when the library is empty and an older backup exists", async () => {
    const d = disk(OLD);
    const result = await run(d, prefs({ keep: 1, files: OLD }), { workspaces: 0 });
    expect(result.ok).toBe(false);
    expect(result.patch).toEqual({ lastError: "empty-library" });
    expect(d.removed.filter((p) => !p.includes(".part-"))).toEqual([]);
    expect(finals(d)).toEqual(OLD.map(at));
  });

  const failures: [string, (d: Disk) => void, string][] = [
    ["the disk is full", (d) => {
      d.writeTextFile = async (p, c) => {
        d.files.set(p, c.slice(0, 10));
        throw new Error("There is not enough space on the disk. (os error 112)");
      };
    }, "write-failed"],
    ["the read-back is cut short", (d) => {
      const read = d.readTextFile;
      d.readTextFile = async (p) => (await read(p)).slice(0, -5);
    }, "verify-failed"],
    ["the stored bytes are corrupt", (d) => {
      d.writeTextFile = async (p, c) => void d.files.set(p, c.replace('"tme"', '"xxx"'));
    }, "verify-failed"],
    ["the file is locked during rename", (d) => {
      d.rename = async () => {
        throw new Error("The process cannot access the file. (os error 32)");
      };
    }, "write-failed"],
    ["the folder is gone", (d) => void d.dirs.clear(), "folder-missing"],
    ["the folder cannot be checked", (d) => {
      d.stat = async () => {
        throw new Error("forbidden path");
      };
    }, "folder-missing"],
  ];

  it.each(failures)("when %s: no new backup, nothing old removed", async (_label, breakIt, code) => {
    const d = disk(OLD);
    breakIt(d);
    const result = await run(d, prefs({ keep: 1, files: OLD }));
    expect(result.ok).toBe(false);
    expect(result.patch.lastError?.split(":")[0]).toBe(code);
    expect(result.patch).not.toHaveProperty("lastRunAt");
    expect(result.patch).not.toHaveProperty("files");
    expect(finals(d)).toEqual(OLD.map(at));
  });

  it("does not count a leftover from a crash between write and rename", async () => {
    const d = disk([...OLD, "tme-auto-2026-12-20_10-00-00.tmebak.part-abc"]);
    const result = await run(d, prefs({ keep: 3, files: OLD }));
    expect(result.patch.files).toEqual([OLD[1], OLD[2], NEW_NAME]);
    expect(d.removed).toEqual([at(OLD[0]!)]);
    expect(d.files.has(at("tme-auto-2026-12-20_10-00-00.tmebak.part-abc"))).toBe(true);
  });

  it("does not export when the folder is gone", async () => {
    const d = disk();
    d.dirs.clear();
    const exporter = vi.fn();
    await run(d, prefs(), { exporter });
    expect(exporter).not.toHaveBeenCalled();
  });

  it("removes keys from a stored error", async () => {
    const result = await run(disk(), prefs(), {
      exporter: async () => {
        throw new Error("boom sk-abcdefghijklmnop");
      },
    });
    expect(result.patch.lastError).toBe("export-failed: boom •••");
  });

  it("keeps the new backup and says so when an old one cannot be deleted", async () => {
    const d = disk(OLD);
    d.remove = async () => {
      throw new Error("locked");
    };
    const result = await run(d, prefs({ keep: 1, files: OLD }));
    expect(result.ok).toBe(true);
    expect(result.patch).toEqual({
      lastRunAt: NOW,
      lastError: "prune-failed: locked",
      files: [...OLD, NEW_NAME],
      protectedFile: null,
    });
  });
});

const MB = (n: number): string => "x".repeat(n * 100_000);
const sizes = (d: Disk): number[] => finals(d).map((p) => Math.round(d.files.get(p)!.length / 100_000));

// Runs the engine once per day, keeping the prefs it returns, like the app does.
function library(keep: number) {
  const d = disk();
  let p = prefs({ keep });
  let now = NOW;
  return {
    d,
    prefs: () => p,
    // The export check is replaced so that size alone can be steered.
    back: async (megabytes: number) => {
      now += DAY;
      const result = await runAutoBackup({
        fs: d,
        now,
        prefs: p,
        exportBackup: async () => new Blob([MB(megabytes)]),
        verify: async () => ({ workspaceCount: 1 }),
      });
      p = { ...p, ...result.patch };
      return result;
    },
  };
}

describe("a library that shrank", () => {
  it("keeps the last big backup beside the newest one, however often it runs", async () => {
    const l = library(1);
    await l.back(10);
    const good = l.prefs().files[0]!;
    for (let i = 0; i < 6; i += 1) await l.back(1);
    expect(sizes(l.d)).toEqual([10, 1]);
    expect(l.prefs().protectedFile).toBe(good);
    expect(l.prefs().files).toContain(good);
  });

  it("keeps at most one extra file, the newest more than twice as large", async () => {
    const l = library(2);
    for (const size of [10, 10, 10, 1, 1, 1, 1]) await l.back(size);
    expect(sizes(l.d)).toEqual([10, 1, 1]);
  });

  it("does not protect a file that is only twice as large", async () => {
    const l = library(1);
    await l.back(2);
    await l.back(1);
    expect(sizes(l.d)).toEqual([1]);
    expect(l.prefs().protectedFile).toBeNull();
  });

  it("keeps the full backup when the library shrinks again and again", async () => {
    const l = library(1);
    for (const size of [30, 10, 3, 1]) await l.back(size);
    expect(sizes(l.d)).toEqual([30, 1]);
  });

  it("prefers the newest of the full backups to an even larger old one", async () => {
    const l = library(2);
    for (const size of [30, 28, 1, 1, 1]) await l.back(size);
    expect(sizes(l.d)).toEqual([28, 1, 1]);
  });

  it("prunes the protected file normally once the library has grown back", async () => {
    const l = library(1);
    await l.back(10);
    await l.back(1);
    await l.back(6);
    expect(sizes(l.d)).toEqual([6]);
    expect(l.prefs().protectedFile).toBeNull();
  });

  it("stops protecting a file the user removed", async () => {
    const l = library(1);
    await l.back(10);
    await l.back(1);
    l.d.files.delete(at(l.prefs().protectedFile!));
    await l.back(1);
    expect(sizes(l.d)).toEqual([1]);
    expect(l.prefs().protectedFile).toBeNull();
  });

  it("does not delete a file whose size cannot be read", async () => {
    const l = library(1);
    await l.back(1);
    const old = at(l.prefs().files[0]!);
    const stat = l.d.stat;
    l.d.stat = async (p) => {
      if (p === old) throw new Error("in use");
      return stat(p);
    };
    const result = await l.back(1);
    expect(result.ok).toBe(true);
    expect(l.d.files.has(old)).toBe(true);
    expect(l.prefs().files).toHaveLength(2);
  });

  it("deletes nothing when the new backup's size cannot be read", async () => {
    const l = library(1);
    await l.back(1);
    const stat = l.d.stat;
    l.d.stat = async (p) => {
      const info = await stat(p);
      return info && p.endsWith(".tmebak") && p.includes("2026-12-25") ? { ...info, size: Number.NaN } : info;
    };
    await l.back(1);
    expect(l.prefs().files).toHaveLength(2);
    expect(l.d.removed).toEqual([]);
  });
});

describe("leftovers of an interrupted run", () => {
  const stale = "tme-auto-2026-12-01_10-00-00.tmebak.part-ab12cd";
  const fresh = "tme-auto-2026-12-23_13-30-00.tmebak.part-ab12cd";
  const foreign = ["video.part-ab12cd", "tme-auto-2026-12-01_10-00-00.tmebak.part-ab12cd.bak", "notes.tmebak"];

  it("removes only its own old part files", async () => {
    const d = disk([stale, fresh, ...foreign]);
    d.mtimes.set(at(stale), NOW - 2 * 3_600_000);
    d.mtimes.set(at(fresh), NOW - 60_000);
    for (const name of foreign) d.mtimes.set(at(name), 0);
    d.dirs.add(at("tme-auto-2026-12-02_10-00-00.tmebak.part-zz"));
    await run(d, prefs());
    expect(d.removed).toEqual([at(stale)]);
  });

  it("still makes the backup when the folder cannot be listed", async () => {
    const d = disk();
    d.readDir = async () => {
      throw new Error("denied");
    };
    expect((await run(d, prefs())).ok).toBe(true);
  });
});
