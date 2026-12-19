"use client";

import { ArrowRight, Clock3, FileAudio, Headphones, Play, Plus, Search } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import Link from "next/link";
import { notFound } from "next/navigation";
import { useId, useState } from "react";
import { GenerateScriptModal } from "@/components/podcast/GenerateScriptModal";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useLocalePick } from "@/i18n/IntlProvider";
import { usePodcastsByWorkspace, useWorkspace } from "@/lib/db/hooks";
import type { PodcastRecord, PodcastStatus } from "@/lib/podcast/types";
import { cn } from "@/lib/utils/cn";
import { usePrefs } from "@/stores/prefs";
import { useRouteParams } from "@/lib/utils/route-params";

const STATUS_LABELS: Record<PodcastStatus, [string, string]> = {
  draft: ["Taslak", "Draft"],
  scripting: ["Senaryo hazırlanıyor", "Preparing script"],
  scripted: ["Senaryo hazır", "Script ready"],
  synthesizing: ["Ses hazırlanıyor", "Preparing audio"],
  ready: ["Dinlemeye hazır", "Ready to listen"],
  error: ["Üretim hatası", "Generation failed"],
};

const WAVE_HEIGHTS = [12, 19, 14, 28, 37, 24, 47, 58, 36, 69, 93, 58, 78, 100, 65, 47, 32, 43, 28, 21, 14, 19, 12];

function WaveformArtwork() {
  return (
    <div aria-hidden className="relative grid min-h-25 min-w-0 place-items-center overflow-hidden rounded-2xl border border-accent-soft/65 bg-paper/65 sm:min-h-40 @2xl:min-h-56">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,var(--color-accent-wash),transparent_74%)]" />
      <div className="pointer-events-none absolute top-1/2 left-1/2 size-40 -translate-1/2 rounded-full border border-accent-soft/45 sm:size-52" />
      <div className="pointer-events-none absolute top-1/2 left-1/2 size-34 -translate-1/2 rounded-full border border-accent-soft/55 sm:size-44" />
      <div className="pointer-events-none absolute top-1/2 left-1/2 size-28 -translate-1/2 rounded-full border border-accent-soft/65 sm:size-36" />
      <div className="relative flex h-14 w-full max-w-80 items-center justify-center gap-[3px] px-4 sm:h-24 sm:gap-1">
        {WAVE_HEIGHTS.map((height, index) => (
          <span
            key={index}
            className="w-[clamp(2px,1cqw,7px)] rounded-full bg-accent"
            style={{ height: height + "%", opacity: 0.35 + height / 155 }}
          />
        ))}
      </div>
    </div>
  );
}

function EpisodeMeta({ podcast, date }: { podcast: PodcastRecord; date: Intl.DateTimeFormat }) {
  const pick = useLocalePick();
  const seconds = typeof podcast.totalMs === "number" && Number.isFinite(podcast.totalMs) && podcast.totalMs > 0
    ? Math.round(podcast.totalMs / 1000)
    : 0;
  const duration = seconds > 0
    ? Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0")
    : null;

  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs text-ink-3">
      <span className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium",
        podcast.status === "ready" ? "border-accent-soft bg-accent-wash text-accent-ink"
          : podcast.status === "error" ? "border-err/35 bg-err/10 text-ink-2"
          : "border-rule bg-paper-3 text-ink-2",
      )}>
        <span className={cn("size-1.5 shrink-0 rounded-full", podcast.status === "ready" ? "bg-accent" : podcast.status === "error" ? "bg-err" : "bg-ink-3")} aria-hidden />
        {pick(...STATUS_LABELS[podcast.status])}
      </span>
      {duration ? (
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Clock3 className="size-3.5" aria-hidden />
          <span className="sr-only">{pick("Süre", "Duration")} </span>{duration}
        </span>
      ) : null}
      <time dateTime={new Date(podcast.createdAt).toISOString()}>{date.format(podcast.createdAt)}</time>
    </div>
  );
}

function searchKey(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ı", "i");
}

