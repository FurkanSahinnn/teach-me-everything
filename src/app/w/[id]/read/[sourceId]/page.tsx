"use client";

import { useChatSession } from "@/lib/ai/runners/chat-session";
import { createStreamWriter } from "@/lib/ai/runners/stream-writer";
import { embeddingOrigin } from "@/lib/ai/runners/embedding-origin";
import { trimHistory } from "@/lib/ai/runners/history-budget";
import { createRetryTurn, visibleMessages } from "@/lib/ai/runners/retry-turn";
import { lastTurnStart, planRetry, type RetryPlan } from "@/lib/ai/runners/turns";
import { useStableCallback } from "@/lib/ai/runners/use-stable-callback";
import { parseJsonToolUseFromText } from "@/lib/ai/providers/tool-translator";
import { addCitationAsSource } from "@/components/notebook/citation-to-source";
import { ReaderOutline } from "@/components/notebook/ReaderOutline";
import { ReaderHighlightsButton } from "@/components/highlights/HighlightEntryPoints";
import { ReaderSelectionToolbar } from "@/components/notebook/ReaderSelectionToolbar";
import { applyHighlights } from "@/components/notebook/reader-highlights";
import { usePreparedDraft } from "@/components/notebook/use-prepared-draft";
import { useRoomForComposer } from "@/components/notebook/use-room-for-composer";
import { useStickToBottom } from "@/components/notebook/use-stick-to-bottom";

import {
  AlertCircle,
  ArrowLeft,
  BookText,
  CircleStop,
  CornerUpLeft,
  FileImage,
  Gauge,
  Globe,
  KeyRound,
  Languages,
  Loader2,
  Lock,
  Send,
  Settings2,
  Sparkles,
  SquareStack,
  X,
} from "lucide-react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useRouteParams } from "@/lib/utils/route-params";
import { useTranslations } from "next-intl";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import { GrowingTextarea } from "@/components/ui/GrowingTextarea";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { AppShell } from "@/components/shell/AppShell";
import { TweaksPanel } from "@/components/shell/TweaksPanel";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  findChunkForRef,
  parseCitations,
} from "@/components/notebook/CitationChip";
import { ChatBubble as ChatBubbleStandalone } from "@/components/notebook/ChatBubble";
import { ChatThreadSidebar } from "@/components/notebook/ChatThreadSidebar";
import { ReaderLayout } from "@/components/notebook/ReaderLayout";
import { useReadingPosition } from "@/hooks/use-reading-position";
import { WebCitationPeekModal } from "@/components/notebook/WebCitationPeekModal";
import { GenerateBatchModal } from "@/components/flashcards/GenerateBatchModal";
import { useLocalePick } from "@/i18n/IntlProvider";
import { getChatProvider, getEmbedProvider } from "@/lib/ai/providers/registry";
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
import { friendlyChatError, parseEventCode } from "@/lib/ai/runners/chat-errors";
import { deriveContextFill } from "@/lib/ai/context-window";
import { buildReaderUserMessage, CHAT_MAX_OUTPUT_TOKENS } from "@/lib/ai/prompts/chat-guidance";
import { selectFallbackChunks } from "@/lib/ai/retrieval/fallback";
import { buildNotebookSystem } from "@/lib/ai/prompts/notebook-chat";
import { buildNotebookTools, type AnthropicTool } from "@/lib/ai/tools";
import {
  runAddFlashcard,
  runOpenCitation,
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
  getThread,
  findOrCreateSourceThread,
  forkThread,
  patchMessageUsage,
  setMessageContent,
  setMessageWebCitations,
  setToolStatus,
} from "@/lib/db/chats";
import { deleteFlashcard } from "@/lib/db/flashcards";
import { updateSourceReaderView } from "@/lib/db/sources";
import {
  SaveJournalEntryModal,
  type SaveJournalEntryDraft,
} from "@/components/study/SaveJournalEntryModal";
import { ingestErrorText } from "@/lib/ingest/document-error";
import type { StudySourceRef } from "@/lib/study/types";
import { useToast } from "@/components/ui/Toast";
import {
  useChunksBySource,
  useHighlightsBySource,
  useMessages,
  useSource,
  useSourceBlob,
  useSources,
  useThreadsBySource,
  useWorkspace,
} from "@/lib/db/hooks";
import type {
  ChatMessageRecord,
  ChunkRecord,
  EmbeddingStatus,
  HighlightRecord,
  IngestStatus,
  PdfReaderView,
  ReadingPosition,
  ReaderTab,
  SourceReaderView,
  SourceRecord,
} from "@/lib/db/types";
import type { AiResponseLocale } from "@/stores/prefs";
import { findCustomEndpoint, usePrefs, webSearchPrefsToOptions } from "@/stores/prefs";
import { useSelection, type SelectionData } from "@/stores/selection";
import { pendingTutorQuestion } from "@/stores/tutor-question";
import { useVault } from "@/stores/vault";
import { cn } from "@/lib/utils/cn";
import type { Provider } from "@/lib/db/schema";
import {
  stripMarkdownHeading,
} from "@/lib/reader/markdown";
import {
  splitChunkIntoMarkdownSegments,
} from "@/lib/reader/outline";

// pdfjs-dist is large (~2MB) — only load when the user actually opens
// "Original PDF" mode. ssr:false avoids attempting to import the worker
// during server render where window/document are absent.
const PdfViewer = dynamic(
  () => import("@/components/sources/PdfViewer").then((m) => m.PdfViewer),
  { ssr: false },
);


const RETRIEVAL_TOP_K = 10;
const RETRIEVAL_MAX_TOKENS = 6000;
const RETRIEVAL_FALLBACK_LIMIT = 12;
const MAX_TOOL_ROUNDS = 3;
const FLASHCARD_UNDO_MS = 5000;

const ReaderNotesPanel = dynamic(() =>
  import("@/components/notebook/ReaderNotesPanel").then((module) => module.ReaderNotesPanel),
);

const STATUS_COPY: Record<IngestStatus, { tr: string; en: string; tone: "info" | "warn" | "err" | "ok" }> = {
  pending: { tr: "Yükleme sırasında", en: "Waiting to be read", tone: "info" },
  parsing: { tr: "Dosya okunuyor", en: "Reading the file", tone: "info" },
  chunking: { tr: "Bölümlere ayrılıyor", en: "Splitting", tone: "info" },
  ready: { tr: "Hazır", en: "Ready", tone: "ok" },
  error: { tr: "Dosya okunamadı", en: "Could not read file", tone: "err" },
};

const EMBEDDING_COPY: Record<
  EmbeddingStatus,
  { tr: string; en: string; tone: "info" | "warn" | "err" | "ok" }
> = {
  missing: { tr: "Arama dizini yok", en: "No search index", tone: "warn" },
  queued: { tr: "Arama dizini bekliyor", en: "Search index queued", tone: "info" },
  embedding: { tr: "Arama dizini hazırlanıyor", en: "Building search index", tone: "info" },
  ready: { tr: "AI arama hazır", en: "AI search ready", tone: "ok" },
  skipped: { tr: "Arama dizini atlandı", en: "Search index skipped", tone: "warn" },
  error: { tr: "Arama dizini hatası", en: "Search index failed", tone: "err" },
};

type ChatStatus =
  | { kind: "idle" }
  | { kind: "preparing" }
  | { kind: "streaming"; messageId: string; replacing?: readonly string[] }
  | { kind: "error"; code: string; message: string };

export default function NotebookReaderPage() {
  const { id: workspaceId, sourceId } = useRouteParams<{ id: string; sourceId: string }>();
  return <NotebookReader key={`${workspaceId}/${sourceId}`} workspaceId={workspaceId} sourceId={sourceId} />;
}

