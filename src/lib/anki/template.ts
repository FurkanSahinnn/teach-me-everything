/** The part of Anki's card template language the import needs. */
import { stripTags } from "./html";
import { MAX_FIELD_CHARS } from "./types";

export type TemplateContext = {
  fields: Record<string, string>;
  frontSide?: string;
  /** Renders a `{{cloze:Field}}`; without it the raw field is used. */
  cloze?: (raw: string) => string;
  /** `{{type:Field}}` is an input box on the question side and the field on the answer side. */
  answerSide?: boolean;
};

export function isEmptyField(value: string): boolean {
  if (value.length > MAX_FIELD_CHARS) return false;
  return !/<(?:img|audio|video|svg|object|embed)\b/i.test(value) && !stripTags(value).replace(/&nbsp;/gi, " ").trim();
}

/** Work and output stop at the field limit: the converter refuses longer text anyway. */
export function renderTemplate(template: string, context: TemplateContext): string {
  if (template.length > MAX_FIELD_CHARS) return template;
  const value = (name: string): string => {
    if (name === "FrontSide") return context.frontSide ?? "";
    // `constructor` and friends are not fields.
    return Object.hasOwn(context.fields, name) ? context.fields[name]! : "";
  };
  const remember = <T>(work: (key: string) => T): ((key: string) => T) => {
    const done = new Map<string, T>();
    return (key) => {
      if (!done.has(key)) done.set(key, work(key));
      return done.get(key)!;
    };
  };
  const isEmpty = remember((name) => isEmptyField(value(name)));
  const asText = remember((name) => stripTags(value(name).slice(0, MAX_FIELD_CHARS + 1)));

  const parts = template.split(/\{\{([^{}]*)\}\}/);
  const hidden: boolean[] = [];
  let hiding = 0;
  let out = "";
  for (let position = 0; position < parts.length && out.length <= MAX_FIELD_CHARS; position += 1) {
    const part = parts[position]!;
    if (position % 2 === 0) {
      if (!hiding) out += part;
      continue;
    }
    const token = part.trim();
    if (token[0] === "#" || token[0] === "^") {
      const empty = isEmpty(token.slice(1).trim());
      const hide = token[0] === "#" ? empty : !empty;
      hidden.push(hide);
      if (hide) hiding += 1;
      continue;
    }
    if (token[0] === "/") {
      if (hidden.pop()) hiding -= 1;
      continue;
    }
    if (hiding) continue;
    const filters = token.split(":").map((entry) => entry.trim());
    const name = filters.pop() ?? "";
    let text = value(name);
    if (filters.includes("type") && !context.answerSide) text = "";
    else if (filters.includes("type") && filters.includes("cloze")) text = "";
    else if (filters.includes("cloze") || filters.includes("cloze-only")) text = context.cloze ? context.cloze(text) : text;
    else if (filters.includes("text")) text = asText(name);
    out += text;
  }
  return out;
}
