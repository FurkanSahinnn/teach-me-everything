import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db/schema";
import { createNote, getNote, listNotesByWorkspace, updateNote, deleteNote } from "@/lib/db/notes";
import { createWorkspace } from "@/lib/db/workspaces";
import { _setVaultFsForTests } from "./fs-adapter";
import { createFakeFs } from "./fake-fs";
import { startVaultSession, type VaultSessionInput } from "./session";
import { _setWatcherImplForTests, type VaultWatchEvent } from "./watcher";

let fs: ReturnType<typeof createFakeFs>;
let emit: (events: VaultWatchEvent[]) => void;
const unwatch = vi.fn(async () => {});

beforeEach(async () => {
  await db.delete();
  await db.open();
  fs = createFakeFs();
  _setVaultFsForTests(fs.impl);
  unwatch.mockClear();
  _setWatcherImplForTests({ watch: async (_root, cb) => { emit = cb; return unwatch; } });
});
afterEach(async () => {
  _setVaultFsForTests(null);
  _setWatcherImplForTests(null);
  await db.delete();
});

async function open(over: Partial<VaultSessionInput> = {}) {
  const ws = (await createWorkspace({ name: "Ders", color: "#000", initials: "D" })).id;
  const note = await createNote({ workspaceId: ws, content: "# A\nbase" });
  const onReport = vi.fn<VaultSessionInput["onReport"]>();
  const onError = vi.fn();
  const session = startVaultSession({
    workspaceId: ws, root: "/v", conflictLabel: () => "conflict",
    renewLock: async () => true, onReport, onError, onLockLost: vi.fn(),
    editDebounceMs: 20, ...over,
  });
  await session.ready;
  const written = () => onReport.mock.calls.reduce((sum, [r]) => sum + r.written, 0);
  return { ws, id: note.id, session, onError, written };
}
const pause = (ms = 120) => new Promise((resolve) => setTimeout(resolve, ms));

describe("vault session", () => {
  it("writes an app edit to disk by itself, once, and ignores the echo", async () => {
    const { ws, id, session, written } = await open();
    await updateNote(id, { content: "# A\nedited" });
    await vi.waitFor(() => expect(fs.read("/v/Ders/A.md")).toBe("# A\nedited\n"));
    emit([{ kind: "modify", path: "/v/Ders/A.md" }]);
    await pause();
    expect(written()).toBe(2);
    expect(await listNotesByWorkspace(ws)).toHaveLength(1);
    expect((await getNote(id))?.content).toBe("# A\nedited");
    await session.stop();
  });

  it("sees an outside edit made right after our own write", async () => {
    const { id, session, written } = await open();
    await updateNote(id, { content: "# A\nedited" });
    await vi.waitFor(() => expect(written()).toBe(2));
    fs.put("/v/Ders/A.md", "# A\noutside\n");
    emit([{ kind: "modify", path: "/v/Ders/A.md" }]);
    await vi.waitFor(async () => expect((await getNote(id))?.content).toBe("# A\noutside"));
    await session.stop();
  });

  it("follows a Windows rename event that carries both paths", async () => {
    const { ws, session } = await open();
    fs.move("/v/Ders/A.md", "/v/Ders/Z.md");
    emit([{ kind: "modify", path: "/v/Ders/A.md" }, { kind: "modify", path: "/v/Ders/Z.md" }]);
    await pause();
    expect(await listNotesByWorkspace(ws)).toHaveLength(1);
    expect(fs.paths()).toEqual(["/v/Ders/Z.md"]);
    await session.stop();
  });

  it("trashes the file of a note deleted in the app", async () => {
    const { id, session } = await open();
    await deleteNote(id);
    await vi.waitFor(() => expect(fs.paths()).toEqual(["/v/Ders/.trash/A.md"]));
    await session.stop();
  });

  it("writes a still-pending edit before stopping", async () => {
    const { id, session } = await open({ editDebounceMs: 60_000 });
    await updateNote(id, { content: "# A\nlast words" });
    // No pause: leaving right after typing, before the subscription reported it.
    await session.stop();
    expect(fs.read("/v/Ders/A.md")).toBe("# A\nlast words\n");
    expect(unwatch).toHaveBeenCalled();
  });

  it("renews the lock and stops syncing when another instance took over", async () => {
    let owned = true;
    const renewLock = vi.fn(async () => owned);
    const onLockLost = vi.fn();
    const { id, session } = await open({ renewLock, onLockLost, heartbeatMs: 15 });
    await vi.waitFor(() => expect(renewLock.mock.calls.length).toBeGreaterThan(1));
    owned = false;
    await vi.waitFor(() => expect(onLockLost).toHaveBeenCalledTimes(1));
    await updateNote(id, { content: "# A\nafter" });
    await pause();
    expect(fs.read("/v/Ders/A.md")).toBe("# A\nbase\n");
    expect(unwatch).toHaveBeenCalled();
    await session.stop();
  });

  it("reports a watcher that cannot start and still writes edits", async () => {
    _setWatcherImplForTests({ watch: async () => { throw new Error("no watch"); } });
    const { id, session, onError } = await open();
    expect(onError).toHaveBeenCalled();
    await updateNote(id, { content: "# A\nstill" });
    await vi.waitFor(() => expect(fs.read("/v/Ders/A.md")).toBe("# A\nstill\n"));
    await session.stop();
  });
});