export default function AudioOverviewPage() {
  const { id: workspaceId } = useRouteParams<{ id: string }>();
  const workspace = useWorkspace(workspaceId);
  const podcasts = usePodcastsByWorkspace(workspaceId);
  const t = useTranslations("audio");
  const tPodcast = useTranslations("podcast_modal");
  const pick = useLocalePick();
  const locale = useLocale();
  const enabled = usePrefs((s) => s.podcastFeatureEnabled);
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState("");
  const [readyOnly, setReadyOnly] = useState(false);
  const archiveId = useId();
  const featuredId = useId();
  if (workspace === null) notFound();

  const title = t("ses_ozeti");
  const workspaceName = workspace ? pick(workspace.name, workspace.nameEn ?? workspace.name) : null;
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
  const featured = podcasts?.find((podcast) => podcast.status === "ready") ?? podcasts?.[0];
  const search = searchKey(query.trim());
  const results = podcasts?.filter((podcast) =>
    (!readyOnly || podcast.status === "ready") &&
    (!search || [podcast.title, podcast.titleEn, podcast.description, podcast.descriptionEn]
      .some((value) => value && searchKey(value).includes(search))),
  ) ?? [];

  return (
    <AppShell workspaceId={workspaceId} breadcrumb={workspaceName ? [workspaceName, title] : [title]}>
      <div className="@container mx-auto max-w-[1110px] px-4 py-6 sm:px-6 lg:px-9 lg:py-8">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-accent-soft bg-accent-wash text-accent-ink">
              <Headphones className="size-5" aria-hidden />
            </span>
            <h1 className="font-serif text-[clamp(1.85rem,4vw,2.5rem)] leading-none tracking-[-0.04em] text-ink">{title}</h1>
          </div>
          {enabled && featured ? (
            <Button
              size="sm"
              variant="ghost"
              className="border-accent-soft bg-accent-wash text-accent-ink shadow-none"
              disabled={!workspace}
              onClick={() => setCreating(true)}
            >
              <Plus className="size-4" aria-hidden />
              {tPodcast("title")}
            </Button>
          ) : null}
        </header>

        {!enabled && (
          <p className="mb-4 rounded-lg border border-rule bg-paper-2 p-4 text-sm">
            {pick("Yeni ses özeti üretimi kapalı. ", "Audio creation is off. ")}
            <Link className="font-semibold text-accent-ink underline" href="/settings/audio">{pick("Ses ayarlarına git", "Open audio settings")}</Link>
          </p>
        )}
        {!workspace || !podcasts ? (
          <Skeleton variant="rect" height={258} />
        ) : (
          <section aria-labelledby={featuredId} className="relative overflow-hidden rounded-3xl border border-accent-soft bg-paper-2 p-5 sm:p-7">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,var(--color-accent-wash),transparent_70%)]" aria-hidden />
            <div className="relative grid items-center gap-6 @2xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] @2xl:gap-8">
              <div className="min-w-0 py-1 @2xl:py-4">
                {featured ? (
                  <>
                    <p className="mb-2 text-xs font-semibold text-accent-ink">
                      {featured.status === "ready"
                        ? pick("Dinlemeye hazır son bölüm", "Latest ready episode")
                        : pick("Son eklenen bölüm", "Latest episode")}
                    </p>
                    <h2 id={featuredId} className="text-pretty font-serif text-[clamp(1.75rem,4vw,2.5rem)] leading-[1.1] tracking-tight break-words text-ink">
                      {pick(featured.title, featured.titleEn ?? featured.title)}
                    </h2>
                    <p className="mt-2 line-clamp-3 text-sm leading-6 text-ink-3 empty:hidden">
                      {pick(featured.description ?? "", featured.descriptionEn ?? featured.description ?? "")}
                    </p>
                    <div className="mt-4"><EpisodeMeta podcast={featured} date={date} /></div>
                    <Link
                      href={`/w/${workspaceId}/audio/${featured.id}`}
                      className="mt-5 inline-flex min-h-10 items-center gap-2 rounded-xl border border-accent-soft bg-accent-wash px-3.5 text-sm font-semibold text-accent-ink hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      {featured.status === "ready" ? <Play className="size-4" aria-hidden /> : <ArrowRight className="size-4" aria-hidden />}
                      {pick("Bölümü aç", "Open episode")}
                    </Link>
                  </>
                ) : (
                  <>
                    <h2 id={featuredId} className="text-pretty font-serif text-[clamp(1.75rem,4vw,2.5rem)] leading-[1.1] tracking-tight text-ink">
                      {pick("Henüz podcast yok", "No podcasts yet")}
                    </h2>
                    <p className="mt-3 max-w-[36ch] text-sm leading-6 text-ink-3">{tPodcast("description")}</p>
                    {enabled && <Button
                      variant="ghost"
                      className="mt-5 border-accent-soft bg-accent-wash text-accent-ink shadow-none"
                      onClick={() => setCreating(true)}
                    >
                      <Plus className="size-4" aria-hidden />
                      {tPodcast("title")}
                    </Button>}
                  </>
                )}
              </div>
              <WaveformArtwork />
            </div>
          </section>
        )}

        {workspace && featured ? (
          <section aria-labelledby={archiveId} className="mt-6 overflow-hidden rounded-2xl border border-rule bg-paper">
            <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-b border-rule px-4 py-4 sm:px-5">
              <h2 id={archiveId} className="text-base font-semibold text-ink">{pick("Podcast arşivi", "Podcast archive")}</h2>
              <div className="flex w-full min-w-0 flex-wrap items-center gap-2 @2xl:w-auto">
                <label className="flex min-w-[11rem] flex-1 items-center gap-2 rounded-xl border border-rule bg-paper-2 px-3 focus-within:border-accent @2xl:w-64">
                  <Search className="size-4 shrink-0 text-ink-3" aria-hidden />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    aria-label={pick("Podcast ara", "Search podcasts")}
                    placeholder={pick("Podcast ara…", "Search podcasts…")}
                    className="h-9 min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-ink-3"
                  />
                </label>
                <Button
                  size="sm"
                  variant="ghost"
                  className={cn("border-rule shadow-none", readyOnly && "border-accent-soft bg-accent-wash text-accent-ink")}
                  aria-pressed={readyOnly}
                  onClick={() => setReadyOnly((active) => !active)}
                >
                  {pick("Hazır olanlar", "Ready only")}
                </Button>
              </div>
            </header>
            {results.length === 0 ? (
              <p role="status" className="px-5 py-9 text-center text-sm text-ink-3">
                {search ? pick("Eşleşen podcast yok.", "No matching podcasts.")
                  : pick("Dinlemeye hazır podcast yok.", "No podcasts are ready to listen.")}
              </p>
            ) : (
              <ul className="divide-y divide-rule">
                {results.map((podcast) => {
                  const name = pick(podcast.title, podcast.titleEn ?? podcast.title);
                  return (
                    <li key={podcast.id}>
                      <Link
                        href={`/w/${workspaceId}/audio/${podcast.id}`}
                        className="group flex items-center gap-3 px-4 py-3.5 hover:bg-paper-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:gap-4 sm:px-5"
                      >
                        <span className={cn(
                          "grid size-10 shrink-0 place-items-center rounded-xl border",
                          podcast.status === "ready" ? "border-accent-soft bg-accent-wash text-accent-ink" : "border-rule bg-paper-2 text-ink-3",
                        )}>
                          {podcast.status === "ready" ? <Play className="size-4" aria-hidden /> : <FileAudio className="size-4" aria-hidden />}
                        </span>
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <h3 className="break-words text-sm font-semibold text-ink group-hover:text-accent-ink">{name}</h3>
                          <EpisodeMeta podcast={podcast} date={date} />
                        </div>
                        <ArrowRight className="size-4 shrink-0 text-ink-3 group-hover:text-accent" aria-hidden />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ) : null}
      </div>
      {enabled && creating && workspace ? (
        <GenerateScriptModal
          open
          onClose={() => setCreating(false)}
          workspaceId={workspaceId}
          workspace={{ name: workspace.name, goal: workspace.goal }}
        />
      ) : null}
    </AppShell>
  );
}
