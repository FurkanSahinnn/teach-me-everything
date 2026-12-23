"use client";

import { Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { WorkspaceRecord } from "@/lib/db/types";
import type { WorkspaceQueue } from "@/lib/review/today-queue";
import { WorkspaceBadge } from "./WorkspaceBadge";

export function TodayWorkspaceList({
  workspaces,
  queues,
  onStart,
}: {
  workspaces: WorkspaceRecord[];
  queues: WorkspaceQueue[];
  onStart: (queue: WorkspaceQueue, name: string) => void;
}) {
  const pick = useLocalePick();
  const byId = new Map(workspaces.map((workspace) => [workspace.id, workspace]));

  return (
    <ul className="divide-y divide-rule-soft overflow-hidden rounded-2xl border border-rule bg-paper-2">
      {queues.map((queue) => {
        const workspace = byId.get(queue.workspaceId);
        if (!workspace || queue.order.length === 0) return null;
        const name = pick(workspace.name, workspace.nameEn ?? workspace.name);
        return (
          <li key={workspace.id} className="flex flex-wrap items-center gap-3 px-4 py-3.5 sm:px-5">
            <WorkspaceBadge workspace={workspace} />
            <div className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">{name}</span>
              <span className="block text-xs text-ink-3">
                {pick(`${queue.dueCount} tekrar · ${queue.newCount} yeni`, `${queue.dueCount} due · ${queue.newCount} new`)}
              </span>
            </div>
            <Button size="sm" variant="ghost" className="shadow-none" onClick={() => onStart(queue, name)}
              aria-label={pick(`Yalnız bunu çalış: ${name}`, `Study only ${name}`)}>
              <Play className="size-3.5" aria-hidden /> {pick("Yalnız bunu çalış", "Only this one")}
            </Button>
          </li>
        );
      })}
    </ul>
  );
}
