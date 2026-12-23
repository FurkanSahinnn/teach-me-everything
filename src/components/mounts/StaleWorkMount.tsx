"use client";

// Marks work that a previous run left "in progress" as failed, so its retry
// actions appear. Must run before the user can start new long-running work.

import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/Toast";
import { useHydrated } from "@/hooks/useHydrated";
import { useLocalePick } from "@/i18n/IntlProvider";
import { recoverStaleWork } from "@/lib/db/recover-stale";

export function StaleWorkMount(): null {
  const pick = useLocalePick();
  const { toast } = useToast();
  // Before hydration ends `pick` still answers in the default language.
  const hydrated = useHydrated();
  const ran = useRef(false);

  useEffect(() => {
    if (!hydrated || ran.current) return;
    ran.current = true;
    recoverStaleWork(
      pick(
        "Uygulama kapandığı için işlem yarıda kaldı. Yeniden dene.",
        "Interrupted because the app was closed. Try again.",
      ),
    ).catch(() =>
      toast({
        variant: "error",
        title: pick("Yarım kalan işlemler denetlenemedi", "Could not check interrupted work"),
      }),
    );
  }, [hydrated, pick, toast]);

  return null;
}
