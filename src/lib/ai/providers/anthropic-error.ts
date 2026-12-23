// Turns Anthropic failures into the `code: message` strings the chat UI reads.

// Anthropic's `error.type` -> [UI code, HTTP status for errors sent mid-stream].
const BY_TYPE: Record<string, readonly [string, number]> = {
  authentication_error: ["unauthorized", 401],
  billing_error: ["billing", 402],
  permission_error: ["forbidden", 403],
  not_found_error: ["not_found", 404],
  request_too_large: ["request_too_large", 413],
  rate_limit_error: ["rate_limited", 429],
  api_error: ["upstream_error", 500],
  overloaded_error: ["overloaded", 529],
};

export function describeAnthropicError(
  type: string | undefined,
  message: string,
): { status: number; message: string } {
  const known = type ? BY_TYPE[type] : undefined;
  const code = known?.[0] ?? type;
  return { status: known?.[1] ?? 500, message: code ? `${code}: ${message}` : message };
}

/**
 * Read a failed response. Direct calls (desktop) return Anthropic's nested
 * `{ error: { type, message } }`; the dev proxy returns `{ code, error }`.
 */
export async function readAnthropicHttpError(response: Response): Promise<string> {
  let message = `HTTP ${response.status}`;
  let code: string | undefined;
  try {
    const raw = await response.text();
    try {
      const body = JSON.parse(raw) as {
        code?: unknown;
        error?: string | { type?: string; message?: string };
      };
      if (body.error && typeof body.error === "object") {
        const described = describeAnthropicError(body.error.type, body.error.message || message);
        return described.message;
      }
      if (typeof body.error === "string" && body.error) message = body.error;
      if (typeof body.code === "string" && body.code) code = body.code;
    } catch {
      if (raw && raw.length < 500) message = raw;
    }
  } catch {
    /* response body unavailable */
  }
  // The proxy folds every other status into "upstream_error".
  if (response.status === 529) code = "overloaded";
  return code ? `${code}: ${message}` : message;
}
