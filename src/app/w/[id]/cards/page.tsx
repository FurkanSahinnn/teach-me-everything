"use client";

import { ArrowRight, Download, Layers, Pencil, Play, Plus, Search, Sparkles, Upload } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { useRouter, useSearchParams } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { AnkiExportDialog } from "@/components/anki/AnkiExportDialog";
import { AnkiImportDialog } from "@/components/anki/AnkiImportDialog";
import { AppShell } from "@/components/shell/AppShell";
import { CardText } from "@/components/flashcards/CardText";
import { FlashcardEditModal } from "@/components/flashcards/FlashcardEditModal";
import { FlashcardStudySession } from "@/components/flashcards/FlashcardStudySession";
import { GenerateBatchModal } from "@/components/flashcards/GenerateBatchModal";
import { IntervalHistogram } from "@/components/srs/IntervalHistogram";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { useCurrentTime } from "@/hooks/useCurrentTime";
import { useLocalePick } from "@/i18n/IntlProvider";
import { effectiveNewLimit } from "@/lib/exam/plan";
import { countReviewsForDay, createDeck } from "@/lib/db/flashcards";
import { useDecks, useFlashcardsByWorkspace, useWorkspace } from "@/lib/db/hooks";
import type { FlashcardRecord } from "@/lib/db/types";
import { buildSession } from "@/lib/srs/session";
import { cn } from "@/lib/utils/cn";
import { normalizeSearch } from "@/lib/utils/normalize-search";
import { useRouteParams } from "@/lib/utils/route-params";
import { usePrefs } from "@/stores/prefs";

const ALL_CARDS: FlashcardRecord[] = [];
const PAGE_SIZE = 30;

