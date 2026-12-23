"use client";

import Link from "next/link";
import { Check, Circle } from "lucide-react";
import { SECONDARY_LINK } from "@/components/today/link-styles";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { ExamEntry } from "@/lib/exam/use-exam-plans";
import { cn } from "@/lib/utils/cn";
import { SRS_LIMIT_MAX } from "@/stores/prefs";

type Pick = (tr: string, en: string) => string;

export const newCards = (pick: Pick, count: number): string =>
  pick(`${count} yeni kart`, `${count} new ${count === 1 ? "card" : "cards"}`);
export const reviews = (pick: Pick, count: number): string =>
  pick(`${count} tekrar`, `${count} ${count === 1 ? "review" : "reviews"}`);

export function daysLeftLabel(pick: Pick, days: number): string {
  if (days === 0) return pick("Sınav bugün", "Exam today");
  if (days === 1) return pick("Sınav yarın", "Exam tomorrow");
  return pick(`Sınava ${days} gün`, `${days} days left`);
}

/** Today's targets with ticks, the things to do about them and weak topics,
 *  for a workspace whose exam has not passed. */
export function ExamDetails({ entry, topicLimit }: { entry: ExamEntry; topicLimit: number }) {
  const pick = useLocalePick();
  const { workspace, plan, topics } = entry;
  const { today, warning } = plan;
  const base = `/w/${workspace.id}`;
  const targets = [
    today.newTarget > 0 ? { key: "new", label: newCards(pick, today.newTarget), done: today.newLeft === 0 } : null,
    today.reviewTarget > 0 ? { key: "review", label: reviews(pick, today.reviewTarget), done: today.reviewLeft === 0 } : null,
    today.quiz ? { key: "quiz", label: "1 quiz", done: today.quizDone } : null,
  ].filter((target) => target !== null);

  return (
    <div className="space-y-3 text-sm">
      {plan.cardCount === 0 ? (
        <p className="flex flex-wrap items-center gap-3 text-ink-2">
          {pick("Henüz kart yok. Kart ekleyince günlük hedefler burada görünür.", "No cards yet. Daily targets appear here once you add some.")}
          <Link href={`${base}/cards`} className={SECONDARY_LINK}>{pick("Kart ekle", "Add cards")}</Link>
        </p>
      ) : null}

      {targets.length > 0 ? (
        <ul aria-label={pick("Bugünün hedefleri", "Today’s targets")} className="flex flex-wrap gap-x-5 gap-y-1.5">
          {targets.map((target) => (
            <li key={target.key} data-done={target.done} className={cn("flex items-center gap-1.5", target.done ? "text-ink-3" : "font-semibold text-ink")}>
              {target.done
                ? <Check className="size-4 text-accent" aria-label={pick("tamamlandı", "done")} />
                : <Circle className="size-3.5 text-ink-3" aria-hidden />}
              <span>{target.label}</span>
            </li>
          ))}
        </ul>
      ) : plan.cardCount > 0 ? (
        <p className="text-ink-3">{pick("Bugün için bekleyen kart yok.", "No cards are waiting today.")}</p>
      ) : null}

      {today.revision ? (
        <p className="text-ink-3">{pick("Tekrar günü: yeni kart yok, bildiklerini pekiştir.", "Revision day: no new cards, go over what you know.")}</p>
      ) : null}

      {warning ? (
        <p className="rounded-lg border border-accent-soft bg-accent-wash px-3 py-2 text-accent-ink">
          {pick(
            `Sınavın yaklaştığı için bugün günlük sınırın olan ${warning.limit} yeni karttan fazlası gösteriliyor: hepsini görmen için günde ${warning.needed} yeni kart gerekiyor.`,
            `Because of your exam, more new cards than your daily limit of ${warning.limit} are shown today: seeing every card takes ${warning.needed} a day.`,
          )}
          {warning.tooMany
            ? ` ${pick(`Günde en fazla ${SRS_LIMIT_MAX} yeni kart çalışılabildiği için bazıları yetişmeyebilir.`,
              `At most ${SRS_LIMIT_MAX} new cards a day are possible, so some may not fit.`)}`
            : ""}
        </p>
      ) : null}

      {(today.quiz && !today.quizDone) || today.newLeft + today.reviewLeft > 0 ? (
        <div className="flex flex-wrap gap-2">
          {today.newLeft + today.reviewLeft > 0 ? <Link href={`${base}/cards`} className={SECONDARY_LINK}>{pick("Kartları çalış", "Study cards")}</Link> : null}
          {today.quiz && !today.quizDone ? <Link href={`${base}/quiz`} className={SECONDARY_LINK}>{pick("Quiz çöz", "Take a quiz")}</Link> : null}
        </div>
      ) : null}

      {topics.length > 0 ? (
        <div>
          <h4 className="text-xs font-semibold text-ink-3">{pick("Zorlandığın konular", "Worth another look")}</h4>
          <ul className="mt-1 space-y-1">
            {topics.slice(0, topicLimit).map((topic) => {
              const name = pick(topic.name, topic.nameEn);
              const quiz = topic.kind === "source";
              return (
                <li key={`${topic.kind}:${topic.id}`} className="flex items-center justify-between gap-3">
                  <span title={name} className="min-w-0 truncate text-ink-2">{name}</span>
                  <Link
                    href={quiz ? `${base}/quiz?source=${topic.id}` : `${base}/cards?deck=${topic.id}`}
                    aria-label={quiz ? pick(`Quiz çöz: ${name}`, `Take a quiz: ${name}`) : pick(`Desteyi aç: ${name}`, `Open deck: ${name}`)}
                    className="shrink-0 rounded font-semibold text-accent-ink hover:underline focus-visible:outline-2 focus-visible:outline-accent"
                  >
                    {quiz ? pick("Quiz çöz", "Take a quiz") : pick("Desteyi aç", "Open deck")}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
