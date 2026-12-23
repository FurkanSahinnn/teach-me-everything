import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { usePrefs } from "@/stores/prefs";
import { ChatModelRow } from "./ModelBindingRows";
import { listChatOptions } from "@/lib/ai/model-options";

vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(() => { cleanup(); usePrefs.setState({ customEndpoints: [] }); });

it("does not report a missing key for a keyless custom endpoint", () => {
  usePrefs.setState({
    customEndpoints: [{ id: "home", label: "Home", baseUrl: "http://localhost:9/v1", family: "openai-compat", hasKey: false, createdAt: 1 }],
  });
  const keys = { storedLoaded: true, isStored: () => false } as never;
  render(<ChatModelRow label="Chat" value="custom:home::qwen3" onChange={() => {}} options={listChatOptions()} keys={keys} />);
  expect(screen.getByText("qwen3")).toBeTruthy();
  expect(screen.queryByText(/No key/)).toBeNull();
});
