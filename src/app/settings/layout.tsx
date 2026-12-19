"use client";

import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

import { AppShell } from "@/components/shell/AppShell";
import { SettingsSidebarNav } from "@/components/settings/layout/SettingsSidebarNav";
import { settingsSectionForPath } from "@/components/settings/layout/settings-nav";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  const t = useTranslations("settings");
  const section = settingsSectionForPath(usePathname());

  return (
    <AppShell
      title={t("ayarlar")}
      breadcrumb={[t("ayarlar"), t(`nav.${section.id}`)]}
      sidebar={(onNavigate) => <SettingsSidebarNav onNavigate={onNavigate} />}
      hideBottomBar
    >
      <div className="mx-auto w-full max-w-[1040px] px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
        {children}
      </div>
    </AppShell>
  );
}
