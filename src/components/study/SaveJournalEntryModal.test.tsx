// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { db } from "@/lib/db/schema";
import { SaveJournalEntryModal } from "./SaveJournalEntryModal";

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

const question = "Why does a standing wave have nodes?\nPlease include the boundary conditions.";
const draft = { workspaceId: "ws", workspace: { name: "Physics" }, question, answerMarkdown: "Because.", sourceRefs: [] };

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

it("stores the question as asked, and keeps an edited title with the answer", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<SaveJournalEntryModal open onClose={onClose} draft={draft} />);

  const title = await screen.findByDisplayValue("Why does a standing wave have nodes?");
  await user.clear(title);
  await user.type(title, "Standing waves");
  await user.click(screen.getByRole("button", { name: /^Save/ }));

  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const [entry] = await db.studyJournalEntries.toArray();
  expect(entry?.question).toBe(question);
  expect(entry?.answerMarkdown).toBe("**Standing waves**\n\nBecause.");
});
