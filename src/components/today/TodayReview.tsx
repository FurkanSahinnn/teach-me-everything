"use client";

import Link from "next/link";
import { Check, Play } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useArchivedWorkspaces } from "@/lib/db/hooks";
import { useTodayReview } from "@/lib/review/use-today-review";
import { PRIMARY_LINK, SECONDARY_LINK } from "./link-styles";
import { AllArchived } from "./AllArchived";
import { TodaySession, type StartedSession } from "./TodaySession";
import { TodayWorkspaceList } from "./TodayWorkspaceList";

/** `children` sits under the heading and is hidden while a session runs. */
export function TodayReview({ children }: { children?: ReactNode }) {
  const pick = useLocalePick();
  // The queue is fixed when a session starts, so live updates cannot add or return cards.
  const [session, setSession] = useState<StartedSession | null>(null);
  const review = useTodayReview({ paused: session !== null });
  const archived = useArchivedWorkspaces();

  if (session) return <TodaySession session={session} onExit={() => setSession(null)} />;
  if (review.status === "loading") return <Skeleton variant="rect" height={250} />;
  if (review.status === "error") {
    return (
      <div role="alert" className="rounded-2xl border border-rule bg-paper-2 px-6 py-10 text-center text-sm text-ink-2">
        <p className="font-semibold text-ink">{pick("Kartların yüklenemedi. Sayfayı yenile.", "Couldn’t load your cards. Reload the page.")}</p>
        <p className="mt-2 text-ink-3">{review.message}</p>
      </div>
    );
  }

  const { queue, cards, workspaces } = review;
  function start(ids: string[], title: string): void {
    const byId = new Map(cards.map((card) => [card.id, card]));
    setSession({ queue: ids, title, workspaces, cards: ids.flatMap((id) => byId.get(id) ?? []) });
  }
  const activeIds = new Set(workspaces.map((workspace) => workspace.id));
  const firstWorkspace = workspaces[0];

  return (
    <>
      <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="page-title">{pick("Bugün", "Today")}</h1>
          <p className="mt-2 text-sm text-ink-3">
            {queue.order.length > 0
              ? pick(`Seni bekleyen: ${queue.dueCount} tekrar · ${queue.newCount} yeni.`,
                `Waiting for you: ${queue.dueCount} due · ${queue.newCount} new.`)
              : pick("Tüm çalışma alanlarındaki kartların burada toplanır.", "Cards from all your workspaces gather here.")}
          </p>
        </div>
        {queue.order.length > 0 ? (
          <Button variant="accent" size="lg" onClick={() => start(queue.order, pick("Bugünkü tekrar", "Today’s review"))}>
            <Play className="size-4" aria-hidden /> {pick("Bugün başla", "Start today")}
          </Button>
        ) : null}
      </header>
      {children}

      {queue.order.length > 0 ? (
        <TodayWorkspaceList workspaces={workspaces} queues={queue.workspaces}
          onStart={(entry, name) => start(entry.order, name)} />
      ) : !firstWorkspace && !archived ? (
        <Skeleton variant="rect" height={200} />
      ) : !firstWorkspace && archived?.length ? (
        <AllArchived />
      ) : !firstWorkspace ? (
        <EmptyState title={pick("Henüz çalışma alanın yok", "You have no workspace yet")}
          text={pick("Bir çalışma alanı oluştur, sonra kartlarını ekle.", "Create a workspace, then add your cards.")}>
          <Link href="/dashboard?new=workspace" className={PRIMARY_LINK}>{pick("Çalışma alanı oluştur", "Create a workspace")}</Link>
        </EmptyState>
      ) : !cards.some((card) => activeIds.has(card.workspaceId)) ? (
        <EmptyState title={pick("Henüz kartın yok", "You have no cards yet")}
          text={pick("İlk kartlarını bir çalışma alanında oluştur.", "Create your first cards in a workspace.")}>
          <Link href={`/w/${firstWorkspace.id}/cards`} className={PRIMARY_LINK}>{pick("Kart ekle", "Add cards")}</Link>
        </EmptyState>
      ) : (
        <EmptyState title={pick("Bugünlük tamam", "All done for today")}
          text={queue.limited > 0
            ? pick("Bugünkü çalışma sınırına ulaştın. Kalan kartlar yarın sıraya girecek.", "You’ve reached today’s study limit. The rest will be ready tomorrow.")
            : pick("Şu anda sırada kart yok. Sonra yine uğra.", "Nothing is waiting right now. Check back later.")}>
          <Link href="/dashboard" className={SECONDARY_LINK}>{pick("Ana sayfa", "Home")}</Link>
        </EmptyState>
      )}
    </>
  );
}

function EmptyState({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <section className="rounded-3xl border border-rule bg-paper-2 px-6 py-12 text-center">
      <span className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl border border-accent-soft bg-accent-wash text-accent-ink">
        <Check className="size-7" aria-hidden />
      </span>
      <h2 className="font-serif text-3xl tracking-tight text-ink">{title}</h2>
      <p className="mx-auto mt-3 mb-6 max-w-[45ch] text-sm text-ink-3">{text}</p>
      {children}
    </section>
  );
}
