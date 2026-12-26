"use client";

import { ArrowRight, BookOpen, ClipboardCheck, History, Loader2, Sparkles } from "lucide-react";
import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import { defaultContentLangMode, deriveGenLocale, resolveBilingualPair, type ContentLangMode } from "@/lib/ai/content-language";
import { findChatOption } from "@/lib/ai/model-options";
import { resolveChatCredentialForPreset, resolvePresetEndpoint } from "@/lib/ai/anthropic-credential";
import type { QuizMode } from "@/lib/ai/prompts/quiz-gen";
import { runQuizGen, QuizGenError } from "@/lib/ai/quiz-gen";
import { runTranslate, type TranslateItem } from "@/lib/ai/translate";
import { listChunksBySource } from "@/lib/db/chunks";
import { truncatedNotice } from "@/components/quiz/truncated-notice";
import { countUngraded, createQuizSession, listQuizSessionsByWorkspace } from "@/lib/db/quiz-sessions";
import type { SourceRecord } from "@/lib/db/types";
import type { QuizItem } from "@/lib/quiz/types";
import { linkToChunks } from "@/lib/study/chunk-ref";
import { formatRelativeDay } from "@/lib/utils/intl";
import { cn } from "@/lib/utils/cn";
import { usePrefs } from "@/stores/prefs";
import { useToast } from "@/components/ui/Toast";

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
  const { toast } = useToast();
  const formId = useId();
  const controller = useRef<AbortController | null>(null);
  const aiResponseLocale = usePrefs((state) => state.aiResponseLocale);
  const globalLocale = usePrefs((state) => state.locale);
  const readySources = useMemo(() => sources.filter((source) => source.ingestStatus === "ready"), [sources]);
  const recentSessions = useLiveQuery(() => listQuizSessionsByWorkspace(workspaceId, 20), [workspaceId], []);
  const [sourceId, setSourceId] = useState("");
  const [count, setCount] = useState(10);
  const [mode, setMode] = useState<QuizMode>("mcq");
  const [langMode, setLangMode] = useState<ContentLangMode>(() => defaultContentLangMode(aiResponseLocale, globalLocale));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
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

  useEffect(() => () => controller.current?.abort(), []);

  async function handleGenerate() {
    if (!selectedSource || controller.current) return;
    const task = new AbortController();
    controller.current = task;
    setBusy(true);
    setErr(null);
    try {
      const chunks = await listChunksBySource(selectedSource.id);
      if (chunks.length === 0) {
        setErr(
          pick(
            "Bu kaynak henüz hazırlanmamış. Lütfen kaynağı aç ve indekslenmesini bekle.",
            "This source isn't indexed yet. Open the source and let it finish indexing.",
          ),
        );
        return;
      }
      const modelId = usePrefs.getState().modelBindings.chat;
      const option = findChatOption(modelId);
      if (!option) {
        setErr(
          pick(
            `Model bulunamadı: ${modelId}`,
            `Model not found: ${modelId}`,
          ),
        );
        return;
      }
      const cred = await resolveChatCredentialForPreset(option.presetId);
      if (!cred) {
        setErr(
          pick(
            "Bu sağlayıcı için API anahtarı bulunamadı.",
            "No API key stored for this provider.",
          ),
        );
        return;
      }
      const { apiKey, authKind } = cred;

      const locale = (usePrefs.getState().locale ?? "tr") as "tr" | "en";
      const { primary, keepEnglishTerms, translateTo } = deriveGenLocale(
        langMode,
        locale,
      );
      // One canonical generation produces the items + text in `primary`.
      task.signal.throwIfAborted();
      const result = await runQuizGen({
        signal: task.signal,
        modelId,
        apiKey,
        ...(authKind ? { authKind } : {}),
        source: {
          title: selectedSource.title,
          ...(selectedSource.titleEn !== undefined
            ? { titleEn: selectedSource.titleEn }
            : {}),
          ...(selectedSource.author !== undefined
            ? { author: selectedSource.author }
            : {}),
          type: selectedSource.type,
        },
        chunks: chunks.map((c) => ({
          index: c.index,
          ...(c.section !== undefined ? { section: c.section } : {}),
          ...(c.headings !== undefined ? { headings: c.headings } : {}),
          text: c.text,
          ...(c.page !== undefined ? { page: c.page } : {}),
        })),
        locale: primary,
        count,
        mode,
        keepEnglishTerms,
      });

      // "both": translate the canonical items into the other language with a
      // parallel batched pass. Choices are flattened to indexed keys
      // (`choice_0`…) so the reassembly preserves index alignment with
      // `correctIndex` (which is shared, never duplicated).
      let items = result.items;
      let translatePartial = false;
      if (translateTo) {
        const tItems: TranslateItem[] = result.items.map((it, idx) => {
          const fields: Record<string, string> = { q: it.q };
          if (it.kind === "mcq") {
            if (it.explanation) fields.explanation = it.explanation;
            it.choices.forEach((c, k) => {
              fields[`choice_${k}`] = c;
            });
          } else {
            fields.rubric = it.rubric;
          }
          return { id: String(idx), fields };
        });
        const translated = await runTranslate({
          signal: task.signal,
          target: translateTo,
          items: tItems,
          modelId,
          apiKey,
          ...(authKind ? { authKind } : {}),
          domainHint: pick("bir quiz", "a quiz"),
        });
        translatePartial = translated.partial;
        items = result.items.map((it, idx): QuizItem => {
          const tr = translated.byId.get(String(idx));
          const qPair = resolveBilingualPair(primary, translateTo, it.q, tr?.q);
          if (it.kind === "mcq") {
            const choicesBase: string[] = [];
            const choicesEn: string[] = [];
            it.choices.forEach((c, k) => {
              const pair = resolveBilingualPair(
                primary,
                translateTo,
                c,
                tr?.[`choice_${k}`],
              );
              choicesBase.push(pair.base);
              choicesEn.push(pair.en ?? pair.base);
            });
            const explPair = it.explanation
              ? resolveBilingualPair(
                  primary,
                  translateTo,
                  it.explanation,
                  tr?.explanation,
                )
              : undefined;
            return {
              ...it,
              q: qPair.base,
              choices: choicesBase,
              correctIndex: it.correctIndex,
              ...(explPair ? { explanation: explPair.base } : {}),
              ...(qPair.en !== undefined ? { qEn: qPair.en } : {}),
              choicesEn,
              ...(explPair?.en !== undefined
                ? { explanationEn: explPair.en }
                : {}),
            };
          }
          const rubricPair = resolveBilingualPair(
            primary,
            translateTo,
            it.rubric,
            tr?.rubric,
          );
          return {
            ...it,
            q: qPair.base,
            rubric: rubricPair.base,
            ...(qPair.en !== undefined ? { qEn: qPair.en } : {}),
            ...(rubricPair.en !== undefined
              ? { rubricEn: rubricPair.en }
              : {}),
          };
        });
      }

      task.signal.throwIfAborted();
      const session = await createQuizSession({
        workspaceId,
        sourceId: selectedSource.id,
        items: linkToChunks(items, chunks),
        model: result.model,
        langMode,
      });
      if (result.truncated) toast(truncatedNotice(pick, result.items.length, count));
      if (translatePartial) {
        toast({
          variant: "info",
          title: pick("Kısmi çeviri", "Partial translation"),
          description: pick(
            "Bazı sorular çevrilemedi; kaynak dilinde bırakıldı.",
            "Some questions couldn't be translated and kept the source language.",
          ),
        });
      }
      if (!task.signal.aborted) onStart(session.id);
    } catch (e) {
      if (task.signal.aborted) return;
      const msg =
        e instanceof QuizGenError
          ? e.message
          : e instanceof Error
            ? e.message
            : String(e);
      setErr(msg);
    } finally {
      controller.current = null;
      setBusy(false);
    }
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
        <form className="min-w-0 space-y-5 rounded-3xl border border-rule bg-paper-2 p-5 sm:p-7" onSubmit={(event) => { event.preventDefault(); void handleGenerate(); }}>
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
                {busy ? <Button variant="ghost" size="sm" onClick={() => controller.current?.abort()}>{pick("İptal", "Cancel")}</Button> : null}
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
