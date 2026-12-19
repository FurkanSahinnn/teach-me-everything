"use client";

import { useTranslations } from "next-intl";

import { VaultBanner } from "@/components/settings/ApiKeyRow";
import { SettingsPage } from "@/components/settings/layout/SettingsPrimitives";
import { ProvidersManager } from "@/components/settings/providers/ProvidersManager";
import { useLocalePick } from "@/i18n/IntlProvider";

export default function ProvidersSettingsPage() {
  const t = useTranslations("settings");
  const pick = useLocalePick();

  return (
    <SettingsPage
      title={t("nav.providers")}
      description={pick(
        "Yerel araçları ve API anahtarlarını yönet. Kapattığın sağlayıcılar yeni model seçimlerinde gizlenir.",
        "Manage local tools and API keys. Disabled providers are hidden when choosing new models.",
      )}
    >
      <VaultBanner />
      <ProvidersManager />
    </SettingsPage>
  );
}
