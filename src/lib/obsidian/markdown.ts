import { JSON_SCHEMA, load } from "js-yaml";
import { extractTags } from "@/lib/notes/parser";

export type VaultFile = {
  path: string;
  aliases?: string[];
  tags?: string[];
  refs?: string[];
};

export function base(path: string): string {
  return (path.split("/").pop() ?? path).replace(/\.md$/i, "");
}

export function parent(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf("/")));
}

export function canonical(path: string): string {
  return path.normalize("NFC").toLowerCase().replace(/\.md$/, "");
}

function values(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value])
    .filter((s): s is string => typeof s === "string")
    .map((s) => s.trim()).filter(Boolean);
}

// Markdown destinations are file-relative. Bare wiki targets, in contrast,
// can refer to a basename anywhere in the vault.
export function markdownTarget(href: string) {
  return !href || /^(?:[a-z][a-z0-9+.-]*:|[./#])/i.test(href) ? href : "./" + href;
}

const PROPERTIES = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)^---[ \t]*\r?$/m;

/** Lines taken by a leading properties block, matched exactly as `parseMarkdown` reads it; 0 when there is none. */
export function frontmatterLineCount(content: string): number {
  const header = PROPERTIES.exec(content);
  return header?.index === 0 ? header[0].split("\n").length : 0;
}

export function parseMarkdown(content: string) {
  const header = PROPERTIES.exec(content);
  let props: Record<string, unknown> = {};
  let invalidYaml = false;
  if (header?.index === 0 && header[1]) {
    try {
      const doc: unknown = load(header[1], { schema: JSON_SCHEMA });
      if (doc && typeof doc === "object" && !Array.isArray(doc)) props = doc as Record<string, unknown>;
    } catch {
      invalidYaml = true;
    }
  }
  const aliases = values(props.aliases ?? props.alias);
  const tags = new Set([...extractTags(content), ...values(props.tags ?? props.tag)
    .map((s) => s.replace(/^#/, "").toLowerCase())]);
  const refs = new Set<string>();
  const prose = content.replace(/~~~[\s\S]*?~~~|\x60{3}[\s\S]*?\x60{3}|\x60[^\x60\n]*\x60/g, "");
  for (const match of prose.matchAll(/\[\[([^\]\n|]+)(?:\|[^\]\n]*)?\]\]|\[[^\]\n]*\]\(\s*<?([^)\n>]+)>?\s*\)/g)) {
    const ref = (match[1] ?? match[2] ?? "").trim();
    if (ref && !/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(ref)) refs.add(match[1] ? ref : markdownTarget(ref));
  }
  return { aliases, tags: [...tags], refs: [...refs], invalidYaml };
}

// Index paths separately from labels. Two notes with the same basename must
// never silently resolve by last edited time, even when only one is recent.
export function buildVaultIndex<T extends VaultFile>(files: T[]) {
  const paths = new Map<string, T[]>();
  const labels = new Map<string, T[]>();
  const add = (map: Map<string,T[]>, key: string, file: T) => {
    const k = canonical(key);
    const group = map.get(k) ?? [];
    if (!group.includes(file)) group.push(file);
    map.set(k, group);
  };
  for (const file of files) {
    add(paths, file.path, file);
    add(labels, base(file.path), file);
    for (const alias of file.aliases ?? []) add(labels, alias, file);
  }

  return (from: string, raw: string): T[] => {
    const ref = raw.split("|")[0]?.split("#")[0]?.trim() ?? "";
    let key = ref;
    try { key = decodeURIComponent(ref); } catch { /* literal percent */ }
    if (!key) return paths.get(canonical(from)) ?? [];
    if (!key.includes("/")) return labels.get(canonical(key)) ?? [];
    const relative = key.startsWith(".");
    const segments = relative && parent(from) ? parent(from).split("/") : [];
    for (const part of key.split("/")) {
      if (!part || part === ".") continue;
      if (part === "..") {
        if (!segments.length) return [];
        segments.pop();
      } else segments.push(part);
    }
    const target = segments.join("/");
    return paths.get(canonical(target)) ??
      (!relative ? paths.get(canonical(parent(from) + "/" + target)) : undefined) ?? [];
  };
}
