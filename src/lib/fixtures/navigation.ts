import type { LucideIcon } from "lucide-react";
import {
  CalendarCheck,
  FileSearch,
  GraduationCap,
  Settings,
  Headphones,
  Home,
  LayoutGrid,
  MessagesSquare,
  Network,
  Notebook,
  NotebookPen,
  Radar,
  Route,
  SquareStack,
} from "lucide-react";

export type NavItem = {
  key: string;
  href: string;
  label: string;
  labelEn: string;
  icon: LucideIcon;
  workspaceScoped?: boolean;
  /** Sidebar group of a workspace page; without one the item stands alone. */
  group?: NavGroupKey;
};

export type NavGroupKey = "sources" | "study" | "explore";

export const WORKSPACE_GROUPS: { key: NavGroupKey; label: string; labelEn: string }[] = [
  { key: "sources", label: "Kaynak ve notlar", labelEn: "Sources and notes" },
  { key: "study", label: "Çalış", labelEn: "Study" },
  { key: "explore", label: "Keşfet", labelEn: "Explore" },
];

export const PRIMARY_NAV: NavItem[] = [
  {
    key: "dashboard",
    href: "/dashboard",
    label: "Kontrol paneli",
    labelEn: "Dashboard",
    icon: Home,
  },
  {
    key: "today",
    href: "/today",
    label: "Bugün",
    labelEn: "Today",
    icon: CalendarCheck,
  },
];

export const WORKSPACE_NAV: NavItem[] = [
  {
    key: "workspace",
    href: "/w/{id}",
    label: "Özet",
    labelEn: "Overview",
    icon: LayoutGrid,
    workspaceScoped: true,
  },
  {
    key: "chat",
    href: "/w/{id}/chat",
    label: "Sohbet",
    labelEn: "Chat",
    icon: MessagesSquare,
    workspaceScoped: true,
    group: "sources",
  },
  {
    key: "notes",
    href: "/w/{id}/notes",
    label: "Notlar",
    labelEn: "Notes",
    icon: NotebookPen,
    workspaceScoped: true,
    group: "sources",
  },
  {
    key: "research",
    href: "/w/{id}/research",
    label: "Araştırma",
    labelEn: "Research",
    icon: Radar,
    workspaceScoped: true,
    group: "sources",
  },
  {
    key: "flash",
    href: "/w/{id}/cards",
    label: "Kartlar",
    labelEn: "Flashcards",
    icon: SquareStack,
    workspaceScoped: true,
    group: "study",
  },
  {
    key: "quiz",
    href: "/w/{id}/quiz",
    label: "Quiz",
    labelEn: "Quiz",
    icon: Notebook,
    workspaceScoped: true,
    group: "study",
  },
  {
    key: "audio",
    href: "/w/{id}/audio",
    label: "Ses Özeti",
    labelEn: "Audio Overview",
    icon: Headphones,
    workspaceScoped: true,
    group: "study",
  },
  {
    key: "study",
    href: "/w/{id}/study",
    label: "Ders planı",
    labelEn: "Study plan",
    icon: GraduationCap,
    workspaceScoped: true,
    group: "study",
  },
  {
    key: "roadmap",
    href: "/w/{id}/roadmap",
    label: "Yol haritası",
    labelEn: "Roadmap",
    icon: Route,
    workspaceScoped: true,
    group: "study",
  },
  {
    key: "mindmap",
    href: "/w/{id}/map",
    label: "Zihin Haritası",
    labelEn: "Mind Map",
    icon: Network,
    workspaceScoped: true,
    group: "explore",
  },
  {
    key: "analysis",
    href: "/w/{id}/analysis",
    label: "Analiz",
    labelEn: "Analysis",
    icon: FileSearch,
    workspaceScoped: true,
    group: "explore",
  },
];

export const FOOTER_NAV: NavItem[] = [
  {
    key: "settings",
    href: "/settings",
    label: "Ayarlar",
    labelEn: "Settings",
    icon: Settings,
  },
];

export function resolveHref(item: NavItem, workspaceId?: string): string {
  if (item.workspaceScoped && workspaceId) {
    return item.href.replace("{id}", workspaceId);
  }
  return item.href;
}
