"use client";

import { ArrowRight, ChevronRight, FolderPlus, Layers, Settings } from "lucide-react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { SetupStepFooter, SetupStepHeader } from "@/components/setup/SetupStepLayout";
import { Button } from "@/components/ui/Button";
import { markSetupComplete } from "@/lib/setup-completion";

type Props = {
  onBack: () => void;
  onFinish: () => void;
};

export function DoneStep({ onBack, onFinish }: Props) {
  const t = useTranslations("setup");
  const ts = useTranslations("setup.done");

  const actions = [
    {
      href: "/dashboard?new=workspace",
      label: ts("action_workspace"),
      hint: ts("action_workspace_hint"),
      icon: FolderPlus,
    },
    {
      href: "/workspaces",
      label: ts("action_browse"),
      hint: ts("action_browse_hint"),
      icon: Layers,
    },
    {
      href: "/settings",
      label: ts("action_settings"),
      hint: ts("action_settings_hint"),
      icon: Settings,
    },
  ];

  return (
    <section>
      <SetupStepHeader step={4} title={ts("title")} description={ts("subtitle")} />

      <ul className="mt-7 divide-y divide-rule overflow-hidden rounded-[var(--radius-lg)] border border-rule bg-paper-2">
        {actions.map(({ href, label, hint, icon: Icon }) => (
          <li key={href}>
            <Link
              href={href}
              onClick={markSetupComplete}
              className="group flex items-center gap-3.5 px-4 py-4 transition-colors duration-150 hover:bg-paper-3 focus:outline-none focus-visible:bg-paper-3 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-5"
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] bg-accent-wash text-accent-ink">
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14.5px] font-semibold leading-5 text-ink">{label}</span>
                <span className="mt-1 block text-[13.5px] leading-5 text-ink-3">{hint}</span>
              </span>
              <ChevronRight
                className="h-4 w-4 shrink-0 text-ink-4 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-ink-2"
                aria-hidden
              />
            </Link>
          </li>
        ))}
      </ul>

      <SetupStepFooter onBack={onBack}>
        <Button variant="primary" onClick={onFinish}>
          {t("dashboarda_git")}
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Button>
      </SetupStepFooter>
    </section>
  );
}
