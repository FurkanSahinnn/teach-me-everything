"use client";

import { notFound, useSearchParams } from "next/navigation";
import { useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { QuizSession } from "@/components/quiz/QuizSession";
import { QuizSetup } from "@/components/quiz/QuizSetup";
import { QuizSummary } from "@/components/quiz/QuizSummary";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useSources, useWorkspace } from "@/lib/db/hooks";
import type { SourceRecord } from "@/lib/db/types";
import { useRouteParams } from "@/lib/utils/route-params";

type View = { kind: "setup" } | { kind: "session" | "summary"; id: string };
const NO_SOURCES: SourceRecord[] = [];

export default function QuizPage() {
  const { id: workspaceId } = useRouteParams<{ id: string }>();
  const workspace = useWorkspace(workspaceId);
  const sources = useSources(workspaceId) ?? NO_SOURCES;
  const pick = useLocalePick();
  // `?session=<id>` opens a quiz created elsewhere (study material from a notes folder).
  const searchParams = useSearchParams();
  const requested = searchParams.get("session");
  // `?source=<id>` comes from "Take a quiz" on a new source. The setup screen
  // starts on the first ready source, so that one goes first.
  const wanted = searchParams.get("source");
  const ordered = wanted ? [...sources].sort((a, b) => Number(b.id === wanted) - Number(a.id === wanted)) : sources;
  const [view, setView] = useState<View>(() => requested ? { kind: "session", id: requested } : { kind: "setup" });
  if (workspace === null) notFound();

  function start(id: string) {
    setView({ kind: "session", id });
  }

  function close() {
    setView({ kind: "setup" });
  }

  return (
    <AppShell workspaceId={workspaceId} breadcrumb={[pick(workspace?.name ?? "", workspace?.nameEn ?? workspace?.name ?? ""), "Quiz"]}>
      <div className="@container mx-auto max-w-[1110px] px-4 py-6 sm:px-6 lg:px-9 lg:py-8">
        {view.kind === "setup" ? (
          <QuizSetup workspaceId={workspaceId} sources={ordered} onStart={start}
            onResume={(id, finished) => setView({ kind: finished ? "summary" : "session", id })}
          />
        ) : view.kind === "session" ? (
          <QuizSession key={view.id} sessionId={view.id} onClose={close} onFinish={() => setView({ kind: "summary", id: view.id })} />
        ) : (
          <QuizSummary key={view.id} sessionId={view.id} onClose={close} onRetry={start} />
        )}
      </div>
    </AppShell>
  );
}
