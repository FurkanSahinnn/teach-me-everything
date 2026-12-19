"use client";

import { ArrowRight, BookOpen, Lock, Sparkles } from "lucide-react";
import { useTranslations } from "next-intl";
import { SetupStepHeader } from "@/components/setup/SetupStepLayout";
import { Button } from "@/components/ui/Button";

type Props = {
  onContinue: () => void;
};

export function WelcomeStep({ onContinue }: Props) {
  const ts = useTranslations("setup.welcome");

  const highlights = [
    { id: "generate", icon: Sparkles, title: ts("bullet1_title"), text: ts("bullet1") },
    { id: "review", icon: BookOpen, title: ts("bullet2_title"), text: ts("bullet2") },
    { id: "private", icon: Lock, title: ts("bullet3_title"), text: ts("bullet3") },
  ];

  return (
    <section>
      <SetupStepHeader step={1} title={ts("title")} description={ts("subtitle")} />

      <ul className="mt-7 divide-y divide-rule overflow-hidden rounded-[var(--radius-lg)] border border-rule bg-paper-2">
        {highlights.map(({ id, icon: Icon, title, text }) => (
          <li key={id} className="flex items-start gap-3.5 px-4 py-4 sm:px-5">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-accent-wash text-accent-ink">
              <Icon className="h-4 w-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[14.5px] font-semibold leading-5 text-ink">{title}</p>
              <p className="mt-1 text-[13.5px] leading-5 text-ink-3">{text}</p>
            </div>
          </li>
        ))}
      </ul>

      <div className="mt-7 flex">
        <Button variant="primary" size="lg" onClick={onContinue}>
          {ts("cta")}
          <ArrowRight className="h-4 w-4" aria-hidden />
        </Button>
      </div>
    </section>
  );
}
