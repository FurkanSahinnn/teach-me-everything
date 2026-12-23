import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExtractConceptsModal } from "./ExtractConceptsModal";

const mocks = vi.hoisted(() => ({ toast: vi.fn(), extract: vi.fn(), sources: [{ id: "s", title: "S", type: "txt", ingestStatus: "ready" }] }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/lib/db/hooks", () => ({ useSources: () => mocks.sources }));
vi.mock("@/lib/db/chunks", () => ({ listChunksBySource: async () => [] }));
vi.mock("@/lib/ai/concept-extraction", () => ({
  ConceptExtractError: class extends Error {},
  estimateConceptExtractCost: () => 0,
  extractConcepts: mocks.extract,
}));
vi.mock("@/lib/ai/anthropic-credential", () => ({
  resolveChatCredentialForPreset: async () => ({ apiKey: "lan-key" }),
  resolvePresetEndpoint: () => ({ keyless: true }),
}));

afterEach(cleanup);

it("warns about a partial run and offers to run again", async () => {
  mocks.extract.mockResolvedValue({ concepts: [], edges: [], estimatedCostUsd: 0, partial: true, completedBatches: 2, totalBatches: 5 });
  const onClose = vi.fn();
  render(<ExtractConceptsModal open onClose={onClose} workspaceId="w" />);
  fireEvent.click(screen.getByRole("button", { name: "Extract" }));
  expect((await screen.findByRole("alert")).textContent).toContain("2/5");
  expect(onClose).not.toHaveBeenCalled();
  expect(mocks.toast).not.toHaveBeenCalledWith(expect.objectContaining({ variant: "success" }));
  fireEvent.click(screen.getByRole("button", { name: "Run again" }));
  await waitFor(() => expect(mocks.extract).toHaveBeenCalledTimes(2));
  // Also for a server that needs no key: a stored one must still reach it.
  expect(mocks.extract).toHaveBeenLastCalledWith(expect.objectContaining({ apiKey: "lan-key" }));
});
