import { isTauriEnvWithOverride } from "@/lib/tauri/env";
import { tauriFetch } from "@/lib/tauri/fetch";
import { buildOAuthChatUpstream } from "@/lib/ai/upstream/oauth-request";
import { consumeAnthropicStream } from "./anthropic";
import { readAnthropicHttpError } from "./anthropic-error";
import type {
  ChatProvider,
  ChatRequest,
  ChatStreamHandle,
  ProviderCapabilities,
  StreamEvent,
} from "./types";

const SSE_MIME = "text/event-stream";

function mergeSignals(a: AbortSignal, b: AbortSignal): AbortSignal {
  if (a.aborted) return a;
  if (b.aborted) return b;
  const ctrl = new AbortController();
  a.addEventListener("abort", () => ctrl.abort(a.reason), { once: true });
  b.addEventListener("abort", () => ctrl.abort(b.reason), { once: true });
  return ctrl.signal;
}

/**
 * Talks to /api/ai/chat-oauth, which fronts @anthropic-ai/claude-agent-sdk
 * with the user's Claude Code OAuth token. The SDK handles the Anthropic
 * tool round-trip server-side; tool side effects are reproduced on the
 * client when this provider's stream surfaces tool_start / tool_input_delta
 * / tool_stop events.
 *
 * Reuses consumeAnthropicStream because the SDK forwards
 * BetaRawMessageStreamEvent payloads in the same vocabulary as Anthropic's
 * native SSE (message_start, content_block_*, message_delta, message_stop).
 */
export class AnthropicOAuthChatProvider implements ChatProvider {
  readonly id = "anthropic" as const;
  readonly capabilities: ProviderCapabilities = {
    cacheControl: true,
    toolUse: "native",
    streaming: true,
    vision: true,
  };

  streamChat(req: ChatRequest): ChatStreamHandle {
    const controller = new AbortController();
    const signal = req.signal
      ? mergeSignals(controller.signal, req.signal)
      : controller.signal;

    async function* run(): AsyncGenerator<StreamEvent> {
      let response: Response;
      try {
        if (isTauriEnvWithOverride()) {
          // Tauri: bypass the agent-SDK proxy and call Anthropic /v1/messages
          // directly with the OAuth bearer + `oauth-2025-04-20` beta flag.
          // The SDK's only job server-side was credential injection — the
          // SSE shape is canonical Anthropic so consumeAnthropicStream
          // handles it identically.
          const base = {
            model: req.model,
            system: req.system,
            messages: req.messages,
            max_tokens: req.maxTokens ?? 1024,
          };
          const hasTools = !!req.tools && req.tools.length > 0;
          const built = buildOAuthChatUpstream(
            hasTools
              ? { ...base, tools: req.tools, ...(req.tool_choice ? { tool_choice: req.tool_choice } : {}) }
              : base,
            req.apiKey,
          );
          if (!built.ok) {
            yield {
              kind: "error",
              status: 400,
              message: `${built.error.code}: ${built.error.message}`,
            };
            return;
          }
          response = await tauriFetch(built.request.url, {
            method: "POST",
            signal,
            headers: built.request.headers,
            body: built.request.body,
          });
          // Whether a subscription token may use custom tools is Anthropic's
          // call. An answer without tools beats no answer at all.
          if (hasTools && (response.status === 400 || response.status === 403)) {
            const plain = buildOAuthChatUpstream(base, req.apiKey);
            if (plain.ok) {
              response = await tauriFetch(plain.request.url, {
                method: "POST",
                signal,
                headers: plain.request.headers,
                body: plain.request.body,
              });
            }
          }
        } else {
          response = await fetch("/api/ai/chat-oauth", {
            method: "POST",
            signal,
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${req.apiKey}`,
            },
            body: JSON.stringify({
              model: req.model,
              system: req.system,
              messages: req.messages,
              max_tokens: req.maxTokens ?? 1024,
            }),
          });
        }
      } catch (err) {
        if (signal.aborted) {
          yield { kind: "abort" };
          return;
        }
        yield {
          kind: "error",
          status: 0,
          message: err instanceof Error ? err.message : "Network error",
        };
        return;
      }

      if (!response.ok || !response.body) {
        yield {
          kind: "error",
          status: response.status,
          message: await readAnthropicHttpError(response),
        };
        return;
      }

      const ct = response.headers.get("content-type") ?? "";
      if (!ct.startsWith(SSE_MIME) && !ct.includes("event-stream")) {
        yield {
          kind: "error",
          status: response.status,
          message: "Unexpected response type",
        };
        return;
      }

      for await (const event of consumeAnthropicStream(response.body, signal, {
        fallbackModel: req.model,
      })) {
        yield event;
      }
    }

    return { events: run(), abort: () => controller.abort() };
  }
}

let oauthSingleton: AnthropicOAuthChatProvider | null = null;

export function getAnthropicOAuthChatProvider(): AnthropicOAuthChatProvider {
  if (!oauthSingleton) oauthSingleton = new AnthropicOAuthChatProvider();
  return oauthSingleton;
}
