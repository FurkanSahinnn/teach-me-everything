"use client";

import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Gauge,
  History,
  MessageSquare,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Square,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ChatBubble as ChatBubbleStandalone } from "@/components/notebook/ChatBubble";
import { DeleteThreadDialog, ThreadItem } from "@/components/notebook/ChatThreadSidebar";
import { addCitationAsSource } from "@/components/notebook/citation-to-source";
import { ContextBar } from "@/components/notebook/ContextBar";
import { WebCitationPeekModal } from "@/components/notebook/WebCitationPeekModal";
import { VaultConsentBanner, VaultScopePicker } from "@/components/obsidian/VaultChatScope";
import { useOpenPassage } from "@/components/obsidian/useOpenPassage";
import { Button } from "@/components/ui/Button";
import { GrowingTextarea } from "@/components/ui/GrowingTextarea";
import { Kbd } from "@/components/ui/Kbd";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { ContextScope } from "@/lib/ai/context/types";
import type { WorkspaceChatVault } from "@/lib/ai/obsidian";
import { visibleMessages } from "@/lib/ai/runners/retry-turn";
import { lastTurnStart } from "@/lib/ai/runners/turns";
import { useStableCallback } from "@/lib/ai/runners/use-stable-callback";
import type { WebCitation } from "@/lib/ai/web-search/types";
import type {
  ChatMessageRecord,
  ChatThreadRecord,
  ChunkRecord,
  SourceRecord,
} from "@/lib/db/types";
import { cn } from "@/lib/utils/cn";
import { usePrefs } from "@/stores/prefs";
import { findChatOption } from "@/lib/ai/model-options";
import { deriveContextFill, type ContextFill } from "@/lib/ai/context-window";

// Structural mirror of the reader page's local `ChatStatus`. The workspace
// runner produces the same discriminated union; declared here (not imported)
// so the panel doesn't take a hard dependency on the runner module's export
// surface — any value satisfying this shape interlocks.
export type WorkspaceChatStatus =
  | { kind: "idle" }
  | { kind: "preparing" }
  | { kind: "streaming"; messageId: string; replacing?: readonly string[] }
  | { kind: "error"; code: string; message: string };

export type WorkspaceChatPanelProps = {
  /** Used to route citation clicks to `/w/[id]/read/[sourceId]`, since the
   *  workspace chat has no adjacent reader to scroll. */
  workspaceId: string;
  threads: ChatThreadRecord[];
  activeThreadId: string | null;
  selectThread: (id: string) => void;
  newThread: () => void;
  messages: ChatMessageRecord[];
  chunks: ChunkRecord[];
  chatStatus: WorkspaceChatStatus;
  contextScopes: ContextScope[];
  setContextScopes: (next: ContextScope[]) => void;
  webSearchEnabled: boolean;
  setWebSearchEnabled: (next: boolean) => void;
  /** `onAccepted` runs once the question is stored, so the draft can be cleared. */
  sendMessage: (text: string, onAccepted?: () => void) => void;
  cancelStream: () => void;
  retry: (messageId: string) => void;
  fork: (messageId: string) => void;
  /** True when the workspace has zero sources. Shows a gentle hint so the user
   *  knows the chat still works off notes / general knowledge. */
  hasNoSources?: boolean;
  /** Workspace sources — fed to the ContextBar's source-scope picker (ready
   *  sources only). */
  sources?: SourceRecord[];
  /** Empty ⇒ all sources; non-empty ⇒ that subset is searched. */
  selectedSourceIds?: string[];
  setSelectedSourceIds?: (next: string[]) => void;
  /** Obsidian vault scope and consent for this thread. */
  vault?: WorkspaceChatVault;
};

// Stable identity for the "no explicit selection" case — see the matching
// constant in ContextBar; an inline `?? []` re-renders the picker every turn.
const NO_SOURCE_IDS: string[] = [];