export default function FlashcardsPage() {
  const { id: workspaceId } = useRouteParams<{ id: string }>();
  const workspace = useWorkspace(workspaceId);
  const decks = useDecks(workspaceId);
  const loadedCards = useFlashcardsByWorkspace(workspaceId);
  const cards = loadedCards ?? ALL_CARDS;
  const pick = useLocalePick();
  const now = useCurrentTime(15_000);
  const limits = usePrefs((state) => state.srs);
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  const today = useLiveQuery(() => countReviewsForDay(workspaceId, dayStart), [workspaceId, dayStart]);
  const dueLimit = Math.max(0, limits.dailyReview - (today?.due ?? 0));
  const fresh = today?.fresh ?? 0;
  // An exam date can ask for more new cards than the user's own daily limit.
  const newLimit = Math.max(0, effectiveNewLimit({
    examDate: workspace?.examDate, now, cards, reviewedFresh: fresh, dailyNew: limits.dailyNew,
  }) - fresh);
  const [practice, setPractice] = useState<{ queue: string[]; title: string } | null>(null);
  const searchParams = useSearchParams();
  const router = useRouter();
  const requestedDeck = searchParams.get("deck");
  // `?card=` comes from search and the command palette.
  const requestedCard = searchParams.get("card");
  const [deckSelection, setDeckFilter] = useState<string | null>(null);
  const selection = deckSelection ?? requestedDeck;
  const deckFilter = selection && decks?.some((deck) => deck.id === selection) ? selection : "";
  const [query, setQuery] = useState("");
  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const [generating, setGenerating] = useState(false);
  const [deckOpen, setDeckOpen] = useState(false);
  const [anki, setAnki] = useState<"import" | "export" | null>(null);
  const [editor, setEditor] = useState<"create" | FlashcardRecord | null>(null);
  const [openedCard, setOpenedCard] = useState<string | null>(null);
  const linkedCard = requestedCard && requestedCard !== openedCard ? cards.find((card) => card.id === requestedCard) : undefined;
  if (!requestedCard && openedCard) setOpenedCard(null);
  if (linkedCard) {
    setOpenedCard(linkedCard.id);
    setEditor(linkedCard);
  }
  // `?generate=<sourceId>` comes from "Make cards" on a new source.
  const requestedSource = searchParams.get("generate");
  const [openedSource, setOpenedSource] = useState<string | null>(null);
  if (!requestedSource && openedSource) setOpenedSource(null);
  if (requestedSource && requestedSource !== openedSource && workspace && decks) {
    setOpenedSource(requestedSource);
    setGenerating(true);
  }
  // A link that stayed in the address would reopen its dialog on Back.
  function dropParam(name: "card" | "generate") {
    if (!searchParams.has(name)) return;
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete(name);
    const query = rest.toString();
    router.replace(`/w/${workspaceId}/cards${query ? `?${query}` : ""}`, { scroll: false });
  }
  const title = pick("Kartlar", "Flashcards");
  const allPlan = useMemo(() => buildSession({
    cards, now, dueLimit, newLimit,
  }), [cards, now, dueLimit, newLimit]);
  const startReview = () => setPractice({ queue: allPlan.order, title: pick("Bugünkü tekrar", "Today’s review") });
  const deckCards = useMemo(() => {
    const grouped = new Map<string, FlashcardRecord[]>();
    for (const card of cards) {
      if (!card.deckId) continue;
      const group = grouped.get(card.deckId) ?? [];
      group.push(card);
      grouped.set(card.deckId, group);
    }
    return grouped;
  }, [cards]);
  const visible = useMemo(() => {
    const term = normalizeSearch(query);
    return (deckFilter ? deckCards.get(deckFilter) ?? [] : cards).filter((card) =>
      !term || [card.question, card.questionEn, card.answer, card.answerEn, ...card.tags].some((field) => field && normalizeSearch(field).includes(term)),
    );
  }, [cards, deckCards, deckFilter, query]);

  return (
    <AppShell workspaceId={workspaceId} breadcrumb={[pick(workspace?.name ?? "", workspace?.nameEn ?? workspace?.name ?? ""), title]}>
      <div className="@container mx-auto max-w-[1240px] px-4 py-6 sm:px-6 lg:px-9 lg:py-8">
        {practice ? (
          <FlashcardStudySession queue={practice.queue} cards={cards} title={practice.title} onExit={() => setPractice(null)} />
        ) : (
          <>
            <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl border border-accent-soft bg-accent-wash text-accent-ink">
                  <Layers className="size-5" aria-hidden />
                </span>
                <h1 className="font-serif text-[clamp(1.85rem,4vw,2.5rem)] leading-none tracking-[-0.04em] text-ink">{title}</h1>
              </div>
              <div className="flex flex-wrap gap-2">
                {cards.length > 0 ? (
                  <>
                    <Button disabled={!workspace || !decks} size="sm" variant="ghost" className="shadow-none" onClick={() => setAnki("import")}>
                      <Upload className="size-4" aria-hidden /> {pick("Anki'den al", "Import from Anki")}
                    </Button>
                    <Button disabled={!workspace || !decks} size="sm" variant="ghost" className="shadow-none" onClick={() => setAnki("export")}>
                      <Download className="size-4" aria-hidden /> {pick("Anki'ye aktar", "Export to Anki")}
                    </Button>
                  </>
                ) : null}
                <Button disabled={!workspace || !decks} size="sm" variant="ghost" className="shadow-none" onClick={() => setGenerating(true)}>
                  <Sparkles className="size-4 text-accent" aria-hidden /> {pick("Yapay zekâyla üret", "Generate with AI")}
                </Button>
                <Button disabled={!workspace || !decks} size="sm" variant="ghost" className="border-accent-soft bg-accent-wash text-accent-ink shadow-none" onClick={() => setEditor("create")}>
                  <Plus className="size-4" aria-hidden /> {pick("Kart oluştur", "Create card")}
                </Button>
              </div>
            </header>

            {!decks || !loadedCards || !today ? <Skeleton variant="rect" height={250} /> : (
              <>
                <section className="relative mb-6 overflow-hidden rounded-3xl border border-accent-soft bg-paper-2 p-5 sm:p-7">
                  <div className="pointer-events-none absolute inset-0 [background:radial-gradient(ellipse_at_top_right,var(--color-accent-wash),transparent_70%)]" aria-hidden />
                  <div className="relative flex flex-wrap items-end justify-between gap-5">
                    <div>
                      <h2 className="font-serif text-3xl tracking-tight text-ink sm:text-[2.35rem]">{pick("Bugünkü tekrar", "Today’s review")}</h2>
                      <p className="mt-2 text-sm leading-6 text-ink-3">
                        {cards.length === 0
                          ? pick("İlk kartını oluştur, bir kaynaktan kart üret ya da Anki destelerini getir.", "Create your first card, generate a set from a source, or bring your Anki decks.")
                          : allPlan.order.length === 0
                            ? allPlan.skipped.dueOver + allPlan.skipped.newOver > 0
                              ? pick("Bugünkü çalışma sınırına ulaştın. Kalan kartlar yarın yeniden sıraya girecek.", "You’ve reached today’s study limit. Remaining cards will be available tomorrow.")
                              : pick("Şu anda sırada kart yok. Kart arşivine istediğin zaman dönebilirsin.", "Nothing is queued right now. You can browse your cards any time.")
                            : pick("Hatırla, cevabı aç ve ne kadar iyi hatırladığını işaretle.", "Recall the answer, reveal it, then rate how well you remembered.")}
                      </p>
                      {cards.length > 0 ? (
                        <dl className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
                          {[
                            { label: pick("Vadesi gelen", "Due"), count: allPlan.dueCount },
                            { label: pick("Yeni kart", "New"), count: allPlan.newCount },
                            { label: pick("Toplam", "Total"), count: cards.length },
                          ].map(({ label, count }) => (
                            <div key={label} className="flex items-baseline gap-2">
                              <dd className="order-first font-serif text-2xl tabular-nums text-ink">{count}</dd>
                              <dt className="text-sm text-ink-3">{label}</dt>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                    </div>
                    {cards.length === 0 ? (
                      <Button disabled={!workspace} variant="ghost" className="border-accent-soft bg-accent-wash text-accent-ink" onClick={() => setAnki("import")}>
                        <Upload className="size-4" aria-hidden /> {pick("Anki'den al", "Import from Anki")}
                      </Button>
                    ) : (
                      <Button
                        variant="ghost"
                        className="border-accent-soft bg-accent-wash text-accent-ink"
                        disabled={allPlan.order.length === 0}
                        onClick={startReview}
                      >
                        <Play className="size-4" aria-hidden /> {pick("Tekrara başla", "Start review")}
                        <ArrowRight className="size-4" aria-hidden />
                      </Button>
                    )}
                  </div>
                </section>

                <div className="grid gap-4 @3xl:grid-cols-[minmax(14rem,17rem)_minmax(0,1fr)]">
                  <section aria-label={pick("Desteler", "Decks")} className="min-w-0 self-start rounded-2xl border border-rule bg-paper-2 p-3">
                    <div className="mb-2 flex items-center justify-between px-1.5">
                      <h2 className="text-sm font-semibold text-ink">{pick("Desteler", "Decks")}</h2>
                      <Button size="icon-sm" variant="ghost" className="size-8 shadow-none" onClick={() => setDeckOpen(true)} aria-label={pick("Yeni deste", "New deck")}>
                        <Plus className="size-4" aria-hidden />
                      </Button>
                    </div>
                    <button type="button" aria-pressed={!deckFilter} onClick={() => { setDeckFilter(""); setPageSize(PAGE_SIZE); }}
                      className={cn("flex min-h-10 w-full items-center justify-between gap-2 rounded-lg px-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-accent", !deckFilter ? "bg-accent-wash font-semibold text-accent-ink" : "text-ink-2 hover:bg-paper-3")}
                    >
                      {pick("Tüm kartlar", "All cards")} <span className="text-xs tabular-nums">{cards.length}</span>
                    </button>
                    <ul className="mt-1 space-y-0.5">
                      {decks.map((deck) => {
                        const pool = deckCards.get(deck.id) ?? ALL_CARDS;
                        const name = pick(deck.name, deck.nameEn ?? deck.name);
                        const plan = buildSession({ cards: pool, now, dueLimit, newLimit });
                        return (
                          <li key={deck.id} className="flex items-center gap-1">
                            <button type="button" aria-pressed={deckFilter === deck.id} onClick={() => { setDeckFilter(deck.id); setPageSize(PAGE_SIZE); }}
                              className={cn("flex min-h-10 min-w-0 flex-1 items-center gap-2 rounded-lg px-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-accent", deckFilter === deck.id ? "bg-accent-wash font-semibold text-accent-ink" : "text-ink-2 hover:bg-paper-3")}
                            >
                              <span className="size-2 shrink-0 rounded-full" style={{ background: deck.color }} aria-hidden />
                              <span title={name} className="flex-1 truncate">{name}</span>
                              <span className="text-xs tabular-nums">{pool.length}</span>
                            </button>
                            {plan.order.length > 0 ? (
                              <Button size="icon-sm" variant="ghost" className="size-8 shadow-none" aria-label={pick(`Tekrarı başlat: ${name}`, `Start review: ${name}`)} title={pick(`${name} destesini tekrarla`, `Review ${name}`)} onClick={() => setPractice({ queue: plan.order, title: name })}>
                                <Play className="size-3.5" aria-hidden />
                              </Button>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                  </section>

                  <section className="min-w-0 overflow-hidden rounded-2xl border border-rule bg-paper">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-rule px-4 py-3.5 sm:px-5">
                      <h2 className="text-sm font-semibold text-ink">{pick("Kart arşivi", "Card library")}</h2>
                      <label className="flex w-full items-center gap-2 rounded-xl border border-rule bg-paper-2 px-3 focus-within:border-accent sm:w-60">
                        <Search className="size-4 shrink-0 text-ink-3" aria-hidden />
                        <input
                          type="search" value={query}
                          onChange={(event) => { setQuery(event.target.value); setPageSize(PAGE_SIZE); }}
                          aria-label={pick("Kart ara", "Search cards")} placeholder={pick("Kart ara…", "Search cards…")}
                          className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-ink-3"
                        />
                      </label>
                    </div>
                    {visible.length > 0 ? (
                      <ul className="divide-y divide-rule-soft">
                        {visible.slice(0, pageSize).map((card) => (
                          <li key={card.id}>
                            <button type="button" onClick={() => setEditor(card)} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-paper-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent sm:px-5">
                              <span className="min-w-0 flex-1">
                                {card.cloze ? <Chip className="mb-1">{pick("Boşluk doldurma", "Fill in the blank")}</Chip> : null}
                                <CardText compact className="line-clamp-2 text-sm font-medium text-ink" text={pick(card.question, card.questionEn ?? card.question)} />
                                <CardText compact className="mt-0.5 truncate text-xs text-ink-3" text={pick(card.answer, card.answerEn ?? card.answer)} />
                              </span>
                              <span className="shrink-0 text-xs text-ink-3">
                                {card.reviewCount === 0 ? pick("Yeni", "New") : card.dueAt <= now ? pick("Vadesi geldi", "Due") : new Intl.DateTimeFormat(pick("tr", "en"), { month: "short", day: "numeric" }).format(card.dueAt)}
                              </span>
                              <Pencil className="size-3.5 shrink-0 text-ink-3" aria-hidden />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="px-5 py-9 text-center text-sm text-ink-3">
                        {query.trim() ? pick("Aramana uyan kart yok.", "No cards match your search.") : pick("Burada henüz kart yok.", "There are no cards here yet.")}
                      </p>
                    )}
                    {visible.length > pageSize ? (
                      <div className="border-t border-rule p-3 text-center">
                        <Button size="sm" variant="ghost" className="shadow-none" onClick={() => setPageSize((current) => current + PAGE_SIZE)}>
                          {pick("Daha fazla göster", "Show more")}
                        </Button>
                      </div>
                    ) : null}
                  </section>
                </div>

                {cards.some((card) => card.reviewCount > 0) ? (
                  <details className="mt-5 rounded-2xl border border-rule bg-paper-2 p-4">
                    <summary className="cursor-pointer text-sm font-semibold text-ink">{pick("Tekrar aralıkları", "Review intervals")}</summary>
                    <div className="mt-3"><IntervalHistogram cards={cards} /></div>
                  </details>
                ) : null}
              </>
            )}
          </>
        )}
      </div>
      {generating ? <GenerateBatchModal open workspaceId={workspaceId} {...(requestedSource ? { initialSourceId: requestedSource } : {})} onClose={() => { setGenerating(false); dropParam("generate"); }} /> : null}
      {editor ? (
        <FlashcardEditModal open card={editor === "create" ? null : editor}
          {...(editor === "create" ? { createIn: { workspaceId, deckId: deckFilter } } : {})}
          {...(decks ? { decks } : {})}
          onClose={() => { setEditor(null); dropParam("card"); }}
        />
      ) : null}
      {anki === "import" ? (
        <AnkiImportDialog workspaceId={workspaceId} {...(workspace ? { color: workspace.color } : {})} onClose={() => setAnki(null)}
          {...(allPlan.order.length > 0 ? { onStartReview: startReview } : {})} />
      ) : null}
      {anki === "export" ? (
        <AnkiExportDialog workspaceName={workspace?.name ?? "anki"} cards={cards} decks={decks ?? []}
          {...(deckFilter ? { initialDeckId: deckFilter } : {})} onClose={() => setAnki(null)} />
      ) : null}
      {deckOpen ? <NewDeckDialog workspaceId={workspaceId} color={workspace?.color ?? "var(--color-accent)"} onClose={() => setDeckOpen(false)} /> : null}
    </AppShell>
  );
}

function NewDeckDialog({ workspaceId, color, onClose }: { workspaceId: string; color: string; onClose: () => void }) {
  const pick = useLocalePick();
  const { toast } = useToast();
  const formId = useId();
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  return (
    <Modal open onClose={onClose} title={pick("Yeni deste", "New deck")} closeOnBackdrop={!saving} closeOnEsc={!saving}
      footer={<Button type="submit" form={formId} loading={saving} disabled={!name.trim()}>{pick("Deste oluştur", "Create deck")}</Button>}
    >
      <form id={formId} onSubmit={async (event) => {
        event.preventDefault();
        if (!name.trim() || saving) return;
        setSaving(true);
        try {
          await createDeck({ workspaceId, color, name: name.trim() });
          onClose();
        } catch (error) {
          toast({ variant: "error", title: pick("Deste oluşturulamadı", "Couldn’t create deck"), description: String(error) });
          setSaving(false);
        }
      }}>
        <label className="block space-y-2 text-sm font-medium text-ink">
          <span>{pick("Deste adı", "Deck name")}</span>
          <input value={name} maxLength={120} onChange={(event) => setName(event.target.value)} autoFocus required className="min-h-11 w-full rounded-xl border border-rule-strong bg-paper px-3 focus-visible:outline-2 focus-visible:outline-accent" />
        </label>
      </form>
    </Modal>
  );
}
