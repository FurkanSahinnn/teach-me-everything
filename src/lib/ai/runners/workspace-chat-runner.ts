"use client";

import { useChatSession } from "@/lib/ai/runners/chat-session";
import { createStreamWriter } from "@/lib/ai/runners/stream-writer";
import { embeddingOrigin } from "@/lib/ai/runners/embedding-origin";
import { trimHistory } from "@/lib/ai/runners/history-budget";
import { createRetryTurn } from "@/lib/ai/runners/retry-turn";
import { planRetry, type RetryPlan } from "@/lib/ai/runners/turns";
import { useStableCallback } from "@/lib/ai/runners/use-stable-callback";
import { parseJsonToolUseFromText } from "@/lib/ai/providers/tool-translator";
import {
  findVaultExcerpts,
  hasVaultAnswers,
  stripVaultCitations,
  vaultAnswerUnsupported,
  vaultConsentValid,
  vaultIndexFor,
  type WorkspaceChatVault,
} from "@/lib/ai/obsidian";
import type { Passage, Scope, VaultConsent } from "@/lib/obsidian/types";

import { useCallback, useMemo, useState } from "react";
import { useLocalePick } from "@/i18n/IntlProvider";
import { getChatProvider, getEmbedProvider } from "@/lib/ai/providers/registry";
import { friendlyChatError, parseEventCode } from "@/lib/ai/runners/chat-errors";
import { getAnthropicOAuthChatProvider } from "@/lib/ai/providers/anthropic-oauth";
import { ProviderError, type ProviderId } from "@/lib/ai/providers/types";
import { getPreset } from "@/lib/ai/providers/presets";
import { findChatOption } from "@/lib/ai/model-options";
import { chatSupportsWebSearch, getWebSearchAdapter } from "@/lib/ai/web-search/adapter";
import type { WebCitation, WebSearchUsage } from "@/lib/ai/web-search/types";
import {
  resolveAnthropicCredential,
  resolveChatCredentialForPreset,
  resolvePresetEndpoint,
} from "@/lib/ai/anthropic-credential";
import { isLocalUrl } from "@/lib/ai/providers/local-bypass";
import { CHAT_MAX_OUTPUT_TOKENS } from "@/lib/ai/prompts/chat-guidance";
import { selectFallbackChunks } from "@/lib/ai/retrieval/fallback";
import { buildWorkspaceChatSystem } from "@/lib/ai/prompts/workspace-chat";
import type { WorkspaceSource } from "@/lib/ai/prompts/workspace-chat";
import { gatherContextBlocks } from "@/lib/ai/context";
import type { ContextScope } from "@/lib/ai/context/types";
import { buildWorkspaceTools, type AnthropicTool } from "@/lib/ai/tools";
import {
  runAddFlashcard,
  runSimplifyExplanation,
  summarizeToolResult,
} from "@/lib/ai/tool-handlers";
import { topKChunks } from "@/lib/ai/retrieval";
import type {
  ContentBlock as AnthropicContentBlock,
  ChatMessage as AnthropicMessage,
} from "@/lib/ai/providers/types";
import { getApiKey } from "@/lib/db/api-keys-repo";
import {
  addMessage,
  addToolResult,
  createWorkspaceThread,
  getThread,
  findOrCreateWorkspaceThread,
  forkThread,
  patchMessageUsage,
  setMessageContent,
  setMessageWebCitations,
  setThreadContextScopes,
  setThreadSelectedSources,
  setThreadVaultConsent,
  setThreadVaultScope,
  setToolStatus,
} from "@/lib/db/chats";
import { deleteFlashcard } from "@/lib/db/flashcards";
import { useToast } from "@/components/ui/Toast";
import {
  useChunksByWorkspace,
  useMessages,
  useObsidianVaults,
  useSources,
  useWorkspaceChatThreads,
} from "@/lib/db/hooks";
import type { ChatMessageRecord, ChunkRecord, SourceRecord } from "@/lib/db/types";
import { findCustomEndpoint, usePrefs, webSearchPrefsToOptions } from "@/stores/prefs";
import { useVault } from "@/stores/vault";
import type { Provider } from "@/lib/db/schema";

// Cross-source retrieval is wider than the single-source reader (10 / 6000):
// the model is synthesising across the whole workspace, so it needs more
// candidate passages and a larger budget. Tunable per the spec (§8).
const RETRIEVAL_TOP_K = 14;
const RETRIEVAL_MAX_TOKENS = 8000;
// When no embeddings exist yet we fall back to the first N chunks across the
// workspace so the chat still functions (degraded but not broken). Capped
// tighter than RETRIEVAL_TOP_K*2 to keep the prompt from ballooning when a
// workspace has thousands of un-embedded chunks.
const RETRIEVAL_FALLBACK_LIMIT = 16;
const MAX_TOOL_ROUNDS = 3;
const FLASHCARD_UNDO_MS = 5000;

const DEFAULT_CONTEXT_SCOPES: ContextScope[] = ["sources"];

export type WorkspaceChatStatus =
  | { kind: "idle" }
  | { kind: "preparing" }
  | { kind: "streaming"; messageId: string; replacing?: readonly string[] }
  | { kind: "error"; code: string; message: string };

export type UseWorkspaceChatArgs = {
  workspaceId: string;
};