export function WorkspaceChatPanel({
  workspaceId,
  threads,
  activeThreadId,
  selectThread,
  newThread,
  messages: storedMessages,
  chunks,
  chatStatus,
  contextScopes,
  setContextScopes,
  webSearchEnabled,
  setWebSearchEnabled,
  sendMessage,
  cancelStream,
  retry,
  fork,
  hasNoSources = false,
  sources,
  selectedSourceIds,
  setSelectedSourceIds,
  vault,
}: WorkspaceChatPanelProps) {
  const t = useTranslations("workspace_chat");
  const pick = useLocalePick();
  const router = useRouter();
  const { toast } = useToast();
  const chatBinding = usePrefs((s) => s.modelBindings.chat);
  const webSupported = useMemo(() => findChatOption(chatBinding)?.supportsWebSearch ?? false, [chatBinding]);
  const [peekCitation, setPeekCitation] = useState<WebCitation | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsId = useId();
  const toolsButtonRef = useRef<HTMLButtonElement>(null);

  // Only ready sources have chunks to retrieve from, so the picker lists those.
  const pickableSources = useMemo(
    () =>
      (sources ?? [])
        .filter((s) => s.ingestStatus === "ready")
        .map((s) => ({
          id: s.id,
          title: s.title,
          titleEn: s.titleEn,
          type: s.type,
        })),
    [sources],
  );

  const messages = useMemo(() => visibleMessages(storedMessages, chatStatus), [storedMessages, chatStatus]);
  const isStreaming = chatStatus.kind === "streaming";
  const isPreparing = chatStatus.kind === "preparing";
  const isBusy = isStreaming || isPreparing;
  const activeTitle =
    threads.find((thread) => thread.id === activeThreadId)?.title ||
    t("thread_default_title");

  const sourceTitles = useMemo(
    () =>
      new Map(
        (sources ?? []).map((s) => [s.id, s.titleEn ? [s.title, s.titleEn] : [s.title]]),
      ),
    [sources],
  );

  // Same derivation as the reader panel: the last assistant message already
  // carries the model and all three token buckets, so no extra state is needed.
  const contextFill = useMemo(() => deriveContextFill(messages), [messages]);

  // Citations route to the matching reader. The chunk carries the sourceId; we
  // navigate rather than scroll in-place because there is no adjacent reader.
  const handleJumpCitation = useCallback(
    (chunk: ChunkRecord) => {
      router.push(`/w/${workspaceId}/read/${chunk.sourceId}?chunk=${chunk.id}`);
    },
    [router, workspaceId],
  );

  // Bubbles are memoized without comparing callbacks, so these stay stable and
  // always reach the current ones.
  const stableRetry = useStableCallback(retry);
  const stableFork = useStableCallback(fork);
  const turnStart = lastTurnStart(messages);

  const handleJumpVaultExcerpt = useOpenPassage(workspaceId);

  // Toggle a single non-web scope on the thread. Membership add/remove keeps
  // the runner's `setContextScopes` as the single source of truth; we never
  // touch "web" here (the ContextBar wires that through `setWebSearchEnabled`).
  const handleToggleScope = useCallback(
    (scope: ContextScope) => {
      const active = new Set(contextScopes);
      if (active.has(scope)) active.delete(scope);
      else active.add(scope);
      setContextScopes([...active]);
    },
    [contextScopes, setContextScopes],
  );

  const vaultBlocked = vault?.consentNeeded === true;
  const handleSend = useCallback(
    (text: string, onAccepted: () => void) => {
      const trimmed = text.trim();
      if (!trimmed || isBusy || vaultBlocked) return;
      sendMessage(trimmed, onAccepted);
    },
    [isBusy, sendMessage, vaultBlocked],
  );

  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col bg-paper">
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] @4xl:grid-cols-[minmax(0,1fr)_16rem] @6xl:grid-cols-[minmax(0,1fr)_18rem]">
        <header className="col-start-1 row-start-1 border-b border-rule bg-paper px-4 @lg:px-7">
          <div className="mx-auto flex min-h-16 max-w-[48rem] items-center gap-2 @lg:min-h-[76px] @lg:gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-accent-soft bg-accent-wash text-accent-ink @lg:size-10">
              <MessageSquare className="size-[17px]" aria-hidden />
            </span>
            <h1 title={activeTitle} className="line-clamp-2 min-w-0 flex-1 font-serif text-[22px] leading-tight font-medium tracking-[-0.025em] text-ink @lg:text-[28px] @4xl:line-clamp-1">
              {activeTitle}
            </h1>
            <Button
              ref={toolsButtonRef}
              size="icon-sm"
              variant="ghost"
              className={cn(
                "shrink-0 border-rule shadow-none @4xl:hidden",
                toolsOpen && "border-accent-soft bg-accent-wash text-accent-ink",
              )}
              onClick={() => setToolsOpen((open) => !open)}
              aria-label={t("tools")}
              aria-controls={toolsId}
              aria-expanded={toolsOpen}
              title={t("tools")}
            >
              <SlidersHorizontal className="size-4" aria-hidden />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="shrink-0 border-rule bg-paper px-2.5 shadow-none @lg:px-3"
              onClick={() => {
                setToolsOpen(false);
                newThread();
              }}
              disabled={isBusy}
              aria-label={t("new_thread")}
              title={t("new_thread")}
            >
              <Plus className="size-4 text-accent" aria-hidden />
              <span className="hidden @lg:inline">{t("new_thread")}</span>
            </Button>
          </div>
        </header>

        <aside
          id={toolsId}
          aria-label={t("tools")}
          onKeyDown={(e) => {
            if (e.key === "Escape" && toolsButtonRef.current?.getClientRects().length) {
              setToolsOpen(false);
              toolsButtonRef.current.focus();
            }
          }}
          className={cn(
            "col-start-1 row-start-2 min-h-0 overflow-y-auto overscroll-contain border-b border-rule bg-paper-2 px-4 py-4 @lg:px-6",
            "@4xl:col-start-2 @4xl:row-span-3 @4xl:row-start-1 @4xl:block @4xl:border-b-0 @4xl:border-l @4xl:px-4 @4xl:py-6 @6xl:px-5",
            !toolsOpen && "hidden",
          )}
        >
          <ContextBar
            scopes={contextScopes}
            onToggleScope={handleToggleScope}
            webEnabled={webSearchEnabled}
            onToggleWeb={setWebSearchEnabled}
            webSupported={webSupported}
            sources={pickableSources}
            selectedSourceIds={selectedSourceIds ?? NO_SOURCE_IDS}
            disabled={isBusy}
            {...(setSelectedSourceIds
              ? { onChangeSelectedSources: setSelectedSourceIds }
              : {})}
            {...(vault?.available
              ? {
                  vaultPicker: (
                    <VaultScopePicker
                      workspaceId={workspaceId}
                      scope={vault.scope}
                      onChange={vault.setScope}
                      disabled={isBusy || !contextScopes.includes("vault")}
                      locked={vault.locked}
                      onNewChat={newThread}
                    />
                  ),
                }
              : {})}
          />
          <ThreadHistory
            threads={threads}
            activeThreadId={activeThreadId}
            onSelect={(id) => {
              selectThread(id);
              if (toolsButtonRef.current?.getClientRects().length) {
                setToolsOpen(false);
                toolsButtonRef.current.focus();
              }
            }}
            disabled={isBusy}
          />
        </aside>
        <WebCitationPeekModal
          open={peekCitation !== null}
          citation={peekCitation}
          onClose={() => setPeekCitation(null)}
          onMakeSource={async (citation) => {
            const source = await addCitationAsSource(workspaceId, citation);
            toast({ variant: "success", title: pick("Kaynak eklendi", "Source added"), description: source.title });
            return source.id;
          }}
        />

        <Transcript
          key={activeThreadId ?? "new"}
          messages={messages}
          chatStatus={chatStatus}
          toolsOpen={toolsOpen}
        >
          {messages.length === 0 && !isBusy ? (
            <div className="m-auto flex max-w-[29rem] flex-col items-center px-2 py-8 text-center @lg:py-12">
              <span className="relative grid size-[76px] place-items-center rounded-[22px] border border-accent-soft bg-accent-wash text-accent-ink shadow-[var(--shadow-soft)]">
                <BookOpen className="size-8" strokeWidth={1.4} aria-hidden />
                <Sparkles className="absolute -top-1 -right-1 size-5 rounded-full bg-paper p-0.5 text-accent" aria-hidden />
              </span>
              <h2 className="mt-6 font-serif text-[34px] leading-[1.08] tracking-[-0.04em] text-ink @lg:text-[44px]">
                {t("empty_title")}
              </h2>
              <p className="mt-3 max-w-[34ch] text-[15px] leading-relaxed text-ink-3">
                {t("empty_desc")}
              </p>
              {hasNoSources ? (
                <p className="mt-5 rounded-xl border border-rule bg-paper-2 px-4 py-3 text-left text-[13px] leading-relaxed text-ink-3">
                  <strong className="mb-0.5 block font-semibold text-ink-2">{t("no_sources_title")}</strong>
                  {t("no_sources_desc")}
                </p>
              ) : null}
            </div>
          ) : (
            messages.map((message, index) => (
              <ChatBubbleStandalone
                key={message.id}
                message={message}
                chunks={chunks}
                isStreaming={chatStatus.kind === "streaming" && message.id === chatStatus.messageId}
                onJumpCitation={handleJumpCitation}
                onJumpVaultExcerpt={handleJumpVaultExcerpt}
                onWebCitationClick={setPeekCitation}
                sourceTitles={sourceTitles}
                {...(index > turnStart ? { onRetry: stableRetry } : {})}
                onFork={stableFork}
                wide
              />
            ))
          )}
          {isPreparing ? <TypingDots pick={pick} /> : null}
        </Transcript>

        <Composer
          onSend={handleSend}
          onCancel={cancelStream}
          isBusy={isBusy}
          blocked={vaultBlocked}
          messageCount={messages.length}
          contextFill={contextFill}
          notice={vault && vaultBlocked ? (
            <VaultConsentBanner
              workspaceId={workspaceId}
              scope={vault.scope}
              historyOnly={vault.historyOnly}
              locked={vault.locked}
              onAllow={vault.grantConsent}
              onDismiss={() => vault.historyOnly
                ? newThread()
                : setContextScopes(contextScopes.filter((scope) => scope !== "vault"))}
            />
          ) : null}
        />
      </div>
    </div>
  );
}

