import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db/schema";
import type { NoteFolderRecord, NoteRecord } from "@/lib/db/types";
import { gatherFolder, selectionDigest } from "./gather";

const WS = "ws";

function folder(id: string, parentId: string | null, path: string, workspaceId = WS): NoteFolderRecord {
  return { id, workspaceId, parentId, name: path.split("/").pop()!, path, createdAt: 1 };
}

function note(id: string, folderId: string | null, vaultPath: string, content: string, extra: Partial<NoteRecord> = {}): NoteRecord {
  return {
    id, workspaceId: WS, folderId, title: vaultPath.split("/").pop()!.replace(/\.md$/, ""),
    path: "Kasa/" + vaultPath.replace(/\.md$/, ""), content, tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
    obsidian: { vaultId: "v", runId: "r", path: vaultPath, hash: "h", aliases: [], refs: [], linked: true },
    ...extra,
  };
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  await db.noteFolders.bulkAdd([
    folder("kasa", null, "Kasa"),
    folder("fizik", "kasa", "Kasa/Fizik"),
    folder("optik", "fizik", "Kasa/Fizik/Optik"),
    folder("kimya", "kasa", "Kasa/Kimya"),
    folder("other", null, "Other", "ws-2"),
  ]);
  await db.notes.bulkAdd([
    note("giris", "fizik", "Fizik/Giriş.md", "---\ngizli: PROPS_PRIVATE\n---\n# Özet\n\nFoton enerjisi frekans ile artar."),
    note("isik", "optik", "Fizik/Optik/Işık.md", "Işık bir dalgadır."),
    note("bos", "fizik", "Fizik/Boş.md", "   \n"),
    note("kayip", "fizik", "Fizik/Kayıp.md", "Silinmiş metin", {
      obsidian: { vaultId: "v", runId: "r", path: "Fizik/Kayıp.md", hash: "h", aliases: [], refs: [], linked: true, missing: true },
    }),
    note("kimya", "kimya", "Kimya/Giriş.md", "Foton CHEMISTRY_PRIVATE"),
  ]);
});
afterEach(async () => { await db.delete(); });

describe("gatherFolder", () => {
  it("collects the chosen folder and its subfolders, never a sibling folder", async () => {
    const material = await gatherFolder(WS, "fizik");

    expect(material?.notes.map((n) => n.id)).toEqual(["giris", "isik"]);
    expect(JSON.stringify(material)).not.toContain("CHEMISTRY_PRIVATE");
    expect(material).toMatchObject({ folderId: "fizik", folderName: "Fizik", folderPath: "Kasa/Fizik" });
  });

  it("lists missing and empty notes with their reason instead of dropping them", async () => {
    const material = await gatherFolder(WS, "fizik");

    expect(material?.excluded).toEqual([
      { id: "bos", path: "Fizik/Boş.md", reason: "empty" },
      { id: "kayip", path: "Fizik/Kayıp.md", reason: "missing" },
    ]);
  });

  it("leaves out the properties block and keeps the note's line numbers", async () => {
    const material = await gatherFolder(WS, "fizik");
    const giris = material?.notes.find((n) => n.id === "giris");

    expect(giris?.passages).toEqual([
      { id: "giris", path: "Fizik/Giriş.md", line: 3, text: "# Özet" },
      { id: "giris", path: "Fizik/Giriş.md", line: 5, text: "Foton enerjisi frekans ile artar." },
    ]);
    expect(JSON.stringify(material)).not.toContain("PROPS_PRIVATE");
    expect(giris?.tokens).toBeGreaterThan(0);
  });

  it("gathers notes that were written in TME, using their own path", async () => {
    const local = { ...note("yerel", "kimya", "x", "Yerel not"), path: "Kasa/Kimya/Yerel" };
    delete local.obsidian;
    await db.notes.add(local);

    const material = await gatherFolder(WS, "kimya");

    expect(material?.notes.find((n) => n.id === "yerel")?.passages[0]?.path).toBe("Kasa/Kimya/Yerel");
  });

  it("returns null for a folder that is gone or belongs to another workspace", async () => {
    expect(await gatherFolder(WS, "nope")).toBeNull();
    expect(await gatherFolder(WS, "other")).toBeNull();
  });
});

describe("selectionDigest", () => {
  it("changes when a chosen note changes, and not when a note outside the folder does", async () => {
    const before = await gatherFolder(WS, "fizik");
    const digest = await selectionDigest("fizik", before!.notes);

    await db.notes.update("kimya", { content: "Foton başka" });
    const unrelated = await gatherFolder(WS, "fizik");
    expect(await selectionDigest("fizik", unrelated!.notes)).toBe(digest);

    await db.notes.update("isik", { content: "Işık parçacıktır." });
    const changed = await gatherFolder(WS, "fizik");
    expect(await selectionDigest("fizik", changed!.notes)).not.toBe(digest);
  });
});
