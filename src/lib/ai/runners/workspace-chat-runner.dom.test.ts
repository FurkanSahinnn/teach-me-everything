import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamEvent } from "@/lib/ai/providers/types";
import { db } from "@/lib/db/schema";
import type { NoteRecord } from "@/lib/db/types";
import { createWorkspace } from "@/lib/db/workspaces";
import { usePrefs } from "@/stores/prefs";

const sent: unknown[] = [];
let reply = "Foton enerjisi frekansla artar [§vault:1].";
let gate: Promise<void> = Promise.resolve();
const abort = vi.fn();
let option = { presetId: "openai", modelId: "fake-model" };
let keyless = true;
/** When set, the provider replays exactly these events instead of `reply`. */
let script: StreamEvent[] | null = null;
let storedKey: string | null = null;
/** One entry per provider call, for turns with several tool rounds. */
let rounds: StreamEvent[][] = [];
/** Holds the stream open after its events. */
let hold: Promise<void> | null = null;
const toast = vi.fn();

vi.mock("@/lib/ai/providers/registry", () => ({
  getChatProvider: () => ({
    streamChat: (payload: unknown) => {
      sent.push(payload);
      const text = reply;
      const wait = gate;
      const round = rounds.shift();
      return {
        abort,
        events: (async function* (): AsyncGenerator<StreamEvent> {
          await wait;
          if (round ?? script) {
            yield* round ?? script!;
            await hold;
            return;
          }
          yield { kind: "text", delta: text };
          yield { kind: "stop" };
        })(),
      };
    },
  }),
  getEmbedProvider: () => { throw new Error("no embeddings in this test"); },
}));
vi.mock("@/lib/db/api-keys-repo", () => ({ getApiKey: async () => storedKey }));
vi.mock("@/lib/ai/model-options", () => ({ findChatOption: () => option }));
vi.mock("@/lib/ai/anthropic-credential", async (original) => {
  const actual = await original<typeof import("@/lib/ai/anthropic-credential")>();
  return {
    ...actual,
    resolvePresetEndpoint: (id: string) =>
      id.startsWith("custom:") ? actual.resolvePresetEndpoint(id) : { baseUrl: "", keyless },
    resolveAnthropicCredential: async () => null,
  };
});
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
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
  keyless = true;
  script = null;
  rounds = [];
  hold = null;
  toast.mockReset();
  storedKey = null;
});

afterEach(async () => {
  await db.delete();
});

describe("workspace chat web search", () => {
  it.each([["openrouter", 1], ["mistral", 0]])("sends the search tool only where chat supports it: %s", async (presetId, count) => {
    option = { presetId, modelId: "fake-model" };
    const ws = await createWorkspace({ name: "Web", color: "#000", initials: "W" });
    const { result } = await openChat(ws.id);
    act(() => result.current.setWebSearchEnabled(true));
    act(() => result.current.sendMessage("Haber var mı?"));
    await waitFor(() => expect(sent).toHaveLength(1));
    const { tools } = sent[0] as { tools: { id?: string; type?: string }[] };
    expect(tools.filter((tool) => tool.id === "web" || tool.type === "web_search")).toHaveLength(count);
  });
});

describe("workspace chat with a custom endpoint", () => {
  const endpoint = (baseUrl: string) => ({
    id: "home", label: "Home server", baseUrl, family: "openai-compat" as const, hasKey: false, createdAt: 1,
  });

  async function ask(baseUrl: string) {
    usePrefs.setState({ customEndpoints: [endpoint(baseUrl)] });
    option = { presetId: "custom:home", modelId: "fake-model" };
    const ws = await createWorkspace({ name: "Local", color: "#000", initials: "L" });
    const { result } = await openChat(ws.id);
    act(() => result.current.sendMessage("Merhaba"));
    return result;
  }

  it.each([[null, ""], ["lan-key", "lan-key"]])("uses a local server with stored key %s", async (key, apiKey) => {
    storedKey = key;
    await ask("http://192.168.1.20:8080/v1");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ apiKey });
  });

  it("asks for the key of a remote server by the name the user gave it", async () => {
    const result = await ask("https://llm.example.com/v1");
    await waitFor(() => expect(result.current.chatStatus).toMatchObject({ kind: "error", code: "key_missing" }));
    expect(JSON.stringify(result.current.chatStatus)).toContain("Home server");
    expect(sent).toHaveLength(0);
  });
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

