import type { WorkspaceRecord } from "@/lib/db/types";
import { workspaceBadgeStyle } from "@/lib/utils/workspace-colors";

export function WorkspaceBadge({ workspace }: { workspace: Pick<WorkspaceRecord, "color" | "initials"> }) {
  return (
    <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg border border-rule text-[11px] font-bold"
      style={workspaceBadgeStyle(workspace.color)}>
      {workspace.initials}
    </span>
  );
}
