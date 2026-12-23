// Randomised check of the sync engine's safety rules. Deterministic: a failure
// names its seed; `VAULT_FUZZ_SEED=<n>` replays it, `VAULT_FUZZ_RUNS` and
// `VAULT_FUZZ_STEPS` widen the search.

import { afterAll, beforeAll, expect, it } from "vitest";
import { db } from "@/lib/db/schema";
import { createNoteFolder, renameNoteFolder } from "@/lib/db/note-folders";
import { createNote, deleteNote, listNotesByWorkspace, updateNote } from "@/lib/db/notes";
import { createWorkspace } from "@/lib/db/workspaces";
import { _setVaultFsForTests } from "./fs-adapter";
import { createFakeFs } from "./fake-fs";
import { createVaultSync, type VaultReport } from "./engine";
import type { ConflictPolicy } from "./conflict-policy";

const RUNS = Number(process.env.VAULT_FUZZ_RUNS ?? 250);
const ONLY = process.env.VAULT_FUZZ_SEED;
const STEPS = Number(process.env.VAULT_FUZZ_STEPS ?? 14);
const NAMES = ["A", "B", "C"];
const OUTSIDE = ["/elsewhere/keep.md", "/v/loose.md", "/v/Mine/keep.md"];

function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const tokensIn = (text: string): string[] => text.match(/tk\d+/g) ?? [];

beforeAll(async () => {
  await db.delete();
  await db.open();
});
afterAll(async () => {
  _setVaultFsForTests(null);
  await db.delete();
});

