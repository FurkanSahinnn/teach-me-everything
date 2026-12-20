import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { NoteRecord } from "@/lib/db/types";
import { PassageLink } from "./PassageLink";

const push = vi.fn();
const toast = vi.fn();
const getNote = vi.fn<(id: string) => Promise<NoteRecord | undefined>>();

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/db/notes", () => ({ getNote: (id: string) => getNote(id) }));

beforeEach(() => {
  push.mockReset();
  toast.mockReset();
  getNote.mockReset();
});
afterEach(cleanup);

const passage = { id: "n1", path: "Fizik/Giriş.md", line: 4, text: "Foton enerjisi" };

it("names the note and line and opens the note there", async () => {
  getNote.mockResolvedValue({
    id: "n1", workspaceId: "ws", title: "Giriş", path: "Giriş", content: "a\n\nb\n\nFoton enerjisi",
    folderId: null, tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
  });
  render(<PassageLink workspaceId="ws" passage={passage} showQuote />);

  await userEvent.setup().click(screen.getByRole("button", { name: "Open in note: Fizik/Giriş.md, line 5" }));

  await waitFor(() => expect(push).toHaveBeenCalledWith("/w/ws/notes?id=n1&line=4"));
  expect(screen.getByText("Foton enerjisi")).toBeInTheDocument();
});

it("keeps the saved excerpt and explains when the note is gone", async () => {
  getNote.mockResolvedValue(undefined);
  render(<PassageLink workspaceId="ws" passage={passage} showQuote />);

  await userEvent.setup().click(screen.getByRole("button"));

  await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining("stays here") })));
  expect(push).not.toHaveBeenCalled();
  expect(screen.getByText("Foton enerjisi")).toBeInTheDocument();
});
