"use client";

import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { archiveWorkspace, unarchiveWorkspace } from "@/lib/db/workspaces";

/** Archive and restore with their feedback. Nothing is lost either way, so
 *  neither asks first. */
export function useWorkspaceArchive(): {
  archive: (id: string) => Promise<void>;
  restore: (id: string) => Promise<void>;
} {
  const pick = useLocalePick();
  const { toast } = useToast();
  const failed = (title: string, cause: unknown): void => {
    toast({ variant: "error", title, description: cause instanceof Error ? cause.message : String(cause) });
  };

  async function restore(id: string): Promise<void> {
    try {
      await unarchiveWorkspace(id);
    } catch (cause) {
      failed(pick("Arşivden çıkarılamadı", "Couldn’t restore"), cause);
    }
  }

  async function archive(id: string): Promise<void> {
    try {
      await archiveWorkspace(id);
      toast({
        variant: "success",
        title: pick("Çalışma alanı arşivlendi", "Workspace archived"),
        action: { label: pick("Geri al", "Undo"), onClick: () => void restore(id) },
      });
    } catch (cause) {
      failed(pick("Arşivlenemedi", "Couldn’t archive"), cause);
    }
  }

  return { archive, restore };
}
