// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { SynthesizePodcastError } from "@/lib/podcast/synthesize";
import PodcastPage from "./page";

const state = vi.hoisted(() => ({ podcast: {} as Record<string, unknown>, synth: vi.fn() }));
vi.mock("next/navigation", () => ({ notFound: () => null }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/lib/utils/route-params", () => ({ useRouteParams: () => ({ id: "ws", podcastId: "p" }) }));
vi.mock("@/components/shell/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/db/hooks", () => {
  const blob = { blob: new Blob(["x"]) };
  return {
    useWorkspace: () => ({ id: "ws", name: "W" }),
    usePodcast: () => state.podcast,
    usePodcastBlob: () => blob,
  };
});
vi.mock("@/lib/podcast/synthesize", async (original) => ({
  ...(await original<typeof import("@/lib/podcast/synthesize")>()),
  synthesizePodcastAudio: state.synth,
}));

afterEach(cleanup);

it("keeps the old audio playable and shows why re-synthesis failed", async () => {
  URL.createObjectURL = () => "blob:x";
  URL.revokeObjectURL = () => {};
  const base = { id: "p", title: "T", locale: "en", voices: [], segments: [], chapters: [], createdAt: 0 };
  state.podcast = { ...base, status: "error", errorMessage: "old failure" };
  state.synth.mockImplementation(async () => {
    // synthesize keeps the row ready when old audio exists, and still throws.
    state.podcast = { ...base, status: "ready" };
    throw new SynthesizePodcastError("aborted", "Synthesis aborted at segment 1");
  });
  const user = userEvent.setup();
  render(<PodcastPage />);

  const play = await screen.findAllByRole("button", { name: "oynat" });
  expect(play[0]).toBeEnabled();
  await user.click(screen.getByRole("button", { name: "retry" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Synthesis was cancelled.");
  expect(screen.getAllByRole("button", { name: "oynat" })[0]).toBeEnabled();
});

it("shows a way back when the podcast does not exist", () => {
  state.podcast = null as never;
  render(<PodcastPage />);
  expect(screen.getByText("Podcast not found")).toBeInTheDocument();
  expect(screen.getByRole("link")).toHaveAttribute("href", "/w/ws/audio");
});
