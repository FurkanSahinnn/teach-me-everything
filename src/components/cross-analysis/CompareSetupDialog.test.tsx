import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CompareSetupDialog } from "./CompareSetupDialog";
import { analysisRecord } from "./test-records";

const runner = vi.hoisted(() => ({ state: { phase: "idle" } as Record<string, unknown>, start: vi.fn(), retry: vi.fn(), cancel: vi.fn() }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/ai/runners/cross-analysis-runner", () => ({ useCrossAnalysisRunner: () => runner }));

const analyses = ["a", "b", "c", "d", "e"].map((id) => analysisRecord(id, `Paper ${id}`));
const onClose = vi.fn();
const show = () => render(<CompareSetupDialog analyses={analyses} workspaceId="ws" onClose={onClose} onCreated={vi.fn()} />);

beforeEach(() => {
  vi.clearAllMocks();
  runner.state = { phase: "idle" };
});
afterEach(cleanup);

it("starts only with two to four papers, on the user's click", async () => {
  const user = userEvent.setup();
  show();
  const start = screen.getByRole("button", { name: "Compare" });
  await user.click(screen.getByRole("checkbox", { name: "Paper b" }));
  expect((start as HTMLButtonElement).disabled).toBe(true);
  await user.click(screen.getByRole("checkbox", { name: "Paper a" }));
  expect(runner.start).not.toHaveBeenCalled();
  expect(screen.getByText(/estimated cost/i)).toBeTruthy();
  await user.click(start);
  expect(runner.start).toHaveBeenCalledWith(expect.objectContaining({
    workspaceId: "ws", analysisIds: ["b", "a"], title: "Paper b ↔ Paper a",
    papers: [
      { analysisId: "b", sourceId: "src-b", title: "Paper b" },
      { analysisId: "a", sourceId: "src-a", title: "Paper a" },
    ],
  }));
});

it("does not allow a fifth paper", async () => {
  const user = userEvent.setup();
  show();
  for (const id of ["a", "b", "c", "d"]) await user.click(screen.getByRole("checkbox", { name: `Paper ${id}` }));
  expect((screen.getByRole("checkbox", { name: "Paper e" }) as HTMLInputElement).disabled).toBe(true);
});

it("shows progress per part and asks before closing a running comparison", async () => {
  const user = userEvent.setup();
  runner.state = { phase: "running", tableReady: true, parts: { contradictions: "done", synthesis: "waiting" } };
  show();
  expect(screen.getByRole("status").textContent).toMatch(/table.*ready/i);
  expect(screen.getByRole("status").textContent).toMatch(/writing the summary/i);
  await user.keyboard("{Escape}");
  expect(runner.cancel).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Stop and close" }));
  expect(runner.cancel).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});