function Transcript({
  messages,
  chatStatus,
  toolsOpen,
  children,
}: {
  messages: ChatMessageRecord[];
  chatStatus: WorkspaceChatStatus;
  toolsOpen: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("workspace_chat");
  const listRef = useRef<HTMLDivElement>(null);
  const followLatest = useRef(true);
  const [showJump, setShowJump] = useState(false);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (list && followLatest.current) list.scrollTop = list.scrollHeight;
  }, [messages, chatStatus]);

  return (
    <div className={cn(
      "relative col-start-1 row-start-2 min-h-0 min-w-0",
      toolsOpen && "invisible @4xl:visible",
    )}>
      <div
        ref={listRef}
        role="region"
        aria-label={t("messages_region")}
        tabIndex={0}
        onScroll={(e) => {
          const list = e.currentTarget;
          followLatest.current = list.scrollHeight - list.scrollTop - list.clientHeight <= 48;
          setShowJump(!followLatest.current);
        }}
        className="h-full overflow-y-auto overscroll-contain px-4 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent @lg:px-7"
      >
        <div className="chat-reading mx-auto flex min-h-full max-w-[48rem] flex-col gap-7 pt-5 pb-10 @lg:gap-9 @lg:pt-8">
          {children}
          {chatStatus.kind === "error" ? (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-err/30 bg-err/10 px-4 py-3 text-sm text-err">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
              {chatStatus.message}
            </div>
          ) : null}
        </div>
      </div>
      {showJump ? (
        <Button
          size="sm"
          variant="ghost"
          className="absolute bottom-2 left-1/2 z-10 -translate-x-1/2 rounded-full bg-paper whitespace-nowrap shadow-[var(--shadow-medium)]"
          onClick={() => {
            const list = listRef.current;
            if (!list) return;
            list.scrollTop = list.scrollHeight;
            list.focus({ preventScroll: true });
          }}
        >
          <ArrowDown className="size-3.5" aria-hidden />
          {t("jump_latest")}
        </Button>
      ) : null}
    </div>
  );
}

