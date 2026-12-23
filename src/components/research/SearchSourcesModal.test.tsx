import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSource } from "@/lib/db/sources";
import { SearchSourcesModal } from "./SearchSourcesModal";

const h = vi.hoisted(() => ({
  toast: vi.fn(),
  pick: (_tr: string, en: string) => en,
}));

const search = vi.hoisted(() => ({
  run: vi.fn(async () => ({
    providerId: "brave",
    results: [{ url: "https://example.org", title: "Example", snippet: "s", faviconUrl: "https://www.google.com/s2/favicons?domain=example.org" }],
  })),
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => h.pick }));
vi.mock("@/lib/db/api-keys-repo", () => ({ hasApiKey: async () => true }));
const ingest = vi.hoisted(() => vi.fn());
vi.mock("@/lib/research/ingest", () => ({ ingestResearchUrl: ingest }));
const credential = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock("@/lib/research/credential", () => ({ resolveResearchCredential: credential.resolve }));
vi.mock("@/lib/research/search/dispatch", () => ({
  SearchDispatchError: class extends Error {},
  searchWithFallback: search.run,
}));

afterEach(cleanup);

describe("SearchSourcesModal", () => {
  it("leaves the ingesting state and reports it when the key lookup throws", async () => {
    credential.resolve.mockRejectedValue(new Error("keychain unavailable"));
    render(<SearchSourcesModal open onClose={() => {}} workspaceId="ws" />);
    fireEvent.change(screen.getByTestId("search-query-input"), { target: { value: "q" } });
    fireEvent.click(screen.getByTestId("search-submit"));
    await screen.findByText("Example");
    fireEvent.click(screen.getByRole("button", { name: /select all/i }));
    fireEvent.click(screen.getByTestId("search-bulk-ingest"));

    await waitFor(() => expect(h.toast).toHaveBeenCalled());
    expect(h.toast.mock.calls[0]![0]).toMatchObject({
      variant: "error",
      description: "keychain unavailable",
    });
    // The footer button and the modal X: neither may stay locked.
    for (const close of screen.getAllByRole("button", { name: "Close" })) {
      expect((close as HTMLButtonElement).disabled).toBe(false);
    }
  });

  it("lets a click on a result's link reach the window, where the desktop shell opens it", async () => {
    render(<SearchSourcesModal open onClose={() => {}} workspaceId="ws" />);
    fireEvent.change(screen.getByTestId("search-query-input"), { target: { value: "q" } });
    fireEvent.click(screen.getByTestId("search-submit"));
    await screen.findByText("Example");
    const onWindow = vi.fn((event: Event) => event.preventDefault());
    window.addEventListener("click", onWindow);
    fireEvent.click(screen.getByTestId("search-result-open"));
    window.removeEventListener("click", onWindow);
    expect(onWindow).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("search-result-row")).toHaveAttribute("data-selected", "false");
  });

  it("says why a result could not be added", async () => {
    credential.resolve.mockResolvedValue("plain-key");
    ingest.mockRejectedValue(new Error("Page returned 404"));
    render(<SearchSourcesModal open onClose={() => {}} workspaceId="ws" />);
    fireEvent.change(screen.getByTestId("search-query-input"), { target: { value: "q" } });
    fireEvent.click(screen.getByTestId("search-submit"));
    await screen.findByText("Example");
    fireEvent.click(screen.getByRole("button", { name: /select all/i }));
    fireEvent.click(screen.getByTestId("search-bulk-ingest"));
    expect(await screen.findByText("Page returned 404")).toBeInTheDocument();
  });

  it("offers the next step for a source it has just added", async () => {
    credential.resolve.mockResolvedValue("plain-key");
    const source = await createSource({ workspaceId: "ws", type: "url", title: "Example", ingestStatus: "ready" });
    ingest.mockResolvedValue({ source, chunkCount: 0 });
    render(<SearchSourcesModal open onClose={() => {}} workspaceId="ws" />);
    fireEvent.change(screen.getByTestId("search-query-input"), { target: { value: "q" } });
    fireEvent.click(screen.getByTestId("search-submit"));
    await screen.findByText("Example");
    fireEvent.click(screen.getByRole("button", { name: /select all/i }));
    fireEvent.click(screen.getByTestId("search-bulk-ingest"));

    expect(await screen.findByRole("link", { name: "Read · Example" })).toHaveAttribute("href", `/w/ws/read/${source.id}`);
  });

  it("requests no favicon from a third party", async () => {
    render(<SearchSourcesModal open onClose={() => {}} workspaceId="ws" />);
    fireEvent.change(screen.getByTestId("search-query-input"), { target: { value: "q" } });
    fireEvent.click(screen.getByTestId("search-submit"));
    await screen.findByText("Example");
    expect(document.querySelector("img")).toBeNull();
  });

  it("redacts keys quoted in inline search errors", async () => {
    search.run.mockRejectedValueOnce(new Error("Tavily 401: bad key tvly-abcdEFGH12345678"));
    render(<SearchSourcesModal open onClose={() => {}} workspaceId="ws" />);
    fireEvent.change(screen.getByTestId("search-query-input"), { target: { value: "q" } });
    fireEvent.click(screen.getByTestId("search-submit"));
    await screen.findByRole("alert");
    expect(document.body.textContent).toContain("bad key");
    expect(document.body.textContent).not.toContain("abcdEFGH");
  });
});
