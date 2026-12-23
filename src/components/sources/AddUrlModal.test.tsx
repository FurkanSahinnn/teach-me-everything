import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AddUrlModal } from "./AddUrlModal";

const toast = vi.hoisted(() => vi.fn());
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/lib/db/api-keys-repo", () => ({ hasApiKey: async () => true }));
vi.mock("@/lib/research/credential", () => ({
  researchKeyProvider: () => null,
  researchProviderRequiresKey: () => true,
  resolveResearchCredential: async () => "0f8c-plain-exa-key",
}));
vi.mock("@/lib/research/ingest", () => ({
  ingestResearchUrl: async () => { throw new Error("bad key 0f8c-plain-exa-key"); },
}));

afterEach(cleanup);

it("never shows the key an ingest error echoes back", async () => {
  render(<AddUrlModal open onClose={() => {}} workspaceId="ws" />);
  fireEvent.change(screen.getAllByRole("textbox")[0]!, { target: { value: "https://example.org/a" } });
  fireEvent.click(screen.getByRole("button", { name: "Add as source" }));
  await waitFor(() => expect(toast).toHaveBeenCalled());
  expect(toast.mock.calls[0]![0].description).toContain("bad key");
  expect(toast.mock.calls[0]![0].description).not.toContain("0f8c");
});