function ThreadHistory({
  threads,
  activeThreadId,
  onSelect,
  disabled,
}: {
  threads: ChatThreadRecord[];
  activeThreadId: string | null;
  onSelect: (id: string) => void;
  disabled: boolean;
}) {
  const t = useTranslations("workspace_chat");
  const [pendingDelete, setPendingDelete] = useState<ChatThreadRecord | null>(null);
  return (
    <nav aria-label={t("history")} className="mt-6 border-t border-rule pt-5">
      <h2 className="mb-2.5 flex items-center gap-2 px-2 text-sm font-semibold text-ink">
        <History className="size-4 text-ink-3" aria-hidden />
        {t("history")}
      </h2>
      {threads.length === 0 ? (
        <p className="px-2 text-[13px] text-ink-3">{t("history_empty")}</p>
      ) : (
        <div>
          {threads.map((thread) => (
            <ThreadItem
              key={thread.id}
              thread={thread.title ? thread : { ...thread, title: t("thread_default_title") }}
              active={thread.id === activeThreadId}
              onSelect={() => onSelect(thread.id)}
              onRequestDelete={() => setPendingDelete(thread)}
              disabled={disabled}
            />
          ))}
        </div>
      )}
      <DeleteThreadDialog thread={pendingDelete} onClose={() => setPendingDelete(null)} />
    </nav>
  );
}

