// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { analysisRecord, comparisonRecord } from "@/components/cross-analysis/test-records";
import AnalysisListPage from "./page";

const data = vi.hoisted(() => ({
  search: "",
  analyses: [] as unknown[],
  comparisons: [] as unknown[],
  comparison: null as unknown,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(data.search),
  notFound: vi.fn(),
}));
vi.mock("next-intl", () => ({ useLocale: () => "en" }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/utils/route-params", () => ({ useRouteParams: () => ({ id: "ws" }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/shell/AppShell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("@/components/article-analysis/AnalysisCard", () => ({ AnalysisCard: () => null }));
vi.mock("@/components/article-analysis/AnalysisGenerateModal", () => ({ AnalysisGenerateModal: () => null }));
vi.mock("@/lib/db/hooks", () => ({
  useWorkspace: () => ({ id: "ws", name: "W" }),
  useArticleAnalysesByWorkspace: () => data.analyses,
  useCrossAnalysesByWorkspace: () => data.comparisons,
  useCrossAnalysis: () => data.comparison,
  useSources: () => [],
}));
vi.mock("@/lib/ai/runners/cross-analysis-runner", () => ({
  useCrossAnalysisRunner: () => ({ state: { phase: "idle" }, start: vi.fn(), retry: vi.fn(), cancel: vi.fn() }),
}));

beforeEach(() => {
  Object.assign(data, { search: "", analyses: [], comparisons: [], comparison: null });
});
afterEach(cleanup);

const two = () => [analysisRecord("a", "Alpha paper"), analysisRecord("b", "Beta paper")];

it("explains what is needed instead of offering a compare button with one analysis", () => {
  data.analyses = [analysisRecord("a", "Alpha paper")];
  render(<AnalysisListPage />);
  expect(screen.queryByRole("button", { name: "Compare" })).toBeNull();
  expect(screen.getByText(/at least 2 finished analyses/i)).toBeTruthy();
});

it("opens the setup dialog when two analyses are finished", async () => {
  data.analyses = two();
  render(<AnalysisListPage />);
  await userEvent.click(screen.getAllByRole("button", { name: "Compare" })[0]!);
  expect(screen.getByRole("dialog")).toBeTruthy();
});

it("lists saved comparisons with a link that carries the id", () => {
  data.analyses = two();
  data.comparisons = [comparisonRecord()];
  render(<AnalysisListPage />);
  const link = screen.getByRole("link", { name: "Alpha ↔ Beta" });
  expect(link.getAttribute("href")).toBe("/w/ws/analysis?compare=xan1");
  expect(screen.getByText("Alpha paper · Beta paper")).toBeTruthy();
});

it("shows the comparison named in the address", () => {
  data.search = "compare=xan1";
  data.comparison = comparisonRecord();
  render(<AnalysisListPage />);
  expect(screen.getByRole("heading", { level: 1, name: "Alpha ↔ Beta" })).toBeTruthy();
  expect(screen.getByRole("table")).toBeTruthy();
});

it("does not show a comparison of another workspace", () => {
  data.search = "compare=xan1";
  data.comparison = comparisonRecord({ workspaceId: "other" });
  render(<AnalysisListPage />);
  expect(screen.getByText(/comparison not found/i)).toBeTruthy();
  expect(screen.queryByRole("table")).toBeNull();
});
