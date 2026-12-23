"use client";

import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";

/** Run a change to the plan and tell the user when it did not stick. */
export function useStudyAction(): (action: () => Promise<unknown>) => void {
  const pick = useLocalePick();
  const { toast } = useToast();
  return (action) => {
    action().catch((error: unknown) =>
      toast({
        variant: "error",
        title: pick("Değişiklik kaydedilemedi", "Could not save the change"),
        description: error instanceof Error ? error.message : String(error),
      }),
    );
  };
}
