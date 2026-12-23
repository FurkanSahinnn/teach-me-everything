"use client";

import { workspaceBadgeStyle } from "@/lib/utils/workspace-colors";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Layers, PanelLeftClose, PanelLeftOpen, Plus } from "@/components/icons";
import { Brand } from "@/components/shell/Brand";
import { FOOTER_NAV, PRIMARY_NAV, WORKSPACE_GROUPS, WORKSPACE_NAV, resolveHref, type NavItem } from "@/lib/fixtures/navigation";
import { usePrefs } from "@/stores/prefs";
import { useWorkspaces } from "@/lib/db/hooks";
import { useLocalePick } from "@/i18n/IntlProvider";
import { cn } from "@/lib/utils/cn";

type SidebarProps = {
  workspaceId?: string | undefined;
  onNavigate?: () => void;
  collapsed?: boolean;
  onCollapsedChange?: () => void;
};

export function Sidebar({ workspaceId, onNavigate = () => {}, collapsed = false, onCollapsedChange }: SidebarProps) {
  const pathname = usePathname().replace(/\/$/, "");
  const pick = useLocalePick();
  const audioEnabled = usePrefs((s) => s.podcastFeatureEnabled);
  const allWorkspaces = useWorkspaces(true) ?? [];
  const workspaces = allWorkspaces.filter((w) => w.archivedAt === null);
  // An archived workspace can still be opened by link.
  const active = allWorkspaces.find((w) => w.id === workspaceId);
  const recent = workspaces.filter((w) => w.id !== workspaceId).slice(0, 5);
  const toggle = collapsed ? pick("Kenar çubuğunu aç", "Expand sidebar") : pick("Kenar çubuğunu daralt", "Collapse sidebar");

  useEffect(() => {
    if (pathname === "/workspaces" || pathname === "/dashboard" || pathname === "/today" || pathname.startsWith("/w/")) {
      sessionStorage.setItem("tme:settings-return", pathname + (workspaceId ? window.location.search : ""));
    }
  }, [pathname, workspaceId]);

  function row(selected: boolean) {
    return cn(
      "group flex min-h-[var(--row)] items-center gap-3 rounded-sm py-1.5 text-[length:var(--type-sm)] transition-colors",
      collapsed ? "justify-center px-1" : "px-3",
      selected ? "bg-accent-wash font-semibold text-accent-ink" : "text-ink-2 hover:bg-paper-3 hover:text-ink",
    );
  }

  function itemLink(item: NavItem) {
    const href = resolveHref(item, workspaceId);
    const selected = pathname === href || (item.key !== "workspace" && pathname.startsWith(href + "/"));
    const label = pick(item.label, item.labelEn);
    const Icon = item.icon;
    return (
      <Link key={href} href={href} onClick={onNavigate} title={label} aria-label={label}
        aria-current={selected ? "page" : undefined} className={row(selected)}>
        <Icon aria-hidden className={cn("size-[17px] shrink-0", selected ? "text-accent" : "text-ink-3 group-hover:text-ink")} />
        {!collapsed && <span className="truncate">{label}</span>}
      </Link>
    );
  }

  const pages = WORKSPACE_NAV.filter((item) => item.key !== "audio" || audioEnabled);
  const all = pick("Çalışma alanları", "Workspaces");
  const create = pick("Yeni çalışma alanı", "New workspace");
  return (
    <div className="flex h-full w-full flex-col overflow-hidden border-r border-rule bg-paper-2">
      <div className={cn("flex shrink-0 items-center border-b border-rule", collapsed ? "flex-col gap-2 py-3" : "h-14 justify-between gap-1 pl-4 pr-2")}>
        <Link href="/dashboard" onClick={onNavigate} className="inline-flex min-w-0" aria-label="Teach Me Everything">
          <Brand size="sm" showWordmark={!collapsed} className="min-w-0" />
        </Link>
        {onCollapsedChange && (
          <button type="button" onClick={onCollapsedChange} className="grid size-8 shrink-0 place-items-center rounded-sm text-ink-3 hover:bg-paper-3 hover:text-ink"
            title={toggle} aria-label={toggle}>
            {collapsed ? <PanelLeftOpen className="size-4" aria-hidden /> : <PanelLeftClose className="size-4" aria-hidden />}
          </button>
        )}
      </div>
      <nav aria-label={pick("Ana menü", "Main navigation")} className="min-h-0 flex-1 space-y-5 overflow-auto px-3 py-4">
        <div className="space-y-0.5">
          {PRIMARY_NAV.map(itemLink)}
          <Link href="/workspaces" onClick={onNavigate} title={all} aria-label={all}
            aria-current={pathname === "/workspaces" ? "page" : undefined} className={row(pathname === "/workspaces")}>
            <Layers className={cn("size-[17px] shrink-0", pathname === "/workspaces" ? "text-accent" : "text-ink-3")} aria-hidden />
            {!collapsed && <><span className="truncate">{all}</span><span aria-hidden className="ml-auto text-xs tabular-nums text-ink-3">{workspaces.length}</span></>}
          </Link>
        </div>
        {workspaceId && (
          <div className="space-y-0.5 border-t border-rule pt-3">
            {active && (
              <div className={cn("mb-2 flex items-center gap-2.5 py-1.5", collapsed ? "justify-center" : "px-2.5")}
                title={pick(active.name, active.nameEn ?? active.name)}>
                <span className="grid size-6 shrink-0 place-items-center rounded-xs text-[11px] font-semibold"
                  style={workspaceBadgeStyle(active.color)} aria-hidden>{active.initials}</span>
                {!collapsed && <span className="truncate text-sm font-semibold">{pick(active.name, active.nameEn ?? active.name)}</span>}
              </div>
            )}
            {pages.filter((item) => !item.group).map(itemLink)}
            {WORKSPACE_GROUPS.map((group) => {
              const items = pages.filter((item) => item.group === group.key);
              if (!items.length) return null;
              const name = pick(group.label, group.labelEn);
              return (
                <div key={group.key} role="group" aria-label={name} className="space-y-0.5">
                  {collapsed
                    ? <div aria-hidden className="mx-2 my-2 border-t border-rule" />
                    : <p aria-hidden className="truncate px-3 pt-3 pb-1 text-xs font-semibold text-ink-3">{name}</p>}
                  {items.map(itemLink)}
                </div>
              );
            })}
          </div>
        )}
        <div className="space-y-0.5 border-t border-rule pt-3">
          <div className={cn("mb-1 flex items-center justify-between pr-1 pl-3", collapsed && "justify-center px-0")}>
            {!collapsed && <span className="truncate text-xs font-semibold text-ink-3">
              {recent.length ? pick("Son kullanılanlar", "Recent workspaces") : all}
            </span>}
            <Link href="/dashboard?new=workspace" onClick={onNavigate} title={create} aria-label={create}
              className="grid size-7 shrink-0 place-items-center rounded-xs text-ink-3 hover:bg-paper-3 hover:text-ink">
              <Plus className="size-4" aria-hidden />
            </Link>
          </div>
          {recent.map((w) => {
            const name = pick(w.name, w.nameEn ?? w.name);
            return (
              <Link key={w.id} href={`/w/${w.id}`} onClick={onNavigate} title={name} aria-label={name} className={row(false)}>
                <span className="grid size-5 shrink-0 place-items-center rounded-xs text-[10px] font-semibold"
                  style={workspaceBadgeStyle(w.color)} aria-hidden>{w.initials}</span>
                {!collapsed && <span className="truncate">{name}</span>}
              </Link>
            );
          })}
        </div>
      </nav>
      <div className="shrink-0 border-t border-rule p-3">{FOOTER_NAV.map(itemLink)}</div>
    </div>
  );
}
