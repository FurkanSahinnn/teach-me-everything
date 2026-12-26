// A small, tolerant XML reader for documents inside slide decks and e-books.
//
// Web Workers have no `DOMParser`, and these files are untrusted. This reader
// builds plain objects only: a DOCTYPE is skipped unread, so entities declared
// there are never expanded and nothing external is ever fetched. Tag soup is
// accepted because real e-books contain it.

import { DocumentError } from "./document-error";

export type XmlNode = {
  /** Local name without the namespace prefix. */
  name: string;
  /** Names as written, prefix included: `id` and `r:id` can sit on one element. */
  attrs: Record<string, string>;
  children: (XmlNode | string)[];
};

const MAX_NODES = 500_000;
/** Everything that walks the tree is recursive, so its depth has to be bounded. */
const MAX_DEPTH = 200;

const HTML_VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const HTML_RAW = new Set(["script", "style"]);
const BLOCKS = ["address", "article", "aside", "blockquote", "center", "div", "dl", "fieldset", "figure", "footer", "form",
  "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "main", "nav", "ol", "p", "pre", "section", "table", "ul"];
/** End tags HTML lets an author leave out: what a start tag closes, and how far out it may look for it. */
const HTML_CLOSES = new Map<string, { open: readonly string[]; until: readonly string[] }>([
  ...BLOCKS.map((name) => [name, { open: ["p"], until: ["table", "td", "th", "caption", "object", "video", "audio", "svg", "math", "iframe", "canvas", "template"] }] as const),
  ["li", { open: ["li"], until: ["ul", "ol", "table"] }],
  ...["dt", "dd"].map((name) => [name, { open: ["dt", "dd"], until: ["dl", "table"] }] as const),
  ...["td", "th"].map((name) => [name, { open: ["td", "th"], until: ["tr", "table"] }] as const),
  ["tr", { open: ["tr"], until: ["table"] }],
  ...["thead", "tbody", "tfoot"].map((name) => [name, { open: ["thead", "tbody", "tfoot"], until: ["table"] }] as const),
]);
const NAME = /[^\s/>]+/y;
const ATTRIBUTE = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>"']+)))?/y;

export function parseXml(source: string, { html = false }: { html?: boolean } = {}): XmlNode {
  const root: XmlNode = { name: "#document", attrs: {}, children: [] };
  const stack: XmlNode[] = [root];
  let nodes = 0;
  let at = 0;
  const addText = (text: string): void => {
    if (text) stack[stack.length - 1]!.children.push(text);
  };
  const after = (needle: string, from: number): number => {
    const found = source.indexOf(needle, from);
    return found < 0 ? source.length : found + needle.length;
  };

  while (at < source.length) {
    const open = source.indexOf("<", at);
    if (open < 0) {
      addText(decodeEntities(source.slice(at)));
      break;
    }
    if (open > at) addText(decodeEntities(source.slice(at, open)));

    if (source.startsWith("<!--", open)) {
      at = after("-->", open + 4);
      continue;
    }
    if (source.startsWith("<![CDATA[", open)) {
      at = after("]]>", open + 9);
      addText(source.slice(open + 9, source.endsWith("]]>", at) ? at - 3 : at));
      continue;
    }
    if (source[open + 1] === "!") {
      const end = after(">", open);
      at = source.slice(open, end).includes("[") ? after(">", after("]", open)) : end;
      continue;
    }
    if (source[open + 1] === "?") {
      at = after("?>", open);
      continue;
    }

    const closing = source[open + 1] === "/";
    NAME.lastIndex = open + (closing ? 2 : 1);
    const raw = NAME.exec(source)?.[0];
    if (!raw || !/^[\p{L}_]/u.test(raw)) {
      addText("<");
      at = open + 1;
      continue;
    }
    const local = raw.slice(raw.indexOf(":") + 1);
    const name = html ? local.toLowerCase() : local;
    at = NAME.lastIndex;

    if (closing) {
      at = after(">", at);
      // An unmatched closing tag is ignored; a matched one closes what was left open inside it.
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i]!.name !== name) continue;
        stack.length = i;
        break;
      }
      continue;
    }

    const node: XmlNode = { name, attrs: Object.create(null) as Record<string, string>, children: [] };
    let selfClosed = false;
    while (at < source.length && source[at] !== ">") {
      selfClosed = source[at] === "/";
      ATTRIBUTE.lastIndex = at;
      const attribute = /[\s/]/.test(source[at]!) ? null : ATTRIBUTE.exec(source);
      if (!attribute) {
        at += 1;
        continue;
      }
      node.attrs[attribute[1]!] = decodeEntities(attribute[2] ?? attribute[3] ?? attribute[4] ?? "");
      at = ATTRIBUTE.lastIndex;
    }
    at += 1;

    const closes = html ? HTML_CLOSES.get(name) : undefined;
    for (let i = stack.length - 1; closes && i > 0 && !closes.until.includes(stack[i]!.name); i -= 1) {
      if (!closes.open.includes(stack[i]!.name)) continue;
      stack.length = i;
      break;
    }

    nodes += 1;
    if (nodes > MAX_NODES) throw new DocumentError("document_too_large");
    const leaf = selfClosed || (html && (HTML_VOID.has(name) || HTML_RAW.has(name)));
    if (!leaf && stack.length >= MAX_DEPTH) {
      if (!html) throw new DocumentError("document_broken");
      // Usually `<a>` or `<font>` left open again and again: those are given up,
      // and what is nested deeper still goes side by side.
      let block = stack.length - 1;
      while (block > 1 && !BLOCKS.includes(stack[block]!.name)) block -= 1;
      stack.length = Math.min(block + 1, MAX_DEPTH - 1);
    }
    stack[stack.length - 1]!.children.push(node);
    if (html && HTML_RAW.has(name)) {
      const end = source.indexOf(`</${raw}`, at);
      at = end < 0 ? source.length : after(">", end);
      continue;
    }
    if (!leaf) stack.push(node);
  }
  return root;
}

