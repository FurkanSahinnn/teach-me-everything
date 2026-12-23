"use client";

import { Archive } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { WorkspaceRecord } from "@/lib/db/types";
import { useWorkspaceArchive } from "./useWorkspaceArchive";

/** Slim banner on an archived workspace opened by link. */
export function ArchivedWorkspaceNotice({ workspace }: { workspace: WorkspaceRecord }) {
  const pick = useLocalePick();
  const { restore } = useWorkspaceArchive();
  if (workspace.archivedAt === null) return null;
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-2 rounded-lg border border-accent-soft bg-accent-wash px-4 py-2 text-[13px] text-accent-ink">
      <Archive className="size-4 shrink-0" aria-hidden />
      <span className="mr-auto">{pick("Bu çalışma alanı arşivde.", "This workspace is archived.")}</span>
      <Button size="sm" variant="ghost" className="shadow-none" onClick={() => void restore(workspace.id)}>
        {pick("Geri al", "Restore")}
      </Button>
    </div>
  );
}
