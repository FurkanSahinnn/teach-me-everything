import { newId } from "@/lib/utils/id";
import type { Passage, Scope, VaultConsent } from "@/lib/obsidian/types";
import { db } from "./schema";
import type {
  ChatMessageRecord,
  ChatRole,
  ChatThreadRecord,
} from "./types";

export type ThreadInput = {
  id?: string;
  workspaceId: string;
  sourceId?: string;
  title: string;
  titleEn?: string;
  pinned?: boolean;
};

export type ThreadPatch = Partial<
  Pick<ChatThreadRecord, "title" | "titleEn" | "pinned">
>;

export type MessageInput = {
  id?: string;
  threadId: string;
  workspaceId: string;
  role: ChatRole;
  content: string;
  contentEn?: string;
  citations?: ChatMessageRecord["citations"];
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  toolUseId?: string;
  toolStatus?: "pending" | "ok" | "error";
  tokensIn?: number;
  tokensOut?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  model?: string;
  stopReason?: string;
  interrupted?: boolean;
  vaultExcerpts?: Passage[];
};

export type MessageUsagePatch = {
  tokensIn?: number | undefined;
  tokensOut?: number | undefined;
  cacheReadTokens?: number | undefined;
  cacheCreationTokens?: number | undefined;
  model?: string | undefined;
  stopReason?: string | undefined;
  interrupted?: boolean | undefined;
};

export async function createThread(
  input: ThreadInput,
): Promise<ChatThreadRecord> {
  const now = Date.now();
  // Keep the discriminator clean from the start: a thread with a sourceId is a
  // reader thread (`scope: "source"`); a thread without one is a workspace
  // thread. Existing rows stay `scope: undefined`, which is fine — the reader
  // list keys off sourceId and the workspace list keys off `scope`.
  const record: ChatThreadRecord = {
    id: input.id ?? newId("thr"),
    workspaceId: input.workspaceId,
    sourceId: input.sourceId,
    title: input.title,
    titleEn: input.titleEn,
    pinned: input.pinned ?? false,
    scope: input.sourceId !== undefined ? "source" : "workspace",
    createdAt: now,
    updatedAt: now,
  };
  await db.chatThreads.add(record);
  return record;
}

// Workspace Chat — create a thread spanning ALL sources in the workspace.
// No sourceId, `scope: "workspace"`. Distinct from `createThread` so callers
// can't accidentally attach a sourceId to a workspace thread.
export async function createWorkspaceThread(
  workspaceId: string,
  title: string,
): Promise<ChatThreadRecord> {
  return createThread({ workspaceId, title });
}

// Workspace Chat — return the newest workspace thread for the workspace, or
// create one. Mirrors `findOrCreateSourceThread` but keys off `scope` instead
// of sourceId. Uses `listWorkspaceChatThreads` (pinned-first, then updatedAt
// desc) so the "newest" thread is the first non-pinned-aware entry.
export async function findOrCreateWorkspaceThread(
  workspaceId: string,
  title: string,
): Promise<ChatThreadRecord> {
  const existing = await listWorkspaceChatThreads(workspaceId);
  if (existing.length > 0 && existing[0] !== undefined) return existing[0];
  return createWorkspaceThread(workspaceId, title);
}

// Workspace Chat — list workspace-scoped chat threads, excluding reader
// (source) threads. Filters in-memory on `scope === "workspace"` (no index on
// scope, by design — no Dexie migration). Sorted pinned-first, then updatedAt
// descending, matching `listThreadsByWorkspace`.
export async function listWorkspaceChatThreads(
  workspaceId: string,
): Promise<ChatThreadRecord[]> {
  const items = await db.chatThreads
    .where("workspaceId")
    .equals(workspaceId)
    .toArray();
  return items
    .filter((t) => t.scope === "workspace")
    .sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
}

// Workspace Chat — persist the active context chips for a thread so the
// grounding toggles survive reopening. `updatedAt` is bumped so the thread
// floats to the top of the workspace-thread list.
export async function setThreadContextScopes(
  threadId: string,
  scopes: string[],
): Promise<void> {
  await db.chatThreads.update(threadId, {
    contextScopes: scopes,
    updatedAt: Date.now(),
  });
}

// Workspace Chat — persist the narrowed source selection for a thread. An
// empty array means "all sources" (the default); we write it verbatim so a
// previously-narrowed thread can be reset back to all. Bumps `updatedAt` so
// the thread floats to the top of the workspace-thread list.
export async function setThreadSelectedSources(
  threadId: string,
  sourceIds: string[],
): Promise<void> {
  await db.chatThreads.update(threadId, {
    selectedSourceIds: sourceIds,
    updatedAt: Date.now(),
  });
}

