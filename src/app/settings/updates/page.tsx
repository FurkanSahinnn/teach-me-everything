"use client";

import { useTranslations } from "next-intl";
import { useIsTauri } from "@/hooks/useIsTauri";
import { useLocalePick } from "@/i18n/IntlProvider";
import { SettingsPage, SettingsSection } from "@/components/settings/layout/SettingsPrimitives";
import { UpdatesSection } from "@/components/settings/UpdatesSection";

export default function UpdatesSettingsPage() {
  const t = useTranslations("settings");
  const pick = useLocalePick();
  const isTauri = useIsTauri();
  return (
    <SettingsPage
      title={t("nav.updates")}
      description={pick(
        "Uygulama sürümü ve güncelleme denetimi.",
        "App version and update checks.",
      )}
    >
      <SettingsSection>
        {isTauri ? <UpdatesSection /> : (
          <p className="rounded-xl border border-rule bg-paper-2 p-5 text-sm text-ink-2">
            {pick("Güncellemeleri masaüstü uygulamasından denetleyebilirsin.", "Open the desktop app to check for updates.")}
          </p>
        )}
      </SettingsSection>
    </SettingsPage>
  );
}
