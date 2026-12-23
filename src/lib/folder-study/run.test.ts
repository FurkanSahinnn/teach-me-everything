import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatRequest, StreamEvent } from "@/lib/ai/providers/types";
import { db } from "@/lib/db/schema";
import type { NoteFolderRecord, NoteRecord } from "@/lib/db/types";
import type { Passage } from "@/lib/obsidian/types";
import { gatherFolder } from "./gather";
import { approveSelection, FolderStudyError, resolvePassageRefs, runFolderFlashcards, runFolderQuiz } from "./run";
import type { FolderConsent } from "./types";

// The provider is the boundary: every request that would leave the device is captured here.
const requests: ChatRequest[] = [];
let reply = "";
let stopReason: string | undefined;
vi.mock("@/lib/ai/providers/registry", () => ({
  getChatProvider: () => ({
    streamChat: (request: ChatRequest) => {
      requests.push(request);
      const text = reply;
      return {
        abort: () => {},
        events: (async function* (): AsyncGenerator<StreamEvent> {
          yield { kind: "text", delta: text };
          if (stopReason) yield { kind: "delta", usage: {}, stopReason };
          yield { kind: "stop" };
        })(),
      };
    },
  }),
}));

const WS = "ws";
const MODEL = "anthropic::claude-sonnet-4-6";
const FIZIK_TEXT = "Foton enerjisi frekans ile artar.";
const OPTIK_TEXT = "Işık bir dalgadır.";

function folder(id: string, parentId: string | null, path: string): NoteFolderRecord {
  return { id, workspaceId: WS, parentId, name: path.split("/").pop()!, path, createdAt: 1 };
}

function note(id: string, folderId: string, vaultPath: string, content: string): NoteRecord {
  return {
    id, workspaceId: WS, folderId, title: id, path: "Kasa/" + vaultPath, content,
    tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
    obsidian: { vaultId: "v", runId: "r", path: vaultPath, hash: "h", aliases: [], refs: [], linked: true },
  };
}

async function approve(folderId: string, noteIds: string[], presetId = "anthropic"): Promise<FolderConsent> {
  const material = await gatherFolder(WS, folderId);
  return approveSelection(material!, new Set(noteIds), presetId);
}

function cardsReply(cards: Array<{ question: string; answer: string; sourceChunkId?: string }>): string {
  return JSON.stringify({ cards });
}

const base = { workspaceId: WS, modelId: MODEL, apiKey: "k", locale: "tr" as const, count: 5 };

beforeEach(async () => {
  requests.length = 0;
  stopReason = undefined;
  reply = cardsReply([{ question: "Foton enerjisi neye bağlı?", answer: "Frekansa", sourceChunkId: "#2" }]);
  await db.delete();
  await db.open();
  await db.noteFolders.bulkAdd([
    folder("kasa", null, "Kasa"),
    folder("fizik", "kasa", "Kasa/Fizik"),
    folder("optik", "fizik", "Kasa/Fizik/Optik"),
    folder("kimya", "kasa", "Kasa/Kimya"),
  ]);
  await db.notes.bulkAdd([
    note("giris", "fizik", "Fizik/Giriş.md", "---\ngizli: PROPS_PRIVATE\n---\n# Özet\n\n" + FIZIK_TEXT),
    note("isik", "optik", "Fizik/Optik/Işık.md", OPTIK_TEXT),
    note("kimya", "kimya", "Kimya/Giriş.md", "Foton CHEMISTRY_PRIVATE"),
  ]);
});
afterEach(async () => { await db.delete(); });

