"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { notFound, useParams, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useLocalePick } from "@/i18n/IntlProvider";
import { Brand } from "@/components/shell/Brand";
import { ApiStep } from "@/components/setup/ApiStep";
import { DoneStep } from "@/components/setup/DoneStep";
import { ExamplesStep } from "@/components/setup/ExamplesStep";
import { SETUP_STEP_COUNT } from "@/components/setup/SetupStepLayout";
import { WelcomeStep } from "@/components/setup/WelcomeStep";
import { markSetupComplete } from "@/lib/setup-completion";
import { cn } from "@/lib/utils/cn";

type StepId = 1 | 2 | 3 | 4;

const STEPS: {
  id: StepId;
  titleTr: string;
  titleEn: string;
  subTr: string;
  subEn: string;
}[] = [
  {
    id: 1,
    titleTr: "Hoş geldin",
    titleEn: "Welcome",
    subTr: "Kısa bir tanışma",
    subEn: "A quick introduction",
  },
  {
    id: 2,
    titleTr: "Yapay zekâ sağlayıcısı",
    titleEn: "AI provider",
    subTr: "Anahtarını bağla",
    subEn: "Connect your key",
  },
  {
    id: 3,
    titleTr: "Örnek içerik",
    titleEn: "Sample content",
    subTr: "İsteğe bağlı",
    subEn: "Optional",
  },
  {
    id: 4,
    titleTr: "Hazırsın",
    titleEn: "You're ready",
    subTr: "İlk adımını seç",
    subEn: "Pick your first move",
  },
];

export default function SetupWizardPage() {
  const params = useParams<{ step: string }>();
  const router = useRouter();
  const t = useTranslations("setup");
  const pick = useLocalePick();

  const stepNum = Number(params.step);
  if (!Number.isInteger(stepNum) || stepNum < 1 || stepNum > SETUP_STEP_COUNT) {
    notFound();
  }
  const step = stepNum as StepId;
  const current = STEPS[step - 1];

  function go(to: StepId) {
    router.push(`/setup/${to}`);
  }

  function finish() {
    markSetupComplete();
    router.push("/dashboard");
  }

  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b border-rule-soft">
        <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6 lg:px-9">
          <Brand size="sm" />
          <Link
            href="/dashboard"
            onClick={markSetupComplete}
            className="rounded-[10px] px-3 py-2 text-[13px] font-semibold text-ink-2 transition-colors duration-150 hover:bg-paper-3 hover:text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {t("atla_dashboard")}
          </Link>
        </div>
      </header>

      <div className="mx-auto grid max-w-[1160px] grid-cols-1 gap-7 px-4 py-7 sm:px-6 lg:grid-cols-[240px_minmax(0,720px)] lg:gap-16 lg:px-9 lg:py-14">
        <nav aria-label={t("kurulum_adimlari")}>
          {/* Narrow screens: a slim progress bar so the step content starts above the fold. */}
          <div className="lg:hidden">
            <div className="flex gap-1.5" aria-hidden>
              {STEPS.map((s) => (
                <span
                  key={s.id}
                  className={cn("h-1 flex-1 rounded-full", s.id <= step ? "bg-accent" : "bg-paper-4")}
                />
              ))}
            </div>
            <p className="mt-2.5 text-[13px] text-ink-3">
              <span className="font-semibold text-ink">
                {current ? pick(current.titleTr, current.titleEn) : null}
              </span>
              {" · "}
              {t("adim", { current: step, total: SETUP_STEP_COUNT })}
            </p>
          </div>

          <ol className="hidden lg:block">
            {STEPS.map((s, i) => {
              const state = s.id < step ? "done" : s.id === step ? "active" : "pending";
              const label = (
                <>
                  <span
                    className={cn(
                      "relative z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full border text-[12px] font-semibold",
                      state === "done" && "border-transparent bg-accent-wash text-accent-ink",
                      state === "active" && "border-transparent bg-action text-on-action",
                      state === "pending" && "border-rule bg-paper text-ink-3",
                    )}
                  >
                    {state === "done" ? <Check className="h-3.5 w-3.5" aria-hidden /> : s.id}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={cn(
                        "block text-[14px] font-semibold leading-5",
                        state === "pending" ? "text-ink-3" : "text-ink",
                      )}
                    >
                      {pick(s.titleTr, s.titleEn)}
                    </span>
                    <span className="mt-0.5 block text-[12.5px] leading-5 text-ink-3">
                      {pick(s.subTr, s.subEn)}
                    </span>
                  </span>
                </>
              );
              return (
                <li
                  key={s.id}
                  aria-current={state === "active" ? "step" : undefined}
                  className={cn(
                    "relative pb-5",
                    i < STEPS.length - 1 &&
                      "before:absolute before:bottom-0 before:left-[21px] before:top-[38px] before:w-px before:bg-rule",
                  )}
                >
                  {state === "done" ? (
                    <Link
                      href={`/setup/${s.id}`}
                      className="-my-1 flex items-start gap-3 rounded-[10px] px-2 py-1 transition-colors duration-150 hover:bg-paper-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      {label}
                    </Link>
                  ) : (
                    <div className="-my-1 flex items-start gap-3 px-2 py-1">{label}</div>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>

        <main>
          {step === 1 ? <WelcomeStep onContinue={() => go(2)} /> : null}
          {step === 2 ? <ApiStep onContinue={() => go(3)} onBack={() => go(1)} /> : null}
          {step === 3 ? <ExamplesStep onContinue={() => go(4)} onBack={() => go(2)} /> : null}
          {step === 4 ? <DoneStep onBack={() => go(3)} onFinish={finish} /> : null}
        </main>
      </div>
    </div>
  );
}
