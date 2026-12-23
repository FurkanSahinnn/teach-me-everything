"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useLocalePick } from "@/i18n/IntlProvider";
import { ChevronDown, Sparkles } from "@/components/icons";
import { useToast } from "@/components/ui/Toast";
import {
  SettingsGroup,
  SettingsPage,
  SettingsSection,
} from "@/components/settings/layout/SettingsPrimitives";
import { SETTINGS_PROVIDERS } from "@/components/settings/ApiKeyRow";
import {
  ChatModelRow,
  ModelRow,
  QuickStartRow,
} from "@/components/settings/ModelBindingRows";
import { useApiKeyManager } from "@/hooks/useApiKeyManager";
import { filterInstalledEmbedOptions, listChatOptions, listEmbedOptions } from "@/lib/ai/model-options";
import { listInstalledEmbedModels } from "@/lib/embed-local/install";
import { filterEnabledChatOptions } from "@/lib/ai/provider-catalog";
import { type ModelBindings, usePrefs } from "@/stores/prefs";

export default function ModelsSettingsPage() {
  const t = useTranslations("settings");
  const pick = useLocalePick();

  // Quick-start writes keys for gemini / groq / openrouter / ollama beyond the
  // wizard's classic 4, so this page needs the wider provider list too.
  const keys = useApiKeyManager(SETTINGS_PROVIDERS);

  const modelBindings = usePrefs((s) => s.modelBindings);
  const setModelBinding = usePrefs((s) => s.setModelBinding);
  const { toast } = useToast();

  const [installedEmbedIds, setInstalledEmbedIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let active = true;
    void listInstalledEmbedModels().then((models) => {
      if (active) setInstalledEmbedIds(new Set(models.map((model) => model.modelId)));
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  function chooseModel(task: keyof ModelBindings, value: string) {
    const previous = modelBindings[task];
    if (previous === value) return;
    setModelBinding(task, value);
    toast({
      title: pick("Model kaydedildi", "Model saved"),
      description: value.split("::").at(-1) ?? value,
      variant: "success",
      action: {
        label: pick("Geri al", "Undo"),
        onClick: () => {
          if (usePrefs.getState().modelBindings[task] === value) setModelBinding(task, previous);
        },
      },
    });
  }

  // listChatOptions / listEmbedOptions are pure derivations of PROVIDER_PRESETS
  // + EMBED_PRESETS — memoising keeps badge re-renders cheap on every prefs
  // store tick.
  const disabledProviders = usePrefs((s) => s.disabledProviders);
  const boundBindings = useMemo(() => Object.values(modelBindings), [modelBindings]);
  const enabledOnly = useMemo(() => {
    const disabled = new Set(disabledProviders);
    return <T extends { presetId: string }>(options: readonly T[]) =>
      filterEnabledChatOptions(options, disabled, boundBindings);
  }, [disabledProviders, boundBindings]);
  const chatOptions = useMemo(() => enabledOnly(listChatOptions({ requireToolUse: true })), [enabledOnly]);
  const summaryOptions = useMemo(() => enabledOnly(listChatOptions()), [enabledOnly]);
  const embedOptions = useMemo(() => listEmbedOptions(), []);
  // Hide retired/deprecated embedders from NEW selection, but keep the one the
  // user is currently bound to visible so the picker reflects their choice.
  const visibleEmbedOptions = useMemo(
    () =>
      filterInstalledEmbedOptions(embedOptions, installedEmbedIds, modelBindings.embedPresetId).filter(
        (o) => !o.deprecated || o.id === modelBindings.embedPresetId,
      ),
    [embedOptions, installedEmbedIds, modelBindings.embedPresetId],
  );

  const groups = [
    {
      title: pick("Çalışma araçları", "Study tools"),
      tasks: [
        ["chat", pick("Sohbet", "Chat"), pick("Araç kullanabilen modeller listelenir.", "Only models that support tools are listed.")],
        ["summary", pick("Özet ve dersler", "Summaries and lessons"), pick("Özetler, ders içerikleri ve kavram çıkarımı.", "Summaries, lessons and concept extraction.")],
        ["quick", pick("Hızlı görevler", "Quick tasks"), pick("Etiket ve başlık gibi kısa metinler.", "Short text such as tags and titles.")],
        ["flashcardGen", pick("Kart üretimi", "Flashcard generation"), pick("Kaynaklardan ve yol haritasından kart hazırlar.", "Creates flashcards from sources and roadmap topics.")],
        ["roadmapGen", pick("Yol haritası", "Roadmap"), pick("Öğrenme adımlarını ve alt konuları planlar.", "Plans study steps and subtopics.")],
      ],
    },
    {
      title: pick("Makale analizi", "Article analysis"),
      tasks: [
        ["analysisExtract", pick("Çıkarım", "Extraction"), pick("Uzun makalelerin bölümlerini özetler.", "Extracts section notes from long papers.")],
        ["analysisSynthesize", pick("Sentez", "Synthesis"), pick("Okuma dosyasını ve asistan yanıtlarını yazar.", "Writes the reading brief and assistant responses.")],
        ["analysisCritique", pick("Eleştiri", "Critique"), pick("Varsayımları ve sınırlılıkları inceler.", "Examines assumptions and limitations.")],
      ],
    },
  ] as const;

  return (
    <SettingsPage title={t("varsayilan_modeller")}
      description={pick("Her görev için bir model seç. Seçimlerin hemen kaydedilir.", "Choose a model for each task. Changes are saved immediately.")}>
      <details className="group rounded-lg border border-rule bg-paper-2">
        <summary className="flex list-none items-center gap-3 px-5 py-4 text-sm font-medium">
          <Sparkles className="size-4 shrink-0 text-accent" aria-hidden />
          {pick("Hızlı başlangıç ile tüm görevleri ayarla", "Configure all tasks with Quick start")}
          <ChevronDown className="ml-auto size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <QuickStartRow keys={keys} />
      </details>
      {groups.map(({ title, tasks }) => (
        <SettingsSection key={title} title={title}>
          <SettingsGroup>
            {tasks.map(([task, label, hint]) => (
              <ChatModelRow key={task} label={label} hint={hint} value={modelBindings[task]}
                onChange={(v) => chooseModel(task, v)}
                options={task === "chat" ? chatOptions : summaryOptions} keys={keys} />
            ))}
          </SettingsGroup>
        </SettingsSection>
      ))}
      <SettingsSection title={pick("Kaynaklar", "Sources")}>
        <SettingsGroup>
          <ModelRow label={pick("Arama modeli (embedding)", "Search model (embedding)")}
            value={modelBindings.embedPresetId}
            onChange={(v) => chooseModel("embedPresetId", v)}
            options={visibleEmbedOptions}
            hint={pick("Yeni kaynaklar için geçerlidir. Mevcut kaynakları Arama dizini sayfasından yeniden işle.",
              "Applies to new sources. Reprocess existing sources from the Search index page.")} />
        </SettingsGroup>
      </SettingsSection>
    </SettingsPage>
  );
}