// Draft state is LOCAL to the composer so typing never re-renders the message
// list (which can be long and runs ReactMarkdown per assistant bubble). The
// parent only learns about the draft when the user actually sends.
function Composer({
  onSend,
  onCancel,
  isBusy,
  blocked,
  messageCount,
  contextFill,
  notice,
}: {
  onSend: (text: string, onAccepted: () => void) => void;
  onCancel: () => void;
  isBusy: boolean;
  /** Sending waits for an approval shown in `notice`; typing stays possible. */
  blocked: boolean;
  messageCount: number;
  contextFill: ContextFill | null;
  notice: ReactNode;
}) {
  const t = useTranslations("workspace_chat");
  const pick = useLocalePick();
  const [draft, setDraft] = useState("");
  const canSend = draft.trim().length > 0 && !blocked;

  function submit(): void {
    const trimmed = draft.trim();
    if (trimmed.length === 0 || isBusy || blocked) return;
    const typed = draft;
    // A rejected send (busy, no model, no key) leaves the draft in place.
    onSend(trimmed, () => setDraft((current) => (current === typed ? "" : current)));
  }

  return (
    <div className="col-start-1 row-start-3 bg-paper px-4 pt-1 pb-3 @lg:px-7 @lg:pb-5">
      {notice}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="mx-auto max-w-[48rem]"
      >
        <div className="rounded-2xl border border-rule-strong bg-paper-2 p-2 shadow-[var(--shadow-soft)] transition-colors focus-within:border-accent">
          <GrowingTextarea
            aria-label={t("composer_label")}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={t("composer_placeholder")}
            disabled={isBusy}
            className="min-h-[3rem] max-h-[27dvh] bg-transparent px-2 py-1.5 text-[16px] leading-relaxed text-ink outline-none placeholder:text-ink-3 disabled:cursor-not-allowed @lg:text-[15px]"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="hidden items-center gap-1.5 pl-2 text-xs text-ink-3 @lg:inline-flex">
              <Kbd>Enter</Kbd> {t("send")}
              <span aria-hidden>·</span>
              <Kbd>Shift</Kbd><Kbd>Enter</Kbd> {t("new_line")}
            </span>
            {isBusy ? (
              <Button type="button" size="sm" variant="ghost" className="ml-auto shadow-none" onClick={onCancel}>
                <Square className="size-3.5 fill-current" aria-hidden />
                {t("stop")}
              </Button>
            ) : (
              <Button
                type="submit"
                size="sm"
                variant="ghost"
                className="ml-auto min-w-10 border-accent-soft bg-accent-wash px-2.5 text-accent-ink shadow-none hover:bg-accent-wash disabled:border-rule disabled:bg-paper-3 disabled:text-ink-3 disabled:opacity-100 @lg:px-3"
                aria-label={t("send")}
                title={t("send")}
                disabled={!canSend}
              >
                <ArrowUp className="size-4" aria-hidden />
                <span className="hidden @lg:inline">{t("send")}</span>
              </Button>
            )}
          </div>
        </div>
        {messageCount > 0 ? (
          <div className="mt-2 flex items-center justify-end gap-3 px-1 text-[11px] text-ink-3">
            {contextFill ? (
              <span
                className={cn(
                  "inline-flex items-center gap-1 tabular-nums",
                  contextFill.pct >= 80 && "font-semibold text-warn",
                )}
                title={pick(
                  `Bağlam ${contextFill.prompt.toLocaleString()} / ${contextFill.size.toLocaleString()} token · ${contextFill.model}`,
                  `Context ${contextFill.prompt.toLocaleString()} / ${contextFill.size.toLocaleString()} tokens · ${contextFill.model}`,
                )}
                data-testid="context-fill"
              >
                <Gauge className="size-3.5" aria-hidden />
                <span className="sr-only">{t("context_label")} </span>
                {contextFill.pct}%
              </span>
            ) : null}
            <span>{t("message_count", { count: messageCount })}</span>
          </div>
        ) : null}
      </form>
    </div>
  );
}

function TypingDots({ pick }: { pick: (tr: string, en: string) => string }) {
  return (
    <div role="status" className="flex items-center gap-2.5 text-sm text-ink-3">
      <Sparkles className="size-4 text-accent motion-safe:animate-pulse" aria-hidden />
      {pick("Yanıt hazırlanıyor…", "Preparing a reply…")}
    </div>
  );
}
