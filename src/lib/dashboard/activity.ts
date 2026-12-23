import type {
  ChatMessageRecord,
  FlashcardRecord,
  HighlightRecord,
  ReviewLogRecord,
  SourceRecord,
  WorkspaceRecord,
} from "@/lib/db/types";
import type { QuizSessionRecord } from "@/lib/quiz/types";

export type TodayItemKind =
  | "due"
  | "review"
  | "source"
  | "highlight"
  | "quiz";

export type TodayItem = {
  id: TodayItemKind;
  kind: TodayItemKind;
  title: string;
  titleEn: string;
  note: string;
  noteEn: string;
  time: string;
  count: number;
};

export type ActivityItemKind =
  | "source"
  | "review"
  | "highlight"
  | "chat"
  | "quiz";

export type ActivityItem = {
  workspaceId: string;
  id: string;
  kind: ActivityItemKind;
  title: string;
  titleEn: string;
  meta: string;
  metaEn: string;
  at: number;
};

export type DashboardActivityInput = {
  /** When given, cards of archived workspaces are not counted as due. */
  workspaces?: Pick<WorkspaceRecord, "id" | "archivedAt">[];
  flashcards: FlashcardRecord[];
  reviewLogs: ReviewLogRecord[];
  sources: SourceRecord[];
  highlights: HighlightRecord[];
  chatMessages: ChatMessageRecord[];
  quizSessions: QuizSessionRecord[];
};

export type DashboardActivity = {
  today: TodayItem[];
  recent: ActivityItem[];
};

