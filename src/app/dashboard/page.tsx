"use client";

import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Clock,
  Layers,
  MessageCircle,
  Edit3,
  Plus,
} from "@/components/icons";
import type { LucideIcon } from "@/components/icons";
import { AppShell } from "@/components/shell/AppShell";
import { AllArchived } from "@/components/today/AllArchived";
import { TodayStartBanner } from "@/components/today/TodayStartBanner";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import {
  DeleteWorkspaceDialog,
  WorkspaceCard,
} from "@/components/workspaces/WorkspaceCard";
import { WorkspaceFormModal } from "@/components/workspaces/WorkspaceFormModal";
import {
  useArchivedWorkspaces,
  useDashboardActivity,
  useDashboardStats,
  useWorkspaces,
} from "@/lib/db/hooks";
import { useTodayReview } from "@/lib/review/use-today-review";
import type { WorkspaceRecord } from "@/lib/db/types";
import { useLocalePick } from "@/i18n/IntlProvider";
import { cn } from "@/lib/utils/cn";
import { formatFullDate } from "@/lib/utils/intl";
import { usePrefs } from "@/stores/prefs";
import { useTranslations } from "next-intl";
import { useCurrentTime } from "@/hooks/useCurrentTime";
import type {
  ActivityItemKind,
  TodayItemKind,
} from "@/lib/dashboard/activity";

const ACTIVITY_ICONS: Record<ActivityItemKind, LucideIcon> = {
  source: BookOpen,
  review: Clock,
  highlight: Edit3,
  chat: MessageCircle,
  quiz: CalendarDays,
};

const TODAY_ICONS: Record<TodayItemKind, LucideIcon> = {
  due: Layers,
  review: Clock,
  source: BookOpen,
  highlight: Edit3,
  quiz: CalendarDays,
};

// The wizard and the sidebar can target the dashboard while it is already open.
function CreateIntent({ open }: { open: (open: boolean) => void }) {
  const params = useSearchParams();
  const router = useRouter();
  useEffect(() => {
    if (params.get("new") !== "workspace") return;
    open(true);
    router.replace("/dashboard", { scroll: false });
  }, [params, router, open]);
  return null;
}

