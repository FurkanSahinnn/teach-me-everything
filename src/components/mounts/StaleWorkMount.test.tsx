import { render, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePrefs } from "@/stores/prefs";
import { StaleWorkMount } from "./StaleWorkMount";

const recover = vi.fn<(reason: string) => Promise<number>>();
const toast = vi.fn();
vi.mock("@/lib/db/recover-stale", () => ({ recoverStaleWork: (reason: string) => recover(reason) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));

beforeEach(() => {
  recover.mockReset().mockResolvedValue(0);
  toast.mockReset();
  usePrefs.setState({ locale: "tr" });
});

describe("StaleWorkMount", () => {
  it("recovers once per app start, however often it renders", async () => {
    const view = render(<StaleWorkMount />);
    view.rerender(<StaleWorkMount />);
    await waitFor(() => expect(recover).toHaveBeenCalledTimes(1));
    expect(recover.mock.calls[0]?.[0]).toContain("Yeniden dene");
    expect(toast).not.toHaveBeenCalled();
  });

  it("stores the reason in the saved language, also on the first render after a page load", async () => {
    usePrefs.setState({ locale: "en" });
    const container = document.body.appendChild(document.createElement("div"));
    render(<StaleWorkMount />, { container, hydrate: true });
    await waitFor(() => expect(recover).toHaveBeenCalledTimes(1));
    expect(recover.mock.calls[0]?.[0]).toContain("Try again");
  });

  it("reports a failed recovery", async () => {
    recover.mockRejectedValue(new Error("db closed"));
    render(<StaleWorkMount />);
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" })));
  });
});
