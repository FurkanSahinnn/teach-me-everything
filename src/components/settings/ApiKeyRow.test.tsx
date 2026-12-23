import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ApiKeyRow } from "./ApiKeyRow";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/ai/upstream/test-key", () => ({
  testApiKey: async () => ({ ok: false, error: "invalid key 0f8c1d2e-plain-exa-key" }),
}));

afterEach(cleanup);

it("never shows the key a provider echoes back in a test error", async () => {
  const keys = { drafts: { firecrawl: "0f8c1d2e-plain-exa-key" }, isDirty: () => false, isStored: () => false, storedLoaded: true, setDraft: vi.fn() } as never;
  render(<ApiKeyRow title="Firecrawl" desc="d" placeholder="p" provider="firecrawl" keys={keys} />);
  fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
  expect(await screen.findByText(/invalid key/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("0f8c1d2e");
});
