// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WorkspacesPage from "@/app/workspaces/page";
import { ToastProvider } from "@/components/ui/Toast";
import { db } from "@/lib/db/schema";
import { archiveWorkspace, createWorkspace, getWorkspace } from "@/lib/db/workspaces";
import { useLiveQuery } from "dexie-react-hooks";
import { ArchivedWorkspaceNotice } from "./ArchivedWorkspaceNotice";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/shell/AppShell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("./WorkspaceFormModal", () => ({ WorkspaceFormModal: () => null }));

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

const page = () => render(<ToastProvider><WorkspacesPage /></ToastProvider>);

describe("workspace archive", () => {
  it("archives from the card without asking, and can undo", async () => {
    const ws = await createWorkspace({ name: "Optik", color: "#000", initials: "O" });
    const user = userEvent.setup();
    page();
    expect(await screen.findByRole("link", { name: "Optik" })).toBeInTheDocument();
    expect(screen.queryByText(/^Archived/)).toBeNull();

    await user.click(screen.getByRole("button", { name: "Archive Optik" }));
    await waitFor(async () => expect((await getWorkspace(ws.id))?.archivedAt).not.toBeNull());
    expect(await screen.findByText("Archived (1)")).toBeInTheDocument();
    expect(screen.queryByText("No workspaces yet")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(async () => expect((await getWorkspace(ws.id))?.archivedAt).toBeNull());
    await waitFor(() => expect(screen.queryByText(/^Archived \(/)).toBeNull());
  });

  it("restores or deletes from the archived section", async () => {
    const ws = await createWorkspace({ name: "Optik", color: "#000", initials: "O" });
    await archiveWorkspace(ws.id);
    const user = userEvent.setup();
    page();

    await user.click(await screen.findByText("Archived (1)"));
    await user.click(screen.getByRole("button", { name: "Delete Optik" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await user.click(screen.getByRole("button", { name: "Restore Optik" }));
    // The archive list has a link of the same name, so wait for it to go first.
    await waitFor(() => expect(screen.queryByText("Archived (1)")).toBeNull());
    expect(await screen.findByRole("link", { name: "Optik" })).toBeInTheDocument();
    expect((await getWorkspace(ws.id))?.archivedAt).toBeNull();
  });

  it("shows a notice with restore only for an archived workspace", async () => {
    const ws = await createWorkspace({ name: "Optik", color: "#000", initials: "O" });
    function Live() {
      const row = useLiveQuery(() => getWorkspace(ws.id), []);
      return row ? <ArchivedWorkspaceNotice workspace={row} /> : null;
    }
    const user = userEvent.setup();
    render(<ToastProvider><Live /></ToastProvider>);
    expect(screen.queryByRole("button", { name: "Restore" })).toBeNull();

    await archiveWorkspace(ws.id);
    await user.click(await screen.findByRole("button", { name: "Restore" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Restore" })).toBeNull());
    expect((await getWorkspace(ws.id))?.archivedAt).toBeNull();
  });
});
