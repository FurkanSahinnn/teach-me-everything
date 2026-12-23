import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ComparisonView } from "./ComparisonView";
import { analysisRecord, comparisonRecord } from "./test-records";

const retry = vi.hoisted(() => vi.fn());
const remove = vi.hoisted(() => vi.fn(async () => {}));
const rename = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("next-intl", () => ({ useLocale: () => "en" }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/lib/db/cross-analyses", () => ({ deleteCrossAnalysis: remove, updateCrossAnalysis: rename }));
vi.mock("@/lib/ai/runners/cross-analysis-runner", () => ({
  useCrossAnalysisRunner: () => ({ state: { phase: "idle" }, retry, start: vi.fn(), cancel: vi.fn() }),
}));

const analyses = [analysisRecord("a", "Alpha paper"), analysisRecord("b", "Beta paper")];
const sourceIds = new Set(["src-a", "src-b"]);
const onNewRun = vi.fn();
const onDeleted = vi.fn();

function show(record = comparisonRecord(), present = analyses, sources = sourceIds) {
  return render(<ComparisonView comparison={record} analyses={present} sourceIds={sources}
    onNewRun={onNewRun} onDeleted={onDeleted} />);
}

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

it("shows the table with differing rows first and identical rows on request", async () => {
  show();
  const table = screen.getByRole("table");
  expect(within(table).getByRole("columnheader", { name: /Alpha paper/ })).toBeTruthy();
  expect(within(table).getByRole("rowheader", { name: "Method" })).toBeTruthy();
  expect(within(table).queryByRole("rowheader", { name: "Field" })).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: /identical/i }));
  expect(within(table).getByRole("rowheader", { name: "Field" })).toBeTruthy();
});

it("links contradictions to the passage and the reading order to each analysis", () => {
  show();
  expect(screen.getByText("They report opposite effects.")).toBeTruthy();
  const passages = screen.getAllByRole("link", { name: /open passage/i }).map((a) => a.getAttribute("href"));
  expect(passages).toEqual(["/w/ws/read/src-a?chunk=c1", "/w/ws/read/src-b?chunk=c2"]);
  expect(screen.getByText("Together they leave the cause open.")).toBeTruthy();
  expect(screen.getByText("Both study the effect.")).toBeTruthy();
  expect(screen.getByText("They use different scales.")).toBeTruthy();
  expect(screen.getByRole("link", { name: /Beta paper.*analysis/i }).getAttribute("href")).toBe("/w/ws/analysis/b");
});

it("stays readable after an analysis and its source were deleted", () => {
  show(comparisonRecord(), [analyses[0]!], new Set(["src-a"]));
  expect(screen.getByText("It falls.")).toBeTruthy();
  expect(screen.getAllByRole("link", { name: /open passage/i })).toHaveLength(1);
  expect(screen.queryByRole("link", { name: /Beta paper.*analysis/i })).toBeNull();
  expect(screen.getAllByText(/deleted/i).length).toBeGreaterThan(0);
});

it("says which part of a draft is missing and retries only that", async () => {
  const base = comparisonRecord();
  const draft = comparisonRecord({
    status: "draft", fallbackReason: "synthesis (boom)",
    payload: { ...base.payload!, synthesis: "", consensus: [], divergences: [], missing: ["synthesis"] },
  });
  show(draft);
  expect(screen.getByText(/missing: the overall summary/i)).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledWith(draft);
});

it("offers a new run when a deleted analysis makes a retry impossible", async () => {
  const base = comparisonRecord();
  show(comparisonRecord({ status: "draft", payload: { ...base.payload!, missing: ["contradictions"] } }), [analyses[0]!]);
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  expect(screen.queryByText(/no contradictions were found/i)).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: /new comparison/i }));
  expect(onNewRun).toHaveBeenCalledWith(["a"]);
});

it("renames, and deletes only after confirmation", async () => {
  const user = userEvent.setup();
  show();
  await user.click(screen.getByRole("button", { name: /rename/i }));
  const name = screen.getByRole("textbox");
  await user.clear(name);
  await user.type(name, "Effects");
  await user.click(screen.getByRole("button", { name: "Save" }));
  expect(rename).toHaveBeenCalledWith("xan1", { title: "Effects" });

  await user.click(screen.getByRole("button", { name: /delete/i }));
  expect(remove).not.toHaveBeenCalled();
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^delete$/i }));
  expect(remove).toHaveBeenCalledWith("xan1");
  expect(onDeleted).toHaveBeenCalled();
});
