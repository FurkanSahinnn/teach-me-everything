import { parseJsonToolUseFromText } from "@/lib/ai/providers/tool-translator";

const FENCE = "```json";
const CALL_START = '{"tool":';

/**
 * Display-only: models without native tools write their calls as fenced JSON,
 * which the runner removes once the stream ends. This hides the same block
 * while it is still arriving, without delaying any other text.
 */
export function hideStreamingToolBlocks(text: string): string {
  if (!text.includes(FENCE)) return text;
  const parsed = parseJsonToolUseFromText(text);
  let visible = parsed.toolUses.length > 0 ? parsed.cleanText : text;

  // An unclosed block is held back only while it can still turn out to be a call.
  const open = visible.lastIndexOf(FENCE);
  if (open < 0) return visible;
  const body = visible.slice(open + FENCE.length);
  if (body.includes("```")) return visible;
  const head = body.replace(/\s/g, "").slice(0, CALL_START.length);
  if (CALL_START.startsWith(head)) visible = visible.slice(0, open).trimEnd();
  return visible;
}