export type UseWorkspaceChatResult = {
  threads: ReturnType<typeof useWorkspaceChatThreads>;
  activeThreadId: string | undefined;
  selectThread: (id: string) => void;
  newThread: () => void;
  messages: ChatMessageRecord[];
  chunks: ChunkRecord[];
  chatStatus: WorkspaceChatStatus;
  contextScopes: ContextScope[];
  setContextScopes: (next: ContextScope[]) => void;
  // Source-scope narrowing. Empty ⇒ all workspace sources (default); a
  // non-empty array restricts cross-source retrieval to just those sources.
  selectedSourceIds: string[];
  setSelectedSourceIds: (next: string[]) => void;
  webSearchEnabled: boolean;
  setWebSearchEnabled: (b: boolean) => void;
  vault: WorkspaceChatVault;
  /** `onAccepted` runs once the question is stored; a rejected send never calls
   *  it, so the composer can keep the draft. */
  sendMessage: (text: string, onAccepted?: () => void) => void;
  cancelStream: () => void;
  retry: (messageId: string) => void;
  fork: (messageId: string) => void;
};

// Group a flat list of retrieved chunks back into per-source WorkspaceSource
// records, preserving the chunks' in-document order (the chunks already arrive
// sorted by (sourceId, index) from listChunksByWorkspace, and topKChunks
// preserves nothing in particular — so we sort within each group by index).
// Sources with no retrieved chunks are dropped: the prompt only carries the
// material actually fed to the model. `sourceById` is the workspace source
// catalog so titles/author/type ride along.
function groupChunksBySource(
  chunks: ChunkRecord[],
  sourceById: Map<string, SourceRecord>,
): WorkspaceSource[] {
  const byId = new Map<string, ChunkRecord[]>();
  for (const c of chunks) {
    const arr = byId.get(c.sourceId);
    if (arr) arr.push(c);
    else byId.set(c.sourceId, [c]);
  }
  const out: WorkspaceSource[] = [];
  for (const [sourceId, group] of byId) {
    const src = sourceById.get(sourceId);
    group.sort((a, b) => a.index - b.index);
    const ws: WorkspaceSource = {
      id: sourceId,
      title: src?.title ?? sourceId,
      type: src?.type ?? "pdf",
      chunks: group,
      ...(src?.titleEn !== undefined ? { titleEn: src.titleEn } : {}),
      ...(src?.author !== undefined ? { author: src.author } : {}),
    };
    out.push(ws);
  }
  return out;
}

