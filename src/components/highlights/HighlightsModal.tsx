"use client";

import { ClipboardCheck, Highlighter, NotebookPen, SquareStack } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { GenerateBatchModal } from "@/components/flashcards/GenerateBatchModal";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useSource } from "@/lib/db/hooks";
import type { SourceRecord } from "@/lib/db/types";
import { createHighlightsNote } from "@/lib/highlights/note";
import type { PlacedHighlight } from "@/lib/highlights/passages";
import { useMarkedSources, usePlacedHighlights } from "@/lib/highlights/hooks";
import { HighlightItem } from "./HighlightItem";
import { HighlightQuizModal } from "./HighlightQuizModal";

type Props = {
  workspaceId: string;
  /** Shows one source only; without it the user picks among the marked sources. */
  sourceId?: string;
  onClose: () => void;
  /** The reader scrolls itself; elsewhere a highlight links to the reader. */
  onJump?: (chunkId: string) => void;
};

/** The highlights of a source, and cards, a quiz or a note made from the chosen ones. */
export function HighlightsModal({ workspaceId, sourceId, onClose, onJump }: Props) {
  const pick = useLocalePick();
  const t = useTranslations("reader");
  const { toast } = useToast();
  const router = useRouter();
  const pickerId = useId();
  const only = useSource(sourceId);
  const marked = useMarkedSources(sourceId ? undefined : workspaceId);
  const [pickedId, setPickedId] = useState<string>();
  // Kept as exceptions, so that everything starts out chosen.
  const [unchosen, setUnchosen] = useState<ReadonlySet<string>>(new Set());
  // A copy of the choice: the material must not change under a running generation.
  const [making, setMaking] = useState<{ kind: "cards" | "quiz"; highlights: PlacedHighlight[] } | null>(null);
  const [savingNote, setSavingNote] = useState(false);

  const source = sourceId
    ? only
    : (marked?.find((entry) => entry.source.id === pickedId) ?? marked?.[0])?.source;
  const placed = usePlacedHighlights(source?.id);
  const chosen = placed?.filter(({ highlight }) => !unchosen.has(highlight.id)) ?? [];
  const titleOf = (item: SourceRecord) => pick(item.title, item.titleEn ?? item.title);

  function choose(ids: string[], include: boolean): void {
    setUnchosen((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (include) next.delete(id);
        else next.add(id);
      }
      return next;
    });
  }

  async function makeNote(): Promise<void> {
    if (!source || savingNote) return;
    setSavingNote(true);
    try {
      const note = await createHighlightsNote({
        workspaceId, sourceId: source.id, sourceTitle: titleOf(source), sourceType: source.type, placed: chosen, pick,
      });
      toast({
        variant: "success",
        title: pick("Not oluşturuldu", "Note created"),
        description: note.title,
        action: {
          label: pick("Notu aç", "Open note"),
          onClick: () => router.push(`/w/${workspaceId}/notes?id=${encodeURIComponent(note.id)}`),
        },
      });
    } catch {
      toast({ variant: "error", title: pick("Not oluşturulamadı", "Could not create the note") });
    } finally {
      setSavingNote(false);
    }
  }

  const total = placed?.length ?? 0;
  const nothingMarked = placed ? total === 0 : marked !== undefined && marked.length === 0;
  return (
    <>
      <Modal
        open={!making}
        onClose={onClose}
        size="xl"
        title={
          <span className="flex items-center gap-2">
            <Highlighter className="size-4 text-accent" aria-hidden />
            {pick("Vurgular", "Highlights")}
          </span>
        }
        {...(sourceId && source ? { description: titleOf(source) } : {})}
        {...(total > 0
          ? {
              footer: (
                <>
                  <span className="mr-auto text-xs text-ink-3" aria-live="polite">
                    {pick(`${chosen.length} / ${total} seçili`, `${chosen.length} / ${total} selected`)}
                  </span>
                  <Button size="sm" disabled={!chosen.length} loading={savingNote} onClick={() => void makeNote()}>
                    <NotebookPen className="size-3.5" aria-hidden /> {pick("Not oluştur", "Create note")}
                  </Button>
                  <Button size="sm" disabled={!chosen.length} onClick={() => setMaking({ kind: "quiz", highlights: chosen })}>
                    <ClipboardCheck className="size-3.5" aria-hidden /> {pick("Quiz oluştur…", "Create quiz…")}
                  </Button>
                  <Button size="sm" variant="accent" disabled={!chosen.length} onClick={() => setMaking({ kind: "cards", highlights: chosen })}>
                    <SquareStack className="size-3.5" aria-hidden /> {pick("Kart üret…", "Generate cards…")}
                  </Button>
                </>
              ),
            }
          : {})}
      >
        {nothingMarked ? (
          <EmptyState
            icon={<Highlighter />}
            title={pick("Henüz vurgu yok", "No highlights yet")}
            description={pick(
              `Kaynağı okurken bir metin seç ve açılan çubukta “${t("highlight")}” düğmesine bas. Vurguların burada toplanır; onlardan kart, quiz veya not çıkarabilirsin.`,
              `Select text while you read a source and press “${t("highlight")}” in the bar that appears. Your highlights gather here, ready to become cards, a quiz or a note.`,
            )}
          />
        ) : (
          <div className="space-y-4">
            {!sourceId && source ? (
              <div>
                <label htmlFor={pickerId} className="mb-2 block text-sm font-semibold text-ink">{pick("Kaynak", "Source")}</label>
                <select
                  id={pickerId}
                  value={source.id}
                  onChange={(event) => setPickedId(event.target.value)}
                  className="min-h-10 w-full rounded-lg border border-rule-strong bg-paper px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent"
                >
                  {marked?.map((entry) => (
                    <option key={entry.source.id} value={entry.source.id}>{`${titleOf(entry.source)} (${entry.count})`}</option>
                  ))}
                </select>
              </div>
            ) : null}
            {placed && source ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                  <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink">
                    <input
                      type="checkbox"
                      checked={chosen.length === total}
                      ref={(element) => {
                        if (element) element.indeterminate = chosen.length > 0 && chosen.length < total;
                      }}
                      onChange={() => choose(placed.map(({ highlight }) => highlight.id), chosen.length < total)}
                      className="size-4 accent-accent"
                    />
                    {pick("Tümünü seç", "Select all")}
                  </label>
                  <p className="text-xs text-ink-3">
                    {pick(
                      "Kart ve quiz için seçtiklerin, notların ve çevrelerindeki metin AI modeline gider. Not oluşturmak AI kullanmaz.",
                      "For cards and quizzes, your choice, your notes and the text around them go to the AI model. Creating a note uses no AI.",
                    )}
                  </p>
                </div>
                <ul className="space-y-2">
                  {placed.map((item) => (
                    <HighlightItem
                      key={item.highlight.id}
                      item={item}
                      sourceType={source.type}
                      chosen={!unchosen.has(item.highlight.id)}
                      onChoose={(include) => choose([item.highlight.id], include)}
                      {...(onJump ? {
                        onJump: (chunkId: string) => {
                          onClose();
                          onJump(chunkId);
                        },
                      } : {})}
                    />
                  ))}
                </ul>
              </>
            ) : (
              <p className="text-sm text-ink-3">{pick("Vurgular yükleniyor…", "Loading highlights…")}</p>
            )}
          </div>
        )}
      </Modal>

      {making?.kind === "cards" && source ? (
        <GenerateBatchModal
          open
          onClose={() => setMaking(null)}
          workspaceId={workspaceId}
          initialSourceId={source.id}
          highlights={making.highlights}
        />
      ) : null}
      {making?.kind === "quiz" && source ? (
        <HighlightQuizModal
          workspaceId={workspaceId}
          source={source}
          highlights={making.highlights}
          onClose={() => setMaking(null)}
          onStart={(sessionId) => {
            router.push(`/w/${workspaceId}/quiz?session=${encodeURIComponent(sessionId)}`);
            onClose();
          }}
        />
      ) : null}
    </>
  );
}
