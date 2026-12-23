"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { BookOpen, Check, CornerDownLeft, Cpu, List, MessageCircle, RotateCcw, Search, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import { runBriefChat } from "@/lib/ai/article-brief-chat";
import { encodeChatModelBinding, findChatOption, getProviderChatModels, listChatOptions } from "@/lib/ai/model-options";
import { countUnmatchedSourceBlocks } from "@/lib/article-analysis/brief";
import type { BriefBlock, BriefSection } from "@/lib/article-analysis/brief";
import type { AnalysisCitation, ArticleAnalysisRecord, BriefChatMessage } from "@/lib/article-analysis/types";
import { appendBriefChat, appendExternalNote, applyBriefRevision, undoBriefRevision } from "@/lib/db/article-analyses";
import { DEFAULT_MODEL_BINDINGS, usePrefs } from "@/stores/prefs";

type Mode = "answer" | "rewrite" | "research";
type Proposal = { section: BriefSection; original: BriefSection };

function createChatMessage(
  role: BriefChatMessage["role"],
  text: string,
  extra: Pick<BriefChatMessage, "sectionId" | "citations" | "externalSources"> = {},
): BriefChatMessage {
  return { id: crypto.randomUUID(), role, text, createdAt: Date.now(), ...extra };
}

function CitationLinks({
  citations,
  onJump,
  pick,
}: {
  citations?: AnalysisCitation[] | undefined;
  onJump: (chunkId: string) => void;
  pick: (tr: string, en: string) => string;
}) {
  if (!citations?.length) return null;
  return <span className="ml-1.5 inline-flex flex-wrap gap-1 align-baseline">
    {citations.map((citation, index) => {
      const id = citation.chunkId;
      const verification = citation.verification ?? (id ? "exact" : "unverified");
      const label = verification === "fuzzy" ? pick(`Yaklaşık pasaj ${index + 1}`, `Approx. passage ${index + 1}`) : pick(`Pasaj ${index + 1}`, `Passage ${index + 1}`);
      if (!id || verification === "unverified") {
        return <span key={`${citation.quote}-${index}`} title={citation.quote}
          className="inline-flex min-h-6 items-center rounded-lg border border-warn/40 bg-warn/10 px-1.5 text-xs text-ink-3">
          {pick("Eşleşme yok", "Unmatched")}
        </span>;
      }
      return <button
        key={`${citation.quote}-${index}`}
        type="button"
        onClick={() => onJump(id)}
        title={citation.quote}
        aria-label={pick(`Kaynak pasajını aç · ${label}`, `Open source passage · ${label}`)}
        className="inline-flex min-h-6 items-center gap-1 rounded-lg border border-accent-soft bg-accent-wash px-1.5 text-xs font-semibold text-accent-ink hover:border-accent focus-visible:outline-2 focus-visible:outline-accent"
      ><BookOpen className="size-3" aria-hidden />{label}</button>;
    })}
  </span>;
}

