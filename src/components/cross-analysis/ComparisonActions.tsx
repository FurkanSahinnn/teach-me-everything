"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { ConfirmModal } from "@/components/ui/ConfirmModal";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { CrossAnalysisRecord } from "@/lib/cross-analysis/types";
import { deleteCrossAnalysis, updateCrossAnalysis } from "@/lib/db/cross-analyses";

const ICON_BUTTON = "grid size-8 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-paper-3 focus-visible:outline-2 focus-visible:outline-accent";

export function ComparisonActions({ comparison, onDeleted }: { comparison: CrossAnalysisRecord; onDeleted?: () => void }) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const [draftTitle, setDraftTitle] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const failed = (title: string, err: unknown): void => {
    toast({ variant: "warn", title, ...(err instanceof Error && err.message ? { description: err.message } : {}) });
  };

  async function save(): Promise<void> {
    const title = draftTitle?.trim();
    if (!title) return;
    try {
      await updateCrossAnalysis(comparison.id, { title });
      setDraftTitle(null);
    } catch (err) {
      failed(pick("Ad değiştirilemedi", "Could not rename"), err);
    }
  }

  return (
    <div className="flex shrink-0 gap-1">
      <button type="button" className={`${ICON_BUTTON} hover:text-ink`} onClick={() => setDraftTitle(comparison.title)}
        aria-label={pick(`${comparison.title} adını değiştir`, `Rename ${comparison.title}`)}>
        <Pencil className="size-4" aria-hidden />
      </button>
      <button type="button" className={`${ICON_BUTTON} hover:text-err`} onClick={() => setConfirmOpen(true)}
        aria-label={pick(`${comparison.title} karşılaştırmasını sil`, `Delete ${comparison.title}`)}>
        <Trash2 className="size-4" aria-hidden />
      </button>
      <Modal open={draftTitle !== null} onClose={() => setDraftTitle(null)} size="sm" title={pick("Adı değiştir", "Rename comparison")}>
        <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); void save(); }}>
          <label className="block space-y-1.5 text-sm font-semibold text-ink">
            <span>{pick("Karşılaştırma adı", "Comparison name")}</span>
            <input value={draftTitle ?? ""} onChange={(event) => setDraftTitle(event.target.value)} maxLength={200}
              className="block min-h-10 w-full rounded-xl border border-rule-strong bg-paper-2 px-2.5 text-sm font-normal text-ink focus-visible:outline-2 focus-visible:outline-accent" />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraftTitle(null)}>{pick("Vazgeç", "Cancel")}</Button>
            <Button type="submit" size="sm" disabled={!draftTitle?.trim()}>{pick("Kaydet", "Save")}</Button>
          </div>
        </form>
      </Modal>
      <ConfirmModal open={confirmOpen} onClose={() => setConfirmOpen(false)}
        title={pick("Karşılaştırmayı sil", "Delete comparison")}
        description={pick(`“${comparison.title}” kalıcı olarak silinecek. Makale analizleri silinmez.`, `“${comparison.title}” will be permanently deleted. The paper analyses stay.`)}
        confirmLabel={pick("Sil", "Delete")}
        cancelLabel={pick("Vazgeç", "Cancel")}
        onConfirm={async () => {
          try {
            await deleteCrossAnalysis(comparison.id);
            onDeleted?.();
          } catch (err) {
            failed(pick("Silinemedi", "Could not delete"), err);
          }
        }} />
    </div>
  );
}
