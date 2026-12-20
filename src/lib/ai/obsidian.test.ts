import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  findVaultExcerpts,
  hasVaultAnswers,
  locateExcerpt,
  stripVaultCitations,
  vaultAnswerUnsupported,
  vaultConsentValid,
} from "./obsidian";
import { db } from "@/lib/db/schema";
import type { ChatMessageRecord, NoteRecord } from "@/lib/db/types";
import { LocalIndex } from "@/lib/obsidian/search";
import type { Passage } from "@/lib/obsidian/types";

function note(id: string, path: string, content: string, extra: Partial<NoteRecord> = {}): NoteRecord {
  return {
    id, title: path, path, content, workspaceId: "ws", createdAt: 1, updatedAt: 2,
    folderId: null, tags: [], wikilinks: [],
    obsidian: { path, vaultId: "v", linked: true, runId: "r", hash: "x", aliases: [], refs: [] },
    ...extra,
  };
}

describe("findVaultExcerpts", () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });
  afterEach(async () => {
    await db.delete();
  });

  it("returns only excerpts from the chosen folder of the chosen vault in this workspace", async () => {
    await db.notes.bulkAdd([
      note("fizik", "Fizik/Giriş.md", "# Özet\n\nFoton enerjisi frekans ile artar."),
      note("kimya", "Kimya/Giriş.md", "Foton CHEMISTRY_PRIVATE"),
      note("other-ws", "Fizik/Başka.md", "Foton OTHER_WORKSPACE", { workspaceId: "ws2" }),
      note("other-vault", "Fizik/Yabancı.md", "Foton OTHER_VAULT", {
        obsidian: { path: "Fizik/Yabancı.md", vaultId: "w", linked: true, runId: "r", hash: "x", aliases: [], refs: [] },
      }),
    ]);
    const excerpts = await findVaultExcerpts("ws", { vaultId: "v", folder: "Fizik", ids: [] }, "Foton nedir?", new LocalIndex());
    expect(excerpts).toEqual([{ id: "fizik", path: "Fizik/Giriş.md", line: 2, text: "Foton enerjisi frekans ile artar." }]);
  });

  it("skips notes the scope deselected and notes whose file went missing", async () => {
    await db.notes.bulkAdd([
      note("a", "Fizik/A.md", "Foton A"),
      note("b", "Fizik/B.md", "Foton B"),
      note("gone", "Fizik/C.md", "Foton C", {
        obsidian: { path: "Fizik/C.md", vaultId: "v", linked: true, runId: "r", hash: "x", aliases: [], refs: [], missing: true },
      }),
    ]);
    const excerpts = await findVaultExcerpts("ws", { vaultId: "v", folder: "", ids: ["b", "gone"] }, "Foton", new LocalIndex());
    expect(excerpts.map((p) => p.id)).toEqual(["b"]);
  });
});

describe("vaultConsentValid", () => {
  it("is false without consent", () => {
    expect(vaultConsentValid(undefined, "openai")).toBe(false);
  });

  it("is false when the consent was given for another provider", () => {
    expect(vaultConsentValid({ presetId: "openai", at: 1 }, "anthropic")).toBe(false);
  });

  it("is false when no provider is chosen", () => {
    expect(vaultConsentValid({ presetId: "openai", at: 1 }, undefined)).toBe(false);
  });

  it("is true for the provider it was given for", () => {
    expect(vaultConsentValid({ presetId: "openai", at: 1 }, "openai")).toBe(true);
  });
});

describe("hasVaultAnswers", () => {
  const base: ChatMessageRecord = { id: "m", threadId: "t", workspaceId: "ws", role: "assistant", content: "x", createdAt: 1 };
  const passage: Passage = { id: "n", path: "A.md", line: 0, text: "x" };

  it("ignores turns where nothing from the vault was sent", () => {
    expect(hasVaultAnswers([base, { ...base, vaultExcerpts: [] }])).toBe(false);
  });

  it("detects a turn that sent excerpts", () => {
    expect(hasVaultAnswers([base, { ...base, vaultExcerpts: [passage] }])).toBe(true);
  });
});

describe("vaultAnswerUnsupported", () => {
  it("flags an answer that cites no excerpt", () => {
    expect(vaultAnswerUnsupported("General knowledge only.", 2)).toBe(true);
  });

  it("flags an answer whose only vault citations are out of range", () => {
    expect(vaultAnswerUnsupported("Claim [§vault:3] and [§vault:0].", 2)).toBe(true);
  });

  it("accepts an answer with a valid vault citation", () => {
    expect(vaultAnswerUnsupported("Claim [§vault:2].", 2)).toBe(false);
  });

  it("never flags a turn where nothing was sent", () => {
    expect(vaultAnswerUnsupported("Anything.", 0)).toBe(false);
  });
});

describe("stripVaultCitations", () => {
  it("removes vault citation markers and keeps source citations", () => {
    expect(stripVaultCitations("Foton [§vault:1] artar [§Kitap · 2.1].")).toBe("Foton artar [§Kitap · 2.1].");
  });
});

describe("locateExcerpt", () => {
  const passage: Passage = { id: "fizik", path: "Fizik/Giriş.md", line: 2, text: "Foton enerjisi" };

  it("finds the excerpt's current line after lines were inserted above it", () => {
    const moved = note("fizik", "Fizik/Giriş.md", "# Özet\r\n\r\nYeni satır\r\n\r\nFoton enerjisi");
    expect(locateExcerpt(moved, passage, "ws")).toEqual({ kind: "exact", line: 4 });
  });

  it("prefers the occurrence nearest the saved line when the text repeats", () => {
    const twice = note("fizik", "Fizik/Giriş.md", "Foton enerjisi\n\nFoton enerjisi\n\n\n\n\nFoton enerjisi");
    expect(locateExcerpt(twice, passage, "ws")).toEqual({ kind: "exact", line: 2 });
  });

  it("falls back to the saved line when the note changed", () => {
    const edited = note("fizik", "Fizik/Giriş.md", "Tamamen başka bir metin");
    expect(locateExcerpt(edited, passage, "ws")).toEqual({ kind: "changed", line: 2 });
  });

  it("reports a missing note", () => {
    expect(locateExcerpt(undefined, passage, "ws")).toEqual({ kind: "missing" });
  });

  it("treats a note from another workspace as missing", () => {
    expect(locateExcerpt(note("fizik", "Fizik/Giriş.md", "Foton enerjisi", { workspaceId: "ws2" }), passage, "ws"))
      .toEqual({ kind: "missing" });
  });

  it("still opens a restored copy that lost its vault binding", () => {
    const restored: NoteRecord = { ...note("fizik", "Fizik/Giriş.md", "# Özet\n\nFoton enerjisi"), excludeFromChatContext: true };
    delete restored.obsidian;
    expect(locateExcerpt(restored, passage, "ws")).toEqual({ kind: "exact", line: 2 });
  });
});
