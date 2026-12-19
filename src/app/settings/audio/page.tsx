"use client";

import { useTranslations } from "next-intl";
import { useLocalePick } from "@/i18n/IntlProvider";
import { SettingsPage, SettingsSection } from "@/components/settings/layout/SettingsPrimitives";
import { PodcastFeatureSection } from "@/components/settings/PodcastFeatureSection";
import { TtsProviderSection } from "@/components/settings/TtsProviderSection";

export default function AudioSettingsPage() {
  const t = useTranslations("settings");
  const pick = useLocalePick();
  return (
    <SettingsPage
      title={t("nav.audio")}
      description={pick(
        "Sesli özet oluşturmayı yönet ve metni seslendirecek sağlayıcıyı seç.",
        "Manage audio overview creation and choose a text-to-speech provider.",
      )}
    >
      <SettingsSection>
        <PodcastFeatureSection />
      </SettingsSection>
      <SettingsSection>
        <TtsProviderSection />
      </SettingsSection>
    </SettingsPage>
  );
}
