"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Layers, LayoutGrid, NotebookPen, Search, Settings, SquareStack } from "@/components/icons";
import { useLocalePick } from "@/i18n/IntlProvider";
import { cn } from "@/lib/utils/cn";

type BottomBarProps = {
  workspaceId?: string | undefined;
  onSearchClick: () => void;
  onAddClick: () => void;
};

export function BottomBar({ workspaceId, onSearchClick, onAddClick }: BottomBarProps) {
  const pathname = usePathname().replace(/\/$/, "");
  const pick = useLocalePick();
  const items = [
    { href: "/dashboard", label: pick("Ana sayfa", "Home"), icon: LayoutGrid },
    workspaceId
      ? { href: `/w/${workspaceId}/cards`, label: pick("Kartlar", "Cards"), icon: SquareStack }
      : { href: "/workspaces", label: pick("Alanlar", "Workspaces"), icon: Layers },
    { label: pick("Hızlı not", "Quick note"), icon: NotebookPen, onClick: onAddClick },
    { label: pick("Ara", "Search"), icon: Search, onClick: onSearchClick },
    { href: "/settings", label: pick("Ayarlar", "Settings"), icon: Settings },
  ];
  return (
    <nav aria-label={pick("Hızlı erişim", "Quick access")}
      className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-rule bg-paper/95 px-1 pt-1.5 pb-[max(0.375rem,env(safe-area-inset-bottom))] backdrop-blur-md md:hidden">
      {items.map(({ icon: Icon, label, href, onClick }) => {
        const selected = pathname === href;
        const className = cn("flex min-h-12 flex-col items-center justify-center gap-1 rounded-sm text-[11px] font-medium transition-colors",
          selected ? "bg-accent-wash text-accent-ink" : "text-ink-3 hover:bg-paper-2");
        const content = <><Icon className="size-5" aria-hidden /><span>{label}</span></>;
        return href ? (
          <Link key={label} href={href} className={className} aria-current={selected ? "page" : undefined}>{content}</Link>
        ) : (
          <button type="button" key={label} onClick={onClick} className={className}>{content}</button>
        );
      })}
    </nav>
  );
}
