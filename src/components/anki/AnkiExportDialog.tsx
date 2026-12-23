"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { saveExport } from "@/lib/anki/save";
import type { DeckRecord, FlashcardRecord } from "@/lib/db/types";

export type AnkiExportDialogProps = {
  workspaceName: string;
  cards: FlashcardRecord[];
  decks: DeckRecord[];
  initialDeckId?: string;
  onClose: () => void;
};

const CHOICE = "flex items-start gap-2.5";
const CONTROL = "mt-0.5 size-4 shrink-0 accent-[var(--color-accent)] focus-visible:outline-2 focus-visible:outline-accent";

const fileName = (name: string): string =>
  name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "").trim().slice(0, 80) || "anki";

export function AnkiExportDialog({ workspaceName, cards, decks, initialDeckId = "", onClose }: AnkiExportDialogProps) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const scopeId = useId();
  const [deckId, setDeckId] = useState(initialDeckId);
  const [format, setFormat] = useState<"apkg" | "txt">("apkg");
  const [progress, setProgress] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const chosen = deckId ? cards.filter((card) => card.deckId === deckId) : cards;
  const hasProgress = chosen.some((card) => card.reviewCount > 0);
  const names = new Map(decks.map((deck) => [deck.id, deck.name]));
  const count = chosen.length === 1 ? "1 card" : `${chosen.length} cards`;

  const run = async (): Promise<void> => {
    setBusy(true);
    setError("");
    try {
      // Loaded on demand: the database and Markdown engines are large.
      const { buildApkg, buildAnkiTextFile } = await import("@/lib/anki/export");
      const input = {
        cards: chosen,
        deckName: (card: FlashcardRecord) => (card.deckId && names.get(card.deckId)) || workspaceName,
        includeProgress: format === "apkg" && progress && hasProgress,
      };
      const data = format === "apkg" ? await buildApkg(input) : await buildAnkiTextFile(input);
      const outcome = await saveExport(data, `${fileName((deckId && names.get(deckId)) || workspaceName)}.${format}`);
      if (outcome === "cancelled") {
        setBusy(false);
        return;
      }
      toast({
        variant: "success",
        title: pick("Anki dosyası hazır", "Anki file ready"),
        description: outcome === "saved"
          ? pick("Seçtiğin konuma kaydedildi. Anki'de Dosya → İçe aktar ile aç.", "Saved where you chose. Open it in Anki with File → Import.")
          : pick("İndirme başlatıldı. İndirme klasöründeki dosyayı Anki'de Dosya → İçe aktar ile aç.", "Download started. Open the file from your downloads in Anki with File → Import."),
      });
      onClose();
    } catch (cause) {
      // Desktop commands reject with a plain string.
      setError(cause instanceof Error ? cause.message : String(cause));
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={pick("Anki'ye aktar", "Export to Anki")} closeOnBackdrop={!busy} closeOnEsc={!busy}
      footer={chosen.length ? (
        <Button variant="primary" loading={busy} disabled={busy} onClick={() => void run()}>
          {pick(`${chosen.length} kartı aktar`, `Export ${count}`)}
        </Button>
      ) : null}
    >
      <div className="space-y-4">
        <div className="space-y-2">
          <label htmlFor={scopeId} className="block text-sm font-medium">{pick("Hangi kartlar?", "Which cards?")}</label>
          <select id={scopeId} value={deckId} onChange={(event) => setDeckId(event.target.value)} className="min-h-11 w-full rounded-xl border border-rule-strong bg-paper px-3 focus-visible:outline-2 focus-visible:outline-accent">
            <option value="">{pick("Tüm kartlar", "All cards")}</option>
            {decks.map((deck) => <option key={deck.id} value={deck.id}>{deck.name}</option>)}
          </select>
        </div>
        <fieldset className="space-y-2">
          <legend className="mb-2 text-sm font-medium">{pick("Dosya türü", "File type")}</legend>
          <label className={CHOICE}>
            <input type="radio" className={CONTROL} name="anki-format" checked={format === "apkg"} onChange={() => setFormat("apkg")} />
            <span>
              <span className="block">{pick("Anki paketi (.apkg)", "Anki package (.apkg)")}</span>
              <span className="block text-xs text-ink-3">{pick("Önerilen. Yeniden aktarırsan Anki kartları çoğaltmaz, günceller.", "Recommended. Exporting again updates the cards in Anki instead of copying them.")}</span>
            </span>
          </label>
          <label className={CHOICE}>
            <input type="radio" className={CONTROL} name="anki-format" checked={format === "txt"} onChange={() => setFormat("txt")} />
            <span>
              <span className="block">{pick("Metin dosyası (.txt)", "Text file (.txt)")}</span>
              <span className="block text-xs text-ink-3">{pick("Okunabilir bir liste; tekrar ilerlemesi taşınmaz.", "A readable list; review progress is not included.")}</span>
            </span>
          </label>
        </fieldset>
        {format === "apkg" && hasProgress ? (
          <label className={CHOICE}>
            <input type="checkbox" className={CONTROL} checked={progress} onChange={(event) => setProgress(event.target.checked)} />
            <span>{pick("Tekrar ilerlememi de ekle", "Include my review progress")}</span>
          </label>
        ) : null}
        {!chosen.length ? <p className="text-sm text-ink-3">{pick("Burada aktarılacak kart yok. Önce kart oluştur veya başka bir deste seç.", "There are no cards to export here. Create a card first or choose another deck.")}</p> : null}
        {error ? <p role="alert" className="text-sm text-err">{pick("Dosya kaydedilemedi.", "The file could not be saved.")} {error}</p> : null}
      </div>
    </Modal>
  );
}