export default function DashboardPage() {
  const locale = usePrefs((s) => s.locale);
  const t = useTranslations("dashboard");
  const pick = useLocalePick();
  const { toast } = useToast();
  const dexieWorkspaces = useWorkspaces() ?? [];
  const stats = useDashboardStats();
  const archived = useArchivedWorkspaces();
  const activity = useDashboardActivity();
  const review = useTodayReview();
  // What a session would really offer (daily limits, no archived workspaces), not the raw due count.
  const waiting = review.status === "ready" ? review.queue.order.length : 0;
  const summary = activity.today.filter((item) => item.kind !== "due");

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<WorkspaceRecord | null>(null);
  const [deleting, setDeleting] = useState<WorkspaceRecord | null>(null);
  const now = useCurrentTime();

  const daily = stats.streakHeatmap.slice(-7);
  const peak = Math.max(1, ...daily);
  const weekTotal = daily.reduce((sum, count) => sum + count, 0);
  const spaces = new Map(dexieWorkspaces.map((space) => [space.id, space]));
  const recent = activity.recent.filter((item) => spaces.has(item.workspaceId));
  const suffix = { review: "/cards", chat: "/chat", quiz: "/quiz", source: "", highlight: "" };

  return (
    <AppShell title={t("dashboard")}>
      <Suspense fallback={null}><CreateIntent open={setCreateOpen} /></Suspense>
      <div className="page-container @container/home">
        <header className="mb-7 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="page-title">{t("bugun")}</h1>
            <p className="mt-2 text-sm text-ink-3" suppressHydrationWarning>{formatFullDate(now, locale)}</p>
          </div>
          {dexieWorkspaces.length > 0 && (
            <Button variant="accent" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" aria-hidden />{t("yeni_workspace")}
            </Button>
          )}
        </header>

        {review.status === "ready" && dexieWorkspaces.length > 0 ? <TodayStartBanner count={waiting} limited={review.queue.limited} /> : null}
        {review.status === "error" ? (
          <p role="alert" className="mb-7 text-sm text-err">
            {pick("Bekleyen kartlar yüklenemedi.", "Couldn’t load the cards waiting for you.")} {review.message}
          </p>
        ) : null}

        {(stats.loading || !archived) && !dexieWorkspaces.length ? <Skeleton variant="rect" height={260} /> : !dexieWorkspaces.length && archived?.length ? (
          <AllArchived>
            <Button variant="default" onClick={() => setCreateOpen(true)}>
              <Plus className="size-4" aria-hidden />{t("yeni_workspace")}
            </Button>
          </AllArchived>
        ) : !dexieWorkspaces.length ? (
          <section className="relative flex flex-col-reverse items-center justify-between gap-6 overflow-hidden rounded-xl border border-accent-soft bg-accent-wash/50 p-7 @2xl/home:flex-row @2xl/home:p-12">
            <div className="max-w-md">
              <h2 className="font-serif text-3xl leading-tight tracking-tight">{pick("Bugün ne öğrenmek istiyorsun?", "What would you like to learn today?")}</h2>
              <p className="mt-3 mb-6 max-w-[45ch] text-sm leading-relaxed text-ink-2">
                {pick("İlk çalışma alanına bir ad ver. Sonra kaynaklarını ekleyip notlar, kartlar ve quizlerle çalışmaya başla.",
                  "Name your first workspace. Add your sources, then study with notes, flashcards and quizzes.")}
              </p>
              <Button variant="accent" onClick={() => setCreateOpen(true)}>
                <Plus className="size-4" aria-hidden />{t("yeni_workspace")}
              </Button>
            </div>
            <svg viewBox="0 0 260 188" className="w-44 shrink-0 text-accent @2xl/home:w-60" fill="none" aria-hidden>
              <ellipse cx="130" cy="165" rx="116" ry="8" fill="currentColor" opacity=".1" />
              <g stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                <path d="M23 162h212" />
                {[104, 138, 112, 126].map((height, index) => (
                  <g key={index} transform={`translate(${44 + index * 36} 161) rotate(${index === 3 ? 19 : 0})`}>
                    <rect y={-height} width="31" height={height} rx="4"
                      fill={index === 1 ? "currentColor" : "var(--color-paper)"} />
                    <path d="M5 -12h21 M5 -18h21 M15 -40v-40" stroke={index === 1 ? "var(--color-paper)" : "currentColor"} />
                  </g>
                ))}
                <path d="M51 20v20 M41 30h20 M226 101v24 M214 113h24" strokeLinecap="round" />
                <circle cx="151" cy="30" r="4" />
              </g>
            </svg>
          </section>
        ) : (
          <div className="grid items-start gap-7 @4xl/home:grid-cols-[minmax(0,1fr)_18rem] @6xl/home:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="min-w-0">
              <section className="mb-8 flex flex-wrap items-center justify-between gap-6 rounded-lg border border-accent-soft bg-accent-wash/50 p-5 @xl/home:p-6">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold text-accent-ink">
                    <CalendarDays className="size-4" aria-hidden />{pick("Son 7 gün", "Last 7 days")}
                  </h2>
                  <div className="mt-2 font-serif text-3xl tracking-tight tabular-nums">
                    {pick(`${weekTotal} tekrar`, `${weekTotal} ${weekTotal === 1 ? "review" : "reviews"}`)}
                  </div>
                  <p className="mt-1 text-[13px] text-ink-3">
                    {stats.streakDays ? pick(`${stats.streakDays} gündür aralıksız çalışıyorsun.`, `${stats.streakDays}-day review streak`)
                      : pick("Bugünkü ilk tekrarınla seriye başla.", "Start a streak with a review today.")}
                  </p>
                </div>
                <ol className="flex min-w-48 flex-1 justify-between gap-2 @xl/home:max-w-64">
                  {daily.map((count, i) => {
                    const day = new Date(now);
                    day.setDate(day.getDate() - 6 + i);
                    const date = day.toLocaleDateString(locale, { month: "short", day: "numeric" });
                    const label = pick(`${date} · ${count} tekrar`, `${date} · ${count} reviews`);
                    return (
                      <li key={i} title={label} className="flex flex-1 flex-col items-center gap-2 text-xs text-ink-3">
                        <span className="sr-only">{label}</span>
                        <span className="flex h-16 w-full max-w-5 items-end rounded-xs bg-accent-soft/30" aria-hidden>
                          <span className={cn("w-full rounded-xs", count ? "min-h-1 bg-accent" : "h-0.5 bg-ink-4")}
                            style={count ? { height: `${count / peak * 100}%` } : undefined} />
                        </span>
                        <span aria-hidden className={i === 6 ? "font-bold text-accent-ink" : ""}>{day.toLocaleDateString(locale, { weekday: "short" })}</span>
                      </li>
                    );
                  })}
                </ol>
              </section>
              <div className="mb-4 flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold tracking-tight">{t("workspaceler")}</h2>
                <Link href="/workspaces" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-accent-ink hover:underline">
                  {pick("Tümünü gör", "View all")} ({dexieWorkspaces.length}) <ArrowRight className="size-4" aria-hidden />
                </Link>
              </div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-4">
                {dexieWorkspaces.slice(0, 4).map((workspace) => (
                  <WorkspaceCard key={workspace.id} workspace={workspace} onEdit={() => setEditing(workspace)} onDelete={() => setDeleting(workspace)} />
                ))}
              </div>
            </div>

            <aside className="min-w-0 space-y-7">
              <section>
                <h2 className="mb-3 text-base font-semibold">{pick("Günün özeti", "Today’s summary")}</h2>
                <div className="divide-y divide-rule rounded-lg border border-rule bg-paper-2 px-4">
                  {waiting > 0 ? (
                    <div className="flex items-center gap-3 py-3 text-sm">
                      <Layers className="size-4 shrink-0 text-ink-3" aria-hidden />
                      <Link href="/today" className="font-medium text-accent-ink hover:underline">
                        {pick(`${waiting} kart sırada`, `${waiting} ${waiting === 1 ? "card" : "cards"} due`)}
                      </Link>
                    </div>
                  ) : null}
                  {summary.map((item) => {
                    const Icon = TODAY_ICONS[item.kind];
                    return (
                      <div key={item.id} className="flex items-center gap-3 py-3 text-sm">
                        <Icon className="size-4 shrink-0 text-ink-3" aria-hidden />
                        <span>{pick(item.title, item.titleEn)}</span>
                      </div>
                    );
                  })}
                  {waiting === 0 && summary.length === 0 ? (
                    <p className="py-4 text-[13px] leading-relaxed text-ink-3">
                      {pick("Kaynak eklediğinde, kart çalıştığında veya quiz çözdüğünde günün özeti burada görünür.",
                        "Add sources, review cards or take a quiz to see your day here.")}
                    </p>
                  ) : null}
                </div>
              </section>
              {recent.length > 0 && (
                <section>
                  <h2 className="mb-2 text-base font-semibold">{t("son_aktivite")}</h2>
                  <div className="divide-y divide-rule">
                    {recent.slice(0, 6).map((item) => {
                      const Icon = ACTIVITY_ICONS[item.kind];
                      const space = spaces.get(item.workspaceId)!;
                      return (
                        <Link key={item.id} href={`/w/${item.workspaceId}${suffix[item.kind]}`}
                          className="group flex items-center gap-3 py-3">
                          <Icon className="size-4 shrink-0 text-ink-3 group-hover:text-accent" aria-hidden />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium group-hover:underline">{pick(item.title, item.titleEn)}</span>
                            <span className="mt-0.5 block truncate text-xs text-ink-3">{pick(space.name, space.nameEn ?? space.name)}</span>
                          </span>
                          <time className="text-xs text-ink-3" dateTime={new Date(item.at).toISOString()}>
                            {new Date(item.at).toLocaleDateString(locale, { day: "numeric", month: "short" })}
                          </time>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              )}
            </aside>
          </div>
        )}
      </div>

      <WorkspaceFormModal
        open={createOpen}
        mode="create"
        onClose={() => setCreateOpen(false)}
      />
      <WorkspaceFormModal
        open={editing !== null}
        mode="edit"
        initial={editing}
        onClose={() => setEditing(null)}
      />
      {deleting ? (
        <DeleteWorkspaceDialog
          workspace={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            toast({
              variant: "success",
              title: pick("Çalışma alanı silindi", "Workspace deleted"),
            });
            setDeleting(null);
          }}
          onError={(err) =>
            toast({
              variant: "error",
              title: pick("Silme başarısız", "Delete failed"),
              description: err,
            })
          }
        />
      ) : null}
    </AppShell>
  );
}
