import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { bulkAddChunks } from "@/lib/db/chunks";
import { createSource } from "@/lib/db/sources";
import { AddUrlModal } from "./AddUrlModal";

const toast = vi.hoisted(() => vi.fn());
const ingest = vi.hoisted(() => vi.fn());
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/lib/db/api-keys-repo", () => ({ hasApiKey: async () => true }));
vi.mock("@/lib/research/credential", () => ({
  researchKeyProvider: () => null,
  researchProviderRequiresKey: () => true,
  resolveResearchCredential: async () => "0f8c-plain-exa-key",
}));
vi.mock("@/lib/research/ingest", () => ({ ingestResearchUrl: ingest }));

afterEach(() => {
  cleanup();
  toast.mockClear();
});

it("never shows the key an ingest error echoes back", async () => {
  ingest.mockRejectedValue(new Error("bad key 0f8c-plain-exa-key"));
  render(<AddUrlModal open onClose={() => {}} workspaceId="ws" />);
  fireEvent.change(screen.getAllByRole("textbox")[0]!, { target: { value: "https://example.org/a" } });
  fireEvent.click(screen.getByRole("button", { name: "Add as source" }));
  await waitFor(() => expect(toast).toHaveBeenCalled());
  expect(toast.mock.calls[0]![0].description).toContain("bad key");
  expect(toast.mock.calls[0]![0].description).not.toContain("0f8c");
});

it("stays open after adding and offers the next step for the new source", async () => {
  const source = await createSource({ workspaceId: "ws", type: "url", title: "Lenses", ingestStatus: "ready" });
  await bulkAddChunks([{ sourceId: source.id, workspaceId: "ws", index: 0, text: "a", tokenCount: 1 }]);
  ingest.mockResolvedValue({ source, chunkCount: 11 });
  const onClose = vi.fn();
  render(<AddUrlModal open onClose={onClose} workspaceId="ws" />);
  fireEvent.change(screen.getAllByRole("textbox")[0]!, { target: { value: "https://example.org/a" } });
  fireEvent.click(screen.getByRole("button", { name: "Add as source" }));

  expect(await screen.findByRole("link", { name: "Make cards · Lenses" })).toHaveAttribute("href", `/w/ws/cards?generate=${source.id}`);
  expect(screen.getByText(/11 sections/)).toBeInTheDocument();
  expect(screen.queryByText(/chunk/i)).not.toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Add another" }));
  expect((screen.getAllByRole("textbox")[0] as HTMLInputElement).value).toBe("");
});
