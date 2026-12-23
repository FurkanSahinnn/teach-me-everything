import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { TtsProviderSection } from "./TtsProviderSection";

const mocks = vi.hoisted(() => ({ deleteVoice: vi.fn(async () => {}) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/podcast/CompatibilityChip", () => ({ CompatibilityChip: () => null }));
vi.mock("@/hooks/useSystemCheck", () => ({ useSystemCheck: () => ({ state: "ready", system: null, gpu: null, refresh: vi.fn() }) }));
vi.mock("@/lib/podcast/compatibility", () => ({ evaluateProvider: () => null }));
vi.mock("@/lib/tauri/env", () => ({ isTauriEnvWithOverride: () => true }));
vi.mock("@/lib/podcast/install", () => ({
  deleteVoice: mocks.deleteVoice,
  installVoice: vi.fn(),
  listInstalledVoices: async () => [],
}));
vi.mock("@/lib/podcast/voices", () => ({
  getInstalledVoiceCatalog: () => [{ voiceId: "v1", name: "Voice one", speaker: "alev", nativeLocale: "tr", description: { tr: "a", en: "a" } }],
  getAvailableVoices: () => [],
  getInstalledDiskUsageBytes: () => 0,
}));

afterEach(cleanup);

it("deletes a voice only after confirmation", async () => {
  render(<TtsProviderSection />);
  const trash = await screen.findByRole("button", { name: /delete/i });
  fireEvent.click(trash);
  await Promise.resolve();
  expect(mocks.deleteVoice).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Yes, delete" }));
  await waitFor(() => expect(mocks.deleteVoice).toHaveBeenCalledWith({ provider: "piper", voiceId: "v1" }));
});
