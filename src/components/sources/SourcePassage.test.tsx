import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { bulkAddChunks } from "@/lib/db/chunks";
import { db } from "@/lib/db/schema";
import { createSource, updateSourceReaderView } from "@/lib/db/sources";
import { pendingTutorQuestion, useTutorQuestion } from "@/stores/tutor-question";
import { SourcePassage } from "./SourcePassage";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

const ask = { label: "Ask the tutor", draft: "Why?" };
let sourceId = "";
let chunkId = "";
beforeEach(async () => {
  await db.delete();
  await db.open();
  push.mockClear();
  useTutorQuestion.getState().setPending(null);
  sourceId = (await createSource({ workspaceId: "ws", type: "pdf", title: "Optics", ingestStatus: "ready" })).id;
  const [chunk] = await bulkAddChunks([{
    sourceId, workspaceId: "ws", index: 0, text: `Light bends. ${"word ".repeat(400)}`, tokenCount: 1, section: "Lenses", page: 12,
  }]);
  chunkId = chunk!.id;
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

it("shows the passage on demand and links to its place in the source", async () => {
  const user = userEvent.setup();
  render(<SourcePassage sourceId={sourceId} chunkRef={chunkId} madeAt={Date.now()} />);

  expect(await screen.findByText("Optics · Lenses · p. 12")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open in source" })).toHaveAttribute("href", `/w/ws/read/${sourceId}?chunk=${chunkId}`);
  expect(screen.queryByText(/Light bends/)).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Show passage" }));
  expect(screen.getByText(/Light bends/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Ask the tutor" })).not.toBeInTheDocument();
});

it("counts slides, not pages, for a slide deck", async () => {
  await db.sources.update(sourceId, { type: "pptx" });
  render(<SourcePassage sourceId={sourceId} chunkRef={chunkId} madeAt={Date.now()} />);
  expect(await screen.findByText("Optics · Lenses · slide 12")).toBeInTheDocument();
});

it("prepares the question for the source's chat without sending it", async () => {
  await updateSourceReaderView(sourceId, { panelCollapsed: true });
  const user = userEvent.setup();
  render(<SourcePassage sourceId={sourceId} chunkRef={chunkId} madeAt={Date.now()} ask={ask} />);
  await user.click(await screen.findByRole("button", { name: "Ask the tutor" }));

  await waitFor(() => expect(push).toHaveBeenCalledWith(`/w/ws/read/${sourceId}?tab=chat`));
  const pending = pendingTutorQuestion(sourceId);
  expect(pending?.draft).toBe("Why?");
  expect(pending?.quote).toMatch(/^Light bends\..*word…$/);
  expect(pending!.quote!.length).toBeLessThanOrEqual(701);
  expect((await db.sources.get(sourceId))?.readerView?.panelCollapsed).toBe(false);
  expect(await db.chatMessages.count()).toBe(0);
});

it("quotes the passage as plain text, and cuts it after cleaning", async () => {
  await db.chunks.update(chunkId, { text: `## Lenses\n\nLight **bends** by $n_1*n_2$, see [Snell](https://${"x".repeat(700)}.test).` });
  const user = userEvent.setup();
  render(<SourcePassage sourceId={sourceId} chunkRef={chunkId} madeAt={Date.now()} ask={ask} />);
  await user.click(await screen.findByRole("button", { name: "Ask the tutor" }));
  await waitFor(() => expect(push).toHaveBeenCalled());
  expect(pendingTutorQuestion(sourceId)?.quote).toBe("Lenses\n\nLight bends by $n_1*n_2$, see Snell.");
});

it("says so when it only knows the section, and does not quote it as the passage", async () => {
  const user = userEvent.setup();
  render(<SourcePassage sourceId={sourceId} chunkRef="ck_gone" section="Lenses" madeAt={Date.now()} ask={ask} />);
  expect(await screen.findByRole("button", { name: "Show start of section" })).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Ask the tutor" }));
  await waitFor(() => expect(push).toHaveBeenCalled());
  expect(pendingTutorQuestion(sourceId)).toEqual({ sourceId, draft: "Why?" });
});

it("opens a note source in the notes editor", async () => {
  await db.sources.update(sourceId, { type: "note", noteId: "note 1" });
  render(<SourcePassage sourceId={sourceId} chunkRef={chunkId} madeAt={Date.now()} />);
  expect(await screen.findByRole("link", { name: "Open in source" })).toHaveAttribute("href", "/w/ws/notes?id=note%201");
});
