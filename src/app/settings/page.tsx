"use client";

import Link from "next/link";
import { Boxes, ChevronRight, GraduationCap, Palette, Plug } from "@/components/icons";
import { usePrefs } from "@/stores/prefs";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useIsTauri } from "@/hooks/useIsTauri";
import { useLocalePick } from "@/i18n/IntlProvider";
import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
} from "@/components/settings/layout/SettingsPrimitives";
import { resolveLegacySettingsHash } from "@/components/settings/layout/settings-nav";
import { AILocaleSection } from "@/components/settings/AILocaleSection";
import { AutoLaunchSection } from "@/components/settings/AutoLaunchSection";
import { LanguagePreferenceRow, ThemePreview, THEME_OPTIONS } from "@/components/settings/PreferenceRows";

export default function GeneralSettingsPage() {
  const t = useTranslations("settings");
  const pick = useLocalePick();
  const router = useRouter();
  const isTauri = useIsTauri();
  const theme = usePrefs((s) => s.theme);
  const follow = usePrefs((s) => s.themeFollowsSystem);
  const limits = usePrefs((s) => s.srs);
  const chat = usePrefs((s) => s.modelBindings.chat);
  const current = THEME_OPTIONS.find((o) => o.value === theme);
  const shortcuts = [
    { id: "learning", icon: GraduationCap, detail: pick(
      `Günde ${limits.dailyNew} yeni kart, ${limits.dailyReview} tekrar`,
      `${limits.dailyNew} new cards and ${limits.dailyReview} reviews per day`,
    ) },
    { id: "providers", icon: Plug, detail: pick("API anahtarları ve yerel bağlantılar", "API keys and local connections") },
    { id: "models", icon: Boxes, detail: pick("Sohbet", "Chat") + " · " + chat.split("::").at(-1) },
  ] as const;

  // Old single-page settings used `/settings#api`-style hashes; keep external
  // and bookmarked deep links working by forwarding them to the new routes.
  useEffect(() => {
    const href = resolveLegacySettingsHash(window.location.hash);
    if (href && href !== "/settings") router.replace(href);
  }, [router]);

  return (
    <SettingsPage
      title={t("nav.general")}
      description={pick("Bu cihazdaki tüm çalışma alanları için tercihlerini belirle.", "Set preferences for all workspaces on this device.")}
    >
      <Link href="/settings/appearance" className="group relative flex items-center justify-between gap-8 overflow-hidden rounded-lg border border-accent-soft bg-accent-wash/60 pl-5 pr-4 transition-colors hover:border-accent @xl/settings:pl-7">
        <div className="relative z-10 min-w-0 py-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-accent-ink">
            <Palette className="size-4" aria-hidden /> {t("nav.appearance")}
          </div>
          <h2 className="mt-2 font-serif text-2xl tracking-tight @xl/settings:text-3xl">
            {current && pick(current.tr, current.en)}
          </h2>
          <div className="mt-2 flex items-center gap-1 text-[13px] text-ink-2">
            {follow ? pick("Sistem temasını izliyor", "Following system theme") : pick("Temayı ve yazı tipini değiştir", "Change theme and type")}
            <ChevronRight className="size-4 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden />
          </div>
        </div>
        <div className="relative mr-2 h-16 w-20 shrink-0 @xl/settings:mr-10 @xl/settings:h-24 @xl/settings:w-44" aria-hidden>
          <div className="absolute inset-0 -translate-x-3 @xl/settings:-translate-x-7 -rotate-12 opacity-75"><ThemePreview theme={theme === "sepia" ? "github" : "sepia"} /></div>
          <div className="absolute inset-0 translate-x-2 @xl/settings:translate-x-4 rotate-12"><ThemePreview theme={theme === "dark" ? "github-light" : "dark"} /></div>
          <div className="absolute inset-0 rounded-sm shadow-[var(--shadow-medium)] transition-transform group-hover:-translate-y-1"><ThemePreview theme={theme} /></div>
        </div>
      </Link>
      <SettingsSection title={pick("Dil", "Language")}>
        <SettingsGroup>
          <LanguagePreferenceRow />
          <AILocaleSection />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title={pick("Hızlı erişim", "Quick access")}>
        <SettingsGroup>
          {shortcuts.map(({ id, icon: Icon, detail }) => (
            <Link key={id} href={`/settings/${id}`} className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-paper-3 @xl/settings:px-5">
              <Icon className="size-[18px] shrink-0 text-ink-3" aria-hidden />
              <span className="flex min-w-0 flex-1 flex-col gap-1 @xl/settings:flex-row @xl/settings:items-center @xl/settings:justify-between">
                <span className="font-medium">{t(`nav.${id}`)}</span>
                <span className="truncate text-[length:var(--type-sm)] text-ink-3">{detail}</span>
              </span>
              <ChevronRight className="size-4 shrink-0 text-ink-3" aria-hidden />
            </Link>
          ))}
        </SettingsGroup>
      </SettingsSection>
      {isTauri ? (
        <SettingsSection title={pick("Başlangıç", "Startup")}>
          <AutoLaunchSection />
        </SettingsSection>
      ) : null}
    </SettingsPage>
  );
}
