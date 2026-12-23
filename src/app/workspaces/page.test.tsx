// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import WorkspacesPage from "./page";

// A query that has not resolved yet.
vi.mock("@/lib/db/workspaces", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db/workspaces")>()),
  listWorkspaces: () => new Promise(() => {}),
}));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/IntlProvider", () => ({
  useLocalePick: () => (_tr: string, en: string) => en,
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/shell/AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/workspaces/WorkspaceFormModal", () => ({ WorkspaceFormModal: () => null }));
vi.mock("@/components/workspaces/WorkspaceCard", () => ({
  WorkspaceCard: () => null,
  DeleteWorkspaceDialog: () => null,
}));

afterEach(cleanup);

describe("WorkspacesPage", () => {
  it("does not claim there are no workspaces while still loading", () => {
    render(<WorkspacesPage />);
    expect(screen.queryByText("No workspaces yet")).toBeNull();
  });
});