function NotebookReader({ workspaceId, sourceId }: { workspaceId: string; sourceId: string }) {
  const t = useTranslations("reader");
  const pick = useLocalePick();
  const locale = usePrefs((s) => s.locale);
  const aiResponseLocale = usePrefs((s) => s.aiResponseLocale);
  const setAiResponseLocale = usePrefs((s) => s.setAiResponseLocale);
  const router = useRouter();
  const searchParams = useSearchParams();
  const source = useSource(sourceId);
  const { toast } = useToast();
  const [viewOverrides, setViewOverrides] = useState<SourceReaderView>({});
  const [readingCitation, setReadingCitation] = useState(false);
  const readerView = { ...source?.readerView, ...viewOverrides };
  const sourceHasPdf = source?.type === "pdf" || source?.meta?.extractor === "arxiv-pdf";
  const viewMode = sourceHasPdf && readerView.mode === "pdf" && !readingCitation ? "pdf" : "reading";
  const tabParam = searchParams.get("tab");
  const activeTab = tabParam === "chat" || tabParam === "notes" || tabParam === "source"
    ? tabParam
    : readerView.tab ?? "source";
  const panelCollapsed = readerView.panelCollapsed === true;

  const changeReaderView = useCallback((patch: SourceReaderView) => {
    if (patch.mode) setReadingCitation(false);
    setViewOverrides((current) => ({ ...current, ...patch }));
    void updateSourceReaderView(sourceId, patch).catch(() => {
      toast({
        variant: "error",
        title: locale === "en" ? "Could not save reader settings" : "Okuyucu ayarları kaydedilemedi",
      });
    });
  }, [sourceId, locale, toast]);

  const setActiveTab = useCallback(
    (next: ReaderTab, clearChunk = false) => {
      if (next === activeTab && !clearChunk) return;
      if (!clearChunk) changeReaderView({ tab: next });
      const sp = new URLSearchParams(searchParams.toString());
      if (next === "source" && !clearChunk) sp.delete("tab");
      else sp.set("tab", next);
      if (clearChunk) sp.delete("chunk");
      const qs = sp.toString();
      router.replace(qs ? `?${qs}` : "?", { scroll: false });
    },
    [activeTab, changeReaderView, router, searchParams],
  );

  const ws = useWorkspace(workspaceId);
  const loadedChunks = useChunksBySource(sourceId);
  const chunks = useMemo(() => loadedChunks ?? [], [loadedChunks]);
  const highlights = useHighlightsBySource(sourceId) ?? [];
  // Phase 6.9.7 — surface note-sources in chat citations. Workspace-scoped
  // list so the emerald NotebookPen chip can fire for ANY citation whose
  // chunk resolves to a note-source (cross-source retrieval is forward-
  // looking, but the lookup is correct today). Memoize the Set + Map so the
  // ChatBubble useMemo dep doesn't churn on every re-render.
  const loadedAllWorkspaceSources = useSources(workspaceId);
  const allWorkspaceSources = useMemo(() => loadedAllWorkspaceSources ?? [], [loadedAllWorkspaceSources]);
  const noteSourceById = useMemo(() => {
    const m = new Map<string, { noteId: string | undefined }>();
    for (const s of allWorkspaceSources) {
      if (s.type === "note") {
        m.set(s.id, { noteId: s.noteId });
      }
    }
    return m;
  }, [allWorkspaceSources]);
  const noteSourceIds = useMemo(
    () => new Set(noteSourceById.keys()),
    [noteSourceById],
  );

  const isVaultUnlocked = useVault((s) => s.isUnlocked);
  const masterKey = useVault((s) => s.masterKey);

  const loadedThreadsForSource = useThreadsBySource(sourceId);
  const threadsForSource = useMemo(() => loadedThreadsForSource ?? [], [loadedThreadsForSource]);
  const { session, status: chatStatus, threadId: runningThreadId } = useChatSession(
    JSON.stringify(["reader", workspaceId, sourceId]),
  );
  const setChatStatus = session.setStatus;
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  // Sort pinned-first then newest. Default to first sorted thread when no
  // explicit selection has been made yet.
  const sortedThreads = useMemo(
    () =>
      [...threadsForSource].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      }),
    [threadsForSource],
  );
  const threadId =
    (chatStatus.kind === "preparing" || chatStatus.kind === "streaming") && runningThreadId
      ? runningThreadId
      : activeThreadId && sortedThreads.some((t) => t.id === activeThreadId)
        ? activeThreadId
        : sortedThreads.find((t) => t.id === runningThreadId)?.id ?? sortedThreads[0]?.id;
  const loadedMessages = useMessages(threadId);
  const messages = useMemo(() => loadedMessages ?? [], [loadedMessages]);

  // Draft text lives INSIDE ChatPanel — keeping it here would re-render
  // the entire ReaderPanel (Reading article + PdfViewer if mounted +
  // chunks list + sidebars) on every keystroke, which causes visible
  // typing lag on long sources.
  // When the user clicks "Sor" on a selection popover, we don't auto-send a
  // canned "explain this" prompt anymore — the selected passage shows up as
  // a quote chip above the input so the user can write their own question.
  // Cleared on send (the chip's text is prepended to the final message) or
  // via the explicit X button on the chip.
  const [quotedText, setQuotedText] = useState<string | null>(() => pendingTutorQuestion(sourceId)?.quote ?? null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (quotedText && activeTab === "chat" && !panelCollapsed) {
      composerRef.current?.focus({ preventScroll: true });
    }
  }, [activeTab, panelCollapsed, quotedText]);
  const [, setVaultModalOpen] = useState(false);
  const [genCardsOpen, setGenCardsOpen] = useState(false);
  // When the user clicks "Karta çevir" on a chat bubble, we capture the
  // exchange into single-mode state and let the modal forward the chat
  // context to runFlashcardGen. Cleared on close so the source-wide CTA
  // re-opens in batch mode.
  const [singleCardsCtx, setSingleCardsCtx] = useState<
    { chatContext: string; threadId?: string } | null
  >(null);

  // Phase 5.5.C.B — web-search peek modal target. ChatBubble forwards
  // chip clicks here; `WebCitationPeekModal` reads + renders + offers
  // "Make a source" against `ingestResearchUrl`.
  const [peekCitation, setPeekCitation] = useState<WebCitation | null>(null);
  // Sticky-in-session toggle. Initialized from the user's stored default
  // in Settings → Search & research (`prefs.webSearchPrefs.enabled`) but the
  // user can flip it per-message; we don't write the per-message state
  // back to prefs because the Settings value is "what to start with",
  // not "what's currently active".
  const webSearchDefault = usePrefs((s) => s.webSearchPrefs.enabled);
  const [webSearchEnabled, setWebSearchEnabled] = useState<boolean>(webSearchDefault);
  // Re-sync once if the user changes the default in Settings while this
  // page is mounted but BEFORE they've toggled per-message. After the
  // first toggle the per-message state owns the value.
  const userHasToggledRef = useRef(false);
  useEffect(() => {
    if (!userHasToggledRef.current) setWebSearchEnabled(webSearchDefault);
  }, [webSearchDefault]);
  const handleWebSearchToggle = useCallback((next: boolean) => {
    userHasToggledRef.current = true;
    setWebSearchEnabled(next);
  }, []);

  // Build chatContext from the assistant message + its preceding user turn
  // so the prompt has both Q and A. Truncate each side to ~600 chars to
  // keep the system block compact and preserve cache hits.
  const handleProposeCardsFromMessage = useCallback(
    (messageId: string) => {
      const idx = messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return;
      const assistant = messages[idx];
      if (!assistant || assistant.role !== "assistant") return;
      let userTurn = "";
      for (let i = idx - 1; i >= 0; i -= 1) {
        const m = messages[i];
        if (m && m.role === "user") {
          userTurn = m.content ?? "";
          break;
        }
      }
      const trim = (s: string, max = 600): string =>
        s.length <= max ? s : `${s.slice(0, max).trim()}…`;
      const userLabel = pick("Kullanıcı", "User");
      const assistantLabel = pick("Asistan", "Assistant");
      const ctxParts: string[] = [];
      if (userTurn) ctxParts.push(`${userLabel}: ${trim(userTurn)}`);
      if (assistant.content) {
        ctxParts.push(`${assistantLabel}: ${trim(assistant.content)}`);
      }
      if (ctxParts.length === 0) return;
      setSingleCardsCtx({
        chatContext: ctxParts.join("\n\n"),
        ...(threadId ? { threadId } : {}),
      });
    },
    [messages, pick, threadId],
  );

  // Draft surfaced to SaveJournalEntryModal. The reader extracts the Q&A
  // pair + citation refs; the modal handles AI-suggested title/tags and
  // the actual createStudyJournalEntry write so the user can review and
  // edit metadata before persisting.
  const [journalDraft, setJournalDraft] =
    useState<SaveJournalEntryDraft | null>(null);

  // Build a SaveJournalEntryDraft from the assistant turn (paired with its
  // preceding user question) and open SaveJournalEntryModal. We extract
  // `[§ref]` citations from the assistant text and resolve them back to
  // chunk ids so the journal entry can deep-link into the right source
  // passages later. When no citations were emitted (model answered without
  // grounding), fall back to a single sourceId-only ref so the entry still
  // routes back to this source.
  const handleSaveJournalEntry = useCallback(
    (messageId: string) => {
      const idx = messages.findIndex((m) => m.id === messageId);
      if (idx === -1) return;
      const assistant = messages[idx];
      if (!assistant || assistant.role !== "assistant" || !assistant.content) return;
      let userTurn = "";
      for (let i = idx - 1; i >= 0; i -= 1) {
        const m = messages[i];
        if (m && m.role === "user") {
          userTurn = m.content ?? "";
          break;
        }
      }
      if (!userTurn || !source) return;

      const citationRefs = parseCitations(assistant.content)
        .filter((tok) => tok.kind === "citation")
        .map((tok) => (tok.kind === "citation" ? tok.ref : ""));
      const citedById = new Map<string, ChunkRecord>();
      for (const ref of citationRefs) {
        const chunk = findChunkForRef(ref, chunks);
        if (chunk && !citedById.has(chunk.id)) citedById.set(chunk.id, chunk);
      }
      const refsBySource = new Map<string, string[]>();
      const citedSectionsSet = new Set<string>();
      for (const chunk of citedById.values()) {
        const arr = refsBySource.get(chunk.sourceId) ?? [];
        arr.push(chunk.id);
        refsBySource.set(chunk.sourceId, arr);
        const section = chunk.section ?? chunk.headings?.[0];
        if (section) citedSectionsSet.add(section);
      }
      const sourceRefs: StudySourceRef[] = [...refsBySource.entries()].map(
        ([sId, chunkIds]) => ({ sourceId: sId, chunkIds }),
      );
      if (sourceRefs.length === 0) sourceRefs.push({ sourceId });

      const trimmedQuestion =
        userTurn.length > 500 ? `${userTurn.slice(0, 500).trim()}…` : userTurn;

      const draftSource: SaveJournalEntryDraft["source"] = { id: sourceId };
      if (source.title !== undefined) draftSource.title = source.title;
      if (source.titleEn !== undefined) draftSource.titleEn = source.titleEn;
      if (source.author !== undefined) draftSource.author = source.author;

      const draft: SaveJournalEntryDraft = {
        workspaceId,
        workspace: {
          name: ws?.name ?? "",
          ...(ws?.goal !== undefined ? { goal: ws.goal } : {}),
        },
        source: draftSource,
        question: trimmedQuestion,
        answerMarkdown: assistant.content,
        sourceRefs,
        ...(citedSectionsSet.size > 0
          ? { citedSections: [...citedSectionsSet] }
          : {}),
      };
      setJournalDraft(draft);
    },
    [chunks, messages, source, sourceId, workspaceId, ws],
  );
  // Surfaced to ChatPanel so the dim-mismatch banner can offer a Settings deep
  // link when the most recent retrieval silently skipped chunks (3.3.D guard).
  const [lastSkippedCount, setLastSkippedCount] = useState(0);

  const pendingMessageRef = useRef<string | null>(null);

  useEffect(() => {
    // selectionchange fires constantly during drag. We only need to clear
    // the popover when the selection collapses — `sel.isCollapsed` is a
    // free check; calling `.toString()` here would materialize the entire
    // selected text on every fire and freeze the UI on long selections.
    // Selection state lives in a tiny Zustand store so this listener does
    // NOT trigger a re-render of the page (and therefore ReaderPanel /
    // MarkdownPreview).
    function onSelectionChange() {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) useSelection.getState().setSelection(null);
    }
    document.addEventListener("selectionchange", onSelectionChange);
    return () => document.removeEventListener("selectionchange", onSelectionChange);
  }, []);

  const jumpToChunk = useCallback((chunk: ChunkRecord) => {
    // Phase 6.9.7 — citations resolving to a note-source chunk route to the
    // notes editor instead of trying to scroll the PDF/article pane. The
    // chunk lives in chunks table (RAG layer) but its canonical surface is
    // the markdown vault. Defensive: if noteId is missing (post-cascade
    // window), fall back to the standard scroll path so the user still sees
    // *something*.
    const noteRef = noteSourceById.get(chunk.sourceId);
    if (noteRef && noteRef.noteId) {
      router.push(`/w/${workspaceId}/notes?id=${noteRef.noteId}`);
      return true;
    }
    const readerPane = document.querySelector("[data-reader-pane]");
    const switchTab = activeTab !== "source" && readerPane?.getClientRects().length === 0;
    if (viewMode === "pdf") setReadingCitation(true);
    const doScroll = () => {
      const el = document.getElementById(`chunk-${chunk.id}`);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      el.classList.remove("citation-pulse");
      void el.offsetWidth;
      el.classList.add("citation-pulse");
      window.setTimeout(() => {
        el.classList.remove("citation-pulse");
      }, 1400);
    };
    // Reveal the reading view before scrolling if either view is hidden.
    if (switchTab) setActiveTab("source", true);
    if (switchTab || viewMode === "pdf") {
      window.requestAnimationFrame(() => window.requestAnimationFrame(doScroll));
    } else {
      doScroll();
    }
    return switchTab;
  }, [noteSourceById, router, workspaceId, activeTab, setActiveTab, viewMode]);

  const runChat = useCallback(
    async (
      userMessage: string,
      sourceRec: SourceRecord,
      sourceChunks: ChunkRecord[],
      opts?: {
        webSearchEnabled?: boolean;
        // Answer the stored question again; its old answer stays until the
        // new one has content.
        retry?: RetryPlan;
        /** Called once the question is stored. */
        onAccepted?: () => void;
      },
    ) => {
      const retry = opts?.retry;
      const turn = createRetryTurn(retry?.staleIds);
      return session.run(() => turn.guard(async () => {
      if (session.cancelled) return;
      const useWebSearch = opts?.webSearchEnabled === true;
      // `useVault` is an always-unlocked stub (the master-password vault was
      // removed), so this guard never fires; it keeps the old call shape.
      const currentMasterKey = useVault.getState().masterKey;
      if (!currentMasterKey) {
        setChatStatus({
          kind: "error",
          code: "vault_locked",
          message: pick("Anahtar kilitli.", "Vault is locked."),
        });
        return;
      }

      // Resolve the user's Settings → Models selection. We deliberately do
      // NOT fall back to a hardcoded model: the picker is the authoritative
      // selection, so silently routing to Anthropic when the user picked
      // Groq is the exact bug we're fixing here. If the stored binding no
      // longer maps to a registered preset (e.g. preset removed across an
      // update) we surface that explicitly.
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
        // Honour the OAuth ↔ API-key preference exactly as before. This is
        // the only family where we have two credential kinds.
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

      setChatStatus({ kind: "preparing" });

      if (session.cancelled) return;
      const thread = (threadId ? await getThread(threadId) : undefined) ?? await findOrCreateSourceThread(
        workspaceId,
        sourceId,
        sourceRec.title,
      );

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

      // Retrieval. If we have any embedded chunks, embed the query via OpenAI
      // and pick top-K. If no embeddings exist yet (e.g. user never added an
      // OpenAI key), fall back to locally ranked chunks so the chat still
      // functions — degraded but not broken.
      const chunksWithEmbeddings = sourceChunks.filter((c) => c.embedding);
      let promptChunks = selectFallbackChunks(sourceChunks, userMessage, RETRIEVAL_FALLBACK_LIMIT);
      let retrievalEmpty = false;

      // Unknown origin leaves the text-ranked fallback chunks in place.
      const origin = embeddingOrigin(chunksWithEmbeddings, [sourceRec]);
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
            const queryEmbed = await getEmbedProvider(embeddingProvider as ProviderId).embed({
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
              setLastSkippedCount(retrieved.skippedCount);
              if (retrieved.chunks.length === 0) {
                retrievalEmpty = true;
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

      const system = buildNotebookSystem({
        source: sourceRec,
        chunks: promptChunks,
        locale,
        aiResponseLocale,
      });
      const tools: AnthropicTool[] = [...buildNotebookTools(locale)];

      // Phase 5.5.C.B — splice the provider's native web-search tool block
      // into `tools[]` when the per-message toggle is on AND the resolved
      // chat provider has a registered adapter. The adapter returns a
      // provider-specific shape (Anthropic's `web_search_20260209` lacks
      // `input_schema`); we cast to AnthropicTool because the API accepts
      // both classic tools and server tools in the same `tools` array.
      const webSearchAdapter = useWebSearch && chatSupportsWebSearch(chatPresetId)
        ? getWebSearchAdapter(chatPresetId)
        : null;
      if (webSearchAdapter) {
        const opts = webSearchPrefsToOptions(usePrefs.getState().webSearchPrefs);
        const toolBlock = webSearchAdapter.buildToolBlock(opts);
        tools.push(toolBlock as unknown as AnthropicTool);
      }

      const pastMessages: AnthropicMessage[] = (retry?.history ?? messages)
        .filter(
          (m) =>
            (m.role === "user" || m.role === "assistant") &&
            !m.toolName &&
            m.content.trim().length > 0,
        )
        .map((m) => ({
          role: m.role as "user" | "assistant",
          content: m.content,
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
      let lastAssistantId: string | undefined;

      // OAuth chat is handled server-side by claude-agent-sdk: it spawns the
      // Claude Code CLI with the user's OAuth token, runs the tool round-trip
      // internally, and streams the resulting Anthropic SSE back. From this
      // loop's POV that means a single round (no follow-up call needed) and
      // tool side effects must be mirrored on the client even when the final
      // stopReason is "end_turn" rather than "tool_use".
      const isOAuth = chatPresetId === "anthropic" && authKind === "oauth";

      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        if (session.cancelled) { interrupted = true; break; }
        const initialAssistantContent =
          round === 0 && retrievalEmpty
            ? pick(
                "Bu kaynakta soruyla doğrudan eşleşen pasaj bulunamadı.\n\n",
                "No passage in this source matched the query.\n\n",
              )
            : "";
        const assistant = turn.track(await addMessage({
          threadId: thread.id,
          workspaceId,
          role: "assistant",
          content: initialAssistantContent,
          model: chatModelId,
        }));

        lastAssistantId = assistant.id;
        setChatStatus({ kind: "streaming", messageId: assistant.id, ...turn.replacing });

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
        // Phase 5.5.C.B — per-message web-search accumulators. We persist
        // these at message-flush time so ChatBubble's "Kaynaklar (N)" footer
        // shows up as soon as the model emits citations, not just on stream
        // end. The adapter is queried per raw event and dedup'd by URL.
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
                // Persist incrementally so the bubble's "Sources (N)" footer
                // counts up live alongside the streamed text. Cheap because
                // it's a single Dexie row update with a few KB of JSON.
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
        await patchMessageUsage(assistant.id, {
          tokensIn: tokensIn || undefined,
          tokensOut: tokensOut || undefined,
          cacheReadTokens: cacheRead || undefined,
          cacheCreationTokens: cacheCreation || undefined,
          stopReason,
          interrupted: interrupted ? true : undefined,
        });
        // Final flush: webSearchUsed flag is set even when zero citations
        // came back (model called the tool but every result was filtered
        // out) so the bubble shows "web search" badge. Usage tick is kept
        // in memory only for now — Phase 5.5.E will surface cost in UI.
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
        // OAuth: SDK already gave the model the tool result, so stopReason
        // is typically "end_turn". We still want to execute side effects
        // (Dexie write, toast, citation jump) for any tool calls observed.
        // Other paths only enter the side-effect block when the model
        // explicitly stopped to wait for a tool result.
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
            input = tc.input ? (JSON.parse(tc.input) as Record<string, unknown>) : {};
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
          const handlerCtx = {
            workspaceId,
            sourceId,
            chunks: sourceChunks,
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
                description: pick(
                  `${tc.parsed.question as string}`.slice(0, 80),
                  `${tc.parsed.question as string}`.slice(0, 80),
                ),
                duration: FLASHCARD_UNDO_MS,
                action: {
                  label: pick("Geri al", "Undo"),
                  onClick: () => {
                    void deleteFlashcard(flashcardId).then(() => {
                      toast({
                        variant: "info",
                        title: pick(
                          "Kart geri alındı",
                          "Card removed",
                        ),
                      });
                    });
                  },
                },
              });
            } else {
              toast({
                variant: "error",
                title: pick(
                  "Kart eklenemedi",
                  "Could not add card",
                ),
                description: r.error,
              });
            }
          } else if (tc.name === "open_citation") {
            const r = runOpenCitation(tc.parsed, handlerCtx, (chunk) => { if (session.isObserved) jumpToChunk(chunk); });
            resultStr = summarizeToolResult(tc.name, r);
            status = r.ok ? "ok" : "error";
            if (!r.ok) {
              toast({
                variant: "warn",
                title: pick(
                  "Alıntı bulunamadı",
                  "Citation not found",
                ),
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

        // OAuth: tool round-trip already happened server-side inside the
        // SDK; the model has seen the (stub) result and has nothing more
        // to add here. Skip the follow-up turn entirely.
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

      if (streamError) {
        const parsed = parseEventCode(streamError.message);
        // streamError.code is the HTTP-mapped category we set on the
        // upstream call (e.g. "unauthorized" for 401). parsed.code is the
        // upstream provider's taxonomy (e.g. Anthropic's
        // "authentication_error") — which won't match any case in
        // friendlyChatError's switch and would silently drop user-facing
        // guidance. For HTTP-level categories prefer streamError.code so
        // OAuth/API-key hint copy actually fires.
        const finalCode =
          streamError.code === "unauthorized" ||
          streamError.code === "rate_limited" ||
          streamError.code === "network"
            ? streamError.code
            : parsed.code ?? streamError.code;
        // For Anthropic specifically: if the user preferred OAuth but no
        // OAuth token was on file, resolveAnthropicCredential silently fell
        // back to the API key. The default "API key was rejected" copy is
        // misleading in that case — friendlyChatError uses these flags to
        // pick the right wording.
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
            // parsed.clean already strips the "code: " prefix off
            // streamError.message, so it's the upstream's human-readable
            // reason verbatim. Surface it so the user can distinguish
            // "invalid bearer" from "direct browser access disabled".
            ...(parsed.clean && parsed.clean !== streamError.message
              ? { upstreamDetail: parsed.clean }
              : { upstreamDetail: streamError.message }),
          }),
        });
        return;
      }

    }), pick("Yanıt tamamlanamadı. Lütfen tekrar deneyin.", "Could not complete the response. Please try again."));
    },
    [session, setChatStatus, threadId, locale, aiResponseLocale, messages, pick, sourceId, toast, workspaceId, jumpToChunk],
  );

  const sendMessage = useCallback(
    (raw: string, onAccepted?: () => void) => {
      const message = raw.trim();
      if (!message) return;
      if (chatStatus.kind === "preparing" || chatStatus.kind === "streaming") {
        return;
      }
      if (!source || source.workspaceId !== workspaceId) return;
      // Draft is owned by ChatPanel and cleared there once accepted.

      if (!isVaultUnlocked || !masterKey) {
        pendingMessageRef.current = message;
        setVaultModalOpen(true);
        return;
      }

      void runChat(message, source, chunks, { webSearchEnabled, ...(onAccepted ? { onAccepted } : {}) });
    },
    [chatStatus.kind, chunks, isVaultUnlocked, masterKey, runChat, source, webSearchEnabled, workspaceId],
  );

  const cancelStream = useCallback(() => {
    session.cancel();
  }, [session]);

  const handleRetry = (messageId: string) => {
    if (session.isRunning || !source) return;
    const plan = planRetry(messages, messageId);
    if (!plan) return;
    void runChat(plan.question.content, source, chunks, { webSearchEnabled, retry: plan });
  };

  const handleFork = useCallback(
    async (messageId: string) => {
      if (!threadId || session.isRunning) return;
      try {
        const { newThreadId } = await forkThread(threadId, messageId);
        setActiveThreadId(newThreadId);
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
    },
    [pick, threadId, toast, session],
  );

  // Deep link `?chunk=<id>` — Article Analysis citation chips land here so a
  // grounded quote jumps to the exact passage instead of the top of the paper.
  // MUST stay above the loading/not-found early returns below (rules-of-hooks),
  // so it also waits on `ws`/`source`: firing while the skeleton is mounted
  // would consume the param against a DOM that has no chunk nodes yet.
  const consumedChunkParam = useRef<string | null>(null);
  const chunkParam = searchParams.get("chunk");
  useEffect(() => {
    if (!chunkParam || !ws || !source || chunks.length === 0) return;
    if (consumedChunkParam.current === chunkParam) return;
    // Measure the reader after the restored split layout has been committed.
    const frame = window.requestAnimationFrame(() => {
      const target = chunks.find((c) => c.id === chunkParam);
      consumedChunkParam.current = chunkParam;
      if (target && jumpToChunk(target)) return;
      // Remove the jump so later navigation doesn't reset the reader scroll.
      const sp = new URLSearchParams(searchParams.toString());
      sp.delete("chunk");
      const qs = sp.toString();
      router.replace(qs ? `?${qs}` : "?", { scroll: false });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [chunkParam, chunks, ws, source, router, searchParams, jumpToChunk]);

  if (ws === undefined || source === undefined) {
    return (
      <AppShell workspaceId={workspaceId} breadcrumb={[t("dashboard"), pick("Yükleniyor…", "Loading…")]}>
        <div className="page-container">
          <Skeleton variant="rect" height={48} />
          <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[220px_1fr_360px]">
            <Skeleton variant="rect" height={420} />
            <Skeleton variant="rect" height={420} />
            <Skeleton variant="rect" height={420} />
          </div>
        </div>
      </AppShell>
    );
  }

  if (ws === null || !source || source.workspaceId !== workspaceId) {
    return (
      <AppShell
        workspaceId={workspaceId}
        breadcrumb={[t("dashboard"), pick("Kaynak bulunamadı", "Source not found")]}
      >
        <div className="page-container">
          <EmptyState
            icon={<AlertCircle />}
            title={pick("Kaynak bulunamadı", "Source not found")}
            description={pick(
              "Bu kaynak silinmiş, taşınmış veya bu çalışma alanına ait değil. Çalışma alanına dönüp mevcut kaynaklardan birini açabilirsin.",
              "This source was deleted, moved, or does not belong to this workspace. Return to the workspace and open one of the available sources.",
            )}
            action={{
              label: pick("Çalışma alanına dön", "Back to workspace"),
              href: `/w/${workspaceId}`,
            }}
          />
        </div>
      </AppShell>
    );
  }

  function handleMouseUp(
    e: React.MouseEvent<HTMLDivElement>,
    surface: NonNullable<SelectionData>["surface"],
  ) {
    if (e.button !== 0) return;
    const sel = window.getSelection();
    const setSelection = useSelection.getState().setSelection;
    const scrollRoot = e.currentTarget;
    if (!sel || sel.isCollapsed || !scrollRoot.contains(sel.anchorNode) || !scrollRoot.contains(sel.focusNode)) {
      setSelection(null);
      return;
    }
    const text = sel.toString().trim();
    if (!text) {
      setSelection(null);
      return;
    }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    const viewport = scrollRoot.getBoundingClientRect();
    setSelection({
      text,
      x: (Math.max(rect.left, viewport.left) + Math.min(rect.right, viewport.right)) / 2,
      y: Math.max(rect.top, viewport.top) - 8,
      surface,
    });
  }



  return (
    <AppShell
      workspaceId={workspaceId}
      breadcrumb={[t("dashboard"), pick(ws.name, ws.nameEn ?? ws.name), t("okuma")]}
    >
      <ReaderLayout
        activeTab={activeTab}
        onTabChange={setActiveTab}
        collapsed={panelCollapsed}
        onCollapsedChange={(panelCollapsed) => changeReaderView({ panelCollapsed })}
        initialPanelWidth={readerView.panelWidth}
        onPanelWidthChange={(panelWidth) => changeReaderView({ panelWidth })}
        reader={
          <ReaderPanel
            source={source}
            chunks={chunks}
            highlights={highlights}
            workspaceId={workspaceId}
            viewMode={viewMode}
            readerView={readerView}
            resumeReading={!chunkParam && !readingCitation}
            onViewChange={changeReaderView}
            onMouseUp={handleMouseUp}
            pick={pick}
          />
        }
        chat={
          <ChatPanel
            messages={messages}
            chunks={chunks}
            chatStatus={chatStatus}
            chunkCount={chunks.length}
            sourceReady={source.ingestStatus === "ready"}
            onSend={sendMessage}
            onCancel={cancelStream}
            onUnlock={() => setVaultModalOpen(true)}
            onJumpCitation={jumpToChunk}
            onRetry={handleRetry}
            onFork={handleFork}
            onGenerateCards={() => setGenCardsOpen(true)}
            onProposeCardsFromMessage={handleProposeCardsFromMessage}
            onSaveJournalEntry={handleSaveJournalEntry}
            noteSourceIds={noteSourceIds}
            sourceTitle={pick(source.title, source.titleEn ?? source.title)}
            pick={pick}
            aiResponseLocale={aiResponseLocale}
            onAiResponseLocaleChange={setAiResponseLocale}
            skippedCount={lastSkippedCount}
            sourceId={sourceId}
            quotedText={quotedText}
            composerRef={composerRef}
            onClearQuote={() => setQuotedText(null)}
            webSearchEnabled={webSearchEnabled}
            onWebSearchToggle={handleWebSearchToggle}
            onWebCitationClick={setPeekCitation}
            threadList={
              <ChatThreadSidebar
                workspaceId={workspaceId}
                sourceId={sourceId}
                sourceTitle={pick(source.title, source.titleEn ?? source.title)}
                activeThreadId={threadId ?? null}
                onSelect={(id) => { if (!session.isRunning) setActiveThreadId(id); }}
                variant="popover"
              />
            }
          />
        }
        notes={
          <ReaderNotesPanel
            key={source.id}
            workspaceId={workspaceId}
            sourceId={source.id}
            sourceTitle={pick(source.title, source.titleEn ?? source.title)}
          />
        }
      />

      <ReaderSelectionToolbar
        workspaceId={workspaceId}
        sourceId={sourceId}
        sourceTitle={pick(source.title, source.titleEn ?? source.title)}
        chunks={chunks}
        onAsk={(text) => {
          setQuotedText(text);
          if (panelCollapsed) changeReaderView({ panelCollapsed: false });
          setActiveTab("chat");
          window.getSelection()?.removeAllRanges();
          composerRef.current?.focus({ preventScroll: true });
        }}
      />

      
      <WebCitationPeekModal
        open={peekCitation !== null}
        citation={peekCitation}
        onClose={() => setPeekCitation(null)}
        onMakeSource={async (citation) => {
          // Toasted separately so the modal can stay open with its "added"
          // badge while the user moves on.
          const added = await addCitationAsSource(workspaceId, citation);
          toast({ variant: "success", title: pick("Kaynak eklendi", "Source added"), description: added.title });
          return added.id;
        }}
      />
      <GenerateBatchModal
        open={genCardsOpen}
        onClose={() => setGenCardsOpen(false)}
        workspaceId={workspaceId}
        initialSourceId={sourceId}
      />
      <GenerateBatchModal
        open={singleCardsCtx !== null}
        onClose={() => setSingleCardsCtx(null)}
        workspaceId={workspaceId}
        initialSourceId={sourceId}
        mode="single"
        {...(singleCardsCtx?.chatContext
          ? { chatContext: singleCardsCtx.chatContext }
          : {})}
        {...(singleCardsCtx?.threadId
          ? { threadId: singleCardsCtx.threadId }
          : {})}
      />
      <SaveJournalEntryModal
        open={journalDraft !== null}
        onClose={() => setJournalDraft(null)}
        draft={journalDraft}
      />
    </AppShell>
  );
}

function StatusBanner({
  status,
  errorMessage,
  pick,
}: {
  status: IngestStatus;
  errorMessage: string | undefined;
  pick: (tr: string, en: string) => string;
}) {
  const meta = STATUS_COPY[status];
  const tone =
    meta.tone === "err"
      ? "border-err/40 bg-err/10 text-err"
      : meta.tone === "ok"
        ? "border-ok/40 bg-ok/10 text-ok"
        : "border-rule bg-paper-2 text-ink-3";
  const Icon = meta.tone === "err" ? AlertCircle : Loader2;
  const isAnimating = meta.tone === "info";
  return (
    <div
      className={cn(
        "mx-auto mb-6 flex max-w-[680px] items-start gap-3 rounded-[10px] border px-4 py-3 text-[13px]",
        tone,
      )}
      role={meta.tone === "err" ? "alert" : "status"}
    >
      <Icon
        className={cn("mt-0.5 h-4 w-4 shrink-0", isAnimating && "animate-spin")}
        aria-hidden
      />
      <div>
        <div className="font-medium">{pick(meta.tr, meta.en)}</div>
        {status !== "ready" ? (
          <div className="mt-0.5 text-[12.5px] opacity-80">
            {errorMessage ??
              pick(
                "Kaynağın metni hazırlanıyor; bittiğinde burada görünecek.",
                "The text of this source is being prepared and will appear here.",
              )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function EmbeddingBanner({
  source,
  pick,
}: {
  source: SourceRecord;
  pick: (tr: string, en: string) => string;
}) {
  const status = source.embeddingStatus ?? "missing";
  if (status === "ready") return null;
  const meta = EMBEDDING_COPY[status];
  const tone =
    meta.tone === "err"
      ? "border-err/40 bg-err/10 text-err"
      : meta.tone === "ok"
        ? "border-ok/40 bg-ok/10 text-ok"
        : meta.tone === "warn"
          ? "border-accent-soft bg-accent-wash text-accent-ink"
          : "border-rule bg-paper-2 text-ink-3";
  const Icon = meta.tone === "err" ? AlertCircle : meta.tone === "info" ? Loader2 : KeyRound;
  return (
    <div
      className={cn(
        "mx-auto mb-6 flex max-w-[680px] items-start gap-3 rounded-[10px] border px-4 py-3 text-[13px]",
        tone,
      )}
      role={meta.tone === "err" ? "alert" : "status"}
    >
      <Icon
        className={cn("mt-0.5 h-4 w-4 shrink-0", meta.tone === "info" && "animate-spin")}
        aria-hidden
      />
      <div>
        <div className="font-medium">{pick(meta.tr, meta.en)}</div>
        <div className="mt-0.5 text-[12.5px] opacity-85">
          {source.embeddingError ??
            pick(
              "Kaynak okunabilir; yalnızca yapay zekâ araması ve alıntılar sınırlı çalışır. API anahtarını ekledikten sonra Ayarlar → Arama dizini bölümünden dizini yeniden oluştur.",
              "The source is readable; only AI search and citations are limited. After adding an API key, rebuild the index from Settings → Search index.",
            )}
        </div>
      </div>
    </div>
  );
}

function ReaderPanel({
  source,
  chunks,
  highlights,
  workspaceId,
  viewMode,
  readerView,
  resumeReading,
  onViewChange,
  onMouseUp,
  pick,
}: {
  source: SourceRecord;
  chunks: ChunkRecord[];
  highlights: HighlightRecord[];
  workspaceId: string;
  viewMode: "reading" | "pdf";
  readerView: SourceReaderView;
  resumeReading: boolean;
  onViewChange: (patch: SourceReaderView) => void;
  onMouseUp: (e: React.MouseEvent<HTMLDivElement>, surface: NonNullable<SelectionData>["surface"]) => void;
  pick: (tr: string, en: string) => string;
}) {
  const defaultReaderWidth = usePrefs((s) => s.readerWidth);
  const readerWidth = readerView.textWidth ?? defaultReaderWidth;
  // Only PDFs benefit from the canvas+textLayer viewer. DOCX blobs are
  // stored too but a Word renderer is out of scope for now; the toggle
  // simply doesn't appear for non-PDF sources.
  const blobAvailable = source.type === "pdf" || source.meta?.extractor === "arxiv-pdf";
  const blob = useSourceBlob(blobAvailable ? source.id : undefined);
  // PdfViewer is heavy (loads pdfjs ~2MB) and we want to preserve its scroll
  // position when the user toggles back to Reading. Once the user opens it,
  // we mount it and hide via display:none on subsequent toggles instead of
  // unmounting — both modes' scroll positions are then preserved naturally
  // across switches because the browser keeps scrollTop on hidden elements.
  const [pdfEverOpened, setPdfEverOpened] = useState(viewMode === "pdf");
  const savePdfView = useCallback((pdf: PdfReaderView) => onViewChange({ pdf }), [onViewChange]);
  const saveReadingPosition = useCallback(
    (readingPosition: ReadingPosition) => onViewChange({ readingPosition }),
    [onViewChange],
  );
  const readingScrollRef = useReadingPosition(readerView.readingPosition, chunks.length > 0, resumeReading, saveReadingPosition);
  const lazyChunkLayout = chunks.length > 50;
  const articleRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (articleRef.current) applyHighlights(articleRef.current, highlights, chunks);
  }, [highlights, chunks]);
  const jumpToAnchor = (targetId: string) => {
    const scroll = () => document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
    if (viewMode === "reading") {
      scroll();
      return;
    }
    // The reading view has no layout until it is shown again.
    onViewChange({ mode: "reading" });
    window.requestAnimationFrame(() => window.requestAnimationFrame(scroll));
  };
  // If the user uploaded the source before sourceBlobs existed, the toggle
  // shows a placeholder banner instead of trying to render an empty viewer.
  const blobMissing = blobAvailable && blob === null;

  return (
    <section className="@container/reader flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-rule bg-paper px-3 py-2 @min-[520px]/reader:px-6 @min-[520px]/reader:py-3">
        <div className="flex min-w-0 flex-[1_1_120px] items-center gap-3">
          <Link
            href={`/w/${workspaceId}`}
            aria-label={pick("Kaynaklara dön", "Back to sources")}
            title={pick("Kaynaklara dön", "Back to sources")}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-rule text-ink-3 transition-colors hover:border-accent hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-4">
              <span>{source.author ?? pick("Yazar bilinmiyor", "Unknown author")}</span>
              {source.pageCount ? (
                <>
                  <span>·</span>
                  <span>
                    {source.pageCount} {source.type === "pptx" ? pick("slayt", "slides") : pick("sayfa", "pages")}
                  </span>
                </>
              ) : null}
            </div>
            <h2 className="mt-0.5 truncate font-serif text-[17px] font-medium leading-tight">
              {pick(source.title, source.titleEn ?? source.title)}
            </h2>
          </div>
        </div>
        <div className="flex max-w-full shrink-0 flex-wrap items-center gap-2">
          {blobAvailable ? (
            <SegmentedControl
              value={viewMode}
              onChange={(v) => {
                if (v === "pdf") setPdfEverOpened(true);
                onViewChange({ mode: v });
              }}
              options={[
                {
                  value: "reading" as const,
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <BookText className="h-3.5 w-3.5" aria-hidden />
                      {pick("Okuma", "Reading")}
                    </span>
                  ),
                },
                {
                  value: "pdf" as const,
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      <FileImage className="h-3.5 w-3.5" aria-hidden />
                      {pick("Orijinal PDF", "Original PDF")}
                    </span>
                  ),
                },
              ]}
              size="sm"
              ariaLabel={pick("Görüntüleme modu", "View mode")}
            />
          ) : null}
          <TweaksPanel readerWidth={readerWidth} onReaderWidthChange={(textWidth) => onViewChange({ textWidth })} />
          <ReaderHighlightsButton
            workspaceId={workspaceId}
            sourceId={source.id}
            count={highlights.length}
            onJump={(chunkId) => jumpToAnchor(`chunk-${chunkId}`)}
          />
          <ReaderOutline
            chunks={chunks}
            highlights={highlights}
            workspaceId={workspaceId}
            sourceId={source.id}
            onJump={jumpToAnchor}
          />
        </div>
      </div>

      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* Reading mode is always mounted. Hidden via display:none on
            mode switch — the browser keeps scrollTop on hidden elements,
            so the user lands back exactly where they were when they
            return. */}
        <div
          ref={readingScrollRef}
          data-reader-scroll
          className={cn(
            "flex-1 overflow-y-auto px-6 py-8 sm:px-8",
            viewMode !== "reading" && "hidden",
          )}
          onMouseUp={(event) => onMouseUp(event, "reading")}
        >
          <div
            className={cn(
              "mx-auto",
              readerWidth === "narrow" && "max-w-[680px]",
            )}
          >
            {source.ingestStatus !== "ready" ? (
              <StatusBanner
                status={source.ingestStatus}
                errorMessage={source.errorMessage && ingestErrorText(source.errorMessage, pick)}
                pick={pick}
              />
            ) : null}
            {source.ingestStatus === "ready" ? (
              <EmbeddingBanner source={source} pick={pick} />
            ) : null}

            {chunks.length === 0 ? (
              <EmptyChunks status={source.ingestStatus} pick={pick} />
            ) : (
              <article ref={articleRef}>
                {chunks.map((chunk) => (
                  // Only large documents need estimated heights. For shorter
                  // sources, laying out every section keeps scroll offsets stable.
                  <section
                    key={chunk.id}
                    id={`chunk-${chunk.id}`}
                    data-reader-chunk={chunk.index}
                    className={cn(
                      "mb-12 flex scroll-mt-24 flex-col",
                      lazyChunkLayout && "[content-visibility:auto] [contain-intrinsic-size:auto_600px]",
                    )}
                  >
                    {chunk.section ? (
                      <h3 className="mb-3 font-mono text-[10.5px] uppercase tracking-[0.12em] text-accent-ink">
                        {stripMarkdownHeading(chunk.section)}
                      </h3>
                    ) : null}
                    <ReaderChunkMarkdown chunk={chunk} />
                  </section>
                ))}
              </article>
            )}
          </div>
        </div>

        {/* PdfViewer is lazy-mounted on the user's first switch to PDF
            mode and then KEPT mounted. Subsequent toggles flip CSS
            visibility instead of re-creating the viewer, so pdfjs
            doesn't reload, the canvases stay rendered, and (most
            importantly) scrollTop on the page list is preserved. */}
        {pdfEverOpened || viewMode === "pdf" ? (
          blobMissing ? (
            <div
              className={cn(
                "flex flex-1 items-center justify-center px-6 py-8",
                viewMode !== "pdf" && "hidden",
              )}
            >
              <div className="flex max-w-[480px] flex-col items-center gap-3 rounded-lg border border-dashed border-rule bg-paper-2 px-6 py-10 text-center text-[13px] text-ink-3">
                <FileImage className="h-6 w-6 text-ink-4" aria-hidden />
                <div className="font-serif text-[18px] text-ink">
                  {pick(
                    "Bu kaynağın orijinali saklanmamış",
                    "Original file isn't stored for this source",
                  )}
                </div>
                <p className="leading-[1.6]">
                  {pick(
                    "Bu kaynak orijinal PDF saklama özelliği eklenmeden önce yüklendi. Görsel modu kullanmak için kaynağı silip yeniden yükleyebilirsin.",
                    "This source was uploaded before original-file storage was added. Delete it and re-upload to enable the visual mode.",
                  )}
                </p>
              </div>
            </div>
          ) : !blob ? (
            <div
              className={cn(
                "flex flex-1 items-center justify-center gap-2 py-12 text-[13px] text-ink-3",
                viewMode !== "pdf" && "hidden",
              )}
            >
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              {pick("PDF yükleniyor…", "Loading PDF…")}
            </div>
          ) : (
            <PdfViewer
              blob={blob}
              highlights={highlights}
              chunks={chunks}
              pick={pick}
              initialView={readerView.pdf}
              onViewChange={savePdfView}
              onMouseUp={(event) => onMouseUp(event, "pdf")}
              className={cn("flex-1 min-h-0", viewMode !== "pdf" && "hidden")}
            />
          )
        ) : null}
      </div>
    </section>
  );
}

// Memoized on `chunk` identity: ReaderPanel re-renders on every panel-resize,
// view-mode or chat interaction, and without this each one reconciles the full
// markdown subtree of every chunk in the source.
const ReaderChunkMarkdown = memo(function ReaderChunkMarkdown({
  chunk,
}: {
  chunk: ChunkRecord;
}) {
  const segments = useMemo(() => splitChunkIntoMarkdownSegments(chunk), [chunk]);
  return (
    <>
      {segments.map((segment) => (
        <div
          key={segment.key}
          id={segment.anchorId}
          className={segment.anchorId ? "scroll-mt-24" : undefined}
        >
          <MarkdownPreview text={segment.text} className="text-[15.5px] leading-[1.78]" />
        </div>
      ))}
    </>
  );
});

function EmptyChunks({
  status,
  pick,
}: {
  status: IngestStatus;
  pick: (tr: string, en: string) => string;
}) {
  return (
    <div className="mx-auto flex max-w-[420px] flex-col items-center gap-3 rounded-lg border border-dashed border-rule bg-paper-2 px-6 py-12 text-center text-[13px] text-ink-3">
      <div className="font-serif text-[20px] text-ink">
        {status === "error"
          ? pick("Bu kaynak okunamadı", "This source could not be read")
          : pick("Henüz okuma içeriği yok", "No reader content yet")}
      </div>
      <p className="leading-[1.6]">
        {status === "error"
          ? pick(
              "Kaynağı silip yeniden eklemeyi dene.",
              "Try removing the source and adding it again.",
            )
          : pick(
              "Metin hazır olduğunda burada görünecek. Uzun süre boş kalırsa kaynağı yeniden ekle.",
              "The text appears here once it is ready. If it stays empty, add the source again.",
            )}
      </p>
    </div>
  );
}

function ChatPanel({
  messages: storedMessages,
  chunks,
  chatStatus,
  chunkCount,
  sourceReady,
  onSend,
  onCancel,
  onUnlock,
  onJumpCitation,
  onRetry,
  onFork,
  onGenerateCards,
  onProposeCardsFromMessage,
  onSaveJournalEntry,
  sourceTitle,
  pick,
  aiResponseLocale,
  onAiResponseLocaleChange,
  skippedCount,
  sourceId,
  quotedText,
  composerRef,
  onClearQuote,
  threadList,
  webSearchEnabled = false,
  onWebSearchToggle,
  onWebCitationClick,
  noteSourceIds,
}: {
  messages: ChatMessageRecord[];
  chunks: ChunkRecord[];
  chatStatus: ChatStatus;
  chunkCount: number;
  sourceReady: boolean;
  onSend: (v: string, onAccepted: () => void) => void;
  onCancel: () => void;
  onUnlock: () => void;
  onJumpCitation: (chunk: ChunkRecord) => void;
  onRetry?: ((messageId: string) => void) | undefined;
  onFork?: ((messageId: string) => void) | undefined;
  /** Phase 6.9.7 — forwarded to ChatBubbleStandalone so citations resolving
   *  to note-source chunks render with the emerald NotebookPen tone. */
  noteSourceIds?: ReadonlySet<string>;
  /** Phase 5.5.C.B — composer state owned by the page (sticky-in-session).
   *  ChatPanel reads it to color/aria-check the toggle button + renders it
   *  only when the resolved chat option supports web search. */
  webSearchEnabled?: boolean;
  onWebSearchToggle?: ((next: boolean) => void) | undefined;
  /** Forwarded to ChatBubbleStandalone — clicking a web citation chip
   *  opens the peek modal at the page level. */
  onWebCitationClick?:
    | ((citation: import("@/lib/ai/web-search/types").WebCitation) => void)
    | undefined;
  /** Opens the source-aware GenerateBatchModal at the page level. Optional
   *  so the panel still renders when the host hasn't wired AI generation. */
  onGenerateCards?: (() => void) | undefined;
  /** Forwarded to ChatBubbleStandalone — surfaces "Karta çevir" on assistant
   *  bubbles. The host page captures the message id, builds the chat
   *  context, and opens GenerateBatchModal in single mode. */
  onProposeCardsFromMessage?: ((messageId: string) => void) | undefined;
  /** Forwarded to ChatBubbleStandalone — surfaces "Çalışma günlüğüne
   *  kaydet" on assistant bubbles. Host writes the StudyJournalEntry. */
  onSaveJournalEntry?: ((messageId: string) => void) | undefined;
  sourceTitle: string;
  pick: (tr: string, en: string) => string;
  aiResponseLocale: AiResponseLocale;
  onAiResponseLocaleChange: (value: AiResponseLocale) => void;
  skippedCount: number;
  sourceId: string;
  /** Optional quoted passage shown as a chip, appended as a distinct quotation
   *  after the user's question on send, then cleared automatically. */
  quotedText?: string | null;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onClearQuote?: () => void;
  threadList?: React.ReactNode;
}) {
  const t = useTranslations("reader");
  const tAi = useTranslations("ai_locale");
  const [langPopoverOpen, setLangPopoverOpen] = useState(false);
  const [threadPopoverOpen, setThreadPopoverOpen] = useState(false);
  // Draft is local to ChatPanel so typing doesn't re-render the rest of the
  // reader (article + chunks list + PdfViewer when mounted) on every key.
  // The parent only learns about it when the user actually sends.
  const [draft, setDraft] = usePreparedDraft(sourceId, composerRef, sourceReady && chunkCount > 0);
  // Header label reflects the *currently selected* chat binding so users can
  // see at a glance which provider/model this panel will route to. Bubbles
  // continue to show the per-message model (which may differ from the live
  // selection if the user changed bindings mid-thread).
  const chatBinding = usePrefs((s) => s.modelBindings.chat);
  const tWebSearch = useTranslations("web_search");
  const chatOptionMeta = useMemo(() => findChatOption(chatBinding), [chatBinding]);
  const headerChatLabel = useMemo(() => {
    const opt = chatOptionMeta;
    if (!opt) return pick("Sohbet", "Chat");
    const presetLabel = opt.label.split(" · ")[0] ?? opt.presetId;
    return `${presetLabel} · ${opt.modelId}`;
  }, [chatOptionMeta, pick]);
  // Phase 5.5.C.B — only show the toggle when (a) the parent wired it AND
  // (b) the resolved chat option declares native web-search support. We
  // still render a disabled greyed-out chip when unsupported so the user
  // can see the feature exists; tooltip points at Settings → Models.
  const webSearchAvailable = Boolean(onWebSearchToggle);

  const messages = useMemo(() => visibleMessages(storedMessages, chatStatus), [storedMessages, chatStatus]);
  // Context fill is derived from the last assistant turn rather than tracked in
  // separate state: the message record already carries the model and all three
  // token buckets. Cached tokens count toward it — billing treats them
  // differently, the context limit does not.
  const contextFill = useMemo(() => deriveContextFill(messages), [messages]);
  const webSearchSupported = chatOptionMeta?.supportsWebSearch ?? false;
  const isStreaming = chatStatus.kind === "streaming";
  const isPreparing = chatStatus.kind === "preparing";
  const isBusy = isStreaming || isPreparing;
  const isVaultLocked =
    chatStatus.kind === "error" && chatStatus.code === "vault_locked";
  const inputDisabled = !sourceReady || chunkCount === 0 || isBusy;

  function sendWithQuote(): void {
    const message = buildReaderUserMessage(draft, quotedText, {
      selection: t("selected_passage_label"),
      defaultQuestion: t("selected_passage_question"),
    });
    if (!message) return;
    const typed = draft;
    // A rejected send (busy, no model, no key) leaves the draft and quote.
    onSend(message, () => {
      follow();
      setDraft((current) => (current === typed ? "" : current));
      if (quotedText) onClearQuote?.();
    });
  }
  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m && m.role === "assistant") return m.id;
    }
    return null;
  }, [messages]);

  const { ref: listRef, onScroll, follow } = useStickToBottom(messages);
  useRoomForComposer(listRef, composerRef);
  // Bubbles are memoized without comparing callbacks, so these must stay
  // stable and always reach the current ones.
  const jumpCitation = useStableCallback(onJumpCitation);
  const retry = useStableCallback((id: string) => onRetry?.(id));
  const fork = useStableCallback((id: string) => onFork?.(id));
  const proposeCards = useStableCallback((id: string) => onProposeCardsFromMessage?.(id));
  const saveJournal = useStableCallback((id: string) => onSaveJournalEntry?.(id));
  const turnStart = lastTurnStart(messages);

  return (
    <aside className="@container flex h-full min-h-0 min-w-0 flex-col bg-paper">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-rule px-3 py-2">
        <div className="min-w-0">
          <div
            className="truncate font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-3"
            title={headerChatLabel}
          >
            {headerChatLabel}
          </div>
          <div className="mt-0.5 truncate text-[12px] text-ink-3">{sourceTitle}</div>
        </div>
        <div className="relative flex items-center gap-1">
          {threadList ? (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={pick("Sohbetleri aç", "Open chats")}
              title={pick("Sohbetler", "Chats")}
              aria-expanded={threadPopoverOpen}
              onClick={() => {
                setThreadPopoverOpen((v) => !v);
                setLangPopoverOpen(false);
              }}
            >
              <SquareStack className="h-3.5 w-3.5" aria-hidden />
            </Button>
          ) : null}
          {onGenerateCards ? (
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={pick("Bu kaynaktan AI ile kart üret", "Generate flashcards from this source with AI")}
              title={pick("AI'dan kart üret", "Generate cards with AI")}
              onClick={onGenerateCards}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
            </Button>
          ) : null}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={tAi("topbar_tooltip")}
              title={tAi("topbar_tooltip")}
              aria-expanded={langPopoverOpen}
              onClick={() => {
                setLangPopoverOpen((v) => !v);
                setThreadPopoverOpen(false);
              }}
          >
            <Languages className="h-3.5 w-3.5" aria-hidden />
          </Button>
          <Link href="/settings/providers" title={pick("API ayarları", "API settings")}>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label={pick("API ayarları", "API settings")}
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden />
            </Button>
          </Link>
          {langPopoverOpen ? (
            <div
              role="dialog"
              aria-label={tAi("section_title")}
              className="absolute right-0 top-full z-30 mt-2 w-[min(260px,calc(100cqw-24px))] rounded-[12px] border border-rule bg-paper p-3 shadow-[var(--shadow-medium)]"
            >
              <div className="mb-2 font-mono text-[10.5px] uppercase tracking-[0.08em] text-ink-3">
                {tAi("section_title")}
              </div>
              <SegmentedControl<AiResponseLocale>
                size="sm"
                value={aiResponseLocale}
                onChange={(v) => {
                  onAiResponseLocaleChange(v);
                  setLangPopoverOpen(false);
                }}
                options={[
                  { value: "tr", label: tAi("option_tr") },
                  { value: "en", label: tAi("option_en") },
                  { value: "follow_source", label: tAi("option_follow") },
                ]}
                ariaLabel={tAi("section_title")}
                className="w-full"
              />
            </div>
          ) : null}
          {threadPopoverOpen && threadList ? (
            <div
              role="dialog"
              aria-label={pick("Sohbetler", "Chats")}
              className="absolute right-0 top-full z-30 mt-2 w-[min(300px,calc(100cqw-24px))]"
            >
              {threadList}
            </div>
          ) : null}
        </div>
      </div>

      {skippedCount > 0 ? (
        <div className="border-b border-rule bg-warn/10 px-4 py-2 text-[12.5px] text-warn">
          {pick(
            `${skippedCount} bölüm farklı bir modelle dizine eklenmiş. Tutarlı sonuç için dizini yeniden oluştur.`,
            `${skippedCount} sections were indexed with a different model. Rebuild the index for consistent results.`,
          )}
          <Link
            href="/settings/embedding"
            className="ml-2 underline underline-offset-2"
          >
            {pick("Ayarlardan yeniden oluştur", "Rebuild in Settings")}
          </Link>
        </div>
      ) : null}

      {chatStatus.kind === "error" ? (
        <ChatErrorBanner status={chatStatus} onUnlock={onUnlock} pick={pick} />
      ) : null}

      <div
        ref={listRef}
        onScroll={onScroll}
        data-testid="reader-transcript"
        className="flex-1 space-y-5 overflow-y-auto px-4 py-4"
      >
        {messages.length === 0 ? (
          <p className="text-[12.5px] leading-[1.6] text-ink-4">
            {pick(
              "Sohbet boş. Bir şey sormak için aşağıya yaz veya metinden bir parça seç.",
              "Chat is empty. Type below or select a passage to ask about it.",
            )}
          </p>
        ) : (
          messages.map((m, index) => (
            <ChatBubbleStandalone
              key={m.id}
              message={m}
              chunks={chunks}
              isStreaming={isStreaming && m.id === lastAssistantId}
              onJumpCitation={jumpCitation}
              {...(onRetry && index > turnStart ? { onRetry: retry } : {})}
              {...(onFork ? { onFork: fork } : {})}
              {...(onProposeCardsFromMessage ? { onProposeCardsFromMessage: proposeCards } : {})}
              {...(onSaveJournalEntry ? { onSaveJournalEntry: saveJournal } : {})}
              {...(onWebCitationClick ? { onWebCitationClick } : {})}
              {...(noteSourceIds ? { noteSourceIds } : {})}
            />
          ))
        )}
        {isPreparing ? <TypingDots pick={pick} /> : null}
      </div>

      <div className="border-t border-rule bg-paper-2 px-3 py-3">
        {quotedText ? (
          <div className="mb-2 flex items-start gap-2 rounded-md border border-rule-soft bg-paper px-2.5 py-2 text-[12px] leading-snug">
            <CornerUpLeft
              className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-4"
              aria-hidden
            />
            <p className="line-clamp-3 flex-1 italic text-ink-2">
              &ldquo;{quotedText}&rdquo;
            </p>
            <button
              type="button"
              onClick={() => onClearQuote?.()}
              aria-label={pick("Alıntıyı kaldır", "Remove quote")}
              title={pick("Alıntıyı kaldır", "Remove quote")}
              className="grid h-5 w-5 shrink-0 place-items-center rounded text-ink-4 transition-colors hover:bg-paper-2 hover:text-ink"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          </div>
        ) : null}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendWithQuote();
          }}
          // A text too long to fit beside the button takes the full width, with the button below.
          className="flex flex-wrap items-end justify-end gap-2 rounded-lg border border-rule bg-paper p-2 transition-colors focus-within:border-ink-5 max-md:scroll-mb-28"
        >
          <GrowingTextarea
            ref={composerRef}
            aria-label={t("bir_sey_sor")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                sendWithQuote();
              }
              if (e.key === "Escape" && isBusy) {
                e.preventDefault();
                onCancel();
              }
            }}
            placeholder={
              !sourceReady
                ? pick(
                    "Kaynak hazır olduğunda soru sorabilirsin.",
                    "Ask once the source is ready.",
                  )
                : t("bir_sey_sor")
            }
            disabled={inputDisabled && !isStreaming}
            // Only a text moves the button: a long placeholder wraps beside it.
            wrapperClassName={draft ? "grow" : "flex-1"}
            // Lower in a low window, so that some of the chat stays in view.
            className="min-h-[48.5px] max-h-[clamp(3.5rem,100dvh-30rem,40dvh)] bg-transparent px-2 py-1 text-[13.5px] outline-none placeholder:text-ink-4 disabled:cursor-not-allowed disabled:text-ink-4"
          />
          {isBusy ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={onCancel}
              aria-label={pick("Yanıtı durdur", "Stop response")}
            >
              <CircleStop className="h-3.5 w-3.5" aria-hidden />
              {pick("Durdur", "Stop")}
            </Button>
          ) : isVaultLocked ? (
            <Button type="button" size="sm" variant="primary" onClick={onUnlock}>
              <KeyRound className="h-3.5 w-3.5" aria-hidden />
              {pick("Aç", "Unlock")}
            </Button>
          ) : (
            <Button type="submit" size="sm" variant="primary" disabled={inputDisabled}>
              {isPreparing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <Send className="h-3.5 w-3.5" aria-hidden />
              )}
              {t("gonder")}
            </Button>
          )}
        </form>
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-4">
          <div className="flex items-center gap-1.5">
            <Kbd>⌘</Kbd>
            <Kbd>↵</Kbd>
            <span>{t("gonder_2")}</span>
            {isBusy ? (
              <>
                <span className="px-1">·</span>
                <Kbd>Esc</Kbd>
                <span>{pick("durdur", "stop")}</span>
              </>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            {webSearchAvailable ? (
              <button
                type="button"
                role="switch"
                aria-checked={webSearchEnabled && webSearchSupported}
                aria-label={
                  webSearchEnabled
                    ? tWebSearch("toggle_on_aria")
                    : tWebSearch("toggle_off_aria")
                }
                title={
                  webSearchSupported
                    ? tWebSearch("toggle_label")
                    : tWebSearch("toggle_unsupported")
                }
                // The toggle reflects a per-message preference, not in-flight
                // request state — the web-search adapter is captured once at
                // runChat start (see line ~812), so flipping this mid-stream
                // only affects the NEXT request. Disabling while `isBusy` is
                // true used to lock the button on after the user pressed it
                // and immediately sent a message; allow off-toggling so the
                // next turn can opt out.
                disabled={!webSearchSupported}
                data-testid="web-search-toggle"
                onClick={() => onWebSearchToggle?.(!webSearchEnabled)}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10.5px] uppercase tracking-[0.06em] transition-colors",
                  webSearchSupported && webSearchEnabled
                    ? "border-accent bg-accent-wash text-accent-hot"
                    : "border-rule text-ink-4 hover:border-ink-3 hover:text-ink-3",
                  !webSearchSupported &&
                    "cursor-not-allowed opacity-60 hover:border-rule hover:text-ink-4",
                )}
              >
                <Globe className="h-3 w-3" aria-hidden />
                <span>{tWebSearch("toggle_label")}</span>
              </button>
            ) : null}
            {contextFill ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1 font-mono text-[10.5px]",
                  contextFill.pct >= 80 ? "text-warn" : "text-ink-4",
                )}
                title={pick(
                  `Bağlam ${contextFill.prompt.toLocaleString()} / ${contextFill.size.toLocaleString()} token · ${contextFill.model}`,
                  `Context ${contextFill.prompt.toLocaleString()} / ${contextFill.size.toLocaleString()} tokens · ${contextFill.model}`,
                )}
                data-testid="context-fill"
              >
                <Gauge className="h-3 w-3" aria-hidden />
                {contextFill.pct}%
              </span>
            ) : null}
            <span>
              {messages.length} {t("mesaj")}
            </span>
          </div>
        </div>
      </div>
    </aside>
  );
}

