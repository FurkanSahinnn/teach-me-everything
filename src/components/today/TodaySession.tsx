"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useRef } from "react";
import { FlashcardStudySession } from "@/components/flashcards/FlashcardStudySession";
import { useLocalePick } from "@/i18n/IntlProvider";
import { db } from "@/lib/db/schema";
import type { FlashcardRecord, WorkspaceRecord } from "@/lib/db/types";
import { SECONDARY_LINK } from "./link-styles";
import { WorkspaceBadge } from "./WorkspaceBadge";

export type StartedSession = {
  queue: string[];
  title: string;
  /** As they were at the start; the queued ones are then kept up to date. */
  cards: FlashcardRecord[];
  workspaces: WorkspaceRecord[];
};

export function TodaySession({ session, onExit }: { session: StartedSession; onExit: () => void }) {
  const pick = useLocalePick();
  const root = useRef<HTMLDivElement>(null);
  // Only the queued cards, so a rating does not reread the whole library.
  const live = useLiveQuery(async () => {
    try {
      return { cards: (await db.flashcards.bulkGet(session.queue)).filter((card) => card !== undefined) };
    } catch (error) {
      return { error: String(error) };
    }
  }, [session]);

  // The start button is gone, so keyboard and screen reader users continue from the heading.
  useEffect(() => {
    const heading = root.current?.querySelector("h1");
    if (!heading) return;
    heading.tabIndex = -1;
    heading.focus();
  }, []);

  return (
    <div ref={root}>
      {live && "error" in live ? (
        <p role="alert" className="mb-4 text-sm text-err">
          {pick("Kartlar güncellenemedi. Sayfayı yenile.", "Couldn’t refresh your cards. Reload the page.")} {live.error}
        </p>
      ) : null}
      <FlashcardStudySession
        queue={session.queue}
        cards={live && "cards" in live ? live.cards : session.cards}
        title={session.title}
        onExit={onExit}
        exitLabel={pick("Bugüne dön", "Back to today")}
        cardContext={(card) => {
          const workspace = session.workspaces.find((entry) => entry.id === card.workspaceId);
          return workspace ? (
            <div data-testid="card-workspace" className="flex items-center gap-2.5">
              <WorkspaceBadge workspace={workspace} />
              <Link href={`/w/${workspace.id}/cards`} className="min-w-0 truncate text-sm font-semibold text-ink-2 hover:underline">
                {pick(workspace.name, workspace.nameEn ?? workspace.name)}
              </Link>
            </div>
          ) : null;
        }}
        doneActions={<Link href="/dashboard" className={SECONDARY_LINK}>{pick("Ana sayfa", "Home")}</Link>}
      />
    </div>
  );
}
