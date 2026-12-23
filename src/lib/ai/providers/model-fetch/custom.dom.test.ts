import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { usePrefs } from "@/stores/prefs";
import { getModelFetchAdapter } from "./adapter";

const smartFetch = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tauri/fetch", () => ({ smartFetch }));

beforeEach(() => {
  usePrefs.setState({
    customEndpoints: [{ id: "home", label: "Home", baseUrl: "http://192.168.1.5:8000/v1/", family: "openai-compat", hasKey: true, createdAt: 1 }],
  });
});
afterEach(() => usePrefs.setState({ customEndpoints: [] }));

it("lists the models a custom endpoint reports", async () => {
  smartFetch.mockResolvedValue(new Response(JSON.stringify({ data: [{ id: "qwen3:8b" }] })));
  const adapter = getModelFetchAdapter("custom:home");
  const result = await adapter?.fetch({ apiKey: "k" });
  expect(result?.models.map((m) => m.id)).toEqual(["qwen3:8b"]);
  expect(smartFetch).toHaveBeenCalledWith(
    "http://192.168.1.5:8000/v1/models",
    expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer k" }) }),
  );
});
