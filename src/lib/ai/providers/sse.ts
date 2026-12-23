// One Server-Sent-Events reader for every HTTP chat adapter.

export type SSEFrame = { event: string; data: string };

export const INCOMPLETE_STREAM_MESSAGE =
  "incomplete_stream: The response ended before it was complete.";

// Servers and proxies may delimit with CRLF. Matching against the whole buffer
// also covers a separator split between two network chunks.
const FRAME_SEPARATOR = /\r?\n\r?\n/;

export async function* parseSSE(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<SSEFrame> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let match: RegExpExecArray | null;
    while ((match = FRAME_SEPARATOR.exec(buffer)) !== null) {
      const frame = parseFrame(buffer.slice(0, match.index));
      buffer = buffer.slice(match.index + match[0].length);
      if (frame) yield frame;
    }
  }
  const last = parseFrame(buffer + decoder.decode());
  if (last) yield last;
}

function parseFrame(raw: string): SSEFrame | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) dataLines.push(line.slice(5).trim());
  }
  return dataLines.length === 0 ? null : { event, data: dataLines.join("\n") };
}