describe("runFolderFlashcards", () => {
  it("passes a cut-off answer on to the caller", async () => {
    stopReason = "max_tokens";
    const consent = await approve("fizik", ["giris", "isik"]);

    const result = await runFolderFlashcards({ ...base, folderId: "fizik", noteIds: ["giris", "isik"], consent });

    expect(result.truncated).toBe(true);
  });

  it("sends only the chosen folder's text to the provider", async () => {
    // As the review screen does: everything the folder yields is checked and approved.
    const material = await gatherFolder(WS, "fizik");
    const everything = material!.notes.map((n) => n.id);
    const consent = await approveSelection(material!, new Set(everything), "anthropic");

    await runFolderFlashcards({ ...base, folderId: "fizik", noteIds: everything, consent });

    expect(requests).toHaveLength(1);
    const sent = JSON.stringify(requests[0]);
    expect(sent).toContain(FIZIK_TEXT);
    expect(sent).toContain(OPTIK_TEXT);
    expect(sent).not.toContain("CHEMISTRY_PRIVATE");
    expect(sent).not.toContain("PROPS_PRIVATE");
  });

  it("sends only the notes the user left checked", async () => {
    const consent = await approve("fizik", ["giris"]);

    await runFolderFlashcards({ ...base, folderId: "fizik", noteIds: ["giris"], consent });

    const sent = JSON.stringify(requests[0]);
    expect(sent).toContain(FIZIK_TEXT);
    expect(sent).not.toContain(OPTIK_TEXT);
  });

  it("does not call the provider or write anything without consent", async () => {
    const run = runFolderFlashcards({ ...base, folderId: "fizik", noteIds: ["giris"], consent: null });

    await expect(run).rejects.toMatchObject({ code: "no_consent" });
    expect(requests).toEqual([]);
    expect(await db.flashcards.count()).toBe(0);
  });

  it("does not call the provider when consent was given for another provider", async () => {
    const consent = await approve("fizik", ["giris"], "openai");

    const run = runFolderFlashcards({ ...base, folderId: "fizik", noteIds: ["giris"], consent });

    await expect(run).rejects.toMatchObject({ code: "wrong_provider" });
    expect(requests).toEqual([]);
  });

  it("does not call the provider when consent was given for another folder", async () => {
    const consent = await approve("kimya", ["kimya"]);

    const run = runFolderFlashcards({ ...base, folderId: "fizik", noteIds: ["giris"], consent });

    await expect(run).rejects.toMatchObject({ code: "wrong_folder" });
    expect(requests).toEqual([]);
  });

  it("does not call the provider when a note changed after approval", async () => {
    const consent = await approve("fizik", ["giris", "isik"]);
    await db.notes.update("isik", { content: "Işık parçacıktır." });

    const run = runFolderFlashcards({ ...base, folderId: "fizik", noteIds: ["giris", "isik"], consent });

    await expect(run).rejects.toMatchObject({ code: "material_changed" });
    expect(requests).toEqual([]);
  });

  it("does not call the provider for a note outside the chosen folder", async () => {
    const consent = await approve("fizik", ["giris"]);

    const run = runFolderFlashcards({ ...base, folderId: "fizik", noteIds: ["giris", "kimya"], consent });

    await expect(run).rejects.toMatchObject({ code: "out_of_scope" });
    expect(requests).toEqual([]);
  });

  it("does not call the provider when the selection is over the model's limit", async () => {
    await db.notes.update("giris", { content: "Uzun metin. ".repeat(40_000) });
    const consent = await approve("fizik", ["giris"]);

    const run = runFolderFlashcards({ ...base, folderId: "fizik", noteIds: ["giris"], consent });

    await expect(run).rejects.toBeInstanceOf(FolderStudyError);
    await expect(run).rejects.toMatchObject({ code: "over_budget" });
    expect(requests).toEqual([]);
  });

  it("links each card to the passage it cites and leaves unknown numbers unlinked", async () => {
    reply = cardsReply([
      { question: "Foton enerjisi neye bağlı?", answer: "Frekansa", sourceChunkId: "#2" },
      { question: "Işık nedir?", answer: "Dalga", sourceChunkId: "#99" },
    ]);
    const consent = await approve("fizik", ["giris", "isik"]);

    const result = await runFolderFlashcards({ ...base, folderId: "fizik", noteIds: ["giris", "isik"], consent });

    expect(result.cards[0]?.notePassages).toEqual([{ id: "giris", path: "Fizik/Giriş.md", line: 5, text: FIZIK_TEXT }]);
    expect(result.cards[1]?.notePassages).toEqual([]);
    expect(result.cards[0]).not.toHaveProperty("sourceChunkId");
    expect(result.origin).toEqual({ folderId: "fizik", folderPath: "Kasa/Fizik", noteIds: ["giris", "isik"], presetId: "anthropic" });
  });
});

describe("runFolderQuiz", () => {
  it("passes a cut-off answer on to the caller", async () => {
    stopReason = "max_tokens";
    reply = JSON.stringify({ items: [{ kind: "mcq", q: "Q?", choices: ["a", "b", "c", "d"], correctIndex: 0, sourceChunkId: "#1" }] });
    const consent = await approve("fizik", ["giris"]);

    const result = await runFolderQuiz({ ...base, folderId: "fizik", noteIds: ["giris"], consent, mode: "mcq" });

    expect(result.truncated).toBe(true);
  });

  it("links each question to its passage and records which notes were sent", async () => {
    reply = JSON.stringify({ items: [
      { kind: "mcq", q: "Işık nedir?", choices: ["Dalga", "Taş", "Su", "Ses"], correctIndex: 0, sourceChunkId: "#3" },
    ] });
    const consent = await approve("fizik", ["giris", "isik"]);

    const result = await runFolderQuiz({ ...base, folderId: "fizik", noteIds: ["giris", "isik"], consent, mode: "mcq" });

    expect(result.items[0]?.notePassage).toEqual({ id: "isik", path: "Fizik/Optik/Işık.md", line: 0, text: OPTIK_TEXT });
    expect(result.items[0]?.sourceChunkId).toBeUndefined();
    expect(result.origin.noteIds).toEqual(["giris", "isik"]);
    expect(JSON.stringify(requests[0])).not.toContain("CHEMISTRY_PRIVATE");
  });

  it("does not call the provider without consent", async () => {
    const run = runFolderQuiz({ ...base, folderId: "fizik", noteIds: ["giris"], consent: null, mode: "mcq" });

    await expect(run).rejects.toMatchObject({ code: "no_consent" });
    expect(requests).toEqual([]);
    expect(await db.quizSessions.count()).toBe(0);
  });
});

describe("resolvePassageRefs", () => {
  const passages: Passage[] = [1, 2, 3].map((n) => ({ id: "n" + n, path: "p", line: n, text: "t" + n }));

  it("resolves one or several '#N' references, once each", () => {
    expect(resolvePassageRefs("#1, #3, #1", passages).map((p) => p.id)).toEqual(["n1", "n3"]);
    expect(resolvePassageRefs("2", passages).map((p) => p.id)).toEqual(["n2"]);
  });

  it("ignores numbers that are out of range or are not references", () => {
    expect(resolvePassageRefs("#0 #4", passages)).toEqual([]);
    expect(resolvePassageRefs("Fizik/2024 notları.md", passages)).toEqual([]);
    expect(resolvePassageRefs(undefined, passages)).toEqual([]);
  });
});
