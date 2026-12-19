"use client";

import { ArrowLeft } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/Button";

export const SETUP_STEP_COUNT = 4;

type HeaderProps = {
  step: number;
  title: string;
  description: string;
};

export function SetupStepHeader({ step, title, description }: HeaderProps) {
  const t = useTranslations("setup");
  return (
    <header>
      {/* Narrow screens already show the step count next to the progress bar. */}
      <p className="hidden text-[13px] font-semibold text-accent-ink lg:block">
        {t("adim", { current: step, total: SETUP_STEP_COUNT })}
      </p>
      <h1 className="mt-2 font-serif text-[30px] font-normal leading-[1.12] tracking-[-0.02em] text-ink sm:text-[40px]">
        {title}
      </h1>
      <p className="mt-3 max-w-[60ch] text-[15px] leading-[1.6] text-ink-3">
        {description}
      </p>
    </header>
  );
}

type FooterProps = {
  /** Omitted on the first step, which has nowhere to go back to. */
  onBack?: () => void;
  backDisabled?: boolean;
  /** Forward actions, laid out right-aligned next to Back. */
  children: ReactNode;
};

export function SetupStepFooter({ onBack, backDisabled = false, children }: FooterProps) {
  const t = useTranslations("setup");
  return (
    <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-rule-soft pt-5">
      {onBack ? (
        <Button variant="ghost" onClick={onBack} disabled={backDisabled}>
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden />
          {t("geri")}
        </Button>
      ) : (
        <span />
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">{children}</div>
    </div>
  );
}
