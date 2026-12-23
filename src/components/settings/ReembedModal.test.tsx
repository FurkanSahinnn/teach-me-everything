import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { usePrefs } from "@/stores/prefs";
import { ReembedModal } from "./ReembedModal";

const mocks = vi.hoisted(() => ({ toast: vi.fn(), run: vi.fn() }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/lib/embed-local/install", () => ({ listInstalledEmbedModels: async () => [], checkEmbedModelReadiness: vi.fn() }));
vi.mock("@/lib/db/api-keys-repo", () => ({ getApiKey: async () => "key" }));
vi.mock("@/lib/ingest/reembed", () => ({
  planReembed: async () => ({ totalChunks: 1, toReembed: 1, embeddedCount: 1, estTokens: 10, estCostUsd: 0 }),
  presetToProviderId: () => "google-gemini",
  runReembed: mocks.run,
}));

const before = usePrefs.getState().modelBindings;
afterEach(() => { cleanup(); usePrefs.setState({ modelBindings: before }); });

it("defaults to the current binding and reports a cancel as cancelled", async () => {
  usePrefs.setState({ modelBindings: { ...before, embedPresetId: "gemini-embed-2" } });
  let finish: (value: unknown) => void = () => {};
  mocks.run.mockReturnValue({
    promise: new Promise((resolve) => { finish = resolve; }),
    cancel: () => finish({ done: 0, total: 1, cancelled: true }),
  });
  render(<ReembedModal open onClose={() => {}} workspaceId="ws" />);
  expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("gemini-embed-2");

  await waitFor(() => expect(screen.getByRole("button", { name: "Start" })).not.toHaveProperty("disabled", true));
  fireEvent.click(screen.getByRole("button", { name: "Start" }));
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));

  await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
  expect(mocks.toast).toHaveBeenCalledTimes(1);
  expect(mocks.toast.mock.calls[0]?.[0].title).toBe("Index rebuild cancelled");
});

it("warns how many vectors were written when some chunks changed meanwhile", async () => {
  mocks.toast.mockClear();
  mocks.run.mockReturnValue({ promise: Promise.resolve({ done: 2, total: 5 }), cancel: () => {} });
  render(<ReembedModal open onClose={() => {}} workspaceId="ws" />);
  await waitFor(() => expect(screen.getByRole("button", { name: "Start" })).not.toHaveProperty("disabled", true));
  fireEvent.click(screen.getByRole("button", { name: "Start" }));

  await waitFor(() => expect(mocks.toast).toHaveBeenCalled());
  const shown = mocks.toast.mock.calls[0]?.[0];
  expect(shown.variant).toBe("warn");
  expect(shown.description).toContain("2/5");
  expect(screen.getByText(shown.description)).toBeTruthy();
});
