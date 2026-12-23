import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { usePrefs } from "@/stores/prefs";
import { ApiProviderDetail } from "./ApiProviderDetail";

vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

const keys = { remove: vi.fn(), isStored: () => true } as never;
const entry = { id: "custom:home", group: "custom", label: "Home" } as never;

beforeEach(() => {
  // The desktop shell replaces window.confirm with a function returning a Promise.
  vi.stubGlobal("confirm", vi.fn(() => Promise.resolve(false)));
  usePrefs.setState({
    customEndpoints: [{ id: "home", label: "Home", baseUrl: "http://localhost:9/v1", family: "openai-compat", hasKey: true, createdAt: 1 }],
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); usePrefs.setState({ customEndpoints: [] }); });

it("removes a custom endpoint only after the in-app confirmation", async () => {
  const remove = (keys as { remove: ReturnType<typeof vi.fn> }).remove;
  remove.mockReset();
  render(<ApiProviderDetail entry={entry} keys={keys} />);

  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  await Promise.resolve();
  expect(usePrefs.getState().customEndpoints).toHaveLength(1);
  expect(remove).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(usePrefs.getState().customEndpoints).toHaveLength(1);

  fireEvent.click(screen.getByRole("button", { name: "Remove" }));
  fireEvent.click(screen.getByRole("button", { name: "Yes, remove" }));
  await waitFor(() => expect(usePrefs.getState().customEndpoints).toHaveLength(0));
  expect(remove).toHaveBeenCalledWith("custom:home");
});
