"use client";

import { useTranslations } from "next-intl";
import { Check } from "@/components/icons";
import { useLocalePick } from "@/i18n/IntlProvider";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Switch } from "@/components/ui/Switch";
import { SettingsGroup, SettingsRow, SettingsSection } from "@/components/settings/layout/SettingsPrimitives";
import { cn } from "@/lib/utils/cn";
import { type Theme, usePrefs } from "@/stores/prefs";

export const THEME_OPTIONS: { value: Theme; tr: string; en: string }[] = [
  { value: "white", tr: "Fildişi", en: "Ivory" },
  { value: "github-light", tr: "GitHub Açık", en: "GitHub Light" },
  { value: "sepia", tr: "Sepya", en: "Sepia" },
  { value: "dark", tr: "Obsidyen Koyu", en: "Obsidian Dark" },
  { value: "github", tr: "GitHub Koyu", en: "GitHub Dark" },
  { value: "dracula", tr: "Dracula", en: "Dracula" },
  { value: "monokai", tr: "Monokai Pro", en: "Monokai Pro" },
  { value: "nord", tr: "Nord", en: "Nord" },
  { value: "catppuccin", tr: "Catppuccin Mocha", en: "Catppuccin Mocha" },
  { value: "tokyo-night", tr: "Tokyo Night", en: "Tokyo Night" },
];

export function LanguagePreferenceRow() {
  const pick = useLocalePick();
  const locale = usePrefs((s) => s.locale);
  const setLocale = usePrefs((s) => s.setLocale);
  const label = pick("Arayüz dili", "Interface language");
  return (
    <SettingsRow title={label}
      description={pick("Menüler ve uygulama metinleri.", "Menus and application text.")}
      control={<SegmentedControl
        size="sm" value={locale} onChange={setLocale} ariaLabel={label}
        options={[{ value: "tr", label: "Türkçe" }, { value: "en", label: "English" }]}
      />}
    />
  );
}

/** The preview inherits the same tokens as a real window in this theme. */
export function ThemePreview({ theme }: { theme: Theme }) {
  return (
    <span data-theme={theme} aria-hidden className="flex h-full overflow-hidden rounded-sm border border-rule bg-paper">
      <span className="flex w-1/4 flex-col gap-1.5 border-r border-rule bg-paper-3 px-[4%] py-3">
        <span className="mb-1 size-2 rounded-full bg-accent" />
        <span className="h-1 rounded-full bg-ink-4/70" />
        <span className="h-1 rounded-full bg-ink-5/60" />
        <span className="h-1 w-2/3 rounded-full bg-ink-5/60" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-1.5 px-[9%]">
        <span className="flex items-center justify-between">
          <span className="font-serif text-xl leading-tight text-ink">Aa</span>
          <span className="h-2.5 w-1/3 rounded-full bg-accent" />
        </span>
        <span className="h-1 rounded-full bg-ink-4/65" />
        <span className="h-1 w-2/3 rounded-full bg-ink-5/70" />
      </span>
    </span>
  );
}

export function AppearancePreferenceRows() {
  const t = useTranslations("settings");
  const pick = useLocalePick();
  const theme = usePrefs((s) => s.theme);
  const setTheme = usePrefs((s) => s.setTheme);
  const follow = usePrefs((s) => s.themeFollowsSystem);
  const setFollow = usePrefs((s) => s.setThemeFollowsSystem);
  const density = usePrefs((s) => s.density);
  const setDensity = usePrefs((s) => s.setDensity);
  const font = usePrefs((s) => s.headingFont);
  const setFont = usePrefs((s) => s.setHeadingFont);
  const systemLabel = pick("Sistem temasını izle", "Follow system theme");
  const fontLabel = pick("Başlık yazı tipi", "Heading font");

  return (
    <>
      <SettingsSection title={t("tema")}>
        <div className="grid grid-cols-2 gap-3 @lg/settings:grid-cols-3 @3xl/settings:grid-cols-5">
          {THEME_OPTIONS.map((option) => {
            const active = theme === option.value;
            return (
              <label key={option.value} className={cn(
                "relative flex min-w-0 cursor-pointer flex-col gap-2 rounded-lg border p-1.5 transition-colors focus-within:ring-2 focus-within:ring-accent",
                active ? "border-accent bg-accent-wash text-accent-ink" : "border-rule text-ink-2 hover:border-accent hover:bg-paper-2",
              )}>
                <input type="radio" name="theme" value={option.value} className="sr-only"
                  checked={active} onChange={() => setTheme(option.value)} onClick={() => {
                    if (active && follow) setTheme(option.value);
                  }} />
                <span className="block h-20"><ThemePreview theme={option.value} /></span>
                <span className="flex flex-1 items-center justify-between gap-1 px-1.5 pb-1.5 text-xs font-medium">
                  {pick(option.tr, option.en)}
                  {active && <Check className="size-4 shrink-0" aria-hidden />}
                </span>
              </label>
            );
          })}
        </div>
        <SettingsGroup>
          <SettingsRow title={systemLabel} htmlFor="system-theme"
            description={pick("Sistemine göre Fildişi ve Obsidyen Koyu arasında geçiş yapar. Tema seçtiğinde kapanır.",
              "Switches between Ivory and Obsidian Dark. Choosing a theme turns this off.")}
            control={<Switch id="system-theme" checked={follow} onCheckedChange={setFollow} ariaLabel={systemLabel} />} />
        </SettingsGroup>
      </SettingsSection>
      <SettingsSection title={pick("Yazı ve düzen", "Type and layout")}>
        <SettingsGroup>
          <SettingsRow title={fontLabel} control={
            <SegmentedControl value={font} onChange={setFont} ariaLabel={fontLabel}
              options={[
                { value: "serif", label: <span className="font-serif text-base">Serif</span> },
                { value: "sans", label: <span className="font-sans">Sans-serif</span> },
              ]} />
          } />
          <SettingsRow title={t("yogunluk")}
            description={pick("Menülerin ve ayar satırlarının aralığını ayarla.", "Adjust spacing in menus and settings rows.")}
            control={
              <SegmentedControl size="sm" value={density} onChange={setDensity} ariaLabel={t("yogunluk")}
                options={[
                  { value: "compact", label: pick("Sıkı", "Compact") },
                  { value: "normal", label: pick("Normal", "Normal") },
                  { value: "comfy", label: pick("Ferah", "Comfy") },
                ]} />
            } />
        </SettingsGroup>
      </SettingsSection>
    </>
  );
}
