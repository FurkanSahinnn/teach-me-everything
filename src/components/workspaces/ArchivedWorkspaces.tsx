"use client";

import Link from "next/link";
import { ChevronDown, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { WorkspaceRecord } from "@/lib/db/types";
import { useWorkspaceArchive } from "./useWorkspaceArchive";

export function ArchivedWorkspaces({
  workspaces,
  onDelete,
}: {
  workspaces: WorkspaceRecord[];
  onDelete: (workspace: WorkspaceRecord) => void;
}) {
  const pick = useLocalePick();
  const { restore } = useWorkspaceArchive();
  if (!workspaces.length) return null;
  return (
    <details className="group mt-8 border-t border-rule pt-4">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-sm text-sm font-semibold text-ink-2 focus-visible:outline-2 focus-visible:outline-accent">
        <ChevronDown className="size-4 -rotate-90 transition-transform group-open:rotate-0" aria-hidden />
        {pick(`Arşivlenenler (${workspaces.length})`, `Archived (${workspaces.length})`)}
      </summary>
      <ul className="mt-3 divide-y divide-rule rounded-lg border border-rule bg-paper-2">
        {workspaces.map((workspace) => {
          const name = pick(workspace.name, workspace.nameEn ?? workspace.name);
          return (
            <li key={workspace.id} className="flex flex-wrap items-center gap-2 px-4 py-2">
              <Link href={`/w/${workspace.id}`} className="mr-auto min-w-0 truncate rounded-xs text-sm text-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent" title={name}>
                {name}
              </Link>
              <Button size="sm" variant="ghost" className="shadow-none" onClick={() => void restore(workspace.id)} aria-label={pick(`${name} alanını geri al`, `Restore ${name}`)}>
                <RotateCcw className="size-4" aria-hidden /> {pick("Geri al", "Restore")}
              </Button>
              <Button size="sm" variant="ghost" className="shadow-none hover:text-err" onClick={() => onDelete(workspace)} aria-label={pick(`${name} alanını sil`, `Delete ${name}`)}>
                <Trash2 className="size-4" aria-hidden /> {pick("Sil", "Delete")}
              </Button>
            </li>
          );
        })}
      </ul>
    </details>
  );
}
