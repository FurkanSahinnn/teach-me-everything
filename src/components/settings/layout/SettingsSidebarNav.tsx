"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Search, Settings } from "@/components/icons";
import { Input } from "@/components/ui/Input";
import { useLocalePick } from "@/i18n/IntlProvider";
import { cn } from "@/lib/utils/cn";
import {
  SETTINGS_GROUPS,
  filterSettingsSections,
  settingsSectionForPath,
  type SettingsSectionId,
} from "./settings-nav";

export function SettingsSidebarNav({ onNavigate }: { onNavigate: () => void }) {
  const t = useTranslations("settings");
  const pick = useLocalePick();
  const router = useRouter();
  const active = settingsSectionForPath(usePathname()).id;
  const [query, setQuery] = useState("");
  const [back, setBack] = useState("/dashboard");
  const list = useRef<HTMLDivElement>(null);
  const labelOf = (id: SettingsSectionId) => t(`nav.${id}`);
  const visible = filterSettingsSections(query, labelOf);

  useEffect(() => {
    const href = sessionStorage.getItem("tme:settings-return");
    if (href && /^\/(w\/|workspaces(?:$|\?))/.test(href)) {
      queueMicrotask(() => setBack(href));
    }
  }, []);

  useEffect(() => {
    if (!query) list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest" });
    else list.current?.scrollTo(0, 0);
  }, [active, query]);

  function navigate() {
    setQuery("");
    onNavigate();
  }

  return (
    <nav aria-label={t("ayarlar")} className="flex h-full min-h-0 flex-col border-r border-rule bg-paper-2">
      <Link href={back} onClick={onNavigate} className="flex h-14 shrink-0 items-center gap-2 border-b border-rule px-5 text-[13px] font-medium text-ink-3 hover:bg-paper-3 hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden />
        {back === "/dashboard" ? pick("Kontrol paneli", "Dashboard") : pick("Uygulamaya dön", "Back to app")}
      </Link>
      <div className="px-4 pb-3 pt-5">
        <div className="mb-4 flex items-center gap-2.5 px-1 text-lg font-semibold tracking-tight">
          <Settings className="size-5 text-accent" aria-hidden />
          {t("ayarlar")}
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
          <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && visible[0] && !e.nativeEvent.isComposing) {
                router.push(visible[0].href);
                navigate();
              }
              if (e.key === "Escape" && query) {
                e.stopPropagation();
                setQuery("");
              }
            }}
            placeholder={t("nav_search")} aria-label={t("nav_search")} className="h-9 pl-9 text-[13px]" />
        </div>
      </div>
      <div ref={list} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3 pb-6">
        {SETTINGS_GROUPS.map((group) => {
          const items = visible.filter((s) => s.group === group);
          if (!items.length) return null;
          return (
            <div key={group}>
              {group !== "app" && (
                <div className="mb-1.5 px-3 text-xs font-semibold text-ink-3">{t(`nav_group.${group}`)}</div>
              )}
              <ul className="space-y-0.5">
                {items.map(({ id, icon: Icon, href }) => (
                  <li key={id}>
                    <Link href={href} onClick={navigate} aria-current={active === id ? "page" : undefined}
                      className={cn("flex min-h-[var(--row)] items-center gap-3 rounded-sm px-3 py-1.5 text-[length:var(--type-sm)] transition-colors",
                        active === id ? "bg-accent-wash font-semibold text-accent-ink" : "text-ink-2 hover:bg-paper-3 hover:text-ink")}>
                      <Icon className={cn("size-4 shrink-0", active === id ? "text-accent" : "text-ink-3")} aria-hidden />
                      {labelOf(id)}
                      {active === id && <span aria-hidden className="ml-auto size-1.5 rounded-full bg-accent" />}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
        {!visible.length && <p role="status" className="px-3 text-sm text-ink-3">{t("nav_no_match")}</p>}
      </div>
    </nav>
  );
}
