"use client";

import { workspaceBadgeStyle } from "@/lib/utils/workspace-colors";

// Phase 8 follow-up — extracted from dashboard/page.tsx so the workspaces
// listing page (`/workspaces`) can reuse the same card visual and
// delete-confirm flow. No behavior change vs the previous inline version.

import Link from "next/link";
import { Archive } from "lucide-react";
import { Edit3, Trash2, SquareStack, FileText, Highlighter } from "@/components/icons";
import { useTranslations } from "next-intl";
import { ConfirmDeleteModal } from "@/components/ui/ConfirmDeleteModal";
import { useLocalePick } from "@/i18n/IntlProvider";
import {
  useHighlightCount,
  useSourceCount,
} from "@/lib/db/hooks";
import { deleteWorkspace } from "@/lib/db/workspaces";
import type { WorkspaceRecord } from "@/lib/db/types";
import { useTodayReview } from "@/lib/review/use-today-review";
import { useWorkspaceArchive } from "./useWorkspaceArchive";

export function WorkspaceCard({
  workspace,
  onEdit,
  onDelete,
}: {
  workspace: WorkspaceRecord;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const pick = useLocalePick();
  const t = useTranslations("dashboard");
  const { archive } = useWorkspaceArchive();
  const sourceCount = useSourceCount(workspace.id) ?? 0;
  const highlightCount = useHighlightCount(workspace.id) ?? 0;
  // The number a review session would offer; read once and shared by all cards.
  const review = useTodayReview();
  const dueCount = review.status === "ready"
    ? review.queue.workspaces.find((entry) => entry.workspaceId === workspace.id)?.order.length ?? 0
    : 0;
  const updated = new Date(workspace.updatedAt);
  const updatedLabel = updated.toLocaleDateString(pick("tr-TR", "en-US"), {
    day: "numeric",
    month: "short",
  });

  const name = pick(workspace.name, workspace.nameEn ?? workspace.name);
  const goal = pick(workspace.goal ?? "", workspace.goalEn ?? workspace.goal ?? "");
  return (
    <article className="group relative flex min-w-0 flex-col rounded-lg border border-rule bg-paper-2 p-4 transition-colors hover:border-rule-strong hover:bg-paper-3/70">
      <div className="mb-3 flex items-center gap-1">
        <div aria-hidden className="relative mr-auto grid h-11 w-9 place-items-center overflow-hidden rounded-r-xs rounded-l-sm border border-black/10 pl-1 text-[11px] font-bold shadow-[var(--shadow-soft)]"
          style={workspaceBadgeStyle(workspace.color)}>
          <span className="absolute inset-y-0 left-1 w-px bg-white/30" />
          <span className="absolute inset-x-1 bottom-0.5 h-0.5 rounded-full bg-white/60" />
          {workspace.initials}
        </div>
        <button type="button" onClick={onEdit} aria-label={pick(`${name} alanını düzenle`, `Edit ${name}`)}
          title={pick("Düzenle", "Edit")} className="relative z-10 grid size-8 place-items-center rounded-sm text-ink-3 hover:bg-paper hover:text-ink">
          <Edit3 className="size-4" aria-hidden />
        </button>
        <button type="button" onClick={() => void archive(workspace.id)} aria-label={pick(`${name} alanını arşivle`, `Archive ${name}`)}
          title={pick("Arşivle", "Archive")} className="relative z-10 grid size-8 place-items-center rounded-sm text-ink-3 hover:bg-paper hover:text-ink">
          <Archive className="size-4" aria-hidden />
        </button>
        <button type="button" onClick={onDelete} aria-label={pick(`${name} alanını sil`, `Delete ${name}`)}
          title={pick("Sil", "Delete")} className="relative z-10 grid size-8 place-items-center rounded-sm text-ink-3 hover:bg-err/10 hover:text-err">
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>
      <h3 className="text-base font-semibold leading-tight tracking-tight text-ink">
        <Link href={`/w/${workspace.id}`} className="block truncate after:absolute after:inset-0 after:rounded-lg focus-visible:after:ring-2 focus-visible:after:ring-accent" title={name}>
          {name}
        </Link>
      </h3>
      <p className="mt-1.5 mb-4 line-clamp-2 text-[13px] leading-5 text-ink-3 [overflow-wrap:anywhere]">
        {goal || pick(`Son güncelleme · ${updatedLabel}`, `Updated · ${updatedLabel}`)}
      </p>
      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-rule pt-3 text-xs tabular-nums text-ink-3">
        <span className="inline-flex items-center gap-1.5">
          <FileText className="size-3.5" aria-hidden />{sourceCount} {pick(t("kaynak"), sourceCount === 1 ? "source" : "sources")}
        </span>
        <span className="inline-flex items-center gap-1.5" title={pick("Alıntılar", "Highlights")}>
          <Highlighter className="size-3.5" aria-hidden />{highlightCount}
          <span className="sr-only">{pick("alıntı", "highlights")}</span>
        </span>
        {dueCount > 0 ? (
          <Link href={`/w/${workspace.id}/cards`} className="relative z-10 ml-auto inline-flex items-center gap-1.5 rounded-xs bg-accent-wash px-2 py-1 font-medium text-accent-ink hover:underline">
            <SquareStack className="size-3.5" aria-hidden />{dueCount} {pick("kart", "due")}
          </Link>
        ) : goal ? <span className="ml-auto">{updatedLabel}</span> : null}
      </div>
    </article>
  );
}

export function DeleteWorkspaceDialog({
  workspace,
  onClose,
  onDeleted,
  onError,
}: {
  workspace: WorkspaceRecord;
  onClose: () => void;
  onDeleted: () => void;
  onError: (message: string) => void;
}) {
  const pick = useLocalePick();
  const sourceCount = useSourceCount(workspace.id) ?? 0;
  const highlightCount = useHighlightCount(workspace.id) ?? 0;
  const cascade = [
    {
      label: pick("kaynak silinecek", "sources"),
      count: sourceCount,
    },
    {
      label: pick("alıntı silinecek", "highlights"),
      count: highlightCount,
    },
  ];

  async function handleConfirm(): Promise<void> {
    try {
      await deleteWorkspace(workspace.id);
      onDeleted();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }

  const wsLabel = pick(workspace.name, workspace.nameEn ?? workspace.name);

  return (
    <ConfirmDeleteModal
      open
      onClose={onClose}
      onConfirm={handleConfirm}
      title={pick("Çalışma alanını sil", "Delete workspace")}
      description={pick(
        `"${wsLabel}" tamamen silinecek. Bu işlem geri alınamaz.`,
        `"${wsLabel}" will be permanently removed. This cannot be undone.`,
      )}
      cascade={cascade}
      confirmText={workspace.name}
      confirmInputLabel={
        <>
          {pick(
            "Onaylamak için çalışma alanının adını yaz ",
            "To confirm, type the workspace name: ",
          )}
          <code className="font-mono text-[12.5px] text-err">
            {workspace.name}
          </code>
        </>
      }
      confirmButtonLabel={pick("Kalıcı olarak sil", "Delete permanently")}
      cancelButtonLabel={pick("İptal", "Cancel")}
    />
  );
}
