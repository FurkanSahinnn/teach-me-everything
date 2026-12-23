import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Sidebar } from "./Sidebar";

const h = vi.hoisted(() => ({
  language: "en",
  audio: true,
  workspaces: [] as { id: string; name: string; initials: string; color: string; archivedAt: number | null }[],
  pick: (tr: string, en: string): string => (h.language === "tr" ? tr : en),
}));

vi.mock("next/navigation", () => ({ usePathname: () => "/w/ws/quiz" }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => h.pick }));
vi.mock("@/stores/prefs", () => ({
  usePrefs: (select: (s: { podcastFeatureEnabled: boolean }) => unknown) => select({ podcastFeatureEnabled: h.audio }),
}));
vi.mock("@/lib/db/hooks", () => ({
  useWorkspaces: (includeArchived: boolean) =>
    h.workspaces.filter((w) => includeArchived || w.archivedAt === null),
}));

beforeEach(() => {
  h.language = "en";
  h.audio = true;
  h.workspaces = [];
});
afterEach(cleanup);

const linksIn = (name: string): (string | null)[] =>
  within(screen.getByRole("group", { name }))
    .getAllByRole("link")
    .map((a) => a.getAttribute("href"));

it("groups the workspace pages under named groups, overview on its own", () => {
  render(<Sidebar workspaceId="ws" />);

  expect(linksIn("Sources and notes")).toEqual(["/w/ws/chat", "/w/ws/notes", "/w/ws/research"]);
  expect(linksIn("Study")).toEqual(["/w/ws/cards", "/w/ws/quiz", "/w/ws/audio", "/w/ws/study", "/w/ws/roadmap"]);
  expect(linksIn("Explore")).toEqual(["/w/ws/map", "/w/ws/analysis"]);
  expect(screen.getByRole("link", { name: "Overview" }).closest('[role="group"]')).toBeNull();
  expect(screen.getByText("Study")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Quiz" })).toHaveAttribute("aria-current", "page");
});

it("names the open workspace even when it is archived, without listing archived ones", () => {
  h.workspaces = [
    { id: "ws", name: "Old course", initials: "OC", color: "blue", archivedAt: 5 },
    { id: "other", name: "Another old one", initials: "AO", color: "blue", archivedAt: 5 },
  ];
  render(<Sidebar workspaceId="ws" />);

  expect(screen.getByText("Old course")).toBeInTheDocument();
  expect(screen.queryByText("Another old one")).not.toBeInTheDocument();
});

it("names the groups in Turkish", () => {
  h.language = "tr";
  render(<Sidebar workspaceId="ws" />);

  for (const name of ["Kaynak ve notlar", "Çalış", "Keşfet"]) {
    expect(screen.getByRole("group", { name })).toBeInTheDocument();
  }
});

it("keeps the groups but shows no headings when collapsed", () => {
  render(<Sidebar workspaceId="ws" collapsed />);

  expect(screen.getByRole("group", { name: "Study" })).toBeInTheDocument();
  expect(screen.queryByText("Study")).not.toBeInTheDocument();
});

it("leaves the audio page out of its group when audio is switched off", () => {
  h.audio = false;
  render(<Sidebar workspaceId="ws" />);

  expect(linksIn("Study")).toEqual(["/w/ws/cards", "/w/ws/quiz", "/w/ws/study", "/w/ws/roadmap"]);
});

it("links to Today right after the dashboard", () => {
  render(<Sidebar />);

  const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
  expect(hrefs.indexOf("/today")).toBe(hrefs.indexOf("/dashboard", 1) + 1);
  expect(screen.getByRole("link", { name: "Today" })).toBeInTheDocument();
});
