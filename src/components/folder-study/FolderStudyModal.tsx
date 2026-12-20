"use client";

import { GraduationCap, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useId, useRef, useState } from "react";
import { FlashcardProposalModal } from "@/components/flashcards/FlashcardProposalModal";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { useLocalePick } from "@/i18n/IntlProvider";
import {
  presetIsKeyless,
  resolveChatCredentialForPreset,
  type ChatCredential,
} from "@/lib/ai/anthropic-credential";
import { defaultContentLangMode, deriveGenLocale, type ContentLangMode } from "@/lib/ai/content-language";
import { estimateCost, FlashcardGenError } from "@/lib/ai/flashcard-gen";
import { findChatOption } from "@/lib/ai/model-options";
import { PRICING } from "@/lib/ai/pricing";
import type { QuizMode } from "@/lib/ai/prompts/quiz-gen";
import { getPreset } from "@/lib/ai/providers/presets";
import type { ProviderId } from "@/lib/ai/providers/types";
import { estimateQuizCost, QuizGenError } from "@/lib/ai/quiz-gen";
import { createQuizSession } from "@/lib/db/quiz-sessions";
import { folderTokenLimit, summarizeSelection } from "@/lib/folder-study/budget";
import { gatherFolder } from "@/lib/folder-study/gather";
import {
  approveSelection,
  FolderStudyError,
  runFolderFlashcards,
  runFolderQuiz,
  type FolderCardsResult,
} from "@/lib/folder-study/run";
import type { FolderMaterialKind } from "@/lib/folder-study/types";
import { findCustomEndpoint, usePrefs } from "@/stores/prefs";
import { FolderNoteChecklist } from "./FolderNoteChecklist";

type SingleLangMode = Exclude<ContentLangMode, "both">;

const COUNTS = [5, 10, 20] as const;
const MODES: readonly QuizMode[] = ["mcq", "open", "mixed"];
// Same rough figures as GenerateBatchModal: prompt overhead and output per item.
const PROMPT_OVERHEAD_TOKENS = 250;
const OUTPUT_TOKENS_PER_ITEM = 220;
const CONTROL = "min-h-10 w-full rounded-lg border border-rule-strong bg-paper px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";

type Props = {
  workspaceId: string;
  folderId: string;
  onClose: () => void;
};

async function resolveCredential(presetId: ProviderId): Promise<ChatCredential | null> {
  const custom = presetId.startsWith("custom:") ? findCustomEndpoint(presetId.slice("custom:".length)) : undefined;
  if (presetIsKeyless(presetId, custom?.baseUrl ?? getPreset(presetId)?.baseUrl ?? "")) return { apiKey: "" };
  return resolveChatCredentialForPreset(presetId);
}

/**
 * Study material from a notes folder. Shows exactly what would be sent and
 * to whom; nothing leaves the device until "Approve and send", and the run
 * re-checks that approval (lib/folder-study/run.ts). Like the source-based
 * generators, closing or leaving the page aborts a running generation.
 */
