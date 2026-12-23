"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { BookOpen, ClipboardCheck, SquareStack } from "lucide-react";
import { useLocalePick } from "@/i18n/IntlProvider";
import { hasChunks } from "@/lib/db/chunks";
import { getSource } from "@/lib/db/sources";
import { cn } from "@/lib/utils/cn";

const LINK =
  "inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-accent-soft bg-accent-wash px-2.5 text-xs font-semibold text-accent-ink hover:border-accent focus-visible:outline-2 focus-visible:outline-accent";

type SourceNextStepsProps = {
  workspaceId: string;
  sourceId: string;
  /** Tells the links apart when several sources are listed together. */
  title?: string | undefined;
  onNavigate?: () => void;
  className?: string;
};

/** What a student can do with a source that was just added. Renders nothing
 *  until the source can actually be read. */
export function SourceNextSteps({ workspaceId, sourceId, title, onNavigate, className }: SourceNextStepsProps) {
  const pick = useLocalePick();
  const state = useLiveQuery(async () => {
    const source = await getSource(sourceId);
    if (source?.ingestStatus !== "ready") return null;
    // A scanned file can be "ready" with no text, so nothing to make cards from.
    return { hasText: await hasChunks(sourceId) };
  }, [sourceId]);
  if (!state) return null;

  const base = `/w/${workspaceId}`;
  const steps = [
    { href: `${base}/read/${sourceId}`, label: pick("Oku", "Read"), icon: BookOpen },
    ...(state.hasText
      ? [
          { href: `${base}/cards?generate=${sourceId}`, label: pick("Kart üret", "Make cards"), icon: SquareStack },
          { href: `${base}/quiz?source=${sourceId}`, label: pick("Quiz çöz", "Take a quiz"), icon: ClipboardCheck },
        ]
      : []),
  ];
  return (
    <span className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {steps.map(({ href, label, icon: Icon }) => (
        <Link
          key={href}
          href={href}
          className={LINK}
          {...(title ? { "aria-label": `${label} · ${title}` } : {})}
          {...(onNavigate ? { onClick: onNavigate } : {})}
          // A list row around the links may treat Enter as "select".
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Icon className="size-3.5" aria-hidden />
          {label}
        </Link>
      ))}
    </span>
  );
}