// Workspace Chat — the Obsidian notes this thread may search. A consent names
// one scope, so changing the scope always withdraws it (Dexie deletes a key
// updated to undefined).
export async function setThreadVaultScope(
  threadId: string,
  scope: Scope | null,
): Promise<void> {
  await db.chatThreads.update(threadId, {
    vaultScope: scope ?? undefined,
    vaultConsent: undefined,
    updatedAt: Date.now(),
  });
}

export async function setThreadVaultConsent(
  threadId: string,
  consent: VaultConsent | null,
): Promise<void> {
  await db.chatThreads.update(threadId, {
    vaultConsent: consent ?? undefined,
    updatedAt: Date.now(),
  });
}

export async function getThread(
  id: string,
): Promise<ChatThreadRecord | undefined> {
  return db.chatThreads.get(id);
}

export async function updateThread(
  id: string,
  patch: ThreadPatch,
): Promise<void> {
  await db.chatThreads.update(id, { ...patch, updatedAt: Date.now() });
}

export async function deleteThread(id: string): Promise<void> {
  await db.transaction("rw", [db.chatThreads, db.chatMessages], async () => {
    await db.chatMessages.where("threadId").equals(id).delete();
    await db.chatThreads.delete(id);
  });
}

export async function renameThread(
  threadId: string,
  title: string,
): Promise<void> {
  const trimmed = title.trim();
  if (!trimmed) throw new Error("Thread title cannot be empty");
  const now = Date.now();
  await db.chatThreads.update(threadId, {
    title: trimmed,
    renamedAt: now,
    updatedAt: now,
  });
}

export async function togglePin(
  threadId: string,
  pinned: boolean,
): Promise<void> {
  await db.chatThreads.update(threadId, {
    pinned,
    updatedAt: Date.now(),
  });
}

export async function forkThread(
  sourceThreadId: string,
  untilMessageId: string,
): Promise<{ newThreadId: string }> {
  return db.transaction("rw", [db.chatThreads, db.chatMessages], async () => {
    const source = await db.chatThreads.get(sourceThreadId);
    if (!source) throw new Error(`Thread not found: ${sourceThreadId}`);
    const allMessages = await db.chatMessages
      .where("[threadId+createdAt]")
      .between(
        [sourceThreadId, 0],
        [sourceThreadId, Number.MAX_SAFE_INTEGER],
        true,
        true,
      )
      .toArray();
    const cutIdx = allMessages.findIndex((m) => m.id === untilMessageId);
    if (cutIdx < 0) {
      throw new Error(`Message not found in thread: ${untilMessageId}`);
    }
    const subset = allMessages.slice(0, cutIdx + 1);

    const now = Date.now();
    const newId_ = newId("thr");
    const forkedTitle = `${source.title} ↗`;
    const newThread: ChatThreadRecord = {
      id: newId_,
      workspaceId: source.workspaceId,
      sourceId: source.sourceId,
      // Carry the discriminator + grounding toggles so a forked WORKSPACE
      // thread stays visible in `listWorkspaceChatThreads` (which filters on
      // scope === "workspace"). Without this the fork was orphaned: invisible
      // in the list and unselectable by the runner's fork handler.
      scope:
        source.scope ??
        (source.sourceId !== undefined ? "source" : "workspace"),
      contextScopes: source.contextScopes,
      selectedSourceIds: source.selectedSourceIds,
      // The copied answers were grounded in this scope under this consent;
      // the fork keeps both so its history never moves silently.
      ...(source.vaultScope ? { vaultScope: source.vaultScope } : {}),
      ...(source.vaultConsent ? { vaultConsent: source.vaultConsent } : {}),
      title: forkedTitle,
      titleEn: source.titleEn ? `${source.titleEn} ↗` : undefined,
      pinned: false,
      createdAt: now,
      updatedAt: now,
    };
    await db.chatThreads.add(newThread);

    let offset = 0;
    for (const m of subset) {
      // The original keeps the usage: cost totals sum every message row, so a
      // copy carrying it would bill the same request twice.
      const copy: ChatMessageRecord = {
        ...m,
        tokensIn: undefined,
        tokensOut: undefined,
        cacheReadTokens: undefined,
        cacheCreationTokens: undefined,
        id: newId("msg"),
        threadId: newId_,
        createdAt: now + offset,
      };
      await db.chatMessages.add(copy);
      offset += 1;
    }

    return { newThreadId: newId_ };
  });
}

