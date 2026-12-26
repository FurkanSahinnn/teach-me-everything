"use client";

import { ArrowRight, BookOpen, ClipboardCheck, History, Loader2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import { defaultContentLangMode, type ContentLangMode } from "@/lib/ai/content-language";
import { findChatOption } from "@/lib/ai/model-options";
import { resolvePresetEndpoint } from "@/lib/ai/anthropic-credential";
import type { QuizMode } from "@/lib/ai/prompts/quiz-gen";
import { listChunksBySource } from "@/lib/db/chunks";
import { countUngraded, listQuizSessionsByWorkspace } from "@/lib/db/quiz-sessions";
import type { SourceRecord } from "@/lib/db/types";
import { linkToChunks } from "@/lib/study/chunk-ref";
import { formatRelativeDay } from "@/lib/utils/intl";
import { cn } from "@/lib/utils/cn";
import { usePrefs } from "@/stores/prefs";
import { useQuizGeneration } from "./use-quiz-generation";

const CONTROL = "min-h-11 w-full rounded-xl border border-rule-strong bg-paper px-3 text-sm text-ink focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60";
const MODES = ["mcq", "open", "mixed"] as const;

export function QuizSetup({
  workspaceId,
  sources,
  onStart,
  onResume,
}: {
  workspaceId: string;
  sources: SourceRecord[];
  onStart: (id: string) => void;
  onResume: (id: string, finished: boolean) => void;
}) {
  const pick = useLocalePick();
  const formId = useId();
  const aiResponseLocale = usePrefs((state) => state.aiResponseLocale);
  const globalLocale = usePrefs((state) => state.locale);
  const readySources = useMemo(() => sources.filter((source) => source.ingestStatus === "ready"), [sources]);
  const recentSessions = useLiveQuery(() => listQuizSessionsByWorkspace(workspaceId, 20), [workspaceId], []);
  const [sourceId, setSourceId] = useState("");
  const [count, setCount] = useState(10);
  const [mode, setMode] = useState<QuizMode>("mcq");
  const [langMode, setLangMode] = useState<ContentLangMode>(() => defaultContentLangMode(aiResponseLocale, globalLocale));
  const { generate, cancel, busy, error: err } = useQuizGeneration({ workspaceId, onStart });
  const chatOption = findChatOption(usePrefs((state) => state.modelBindings.chat));
  const model = chatOption?.label ?? pick("seçili model", "your selected model");
  const costNote = chatOption && resolvePresetEndpoint(chatOption.presetId).keyless
    ? pick(`Sorular AI ile hazırlanır (${model}).`, `Questions are made with AI (${model}).`)
    : pick(`Sorular AI ile hazırlanır (${model}); sağlayıcın kullanım ücreti alabilir.`, `Questions are made with AI (${model}); your provider may charge for it.`);
  const selectedSource = readySources.find((source) => source.id === sourceId) ?? readySources[0];
  const modeNames = {
    mcq: [pick("Çoktan seçmeli", "Multiple choice"), pick("Bir seçenek seç ve yanıtını kontrol et.", "Select an option and check your answer.")],
    open: [pick("Açık uçlu", "Written answers"), pick("Kendi cümlelerinle yaz ve geri bildirim al.", "Write in your own words and get feedback.")],
    mixed: [pick("Karışık", "Mixed"), pick("İki soru türünü birlikte çöz.", "Practice both question types.")],
  };

  function handleGenerate() {
    if (!selectedSource) return;
    void generate({
      source: selectedSource,
      count,
      mode,
      langMode,
      loadMaterial: async () => {
        const chunks = await listChunksBySource(selectedSource.id);
        return { chunks, link: (items) => linkToChunks(items, chunks) };
      },
    });
  }

  return (
    <>
      <header className="mb-6 flex items-center gap-3.5">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-accent-soft bg-accent-wash text-accent-ink">
          <ClipboardCheck className="size-5" aria-hidden />
        </span>
        <h1 className="font-serif text-[clamp(1.85rem,4vw,2.5rem)] leading-none tracking-[-0.04em] text-ink">{pick("Quiz", "Quiz")}</h1>
      </header>
      <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_minmax(15rem,19rem)]">
        <form className="min-w-0 space-y-5 rounded-3xl border border-rule bg-paper-2 p-5 sm:p-7" onSubmit={(event) => { event.preventDefault(); handleGenerate(); }}>
          <div>
            <h2 className="font-serif text-3xl tracking-tight text-ink">{pick("Yeni quiz", "New quiz")}</h2>
            <p className="mt-2 text-sm leading-6 text-ink-3">{pick("Bir kaynak seç, kendini sına ve cevaplarının açıklamasını gör.", "Choose a source, test yourself, and review the feedback.")}</p>
          </div>
          {selectedSource ? (
            <>
              <div>
                <label htmlFor={formId + "-source"} className="mb-2 block text-sm font-semibold text-ink">{pick("Kaynak", "Source")}</label>
                <select id={formId + "-source"} value={selectedSource.id} disabled={busy} className={CONTROL} onChange={(event) => setSourceId(event.target.value)}>
                  {readySources.map((source) => <option key={source.id} value={source.id}>{pick(source.title, source.titleEn ?? source.title)}</option>)}
                </select>
              </div>
              <fieldset disabled={busy}>
                <legend className="mb-2 text-sm font-semibold text-ink">{pick("Soru türü", "Question type")}</legend>
                <div className="grid gap-2 @xl:grid-cols-3">
                  {MODES.map((option) => (
                    <label key={option} className={cn(
                      "flex min-h-20 cursor-pointer items-start gap-2.5 rounded-xl border p-3 focus-within:outline-2 focus-within:outline-accent",
                      mode === option ? "border-accent bg-accent-wash" : "border-rule bg-paper hover:border-rule-strong",
                    )}>
                      <input type="radio" name={formId + "-mode"} checked={mode === option} onChange={() => setMode(option)} className="mt-1 shrink-0 accent-accent" />
                      <span>
                        <span className="block text-sm font-semibold text-ink">{modeNames[option][0]}</span>
                        <span className="mt-1 block text-xs leading-5 text-ink-3">{modeNames[option][1]}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="min-w-0 space-y-2 text-sm font-semibold text-ink">
                  <span className="block">{pick("Soru sayısı", "Questions")}</span>
                  <select disabled={busy} className={CONTROL} value={count} onChange={(event) => setCount(Number(event.target.value))}>
                    {[5, 10, 15, 20].map((n) => <option key={n}>{n}</option>)}
                  </select>
                </label>
                <label className="min-w-0 space-y-2 text-sm font-semibold text-ink">
                  <span className="block">{pick("İçerik dili", "Content language")}</span>
                  <select disabled={busy} className={CONTROL} value={langMode} onChange={(event) => setLangMode(event.target.value as ContentLangMode)}>
                    <option value="tr">{pick("Türkçe", "Turkish")}</option>
                    <option value="en">{pick("İngilizce", "English")}</option>
                    <option value="en_terms_tr">{pick("Türkçe, İngilizce terimler", "Turkish with English terms")}</option>
                    <option value="both">{pick("Türkçe ve İngilizce", "Turkish and English")}</option>
                  </select>
                </label>
              </div>
              <p className="text-xs text-ink-3">{costNote}</p>
              {err ? <p role="alert" className="rounded-xl border border-err/30 bg-err/10 p-3 text-sm text-ink">{err}</p> : null}
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-rule pt-4">
                {busy ? <Button variant="ghost" size="sm" onClick={() => cancel()}>{pick("İptal", "Cancel")}</Button> : null}
                <Button type="submit" variant="ghost" className="border-accent-soft bg-accent-wash text-accent-ink" disabled={busy}>
                  {busy ? <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden /> : <Sparkles className="size-4" aria-hidden />}
                  {busy ? pick("Sorular hazırlanıyor…", "Preparing questions…") : pick("Quiz oluştur", "Create quiz")}
                </Button>
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-dashed border-rule-strong bg-paper p-4 text-sm text-ink-3">
              <p>{pick("Quiz üretmek için bu çalışma alanında hazırlanmış bir kaynak gerekiyor.", "A ready source is required to generate a quiz.")}</p>
              <Link href={`/w/${workspaceId}`} className="mt-3 inline-flex items-center gap-2 text-accent-ink underline underline-offset-4">
                <BookOpen className="size-4" aria-hidden /> {pick("Kaynaklara git", "Go to sources")}
              </Link>
            </div>
          )}
        </form>

        <section className="min-w-0 self-start rounded-2xl border border-rule bg-paper p-4">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-ink"><History className="size-4 text-ink-3" aria-hidden /> {pick("Quiz geçmişi", "Quiz history")}</h2>
          {recentSessions.length ? (
            <ul className="max-h-[34rem] space-y-1 overflow-y-auto">
              {recentSessions.map((session) => {
                const finished = session.finishedAt !== undefined;
                const source = sources.find((item) => item.id === session.sourceId);
                return (
                  <li key={session.id}>
                    <button type="button" onClick={() => onResume(session.id, finished)} className="flex min-h-16 w-full items-center justify-between gap-3 rounded-xl border border-rule bg-paper-2 px-3 py-2 text-left hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
                      <span className="min-w-0">
                        {source ? <span className="block truncate text-sm font-semibold text-ink">{pick(source.title, source.titleEn ?? source.title)}</span>
                          : session.notesOrigin ? <span className="block truncate text-sm font-semibold text-ink">{session.notesOrigin.folderPath}</span> : null}
                        <span className="block text-sm text-ink-2">
                          {pick(`${session.items.length} soru`, `${session.items.length} questions`)} · {!finished ? pick("Devam ediyor", "In progress") : session.score === undefined ? pick("Değerlendirilmedi", "Not graded") : `%${Math.round(session.score * 100)}`}
                          {finished && session.score !== undefined && countUngraded(session) ? pick(` · ${countUngraded(session)} değerlendirilmedi`, ` · ${countUngraded(session)} not graded`) : null}
                        </span>
                        <span className="mt-1 block text-xs text-ink-3">{formatRelativeDay(session.startedAt, globalLocale)}</span>
                      </span>
                      <ArrowRight className="size-4 shrink-0 text-ink-3" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-xl bg-paper-2 px-3 py-4 text-sm leading-6 text-ink-3">{pick("Başladığın ve tamamladığın quiz’ler burada görünür.", "Quizzes you start or finish will appear here.")}</p>
          )}
        </section>
      </div>
    </>
  );
}
