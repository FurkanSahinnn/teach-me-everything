"use client";

import {
  BookOpen,
  Check,
  ExternalLink,
  GraduationCap,
  Layers,
  Link2,
  Loader2,
  Lock,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { resolveRoadmapCredential, runRoadmapSubtask, runRoadmapTranslate, RoadmapGenError } from "@/lib/ai/roadmap-gen";
import { FlashcardGenError, runFlashcardGen } from "@/lib/ai/flashcard-gen";
import { estimatedCostText } from "@/lib/ai/cost-text";
import { findChatOption } from "@/lib/ai/model-options";
import { resolveChatCredentialForPreset } from "@/lib/ai/anthropic-credential";
import { createDeck, getDeck, saveGeneratedFlashcards } from "@/lib/db/flashcards";
import { createNote, getNote, updateNote } from "@/lib/db/notes";
import { useSources } from "@/lib/db/hooks";
import { db } from "@/lib/db/schema";
import {
  addSubnodes,
  deleteRoadmapNode,
  setNodeStatus,
  updateRoadmapNode,
} from "@/lib/db/roadmaps";
import {
  distinctSourcesFromChunks,
  retrieveRelatedChunks,
  type RelatedReason,
  type RelatedSource,
} from "@/lib/roadmap/related";
import { truncatedNotice } from "@/components/quiz/truncated-notice";
import {
  composeLessonNote,
  RoadmapLessonError,
  runRoadmapLesson,
} from "@/lib/roadmap/lesson-gen";
import {
  MAX_ROADMAP_DEPTH,
  type RoadmapNodeDepth,
  type RoadmapNodeRecord,
  type RoadmapRecord,
} from "@/lib/roadmap/types";
import { usePrefs } from "@/stores/prefs";
import { resolveChunkRef } from "@/lib/study/chunk-ref";
import { cn } from "@/lib/utils/cn";

const CARD_COUNT = 8;

// Paid runs outlive the inspector that started them, so the duplicate guard
// has to outlive it too.
const paidRuns = new Set<string>();

type Props = {
  roadmap: RoadmapRecord;
  node: RoadmapNodeRecord;
  hasChildren: boolean;
  pendingPrerequisites: { id: string; title: string }[];
  onSelectPrerequisite: (id: string) => void;
  onClose: () => void;
};

export function NodeInspector({ roadmap, node, hasChildren, pendingPrerequisites, onSelectPrerequisite, onClose }: Props) {
  const pick = useLocalePick();
  const locale = usePrefs((s) => s.locale);
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const depthCapped = node.depth >= MAX_ROADMAP_DEPTH;
  const isDone = node.status === "done";
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  // Abort any in-flight subtask generation when the inspector unmounts (the
  // user closed it or selected another node). Lesson and flashcard runs are not
  // aborted: they are paid for and get saved to the step they were started for.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const router = useRouter();
  const loadedSources = useSources(roadmap.workspaceId);
  const sources = useMemo(() => loadedSources ?? [], [loadedSources]);
  const sourceTitleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of sources) map.set(s.id, pick(s.title, s.titleEn ?? s.title));
    return map;
  }, [sources, pick]);
  const [noteBusy, setNoteBusy] = useState(false);
  const [related, setRelated] = useState<
    | { kind: "idle" }
    | { kind: "loading" }
    | { kind: "done"; sources: RelatedSource[] }
    | { kind: "error"; reason: RelatedReason; detail?: string }
  >({ kind: "idle" });
  const [cardsBusy, setCardsBusy] = useState(false);
  const flashcardModelId = usePrefs((s) => s.modelBindings.flashcardGen);
  const [lessonBusy, setLessonBusy] = useState(false);
  const lessonModelId = usePrefs((s) => s.modelBindings.summary);

  // Live deck-mastery readout for the linked deck: how many of its cards have
  // passed at least one SM-2 repetition. Drives the node's "progress from
  // activity" chip and re-renders as the user reviews.
  const deckProgress = useLiveQuery(async () => {
    if (!node.deckId) return null;
    const deck = await getDeck(node.deckId);
    if (deck?.workspaceId !== roadmap.workspaceId) return null;
    const cards = await db.flashcards
      .where("deckId")
      .equals(deck.id)
      .toArray();
    const learned = cards.filter((c) => c.repetitions >= 1).length;
    return { deckId: deck.id, total: cards.length, learned };
  }, [node.deckId, roadmap.workspaceId]);
  const learnedFromCards = !!deckProgress?.total && deckProgress.learned === deckProgress.total;

  /** A failure after the inspector is gone still has to reach the user. */
  function reportError(message: string): void {
    if (mountedRef.current) setError(message);
    else toast({ variant: "error", title: node.title, description: message });
  }

  /** Reserve a paid run for this step; false when one is already going. */
  function claimRun(key: string): boolean {
    if (paidRuns.has(key)) {
      setError(pick("Bu adım için üretim sürüyor.", "Generation is already running for this step."));
      return false;
    }
    paidRuns.add(key);
    return true;
  }

  /** Returns true when an edited note was kept and a second one created. */
  async function openStudyNote(replacementContent?: string): Promise<boolean> {
    let keptOld = false;
    const noteId = await db.transaction("rw", [db.notes, db.noteFolders, db.roadmapNodes], async () => {
      const current = await db.roadmapNodes.get(node.id);
      if (!current) throw new Error(pick("Adım bulunamadı.", "Step unavailable."));
      const existing = current.noteId ? await getNote(current.noteId) : undefined;
      const seed = `# ${node.title}\n\n${node.description}\n`;
      let title = node.title;
      let content = replacementContent ?? seed;
      if (existing?.workspaceId === roadmap.workspaceId) {
        if (!replacementContent) return existing.id;
        // Only the untouched seed is known to hold nothing of the user's: no
        // record of earlier generated text exists to compare anything else with.
        const text = existing.content.replace(/\r\n/g, "\n").trim();
        if (!text || text === seed.trim()) {
          await updateNote(existing.id, { content: replacementContent });
          return existing.id;
        }
        keptOld = true;
        title = `${node.title} (${pick("yeni ders", "new lesson")})`;
        content = replacementContent.replace(/^# .*/, () => `# ${title}`);
      }
      const note = await createNote({
        workspaceId: roadmap.workspaceId,
        title,
        content,
      });
      await updateRoadmapNode(node.id, { noteId: note.id });
      return note.id;
    });
    if (mountedRef.current) {
      router.push(`/w/${roadmap.workspaceId}/notes?id=${encodeURIComponent(noteId)}`);
    }
    return keptOld;
  }

  // "Study this" — turn the dead-end node into an editable, chat-able,
  // embeddable Note (title + description seeded). Linked back via node.noteId
  // so a second click just re-opens it instead of creating duplicates.
  async function handleStudyAsNote(): Promise<void> {
    if (noteBusy) return;
    setNoteBusy(true);
    setError(null);
    try {
      await openStudyNote();
    } catch (err) {
      if (mountedRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      if (mountedRef.current) setNoteBusy(false);
    }
  }

  // "Related sources" — embed the node topic + retrieve the workspace's most
  // similar chunks, collapsed to distinct sources the learner can jump into.
  async function handleRelated(): Promise<void> {
    setRelated({ kind: "loading" });
    const query = `${node.title}. ${node.description}`.trim();
    const res = await retrieveRelatedChunks(roadmap.workspaceId, query, { k: 8 });
    if (!mountedRef.current) return;
    if (res.reason) {
      setRelated({
        kind: "error",
        reason: res.reason,
        ...(res.detail ? { detail: res.detail } : {}),
      });
      return;
    }
    setRelated({
      kind: "done",
      sources: distinctSourcesFromChunks(res.chunks).slice(0, 5),
    });
  }

  // "Make flashcards" — ground in the workspace's most-related chunks (falls
  // back to the node description when nothing is embedded), generate cards
  // with the user's flashcard model, persist them into a new deck, and link
  // it back via node.deckId so progress can flow from the deck's SRS state.
  async function handleMakeFlashcards(): Promise<void> {
    if (cardsBusy || !claimRun(`cards:${node.id}`)) return;
    setCardsBusy(true);
    setError(null);
    try {
      const option = findChatOption(flashcardModelId);
      if (!option) {
        throw new Error(
          pick("Flashcard modeli kayıtlı değil.", "Flashcard model not registered."),
        );
      }
      const cred = await resolveChatCredentialForPreset(option.presetId);
      if (!cred) {
        throw new Error(
          pick(`${option.label} için anahtar yok.`, `No API key for ${option.label}.`),
        );
      }
      const { apiKey, authKind } = cred;
      const related = await retrieveRelatedChunks(
        roadmap.workspaceId,
        `${node.title}. ${node.description}`,
        { k: 6 },
      );
      // Numbered in this order, because passages of different sources share numbers.
      const groundedChunks = related.chunks.map((r, index) => ({ ...r.chunk, index }));
      const chunks: Parameters<typeof runFlashcardGen>[0]["chunks"] =
        groundedChunks.length > 0
          ? groundedChunks
          : [
              {
                index: 0,
                section: node.title,
                headings: [node.title],
                text: node.description,
              },
            ];
      const result = await runFlashcardGen({
        modelId: flashcardModelId,
        apiKey,
        ...(authKind ? { authKind } : {}),
        source: { title: node.title, type: "note" },
        chunks,
        locale,
        count: CARD_COUNT,
        mode: "batch",
      });
      if (result.cards.length === 0) {
        throw new Error(pick("Model kart üretmedi.", "Model produced no cards."));
      }
      const chunkIds = groundedChunks.map((c) => c.id);
      const generatedAt = Date.now();
      const deckId = await db.transaction("rw", [db.decks, db.flashcards, db.roadmapNodes], async () => {
        const current = await db.roadmapNodes.get(node.id);
        if (!current) throw new Error(pick("Adım bulunamadı.", "Step unavailable."));
        const existing = current.deckId ? await getDeck(current.deckId) : undefined;
        const deckInput = { workspaceId: roadmap.workspaceId, name: node.title, color: "#6E8BFF" };
        const deck = existing?.workspaceId === roadmap.workspaceId ? existing : await createDeck(deckInput);
        await saveGeneratedFlashcards(deckInput, deck.id, result.cards.map((card) => {
          const chunk = resolveChunkRef(card.sourceChunkId, groundedChunks);
          return {
            question: card.question,
            answer: card.answer,
            ...(card.tags ? { tags: card.tags } : {}),
            // No `sourceId` on the card: that would count the step's deck as the source's deck.
            ...(chunk ? {
              chunkId: chunk.id,
              citations: [{ sourceId: chunk.sourceId, ...(chunk.section ? { section: chunk.section } : {}) }],
            } : {}),
            generatedFrom: { kind: "batch", model: result.model, ...(chunkIds.length ? { chunkIds } : {}), generatedAt },
          };
        }));
        await updateRoadmapNode(node.id, { deckId: deck.id });
        return deck.id;
      });
      if (result.truncated) toast(truncatedNotice(pick, result.cards.length, CARD_COUNT));
      toast({
        variant: "success",
        title: pick(
          `${result.cards.length} kart üretildi`,
          `${result.cards.length} cards created`,
        ),
        description: estimatedCostText(result.estimatedCostUsd, option.presetId, pick),
      });
      if (mountedRef.current) router.push(`/w/${roadmap.workspaceId}/cards?deck=${encodeURIComponent(deckId)}`);
    } catch (err) {
      reportError(
        err instanceof FlashcardGenError && err.code !== "truncated"
          ? `${err.code}: ${err.message}`
          : err instanceof Error
            ? err.message
            : String(err),
      );
    } finally {
      paidRuns.delete(`cards:${node.id}`);
      if (mountedRef.current) setCardsBusy(false);
    }
  }

  // "Generate lesson" — write a source-grounded (or general-knowledge) study
  // lesson in Markdown and save it as the node's Note (enriching the existing
  // one when present so node ↔ note stays 1:1).
  async function handleGenerateLesson(): Promise<void> {
    if (lessonBusy || !claimRun(`lesson:${node.id}`)) return;
    setLessonBusy(true);
    setError(null);
    try {
      const option = findChatOption(lessonModelId);
      if (!option) {
        throw new Error(
          pick("Ders modeli kayıtlı değil.", "Lesson model not registered."),
        );
      }
      const cred = await resolveChatCredentialForPreset(option.presetId);
      if (!cred) {
        throw new Error(
          pick(`${option.label} için anahtar yok.`, `No API key for ${option.label}.`),
        );
      }
      const { apiKey, authKind } = cred;
      const related = await retrieveRelatedChunks(
        roadmap.workspaceId,
        `${node.title}. ${node.description}`,
        { k: 6 },
      );
      const excerpts = related.chunks
        .map((r) => `- ${r.chunk.text.slice(0, 500)}`)
        .join("\n");
      const result = await runRoadmapLesson({
        topic: node.title,
        description: node.description,
        roadmapTitle: roadmap.title,
        level: roadmap.level,
        locale,
        ...(excerpts ? { sourceExcerpts: excerpts } : {}),
        modelId: lessonModelId,
        apiKey,
        ...(authKind ? { authKind } : {}),
      });
      const keptOld = await openStudyNote(composeLessonNote(node.title, result.body));
      const cost = estimatedCostText(result.estimatedCostUsd, option.presetId, pick);
      toast({
        variant: "success",
        title: pick("Ders oluşturuldu", "Lesson created"),
        description: keptOld
          ? pick(`Ayrı bir nota yazıldı; önceki notun duruyor. ${cost}`, `Written to a separate note; your previous note is kept. ${cost}`)
          : cost,
      });
    } catch (err) {
      reportError(
        err instanceof RoadmapLessonError && err.code !== "truncated"
          ? `${err.code}: ${err.message}`
          : err instanceof Error
            ? err.message
            : String(err),
      );
    } finally {
      paidRuns.delete(`lesson:${node.id}`);
      if (mountedRef.current) setLessonBusy(false);
    }
  }

  async function handleCreateSubtasks(): Promise<void> {
    if (depthCapped || busy) return;
    setBusy(true);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const credential = await resolveRoadmapCredential(roadmap.model);
      if (!credential) {
        throw new Error(
          pick(
            "API anahtarı bulunamadı.",
            "No API key found.",
          ),
        );
      }
      const result = await runRoadmapSubtask({
        parentTitle: node.title,
        parentDescription: node.description,
        roadmapTitle: roadmap.title,
        roadmapTimeframe: roadmap.timeframe,
        roadmapLevel: roadmap.level,
        locale: roadmap.langMode === "en" ? "en" : roadmap.langMode ? "tr" : locale,
        keepEnglishTerms: roadmap.langMode === "en_terms_tr",
        modelId: roadmap.model,
        ...credential,
        signal: controller.signal,
      });
      const translation = roadmap.langMode === "both"
        ? await runRoadmapTranslate({
            target: "en",
            items: result.response.children,
            modelId: roadmap.model,
            ...credential,
            signal: controller.signal,
          })
        : null;
      controller.signal.throwIfAborted();
      const childDepth = (node.depth + 1) as RoadmapNodeDepth;
      await addSubnodes(
        roadmap.id,
        node.id,
        childDepth,
        result.response.children.map((c) => {
          const english = translation?.translations.get(c.id);
          return {
            tempId: c.id,
            parentId: node.id,
            depth: childDepth,
            title: c.title,
            description: c.description,
            ...(english ? { titleEn: english.title, descriptionEn: english.description } : {}),
          };
        }),
        result.response.edges.map((e) => ({
          fromTempId: e.from,
          toTempId: e.to,
        })),
      );
      toast({
        variant: "success",
        title: pick("Alt konular eklendi", "Subtasks added"),
        description: pick(
          `${result.response.children.length} yeni adım`,
          `${result.response.children.length} new steps`,
        ),
      });
    } catch (err) {
      // Aborted (inspector closed mid-stream) is a silent no-op; the
      // component is likely unmounting so don't touch state.
      if (controller.signal.aborted || (err instanceof RoadmapGenError && err.code === "aborted")) return;
      if (!mountedRef.current) return;
      const msg =
        err instanceof RoadmapGenError
          ? err.code === "content_filter"
            ? pick(
                "Model kendi çıktısını engelledi (güvenlik/RECITATION filtresi — Gemini'de müfredat metinlerinde sık). Farklı bir model dene (Claude/OpenAI) ya da konuyu yeniden ifade et.",
                "The model blocked its own output (safety / recitation filter — common on Gemini for curriculum text). Try a different model (Claude/OpenAI) or rephrase.",
              )
            : err.code === "empty_response"
              ? pick(
                  "Model boş yanıt döndü. Tekrar dene veya farklı bir model seç.",
                  "Model returned no content. Retry or pick a different model.",
                )
              : err.code === "parse_error"
                ? pick(
                    "Model geçerli JSON döndürmedi. Tekrar dene ya da daha güvenilir bir model seç (ör. Claude).",
                    "The model didn't return valid JSON. Retry or pick a more reliable model (e.g. Claude).",
                  )
                : err.code === "truncated" ? err.message : `${err.code}: ${err.message}`
          : err instanceof Error
            ? err.message
            : String(err);
      setError(msg);
    } finally {
      abortRef.current = null;
      if (mountedRef.current) setBusy(false);
    }
  }

  async function handleToggleDone(checked: boolean): Promise<void> {
    setError(null);
    try {
      await setNodeStatus(node.id, checked ? "done" : "todo");
    } catch (err) {
      if (mountedRef.current) setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function handleDelete(): Promise<void> {
    if (busy) return;
    setBusy(true);
    try {
      await deleteRoadmapNode(node.id);
      toast({
        variant: "info",
        title: pick("Adım silindi", "Step deleted"),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setConfirmDelete(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <aside
      className="min-w-0 overflow-hidden rounded-2xl border border-rule bg-paper-2"
      aria-label={pick("Adım ayrıntıları", "Step details")}
    >
      <header className="flex items-start justify-between gap-2 border-b border-rule px-4 py-3.5">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-accent-ink">
            {node.depth > 0 ? pick("Alt adım", "Substep") : pick("Adım ayrıntıları", "Step details")}
          </div>
          <h2 className="mt-1 font-serif text-xl leading-snug tracking-tight text-ink [overflow-wrap:anywhere]">
            {node.title}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={pick("Kapat", "Close")}
          className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-paper-3 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </header>
      <div className="px-4 py-3.5">
        <p className="text-sm leading-relaxed whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">
          {node.description}
        </p>
        {pendingPrerequisites.length && !isDone && !learnedFromCards ? (
          <div className="mt-3 rounded-xl border border-rule bg-paper p-3">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-ink"><Lock className="size-3.5" aria-hidden />{pick("Önerilen önkoşullar", "Recommended prerequisites")}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {pendingPrerequisites.map(({ id, title }) => (
                <button type="button" key={id} onClick={() => onSelectPrerequisite(id)}
                  className="min-h-8 max-w-full rounded-lg border border-accent-soft bg-accent-wash px-2 text-start text-xs font-medium text-accent-ink [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-accent">
                  {title}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {deckProgress ? (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
            <span className="inline-flex items-center gap-1.5">
              <Layers className="size-3.5" aria-hidden />
              {pick(
                `${deckProgress.learned} / ${deckProgress.total} kart öğrenildi`,
                `${deckProgress.learned} / ${deckProgress.total} cards learned`,
              )}
            </span>
            <Link className="rounded font-semibold text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent"
              href={`/w/${roadmap.workspaceId}/cards?deck=${encodeURIComponent(deckProgress.deckId)}`}>
              {pick("Desteyi aç", "Open deck")}
            </Link>
          </div>
        ) : null}
        <div className="mt-4 flex items-center justify-between gap-3 rounded-xl border border-rule bg-paper px-3 py-2.5">
          <div className="flex items-center gap-2">
            <span
              className={cn(
                "grid h-7 w-7 place-items-center rounded-full border",
                isDone || learnedFromCards ? "border-accent-soft bg-accent-wash text-accent-ink" : "border-rule-strong text-ink-3",
              )}
            >
              <Check className="h-3.5 w-3.5" aria-hidden />
            </span>
            <div>
              <div className="text-[13px] font-semibold text-ink">
                {isDone || learnedFromCards ? pick("Tamamlandı", "Completed") : pick("Tamamlandı olarak işaretle", "Mark as complete")}
              </div>
              {learnedFromCards ? (
                <div className="text-xs text-ink-3">{pick("Bağlı destedeki kartları öğrendin.", "You’ve learned the cards in the linked deck.")}</div>
              ) : null}
            </div>
          </div>
          <Switch
            checked={isDone}
            onCheckedChange={handleToggleDone}
            size="sm"
            ariaLabel={learnedFromCards ? pick("Elle tamamlandı olarak işaretle", "Manually mark as completed") : pick("Tamamlandı olarak işaretle", "Mark as completed")}
          />
        </div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-rule pt-4">
          <Button
            variant="default"
            size="sm"
            onClick={() => void handleStudyAsNote()}
            disabled={noteBusy || lessonBusy}
          >
            {noteBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <BookOpen className="h-3.5 w-3.5" aria-hidden />
            )}
            {node.noteId
              ? pick("Notu aç", "Open note")
              : pick("Bu konuyu çalış (not)", "Study this (note)")}
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => void handleRelated()}
            disabled={related.kind === "loading"}
          >
            {related.kind === "loading" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Link2 className="h-3.5 w-3.5" aria-hidden />
            )}
            {pick("İlgili kaynaklar", "Related sources")}
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => void handleMakeFlashcards()}
            disabled={cardsBusy}
            title={pick(
              "Bu konu için flashcard üret (token harcar)",
              "Generate flashcards for this topic (spends tokens)",
            )}
          >
            {cardsBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Layers className="h-3.5 w-3.5" aria-hidden />
            )}
            {node.deckId
              ? pick("Yeni kartlar üret", "Generate more cards")
              : pick("Flashcard üret", "Make flashcards")}
          </Button>
          <Button
            variant="default"
            size="sm"
            onClick={() => void handleGenerateLesson()}
            disabled={lessonBusy || noteBusy}
            title={pick(
              "Bu konu için kaynak-temelli bir ders üret (token harcar)",
              "Generate a source-grounded lesson for this topic (spends tokens)",
            )}
          >
            {lessonBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <GraduationCap className="h-3.5 w-3.5" aria-hidden />
            )}
            {node.noteId
              ? pick("Dersi yenile", "Regenerate lesson")
              : pick("Ders üret", "Generate lesson")}
          </Button>
          {related.kind === "done" && related.sources.length > 0 ? (
            <ul className="flex w-full flex-col gap-1 pl-1">
              {related.sources.map((s) => (
                <li key={s.sourceId}>
                  <Link
                    href={`/w/${roadmap.workspaceId}/read/${s.sourceId}`}
                    onClick={onClose}
                    className="flex items-center gap-1.5 text-xs text-accent-ink hover:underline"
                  >
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                    <span className="truncate">
                      {sourceTitleById.get(s.sourceId) ??
                        pick("Kaynak", "Source")}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {related.kind === "done" && related.sources.length === 0 ? (
            <p className="w-full text-xs text-ink-3">
              {pick("İlgili kaynak bulunamadı.", "No related sources found.")}
            </p>
          ) : null}
          {related.kind === "error" ? (
            <p className="w-full text-xs text-ink-3">
              {relatedReasonText(related.reason, pick)}
              {related.detail ? (
                <span className="mt-0.5 block break-words font-mono text-[10.5px] text-ink-4">
                  {related.detail}
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-rule pt-4">
          {!depthCapped ? (
          <Button
            variant="ghost"
            className="border-accent-soft bg-accent-wash font-semibold text-accent-ink shadow-none"
            size="sm"
            onClick={handleCreateSubtasks}
            disabled={busy || depthCapped}
          >
            {busy ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                {pick("Üretiliyor…", "Generating…")}
              </>
            ) : (
              <>
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                {pick("Alt konuları üret", "Create subtasks")}
              </>
            )}
          </Button>
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setConfirmDelete(true)}
            disabled={busy || noteBusy || cardsBusy || lessonBusy}
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden />
            {pick("Adımı sil", "Delete step")}
          </Button>
        </div>
        {error ? (
          <div role="alert" className="mt-4 rounded-xl border border-err/30 bg-err/10 px-3 py-2 text-xs text-ink [overflow-wrap:anywhere]">
            {error}
          </div>
        ) : null}
      </div>
      <Modal open={confirmDelete} onClose={() => { if (!busy) setConfirmDelete(false); }}
        size="sm" title={pick("Adımı sil", "Delete step")}
        description={hasChildren
          ? pick(`“${node.title}” ve bağlı alt adımları silinecek.`, `“${node.title}” and its substeps will be deleted.`)
          : pick(`“${node.title}” yol haritasından silinecek.`, `“${node.title}” will be removed from the roadmap.`)}
        footer={<>
          <Button variant="ghost" disabled={busy} onClick={() => setConfirmDelete(false)}>{pick("İptal", "Cancel")}</Button>
          <Button variant="danger" loading={busy} onClick={handleDelete}>{pick("Adımı sil", "Delete step")}</Button>
        </>}
      />
    </aside>
  );
}

function relatedReasonText(
  reason: RelatedReason,
  pick: (tr: string, en: string) => string,
): string {
  switch (reason) {
    case "no_chunks":
    case "no_embeddings":
      return pick(
        "Bu çalışma alanında henüz gömülü kaynak yok.",
        "No embedded sources in this workspace yet.",
      );
    case "no_key":
      return pick(
        "Embedding API anahtarı bulunamadı.",
        "No embedding API key found.",
      );
    case "embed_failed":
      return pick("Kaynak araması başarısız oldu.", "Source search failed.");
    case "empty":
      return pick("İlgili kaynak bulunamadı.", "No related sources found.");
    default:
      return pick("Kaynak bulunamadı.", "No sources found.");
  }
}
