"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useLocalePick } from "@/i18n/IntlProvider";
import { parseAnkiFile, type AnkiParseHandle } from "@/lib/anki/parse";
import { AnkiError, type AnkiErrorCode, type ReadResult } from "@/lib/anki/types";
import { ankiDeckName, importAnkiCards, type AnkiImportResult } from "@/lib/db/anki-import";
import { usePrefs } from "@/stores/prefs";

export type AnkiImportDialogProps = {
  workspaceId: string;
  /** Colour for the decks that have to be created. */
  color?: string;
  onClose: () => void;
  onStartReview?: () => void;
};

type Stage =
  | { step: "choose"; error?: string }
  | { step: "reading" }
  | { step: "select"; data: ReadResult; error?: string }
  | { step: "saving"; data: ReadResult; saved: number; total: number }
  | { step: "done"; data: ReadResult; result: AnkiImportResult; leftSuspended: number };

const CHECKBOX = "size-4 shrink-0 accent-[var(--color-accent)] focus-visible:outline-2 focus-visible:outline-accent";

export function AnkiImportDialog({ workspaceId, color = "var(--color-accent)", onClose, onStartReview }: AnkiImportDialogProps) {
  const pick = useLocalePick();
  const dailyNew = usePrefs((state) => state.srs.dailyNew);
  const fileId = useId();
  const [stage, setStage] = useState<Stage>({ step: "choose" });
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set());
  const [keepProgress, setKeepProgress] = useState(false);
  const [withSuspended, setWithSuspended] = useState(false);
  const parsing = useRef<AnkiParseHandle | null>(null);
  const saving = useRef<AbortController | null>(null);

  // Leaving the page must not keep a worker or a half-wanted save running.
  useEffect(() => () => {
    parsing.current?.cancel();
    saving.current?.abort();
  }, []);

  const cards = (count: number): string => pick(`${count} kart`, count === 1 ? "1 card" : `${count} cards`);

  const errorText = (error: unknown): string => {
    const known: Record<AnkiErrorCode, string> = {
      too_large: pick("Dosya çok büyük. Anki'de desteyi görselsiz ve sessiz dışa aktarıp tekrar dene.", "The file is too large. Export the deck from Anki without media and try again."),
      too_many: pick("Dosyada çok fazla kart var. Anki'de desteleri ayrı ayrı dışa aktar.", "The file has too many cards. Export the decks from Anki one at a time."),
      broken: pick("Dosya okunamadı. Bozuk ya da yarım inmiş olabilir; Anki'den yeniden dışa aktar.", "The file could not be read. It may be damaged or incomplete; export it from Anki again."),
      encrypted: pick("Dosya parola korumalı. Parolasız olarak yeniden dışa aktar.", "The file is protected by a password. Export it again without one."),
      no_collection: pick("Bu dosyanın içinde Anki kartı yok.", "There are no Anki cards in this file."),
      unsupported: pick("Bu dosya türü desteklenmiyor. .apkg, .colpkg, .txt, .csv veya .tsv seç.", "This file type is not supported. Choose .apkg, .colpkg, .txt, .csv or .tsv."),
    };
    return error instanceof AnkiError ? known[error.code] : error instanceof Error ? error.message : String(error);
  };

  const read = async (file: File): Promise<void> => {
    const handle = parseAnkiFile(file, { image: pick("görsel", "image"), sound: pick("ses", "audio") });
    parsing.current = handle;
    setStage({ step: "reading" });
    try {
      const data = await handle.promise;
      if (parsing.current !== handle) return;
      setExcluded(new Set());
      setKeepProgress(false);
      setWithSuspended(false);
      setStage({ step: "select", data });
    } catch (error) {
      if (parsing.current === handle) setStage({ step: "choose", error: errorText(error) });
    }
  };

  const stopReading = (): void => {
    parsing.current?.cancel();
    parsing.current = null;
    setStage({ step: "choose" });
  };

  const data = stage.step === "select" || stage.step === "saving" || stage.step === "done" ? stage.data : null;
  const decks = new Map<string, number>();
  for (const card of data?.cards ?? []) decks.set(card.deck, (decks.get(card.deck) ?? 0) + 1);
  const inDecks = (data?.cards ?? []).filter((card) => !excluded.has(card.deck));
  const suspended = inDecks.filter((card) => card.suspended).length;
  const chosen = withSuspended ? inDecks : inDecks.filter((card) => !card.suspended);
  const fresh = chosen.filter((card) => !(keepProgress && card.progress)).length;

  const save = async (): Promise<void> => {
    if (stage.step !== "select" || !chosen.length) return;
    const { data: read } = stage;
    const controller = new AbortController();
    saving.current = controller;
    setStage({ step: "saving", data: read, saved: 0, total: chosen.length });
    try {
      const result = await importAnkiCards({
        workspaceId,
        color,
        cards: chosen,
        keepProgress,
        signal: controller.signal,
        onProgress: (saved, total) => setStage({ step: "saving", data: read, saved, total }),
      });
      setStage({ step: "done", data: read, result, leftSuspended: inDecks.length - chosen.length });
    } catch (error) {
      setStage({
        step: "select",
        data: read,
        ...(controller.signal.aborted ? {} : { error: `${pick("Kartlar kaydedilemedi, hiçbiri eklenmedi.", "The cards could not be saved; none were added.")} ${errorText(error)}` }),
      });
    }
  };

  const skippedLines = (done: Extract<Stage, { step: "done" }>): string[] => {
    const { skipped } = done.data;
    const lines: [number, string][] = [
      [done.result.duplicates, pick(`${cards(done.result.duplicates)} bu çalışma alanında zaten vardı.`, `${cards(done.result.duplicates)} already in this workspace.`)],
      [done.leftSuspended, pick(`${cards(done.leftSuspended)} askıya alınmış olduğu için alınmadı.`, `${cards(done.leftSuspended)} left out because they are suspended.`)],
      [skipped.imageOnly, pick(`${cards(skipped.imageOnly)} yalnızca görsel veya sesten oluşuyordu.`, `${cards(skipped.imageOnly)} with only a picture or sound.`)],
      [skipped.emptyFront, pick(`${cards(skipped.emptyFront)} için ön yüz boştu.`, `${cards(skipped.emptyFront)} with an empty front.`)],
      [skipped.emptyAnswer, pick(`${cards(skipped.emptyAnswer)} için cevap boştu.`, `${cards(skipped.emptyAnswer)} with an empty answer.`)],
      [skipped.tooLong, pick(`${cards(skipped.tooLong)} çok uzun olduğu için alınmadı (bir yüzde en fazla 20.000 karakter).`, `${cards(skipped.tooLong)} too long (more than 20,000 characters on a side).`)],
      [skipped.cloze, pick(`${cards(skipped.cloze)} desteklenmeyen bir boşluk yazımı içeriyordu.`, `${cards(skipped.cloze)} with a blank written in an unsupported way.`)],
    ];
    return lines.filter(([count]) => count > 0).map(([, line]) => line);
  };

  const footer = stage.step === "reading" ? (
    <Button variant="ghost" onClick={stopReading}>{pick("Vazgeç", "Cancel")}</Button>
  ) : stage.step === "saving" ? (
    <Button variant="ghost" onClick={() => saving.current?.abort()}>{pick("Vazgeç", "Cancel")}</Button>
  ) : stage.step === "select" ? (
    <>
      <Button variant="ghost" onClick={() => setStage({ step: "choose" })}>{pick("Başka dosya seç", "Choose another file")}</Button>
      {stage.data.cards.length ? (
        <Button variant="primary" disabled={!chosen.length} onClick={() => void save()}>
          {pick(`${chosen.length} kartı al`, `Import ${cards(chosen.length)}`)}
        </Button>
      ) : null}
    </>
  ) : stage.step === "done" ? (
    <>
      <Button variant="ghost" onClick={onClose}>{pick("Bitti", "Done")}</Button>
      {onStartReview && stage.result.imported > 0 ? (
        <Button variant="primary" onClick={() => { onClose(); onStartReview(); }}>{pick("Tekrara başla", "Start reviewing")}</Button>
      ) : null}
    </>
  ) : null;

  const busy = stage.step === "reading" || stage.step === "saving";

  return (
    <Modal open onClose={onClose} title={pick("Anki'den al", "Import from Anki")} footer={footer} closeOnBackdrop={!busy} closeOnEsc={!busy} hideClose={stage.step === "saving"}>
      {stage.step === "choose" ? (
        <div className="space-y-3">
          <p className="text-ink-2">
            {pick(
              "Anki'de Dosya → Dışa aktar ile bir deste paketi (.apkg) veya metin dosyası kaydet, sonra burada seç. Dosya bu cihazdan çıkmaz.",
              "In Anki, use File → Export to save a deck package (.apkg) or a text file, then choose it here. The file does not leave this device.",
            )}
          </p>
          <label htmlFor={fileId} className="block text-sm font-medium text-ink">{pick("Anki dosyası", "Anki file")}</label>
          <input
            id={fileId}
            type="file"
            accept=".apkg,.colpkg,.txt,.csv,.tsv"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void read(file);
            }}
            className="block w-full rounded-xl border border-rule-strong bg-paper p-2 text-sm text-ink-2 focus-visible:outline-2 focus-visible:outline-accent"
          />
          {stage.error ? <p role="alert" className="text-sm text-err">{stage.error}</p> : null}
        </div>
      ) : null}

      {stage.step === "reading" ? (
        <p role="status" className="flex items-center gap-2 text-ink-2">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {pick("Dosya okunuyor…", "Reading the file…")}
        </p>
      ) : null}

      {stage.step === "select" && !stage.data.cards.length ? (
        <p className="text-ink-2">
          {pick("Bu dosyada alınabilecek kart yok. Anki'de başka bir deste dışa aktarıp tekrar dene.", "There are no cards that can be imported from this file. Export another deck from Anki and try again.")}
        </p>
      ) : null}

      {stage.step === "select" && stage.data.cards.length ? (
        <div className="space-y-4">
          <fieldset>
            <legend className="mb-2 text-sm font-semibold text-ink">{pick("Desteler", "Decks")}</legend>
            <ul className="max-h-56 space-y-1 overflow-auto rounded-xl border border-rule bg-paper-2 p-2">
              {[...decks].map(([deck, count]) => (
                <li key={deck}>
                  <label className="flex min-h-9 items-center gap-2.5 rounded-lg px-2 hover:bg-paper-3">
                    <input
                      type="checkbox"
                      className={CHECKBOX}
                      checked={!excluded.has(deck)}
                      onChange={() => setExcluded((current) => {
                        const next = new Set(current);
                        if (!next.delete(deck)) next.add(deck);
                        return next;
                      })}
                    />
                    <span className="min-w-0 flex-1 break-words">{ankiDeckName(deck)}</span>
                    <span className="shrink-0 text-xs tabular-nums text-ink-3">{cards(count)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
          {stage.data.hasProgress ? (
            <label className="flex items-start gap-2.5">
              <input type="checkbox" className={`${CHECKBOX} mt-0.5`} checked={keepProgress} onChange={(event) => setKeepProgress(event.target.checked)} />
              <span>
                <span className="block font-medium">{pick("İlerlememi de al", "Keep my progress")}</span>
                <span className="block text-xs text-ink-3">{pick("Tekrar aralıkları ve sıradaki tekrar günleri Anki'deki gibi kalır. Kapalıysa tüm kartlar yeni başlar.", "Review intervals and next review days stay as in Anki. When off, every card starts as new.")}</span>
              </span>
            </label>
          ) : null}
          {suspended > 0 ? (
            <label className="flex items-start gap-2.5">
              <input type="checkbox" className={`${CHECKBOX} mt-0.5`} checked={withSuspended} onChange={(event) => setWithSuspended(event.target.checked)} />
              <span>
                <span className="block font-medium">{pick(`Askıya alınmış ${suspended} kartı da al`, `Also import ${cards(suspended)} marked suspended`)}</span>
                <span className="block text-xs text-ink-3">{pick("Burada askıya alma yok; alınırlarsa tekrara girerler.", "There is no suspending here; if imported they will be reviewed.")}</span>
              </span>
            </label>
          ) : null}
          {stage.data.mediaCards > 0 ? (
            <p className="text-xs text-ink-3">
              {pick(`Dosyadaki ${stage.data.mediaCards} kartta görsel veya ses var. Kartlar bunları gösteremez; yerlerinde [görsel: …] gibi bir not kalır.`, `${cards(stage.data.mediaCards)} in the file have pictures or sounds. Cards cannot show them; a note such as [image: …] stays in their place.`)}
            </p>
          ) : null}
          {fresh > 0 ? (
            <p className="rounded-xl border border-accent-soft bg-accent-wash p-3 text-sm text-ink">
              {pick(
                `${fresh} yeni kart eklenecek. Günlük sınırın ${dailyNew} yeni kart${dailyNew > 0 ? `; hepsini görmen en az ${Math.ceil(fresh / dailyNew)} gün sürer.` : "; yeni kartlar sıraya girmez."}`,
                `${fresh === 1 ? "1 new card" : `${fresh} new cards`} will be added. Your limit is ${dailyNew} new cards a day${dailyNew > 0 ? `, so seeing them all takes at least ${Math.ceil(fresh / dailyNew)} days.` : ", so new cards will not be queued."}`,
              )}
            </p>
          ) : null}
          {stage.error ? <p role="alert" className="text-sm text-err">{stage.error}</p> : null}
        </div>
      ) : null}

      {stage.step === "saving" ? (
        <div role="status" className="space-y-2">
          <p className="text-ink-2">{pick(`Kaydediliyor: ${stage.saved} / ${stage.total}`, `Saving: ${stage.saved} / ${stage.total}`)}</p>
          <progress className="study-progress" max={stage.total} value={stage.saved} aria-label={pick("Kaydetme ilerlemesi", "Saving progress")} />
        </div>
      ) : null}

      {stage.step === "done" ? (
        <div className="space-y-3">
          <p role="status" className="flex items-center gap-2 font-serif text-xl">
            <CheckCircle2 className="size-5 text-accent" aria-hidden />
            {pick(`${stage.result.imported} kart alındı`, `${cards(stage.result.imported)} imported`)}
          </p>
          <ul className="space-y-1 text-sm text-ink-3">
            {skippedLines(stage).map((line) => <li key={line}>{line}</li>)}
          </ul>
        </div>
      ) : null}
    </Modal>
  );
}
