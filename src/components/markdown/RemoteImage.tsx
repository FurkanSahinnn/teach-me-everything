"use client";

import { ImageIcon } from "lucide-react";
import { type MouseEvent, useState } from "react";
import { useLocalePick } from "@/i18n/IntlProvider";
import { fetchImageUrl } from "@/lib/markdown/fetch-image";
import { remoteHost } from "@/lib/markdown/remote-url";

/** Contacts the image's host only after the reader asks for the image. */
export function RemoteImage({ src, alt }: { src: string; alt: string }) {
  const pick = useLocalePick();
  const [url, setUrl] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "failed">("idle");

  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt={alt} onLoad={() => URL.revokeObjectURL(url)} className="max-w-full" />
    );
  }

  async function load(event: MouseEvent): Promise<void> {
    // The image may sit inside a link; loading it must not also follow it.
    event.preventDefault();
    event.stopPropagation();
    if (state === "loading") return;
    setState("loading");
    try {
      setUrl(await fetchImageUrl(src));
    } catch {
      setState("failed");
    }
  }

  const host = remoteHost(src);
  const label = state === "failed"
    ? pick(`Resim yüklenemedi, ${host} adresini yeniden dene`, `Could not load the image, try ${host} again`)
    : pick(`Resmi ${host} adresinden yükle`, `Load image from ${host}`);
  return (
    <button
      type="button"
      onClick={(event) => void load(event)}
      aria-busy={state === "loading"}
      title={src}
      className="inline-flex items-center gap-1.5 rounded-[6px] border border-dashed border-rule-strong bg-paper-2 px-2 py-1 text-[0.9em] text-ink-3 hover:text-ink"
    >
      <ImageIcon className="h-3.5 w-3.5" aria-hidden />
      {[alt, label].filter(Boolean).join(" · ")}
    </button>
  );
}
