"use client";

import { ShieldCheck } from "lucide-react";
import { useId, useMemo } from "react";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { SelectionSummary } from "@/lib/folder-study/budget";
import type { FolderMaterial, GatheredNote } from "@/lib/folder-study/types";
import { parent } from "@/lib/obsidian/markdown";
import { cn } from "@/lib/utils/cn";

type Props = {
  material: FolderMaterial;
  summary: SelectionSummary;
  deselected: ReadonlySet<string>;
  /** Check (include) or uncheck notes. */
  onToggle: (ids: string[], include: boolean) => void;
  limit: number;
  /** "Provider · model", or null when no chat model is set up. */
  providerLabel: string | null;
  /** Estimated USD, only when the pricing table knows the model. */
  costUsd: number | null;
  disabled: boolean;
};

/**
 * The approval screen's content: exactly which notes would be sent, how much
 * text that is, to whom, and what is left out and why.
 */
export function FolderNoteChecklist({
  material, summary, deselected, onToggle, limit, providerLabel, costUsd, disabled,
}: Props) {
  const pick = useLocalePick();
  const headingId = useId();
  const groups = useMemo(() => {
    const byDir = new Map<string, GatheredNote[]>();
    for (const n of material.notes) {
      const dir = parent(n.path);
      byDir.set(dir, [...(byDir.get(dir) ?? []), n]);
    }
    return [...byDir.entries()];
  }, [material.notes]);
  const n = summary.chosen.length;
  const fmt = (value: number) => value.toLocaleString(pick("tr-TR", "en-US"));

  return (
    <section aria-labelledby={headingId} className="rounded-xl border border-accent-soft bg-accent-wash px-4 py-3 text-[13px] leading-relaxed text-ink">
      <h3 id={headingId} className="flex items-center gap-2 font-semibold text-accent-ink">
        <ShieldCheck className="size-4" aria-hidden />
        {pick("Gönderilecekler", "What will be sent")}
      </h3>
      <p className="mt-1 font-semibold">
        {material.folderPath} · {pick(`${n} not`, `${n} note${n === 1 ? "" : "s"}`)} · {pick(
          `${summary.passages} bölüm`,
          `${summary.passages} passage${summary.passages === 1 ? "" : "s"}`,
        )} · ~{fmt(summary.tokens)} {pick("token", "tokens")}
      </p>
      <p className="mt-1">
        {providerLabel
          ? pick(`Alıcı: ${providerLabel}`, `Sent to: ${providerLabel}`)
          : pick("Ayarlardan bir model seç.", "Choose a model in Settings.")}
      </p>
      <p className="mt-1 text-ink-3">
        {pick(`Bu model için sınır: ~${fmt(limit)} token`, `Limit for this model: ~${fmt(limit)} tokens`)}
        {costUsd !== null ? pick(` · Tahmini maliyet: ~$${costUsd.toFixed(3)}`, ` · Estimated cost: ~$${costUsd.toFixed(3)}`) : null}
      </p>
      <p className="mt-1 text-ink-2">
        {pick(
          "Yalnızca işaretli notların metni gönderilir. Bu klasör dışındaki notlar, not özellikleri (YAML) ve ekler gönderilmez.",
          "Only the text of the checked notes is sent. Notes outside this folder, note properties (YAML) and attachments are not sent.",
        )}
      </p>
      {summary.overBudget ? (
        <p role="alert" className="mt-2 rounded-lg border border-err/30 bg-err/10 px-3 py-2 text-ink">
          {pick(
            `Seçim bu model için çok büyük: ~${fmt(summary.tokens)} / ${fmt(limit)} token. Not veya alt klasör çıkar ya da Ayarlar'dan daha geniş bağlamlı bir model seç. Hiçbir not kırpılmaz.`,
            `The selection is too large for this model: ~${fmt(summary.tokens)} of ${fmt(limit)} tokens. Uncheck notes or subfolders, or pick a model with a larger context in Settings. Nothing is cut off.`,
          )}
        </p>
      ) : null}

      <div className="mt-2 max-h-64 space-y-2 overflow-auto rounded-lg border border-rule bg-paper px-3 py-2">
        {groups.map(([dir, notes]) => {
          const eligible = notes.filter((note) => note.tokens <= limit);
          const allIn = eligible.length > 0 && eligible.every((note) => !deselected.has(note.id));
          const label = dir || material.folderName;
          return (
            <fieldset key={dir} disabled={disabled} className="min-w-0">
              <legend className="sr-only">{label}</legend>
              <label className="flex items-center gap-2 text-xs font-semibold text-ink-2">
                <input
                  type="checkbox"
                  checked={allIn}
                  disabled={eligible.length === 0}
                  onChange={(event) => onToggle(eligible.map((note) => note.id), event.target.checked)}
                  className="accent-accent"
                  aria-label={pick(`Tümü: ${label}`, `All in ${label}`)}
                />
                <span className="truncate">{label}</span>
              </label>
              <ul className="mt-1 space-y-0.5 pl-5">
                {notes.map((note) => {
                  const fits = note.tokens <= limit;
                  return (
                    <li key={note.id}>
                      <label className={cn("flex min-w-0 items-center gap-2 text-xs", fits ? "text-ink" : "text-ink-4")}>
                        <input
                          type="checkbox"
                          checked={fits && !deselected.has(note.id)}
                          disabled={!fits}
                          onChange={(event) => onToggle([note.id], event.target.checked)}
                          className="shrink-0 accent-accent"
                        />
                        <span className="min-w-0 flex-1 truncate">{note.path}</span>
                        <span className="shrink-0 font-mono text-[11px] text-ink-3">~{fmt(note.tokens)}</span>
                        {!fits ? (
                          <span className="shrink-0 text-[11px] text-err">
                            {pick("Bu model için tek başına çok büyük", "Too large for this model on its own")}
                          </span>
                        ) : null}
                      </label>
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          );
        })}
        {material.excluded.length > 0 ? (
          <div>
            <p className="text-xs font-semibold text-ink-2">{pick("Gönderilemeyen notlar", "Notes that cannot be sent")}</p>
            <ul className="mt-1 space-y-0.5 pl-5">
              {material.excluded.map((note) => (
                <li key={note.id} className="flex min-w-0 items-center gap-2 text-xs text-ink-4">
                  <span className="min-w-0 flex-1 truncate">{note.path}</span>
                  <span className="shrink-0 text-[11px]">
                    {note.reason === "missing"
                      ? pick("Kasada bulunamadı", "Not found in the vault")
                      : pick("Gönderilecek metin yok", "No text to send")}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
