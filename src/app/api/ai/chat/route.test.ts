import { afterEach, describe, expect, it, vi } from "vitest";

import { POST } from "./route";

const KEY = "sk-secret-1234567890";

const post = (provider: string): Promise<Response> =>
  POST(
    new Request("http://localhost:3000/api/ai/chat", {
      method: "POST",
      headers: { authorization: `Bearer ${KEY}` },
      body: JSON.stringify({ provider, model: "m", system: [], messages: [] }),
    }),
  );

const upstream = (status: number, body: unknown): void => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status })),
  );
};

type ErrorBody = { code: string; error: Record<string, unknown> };

describe("POST /api/ai/chat upstream errors", () => {
  afterEach(() => vi.unstubAllGlobals());

  // The client adapters read `error.message`; a bare string is dropped.
  it("keeps the upstream error object so the client can show the reason", async () => {
    upstream(429, {
      error: { type: "rate_limit_error", message: "Slow down", details: [1] },
    });
    const res = await post("anthropic");
    const body = (await res.json()) as ErrorBody;

    expect(res.status).toBe(429);
    expect(body.code).toBe("rate_limited");
    expect(body.error).toMatchObject({
      type: "rate_limit_error",
      message: "Slow down",
      details: [1],
    });
  });

  it("reads a top-level message and never echoes the key", async () => {
    upstream(401, { message: `Incorrect API key: ${KEY}` });
    const text = await (await post("mistral")).text();

    expect(text).toContain("Incorrect API key");
    expect(text).not.toContain(KEY);
  });
});
