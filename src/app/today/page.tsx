"use client";

import { ExamPanel } from "@/components/exam/ExamPanel";
import { AppShell } from "@/components/shell/AppShell";
import { TodayReview } from "@/components/today/TodayReview";
import { useLocalePick } from "@/i18n/IntlProvider";

export default function TodayPage() {
  const pick = useLocalePick();
  return (
    <AppShell title={pick("Bugün", "Today")}>
      <div className="page-container">
        <div className="mx-auto w-full max-w-3xl">
          {/* Panels passed as children sit under the heading and are hidden during a session. */}
          <TodayReview>
            <ExamPanel />
          </TodayReview>
        </div>
      </div>
    </AppShell>
  );
}
