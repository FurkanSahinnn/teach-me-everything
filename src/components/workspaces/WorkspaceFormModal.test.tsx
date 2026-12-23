import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db/schema";
import { createWorkspace, getWorkspace } from "@/lib/db/workspaces";
import { WorkspaceFormModal } from "./WorkspaceFormModal";

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({
  useLocalePick: () => (_tr: string, en: string) => en,
}));

beforeEach(async () => {
  await db.delete();
  await db.open();
});

afterEach(async () => {
  cleanup();
  await db.delete();
});

describe("WorkspaceFormModal", () => {
  it("clears the goal when the field is emptied", async () => {
    const ws = await createWorkspace({
      name: "W", color: "#000", initials: "W", goal: "hedef", goalEn: "goal",
    });
    const onClose = vi.fn();
    // Mounted closed and then opened, as the pages do it.
    const view = render(<WorkspaceFormModal open={false} onClose={onClose} mode="edit" />);
    view.rerender(<WorkspaceFormModal open onClose={onClose} mode="edit" initial={ws} />);
    const field = await screen.findByDisplayValue("hedef");

    fireEvent.change(field, { target: { value: "" } });
    fireEvent.submit(field.closest("form")!);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const saved = await getWorkspace(ws.id);
    expect(saved?.goal).toBeUndefined();
    expect(saved?.goalEn).toBeUndefined();
  });
});
