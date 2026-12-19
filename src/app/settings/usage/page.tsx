"use client";

import { useTranslations } from "next-intl";

import { CostSection } from "@/components/settings/CostSection";
import { SettingsPage, SettingsSection } from "@/components/settings/layout/SettingsPrimitives";
import { UsageView } from "@/components/settings/usage/UsageView";
import { useLocalePick } from "@/i18n/IntlProvider";

export default function UsageSettingsPage() {
  const t = useTranslations("settings");
  const pick = useLocalePick();
  return (
    <SettingsPage
      title={t("nav.usage")}
      description={pick(
        "Claude Code ve Codex abonelik sınırlarını, token kullanımını ve tahmini API maliyetini incele. Kullanım günlükleri bu cihazda kalır.",
        "Review your Claude Code and Codex limits, token usage and estimated API costs. Usage logs stay on this device.",
      )}
    >
      <UsageView />
      <SettingsSection title={pick("Uygulama içi kullanım", "In-app usage")}>
        <CostSection />
      </SettingsSection>
    </SettingsPage>
  );
}
