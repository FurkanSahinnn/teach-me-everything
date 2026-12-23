import { describe, expect, it, vi } from "vitest";

import { POST as chat } from "../chat/route";
import { POST as chatOauth } from "../chat-oauth/route";
import { POST as chatResponses } from "../chat-responses/route";
import { POST as embed } from "../embed/route";
import { GET as research } from "../research/route";
import { GET as youtube } from "../research/youtube/route";
import { POST as testKey } from "../test/route";
import { rejectCrossOrigin } from "./guard";

vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: vi.fn(),
  createSdkMcpServer: vi.fn(),
  tool: vi.fn(),
}));

const req = (headers: Record<string, string>): Request =>
  new Request("http://localhost:3000/api/ai/x", { headers });

describe("rejectCrossOrigin", () => {
  it("accepts the app's own requests and clients that send no browser headers", () => {
    expect(rejectCrossOrigin(req({}))).toBeNull();
    expect(
      rejectCrossOrigin(req({ "sec-fetch-site": "same-origin", "sec-fetch-dest": "empty" })),
    ).toBeNull();
    expect(
      rejectCrossOrigin(req({ origin: "http://127.0.0.1:3000", host: "127.0.0.1:3000" })),
    ).toBeNull();
  });

  it.each([
    [{ "sec-fetch-site": "cross-site" }],
    [{ "sec-fetch-site": "same-site" }],
    [{ origin: "https://evil.example", host: "localhost:3000" }],
    [{ origin: "http://localhost:8080", host: "localhost:3000" }],
    [{ origin: "null" }],
    // An image or link in a note or answer that points at a route of this app.
    [{ "sec-fetch-site": "same-origin", "sec-fetch-dest": "image" }],
    [{ "sec-fetch-site": "none", "sec-fetch-dest": "document" }],
  ])("rejects %j", (headers) => {
    expect(rejectCrossOrigin(req(headers))?.status).toBe(403);
  });
});

describe("every /api/ai route is guarded", () => {
  it.each([
    ["chat", chat],
    ["chat-oauth", chatOauth],
    ["chat-responses", chatResponses],
    ["embed", embed],
    ["research", research],
    ["research/youtube", youtube],
    ["test", testKey],
  ])("%s refuses a cross-site request", async (_name, handler) => {
    const upstream = vi.spyOn(globalThis, "fetch");
    const res = await handler(req({ "sec-fetch-site": "cross-site" }));
    expect(res.status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();
    upstream.mockRestore();
  });
});
