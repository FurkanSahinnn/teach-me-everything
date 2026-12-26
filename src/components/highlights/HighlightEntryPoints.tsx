"use client";

import { Highlighter } from "lucide-react";
import { useState } from "react";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useHighlightCount } from "@/lib/db/hooks";
import { HighlightsModal } from "./HighlightsModal";

/** Reader toolbar button for the open source's highlights. */
export function ReaderHighlightsButton({ workspaceId, sourceId, count, onJump }: {
  workspaceId: string;
  sourceId: string;
  count: number;
  onJump: (chunkId: string) => void;
}) {
  const pick = useLocalePick();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-rule bg-paper px-2.5 py-1.5 text-[12px] text-ink-2 transition-colors hover:bg-paper-2 hover:text-ink"
      >
        <Highlighter className="h-3.5 w-3.5" aria-hidden />
        <span className="font-mono text-[10.5px] uppercase tracking-[0.08em]">
          {pick("Vurgular", "Highlights")}{count > 0 ? ` · ${count}` : ""}
        </span>
      </button>
      {open ? (
        <HighlightsModal workspaceId={workspaceId} sourceId={sourceId} onJump={onJump} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

/** The highlight counter on the workspace overview; opens the highlights behind the number. */
export function WorkspaceHighlightsStat({ workspaceId }: { workspaceId: string }) {
  const pick = useLocalePick();
  const count = useHighlightCount(workspaceId) ?? 0;
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        title={pick("Vurguları göster", "Show highlights")}
        className="grid justify-items-center rounded-sm px-2 py-1 transition-colors hover:bg-paper-2 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <Highlighter className="mb-2 h-3.5 w-3.5 text-accent" aria-hidden />
        <span className="text-lg font-semibold tabular-nums text-ink">{count}</span>
        <span className="mt-0.5 truncate text-xs text-ink-3 underline decoration-rule-strong underline-offset-4">{pick("vurgu", "highlights")}</span>
      </button>
      {open ? <HighlightsModal workspaceId={workspaceId} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