async function seedTurns(extra: Partial<{ scopes: string[] }> = {}): Promise<string> {
  const ws = await createWorkspace({ name: "Plain chat", color: "#000", initials: "P" });
  await db.chatThreads.add({
    id: "thr", workspaceId: ws.id, title: "T", pinned: false, scope: "workspace",
    ...(extra.scopes ? { contextScopes: extra.scopes } : {}), createdAt: 1, updatedAt: 1,
  });
  await db.chatMessages.bulkAdd([
    { id: "u1", threadId: "thr", workspaceId: ws.id, role: "user", content: "First question", createdAt: 1 },
    { id: "a1", threadId: "thr", workspaceId: ws.id, role: "assistant", content: "First answer", createdAt: 2 },
    { id: "u2", threadId: "thr", workspaceId: ws.id, role: "user", content: "Second question", createdAt: 3 },
    { id: "a2", threadId: "thr", workspaceId: ws.id, role: "assistant", content: "Old answer", createdAt: 4 },
  ]);
  return ws.id;
}

async function stored(): Promise<string[]> {
  return (await db.chatMessages.orderBy("createdAt").toArray()).map((m) => m.content);
}

const ALL_TURNS = ["First question", "First answer", "Second question", "Old answer"];

async function openTurns() {
  const workspaceId = await seedTurns();
  const view = await openChat(workspaceId);
  await waitFor(() => expect(view.result.current.messages).toHaveLength(4));
  return view;
}

