"use client";

import { type MouseEvent, useCallback, useMemo } from "react";
import { findChunkForRef } from "@/components/notebook/CitationChip";
import { useLocalePick } from "@/i18n/IntlProvider";
import type { ChunkRecord } from "@/lib/db/types";
import { type CodeStylerLabels, readCodeForCopy } from "@/lib/markdown/code-styler";
import { fetchImageUrl } from "@/lib/markdown/fetch-image";
import { remoteHost } from "@/lib/markdown/remote-url";
import { renderMarkdownToHtml } from "@/lib/markdown/render";
import { cn } from "@/lib/utils/cn";

const COPIED_RESET_MS = 1500;

// The renderer shows a remote image as a placeholder link naming its host;
// clicking it loads the image in place. Inside another link it is a span. After
// a failure the placeholder is an ordinary link that opens in the browser.
async function loadRemoteImage(placeholder: HTMLElement, failed: (host: string) => string): Promise<void> {
  if (placeholder.ariaBusy === "true") return;
  placeholder.ariaBusy = "true";
  const src = placeholder.getAttribute("href") ?? placeholder.title;
  try {
    const url = await fetchImageUrl(src);
    const image = document.createElement("img");
    image.onload = () => URL.revokeObjectURL(url);
    image.src = url;
    image.alt = placeholder.dataset.alt ?? "";
    placeholder.replaceWith(image);
  } catch {
    placeholder.ariaBusy = null;
    placeholder.dataset.failed = "";
    placeholder.textContent = `${failed(remoteHost(src))} ↗`;
  }
}

function copyCode(button: HTMLElement): void {
  const idle = button.dataset.label ?? button.textContent ?? "";
  void navigator.clipboard
    ?.writeText(readCodeForCopy(button))
    .then(() => {
      button.textContent = button.dataset.copiedLabel ?? idle;
      setTimeout(() => {
        button.textContent = idle;
      }, COPIED_RESET_MS);
    })
    .catch(() => {
      /* Clipboard access can be denied; the button just stays idle. */
    });
}

/**
 * Standalone markdown reading surface (study lessons, journal, the reader).
 * Renders through the markdown-it pipeline in `lib/markdown/render` — the same
 * engine VS Code's preview uses — and mounts the resulting HTML. That HTML is
 * safe: the renderer runs markdown-it with `html: false`, so no source byte can
 * inject markup (see render.ts). Citations are plain buttons in the HTML; one
 * delegated click handler turns them back into navigations.
 */
export function MarkdownPreview({
  text,
  className,
  citationChunks,
  onCitationClick,
  labels,
  vault = false,
  render,
}: {
  vault?: boolean;
  /**
   * Replaces the default renderer (the citation, label and vault props then do
   * nothing). It is mounted as HTML, so it must escape all source text itself.
   */
  render?: ((text: string) => string) | undefined;
  text: string;
  className?: string;
  citationChunks?: ChunkRecord[] | undefined;
  onCitationClick?: ((chunk: ChunkRecord) => void) | undefined;
  /** Overrides for the code block header strings (copy / copied / collapsed). */
  labels?: Partial<CodeStylerLabels> | undefined;
}) {
  const pick = useLocalePick();
  const html = useMemo(
    () => render ? render(text) : renderMarkdownToHtml(text, citationChunks, labels ? { labels, vault } : { vault }),
    [text, citationChunks, labels, vault, render],
  );
  // React 19 compares this prop by identity and rewrites innerHTML whenever
  // the object changes. Keyed on the string, an unrelated re-render leaves the
  // DOM alone, so classes added to it (a highlighted line) and open/copied
  // states survive.
  const innerHtml = useMemo(() => ({ __html: html }), [html]);

  const handleClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement | null;
      const copyButton = target?.closest<HTMLElement>("[data-code-copy]");
      if (copyButton) {
        // The button may sit inside a <summary>: keep the click from toggling it.
        event.preventDefault();
        event.stopPropagation();
        copyCode(copyButton);
        return;
      }
      const placeholder = target?.closest<HTMLElement>(".markdown-remote-image:not([data-failed])");
      if (placeholder) {
        event.preventDefault();
        event.stopPropagation();
        void loadRemoteImage(placeholder, (host) =>
          pick(`Resim yüklenemedi, ${host} adresini aç`, `Could not load the image, open ${host}`));
        return;
      }
      if (!onCitationClick || !citationChunks) return;
      const el = (event.target as HTMLElement | null)?.closest<HTMLElement>(
        "[data-citation-ref]",
      );
      const ref = el?.getAttribute("data-citation-ref");
      if (!ref) return;
      const chunk = findChunkForRef(ref, citationChunks);
      if (chunk) onCitationClick(chunk);
    },
    [onCitationClick, citationChunks, pick],
  );

  return (
    <div
      className={cn("markdown-preview text-ink-2", className)}
      onClick={handleClick}
      dangerouslySetInnerHTML={innerHtml}
    />
  );
}
