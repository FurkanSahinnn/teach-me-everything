"use client";

import { ArrowUpRight, CalendarDays, Trash2 } from "lucide-react";
import { useLocale } from "next-intl";
import Link from "next/link";
import { useState } from "react";
import { ConfirmDeleteModal } from "@/components/ui/ConfirmDeleteModal";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useRoadmapProgress } from "@/lib/db/hooks";
import { deleteRoadmap } from "@/lib/db/roadmaps";
import type { RoadmapRecord } from "@/lib/roadmap/types";

type Props = {
  workspaceId: string;
  roadmap: RoadmapRecord;
};

export function RoadmapCard({ workspaceId, roadmap }: Props) {
  const pick = useLocalePick();
  const locale = useLocale();
  const progress = useRoadmapProgress(roadmap.id) ?? { total: 0, done: 0 };
  const [confirmOpen, setConfirmOpen] = useState(false);
  const { toast } = useToast();
  const { total, done } = progress;
  const title = pick(roadmap.title, roadmap.titleEn ?? roadmap.title);
  const timeframe = { daily: pick("Günlük", "Daily"), weekly: pick("Haftalık", "Weekly"), monthly: pick("Aylık", "Monthly") };
  return (
    <article className="min-w-0 rounded-2xl border border-rule bg-paper-2 p-4 sm:p-5">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-paper px-2 py-1 text-xs font-medium text-ink-3">
            <CalendarDays className="size-3.5" aria-hidden />
            {timeframe[roadmap.timeframe]}
          </span>
          <h3 className="mt-2 font-serif text-xl leading-snug tracking-tight text-ink [overflow-wrap:anywhere]">
            <Link className="inline-flex items-baseline gap-1.5 rounded hover:text-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent" href={`/w/${workspaceId}/roadmap/${roadmap.id}`}>
              {title}<ArrowUpRight className="size-4 shrink-0 self-center text-accent-ink" aria-hidden />
            </Link>
          </h3>
          {roadmap.topic !== title ? <p className="mt-1 line-clamp-2 text-sm text-ink-3 [overflow-wrap:anywhere]">{roadmap.topic}</p> : null}
        </div>
        <button
          type="button"
          onClick={() => setConfirmOpen(true)}
          aria-label={pick(`${title} yol haritasını sil`, `Delete ${title}`)}
          className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-3 hover:bg-paper-3 hover:text-err focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      <div className="mt-4 border-t border-rule pt-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-ink-3">
          <span className="font-medium tabular-nums">{pick(`${done} / ${total} adım tamamlandı`, `${done} / ${total} steps complete`)}</span>
          <time dateTime={new Date(roadmap.createdAt).toISOString()}>
            {new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(roadmap.createdAt)}
          </time>
        </div>
        <progress className="study-progress" max={total || 1} value={done} aria-label={pick("Yol haritası ilerlemesi", "Roadmap progress")} />
      </div>
      <ConfirmDeleteModal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={pick("Yol haritasını sil", "Delete roadmap")}
        description={pick(
          `“${title}” ve çalışma adımları kalıcı olarak silinecek.`,
          `“${title}” and its study steps will be permanently deleted.`,
        )}
        cascade={[
          { label: pick("Adım", "Steps"), count: total },
        ]}
        confirmText={title}
        confirmInputLabel={
          <>
            {pick(
              "Onaylamak için yol haritasının adını yaz. ",
              "To confirm, type the roadmap name: ",
            )}
            <code className="font-mono text-[12.5px] text-err">
              {title}
            </code>
          </>
        }
        confirmButtonLabel={pick("Kalıcı olarak sil", "Delete permanently")}
        cancelButtonLabel={pick("İptal", "Cancel")}
        onConfirm={async () => {
          await deleteRoadmap(roadmap.id);
          toast({
            variant: "info",
            title: pick("Yol haritası silindi", "Roadmap deleted"),
          });
          setConfirmOpen(false);
        }}
      />
    </article>
  );
}