describe("retry", () => {
  it("keeps every message when the retry cannot start for lack of an API key", async () => {
    keyless = false;
    const { result } = await openTurns();
    act(() => result.current.retry("a2"));
    await waitFor(() => expect(result.current.chatStatus).toMatchObject({ kind: "error", code: "key_missing" }));
    expect(await stored()).toEqual(ALL_TURNS);
    expect(sent).toHaveLength(0);
  });

  it("keeps the old answer when the request fails before any text", async () => {
    script = [{ kind: "error", status: 500, message: "boom" }];
    const { result } = await openTurns();
    act(() => result.current.retry("a2"));
    await waitFor(() => expect(result.current.chatStatus.kind).toBe("error"));
    expect(await stored()).toEqual(ALL_TURNS);
  });

  it("replaces only the last answer once the new one arrives", async () => {
    reply = "New answer";
    const { result } = await openTurns();
    act(() => result.current.retry("a2"));
    await waitFor(async () => expect(await stored()).toEqual(["First question", "First answer", "Second question", "New answer"]));
    expect(body()).toContain("First answer");
    expect(body()).not.toContain("Old answer");
  });

  it("does nothing for an answer that is not in the last turn", async () => {
    const { result } = await openTurns();
    act(() => result.current.retry("a1"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(await stored()).toEqual(ALL_TURNS);
    expect(sent).toHaveLength(0);
  });

  it("acts on the current chat when called through a reference taken earlier", async () => {
    reply = "New answer";
    const workspaceId = await seedTurns();
    const view = await openChat(workspaceId);
    const staleRetry = view.result.current.retry;
    await waitFor(() => expect(view.result.current.messages).toHaveLength(4));
    act(() => staleRetry("a2"));
    await waitFor(async () => expect((await stored()).at(-1)).toBe("New answer"));
  });
});

describe("sending", () => {
  it("does not report a message as accepted when no key is configured", async () => {
    keyless = false;
    const { result } = await openTurns();
    const accepted = vi.fn();
    act(() => result.current.sendMessage("Third", accepted));
    await waitFor(() => expect(result.current.chatStatus).toMatchObject({ kind: "error", code: "key_missing" }));
    expect(accepted).not.toHaveBeenCalled();
    expect(await stored()).toEqual(ALL_TURNS);
  });

  it("reports a message as accepted as soon as it is stored, before the answer ends", async () => {
    let release!: () => void;
    gate = new Promise<void>((resolve) => { release = resolve; });
    const { result } = await openTurns();
    const accepted = vi.fn();
    act(() => result.current.sendMessage("Third", accepted));
    await waitFor(() => expect(accepted).toHaveBeenCalledTimes(1));
    release();
    await waitFor(() => expect(result.current.chatStatus.kind).toBe("idle"));
  });

  it("drops whole old turns when the history exceeds the model's window", async () => {
    const workspaceId = await seedTurns();
    await db.chatMessages.update("a1", { content: "OLD_TURN ".repeat(40_000) });
    const { result } = await openChat(workspaceId);
    await waitFor(() => expect(result.current.messages).toHaveLength(4));
    act(() => result.current.sendMessage("Third question"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(body()).not.toContain("OLD_TURN");
    expect(body()).not.toContain("First question");
    expect(body()).toContain("Second question");
    expect(body()).toContain("Third question");
    expect(await db.chatMessages.where("id").anyOf("u1", "a1").count()).toBe(2);
  });

  it("removes a JSON tool block from the visible answer once it was run as a tool", async () => {
    script = [
      { kind: "text", delta: 'Here.\n\n```json\n{"tool":"add_flashcard","args":{}}\n```' },
      { kind: "tool_start", index: 0, id: "json-1", name: "nope" },
      { kind: "stop" },
    ];
    const { result } = await openTurns();
    act(() => result.current.sendMessage("Third"));
    await waitFor(() => expect(result.current.chatStatus.kind).toBe("idle"));
    await waitFor(async () => expect((await stored()).join("|")).toContain("Here."));
    expect((await stored()).join("|")).not.toContain("```json");
  });
});

describe("context chips", () => {
  it("remembers that every chip was turned off", async () => {
    const workspaceId = await seedTurns({ scopes: [] });
    const { result } = await openChat(workspaceId);
    await waitFor(() => expect(result.current.activeThreadId).toBe("thr"));
    expect(result.current.contextScopes).toEqual([]);
  });
});

describe("retrieval with stored vectors of unknown origin", () => {
  it("uses text search instead of asking OpenAI", async () => {
    const workspaceId = await seedTurns();
    await db.chunks.add({
      id: "c1", sourceId: "s1", workspaceId, index: 0, text: "UNKNOWN_VECTOR_PASSAGE", tokenCount: 3,
      embedding: new Float32Array([1, 0]), embeddingModel: "mystery-model", createdAt: 1,
    });
    const { result } = await openChat(workspaceId);
    await waitFor(() => expect(result.current.chunks).toHaveLength(1));
    await waitFor(() => expect(result.current.messages).toHaveLength(4));
    storedKey = "sk-test";
    act(() => result.current.sendMessage("Third"));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(body()).toContain("UNKNOWN_VECTOR_PASSAGE");
    expect(result.current.chatStatus.kind).not.toBe("error");
  });
});

describe("retry that does not finish", () => {
  const partial: StreamEvent = { kind: "text", delta: "Half an ans" };

  async function retryUntilSettled(events: StreamEvent[][]) {
    const calls = events.length;
    rounds = events;
    const view = await openTurns();
    act(() => view.result.current.retry("a2"));
    await waitFor(() => expect(sent).toHaveLength(calls));
    await waitFor(() => expect(["idle", "error"]).toContain(view.result.current.chatStatus.kind));
    return view;
  }

  it("keeps the old answer when the request fails after the first text", async () => {
    const view = await retryUntilSettled([[partial, { kind: "error", status: 500, message: "boom" }]]);
    expect(view.result.current.chatStatus.kind).toBe("error");
    expect(await stored()).toEqual(ALL_TURNS);
  });

  it("keeps the old answer and drops tool rows when a later tool round fails", async () => {
    const view = await retryUntilSettled([
      [
        partial,
        { kind: "tool_start", index: 0, id: "t1", name: "nope" },
        { kind: "delta", usage: {}, stopReason: "tool_use" },
      ],
      [{ kind: "text", delta: "More" }, { kind: "error", status: 429, message: "slow down" }],
    ]);
    expect(view.result.current.chatStatus.kind).toBe("error");
    expect(await stored()).toEqual(ALL_TURNS);
    expect(await db.chatMessages.count()).toBe(4);
  });

  it("keeps the old answer when the user presses Stop, and says so", async () => {
    let release!: () => void;
    hold = new Promise<void>((resolve) => { release = resolve; });
    rounds = [[partial]];
    const view = await openTurns();
    act(() => view.result.current.retry("a2"));
    await waitFor(async () => expect(await stored()).toContain("Half an ans"));
    expect(await stored()).toContain("Old answer");
    await waitFor(() => expect(view.result.current.chatStatus).toMatchObject({ kind: "streaming", replacing: ["a2"] }));

    act(() => view.result.current.cancelStream());
    release();
    await waitFor(() => expect(view.result.current.chatStatus.kind).toBe("idle"));

    expect(await stored()).toEqual(ALL_TURNS);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining("previous answer") }));
  });

  it("replaces the old answer when the new one stops at the length limit", async () => {
    await retryUntilSettled([[partial, { kind: "delta", usage: {}, stopReason: "max_tokens" }, { kind: "stop" }]]);
    await waitFor(async () =>
      expect(await stored()).toEqual(["First question", "First answer", "Second question", "Half an ans"]));
  });

  it("still keeps the partial answer of a new message after Stop", async () => {
    let release!: () => void;
    hold = new Promise<void>((resolve) => { release = resolve; });
    rounds = [[partial]];
    const view = await openTurns();
    act(() => view.result.current.sendMessage("Third"));
    await waitFor(async () => expect(await stored()).toContain("Half an ans"));
    act(() => view.result.current.cancelStream());
    release();
    await waitFor(() => expect(view.result.current.chatStatus.kind).toBe("idle"));
    expect(await stored()).toEqual([...ALL_TURNS, "Third", "Half an ans"]);
    expect((await db.chatMessages.toArray()).find((m) => m.content === "Half an ans")?.interrupted).toBe(true);
  });
});
