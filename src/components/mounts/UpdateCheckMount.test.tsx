import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePrefs } from "@/stores/prefs";

const checkMock = vi.fn();
const relaunchMock = vi.fn();
const toastMock = vi.fn();

vi.mock("@tauri-apps/plugin-updater", () => ({
  check: () => checkMock(),
}));

vi.mock("@tauri-apps/plugin-process", () => ({
  relaunch: () => relaunchMock(),
}));

vi.mock("@/lib/tauri/env", () => ({
  isTauriEnvWithOverride: () => true,
}));

// A new function identity on every render, like the real providers after an update.
vi.mock("@/components/ui/Toast", () => ({
  useToast: () => ({ toast: (arg: unknown) => toastMock(arg) }),
}));

vi.mock("@/i18n/IntlProvider", () => ({
  useLocalePick: () => (_tr: string, en: string) => en,
}));

import { UpdateCheckMount } from "./UpdateCheckMount";

describe("UpdateCheckMount", () => {
  beforeEach(() => {
    checkMock.mockReset();
    relaunchMock.mockReset();
    toastMock.mockReset();
    usePrefs.setState({
      autoCheckUpdates: true,
      autoInstallUpdates: false,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the update welcome modal when a newer release is available and installs on click", async () => {
    const downloadAndInstall = vi.fn(async (cb?: (ev: unknown) => void) => {
      cb?.({ event: "Started", data: { contentLength: 100 } });
      cb?.({ event: "Progress", data: { chunkLength: 100 } });
      cb?.({ event: "Finished" });
    });
    checkMock.mockResolvedValueOnce({
      version: "1.2.0",
      body: "New themes and article analysis improvements",
      downloadAndInstall,
    });

    render(<UpdateCheckMount />);

    expect(await screen.findByTestId("update-welcome-modal")).toBeInTheDocument();
    expect(screen.getByText("v1.2.0")).toBeInTheDocument();
    expect(screen.getByText(/New themes and article analysis improvements/)).toBeInTheDocument();

    await userEvent.click(screen.getByTestId("update-welcome-install"));
    await waitFor(() => {
      expect(downloadAndInstall).toHaveBeenCalledTimes(1);
      expect(relaunchMock).toHaveBeenCalledTimes(1);
    });
  });

  it("does not check when the setting is off, also on the first render after a page load", async () => {
    usePrefs.setState({ autoCheckUpdates: false });
    const container = document.body.appendChild(document.createElement("div"));

    render(<UpdateCheckMount />, { container, hydrate: true });

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(checkMock).not.toHaveBeenCalled();
  });

  it("keeps the result when a re-render happens while the check is pending", async () => {
    let resolveCheck: (value: unknown) => void = () => {};
    checkMock.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveCheck = resolve;
      }),
    );
    const { rerender } = render(<UpdateCheckMount />);
    await waitFor(() => expect(checkMock).toHaveBeenCalledTimes(1));

    rerender(<UpdateCheckMount />);
    resolveCheck({ version: "1.4.0" });

    expect(await screen.findByTestId("update-welcome-modal")).toBeInTheDocument();
    expect(checkMock).toHaveBeenCalledTimes(1);
  });

  it("auto-installs on launch when autoInstallUpdates is enabled", async () => {
    usePrefs.setState({
      autoCheckUpdates: true,
      autoInstallUpdates: true,
    });
    const downloadAndInstall = vi.fn().mockResolvedValue(undefined);
    checkMock.mockResolvedValueOnce({
      version: "1.3.0",
      body: "Auto-update release",
      downloadAndInstall,
    });

    render(<UpdateCheckMount />);

    await waitFor(() => {
      expect(downloadAndInstall).toHaveBeenCalledTimes(1);
      expect(relaunchMock).toHaveBeenCalledTimes(1);
    });
  });
});
