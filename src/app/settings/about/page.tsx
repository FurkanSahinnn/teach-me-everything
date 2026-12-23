"use client";

import { useTranslations } from "next-intl";
import { ExternalLink } from "@/components/icons";
import { Brand } from "@/components/shell/Brand";
import { SettingsGroup, SettingsPage, SettingsRow } from "@/components/settings/layout/SettingsPrimitives";
import { useIsTauri } from "@/hooks/useIsTauri";
import { useLocalePick } from "@/i18n/IntlProvider";
import { isTauriEnv } from "@/lib/tauri/env";
import { useEffect, useState } from "react";
import { useToast } from "@/components/ui/Toast";

const REPO = "https://github.com/FurkanSahinnn/teach-me-everything";

function ProjectLink({ path, label }: { path: string; label: string }) {
  const { toast } = useToast();
  const pick = useLocalePick();
  const url = REPO + path;
  return (
    <a className="inline-flex items-center gap-2 text-sm font-medium text-accent-ink hover:underline"
      href={url} target="_blank" rel="noopener noreferrer" onClick={(event) => {
        if (!isTauriEnv()) return;
        event.preventDefault();
        void import("@tauri-apps/plugin-opener").then(({ openUrl }) => openUrl(url)).catch(() =>
          toast({ title: pick("Bağlantı açılamadı", "Could not open link"), description: url, variant: "error" }));
      }}>
      {label}<ExternalLink className="size-3.5" aria-hidden />
    </a>
  );
}

export default function AboutSettingsPage() {
  const t = useTranslations("settings");
  const pick = useLocalePick();
  const isTauri = useIsTauri();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    if (!isTauriEnv()) return;
    void import("@tauri-apps/api/app").then(({ getVersion }) => getVersion())
      .then(setVersion).catch(() => setVersion(null));
  }, []);
  return (
    <SettingsPage title={t("nav.about")}>
      <div className="rounded-2xl border border-rule bg-paper-2 p-6">
        <Brand size="lg" />
        <p className="mt-3 text-sm text-ink-3">{pick("Yerel depolamayı kullanan açık kaynaklı öğrenme uygulaması.", "An open-source learning app with local storage.")}</p>
      </div>
      <SettingsGroup>
        <SettingsRow title={t("surum")} control={version ? "v" + version : isTauri ? "—" : pick("Web önizlemesi", "Web preview")} />
        <SettingsRow title={pick("Lisans", "License")} control="MIT" />
        <SettingsRow title={pick("Kaynak kodu", "Source code")} control={<ProjectLink path="" label="GitHub" />} />
        <SettingsRow title={pick("Destek", "Support")} control={<ProjectLink path="/issues" label={pick("Sorun bildir", "Report an issue")} />} />
      </SettingsGroup>
    </SettingsPage>
  );
}
