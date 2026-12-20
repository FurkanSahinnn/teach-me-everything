"use client";

import { useTranslations } from "next-intl";
import { useLocalePick } from "@/i18n/IntlProvider";
import { SettingsPage, SettingsSection } from "@/components/settings/layout/SettingsPrimitives";
import { BackupSection } from "@/components/settings/BackupSection";
import { ObsidianImport } from "@/components/obsidian/ObsidianImport";
import { QuotaSection } from "@/components/settings/QuotaSection";

export default function DataSettingsPage() {
  const t = useTranslations("settings");
  const pick = useLocalePick();
  return (
    <SettingsPage
      title={t("nav.data")}
      description={pick(
        "Depolama alanını kontrol et, yedek al veya bir yedeği geri yükle. API anahtarların yedek dosyasına eklenmez.",
        "Check storage usage, make a backup or restore one. Backups exclude API keys.",
      )}
    >
      <SettingsSection>
        <ObsidianImport />
        <BackupSection />
        <QuotaSection />
      </SettingsSection>
    </SettingsPage>
  );
}