function ChatErrorBanner({
  status,
  onUnlock,
  pick,
}: {
  status: { kind: "error"; code: string; message: string };
  onUnlock: () => void;
  pick: (tr: string, en: string) => string;
}) {
  const isLocked = status.code === "vault_locked";
  const isMissing =
    status.code === "key_missing" ||
    status.code === "missing_key" ||
    status.code === "unauthorized";
  const Icon = isLocked ? Lock : isMissing ? KeyRound : AlertCircle;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 border-b border-err/30 bg-err/10 px-4 py-2.5 text-[12.5px] text-err"
    >
      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
      <div className="flex-1 leading-[1.5]">{status.message}</div>
      {isLocked ? (
        <button
          type="button"
          onClick={onUnlock}
          className="font-medium underline-offset-2 hover:underline"
        >
          {pick("Aç", "Unlock")}
        </button>
      ) : null}
    </div>
  );
}

function TypingDots({
  pick,
}: {
  pick: (tr: string, en: string) => string;
}) {
  return (
    <div className="flex items-center gap-2 text-[11.5px] text-ink-4">
      <div className="flex gap-1">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink-4 [animation-delay:0ms]" />
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink-4 [animation-delay:120ms]" />
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ink-4 [animation-delay:240ms]" />
      </div>
      <span>{pick("Hazırlanıyor…", "Preparing…")}</span>
    </div>
  );
}