export async function listThreadsByWorkspace(
  workspaceId: string,
): Promise<ChatThreadRecord[]> {
  const items = await db.chatThreads
    .where("workspaceId")
    .equals(workspaceId)
    .toArray();
  return items.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });
}

export async function listThreadsBySource(
  sourceId: string,
): Promise<ChatThreadRecord[]> {
  const items = await db.chatThreads
    .where("sourceId")
    .equals(sourceId)
    .toArray();
  return items.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function findOrCreateSourceThread(
  workspaceId: string,
  sourceId: string,
  title: string,
): Promise<ChatThreadRecord> {
  const existing = await db.chatThreads
    .where("sourceId")
    .equals(sourceId)
    .first();
  if (existing) return existing;
  return createThread({ workspaceId, sourceId, title });
}

export async function addMessage(
  input: MessageInput,
): Promise<ChatMessageRecord> {
  const now = Date.now();
  const record: ChatMessageRecord = {
    id: input.id ?? newId("msg"),
    threadId: input.threadId,
    workspaceId: input.workspaceId,
    role: input.role,
    content: input.content,
    contentEn: input.contentEn,
    citations: input.citations,
    toolName: input.toolName,
    toolArgs: input.toolArgs,
    toolUseId: input.toolUseId,
    toolStatus: input.toolStatus,
    tokensIn: input.tokensIn,
    tokensOut: input.tokensOut,
    cacheReadTokens: input.cacheReadTokens,
    cacheCreationTokens: input.cacheCreationTokens,
    model: input.model,
    stopReason: input.stopReason,
    interrupted: input.interrupted,
    ...(input.vaultExcerpts ? { vaultExcerpts: input.vaultExcerpts } : {}),
    createdAt: now,
  };
  await db.transaction("rw", [db.chatMessages, db.chatThreads], async () => {
    await db.chatMessages.add(record);
    await db.chatThreads.update(input.threadId, { updatedAt: now });
  });
  return record;
}

export async function appendAssistantContent(
  messageId: string,
  delta: string,
): Promise<void> {
  const message = await db.chatMessages.get(messageId);
  if (!message) return;
  await db.chatMessages.update(messageId, {
    content: (message.content ?? "") + delta,
  });
}

export async function setMessageContent(
  messageId: string,
  content: string,
): Promise<void> {
  await db.chatMessages.update(messageId, { content });
}

export async function patchMessageUsage(
  messageId: string,
  patch: MessageUsagePatch,
): Promise<void> {
  await db.chatMessages.update(messageId, patch);
}

// Phase 5.5.C.B — persist web-search citations + flag on the assistant
// message. Called once at stream end so reload restores the citation chips.
// `webSearchUsed: false` is allowed so the chat handler can clear the flag
// when the user retried a turn without the web-search toggle.
export async function setMessageWebCitations(
  messageId: string,
  patch: { webSearchUsed: boolean; webCitations?: import("@/lib/ai/web-search/types").WebCitation[] },
): Promise<void> {
  await db.chatMessages.update(messageId, {
    webSearchUsed: patch.webSearchUsed,
    ...(patch.webCitations !== undefined ? { webCitations: patch.webCitations } : {}),
  });
}

export async function listMessages(
  threadId: string,
): Promise<ChatMessageRecord[]> {
  return db.chatMessages
    .where("[threadId+createdAt]")
    .between([threadId, 0], [threadId, Number.MAX_SAFE_INTEGER], true, true)
    .toArray();
}

export async function deleteMessage(id: string): Promise<void> {
  await db.chatMessages.delete(id);
}

const TOOL_RESULT_BODY_CAP = 4096;

export type ToolResultInput = {
  threadId: string;
  workspaceId: string;
  toolUseId: string;
  toolName: string;
  content: string;
  status: "ok" | "error";
};

export async function addToolResult(
  input: ToolResultInput,
): Promise<ChatMessageRecord> {
  const trimmed =
    input.content.length > TOOL_RESULT_BODY_CAP
      ? `${input.content.slice(0, TOOL_RESULT_BODY_CAP)}…`
      : input.content;
  return addMessage({
    threadId: input.threadId,
    workspaceId: input.workspaceId,
    role: "tool",
    content: trimmed,
    toolName: input.toolName,
    toolUseId: input.toolUseId,
    toolStatus: input.status,
  });
}

export async function setToolStatus(
  messageId: string,
  status: "pending" | "ok" | "error",
): Promise<void> {
  await db.chatMessages.update(messageId, { toolStatus: status });
}
