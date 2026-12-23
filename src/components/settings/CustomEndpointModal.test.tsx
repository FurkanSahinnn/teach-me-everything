import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CustomEndpointModal } from "./CustomEndpointModal";

const smartFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tauri/fetch", () => ({ smartFetch }));
vi.mock("@/hooks/useApiKeyManager", () => ({ useApiKeyManager: () => ({ setDraft: vi.fn(), save: vi.fn() }) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("tests a LAN endpoint through the desktop-aware fetch and never echoes the key", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("blocked by CSP"); }));
  smartFetch.mockRejectedValue(new Error("refused for Bearer sk-secret-123456"));
  render(<CustomEndpointModal open onClose={() => {}} pick={(_tr, en) => en} />);
  fireEvent.change(screen.getByPlaceholderText("http://localhost:11434/v1"), { target: { value: "http://192.168.1.5:8000/v1" } });
  fireEvent.change(screen.getByPlaceholderText("sk-..."), { target: { value: "sk-secret-123456" } });
  fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
  expect(await screen.findByText(/refused/)).toBeTruthy();
  expect(document.body.textContent).not.toContain("sk-secret-123456");
});
