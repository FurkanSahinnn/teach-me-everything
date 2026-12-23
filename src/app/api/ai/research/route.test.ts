import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const lookupMock = vi.fn();
vi.mock("node:dns/promises", () => ({
  lookup: (host: string) => lookupMock(host),
}));

import { GET } from "./route";

const fetchMock = vi.fn();

const get = (url: string): Promise<Response> =>
  GET(new Request(`http://localhost:3000/api/ai/research?url=${encodeURIComponent(url)}`));

describe("GET /api/ai/research", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockReset();
    lookupMock.mockReset().mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("returns upstream HTML so that a navigation can never render it", async () => {
    const html = "<script>alert(localStorage)</script><title>Ş</title>";
    fetchMock.mockResolvedValueOnce(
      new Response(html, { headers: { "content-type": "text/html" } }),
    );
    const res = await get("https://example.com/a");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    // The client reader only calls .text().
    expect(await res.text()).toBe(html);
  });

  it.each([
    "http://127.0.0.1/",
    "http://[::1]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[fd00::1]/",
    "http://[fe80::1]/",
    "http://10.1.2.3/",
    "http://169.254.169.254/",
    "http://localhost./",
    "http://printer.local/",
  ])("refuses the private target %s", async (url) => {
    expect((await get(url)).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refuses a public name that resolves to a private address", async () => {
    lookupMock.mockResolvedValue([{ address: "192.168.1.1", family: 4 }]);
    expect((await get("https://rebind.example/")).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("re-checks every redirect hop", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: "http://[::1]:11434/" } }),
    );
    expect((await get("https://example.com/")).status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
