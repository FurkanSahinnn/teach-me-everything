import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchImageUrl } from "./fetch-image";

const respond = (body: string, init: ResponseInit) =>
  vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(body, init));

describe("fetchImageUrl", () => {
  afterEach(() => vi.restoreAllMocks());

  it("returns the image as local data with its type", async () => {
    const fetchSpy = respond("bytes", { headers: { "content-type": "image/png" } });
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");

    await expect(fetchImageUrl("//cdn.example/p.png")).resolves.toBe("blob:x");

    expect(fetchSpy.mock.calls[0]?.[0]).toBe("https://cdn.example/p.png");
    const blob = create.mock.calls[0]?.[0] as Blob;
    expect(blob.type).toBe("image/png");
    expect(await blob.text()).toBe("bytes");
  });

  it("refuses error pages and anything that is not an image", async () => {
    respond("nope", { status: 404 });
    await expect(fetchImageUrl("https://cdn.example/p.png")).rejects.toThrow("404");
    respond("<html>", { headers: { "content-type": "text/html" } });
    await expect(fetchImageUrl("https://cdn.example/p.png")).rejects.toThrow("Not an image");
  });
});
