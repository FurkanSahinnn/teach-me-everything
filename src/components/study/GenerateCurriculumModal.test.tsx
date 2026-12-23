// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CurriculumGenError } from "@/lib/ai/curriculum-generation";
import { bulkAddChunks } from "@/lib/db/chunks";
import { db } from "@/lib/db/schema";
import { createSource } from "@/lib/db/sources";
import { createWorkspace } from "@/lib/db/workspaces";
import { GenerateCurriculumModal } from "./GenerateCurriculumModal";

const stable = vi.hoisted(() => ({ toast: vi.fn() }));
const ai = vi.hoisted(() => ({ generate: vi.fn() }));

vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: stable.toast }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/ai/anthropic-credential", () => ({
  resolvePresetEndpoint: () => ({ keyless: true }),
  resolveChatCredentialForPreset: async () => ({ apiKey: "k" }),
}));
vi.mock("@/lib/ai/curriculum-generation", async (original) => ({
  ...(await original<typeof import("@/lib/ai/curriculum-generation")>()),
  generateCurriculum: ai.generate,
}));

let workspaceId = "";
const onClose = vi.fn();
const onCreated = vi.fn();

async function addSource(title: string) {
  const source = await createSource({ workspaceId, type: "pdf", title });
  await db.sources.update(source.id, { ingestStatus: "ready" });
  await bulkAddChunks([
    { workspaceId, sourceId: source.id, index: 0, text: `${title} text`, tokenCount: 10 },
  ]);
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  stable.toast.mockReset();
  ai.generate.mockReset();
  onClose.mockReset();
  onCreated.mockReset();
  workspaceId = (await createWorkspace({ name: "Physics", color: "#000", initials: "P" })).id;
  await addSource("waves.pdf");
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

function renderModal() {
  render(
    <GenerateCurriculumModal
      open
      onClose={onClose}
      onCreated={onCreated}
      workspaceId={workspaceId}
      workspace={{ name: "Physics" }}
    />,
  );
  return userEvent.setup();
}

const aiButton = () => screen.getByRole("button", { name: "Generate with AI" });

describe("GenerateCurriculumModal", () => {
  it("creates a quick plan and hands its id back", async () => {
    const user = renderModal();
    const quick = screen.getByRole("button", { name: "Quick plan" });
    await waitFor(() => expect(quick).toBeEnabled());
    await user.click(quick);

    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    const [plan] = await db.curricula.toArray();
    expect(onCreated).toHaveBeenCalledWith(plan?.id);
    expect(onClose).toHaveBeenCalled();
  });

  it("treats a cancel as a cancel, and stays open", async () => {
    ai.generate.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((_, reject) => {
          signal.addEventListener("abort", () =>
            reject(new CurriculumGenError("aborted", "Curriculum generation aborted")),
          );
        }),
    );
    const user = renderModal();
    await waitFor(() => expect(aiButton()).toBeEnabled());
    await user.click(aiButton());
    await waitFor(() => expect(ai.generate).toHaveBeenCalled());
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(stable.toast).toHaveBeenCalled());
    expect(stable.toast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "info", title: "Cancelled" }),
    );
    expect(onClose).not.toHaveBeenCalled();
  });

  it("explains a provider failure without error codes", async () => {
    ai.generate.mockRejectedValue(new CurriculumGenError("stream_error", "Provider error 500: down"));
    const user = renderModal();
    await waitFor(() => expect(aiButton()).toBeEnabled());
    await user.click(aiButton());

    await waitFor(() => expect(stable.toast).toHaveBeenCalled());
    const [toast] = stable.toast.mock.calls[0] as [{ description: string }];
    expect(toast.description).toContain("The AI service did not answer");
    expect(toast.description).not.toContain("stream_error");
  });

  it("says so when only part of the AI answer arrived", async () => {
    ai.generate.mockResolvedValue({
      curriculum: { id: "cur" },
      items: [{}, {}],
      refineStatus: "refined",
      fallbackReason: "truncated",
      estimatedCostUsd: 0.01,
    });
    const user = renderModal();
    await waitFor(() => expect(aiButton()).toBeEnabled());
    await user.click(aiButton());

    await waitFor(() => expect(stable.toast).toHaveBeenCalled());
    const [toast] = stable.toast.mock.calls[0] as [{ variant: string; description: string }];
    expect(toast.variant).toBe("warn");
    expect(toast.description).toContain("cut off");
    expect(toast.description).toContain("$0.0100");
  });

  it("keeps a source unticked when the sources change underneath", async () => {
    const user = renderModal();
    const box = await screen.findByRole("checkbox", { name: "waves.pdf" });
    await waitFor(() => expect(box).toBeChecked());
    await user.click(box);
    await act(() => addSource("optics.pdf"));

    await waitFor(async () =>
      expect(await screen.findByRole("checkbox", { name: "optics.pdf" })).toBeChecked(),
    );
    expect(screen.getByRole("checkbox", { name: "waves.pdf" })).not.toBeChecked();
  });
});
