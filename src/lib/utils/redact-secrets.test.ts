import { expect, it } from "vitest";
import { redactSecrets } from "./redact-secrets";

it("removes keys quoted back by provider errors and keeps the rest", () => {
  const cases = [
    "401 Incorrect API key provided: sk-proj-abcdEFGH12345678",
    "GET https://x.googleapis.com/v1beta/models?key=AIzaSyA1234567890abcdefghijklm failed",
    "rejected header Authorization: Bearer abcdefgh12345678",
    '{"x-api-key":"abcdefgh12345678"}',
    "bad key sk-ant-api03-abcdefgh_12345678",
  ];
  for (const text of cases) expect(redactSecrets(text)).not.toMatch(/abcd|AIzaSy/i);
  expect(redactSecrets("HTTP 429: rate limit, retry in 20s")).toBe("HTTP 429: rate limit, retry in 20s");
});

it("strips a key it was handed even when the key has no recognisable shape", () => {
  expect(redactSecrets("rejected 0f8c-plain-key twice: 0f8c-plain-key", "0f8c-plain-key")).not.toContain("0f8c");
  expect(redactSecrets("nothing to hide", "")).toBe("nothing to hide");
});
