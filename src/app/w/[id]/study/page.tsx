"use client";

import { FolderX } from "lucide-react";
import { AppShell } from "@/components/shell/AppShell";
import { StudyPlanView } from "@/components/study/StudyPlanView";
import { EmptyState } from "@/components/ui/EmptyState";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useWorkspace } from "@/lib/db/hooks";
import { useRouteParams } from "@/lib/utils/route-params";

export default function StudyPlanPage() {
  const params = useRouteParams<{ id: string }>();
  const pick = useLocalePick();
  const workspaceId = params.id === "_" ? undefined : params.id;
  const workspace = useWorkspace(workspaceId);
  const title = pick("Ders planı", "Study plan");

  return (
    <AppShell
      workspaceId={workspaceId}
      title={title}
      breadcrumb={workspace ? [pick(workspace.name, workspace.nameEn ?? workspace.name), title] : undefined}
    >
      <div className="mx-auto w-full max-w-[860px] px-4 py-6 sm:px-6 lg:py-8">
        {workspaceId && workspace === null ? (
          <EmptyState
            icon={<FolderX />}
            title={pick("Çalışma alanı bulunamadı", "Workspace not found")}
            description={pick("Silinmiş olabilir.", "It may have been deleted.")}
            action={{ label: pick("Çalışma alanları", "Workspaces"), href: "/workspaces" }}
          />
        ) : null}
        {workspaceId && workspace ? (
          <StudyPlanView
            key={workspaceId}
            workspaceId={workspaceId}
            workspace={{
              name: workspace.name,
              ...(workspace.goal !== undefined ? { goal: workspace.goal } : {}),
            }}
          />
        ) : null}
      </div>
    </AppShell>
  );
}
