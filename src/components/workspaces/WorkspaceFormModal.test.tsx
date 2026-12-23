import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db/schema";
import { createWorkspace, getWorkspace } from "@/lib/db/workspaces";
import { WorkspaceFormModal } from "./WorkspaceFormModal";

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({
  useLocalePick: () => (tr: string, en: string) => (language === "tr" ? tr : en),
}));
let language = "en";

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

describe("WorkspaceFormModal exam date", () => {
  function open(initial?: Awaited<ReturnType<typeof createWorkspace>>) {
    const onClose = vi.fn();
    const mode = initial ? "edit" : "create";
    const view = render(<WorkspaceFormModal open={false} onClose={onClose} mode={mode} />);
    view.rerender(<WorkspaceFormModal open onClose={onClose} mode={mode} initial={initial} />);
    return onClose;
  }
  const field = () => screen.findByLabelText<HTMLInputElement>("Exam date (optional)");

  it("saves the date of a new workspace", async () => {
    const onClose = open();
    const date = await field();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Anatomy" } });
    await screen.findByDisplayValue("AN");
    // Within the two years the field accepts.
    const nextYear = `${new Date().getFullYear() + 1}-01-15`;
    fireEvent.change(date, { target: { value: nextYear } });
    fireEvent.submit(date.closest("form")!);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await db.workspaces.toArray())[0]?.examDate).toBe(nextYear);
  });

  it("removes a stored date", async () => {
    const ws = await createWorkspace({ name: "W", color: "#000", initials: "W", examDate: "2099-01-15" });
    const onClose = open(ws);
    await screen.findByDisplayValue("2099-01-15");
    fireEvent.click(screen.getByRole("button", { name: "Remove exam date" }));
    const date = await field();
    expect(date.value).toBe("");
    fireEvent.submit(date.closest("form")!);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await getWorkspace(ws.id))?.examDate).toBeUndefined();
  });

  it("hints at a past date without refusing it", async () => {
    const ws = await createWorkspace({ name: "W", color: "#000", initials: "W" });
    const onClose = open(ws);
    await screen.findAllByDisplayValue("W");
    const date = await field();
    fireEvent.change(date, { target: { value: "2000-01-01" } });
    expect(screen.getByText(/this date has passed/i)).toBeInTheDocument();
    fireEvent.submit(date.closest("form")!);

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect((await getWorkspace(ws.id))?.examDate).toBe("2000-01-01");
  });
});

describe("WorkspaceFormModal exam date range", () => {
  it("refuses a date more than two years ahead and says why", async () => {
    const onClose = vi.fn();
    const view = render(<WorkspaceFormModal open={false} onClose={onClose} mode="create" />);
    view.rerender(<WorkspaceFormModal open onClose={onClose} mode="create" />);
    const date = await screen.findByLabelText<HTMLInputElement>("Exam date (optional)");
    expect(date.max).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Anatomy" } });
    await screen.findByDisplayValue("AN");
    fireEvent.change(date, { target: { value: "2062-01-15" } });
    fireEvent.submit(date.closest("form")!);

    expect(screen.getByText("Pick a date within the next two years.")).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(await db.workspaces.count()).toBe(0);
  });

  it("names the preview in plain Turkish", async () => {
    language = "tr";
    render(<WorkspaceFormModal open onClose={vi.fn()} mode="create" />);
    expect(await screen.findByText("Çalışma alanı adı")).toBeInTheDocument();
    language = "en";
  });
});
