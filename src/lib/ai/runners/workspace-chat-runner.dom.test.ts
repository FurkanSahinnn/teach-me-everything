import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamEvent } from "@/lib/ai/providers/types";
import { db } from "@/lib/db/schema";
import type { NoteRecord } from "@/lib/db/types";
import { createWorkspace } from "@/lib/db/workspaces";

const sent: unknown[] = [];
let reply = "Foton enerjisi frekansla artar [§vault:1].";
let gate: Promise<void> = Promise.resolve();
const abort = vi.fn();
let option = { presetId: "openai", modelId: "fake-model" };

vi.mock("@/lib/ai/providers/registry", () => ({
  getChatProvider: () => ({
    streamChat: (payload: unknown) => {
      sent.push(payload);
      const text = reply;
      const wait = gate;
      return {
        abort,
        events: (async function* (): AsyncGenerator<StreamEvent> {
          await wait;
          yield { kind: "text", delta: text };
          yield { kind: "stop" };
        })(),
      };
    },
  }),
  getEmbedProvider: () => { throw new Error("no embeddings in this test"); },
}));
vi.mock("@/lib/ai/model-options", () => ({ findChatOption: () => option }));
vi.mock("@/lib/ai/anthropic-credential", () => ({
  presetIsKeyless: () => true,
  resolveAnthropicCredential: async () => null,
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

const { useWorkspaceChat } = await import("./workspace-chat-runner");

function vaultNote(workspaceId: string, id: string, path: string, content: string): NoteRecord {
  return {
    id, workspaceId, title: path, path, content, folderId: null, tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
    obsidian: { vaultId: "ov", runId: "or", path, hash: "h", aliases: [], refs: [], linked: true },
  };
}

async function seedVault(): Promise<string> {
  const ws = await createWorkspace({ name: "Vault chat", color: "#000", initials: "V" });
  await db.notes.bulkAdd([
    vaultNote(ws.id, "fizik", "Fizik/Giriş.md", "# Özet\n\nFoton enerjisi frekans ile artar."),
    vaultNote(ws.id, "kimya", "Kimya/Giriş.md", "Foton CHEMISTRY_PRIVATE"),
  ]);
  return ws.id;
}

const FIZIK = { vaultId: "ov", folder: "Fizik", ids: [] };

async function openChat(workspaceId: string) {
  const view = renderHook(() => useWorkspaceChat({ workspaceId }));
  await waitFor(() => expect(view.result.current.chatStatus.kind).toBe("idle"));
  return view;
}

function body(): string {
  return JSON.stringify(sent);
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  sent.length = 0;
  abort.mockReset();
  reply = "Foton enerjisi frekansla artar [§vault:1].";
  gate = Promise.resolve();
  option = { presetId: "openai", modelId: "fake-model" };
});

afterEach(async () => {
  await db.delete();
});

describe("workspace chat with a vault scope", () => {
  it("sends only excerpts from the chosen folder and saves them with the streamed answer", async () => {
    const workspaceId = await seedVault();
    const { result } = await openChat(workspaceId);
    act(() => {
      result.current.setContextScopes(["vault"]);
      result.current.vault.setScope(FIZIK);
      result.current.vault.grantConsent();
    });
    act(() => result.current.sendMessage("Foton nedir?"));

    await waitFor(() => expect(result.current.messages.find((m) => m.role === "assistant")?.content).toContain("[§vault:1]"));
    expect(sent).toHaveLength(1);
    expect(body()).toContain("Foton enerjisi frekans ile artar.");
    expect(body()).not.toContain("CHEMISTRY_PRIVATE");
    expect(body()).not.toContain("Kimya");
    const answer = result.current.messages.find((m) => m.role === "assistant");
    expect(answer?.vaultExcerpts).toEqual([
      { id: "fizik", path: "Fizik/Giriş.md", line: 2, text: "Foton enerjisi frekans ile artar." },
    ]);
    const thread = await db.chatThreads.get(answer?.threadId ?? "");
    expect(thread).toMatchObject({ vaultScope: FIZIK, vaultConsent: { presetId: "openai" } });
    expect(result.current.vault.locked).toBe(true);
  });

  it("calls no provider and writes nothing until the user approves the scope", async () => {
    const workspaceId = await seedVault();
    const { result } = await openChat(workspaceId);
    act(() => {
      result.current.setContextScopes(["vault"]);
      result.current.vault.setScope(FIZIK);
    });
    expect(result.current.vault.consentNeeded).toBe(true);
    act(() => result.current.sendMessage("Foton nedir?"));

    await waitFor(() => expect(result.current.chatStatus).toMatchObject({ kind: "error", code: "vault_consent" }));
    expect(sent).toHaveLength(0);
    expect(await db.chatThreads.count()).toBe(0);
    expect(await db.chatMessages.count()).toBe(0);
  });

  it("does not resend vault-grounded history to a new provider without renewed consent", async () => {
    const workspaceId = await seedVault();
    await db.chatThreads.add({
      id: "thr_vault", workspaceId, title: "Foton", pinned: false, scope: "workspace", contextScopes: ["sources"],
      vaultScope: FIZIK, vaultConsent: { presetId: "openai", at: 1 }, createdAt: 1, updatedAt: 1,
    });
    await db.chatMessages.bulkAdd([
      { id: "m1", threadId: "thr_vault", workspaceId, role: "user", content: "Foton nedir?", createdAt: 1 },
      {
        id: "m2", threadId: "thr_vault", workspaceId, role: "assistant", content: "Foton enerjisi artar [§vault:1].", createdAt: 2,
        vaultExcerpts: [{ id: "fizik", path: "Fizik/Giriş.md", line: 2, text: "Foton enerjisi frekans ile artar." }],
      },
    ]);
    option = { presetId: "mistral", modelId: "other-model" };
    const { result } = await openChat(workspaceId);
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    expect(result.current.vault.consentNeeded).toBe(true);
    expect(result.current.vault.historyOnly).toBe(true);

    act(() => result.current.sendMessage("Devam et"));
    await waitFor(() => expect(result.current.chatStatus).toMatchObject({ kind: "error", code: "vault_consent" }));
    expect(sent).toHaveLength(0);
    expect(await db.chatMessages.count()).toBe(2);

    act(() => result.current.vault.grantConsent());
    await waitFor(() => expect(result.current.vault.consentNeeded).toBe(false));
    act(() => result.current.sendMessage("Devam et"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(body()).toContain("Foton enerjisi artar.");
    expect(body()).not.toContain("[§vault:1]");
    expect(body()).not.toContain("OBSIDIAN VAULT EXCERPTS");
    expect((await db.chatThreads.get("thr_vault"))?.vaultConsent?.presetId).toBe("mistral");
  });

  it("tells the user plainly when no note matched and sends nothing from the vault", async () => {
    const workspaceId = await seedVault();
    reply = "General answer.";
    const { result } = await openChat(workspaceId);
    act(() => {
      result.current.setContextScopes(["vault"]);
      result.current.vault.setScope(FIZIK);
      result.current.vault.grantConsent();
    });
    act(() => result.current.sendMessage("Kovalent bağ"));

    await waitFor(() => expect(result.current.messages.find((m) => m.role === "assistant")?.content).toContain("General answer."));
    const answer = result.current.messages.find((m) => m.role === "assistant");
    expect(answer?.content).toMatch(/^No note in the selected vault scope matched/);
    expect(answer?.vaultExcerpts).toEqual([]);
    expect(body()).not.toContain("OBSIDIAN VAULT EXCERPTS");
    expect(result.current.vault.locked).toBe(false);
  });

  it("marks an answer that cites none of the sent excerpts as unsupported by the notes", async () => {
    const workspaceId = await seedVault();
    reply = "Photons are particles of light.";
    const { result } = await openChat(workspaceId);
    act(() => {
      result.current.setContextScopes(["vault"]);
      result.current.vault.setScope(FIZIK);
      result.current.vault.grantConsent();
    });
    act(() => result.current.sendMessage("Foton nedir?"));

    await waitFor(() => expect(result.current.messages.find((m) => m.role === "assistant")?.content)
      .toContain("This answer is not supported by your notes."));
  });

  it("keeps streaming after the chat view unmounts and saves the answer with its excerpts", async () => {
    const workspaceId = await seedVault();
    let release!: () => void;
    gate = new Promise<void>((resolve) => { release = resolve; });
    const view = await openChat(workspaceId);
    act(() => {
      view.result.current.setContextScopes(["vault"]);
      view.result.current.vault.setScope(FIZIK);
      view.result.current.vault.grantConsent();
    });
    act(() => view.result.current.sendMessage("Foton nedir?"));
    await waitFor(() => expect(sent).toHaveLength(1));

    view.unmount();
    release();

    await waitFor(async () => {
      const answer = (await db.chatMessages.toArray()).find((m) => m.role === "assistant");
      expect(answer?.content).toContain("[§vault:1]");
      expect(answer?.vaultExcerpts).toHaveLength(1);
      expect(answer?.interrupted).toBeUndefined();
    });
    expect(abort).not.toHaveBeenCalled();
  });
});
