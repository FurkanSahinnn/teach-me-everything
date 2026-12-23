"use client";

import { useTranslations } from "next-intl";
import { type CSSProperties, type MouseEvent, useEffect, useMemo, useRef } from "react";
import { MarkdownPreview } from "@/components/markdown/MarkdownPreview";
import type { WikilinkClickDetail } from "@/lib/notes/live-preview";
import { isRemoteUrl } from "@/lib/markdown/remote-url";
import { markdownTarget } from "@/lib/obsidian/markdown";
import { parseWikilinkTarget } from "@/lib/notes/live-preview/wikilink-widget";

type Props = {
  content: string;
  vault?: boolean;
  location?: string | null;
  line?: string | null;
  width: number;
  fontSize: number;
  onWikilinkClick: (detail: WikilinkClickDetail) => void;
};

/**
 * Obsidian's reading view: the note rendered through the same markdown-it
 * pipeline as lessons (callouts, Code Styler blocks, KaTeX, coloured text),
 * centred at the editor's width so switching modes doesn't reflow the page.
 */
export function NoteReadingView({ content, width, fontSize, onWikilinkClick, vault = false, location, line }: Props) {
  const t = useTranslations("notes.editor.cm_phrases");
  const labels = useMemo(
    () => ({ copy: t("Copy code"), copied: t("Copied"), collapsed: t("Collapsed code") }),
    [t],
  );

  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current;
    if (!vault || !el) return;
    el.scrollTop = 0;
    const nodes = Array.from(el.querySelectorAll<HTMLElement>("[data-vault-line]"));
    let focus: HTMLElement | undefined;
    if (location) {
      const key = location.normalize().toLowerCase();
      focus = nodes.find((n) => {
        const value = n.textContent?.trim().normalize().toLowerCase();
        return key.startsWith("^") ? value?.endsWith(key) : /^H[1-6]$/.test(n.tagName) && value === key;
      });
    } else if (line != null) {
      focus = nodes.reverse().find((n) => Number(n.dataset.vaultLine) <= Number(line));
    }
    if (focus) {
      focus.scrollIntoView({ block: "center" });
      focus.classList.add("bg-accent-wash", "ring-2", "ring-accent");
      return () => focus.classList.remove("bg-accent-wash", "ring-2", "ring-accent");
    }
  }, [content, location, line, vault]);
  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const link = (event.target as HTMLElement | null)?.closest<HTMLElement>(vault ? "[data-wikilink],a[href]" : "[data-wikilink]");
    if (!link) return;
    const href = link.getAttribute("href") ?? "";
    if (vault && !link.hasAttribute("data-wikilink") && (isRemoteUrl(href) || /^mailto:/i.test(href))) return;
    event.preventDefault();
    const heading = link.getAttribute("data-wikilink-heading");
    const raw = (link.getAttribute("data-wikilink") ?? markdownTarget(href)) + (heading ? "#" + heading : "");
    const parsed = parseWikilinkTarget(raw);
    onWikilinkClick({ raw, target: parsed.target, kind: parsed.kind, alias: parsed.alias });
  };

  return (
    <div ref={host} className="min-h-0 flex-1 overflow-auto" data-testid="note-reading-view" onClickCapture={handleClick}>
      <div
        className="mx-auto px-10 pb-[30vh] pt-7"
        style={{ maxWidth: width, fontSize } as CSSProperties}
      >
        <MarkdownPreview vault={vault} text={content} labels={labels} className="tme-reading" />
      </div>
    </div>
  );
}
