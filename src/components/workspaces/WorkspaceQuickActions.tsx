"use client";

import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";

import { BookOpen, Layers, Map, SquareStack } from "@/components/icons";
import type { QuizResultSummary } from "@/lib/db/quiz-sessions";

export type WorkspaceQuickStats = {
  flashcardCount: number;
  dueFlashcardCount: number;
  lastQuiz: QuizResultSummary | null;
  conceptCount: number;
  conceptEdgeCount: number;
};

type Props = {
  workspaceId: string;
  firstSourceHref: string;
  sourceTitle?: string;
  stats: WorkspaceQuickStats;
};

export function WorkspaceQuickActions({ workspaceId, firstSourceHref, sourceTitle, stats }: Props) {
  const t = useTranslations("workspace");

  const cardsSubtitle =
    stats.flashcardCount === 0
      ? t("quick_cards_none")
      : stats.dueFlashcardCount === 0
        ? t("quick_cards_none_due")
        : t("quick_cards_due", { count: stats.dueFlashcardCount });

  const { lastQuiz } = stats;
  const quizSubtitle = !lastQuiz
    ? t("quick_quiz_none")
    : lastQuiz.ungraded
      ? t("quick_quiz_last_ungraded", {
          correct: lastQuiz.correct,
          total: lastQuiz.total - lastQuiz.ungraded,
          ungraded: lastQuiz.ungraded,
        })
      : t("quick_quiz_last", { correct: lastQuiz.correct, total: lastQuiz.total });

  const mapSubtitle =
    stats.conceptCount === 0
      ? t("quick_map_none")
      : t("quick_map_counts", { concepts: stats.conceptCount, links: stats.conceptEdgeCount });

  return (
    <section className="mb-7 grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-3">
      {firstSourceHref !== `/w/${workspaceId}` && <QuickAction
        href={firstSourceHref}
        icon={BookOpen}
        title={t("okumaya_basla")}
        subtitle={sourceTitle || t("quick_read_resume")}
      />}
      <QuickAction
        href={`/w/${workspaceId}/cards`}
        icon={Layers}
        title={t("kart_tekrari")}
        subtitle={cardsSubtitle}
      />
      <QuickAction
        href={`/w/${workspaceId}/quiz`}
        icon={SquareStack}
        title={t("quiz_baslat")}
        subtitle={quizSubtitle}
      />
      <QuickAction
        href={`/w/${workspaceId}/map`}
        icon={Map}
        title={t("zihin_haritasi")}
        subtitle={mapSubtitle}
      />
    </section>
  );
}

type QuickActionProps = {
  href: string;
  icon: LucideIcon;
  title: string;
  subtitle: string;
};

function QuickAction({ href, icon: Icon, title, subtitle }: QuickActionProps) {
  return (
    <Link
      href={href}
      className="group flex min-w-0 items-center gap-3 rounded-lg border border-rule bg-paper-2 p-3.5 transition-colors hover:border-accent-soft hover:bg-accent-wash"
    >
      <span className="grid size-9 shrink-0 place-items-center rounded-sm border border-rule bg-paper text-accent-ink">
        <Icon className="size-[17px]" aria-hidden />
      </span>
      <div className="min-w-0">
        <div className="text-sm font-semibold text-ink">{title}</div>
        <div className="mt-0.5 truncate text-xs text-ink-3" title={subtitle}>{subtitle}</div>
      </div>
    </Link>
  );
}
