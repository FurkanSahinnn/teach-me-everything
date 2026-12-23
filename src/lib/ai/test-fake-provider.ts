// Test helper: a provider that replays one scripted event list per call.
import type { ChatRequest, StreamEvent } from "./providers/types";

export function reply(text: string, stopReason = "end_turn"): StreamEvent[] {
  return [
    { kind: "text", delta: text },
    { kind: "delta", stopReason, usage: { input_tokens: 10, output_tokens: 5 } },
  ];
}

export function scriptedProvider(script: StreamEvent[][]) {
  const requests: ChatRequest[] = [];
  return {
    requests,
    streamChat(request: ChatRequest) {
      const events = script[Math.min(requests.length, script.length - 1)] ?? [];
      requests.push(request);
      return {
        abort: () => undefined,
        events: (async function* () {
          yield* events;
        })(),
      };
    },
  };
}