export function elements(node: XmlNode, name?: string): XmlNode[] {
  return node.children.filter((child): child is XmlNode => typeof child !== "string" && (!name || child.name === name));
}

export function child(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find((item): item is XmlNode => typeof item !== "string" && item.name === name);
}

/** Every element with this name below `node`, in document order. */
export function descendants(node: XmlNode, name: string): XmlNode[] {
  const found: XmlNode[] = [];
  const visit = (parent: XmlNode): void => {
    for (const item of parent.children) {
      if (typeof item === "string") continue;
      if (item.name === name) found.push(item);
      visit(item);
    }
  };
  visit(node);
  return found;
}

export function textOf(node: XmlNode): string {
  return node.children.map((item) => (typeof item === "string" ? item : textOf(item))).join("");
}

/** Reads the bytes in the encoding the document declares; older e-books are not always UTF-8. */
export function decodeXml(bytes: Uint8Array): string {
  const [a, b] = bytes;
  let label = "utf-8";
  if (a === 0xff && b === 0xfe) label = "utf-16le";
  else if (a === 0xfe && b === 0xff) label = "utf-16be";
  else {
    const head = String.fromCharCode(...bytes.subarray(0, 200));
    label = /^[^<]*<\?xml[^>]*?encoding\s*=\s*["']([\w.:-]+)["']/.exec(head)?.[1] ?? label;
    // Declared as UTF-16 but readable as single bytes: the declaration is wrong.
    if (/^utf-?16/i.test(label)) label = "utf-8";
  }
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

function decodeEntities(text: string): string {
  if (!text.includes("&")) return text;
  return text.replace(/&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([A-Za-z][A-Za-z\d]{1,9}));/g, (whole, decimal?: string, hex?: string, name?: string) => {
    if (name) return ENTITIES.get(name) ?? whole;
    const code = decimal ? Number(decimal) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "\uFFFD";
  });
}

// XML's own five plus the XHTML 1.1 set EPUB 2 books may use.
const ENTITIES = new Map<string, string>([
  ["amp", "&"], ["lt", "<"], ["gt", ">"], ["quot", '"'], ["apos", "'"],
  ...(
    [
      [160, "nbsp iexcl cent pound curren yen brvbar sect uml copy ordf laquo not shy reg macr deg plusmn sup2 sup3 acute micro para middot cedil sup1 ordm raquo frac14 frac12 frac34 iquest Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml"],
      [913, "Alpha Beta Gamma Delta Epsilon Zeta Eta Theta Iota Kappa Lambda Mu Nu Xi Omicron Pi Rho"],
      [931, "Sigma Tau Upsilon Phi Chi Psi Omega"],
      [945, "alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron pi rho sigmaf sigma tau upsilon phi chi psi omega"],
    ] as const
  ).flatMap(([start, names]) => names.split(" ").map((name, index): [string, string] => [name, String.fromCharCode(start + index)])),
  ...(
    "OElig:152 oelig:153 Scaron:160 scaron:161 Yuml:178 fnof:192 circ:2C6 tilde:2DC ensp:2002 emsp:2003 thinsp:2009 zwnj:200C zwj:200D lrm:200E rlm:200F " +
    "ndash:2013 mdash:2014 lsquo:2018 rsquo:2019 sbquo:201A ldquo:201C rdquo:201D bdquo:201E dagger:2020 Dagger:2021 bull:2022 hellip:2026 permil:2030 " +
    "prime:2032 Prime:2033 lsaquo:2039 rsaquo:203A oline:203E frasl:2044 euro:20AC trade:2122 larr:2190 uarr:2191 rarr:2192 darr:2193 harr:2194 " +
    "lArr:21D0 uArr:21D1 rArr:21D2 dArr:21D3 hArr:21D4 forall:2200 part:2202 exist:2203 empty:2205 nabla:2207 isin:2208 notin:2209 ni:220B prod:220F sum:2211 " +
    "minus:2212 lowast:2217 radic:221A prop:221D infin:221E ang:2220 and:2227 or:2228 cap:2229 cup:222A int:222B there4:2234 sim:223C cong:2245 asymp:2248 " +
    "ne:2260 equiv:2261 le:2264 ge:2265 sub:2282 sup:2283 nsub:2284 sube:2286 supe:2287 oplus:2295 otimes:2297 perp:22A5 sdot:22C5 loz:25CA"
  ).split(" ").map((pair): [string, string] => {
    const [name, code] = pair.split(":") as [string, string];
    return [name, String.fromCharCode(parseInt(code, 16))];
  }),
]);