export function FolderStudyModal({ workspaceId, folderId, onClose }: Props) {
  const pick = useLocalePick();
  const router = useRouter();
  const formId = useId();
  const operation = useRef<AbortController | null>(null);
  const locale = usePrefs((s) => s.locale);
  const aiResponseLocale = usePrefs((s) => s.aiResponseLocale);
  const cardsModel = usePrefs((s) => s.modelBindings.flashcardGen);
  const quizModel = usePrefs((s) => s.modelBindings.chat);
  const material = useLiveQuery(() => gatherFolder(workspaceId, folderId), [workspaceId, folderId]);

  const [kind, setKind] = useState<FolderMaterialKind>("cards");
  const [count, setCount] = useState<number>(10);
  const [quizMode, setQuizMode] = useState<QuizMode>("mcq");
  const [langMode, setLangMode] = useState<SingleLangMode>(() => {
    const preferred = defaultContentLangMode(aiResponseLocale, locale);
    return preferred === "both" ? (locale === "en" ? "en" : "tr") : preferred;
  });
  const [deselected, setDeselected] = useState<ReadonlySet<string>>(new Set());
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<FolderCardsResult | null>(null);
  useEffect(() => () => operation.current?.abort(), []);

  const modelId = kind === "cards" ? cardsModel : quizModel;
  const option = findChatOption(modelId);
  const limit = option ? folderTokenLimit(option.modelId) : 0;
  const providerLabel = option ? `${option.label.split(" · ")[0] ?? option.presetId} · ${option.modelId}` : null;
  const summary = summarizeSelection(material?.notes ?? [], deselected, limit);
  const costUsd = option && PRICING[option.modelId]
    ? (kind === "cards" ? estimateCost : estimateQuizCost)(option.modelId, {
        input_tokens: summary.tokens + PROMPT_OVERHEAD_TOKENS,
        output_tokens: count * OUTPUT_TOKENS_PER_ITEM,
      })
    : null;
  const canApprove = !running && !!material && !!option && summary.chosen.length > 0 && !summary.overBudget;

  function toggle(ids: string[], include: boolean): void {
    setDeselected((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (include) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  function describe(err: unknown): string {
    if (err instanceof FolderStudyError) {
      switch (err.code) {
        case "material_changed":
        case "out_of_scope":
        case "folder_missing":
          return pick(
            "Klasördeki notlar onaydan sonra değişti. Listeyi yeniden gözden geçirip tekrar onayla.",
            "The notes in this folder changed after you approved them. Review the list and approve again.",
          );
        case "over_budget":
          return pick("Seçim bu model için çok büyük. Not çıkar ve tekrar onayla.", "The selection is too large for this model. Uncheck notes and approve again.");
        case "nothing_selected":
          return pick("Göndermek için en az bir not seç.", "Select at least one note to send.");
        case "unknown_model":
          return pick("Ayarlar'da bu iş için bir model seç.", "Choose a model for this in Settings.");
        case "no_consent":
        case "wrong_provider":
        case "wrong_folder":
          return pick(
            "Onay bu gönderimle eşleşmedi; hiçbir şey gönderilmedi. Tekrar onayla.",
            "The approval did not match this send, so nothing was sent. Approve again.",
          );
      }
    }
    if (err instanceof FlashcardGenError || err instanceof QuizGenError) return `${err.code}: ${err.message}`;
    return err instanceof Error ? err.message : String(err);
  }

  async function handleApprove(): Promise<void> {
    if (!canApprove || !material || !option || operation.current) return;
    const task = new AbortController();
    operation.current = task;
    setRunning(true);
    setError(null);
    try {
      const consent = await approveSelection(material, summary.ids, option.presetId);
      const credential = await resolveCredential(option.presetId);
      if (!credential) {
        throw new Error(pick(`${option.label} için anahtar yok.`, `No API key stored for ${option.label}.`));
      }
      const { primary, keepEnglishTerms } = deriveGenLocale(langMode, locale);
      const args = {
        workspaceId, folderId, noteIds: [...summary.ids], consent, modelId,
        apiKey: credential.apiKey,
        ...(credential.authKind ? { authKind: credential.authKind } : {}),
        signal: task.signal, locale: primary, keepEnglishTerms, count,
      };
      if (kind === "cards") {
        const result = await runFolderFlashcards(args);
        task.signal.throwIfAborted();
        setProposal(result);
        return;
      }
      const result = await runFolderQuiz({ ...args, mode: quizMode });
      task.signal.throwIfAborted();
      const session = await createQuizSession({
        workspaceId, items: result.items, model: result.model, langMode, notesOrigin: result.origin,
      });
      router.push(`/w/${workspaceId}/quiz?session=${encodeURIComponent(session.id)}`);
      onClose();
    } catch (err) {
      if (task.signal.aborted) return;
      setError(describe(err));
    } finally {
      operation.current = null;
      setRunning(false);
    }
  }

  const folderName = material?.folderName ?? "";
  return (
    <>
      <Modal
        open={!proposal}
        onClose={running ? () => operation.current?.abort() : onClose}
        size="lg"
        title={
          <span className="flex items-center gap-2">
            <GraduationCap className="size-4 text-accent" aria-hidden />
            {pick(`${folderName} klasöründen çalış`, `Study from ${folderName}`)}
          </span>
        }
        description={pick(
          "Notlar yalnızca onayladıktan sonra seçili sağlayıcıya gönderilir.",
          "Notes are sent to the selected provider only after you approve.",
        )}
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" onClick={running ? () => operation.current?.abort() : onClose}>
              {pick("İptal", "Cancel")}
            </Button>
            <Button size="sm" variant="accent" disabled={!canApprove} onClick={() => void handleApprove()}>
              {running ? <Loader2 className="size-3.5 motion-safe:animate-spin" aria-hidden /> : null}
              {pick("Onayla ve gönder", "Approve and send")}
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <SegmentedControl<FolderMaterialKind>
            value={kind}
            disabled={running}
            onChange={setKind}
            ariaLabel={pick("Materyal", "Material")}
            options={[
              { value: "cards", label: pick("Kartlar", "Cards") },
              { value: "quiz", label: pick("Quiz", "Quiz") },
            ]}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="min-w-0 space-y-1.5 text-sm font-semibold text-ink">
              <span className="block">{kind === "cards" ? pick("Kart sayısı", "Cards") : pick("Soru sayısı", "Questions")}</span>
              <select id={formId + "-count"} disabled={running} className={CONTROL} value={count} onChange={(e) => setCount(Number(e.target.value))}>
                {COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            {kind === "quiz" ? (
              <label className="min-w-0 space-y-1.5 text-sm font-semibold text-ink">
                <span className="block">{pick("Soru türü", "Question type")}</span>
                <select disabled={running} className={CONTROL} value={quizMode} onChange={(e) => setQuizMode(e.target.value as QuizMode)}>
                  {MODES.map((mode) => (
                    <option key={mode} value={mode}>
                      {mode === "mcq" ? pick("Çoktan seçmeli", "Multiple choice") : mode === "open" ? pick("Açık uçlu", "Written answers") : pick("Karışık", "Mixed")}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="min-w-0 space-y-1.5 text-sm font-semibold text-ink">
              <span className="block">{pick("İçerik dili", "Content language")}</span>
              <select disabled={running} className={CONTROL} value={langMode} onChange={(e) => setLangMode(e.target.value as SingleLangMode)}>
                <option value="tr">{pick("Türkçe", "Turkish")}</option>
                <option value="en">{pick("İngilizce", "English")}</option>
                <option value="en_terms_tr">{pick("Türkçe, İngilizce terimler", "Turkish with English terms")}</option>
              </select>
            </label>
          </div>

          {material === undefined ? (
            <p className="text-sm text-ink-3">{pick("Notlar okunuyor…", "Reading the notes…")}</p>
          ) : material === null ? (
            <p role="alert" className="text-sm text-ink">{pick("Bu klasör artık çalışma alanında yok.", "This folder is no longer in the workspace.")}</p>
          ) : (
            <FolderNoteChecklist
              material={material}
              summary={summary}
              deselected={deselected}
              onToggle={toggle}
              limit={limit}
              providerLabel={providerLabel}
              costUsd={costUsd}
              disabled={running}
            />
          )}
          {material && summary.chosen.length === 0 && !summary.overBudget ? (
            <p className="text-sm text-ink-3">{pick("Göndermek için en az bir not seç.", "Select at least one note to send.")}</p>
          ) : null}
          {error ? <p role="alert" className="rounded-xl border border-err/30 bg-err/10 p-3 text-sm text-ink">{error}</p> : null}
        </div>
      </Modal>

      {proposal ? (
        <FlashcardProposalModal
          open
          onClose={() => {
            setProposal(null);
            onClose();
          }}
          workspaceId={workspaceId}
          cards={proposal.cards}
          langMode={langMode}
          estimatedCostUsd={proposal.estimatedCostUsd}
          fallbackDeck={{ name: folderName, nameEn: folderName }}
          provenance={{ kind: "notes", notes: proposal.origin, model: proposal.model }}
        />
      ) : null}
    </>
  );
}
