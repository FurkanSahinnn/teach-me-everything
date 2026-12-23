import { resolveContextWindow } from "@/lib/ai/context-window";
import type { ChatMessage, SystemBlock } from "@/lib/ai/providers/types";

// Unknown ids are mostly self-hosted models, so assume a modest window.
const UNKNOWN_WINDOW = 32_000;
// Rough on purpose and on the high side: Turkish runs near 3 characters a token.
const CHARS_PER_TOKEN = 3;

const tokens = (chars: number): number => Math.ceil(chars / CHARS_PER_TOKEN);
const size = (message: ChatMessage): number =>
  tokens(typeof message.content === "string" ? message.content.length : JSON.stringify(message.content).length);

/**
 * The newest whole turns of `history` that still leave room for the system
 * prompt, the current message and the answer. A turn starts at a user message,
 * so an answer is never sent without its question. Stored messages are not
 * touched; this only shapes the request.
 */
export function trimHistory(
  history: ChatMessage[],
  request: {
    modelId: string;
    system: SystemBlock[];
    current: string;
    maxOutputTokens: number;
    /** Local runtimes load a model with far less context than it supports. */
    selfHosted?: boolean;
  },
): ChatMessage[] {
  const known = resolveContextWindow(request.modelId) ?? UNKNOWN_WINDOW;
  const window = request.selfHosted ? Math.min(known, UNKNOWN_WINDOW) : known;
  let budget =
    Math.floor(window * 0.9) -
    request.maxOutputTokens -
    tokens(request.system.reduce((sum, block) => sum + block.text.length, 0) + request.current.length);
  let start = history.length;
  let turn = 0;
  for (let i = history.length - 1; i >= 0; i -= 1) {
    const message = history[i]!;
    turn += size(message);
    if (message.role !== "user" && i > 0) continue;
    if (turn > budget) break;
    budget -= turn;
    turn = 0;
    start = i;
  }
  return history.slice(start);
}
