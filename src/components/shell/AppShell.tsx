"use client";

import {
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useEffect,
  useState,
} from "react";
import { useLocalePick } from "@/i18n/IntlProvider";
import { Sidebar } from "@/components/shell/Sidebar";
import { QuickNote } from "@/components/shell/QuickNote";
import { Topbar } from "@/components/shell/Topbar";
import { BottomBar } from "@/components/shell/BottomBar";
import { MobileDrawer } from "@/components/shell/MobileDrawer";
import { SIDEBAR_TOGGLE_EVENT } from "@/components/mounts/EventBridgeMount";

type AppShellProps = {
  workspaceId?: string | undefined;
  title?: string | undefined;
  breadcrumb?: string[] | undefined;
  topbarActions?: ReactNode | undefined;
  hideBottomBar?: boolean;
  sidebar?: (onNavigate: () => void) => ReactNode;
  children: ReactNode;
};

const SIDEBAR_MIN = 72;
const SIDEBAR_MAX = 320;
const SIDEBAR_COLLAPSE_AT = 172;
const SIDEBAR_DEFAULT = 260;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function AppShell({
  workspaceId,
  title,
  breadcrumb,
  topbarActions,
  hideBottomBar = false,
  sidebar,
  children,
}: AppShellProps) {
  const pick = useLocalePick();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState(SIDEBAR_DEFAULT);
  useEffect(() => {
    const stored = Number(window.localStorage.getItem("tme:sidebar-width"));
    const initial = stored > 0 ? clamp(stored, SIDEBAR_MIN, SIDEBAR_MAX)
      : window.localStorage.getItem("tme:sidebar-collapsed") === "1" ? SIDEBAR_MIN : SIDEBAR_DEFAULT;
    queueMicrotask(() => setSidebarWidth(initial));
  }, []);
  const sidebarCollapsed = sidebarWidth < SIDEBAR_COLLAPSE_AT;

  function setPersistedSidebarWidth(next: number): void {
    const width = clamp(next, SIDEBAR_MIN, SIDEBAR_MAX);
    setSidebarWidth(width);
    window.localStorage.setItem("tme:sidebar-width", String(width));
    window.localStorage.setItem(
      "tme:sidebar-collapsed",
      width < SIDEBAR_COLLAPSE_AT ? "1" : "0",
    );
  }

  function startSidebarResize(event: ReactMouseEvent<HTMLDivElement>): void {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sidebarWidth;

    const onMove = (moveEvent: MouseEvent): void => {
      setPersistedSidebarWidth(startWidth + moveEvent.clientX - startX);
    };
    const onUp = (): void => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };

    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function toggleSidebar(): void {
    setPersistedSidebarWidth(sidebarCollapsed ? SIDEBAR_DEFAULT : SIDEBAR_MIN);
  }

  // Phase 7.5.B-tail — Native menu Cmd/Ctrl+B routes through the
  // EventBridgeMount and lands here as a window CustomEvent. Kept as a
  // tiny bridge so the sidebar width state stays encapsulated in
  // AppShell while the menu can still drive it.
  useEffect(() => {
    if (sidebar) return;
    const onToggle = (): void => {
      setPersistedSidebarWidth(
        sidebarCollapsed ? SIDEBAR_DEFAULT : SIDEBAR_MIN,
      );
    };
    window.addEventListener(SIDEBAR_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(SIDEBAR_TOGGLE_EVENT, onToggle);
  }, [sidebarCollapsed, sidebar]);

  return (
    <div
      className={[
        "flex min-h-[100dvh] flex-col bg-paper",
        "md:grid md:h-[100dvh] md:grid-rows-[56px_minmax(0,1fr)]",
        "md:[grid-template-areas:'side_top''side_main']",
      ].join(" ")}
      style={{
        gridTemplateColumns: `${sidebar ? SIDEBAR_DEFAULT : sidebarWidth}px minmax(0,1fr)`,
      }}
    >
      <aside className="relative hidden min-h-0 md:block md:[grid-area:side]">
        {sidebar ? sidebar(() => {}) : (
          <>
            <Sidebar
              workspaceId={workspaceId}
              collapsed={sidebarCollapsed}
              onCollapsedChange={toggleSidebar}
            />
            <div
              role="separator"
              aria-orientation="vertical"
              title={pick("Kenar çubuğunu boyutlandır", "Resize sidebar")}
              aria-label={pick("Kenar çubuğu genişliği", "Sidebar width")}
              tabIndex={0}
              aria-valuenow={sidebarWidth}
              aria-valuemin={SIDEBAR_MIN}
              aria-valuemax={SIDEBAR_MAX}
              onKeyDown={(event) => {
                if (event.key === "Enter") toggleSidebar();
                if (event.key === "ArrowRight") setPersistedSidebarWidth(sidebarWidth + 16);
                if (event.key === "ArrowLeft") setPersistedSidebarWidth(sidebarWidth - 16);
              }}
              className="absolute right-[-3px] top-0 z-20 h-full w-1.5 cursor-col-resize bg-transparent transition-colors hover:bg-accent/50"
              onMouseDown={startSidebarResize}
            />
          </>
        )}
      </aside>

      <MobileDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)}>
        {sidebar ? sidebar(() => setDrawerOpen(false)) : <Sidebar
          workspaceId={workspaceId}
          collapsed={false}
          onNavigate={() => setDrawerOpen(false)}
        />}
      </MobileDrawer>

      <div className="sticky top-0 z-30 min-w-0 md:static md:[grid-area:top]">
        <Topbar
          title={title}
          breadcrumb={breadcrumb}
          actions={topbarActions}
          onMenuClick={() => setDrawerOpen(true)}
          onQuickNote={() => setNoteOpen(true)}
          searchOpen={searchOpen}
          onSearchOpenChange={setSearchOpen}
        />
      </div>

      <main
        className={[
          "min-w-0 flex-1 overflow-auto",
          hideBottomBar ? "" : "pb-[80px] md:pb-0",
          "md:[grid-area:main]",
        ].join(" ")}
      >
        {children}
      </main>

      {noteOpen && <QuickNote workspaceId={workspaceId} onClose={() => setNoteOpen(false)} />}

      {!hideBottomBar ? (
        <BottomBar
          workspaceId={workspaceId}
          onAddClick={() => setNoteOpen(true)}
          onSearchClick={() => setSearchOpen(true)}
        />
      ) : null}
    </div>
  );
}
