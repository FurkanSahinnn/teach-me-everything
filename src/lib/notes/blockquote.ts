/** `text` as a markdown quote, line by line. */
export function blockquote(text: string): string {
  return text.split(/\r?\n/).map((line) => `> ${line}`).join("\n");
}
