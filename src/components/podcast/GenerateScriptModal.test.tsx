// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PodcastGenError } from "@/lib/ai/podcast-generation";
import { usePrefs } from "@/stores/prefs";
import { GenerateScriptModal } from "./GenerateScriptModal";

const mocks = vi.hoisted(() => ({
  sources: [] as unknown[],
  generate: vi.fn(),
  installed: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/db/hooks", () => ({ useSources: () => mocks.sources }));
vi.mock("@/lib/db/chunks", () => ({ listChunksBySource: async () => [{ id: "c", index: 0, text: "text" }] }));
vi.mock("@/lib/podcast/adapter", async (original) => {
  const actual = await original<typeof import("@/lib/podcast/adapter")>();
  return {
    ...actual,
    getAdapter: (id: Parameters<typeof actual.getAdapter>[0]) => ({
      ...actual.getAdapter(id),
      checkReadiness: async () => ({ kind: "ready" }),
    }),
  };
});
vi.mock("@/lib/podcast/install", () => ({ listInstalledVoices: mocks.installed }));
vi.mock("@/lib/ai/podcast-generation", async (original) => ({
  ...(await original<typeof import("@/lib/ai/podcast-generation")>()),
  generatePodcastScript: mocks.generate,
}));

const source = (id: string, title: string) => ({ id, title, type: "pdf", ingestStatus: "ready" });
const initial = usePrefs.getState();

beforeEach(() => {
  vi.clearAllMocks();
  mocks.sources = [source("s1", "First"), source("s2", "Second")];
  mocks.installed.mockResolvedValue([]);
  usePrefs.setState({
    ttsProvider: "web-speech",
    customEndpoints: [{ id: "lan", label: "LAN", baseUrl: "http://localhost:11434/v1" }] as never,
    modelBindings: { ...initial.modelBindings, chat: "custom:lan::llama3" },
  });
});
afterEach(() => {
  cleanup();
  usePrefs.setState({ ttsProvider: initial.ttsProvider, customEndpoints: [], modelBindings: initial.modelBindings });
});

const element = () => <GenerateScriptModal open onClose={() => {}} workspaceId="ws" workspace={{ name: "W" }} />;

it("keeps the selection when a source row changes", async () => {
  const user = userEvent.setup();
  const view = render(element());
  const first = await screen.findByRole("checkbox", { name: /First/ });
  await waitFor(() => expect(first).toBeChecked());
  await user.click(first);

  mocks.sources = [source("s1", "First"), source("s2", "Second renamed")];
  view.rerender(element());
  await screen.findByText("Second renamed");
  expect(screen.getByRole("checkbox", { name: /First/ })).not.toBeChecked();
});

it("allows retrying after a failure and shows a cut-off answer without its code", async () => {
  mocks.generate.mockRejectedValue(new PodcastGenError("truncated", "The answer was cut off."));
  const user = userEvent.setup();
  render(element());
  const generate = await screen.findByRole("button", { name: "generate" });
  await waitFor(() => expect(generate).toBeEnabled());
  await user.click(generate);

  expect(await screen.findByText("The answer was cut off.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "retry" })).toBeEnabled();
});

it("links to the voice settings when no voice is installed", async () => {
  usePrefs.setState({ ttsProvider: "piper" });
  render(element());
  expect(await screen.findByRole("link")).toHaveAttribute("href", "/settings/audio");
});
