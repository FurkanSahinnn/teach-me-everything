"use client";

import { ArrowRight } from "lucide-react";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { SetupStepFooter, SetupStepHeader } from "@/components/setup/SetupStepLayout";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { useToast } from "@/components/ui/Toast";
import { addSetupExample } from "@/lib/db/setup-example";
import { usePrefs } from "@/stores/prefs";

type Props = {
  onContinue: () => void;
  onBack: () => void;
};

export function ExamplesStep({ onContinue, onBack }: Props) {
  const t = useTranslations("setup");
  const ts = useTranslations("setup.examples");
  const locale = usePrefs((s) => s.locale);
  const { toast } = useToast();
  const [includeExamples, setIncludeExamples] = useState(true);
  const [busy, setBusy] = useState(false);

  async function handleContinue() {
    if (!includeExamples) {
      onContinue();
      return;
    }
    setBusy(true);
    try {
      await addSetupExample(locale);
      onContinue();
    } catch (err) {
      toast({
        variant: "error",
        title: ts("title"),
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <SetupStepHeader step={3} title={ts("title")} description={ts("description")} />

      <div className="mt-7 flex items-center justify-between gap-4 rounded-[var(--radius-lg)] border border-rule bg-paper-2 px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <p className="text-[14.5px] font-semibold leading-5 text-ink">
            {ts("toggle_label")}
          </p>
          <p className="mt-1 text-[13.5px] leading-5 text-ink-3">{ts("toggle_hint")}</p>
        </div>
        <Switch
          checked={includeExamples}
          onCheckedChange={setIncludeExamples}
          disabled={busy}
          ariaLabel={ts("toggle_label")}
        />
      </div>

      <SetupStepFooter onBack={onBack} backDisabled={busy}>
        <Button variant="primary" onClick={() => void handleContinue()} loading={busy}>
          {t("devam")}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </SetupStepFooter>
    </section>
  );
}