function BriefBlockView({ block, onJump, pick }: {
  block: BriefBlock;
  onJump: (chunkId: string) => void;
  pick: (tr: string, en: string) => string;
}) {
  return <div className={block.kind === "caution" ? "rounded-xl border border-warn/40 bg-warn/5 px-4 py-3" : block.kind === "result" ? "rounded-xl border border-accent-soft bg-accent-wash/35 px-4 py-3" : ""}>
    {block.title ? <h4 className="mb-1 text-[14.5px] font-medium text-ink">{block.title}</h4> : null}
    <p className="whitespace-pre-line text-sm leading-[1.75] text-ink-2 [overflow-wrap:anywhere] sm:text-[15px]">
      {block.text}
      <CitationLinks citations={block.citations} onJump={onJump} pick={pick} />
    </p>
    {block.grounding === "source" && !block.citations?.length ? <p className="mt-1 text-xs text-ink-3">{pick("Bu ifade için kaynak pasajı belirtilmemiş.", "No source passage is cited for this statement.")}</p> : null}
    {block.why ? <p className="mt-1 text-[13px] leading-relaxed text-ink-3"><span className="font-medium">{pick("Neden: ", "Why: ")}</span>{block.why}</p> : null}
    {block.kind === "result" && (block.metric || block.comparison || block.context) ? <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-3">
      {block.metric ? <span><b className="font-medium text-ink-2">{pick("Ölçüm", "Measure")}:</b> {block.metric}</span> : null}
      {block.comparison ? <span><b className="font-medium text-ink-2">{pick("Karşılaştırma", "Comparison")}:</b> {block.comparison}</span> : null}
      {block.context ? <span><b className="font-medium text-ink-2">{pick("Koşul", "Context")}:</b> {block.context}</span> : null}
    </div> : null}
    {block.grounding !== "source" ? <span className="mt-2 inline-block text-xs font-medium text-ink-3">{block.grounding === "external" ? pick("Dış bağlam", "Outside context") : pick("Yapay zekâ yorumu", "AI interpretation")}</span> : null}
    {block.externalSources?.length ? <div className="mt-2 flex flex-wrap gap-2">{block.externalSources.filter(({ url }) => /^https?:\/\//i.test(url)).map((source) => <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer" className="text-xs text-accent-ink underline underline-offset-2 [overflow-wrap:anywhere]">{source.title}</a>)}</div> : null}
  </div>;
}

export function ArticleBriefView({ analysis }: { analysis: ArticleAnalysisRecord }) {
  const brief = analysis.brief;
  const pick = useLocalePick();
  const router = useRouter();
  const articleRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const chatTriggerRef = useRef<HTMLElement | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  const [activeSectionId, setActiveSectionId] = useState<string | undefined>();
  const [mode, setMode] = useState<Mode>("answer");
  const [question, setQuestion] = useState("");
  const [selectedText, setSelectedText] = useState("");
  const [selection, setSelection] = useState<{ x: number; y: number; text: string; sectionId?: string }>();
  const [proposal, setProposal] = useState<Proposal>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [localMessages, setLocalMessages] = useState<BriefChatMessage[]>([]);
  const chatBinding = usePrefs((s) => s.modelBindings?.chat);
  const synthBinding = usePrefs((s) => s.modelBindings?.analysisSynthesize);
  const disabledProviders = usePrefs((s) => s.disabledProviders);
  const [modelOverride, setModelOverride] = useState<string>("");
  const generating = analysis.status === "generating";

  const activeModel =
    modelOverride ||
    chatBinding ||
    synthBinding ||
    analysis.modelSnapshot?.synthesize ||
    DEFAULT_MODEL_BINDINGS.analysisSynthesize;

  const availableModelChoices = useMemo(() => {
    const disabled = new Set(disabledProviders ?? []);
    const baseOptions = listChatOptions().filter((o) => !disabled.has(String(o.presetId)));
    const choices: { id: string; label: string }[] = [];
    for (const opt of baseOptions) {
      const providerLabel = opt.label.split(" · ")[0] ?? String(opt.presetId);
      const models = getProviderChatModels(opt.presetId);
      for (const m of models) {
        choices.push({
          id: encodeChatModelBinding(opt.presetId, m.id),
          label: `${providerLabel} · ${m.displayName || m.id}`,
        });
      }
    }
    if (activeModel && !choices.some((c) => c.id === activeModel)) {
      const resolved = findChatOption(activeModel);
      choices.unshift({
        id: activeModel,
        label: resolved ? resolved.label : activeModel,
      });
    }
    return choices;
  }, [disabledProviders, activeModel]);

  useEffect(() => {
    if (chatOpen) inputRef.current?.focus();
  }, [chatOpen]);
  useEffect(() => () => requestRef.current?.abort(), []);
  const closeChat = useCallback(() => {
    setChatOpen(false);
    if (chatTriggerRef.current?.isConnected) chatTriggerRef.current.focus();
    else articleRef.current?.focus();
  }, []);
  useEffect(() => {
    if (!chatOpen) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === "Escape") closeChat(); };
    window.addEventListener("keydown", onEscape);
    return () => window.removeEventListener("keydown", onEscape);
  }, [chatOpen, closeChat]);

  if (!brief) return null;
  const unmatched = countUnmatchedSourceBlocks(brief);
  const lowDetail = analysis.fallbackReason?.includes("insufficient detail") ?? false;
  const onlyUnmatched = /^\d+ source claim\(s\) have no matching passage$/.test(analysis.fallbackReason ?? "");
  const onJump = (chunkId: string) => router.push(`/w/${analysis.workspaceId}/read/${analysis.sourceId}?chunk=${encodeURIComponent(chunkId)}`);
  const messages = [...(analysis.briefChat ?? []), ...localMessages.filter((local) => !analysis.briefChat?.some((saved) => saved.id === local.id))];
  const activeSection = brief.sections.find((section) => section.id === activeSectionId);

  function openChat(sectionId?: string, nextMode: Mode = "answer", excerpt = "", prefill = "") {
    const active = document.activeElement;
    if (!chatOpen && active instanceof HTMLElement) chatTriggerRef.current = active;
    setSelection(undefined);
    setChatOpen(true);
    if (busy) return;
    setActiveSectionId(sectionId);
    setMode(nextMode);
    setSelectedText(excerpt);
    if (prefill) setQuestion(prefill);
    if (sectionId !== activeSectionId || nextMode !== mode) setProposal(undefined);
    if (chatOpen) inputRef.current?.focus();
  }

  function captureSelection() {
    if (generating || busy) return;
    const selection = window.getSelection();
    const text = selection?.toString().trim().slice(0, 600) ?? "";
    if (!text || !selection?.rangeCount || !articleRef.current?.contains(selection.anchorNode) || !articleRef.current.contains(selection.focusNode)) {
      setSelection(undefined);
      return;
    }
    const sectionId = selection.anchorNode?.parentElement?.closest<HTMLElement>("[data-brief-section]")?.dataset.briefSection;
    const rect = selection.getRangeAt(0).getBoundingClientRect();
    setSelection({ text, x: Math.max(12, Math.min(rect.left, window.innerWidth - 390)), y: Math.max(12, rect.top - 56), ...(sectionId ? { sectionId } : {}) });
  }

  async function submit() {
    const trimmed = question.trim();
    if (!trimmed || busy || requestRef.current) return;
    const request = new AbortController();
    requestRef.current = request;
    setBusy(true);
    setError("");
    setProposal(undefined);
    const userMessage = createChatMessage("user", trimmed, activeSectionId ? { sectionId: activeSectionId } : {});
    setLocalMessages((current) => [...current, userMessage]);
    setQuestion("");
    try {
      await appendBriefChat(analysis.id, userMessage);
      request.signal.throwIfAborted();
      const result = await runBriefChat({
        analysis: { ...analysis, briefChat: messages },
        question: trimmed, mode,
        modelBinding: activeModel, signal: request.signal,
        ...(activeSectionId ? { sectionId: activeSectionId } : {}),
        ...(selectedText ? { selectedText } : {}),
      });
      if (request.signal.aborted) return;
      if (result.kind === "rewrite") {
        const original = analysis.brief?.sections.find((section) => section.id === result.section.id);
        if (original) setProposal({ section: result.section, original });
      } else {
        const message = createChatMessage("assistant", result.text, {
          ...(activeSectionId ? { sectionId: activeSectionId } : {}),
          citations: result.citations,
          ...(result.externalSources ? { externalSources: result.externalSources } : {}),
        });
        setLocalMessages((current) => [...current, message]);
        await appendBriefChat(analysis.id, message);
      }
      setSelectedText("");
    } catch (cause) {
      if (!request.signal.aborted) setError(cause instanceof Error ? cause.message : pick("İstek başarısız oldu.", "Request failed."));
    } finally {
      requestRef.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }

  async function acceptProposal() {
    if (!proposal || busy) return;
    setBusy(true);
    setError("");
    try {
      await applyBriefRevision(analysis.id, proposal.section);
      setProposal(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : pick("Değişiklik kaydedilemedi.", "Could not save the revision."));
    } finally {
      setBusy(false);
    }
  }

  const actionClass = "inline-flex min-h-8 items-center gap-1 rounded-lg border border-rule bg-paper-2 px-2 text-xs font-medium text-ink-3 hover:border-accent-soft hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-accent";

  return (
    <div className="grid min-w-0 items-start gap-4 @4xl:grid-cols-[minmax(0,1fr)_minmax(15rem,0.43fr)]">
      <article ref={articleRef} tabIndex={-1} onMouseUp={captureSelection} onKeyUp={captureSelection}
        className="min-w-0 rounded-2xl border border-rule bg-paper px-4 py-5 focus:outline-none sm:px-7 sm:py-7">
        {analysis.status === "draft" && lowDetail ? (
          <p className="mb-4 rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-sm text-ink-2">
            {pick("Analiz beklenenden kısa kaldı. Daha fazla ayrıntı için yeniden üretebilirsin.", "This analysis is still too brief. Regenerate for a more complete reading guide.")}
          </p>
        ) : analysis.status === "draft" && !onlyUnmatched ? (
          <div className="mb-4 rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-sm text-ink-2">
            <p>{pick("Taslak analiz. Kaydedilen bölümleri okuyabilir veya analizi yeniden üretebilirsin.", "Draft analysis. Read the saved sections or run the analysis again.")}</p>
            {analysis.fallbackReason ? <p className="mt-1 text-xs text-ink-3 [overflow-wrap:anywhere]">{analysis.fallbackReason}</p> : null}
          </div>
        ) : null}
        {unmatched ? (
          <p className="mb-4 rounded-lg border border-warn/35 bg-warn/5 px-3 py-2 text-xs leading-relaxed text-ink-2">
            {pick(`${unmatched} kaynak iddiasının pasajı metinde eşleşmedi.`, `${unmatched} source claims have no matching passage in the paper.`)}
          </p>
        ) : null}
        {error && !chatOpen ? <p role="alert" className="mb-4 text-sm text-ink">{error}</p> : null}

        <section id="brief-thesis" data-brief-section="thesis" tabIndex={-1}
          className="scroll-mt-4 rounded-2xl border border-accent-soft bg-accent-wash/40 p-4 focus:outline-none sm:p-5">
          <p className="mb-2 text-xs font-semibold text-accent-ink">
            {[brief.paperType, brief.field].filter(Boolean).join(" · ")}
          </p>
          <h2 className="font-serif text-2xl tracking-tight text-ink">{pick("Temel fikir", "Central idea")}</h2>
          <p className="mt-2 max-w-[68ch] font-serif text-[clamp(1.1rem,2vw,1.35rem)] leading-relaxed text-ink [overflow-wrap:anywhere]">
            {brief.thesis.text}<CitationLinks citations={brief.thesis.citations} onJump={onJump} pick={pick} />
          </p>
        </section>
        {brief.coverage.omittedChunks > 0 ? (
          <p className="mt-3 text-xs leading-relaxed text-ink-3">
            {pick(`${brief.coverage.omittedChunks} kaynak parçası ana okuma penceresine sığmadı. Analiz, bu parçalar için bölüm özetlerinden yararlanır.`, `${brief.coverage.omittedChunks} source sections were outside the main reading window. The analysis uses section summaries for those passages.`)}
          </p>
        ) : null}

        {brief.sections.map((section) => (
          <section key={section.id} id={`brief-${section.id}`} data-brief-section={section.id} tabIndex={-1}
            className="scroll-mt-4 border-b border-rule py-6 focus:outline-none last:border-0 sm:py-7">
            <header className="mb-4 flex flex-wrap items-start justify-between gap-2.5">
              <h3 className="font-serif text-[clamp(1.25rem,3vw,1.55rem)] leading-snug tracking-tight text-ink [overflow-wrap:anywhere]">{section.title}</h3>
              {!generating ? (
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => openChat(section.id)} className={actionClass}>
                    <MessageCircle className="size-3.5" aria-hidden />{pick("Bu bölümü sor", "Ask about this section")}
                  </button>
                  <button type="button" onClick={() => openChat(section.id, "rewrite")} className={actionClass}>
                    <Sparkles className="size-3.5" aria-hidden />{pick("Düzenle", "Revise")}
                  </button>
                  <button type="button" onClick={() => openChat(section.id, "research")} className={actionClass}>
                    <Search className="size-3.5" aria-hidden />{pick("Araştır", "Research")}
                  </button>
                  {analysis.briefRevisions?.some((revision) => revision.sectionId === section.id) ? (
                    <button type="button" onClick={() => void undoBriefRevision(analysis.id, section.id).catch((cause: unknown) => setError(String(cause)))} className={actionClass}>
                      <RotateCcw className="size-3.5" aria-hidden />{pick("Geri al", "Undo")}
                    </button>
                  ) : null}
                </div>
              ) : null}
            </header>
            <div className="space-y-4">{section.blocks.map((block) => <BriefBlockView key={block.id} block={block} onJump={onJump} pick={pick} />)}</div>
          </section>
        ))}
      </article>

      {!generating && selection ? (
        <div style={{ left: selection.x, top: selection.y }} className="fixed z-40 flex max-w-[calc(100vw-24px)] flex-wrap gap-1 rounded-xl border border-accent-soft bg-paper p-1 shadow-lg">
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => openChat(selection.sectionId, "answer", selection.text)} className={actionClass}>{pick("Seçimi sor", "Ask selection")}</button>
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => openChat(selection.sectionId, "answer", selection.text, pick("Seçili kısmı basit bir örnekle açıkla.", "Explain the selected text with a simple example."))} className={actionClass}>{pick("Basitleştir", "Simplify")}</button>
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={() => openChat(selection.sectionId, "research", selection.text, pick("Seçili kısım için dış kaynaklarda ek bağlam ara.", "Find outside context for the selected passage."))} className={actionClass}>{pick("Web’de ara", "Search web")}</button>
        </div>
      ) : null}

      <div className="order-first min-w-0 @4xl:order-last @4xl:sticky @4xl:top-4">
        {chatOpen ? (
          <aside aria-label={pick("Analiz asistanı", "Analysis assistant")} className="flex max-h-[min(44rem,80dvh)] min-w-0 flex-col overflow-hidden rounded-2xl border border-accent-soft bg-paper-2 shadow-[var(--shadow-soft)]">
            <header className="space-y-2 border-b border-rule px-3.5 py-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="font-serif text-xl text-ink">{pick("Okuma asistanı", "Reading assistant")}</h2>
                  <p className="mt-0.5 text-xs text-ink-3 [overflow-wrap:anywhere]">{activeSection?.title ?? pick("Tüm makale", "Whole paper")}</p>
                </div>
                <button type="button" aria-label={pick("Asistanı kapat", "Close assistant")} onClick={closeChat} className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-paper-3 focus-visible:outline-2 focus-visible:outline-accent">
                  <X className="size-4" aria-hidden />
                </button>
              </div>
              <label className="flex items-center gap-2 rounded-lg border border-rule bg-paper px-2 text-xs text-ink-3 focus-within:border-accent">
                <Cpu className="size-3.5 shrink-0 text-accent-ink" aria-hidden />
                <span>{pick("Asistan modeli", "Assistant model")}</span>
                <select value={activeModel} disabled={busy} onChange={(event) => setModelOverride(event.target.value)}
                  className="min-h-8 min-w-0 flex-1 truncate bg-paper text-xs font-medium text-ink outline-none">
                  {availableModelChoices.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
                </select>
              </label>
            </header>
            <div className="min-h-20 flex-1 space-y-3 overflow-y-auto px-3.5 py-3 text-sm" role="log" aria-label={pick("Asistan geçmişi", "Assistant history")}>
              {messages.length === 0 ? <p className="rounded-lg border border-rule bg-paper p-3 text-ink-3">{pick("Makaleden bir bölüm seçebilir veya burada bir soru sorabilirsin.", "Choose a section in the paper or ask a question here.")}</p> : null}
              {messages.map((message) => (
                <div key={message.id} className={message.role === "user" ? "ml-5 rounded-xl bg-accent-wash p-2.5 text-ink" : "border-l-2 border-accent py-1 pl-2.5 text-ink-2"}>
                  <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{message.text}</p>
                  {message.role === "assistant" ? <CitationLinks citations={message.citations} onJump={onJump} pick={pick} /> : null}
                  {message.externalSources?.length ? (
                    <div className="mt-2 space-y-1">
                      <p className="text-xs text-ink-3">{pick("Web aramasındaki kaynaklar", "Sources from web search")}</p>
                      {message.externalSources.filter((source) => /^https?:\/\//i.test(source.url)).map((source) => (
                        <a key={source.url} href={source.url} target="_blank" rel="noopener noreferrer" className="block text-xs text-accent-ink underline [overflow-wrap:anywhere]">{source.title}</a>
                      ))}
                      <button type="button" className={actionClass} onClick={() => void appendExternalNote(analysis.id, message.text, message.externalSources ?? [], message.sectionId).catch((cause: unknown) => setError(String(cause)))}>
                        {pick("Analize dış bağlam olarak ekle", "Add as outside context")}
                      </button>
                    </div>
                  ) : null}
                </div>
              ))}
              {busy ? <p role="status" className="text-xs text-ink-3">{pick("Kaynaklar inceleniyor…", "Reading sources…")}</p> : null}
              {proposal ? (
                <div className="space-y-2 rounded-xl border border-accent-soft bg-accent-wash/40 p-3">
                  <p className="font-semibold text-accent-ink">{pick("Önerilen değişiklik", "Proposed revision")}</p>
                  <p className="text-xs text-ink-3 [overflow-wrap:anywhere]">{pick("Önceki metin", "Previous text")} · {proposal.original.blocks.map((block) => block.text).join(" ")}</p>
                  {proposal.section.blocks.map((block) => <BriefBlockView key={block.id} block={block} onJump={onJump} pick={pick} />)}
                  <div className="flex flex-wrap gap-2">
                    <Button variant="ghost" size="sm" onClick={acceptProposal} disabled={busy}><Check className="size-4" aria-hidden />{pick("Metne uygula", "Apply to brief")}</Button>
                    <Button variant="ghost" size="sm" onClick={() => setProposal(undefined)} disabled={busy}>{pick("Vazgeç", "Discard")}</Button>
                  </div>
                </div>
              ) : null}
              {error ? <p role="alert" className="rounded-lg border border-err/30 bg-err/10 px-2.5 py-2 text-xs text-ink [overflow-wrap:anywhere]">{error}</p> : null}
            </div>
            <form className="border-t border-rule p-3" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
              <div role="group" aria-label={pick("Asistan eylemi", "Assistant action")} className="mb-2 flex flex-wrap gap-1">
                {(["answer", "rewrite", "research"] as const).map((value) => (
                  <button key={value} type="button" className={`${actionClass} ${value === mode ? "border-accent-soft bg-accent-wash text-accent-ink" : ""}`}
                    aria-pressed={mode === value} onClick={() => setMode(value)} disabled={busy || (value === "rewrite" && !activeSection)}>
                    {value === "answer" ? pick("Sor", "Ask") : value === "rewrite" ? pick("Bölümü düzenle", "Revise section") : pick("Web araştır", "Search web")}
                  </button>
                ))}
              </div>
              {selectedText ? (
                <div className="mb-2 flex items-center gap-2 rounded-lg bg-paper p-2 text-xs text-ink-3">
                  <span className="min-w-0 flex-1 truncate">“{selectedText}”</span>
                  <button type="button" aria-label={pick("Seçimi kaldır", "Clear selection")} onClick={() => setSelectedText("")} className="grid size-6 shrink-0 place-items-center rounded focus-visible:outline-2 focus-visible:outline-accent">
                    <X className="size-3.5" aria-hidden />
                  </button>
                </div>
              ) : null}
              <label htmlFor="brief-chat-input" className="sr-only">{pick("Soru veya talimat", "Question or instruction")}</label>
              <textarea id="brief-chat-input" ref={inputRef} value={question} onChange={(event) => setQuestion(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void submit(); } }}
                rows={3} placeholder={mode === "rewrite" ? pick("Bu bölümü nasıl değiştireyim?", "How should I revise this section?") : mode === "research" ? pick("Neyi araştırayım?", "What should I look up?") : pick("Makaleyle ilgili neyi merak ediyorsun?", "What would you like to ask about the paper?")}
                className="w-full resize-none rounded-xl border border-rule bg-paper p-2.5 text-sm text-ink outline-none placeholder:text-ink-3 focus:border-accent" />
              <div className="mt-1.5 flex items-center justify-end">
                <Button type="submit" variant="ghost" size="sm" className="border-accent-soft bg-accent-wash text-accent-ink shadow-none" disabled={!question.trim() || busy}>
                  <CornerDownLeft className="size-3.5" aria-hidden />{pick("Gönder", "Send")}
                </Button>
              </div>
            </form>
          </aside>
        ) : (
          <nav aria-label={pick("Makale bölümleri", "Paper sections")} className="rounded-2xl border border-rule bg-paper-2 px-3.5 py-3">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-ink"><List className="size-4 text-accent-ink" aria-hidden />{pick("Bu analizde", "In this analysis")}</h2>
            <ul className="mt-2 flex flex-wrap gap-1.5 @4xl:flex-col">
              <li><a href="#brief-thesis" className={actionClass}>{pick("Temel fikir", "Central idea")}</a></li>
              {brief.sections.map((section) => (
                <li key={section.id} className="min-w-0"><a href={`#brief-${section.id}`} className={`${actionClass} max-w-full [overflow-wrap:anywhere]`}>{section.title}</a></li>
              ))}
            </ul>
            {!generating ? (
              <Button variant="ghost" size="sm" className="mt-3 border-accent-soft bg-accent-wash text-accent-ink shadow-none" onClick={() => openChat()}>
                <MessageCircle className="size-4" aria-hidden />{pick("Analize soru sor", "Ask about the analysis")}
              </Button>
            ) : null}
          </nav>
        )}
      </div>
    </div>
  );
}
