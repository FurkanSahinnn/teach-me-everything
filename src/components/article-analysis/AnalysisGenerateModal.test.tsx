// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AnalysisGenerateModal } from "./AnalysisGenerateModal";

const cancel = vi.hoisted(() => vi.fn());
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/db/hooks", () => ({ useSources: () => [], useArticleAnalysis: () => undefined }));
vi.mock("@/lib/ai/runners/article-analysis-runner", () => ({
  useArticleAnalysisRunner: () => ({ state: { phase: "running" }, generate: vi.fn(), cancel, reset: vi.fn() }),
}));

afterEach(cleanup);

it("asks before Esc cancels a running analysis", async () => {
  const user = userEvent.setup();
  const onClose = vi.fn();
  render(<AnalysisGenerateModal open workspaceId="ws" onClose={onClose} />);

  await user.keyboard("{Escape}");
  expect(cancel).not.toHaveBeenCalled();
  expect(onClose).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Stop and close" }));
  expect(cancel).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});