async function run(seed: number): Promise<void> {
  const rand = prng(seed);
  const pick = <T>(list: readonly T[]): T | undefined => list[Math.floor(rand() * list.length)];
  const fs = createFakeFs();
  // fake-indexeddb slows down as cleared rows pile up: start over now and then.
  if (seed % 25 === 0) {
    await db.delete();
    await db.open();
  }
  await Promise.all(
    [db.workspaces, db.notes, db.noteFolders, db.sources, db.vaultFiles, db.vaultWorkspaces].map((t) => t.clear()),
  );
  for (const path of OUTSIDE) fs.put(path, "outside\n");

  const events: string[] = [];
  const linked = new Set<string>();
  const touched: string[] = [];
  const seenByEngine = (...paths: string[]) => {
    touched.push(...paths);
    events.push(...paths);
  };
  _setVaultFsForTests({
    ...fs.impl,
    writeTextFile: async (path, content) => {
      await fs.impl.writeTextFile(path, content);
      seenByEngine(path);
    },
    rename: async (from, to) => {
      await fs.impl.rename(from, to);
      seenByEngine(from, to);
    },
    remove: async (path, opts) => {
      await fs.impl.remove(path, opts);
      seenByEngine(path);
    },
  });

  const ws = (await createWorkspace({ name: "Ders", color: "#000", initials: "D" })).id;
  const policy: ConflictPolicy = (["lww", "lww", "always-disk", "always-dexie"] as const)[seed % 4]!;
  const open = () =>
    createVaultSync({ workspaceId: ws, root: "/v", getPolicy: () => policy, conflictLabel: () => "conflict" });
  let engine = open();

  const required = new Set<string>();
  const offered: string[] = []; // losers the user can still undo to
  const notes = new Set<string>();
  const deleted = new Set<string>();
  const dirty = new Set<string>();
  const trail: string[] = [];
  let serial = 0;
  let clock = 0;
  const token = () => {
    const next = `tk${(serial += 1)}`;
    required.add(next);
    return next;
  };
  const release = (text: string) => tokensIn(text).forEach((t) => required.delete(t));
  const body = (title: string) => `# ${title}\n${token()}`;

  const diskFiles = () => fs.paths().filter((p) => p.startsWith("/v/Ders/") && !p.includes("/.trash/"));
  const appNotes = () => listNotesByWorkspace(ws).then((l) => l.sort((a, b) => (a.id < b.id ? -1 : 1)));
  // Ids are random, so ordering by them would break replay: order by content.
  const anyNote = async () => pick((await appNotes()).sort((a, b) => a.content.localeCompare(b.content)));
  const folders = async () => (await db.noteFolders.toArray()).sort((a, b) => a.name.localeCompare(b.name));
  const newPath = (): string | undefined => {
    const path = `/v/Ders/${pick(["", "", "Sub/", "Deep/"])}${pick([...NAMES, "M", "N"])}.md`;
    const behindLink = [...linked].some((l) => path === l || path.startsWith(`${l}/`));
    return fs.has(path) || behindLink ? undefined : path;
  };
  // Saved "now" or long ago, so last-write-wins goes both ways.
  const mtime = () => (rand() < 0.5 ? Date.now() + 60_000 + (clock += 1) : 10_000 + (clock += 1));

  const foreign = () => fs.paths().filter((p) => !p.startsWith("/v/Ders/")).map((p) => [p, fs.read(p)]);
  let outside = foreign();
  const unexpected = (report: VaultReport) => report.errors.filter((e) => !e.message.includes("is a link"));

  const check = async (report: VaultReport) => {
    expect(foreign(), "outside changed").toEqual(outside);
    offered.push(...report.conflicts.filter((c) => c.keep === "undo").map((c) => c.loserContent));
    expect(unexpected(report), "errors").toEqual([]);
    const ids = new Set((await appNotes()).map((n) => n.id));
    for (const id of notes) if (!deleted.has(id)) expect(ids.has(id), `note vanished`).toBe(true);
    ids.forEach((id) => notes.add(id));
  };

  const ops: Record<string, () => Promise<void>> = {
    appCreate: async () => {
      const folder = rand() < 0.3 ? pick(await folders()) : undefined;
      const n = await createNote({ workspaceId: ws, folderId: folder?.id ?? null, content: body(pick(NAMES)!) });
      notes.add(n.id);
      dirty.add(n.id);
    },
    appEdit: async () => {
      const n = await anyNote();
      if (!n) return;
      release(n.content);
      await updateNote(n.id, { content: body(n.title) });
      dirty.add(n.id);
    },
    appTitle: async () => {
      const n = await anyNote();
      if (!n) return;
      const title = pick([...NAMES, "a", "D"])!;
      await updateNote(n.id, { content: n.content.replace(/^#.*$/m, `# ${title}`) });
      dirty.add(n.id);
    },
    appMove: async () => {
      const n = await anyNote();
      if (!n) return;
      await updateNote(n.id, { folderId: pick([null, ...(await folders()).map((f) => f.id)]) ?? null });
      dirty.add(n.id);
    },
    appDelete: async () => {
      const n = await anyNote();
      if (!n) return;
      release(n.content);
      deleted.add(n.id);
      await deleteNote(n.id);
      dirty.add(n.id);
    },
    appFolderRename: async () => {
      const f = pick(await folders());
      const name = pick(["Sub", "Deep", "New"])!;
      if (f && !(await folders()).some((o) => o.name === name)) await renameNoteFolder(f.id, name);
    },
    diskEdit: async () => {
      const path = pick(diskFiles());
      if (!path) return;
      release(fs.read(path)!);
      const heading = /^#.*$/m.exec(fs.read(path)!)?.[0] ?? `# ${pick(NAMES)}`;
      fs.put(path, `${heading}\n${token()}\n`, mtime());
      events.push(path);
    },
    diskCreate: async () => {
      const path = newPath();
      if (!path) return;
      fs.put(path, `${body(pick(NAMES)!)}\n`, mtime());
      events.push(path);
    },
    diskMove: async () => {
      const from = pick(diskFiles());
      const to = newPath();
      if (!from || !to) return;
      fs.move(from, to);
      events.push(from, to);
    },
    diskDelete: async () => {
      const path = pick(diskFiles());
      if (!path) return;
      release(fs.read(path)!);
      fs.del(path);
      events.push(path);
    },
    // A link or junction appears: on a new name, or in place of a folder the
    // user moved elsewhere first.
    diskLink: async () => {
      const name = pick(["Sub", "Deep", "L", "L.md"])!;
      const at = `/v/Ders/${name}`;
      const target = `/elsewhere/t${(serial += 1)}`;
      if (fs.has(at) || linked.has(at)) return;
      linked.add(at);
      for (const p of fs.paths().filter((q) => q.startsWith(`${at}/`))) fs.move(p, p.replace(at, target));
      if (name.endsWith(".md")) fs.put(target, "outside\n");
      else fs.put(`${target}/secret.md`, "outside\n");
      fs.link(at, target);
      events.push(at);
    },
    diskFolderRename: async () => {
      const [from, to] = [pick(["Sub", "Deep", "Old"])!, pick(["Sub", "Deep", "Old"])!].map((n) => `/v/Ders/${n}`);
      const inside = (dir: string) => fs.paths().filter((p) => p.startsWith(`${dir}/`));
      if (from === to || linked.has(from!) || linked.has(to!)) return;
      if (inside(from!).length === 0 || inside(to!).length > 0) return;
      for (const p of inside(from!)) fs.move(p, p.replace(from!, to!));
      fs.del(from!);
      events.push(from!, to!);
    },
    syncNotes: async () => {
      const ids = [...dirty].filter(() => rand() < 0.8);
      ids.forEach((id) => dirty.delete(id));
      await check(await engine.syncNotes(ids));
    },
    handlePaths: async () => {
      // Some events arrive late, some twice, some never.
      const batch = events.splice(0).filter((path) => {
        const roll = rand();
        if (roll < 0.15) events.push(path);
        return roll >= 0.25;
      });
      if (batch.length === 0) return;
      await check(await engine.handlePaths(rand() < 0.3 ? [...batch, ...batch] : batch.reverse()));
    },
    fullPass: async () => check(await engine.fullPass()),
    restart: async () => {
      engine.stop();
      engine = open();
      events.length = 0;
      await check(await engine.fullPass());
    },
  };
  const weighted = [
    "appCreate", "appCreate", "appEdit", "appEdit", "appEdit", "appTitle", "appMove", "appDelete",
    "appFolderRename", "diskEdit", "diskEdit", "diskEdit", "diskCreate", "diskMove", "diskMove",
    "diskDelete", "diskFolderRename", "diskLink", "syncNotes", "syncNotes", "syncNotes", "handlePaths",
    "handlePaths", "handlePaths", "fullPass", "restart",
  ];

  try {
    for (const name of ["Sub", "Deep"]) {
      await createNoteFolder({ id: `f-${name}-${seed}`, workspaceId: ws, name });
    }
    for (let step = 0; step < STEPS; step += 1) {
      const op = pick(weighted)!;
      trail.push(op);
      // Only the engine must leave outside files alone; the user may move things.
      if (op === "diskLink") {
        await ops[op]!();
        outside = foreign();
      } else await ops[op]!();
    }

    trail.push("final fullPass");
    await check(await engine.fullPass());

    const snapshot = async () => ({
      files: fs.paths().map((p) => [p, fs.read(p)]),
      notes: (await appNotes()).map((n) => [n.id, n.content, n.folderId]),
    });
    const before = await snapshot();
    trail.push("second fullPass");
    const second = await engine.fullPass();
    expect(await snapshot(), "second pass changed something").toEqual(before);
    expect(second).toMatchObject({ written: 0, imported: 0, updated: 0, renamed: 0, detached: 0, trashed: 0, conflicts: [] });
    expect(unexpected(second)).toEqual([]);

    const found = new Set(
      [...before.notes.map((n) => n[1]!), ...fs.paths().map((p) => fs.read(p)!), ...offered].flatMap(tokensIn),
    );
    expect([...required].filter((t) => !found.has(t)), "lost texts").toEqual([]);

    const links = await db.vaultFiles.toArray();
    expect(new Set(links.map((l) => l.pathKey)).size, "shared path").toBe(links.length);

    expect(OUTSIDE.map((p) => fs.read(p))).toEqual(OUTSIDE.map(() => "outside\n"));
    expect(touched.filter((p) => !p.startsWith("/v/Ders/")), "touched outside").toEqual([]);
  } catch (err) {
    throw new Error(`seed ${seed} [${trail.join(", ")}]: ${err instanceof Error ? err.message : String(err)}`);
  }
}

it("keeps every text, note and boundary through random histories", async () => {
  const seeds = ONLY ? [Number(ONLY)] : Array.from({ length: RUNS }, (_, i) => i + 1);
  const failures: string[] = [];
  for (const seed of seeds) {
    try {
      await run(seed);
    } catch (err) {
      failures.push((err as Error).message.slice(0, 700));
      if (failures.length >= 6) break;
    }
  }
  expect(failures).toEqual([]);
}, 600_000);
