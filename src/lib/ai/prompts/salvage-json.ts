// Recovers the complete elements of a JSON array from a response that was cut
// off. An object that never closed is left out, so nothing half-written survives.

/** Complete objects of `"<key>": [...]`, or of a bare top-level array. */
export function salvageArrayItems(text: string, key: string): unknown[] {
  const keyed = new RegExp(`"${key}"\\s*:\\s*\\[`).exec(text);
  let start: number;
  if (keyed) start = keyed.index + keyed[0].length;
  else if (text.trimStart().startsWith("[")) start = text.indexOf("[") + 1;
  else return [];

  const items: unknown[] = [];
  let depth = 0;
  let objectStart = -1;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
    } else if (ch === "{") {
      if (depth === 0) objectStart = i;
      depth += 1;
    } else if (ch === "}" && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        try {
          items.push(JSON.parse(text.slice(objectStart, i + 1)));
        } catch {
          // A malformed element does not invalidate its neighbours.
        }
      }
    } else if (ch === "]" && depth === 0) {
      break;
    }
  }
  return items;
}
