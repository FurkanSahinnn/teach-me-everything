"use client";

import Link from "next/link";
import { Archive } from "lucide-react";
import type { ReactNode } from "react";
import { useLocalePick } from "@/i18n/IntlProvider";
import { PRIMARY_LINK } from "./link-styles";

/** Every workspace is archived: say so, so it does not look like the work is gone. */
export function AllArchived({ children }: { children?: ReactNode }) {
  const pick = useLocalePick();
  return (
    <section className="rounded-3xl border border-rule bg-paper-2 px-6 py-12 text-center">
      <span className="mx-auto mb-5 grid size-14 place-items-center rounded-2xl border border-accent-soft bg-accent-wash text-accent-ink">
        <Archive className="size-7" aria-hidden />
      </span>
      <h2 className="font-serif text-3xl tracking-tight text-ink">{pick("Tüm çalışma alanların arşivde", "All your workspaces are archived")}</h2>
      <p className="mx-auto mt-3 mb-6 max-w-[45ch] text-sm text-ink-3">
        {pick("Arşivden birini geri al ya da yeni bir alan oluştur.", "Restore one from the archive, or create a new one.")}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Link href="/workspaces" className={PRIMARY_LINK}>{pick("Arşive git", "Go to the archive")}</Link>
        {children}
      </div>
    </section>
  );
}
