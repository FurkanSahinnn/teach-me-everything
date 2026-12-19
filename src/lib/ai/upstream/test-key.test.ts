import { afterEach, describe, expect, it, vi } from "vitest";
import { _setTauriEnvForTests } from "@/lib/tauri/env";
import { _setTauriFetchForTests } from "@/lib/tauri/fetch";
import { QUICK_START_PRESETS } from "../quick-start-presets";
import { testApiKey } from "./test-key";

afterEach(() => {
  _setTauriEnvForTests(null);
  _setTauriFetchForTests(null);
  vi.unstubAllGlobals();
});

describe("setup credential probes", () => {
  it.each(QUICK_START_PRESETS.filter((p) => p.requiresKey))(
    "propagates a rejected $label credential in desktop mode",
    async ({ providerId }) => {
      _setTauriEnvForTests(true);
      const probe = vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({ error: { message: "Rejected" } }, { status: 401 }),
      );
      _setTauriFetchForTests(probe);
      vi.stubGlobal("fetch", vi.fn());
      const result = await testApiKey({ provider: providerId, key: "mocked-api-key" });
      expect(result).toMatchObject({ ok: false, status: 401 });
      expect(fetch).not.toHaveBeenCalled();
      expect(probe).toHaveBeenCalledOnce();
      const [url, options] = probe.mock.calls[0]!;
      expect(String(url)).not.toContain("mocked-api-key");
      expect(options?.signal).toBeInstanceOf(AbortSignal);
    },
  );

  it("does not treat an HTTP error as a successful web probe", async () => {
    _setTauriEnvForTests(false);
    const probe = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ ok: true }, { status: 503 }));
    vi.stubGlobal("fetch", probe);
    const result = await testApiKey({ provider: "groq", key: "mocked-api-key" });
    expect(result).toMatchObject({ ok: false, status: 503 });
    expect(probe.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