export function useWorkspaceChat(
  { workspaceId }: UseWorkspaceChatArgs,
): UseWorkspaceChatResult {
  const pick = useLocalePick();
  const locale = usePrefs((s) => s.locale);
  const aiResponseLocale = usePrefs((s) => s.aiResponseLocale);
  const { toast } = useToast();

  const threads = useWorkspaceChatThreads(workspaceId);
  const loadedSources = useSources(workspaceId);
  const sources = useMemo(() => loadedSources ?? [], [loadedSources]);
  const loadedChunks = useChunksByWorkspace(workspaceId);
  const chunks = useMemo(() => loadedChunks ?? [], [loadedChunks]);

  const sourceById = useMemo(() => {
    const m = new Map<string, SourceRecord>();
    for (const s of sources) m.set(s.id, s);
    return m;
  }, [sources]);

  // Active thread selection. Default to the first (pinned-first, newest)
  // workspace thread when the user hasn't explicitly picked one. `newThread`
  // sets a sentinel that forces the next sendMessage to create a fresh thread
  // and clears the visible message list in the meantime.
  const { session, status: chatStatus, threadId: runningThreadId } = useChatSession(
    JSON.stringify(["workspace", workspaceId]),
  );
  const setChatStatus = session.setStatus;
  const [explicitThreadId, setExplicitThreadId] = useState<string | null>(null);
  const [forceNewThread, setForceNewThread] = useState(false);
  const activeThreadId =
    (chatStatus.kind === "preparing" || chatStatus.kind === "streaming") && runningThreadId
      ? runningThreadId
      : forceNewThread
        ? undefined
        : explicitThreadId && threads.some((t) => t.id === explicitThreadId)
          ? explicitThreadId
          : threads.find((t) => t.id === runningThreadId)?.id ?? threads[0]?.id;

  const loadedMessages = useMessages(activeThreadId);
  const messages = useMemo(() => loadedMessages ?? [], [loadedMessages]);

  // Context chips. Initialised from the active thread's persisted scopes (or
  // the default ["sources"]). Local state owns the live value; we mirror it to
  // the thread row via setThreadContextScopes whenever it changes so reopening
  // restores the toggles.
  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId),
    [threads, activeThreadId],
  );
  const [contextScopes, setContextScopesState] =
    useState<ContextScope[]>(DEFAULT_CONTEXT_SCOPES);
  // Source-scope narrowing for the active thread. Empty ⇒ all sources.
  const [selectedSourceIds, setSelectedSourceIdsState] = useState<string[]>([]);
  // Vault scope and the consent bound to it, persisted per thread like the chips.
  const [vaultScope, setVaultScopeState] = useState<Scope | null>(null);
  const [vaultConsent, setVaultConsentState] = useState<VaultConsent | null>(null);
  // True after the user manually toggles a chip in the current session — gates
  // the thread-sync effect so reselecting a thread re-seeds from persistence
  // but in-session edits aren't clobbered by the live-query echo.
  const [syncedThreadId, setSyncedThreadId] = useState<string | undefined>(undefined);
  if (syncedThreadId !== activeThreadId) {
    // Re-seed when the active thread changes (including → undefined for a new
    // thread). Reading the persisted scopes here keeps the chips in sync with
    // whatever the thread was last left at.
    setSyncedThreadId(activeThreadId);
    // An empty list is a saved choice (every chip off), not a missing one.
    const persisted = activeThread?.contextScopes;
    if (persisted) {
      setContextScopesState(persisted as ContextScope[]);
    } else {
      setContextScopesState(DEFAULT_CONTEXT_SCOPES);
    }
    const persistedSources = activeThread?.selectedSourceIds;
    setSelectedSourceIdsState(
      persistedSources && persistedSources.length > 0 ? persistedSources : [],
    );
    setVaultScopeState(activeThread?.vaultScope ?? null);
    setVaultConsentState(activeThread?.vaultConsent ?? null);
  }

  const setContextScopes = useCallback(
    (next: ContextScope[]) => {
      setContextScopesState(next);
      // Persist to the active thread when one exists. A brand-new (not yet
      // created) thread has no row to write to; runChat persists the scopes
      // onto the thread it creates on first send.
      if (activeThreadId) {
        void setThreadContextScopes(activeThreadId, next);
      }
    },
    [activeThreadId],
  );

  const setSelectedSourceIds = useCallback(
    (next: string[]) => {
      setSelectedSourceIdsState(next);
      // Same persistence contract as context scopes: write to the live thread
      // when one exists; runChat persists onto the thread it creates on first
      // send otherwise.
      if (activeThreadId) {
        void setThreadSelectedSources(activeThreadId, next);
      }
    },
    [activeThreadId],
  );

  // Once an answer was grounded in sent excerpts, the scope is fixed: a
  // narrower scope could otherwise resend out-of-scope text through history.
  const vaultLocked = hasVaultAnswers(messages);
  const vaultActive = contextScopes.includes("vault") && vaultScope !== null;
  const chatBindingNow = usePrefs((s) => s.modelBindings.chat);
  const chatPresetIdNow = findChatOption(chatBindingNow)?.presetId;
  const vaultConsentNeeded =
    (vaultActive || vaultLocked) && !vaultConsentValid(vaultConsent, chatPresetIdNow);
  const vaultRows = useObsidianVaults(workspaceId);

  const setVaultScope = useCallback(
    (next: Scope | null) => {
      if (vaultLocked) return;
      setVaultScopeState(next);
      setVaultConsentState(null);
      if (activeThreadId) void setThreadVaultScope(activeThreadId, next);
    },
    [activeThreadId, vaultLocked],
  );

  const grantVaultConsent = useCallback(() => {
    const presetId = findChatOption(usePrefs.getState().modelBindings.chat)?.presetId;
    if (!presetId) return;
    const consent: VaultConsent = { presetId, at: Date.now() };
    setVaultConsentState(consent);
    if (activeThreadId) void setThreadVaultConsent(activeThreadId, consent);
  }, [activeThreadId]);

  const vault = useMemo<WorkspaceChatVault>(
    () => ({
      // A scope whose vault was removed still shows, so it can be turned off.
      available: vaultRows.length > 0 || vaultScope !== null,
      scope: vaultScope,
      setScope: setVaultScope,
      locked: vaultLocked,
      consentNeeded: vaultConsentNeeded,
      historyOnly: vaultConsentNeeded && !vaultActive,
      grantConsent: grantVaultConsent,
    }),
    [vaultRows, vaultScope, setVaultScope, vaultLocked, vaultConsentNeeded, vaultActive, grantVaultConsent],
  );

  // Web-search toggle. Sticky-in-session, seeded from the user's stored
  // default (same pattern as the reader). After the first manual toggle the
  // per-message state owns the value.
  const webSearchDefault = usePrefs((s) => s.webSearchPrefs.enabled);
  const [webSearchOverride, setWebSearchEnabledState] = useState<boolean | null>(null);
  const webSearchEnabled = webSearchOverride ?? webSearchDefault;
  const setWebSearchEnabled = useCallback((next: boolean) => {
    setWebSearchEnabledState(next);
  }, []);
  const selectThread = useCallback((id: string) => {
    if (session.isRunning) return;
    setForceNewThread(false);
    setExplicitThreadId(id);
  }, [session]);

  const newThread = useCallback(() => {
    // Don't tear down a running stream's thread out from under it.
    if (session.isRunning) return;
    setForceNewThread(true);
    setExplicitThreadId(null);
    setContextScopesState(DEFAULT_CONTEXT_SCOPES);
    setSelectedSourceIdsState([]);
    // The scope stays as a starting point for the new chat; its approval does not.
    setVaultConsentState(null);
    setSyncedThreadId(undefined);
  }, [session]);

  const runChat = useCallback(
    async (
      userMessage: string,
      workspaceChunks: ChunkRecord[],
      activeScopes: ContextScope[],
      sourceSelection: string[],
      opts?: {
        webSearchEnabled?: boolean;
        // Answer the stored question again; its old answer stays until the
        // new one has content.
        retry?: RetryPlan;
        /** Called once the question is stored. */
        onAccepted?: () => void;
        // `newThread()` path: force a brand-new workspace thread instead of
        // reusing the newest existing one. Without this, findOrCreate would
        // hand back the most recent thread and "New chat" would be a no-op
        // whenever the workspace already had a thread.
        forceNew?: boolean;
        vault?: { scope: Scope | null; consent: VaultConsent | null };
      },
    ) => {
      const retry = opts?.retry;
      const turn = createRetryTurn(retry?.staleIds);
      return session.run(() => turn.guard(async () => {
      const history = retry?.history ?? messages;
      const vaultScopeForTurn = activeScopes.includes("vault") ? opts?.vault?.scope ?? null : null;
      // Enforcement point for vault privacy, ahead of every write and provider
      // call: excerpts, and answers already grounded in them, only go to the
      // provider the user approved for this chat.
      if (
        (vaultScopeForTurn || hasVaultAnswers(history)) &&
        !vaultConsentValid(opts?.vault?.consent, findChatOption(usePrefs.getState().modelBindings.chat)?.presetId)
      ) {
        setChatStatus({
          kind: "error",
          code: "vault_consent",
          message: pick(
            "Kasa alıntıları için bu sohbette seçili sağlayıcıya onay ver.",
            "Approve sending vault excerpts to the selected provider in this chat first.",
          ),
        });
        return;
      }
      if (session.cancelled) return;
      const useWebSearch = opts?.webSearchEnabled === true;

      // Mark the run in-flight up-front (before the async credential resolution
      // below) so `isBusy` gates the context chips + source picker for the
      // WHOLE turn — including the brief window before a brand-new thread row
      // exists. Without this, a mid-credential-await toggle wouldn't persist and
      // would diverge from the value the turn actually used.
      setChatStatus({ kind: "preparing" });

      // Read fresh from the store (matches the reader): the captured masterKey
      // from the useCallback closure can lag a just-completed unlock.
      const currentMasterKey = useVault.getState().masterKey;
      if (!currentMasterKey) {
        setChatStatus({
          kind: "error",
          code: "vault_locked",
          message: pick("Anahtar kilitli.", "Vault is locked."),
        });
        return;
      }

      // Resolve the user's Settings → Models selection. No hardcoded fallback:
      // the picker is authoritative.
      const chatBinding = usePrefs.getState().modelBindings.chat;
      const chosen = findChatOption(chatBinding);
      if (!chosen) {
        setChatStatus({
          kind: "error",
          code: "model_unknown",
          message: pick(
            "Seçili model artık kayıtlı değil. Ayarlar → Modeller'den başka bir model seç.",
            "Selected model is no longer registered. Pick another in Settings → Models.",
          ),
        });
        return;
      }
      const chatPresetId: ProviderId = chosen.presetId;
      const chatModelId = chosen.modelId;
      const chatPresetLabel =
        getPreset(chatPresetId)?.label ??
        findCustomEndpoint(chatPresetId.replace(/^custom:/, ""))?.label ??
        chatPresetId;
      const chatEndpoint = resolvePresetEndpoint(chatPresetId);

      let apiKey = "";
      let authKind: "oauth" | "api-key" | undefined;

      if (chatPresetId === "anthropic") {
        let credential: Awaited<
          ReturnType<typeof resolveAnthropicCredential>
        > = null;
        try {
          credential = await resolveAnthropicCredential();
        } catch {
          setChatStatus({
            kind: "error",
            code: "key_decrypt",
            message: pick(
              "Anahtar çözülemedi. Vault'u tekrar aç.",
              "Could not decrypt key. Re-open the vault.",
            ),
          });
          return;
        }
        if (!credential) {
          setChatStatus({
            kind: "error",
            code: "key_missing",
            message: pick(
              "Anthropic kimliği yok. Ayarlar → Sağlayıcılar.",
              "No Anthropic credential. Settings → Providers.",
            ),
          });
          return;
        }
        apiKey = credential.key;
        authKind = credential.kind;
      } else if (chatEndpoint.keyless) {
        // No key needed, but a local gateway may have a stored one.
        apiKey = (await resolveChatCredentialForPreset(chatPresetId))?.apiKey ?? "";
      } else {
        let key: string | null = null;
        try {
          key = await getApiKey(chatPresetId as Provider);
        } catch {
          setChatStatus({
            kind: "error",
            code: "key_decrypt",
            message: pick(
              "Anahtar çözülemedi. Vault'u tekrar aç.",
              "Could not decrypt key. Re-open the vault.",
            ),
          });
          return;
        }
        if (!key) {
          setChatStatus({
            kind: "error",
            code: "key_missing",
            message: pick(
              `${chatPresetLabel} için API anahtarı yok. Ayarlar → Sağlayıcılar.`,
              `No API key for ${chatPresetLabel}. Settings → Providers.`,
            ),
          });
          return;
        }
        apiKey = key;
      }

      // Workspace thread (NOT a source thread). On the `newThread()` path we
      // always create a fresh one; otherwise findOrCreate reuses the newest
      // existing workspace thread (or creates the first). Title is derived
      // from the opening message. Context scopes are persisted onto the thread
      // so they survive a reopen even before the user toggles a chip.
      const threadTitle =
        userMessage.slice(0, 60) || pick("Yeni sohbet", "New chat");
      if (session.cancelled) return;
      const thread = opts?.forceNew
        ? await createWorkspaceThread(workspaceId, threadTitle)
        : (activeThreadId ? await getThread(activeThreadId) : undefined)
          ?? await findOrCreateWorkspaceThread(workspaceId, threadTitle);
      // We just (maybe) created a thread; make it the visible one and clear the
      // force-new sentinel so the message list follows it.
      setForceNewThread(false);
      setExplicitThreadId(thread.id);
      setSyncedThreadId(thread.id);
      void setThreadContextScopes(thread.id, activeScopes);
      void setThreadSelectedSources(thread.id, sourceSelection);
      // Scope first: writing it withdraws the old consent, then this turn's applies.
      await setThreadVaultScope(thread.id, opts?.vault?.scope ?? null);
      await setThreadVaultConsent(thread.id, opts?.vault?.consent ?? null);

      session.bindThread(thread.id);
      if (session.cancelled) return;
      if (!retry) {
        await addMessage({
          threadId: thread.id,
          workspaceId,
          role: "user",
          content: userMessage,
        });
        opts?.onAccepted?.();
      }

      // === Cross-source retrieval ===
      // The "Kaynaklar" (sources) chip is a REAL switch: when it's off the
      // tutor ignores the workspace documents entirely and answers from general
      // knowledge (plus web / notes / concepts / etc. if those are toggled on).
      // We model that by leaving the candidate set empty so the <sources> block
      // is empty and the embedding round below is skipped.
      const sourcesEnabled = activeScopes.includes("sources");
      // When sources ARE on, first narrow to the user's source selection. Empty
      // ⇒ all sources; a non-empty selection restricts retrieval to that subset.
      // Ids that no longer map to a live source (a deleted source) are dropped
      // first, so a selection left holding ONLY stale ids collapses back to
      // "all" instead of silently retrieving nothing.
      const liveSourceIds = new Set(sources.map((s) => s.id));
      const liveSelection = sourceSelection.filter((id) =>
        liveSourceIds.has(id),
      );
      const sourceFilter =
        liveSelection.length > 0 ? new Set(liveSelection) : null;
      const candidateChunks: ChunkRecord[] = !sourcesEnabled
        ? []
        : sourceFilter
          ? workspaceChunks.filter((c) => sourceFilter.has(c.sourceId))
          : workspaceChunks;

      // Filter to chunks carrying embeddings; embed the query once; topKChunks
      // over the union. topKChunks skips chunks whose embedding dim doesn't
      // match the query's → skippedCount drives the embedding-mismatch notice.
      const chunksWithEmbeddings = candidateChunks.filter((c) => c.embedding);
      let promptChunks = selectFallbackChunks(candidateChunks, userMessage, RETRIEVAL_FALLBACK_LIMIT);
      let retrievalEmpty = false;
      let skippedCount = 0;

      // A deliberate narrow selection whose sources carry no retrievable chunks
      // (while the workspace DOES have chunks) would otherwise feed an empty
      // <sources> block with no notice. Flag it so the "answering from general
      // knowledge" line fires. Gated on sourcesEnabled: when the chip is off the
      // empty block is intentional (the user opted out), so no notice.
      if (
        sourcesEnabled &&
        sourceFilter &&
        candidateChunks.length === 0 &&
        workspaceChunks.length > 0
      ) {
        retrievalEmpty = true;
        promptChunks = [];
      }

      // Unknown origin leaves the text-ranked fallback chunks in place.
      const origin = embeddingOrigin(chunksWithEmbeddings, sources);
      if (origin) {
        const { provider: embeddingProvider, model: embeddingModel } = origin;
        let embedKey: string | null = null;
        try {
          embedKey =
            embeddingProvider === "ollama" || embeddingProvider === "local-embed"
              ? ""
              : await getApiKey(embeddingProvider as Provider);
        } catch {
          embedKey = null;
        }

        if (embedKey != null) {
          try {
            const queryEmbed = await getEmbedProvider(
              embeddingProvider as ProviderId,
            ).embed({
              apiKey: embedKey,
              model: embeddingModel,
              inputs: [userMessage],
              inputType: "query",
            });
            const queryVec = queryEmbed.vectors[0];
            if (queryVec) {
              const retrieved = topKChunks({
                queryEmbedding: queryVec,
                chunks: chunksWithEmbeddings,
                k: RETRIEVAL_TOP_K,
                maxTokens: RETRIEVAL_MAX_TOKENS,
              });
              skippedCount = retrieved.skippedCount;
              if (retrieved.chunks.length === 0) {
                // Embeddings exist but nothing matched. Clear the fallback
                // chunks so the <sources> block is genuinely empty — otherwise
                // the model sees arbitrary chunks while being told to answer
                // from general knowledge, and may cite irrelevant material.
                retrievalEmpty = true;
                promptChunks = [];
              } else {
                promptChunks = retrieved.chunks.map((r) => r.chunk);
              }
            }
          } catch (err) {
            const code =
              err instanceof ProviderError ? err.code : "embed_failed";
            const rawMessage =
              err instanceof Error
                ? err.message
                : pick("Arama dizini hatası.", "Search index error.");
            setChatStatus({
              kind: "error",
              code,
              message: friendlyChatError(code, rawMessage, pick),
            });
            return;
          }
        }
      }

      // Group the retrieved chunks back into per-source blocks for the prompt.
      const promptSources = groupChunksBySource(promptChunks, sourceById);

      // Gather the toggled context blocks (notes / concepts / roadmap /
      // performance). gatherContextBlocks filters out "sources" and "web"
      // itself, but we pass the full active scope list so the dispatch reads
      // exactly what the chips reflect.
      let contextBlocks: Awaited<ReturnType<typeof gatherContextBlocks>> = [];
      try {
        contextBlocks = await gatherContextBlocks(workspaceId, activeScopes);
      } catch {
        // A failing context builder must never break the chat — the answer
        // simply proceeds without that block. (No telemetry, no surfaced
        // error; the chips remain a best-effort enrichment.)
        contextBlocks = [];
      }

      // Notes are read at send time, so edits and deletions apply to this turn.
      const vaultExcerpts: Passage[] | undefined = vaultScopeForTurn
        ? await findVaultExcerpts(workspaceId, vaultScopeForTurn, userMessage, vaultIndexFor(session))
        : undefined;

      const system = buildWorkspaceChatSystem({
        sources: promptSources,
        contextBlocks,
        locale,
        aiResponseLocale,
        vaultExcerpts,
      });

      // Workspace tool: add_flashcard. Explanation is handled directly. The
      // generate_flashcards / generate_quiz tools are intentionally NOT exposed
      // (see module note + return handoff): their generators run their own
      // nested LLM call and require the human-in-the-loop proposal modal, so
      // auto-persisting from a chat tool round-trip would bypass that flow.
      const tools: AnthropicTool[] = [...buildWorkspaceTools(locale)];

      const webSearchAdapter = useWebSearch && chatSupportsWebSearch(chatPresetId)
        ? getWebSearchAdapter(chatPresetId)
        : null;
      if (webSearchAdapter) {
        const wsOpts = webSearchPrefsToOptions(
          usePrefs.getState().webSearchPrefs,
        );
        const toolBlock = webSearchAdapter.buildToolBlock(wsOpts);
        tools.push(toolBlock as unknown as AnthropicTool);
      }

      const pastMessages: AnthropicMessage[] = history
        .filter(
          (m) =>
            (m.role === "user" || m.role === "assistant") &&
            !m.toolName &&
            m.content.trim().length > 0,
        )
        .map((m) => ({
          role: m.role as "user" | "assistant",
          // Excerpt numbers belong to their own turn; this turn's list differs.
          content: m.role === "assistant" ? stripVaultCitations(m.content) : m.content,
        }));
      const apiMessages: AnthropicMessage[] = [
        ...trimHistory(pastMessages, {
          modelId: chatModelId,
          system,
          current: userMessage,
          maxOutputTokens: CHAT_MAX_OUTPUT_TOKENS,
          selfHosted: isLocalUrl(chatEndpoint.baseUrl),
        }),
        { role: "user", content: userMessage },
      ];

      // A retry replaces the old answer only once the new turn ends cleanly
      // with content: any text, or a tool call.
      let hasContent = false;

      let streamError: { code: string; message: string } | undefined;
      let interrupted = false;
      // Track the last assistant turn so we can append the embedding-mismatch
      // notice to it once the turn settles cleanly (see below).
      let lastAssistantId: string | undefined;
      let lastAssistantBuffer = "";
      let turnText = "";

      const isOAuth = chatPresetId === "anthropic" && authKind === "oauth";

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        if (session.cancelled) { interrupted = true; break; }
        const initialAssistantContent = round > 0 ? "" : [
          ...(vaultExcerpts?.length === 0 ? [pick(
            "Seçili kasa kapsamında bu soruyla eşleşen bir not bulunamadı; kasandan hiçbir şey gönderilmedi.\n\n",
            "No note in the selected vault scope matched this question; nothing from your vault was sent.\n\n",
          )] : []),
          ...(retrievalEmpty ? [pick(
            "Kaynaklarında soruyla doğrudan eşleşen bir pasaj bulamadım — genel bilgiyle yanıtlıyorum.\n\n",
            "I couldn't find a passage in your sources that matches this — answering from general knowledge instead.\n\n",
          )] : []),
        ].join("");
        const assistant = turn.track(await addMessage({
          threadId: thread.id,
          workspaceId,
          role: "assistant",
          content: initialAssistantContent,
          model: chatModelId,
          // Every answer of the turn may cite the same numbered excerpts.
          ...(vaultExcerpts ? { vaultExcerpts } : {}),
        }));

        setChatStatus({ kind: "streaming", messageId: assistant.id, ...turn.replacing });
        lastAssistantId = assistant.id;

        const provider = isOAuth
          ? getAnthropicOAuthChatProvider()
          : getChatProvider(chatPresetId);
        const handle = provider.streamChat({
          apiKey,
          ...(authKind ? { authKind } : {}),
          model: chatModelId,
          system,
          messages: apiMessages,
          maxTokens: CHAT_MAX_OUTPUT_TOKENS,
          tools,
          tool_choice: { type: "auto" },
        });
        session.current = { abort: handle.abort };

        let buffer = initialAssistantContent;
        let tokensIn = 0;
        let tokensOut = 0;
        let cacheRead = 0;
        let cacheCreation = 0;
        let stopReason: string | undefined;
        const toolCalls: { id: string; name: string; input: string }[] = [];
        const webCitations: WebCitation[] = [];
        const webCitationUrls = new Set<string>();
        let webSearchUsage: WebSearchUsage | undefined;

        const writer = createStreamWriter(() => buffer, (text) => setMessageContent(assistant.id, text));
        const scheduleFlush = writer.schedule;

        try {
          for await (const event of handle.events) {
            if (session.cancelled) { interrupted = true; break; }
            if (event.kind === "start") {
              tokensIn = event.usage.input_tokens ?? tokensIn;
              cacheRead = event.usage.cache_read_input_tokens ?? cacheRead;
              cacheCreation =
                event.usage.cache_creation_input_tokens ?? cacheCreation;
            } else if (event.kind === "text") {
              if (event.delta) hasContent = true;
              buffer += event.delta;
              scheduleFlush();
            } else if (event.kind === "tool_start") {
              hasContent = true;
              toolCalls[event.index] = {
                id: event.id,
                name: event.name,
                input: "",
              };
            } else if (event.kind === "tool_input_delta") {
              const slot = toolCalls[event.index];
              if (slot) slot.input += event.partial;
            } else if (event.kind === "tool_stop") {
              // boundary marker; nothing to do
            } else if (event.kind === "delta") {
              tokensOut = event.usage.output_tokens ?? tokensOut;
              tokensIn = event.usage.input_tokens ?? tokensIn;
              cacheRead = event.usage.cache_read_input_tokens ?? cacheRead;
              cacheCreation =
                event.usage.cache_creation_input_tokens ?? cacheCreation;
              stopReason = event.stopReason ?? stopReason;
            } else if (event.kind === "stop") {
              // final flush handled below
            } else if (event.kind === "abort") {
              interrupted = true;
              break;
            } else if (event.kind === "error") {
              streamError = {
                code: event.status === 401 ? "unauthorized" : "stream",
                message: event.message,
              };
              break;
            } else if (event.kind === "raw" && webSearchAdapter) {
              const parsed = webSearchAdapter.parseStreamEvent(event.payload);
              if (parsed) {
                let appended = false;
                for (const c of parsed.citations) {
                  if (!webCitationUrls.has(c.result.url)) {
                    webCitationUrls.add(c.result.url);
                    webCitations.push(c);
                    appended = true;
                  }
                }
                if (parsed.usage) webSearchUsage = parsed.usage;
                if (appended) {
                  await setMessageWebCitations(assistant.id, {
                    webSearchUsed: true,
                    webCitations: [...webCitations],
                  });
                }
              }
            }
          }
        } catch (err) {
          streamError = {
            code: "stream",
            message: err instanceof Error ? err.message : "Stream failed",
          };
        }

        // Models without native tools write the call into their answer.
        if (toolCalls.some((t) => t?.id.startsWith("json-"))) {
          buffer = parseJsonToolUseFromText(buffer).cleanText;
        }
        await writer.finish();
        interrupted ||= session.cancelled;
        lastAssistantBuffer = buffer;
        turnText += buffer;
        await patchMessageUsage(assistant.id, {
          tokensIn: tokensIn || undefined,
          tokensOut: tokensOut || undefined,
          cacheReadTokens: cacheRead || undefined,
          cacheCreationTokens: cacheCreation || undefined,
          stopReason,
          interrupted: interrupted ? true : undefined,
        });
        if (webSearchAdapter && (webCitations.length > 0 || webSearchUsage)) {
          await setMessageWebCitations(assistant.id, {
            webSearchUsed: true,
            webCitations: [...webCitations],
          });
        }

        session.current = null;

        if (streamError || interrupted) break;

        const realToolCalls = toolCalls.filter(
          (t): t is { id: string; name: string; input: string } => Boolean(t),
        );
        const hasToolWork = realToolCalls.length > 0;
        const shouldExecuteTools = isOAuth
          ? hasToolWork
          : stopReason === "tool_use" && hasToolWork;
        if (!shouldExecuteTools) break;

        const assistantBlocks: AnthropicContentBlock[] = [];
        if (buffer) assistantBlocks.push({ type: "text", text: buffer });
        const parsedCalls = realToolCalls.map((tc) => {
          let input: Record<string, unknown> = {};
          try {
            input = tc.input
              ? (JSON.parse(tc.input) as Record<string, unknown>)
              : {};
          } catch {
            input = {};
          }
          return { ...tc, parsed: input };
        });
        for (const tc of parsedCalls) {
          assistantBlocks.push({
            type: "tool_use",
            id: tc.id,
            name: tc.name,
            input: tc.parsed,
          });
        }
        apiMessages.push({ role: "assistant", content: assistantBlocks });

        const resultBlocks: AnthropicContentBlock[] = [];
        let simplifyExtraText: string | null = null;

        for (const tc of parsedCalls) {
          if (session.cancelled) { interrupted = true; break; }
          const toolUseRecord = turn.track(await addMessage({
            threadId: thread.id,
            workspaceId,
            role: "assistant",
            content: "",
            toolName: tc.name,
            toolArgs: tc.parsed,
            toolUseId: tc.id,
            toolStatus: "pending",
          }));

          if (session.cancelled) {
            await setToolStatus(toolUseRecord.id, "error");
            interrupted = true;
            break;
          }
          let resultStr = "";
          let status: "ok" | "error" = "ok";
          // Anchor for add_flashcard. The handler prefers the CITED chunk's own
          // source (cross-source correctness, resolved via sourceChunkId/
          // section against the full workspace chunk set); this is only the
          // fallback when no chunk resolves. Never fall back to workspaceId —
          // that is not a sourceId and would dangle.
          const anchorSourceId = promptSources[0]?.id ?? sources[0]?.id;
          const handlerCtx = {
            workspaceId,
            ...(anchorSourceId ? { sourceId: anchorSourceId } : {}),
            chunks: promptChunks,
            locale,
          };

          if (tc.name === "add_flashcard") {
            const r = await runAddFlashcard(tc.parsed, handlerCtx);
            resultStr = summarizeToolResult(tc.name, r);
            status = r.ok ? "ok" : "error";
            if (r.ok) {
              const flashcardId = r.flashcardId;
              toast({
                variant: "success",
                title: pick("Kart eklendi", "Card added"),
                description: `${tc.parsed.question as string}`.slice(0, 80),
                duration: FLASHCARD_UNDO_MS,
                action: {
                  label: pick("Geri al", "Undo"),
                  onClick: () => {
                    void deleteFlashcard(flashcardId).then(() => {
                      toast({
                        variant: "info",
                        title: pick("Kart geri alındı", "Card removed"),
                      });
                    });
                  },
                },
              });
            } else {
              toast({
                variant: "error",
                title: pick("Kart eklenemedi", "Could not add card"),
                description: r.error,
              });
            }
          } else if (tc.name === "simplify_explanation") {
            const r = runSimplifyExplanation(tc.parsed, userMessage, locale);
            resultStr = summarizeToolResult(tc.name, r);
            simplifyExtraText = r.requeue;
            turn.track(await addMessage({
              threadId: thread.id,
              workspaceId,
              role: "user",
              content: r.requeue,
            }));
          } else {
            resultStr = JSON.stringify({ ok: false, error: "unknown_tool" });
            status = "error";
          }

          turn.track(await addToolResult({
            threadId: thread.id,
            workspaceId,
            toolUseId: tc.id,
            toolName: tc.name,
            content: resultStr,
            status,
          }));
          await setToolStatus(toolUseRecord.id, status);
          resultBlocks.push({
            type: "tool_result",
            tool_use_id: tc.id,
            content: resultStr,
            ...(status === "error" ? { is_error: true } : {}),
          });
        }

        // OAuth: the tool round-trip already happened server-side in the SDK;
        // skip the follow-up turn entirely.
        if (isOAuth) break;

        const userBlocks: AnthropicContentBlock[] = [...resultBlocks];
        if (simplifyExtraText) {
          userBlocks.push({ type: "text", text: simplifyExtraText });
        }
        apiMessages.push({ role: "user", content: userBlocks });
      }

      session.current = null;
      interrupted ||= session.cancelled;
      if (retry) {
        if (!streamError && !interrupted && !hasContent) {
          streamError = {
            code: "empty_response",
            message: pick("Sağlayıcı boş yanıt döndürdü.", "The provider returned an empty response."),
          };
        }
        if (streamError || interrupted) {
          await turn.discard();
          lastAssistantId = undefined;
          if (!streamError) {
            toast({
              variant: "info",
              title: pick(
                "Yeniden deneme durduruldu, önceki yanıt korundu.",
                "Retry stopped. Your previous answer was kept.",
              ),
            });
          }
        } else {
          await turn.commit();
        }
      }
      if (interrupted && lastAssistantId) {
        await patchMessageUsage(lastAssistantId, { interrupted: true });
      }

      // Surface the embedding-dim mismatch as a non-fatal notice. topKChunks
      // skips chunks whose embedding dim doesn't match the query's (sources
      // indexed under a different embedder) — when that happened on a clean
      // turn, append a one-line italic note to the answer so the user knows
      // some material was excluded. Likewise when excerpts were sent but the
      // answer cites none of them. Appended to the settled buffer (we run
      // after the final flush) so it never races the streaming writer.
      if (!streamError && !interrupted && lastAssistantId !== undefined) {
        const notices: string[] = [];
        if (skippedCount > 0) {
          notices.push(pick(
            "Bazı kaynaklar farklı bir embedding modeliyle indexlenmiş ve bu yanıt için atlandı.",
            "Some sources were indexed with a different embedding model and were skipped for this answer.",
          ));
        }
        if (vaultExcerpts && vaultAnswerUnsupported(turnText, vaultExcerpts.length)) {
          notices.push(pick(
            "Bu yanıt notlarındaki alıntılara dayanmıyor.",
            "This answer is not supported by your notes.",
          ));
        }
        if (notices.length > 0) {
          await setMessageContent(
            lastAssistantId,
            lastAssistantBuffer + notices.map((notice) => `\n\n_${notice}_`).join(""),
          );
        }
      }

      if (streamError) {
        const parsed = parseEventCode(streamError.message);
        const finalCode =
          streamError.code === "unauthorized" ||
          streamError.code === "rate_limited" ||
          streamError.code === "network"
            ? streamError.code
            : parsed.code ?? streamError.code;
        const preferredAuth = usePrefs.getState().preferredAnthropicAuth;
        const fellBackFromOAuth =
          chatPresetId === "anthropic" &&
          authKind === "api-key" &&
          preferredAuth === "oauth";
        setChatStatus({
          kind: "error",
          code: finalCode,
          message: friendlyChatError(finalCode, parsed.clean, pick, {
            presetLabel: chatPresetLabel,
            modelId: chatModelId,
            ...(authKind ? { authKind } : {}),
            ...(fellBackFromOAuth ? { fellBackFromOAuth: true } : {}),
            ...(retry ? { keptPrevious: true } : {}),
            ...(parsed.clean && parsed.clean !== streamError.message
              ? { upstreamDetail: parsed.clean }
              : { upstreamDetail: streamError.message }),
          }),
        });
        return;
      }

    }), pick("Yanıt tamamlanamadı. Lütfen tekrar deneyin.", "Could not complete the response. Please try again."));
    },
    [
      session,
      setChatStatus,
      activeThreadId,
      locale,
      aiResponseLocale,
      messages,
      pick,
      sourceById,
      sources,
      toast,
      workspaceId,
    ],
  );

  const sendMessage = useCallback(
    (raw: string, onAccepted?: () => void) => {
      const message = raw.trim();
      // Re-entry guard: never kick off a second turn while one is in flight.
      if (!message || session.isRunning) return;
      void runChat(message, chunks, contextScopes, selectedSourceIds, {
        webSearchEnabled,
        // Only the FIRST message after `newThread()` forces a new thread;
        // runChat clears the sentinel once the thread exists so follow-up
        // turns in that fresh thread reuse it.
        ...(forceNewThread ? { forceNew: true } : {}),
        vault: { scope: vaultScope, consent: vaultConsent },
        ...(onAccepted ? { onAccepted } : {}),
      });
    },
    [
      session,
      chunks,
      contextScopes,
      forceNewThread,
      runChat,
      selectedSourceIds,
      vaultConsent,
      vaultScope,
      webSearchEnabled,
    ],
  );

  const cancelStream = useCallback(() => {
    session.cancel();
  }, [session]);

  const retry = useStableCallback((messageId: string) => {
    if (session.isRunning) return;
    const plan = planRetry(messages, messageId);
    if (!plan) return;
    void runChat(plan.question.content, chunks, contextScopes, selectedSourceIds, {
      webSearchEnabled,
      retry: plan,
      vault: { scope: vaultScope, consent: vaultConsent },
    });
  });

  const fork = useStableCallback(
    (messageId: string) => {
      void (async () => {
        if (!activeThreadId || session.isRunning) return;
        try {
          const { newThreadId } = await forkThread(activeThreadId, messageId);
          setForceNewThread(false);
          setExplicitThreadId(newThreadId);
          setSyncedThreadId(undefined);
          toast({
            variant: "success",
            title: pick("Yeni sohbet açıldı", "Forked into new chat"),
          });
        } catch (err) {
          toast({
            variant: "error",
            title: pick("Çatallanamadı", "Fork failed"),
            description: err instanceof Error ? err.message : String(err),
          });
        }
      })();
    },
  );

  return {
    threads,
    activeThreadId,
    selectThread,
    newThread,
    messages,
    chunks,
    chatStatus,
    contextScopes,
    setContextScopes,
    selectedSourceIds,
    setSelectedSourceIds,
    webSearchEnabled,
    setWebSearchEnabled,
    vault,
    sendMessage,
    cancelStream,
    retry,
    fork,
  };
}
