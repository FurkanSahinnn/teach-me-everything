"use client";

import { Check, Flag, GitBranch, MapPinned, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRouteParams } from "@/lib/utils/route-params";
import { useState } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { RoadmapCard } from "@/components/roadmap/RoadmapCard";
import { RoadmapWizardModal } from "@/components/roadmap/RoadmapWizardModal";
import { Button } from "@/components/ui/Button";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useRoadmapsByWorkspace, useWorkspace } from "@/lib/db/hooks";

export default function RoadmapListPage() {
  const params = useRouteParams();
  const router = useRouter();
  const pick = useLocalePick();
  const workspaceId = params.id === "_" ? undefined : params.id;
  const workspace = useWorkspace(workspaceId);
  const roadmaps = useRoadmapsByWorkspace(workspaceId);
  const [wizardOpen, setWizardOpen] = useState(false);

  const title = pick("Yol haritası", "Roadmap");

  return (
    <AppShell
      workspaceId={workspaceId}
      title={title}
      breadcrumb={
        workspace
          ? [
              pick(workspace.name, workspace.nameEn ?? workspace.name),
              title,
            ]
          : undefined
      }
    >
      <div className="@container mx-auto w-full max-w-[1110px] px-4 py-6 sm:px-6 lg:px-9 lg:py-8">
        <header className="relative grid items-center gap-5 overflow-hidden rounded-3xl border border-accent-soft bg-paper-2 p-5 sm:p-7 @2xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] @2xl:gap-8">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,var(--color-accent-wash),transparent_75%)]" aria-hidden />
          <div className="relative">
            <span className="mb-4 grid size-10 place-items-center rounded-xl border border-accent-soft bg-accent-wash text-accent-ink">
              <MapPinned className="size-5" aria-hidden />
            </span>
            <h1 className="font-serif text-[clamp(2rem,4vw,3.25rem)] leading-none tracking-tight text-ink">{title}</h1>
            <p className="mt-3 max-w-[43ch] text-sm leading-6 text-ink-3">
              {pick(
                "Öğrenmek istediğin konuyu adımlara böl. Hangi konudan başlayacağını, neyin neye bağlı olduğunu ve ne kadar ilerlediğini gör.",
                "Break a topic into study steps. See where to start, how topics depend on each other, and how far you’ve come.",
              )}
            </p>
            <Button
              variant="ghost"
              className="mt-5 border-accent-soft bg-accent-wash font-semibold text-accent-ink shadow-none"
              onClick={() => setWizardOpen(true)}
              disabled={!workspace}
            >
              <Plus className="size-4" aria-hidden />
              {pick("Yeni yol haritası", "New roadmap")}
            </Button>
          </div>
          <div
            aria-hidden
            className="relative hidden min-h-44 items-center justify-center overflow-hidden rounded-2xl border border-accent-soft bg-paper/55 bg-[radial-gradient(var(--color-rule-strong)_1px,transparent_1px)] bg-size-[18px_18px] @lg:flex @2xl:min-h-54"
          >
            <div className="relative flex items-center px-5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-accent-soft bg-accent-wash text-accent-ink"><Check className="size-5" /></span>
              <span className="h-px w-9 bg-accent @2xl:w-12" />
              <span className="grid size-12 shrink-0 place-items-center rounded-2xl border border-accent bg-paper-2 text-accent-ink ring-4 ring-accent-wash"><GitBranch className="size-5" /></span>
              <span className="h-px w-9 border-t border-dashed border-accent @2xl:w-12" />
              <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-rule-strong bg-paper-2 text-ink-3"><Flag className="size-4" /></span>
            </div>
          </div>
        </header>
        {workspaceId && roadmaps?.length ? (
          <section className="mt-7" aria-labelledby="roadmap-library">
            <h2 id="roadmap-library" className="mb-3 text-base font-semibold text-ink">
              {pick("Kayıtlı yol haritaları", "Saved roadmaps")}
            </h2>
            <div className="grid gap-3 @2xl:grid-cols-2">
              {roadmaps.map((roadmap) => (
                <RoadmapCard key={roadmap.id} workspaceId={workspaceId} roadmap={roadmap} />
              ))}
            </div>
          </section>
        ) : null}
      </div>
      {workspaceId ? (
        <RoadmapWizardModal
          open={wizardOpen}
          onClose={() => setWizardOpen(false)}
          workspaceId={workspaceId}
          onCreated={(id) => {
            setWizardOpen(false);
            router.push(`/w/${workspaceId}/roadmap/${id}`);
          }}
        />
      ) : null}
    </AppShell>
  );
}
