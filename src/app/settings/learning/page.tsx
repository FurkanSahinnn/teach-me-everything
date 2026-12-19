"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Minus, Plus, RotateCcw } from "@/components/icons";
import { useLocalePick } from "@/i18n/IntlProvider";
import { SettingsGroup, SettingsPage, SettingsRow, SettingsSection } from "@/components/settings/layout/SettingsPrimitives";
import { Button } from "@/components/ui/Button";
import { DEFAULT_SRS_PREFS, SRS_LIMIT_MAX, usePrefs, type SrsPrefs } from "@/stores/prefs";

function LimitControl({ field, label }: { field: keyof SrsPrefs; label: string }) {
  const pick = useLocalePick();
  const limit = usePrefs((s) => s.srs[field]);
  const save = usePrefs((s) => s.setSrsDailyLimit);
  const [draft, setDraft] = useState<string | null>(null);
  const invalid = draft !== null && (!/^\d+$/.test(draft) || Number(draft) > SRS_LIMIT_MAX);

  const current = draft !== null && !invalid ? Number(draft) : limit;

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center rounded-sm border border-rule-strong bg-paper">
        <Button size="icon-sm" variant="ghost" disabled={current === 0}
          aria-label={pick(label + " azalt", "Decrease " + label)}
          onClick={() => save(field, current - 1)}><Minus className="size-4" aria-hidden /></Button>
        <input type="text" inputMode="numeric" id={field} aria-label={label} aria-invalid={invalid}
          className="h-9 w-14 rounded-xs text-center font-semibold tabular-nums text-ink aria-invalid:text-err"
          value={draft ?? limit}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (current !== limit) save(field, current);
            setDraft(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
            if (event.key === "Escape") setDraft(null);
          }} />
        <Button size="icon-sm" variant="ghost" disabled={current >= SRS_LIMIT_MAX}
          aria-label={pick(label + " artır", "Increase " + label)}
          onClick={() => save(field, current + 1)}><Plus className="size-4" aria-hidden /></Button>
      </div>
      {invalid && <span role="alert" className="text-xs text-err">{pick(`0–${SRS_LIMIT_MAX} arası bir sayı gir.`, `Enter 0–${SRS_LIMIT_MAX}.`)}</span>}
    </div>
  );
}

export default function LearningSettingsPage() {
  const t = useTranslations("settings");
  const pick = useLocalePick();
  const { dailyNew, dailyReview } = usePrefs((s) => s.srs);
  const save = usePrefs((s) => s.setSrsDailyLimit);
  const total = dailyNew + dailyReview;
  const isDefault = dailyNew === DEFAULT_SRS_PREFS.dailyNew && dailyReview === DEFAULT_SRS_PREFS.dailyReview;

  return (
    <SettingsPage title={t("nav.learning")}
      description={pick("Her çalışma alanında bir günde kaç kart çalışacağını belirle. Sınırlar tüm desteler için ortaktır.",
        "Set the daily limits for each workspace. Decks in the same workspace share these limits.")}>
      <SettingsSection title={pick("Günlük kart sınırları", "Daily card limits")}
        action={<Button variant="ghost" size="sm" disabled={isDefault} onClick={() => {
          save("dailyNew", DEFAULT_SRS_PREFS.dailyNew);
          save("dailyReview", DEFAULT_SRS_PREFS.dailyReview);
        }}><RotateCcw className="size-4" aria-hidden />{pick("Varsayılana dön", "Restore defaults")}</Button>}>
        <SettingsGroup>
          <SettingsRow title={t("gunluk_yeni_kart")} htmlFor="dailyNew"
            description={pick("İlk defa göreceğin kartlar. Başlangıç için günde 10–30 kart deneyebilirsin.",
              "Cards you haven’t studied yet. Try 10–30 per day to start.")}
            control={<LimitControl field="dailyNew" label={t("gunluk_yeni_kart")} />} />
          <SettingsRow title={t("maksimum_gunluk_tekrar")} htmlFor="dailyReview"
            description={pick("SM-2 ile tekrar zamanı gelen kartlar. Çalışmadığın kartlar sırada kalır.",
              "Cards due for review with SM-2. Unfinished cards stay in the queue.")}
            control={<LimitControl field="dailyReview" label={t("maksimum_gunluk_tekrar")} />} />
        </SettingsGroup>
        <p role="status" className="text-sm text-ink-3">
          {total ? pick(`Günde en fazla ${total} kart. Bir grubu duraklatmak için sınırını sıfırla.`,
            `Up to ${total} cards per day. Set a limit to zero to pause that group.`)
            : pick("Günlük çalışma duraklatıldı. Başlamak için bir sınırı artır.", "Daily practice is paused. Increase either limit to resume.")}
        </p>
      </SettingsSection>
    </SettingsPage>
  );
}