function startOfLocalDay(ts: number): number {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function isWithinToday(ts: number | undefined, now: number): boolean {
  if (typeof ts !== "number") return false;
  // Compare calendar days: a day with a DST change is not 24 hours long.
  return startOfLocalDay(ts) === startOfLocalDay(now);
}

function timeLabel(ts: number, now: number): string {
  const diff = Math.max(0, now - ts);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

function agoLabel(ts: number, now: number): { meta: string; metaEn: string } {
  const label = timeLabel(ts, now);
  if (label === "now") return { meta: "az önce", metaEn: "just now" };
  const unit = { m: "dk", h: "sa", d: "gün" }[label.slice(-1) as "m" | "h" | "d"];
  return { meta: `${label.slice(0, -1)} ${unit} önce`, metaEn: `${label} ago` };
}

function countLabel(count: number, trSingular: string, trPlural: string): string {
  return `${count} ${count === 1 ? trSingular : trPlural}`;
}

function countLabelEn(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export function buildDashboardActivity(
  input: DashboardActivityInput,
  now: number,
  limit = 8,
): DashboardActivity {
  const archived = new Set(
    input.workspaces?.filter((workspace) => workspace.archivedAt !== null).map((workspace) => workspace.id),
  );
  const dueFlashcards = input.flashcards.filter((card) => card.dueAt <= now && !archived.has(card.workspaceId));
  const reviewsToday = input.reviewLogs.filter((log) =>
    isWithinToday(log.reviewedAt, now),
  );
  const sourcesToday = input.sources.filter((source) =>
    isWithinToday(source.createdAt, now),
  );
  const highlightsToday = input.highlights.filter((highlight) =>
    isWithinToday(highlight.createdAt, now),
  );
  const quizzesToday = input.quizSessions.filter((session) =>
    isWithinToday(session.finishedAt ?? session.startedAt, now),
  );

  const today: TodayItem[] = [];
  if (dueFlashcards.length > 0) {
    today.push({
      id: "due",
      kind: "due",
      title: countLabel(dueFlashcards.length, "kart sırada", "kart sırada"),
      titleEn: countLabelEn(dueFlashcards.length, "card due", "cards due"),
      note: "Tekrar kuyruğu güncel",
      noteEn: "Review queue is current",
      time: "now",
      count: dueFlashcards.length,
    });
  }
  if (reviewsToday.length > 0) {
    today.push({
      id: "review",
      kind: "review",
      title: countLabel(reviewsToday.length, "tekrar tamamlandı", "tekrar tamamlandı"),
      titleEn: countLabelEn(reviewsToday.length, "review completed", "reviews completed"),
      note: "Bugünkü çalışma",
      noteEn: "Today's study",
      time: timeLabel(Math.max(...reviewsToday.map((r) => r.reviewedAt)), now),
      count: reviewsToday.length,
    });
  }
  if (sourcesToday.length > 0) {
    today.push({
      id: "source",
      kind: "source",
      title: countLabel(sourcesToday.length, "kaynak eklendi", "kaynak eklendi"),
      titleEn: countLabelEn(sourcesToday.length, "source added", "sources added"),
      note: sourcesToday[0]?.title ?? "Yeni kaynak",
      noteEn: sourcesToday[0]?.titleEn ?? sourcesToday[0]?.title ?? "New source",
      time: timeLabel(Math.max(...sourcesToday.map((s) => s.createdAt)), now),
      count: sourcesToday.length,
    });
  }
  if (highlightsToday.length > 0) {
    today.push({
      id: "highlight",
      kind: "highlight",
      title: countLabel(highlightsToday.length, "alıntı eklendi", "alıntı eklendi"),
      titleEn: countLabelEn(highlightsToday.length, "highlight", "highlights"),
      note: "Bugün işaretlenen pasajlar",
      noteEn: "Passages marked today",
      time: timeLabel(Math.max(...highlightsToday.map((h) => h.createdAt)), now),
      count: highlightsToday.length,
    });
  }
  if (quizzesToday.length > 0) {
    today.push({
      id: "quiz",
      kind: "quiz",
      title: countLabel(quizzesToday.length, "quiz oturumu", "quiz oturumu"),
      titleEn: countLabelEn(quizzesToday.length, "quiz session", "quiz sessions"),
      note: "Quiz aktivitesi",
      noteEn: "Quiz activity",
      time: timeLabel(
        Math.max(...quizzesToday.map((q) => q.finishedAt ?? q.startedAt)),
        now,
      ),
      count: quizzesToday.length,
    });
  }

  // Avoid filling the activity feed with individual answers from a single study day.
  const reviews = new Map<string, { latest: ReviewLogRecord; count: number }>();
  for (const log of input.reviewLogs) {
    const key = `${log.workspaceId}:${startOfLocalDay(log.reviewedAt)}`;
    const group = reviews.get(key);
    if (!group) {
      reviews.set(key, { latest: log, count: 1 });
    } else {
      group.count++;
      if (log.reviewedAt > group.latest.reviewedAt) group.latest = log;
    }
  }

  const recent: ActivityItem[] = [
    ...input.sources.map((source) => ({
      id: `source:${source.id}`,
      workspaceId: source.workspaceId,
      kind: "source" as const,
      title: `${source.title} eklendi`,
      titleEn: `${source.titleEn ?? source.title} added`,
      ...agoLabel(source.createdAt, now),
      at: source.createdAt,
    })),
    ...Array.from(reviews.values(), ({ latest: log, count }) => ({
      id: `review:${log.id}`,
      workspaceId: log.workspaceId,
      kind: "review" as const,
      title: `${count} tekrar tamamlandı`,
      titleEn: countLabelEn(count, "review completed", "reviews completed"),
      ...agoLabel(log.reviewedAt, now),
      at: log.reviewedAt,
    })),
    ...input.highlights.map((highlight) => ({
      id: `highlight:${highlight.id}`,
      workspaceId: highlight.workspaceId,
      kind: "highlight" as const,
      title: "Alıntı eklendi",
      titleEn: "Highlight added",
      meta: `${highlight.text.slice(0, 64)}${highlight.text.length > 64 ? "..." : ""}`,
      metaEn: agoLabel(highlight.createdAt, now).metaEn,
      at: highlight.createdAt,
    })),
    ...input.chatMessages
      .filter((message) => message.role === "assistant" && message.content.trim())
      .map((message) => ({
        id: `chat:${message.id}`,
        workspaceId: message.workspaceId,
        kind: "chat" as const,
        title: "Sohbet yanıtı geldi",
        titleEn: "Chat answer received",
        meta: `${message.content.slice(0, 64)}${message.content.length > 64 ? "..." : ""}`,
        metaEn: agoLabel(message.createdAt, now).metaEn,
        at: message.createdAt,
      })),
    ...input.quizSessions.map((session) => {
      const at = session.finishedAt ?? session.startedAt;
      const pct =
        typeof session.score === "number" ? ` · ${Math.round(session.score * 100)}%` : "";
      return {
        id: `quiz:${session.id}`,
        workspaceId: session.workspaceId,
        kind: "quiz" as const,
        title: "Quiz oturumu",
        titleEn: "Quiz session",
        meta: `${session.items.length} soru${pct}`,
        metaEn: `${session.items.length} questions${pct}`,
        at,
      };
    }),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, limit);

  return { today, recent };
}
