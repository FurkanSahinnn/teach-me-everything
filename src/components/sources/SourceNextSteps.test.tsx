import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { bulkAddChunks } from "@/lib/db/chunks";
import { db } from "@/lib/db/schema";
import { createSource, setIngestStatus } from "@/lib/db/sources";
import { SourceNextSteps } from "./SourceNextSteps";

vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

async function addSource(status: "ready" | "parsing" | "error", withText = true): Promise<string> {
  const source = await createSource({ workspaceId: "ws", type: "pdf", title: "Optics", ingestStatus: status });
  if (withText) {
    await bulkAddChunks([{ sourceId: source.id, workspaceId: "ws", index: 0, text: "light", tokenCount: 1 }]);
  }
  return source.id;
}

it("offers reading, cards and a quiz for a ready source", async () => {
  const id = await addSource("ready");
  const onNavigate = vi.fn();
  render(<SourceNextSteps workspaceId="ws" sourceId={id} title="Optics" onNavigate={onNavigate} />);

  const read = await screen.findByRole("link", { name: "Read · Optics" });
  expect(read).toHaveAttribute("href", `/w/ws/read/${id}`);
  expect(screen.getByRole("link", { name: "Make cards · Optics" })).toHaveAttribute("href", `/w/ws/cards?generate=${id}`);
  expect(screen.getByRole("link", { name: "Take a quiz · Optics" })).toHaveAttribute("href", `/w/ws/quiz?source=${id}`);
  read.addEventListener("click", (e) => e.preventDefault());
  fireEvent.click(read);
  expect(onNavigate).toHaveBeenCalled();
});

it.each(["parsing", "error"] as const)("offers nothing while the source is %s, then appears once ready", async (status) => {
  const id = await addSource(status);
  render(<SourceNextSteps workspaceId="ws" sourceId={id} title="Optics" />);

  await new Promise((resolve) => setTimeout(resolve, 60));
  expect(screen.queryByRole("link")).not.toBeInTheDocument();

  await setIngestStatus(id, "ready");
  await waitFor(() => expect(screen.getAllByRole("link")).toHaveLength(3));
});

it("offers only reading when no text could be taken from the source", async () => {
  const id = await addSource("ready", false);
  render(<SourceNextSteps workspaceId="ws" sourceId={id} title="Optics" />);

  expect(await screen.findByRole("link", { name: "Read · Optics" })).toBeInTheDocument();
  expect(screen.getAllByRole("link")).toHaveLength(1);
});
