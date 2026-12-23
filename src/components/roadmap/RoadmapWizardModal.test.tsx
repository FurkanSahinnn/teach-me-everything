// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RoadmapWizardModal } from "./RoadmapWizardModal";

const mocks = vi.hoisted(() => ({ gen: vi.fn(), create: vi.fn() }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/db/hooks", () => ({ useSources: () => [] }));
vi.mock("@/lib/db/roadmaps", () => ({ createRoadmap: mocks.create }));
vi.mock("@/lib/ai/roadmap-gen", async (original) => ({
  ...(await original<typeof import("@/lib/ai/roadmap-gen")>()),
  resolveRoadmapCredential: async () => ({ apiKey: "k" }),
  runRoadmapGen: mocks.gen,
}));

afterEach(cleanup);

it("can be cancelled while generating, aborting the request", async () => {
  let signal: AbortSignal | undefined;
  mocks.gen.mockImplementation((args: { signal: AbortSignal }) => {
    signal = args.signal;
    return new Promise((_, reject) => args.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  });
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<RoadmapWizardModal open onClose={onClose} workspaceId="ws" onCreated={() => {}} />);

  await user.type(screen.getByRole("textbox"), "Transformers");
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(screen.getByRole("button", { name: "Create roadmap" }));
  await waitFor(() => expect(mocks.gen).toHaveBeenCalled());
  await user.click(screen.getByRole("button", { name: "Cancel" }));

  expect(signal?.aborted).toBe(true);
  expect(await screen.findByRole("button", { name: "Create roadmap" })).toBeEnabled();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(mocks.create).not.toHaveBeenCalled();
});
