"use client";

import Link from "next/link";
import { ArrowRight, Check, Play } from "lucide-react";
import { useLocalePick } from "@/i18n/IntlProvider";
import { PRIMARY_LINK } from "./link-styles";

/** The dashboard's way into today's review. */
export function TodayStartBanner({ count, limited = 0 }: {
  count: number;
  /** Cards held back by the daily limit. */
  limited?: number;
}) {
  const pick = useLocalePick();

  if (count === 0) {
    return (
      <p className="mb-7 flex items-center gap-2 rounded-lg border border-rule bg-paper-2 px-5 py-4 text-sm text-ink-2">
        <Check className="size-4 shrink-0 text-accent" aria-hidden />
        {limited > 0
          ? pick("Bugünkü çalışma sınırına ulaştın. Kalan kartlar yarın sıraya girecek.", "You’ve reached today’s study limit. The rest will be ready tomorrow.")
          : pick("Şu anda tekrar edilecek kart yok. Keyfine bak.", "Nothing to review right now. Enjoy the break.")}
      </p>
    );
  }
  return (
    <div className="mb-7 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-accent-soft bg-accent-wash/50 p-5">
      <p className="text-sm text-ink-2">
        {pick("Tüm çalışma alanlarındaki kartlarını tek oturumda çalış.", "Review the cards of all your workspaces in one go.")}
      </p>
      <Link href="/today" className={PRIMARY_LINK}>
        <Play className="size-4" aria-hidden />
        {pick(`Bugün başla · ${count} kart`, `Start today · ${count} ${count === 1 ? "card" : "cards"}`)}
        <ArrowRight className="size-4" aria-hidden />
      </Link>
    </div>
  );
}
