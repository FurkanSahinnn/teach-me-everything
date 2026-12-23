"use client";

// "Open with TME" for Markdown files. The Rust side (open_file.rs) reads the
// files the OS asked us to open and queues them; `tme://open-file` is only a
// ping. We drain the queue on mount as well, because on a cold start the ping
// fires before anything listens.

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { createNote, listNotesByWorkspace } from "@/lib/db/notes";
import { listWorkspaces } from "@/lib/db/workspaces";
import { isTauriEnv } from "@/lib/tauri/env";

type OpenedFile = {
  name: string;
  content?: string;
  error?: "not_markdown" | "too_large" | "not_utf8" | "unreadable";
};

export function DeepLinkMount(): null {
  const router = useRouter();
  const pathname = usePathname();
  const { toast } = useToast();
  const pick = useLocalePick();
  // Refs keep the latest values available to the listener without tearing the
  // subscription down on every provider re-render.
  const latest = useRef({ router, pathname, toast, pick });
  useEffect(() => {
    latest.current = { router, pathname, toast, pick };
  }, [router, pathname, toast, pick]);

  useEffect(() => {
    if (!isTauriEnv()) return;

    let cancelled = false;
    let unlisten: (() => void) | null = null;

    async function importFile(file: OpenedFile): Promise<void> {
      const { pick, toast, pathname, router } = latest.current;
      if (file.content === undefined) {
        const reason =
          file.error === "too_large"
            ? pick("Dosya 5 MB sınırını aşıyor.", "The file is larger than 5 MB.")
            : file.error === "not_utf8"
              ? pick("Dosya UTF-8 metin değil.", "The file is not UTF-8 text.")
              : file.error === "not_markdown"
                ? pick("Bu bir Markdown dosyası değil.", "This is not a Markdown file.")
                : pick("Dosya okunamadı.", "The file could not be read.");
        toast({
          title: pick("Dosya açılamadı", "Could not open the file"),
          description: `${file.name}: ${reason}`,
          variant: "error",
        });
        return;
      }

      const workspaces = await listWorkspaces({ includeArchived: true });
      const inUrl = /^\/w\/([^/]+)/.exec(pathname ?? "")?.[1];
      // Outside a workspace, the first active entry is the most recently updated.
      const workspace =
        workspaces.find((w) => w.id === inUrl) ?? workspaces.find((w) => w.archivedAt === null);
      if (!workspace) {
        toast({
          title: pick("Önce bir çalışma alanı oluştur", "Create a workspace first"),
          description: pick(
            `Sonra ${file.name} dosyasını yeniden aç.`,
            `Then open ${file.name} again.`,
          ),
          variant: "warn",
        });
        return;
      }

      const title = file.name.replace(/\.(md|markdown)$/i, "");
      // Opening the same unchanged file again must not pile up copies.
      const notes = await listNotesByWorkspace(workspace.id);
      const existing = notes.find((note) => note.content === file.content);
      const note =
        existing ??
        (await createNote({ workspaceId: workspace.id, title, content: file.content }));
      toast({
        title: pick("Dosya açıldı", "File opened"),
        description: existing
          ? pick(
              `${file.name} zaten "${workspace.name}" alanında; not açıldı.`,
              `${file.name} is already in "${workspace.name}"; opened that note.`,
            )
          : pick(
              `${file.name}, "${workspace.name}" alanına not olarak eklendi.`,
              `${file.name} was added to "${workspace.name}" as a note.`,
            ),
        variant: "info",
      });
      router.push(`/w/${workspace.id}/notes?id=${note.id}`);
    }

    async function drain(): Promise<void> {
      try {
        const { invoke } = await import("@tauri-apps/api/core");
        const files = await invoke<OpenedFile[]>("open_files_take");
        // The queue is already emptied, so finish even if we unmount meanwhile.
        for (const file of files) await importFile(file);
      } catch (err) {
        const { pick, toast } = latest.current;
        toast({
          title: pick("Dosya açılamadı", "Could not open the file"),
          description: err instanceof Error ? err.message : String(err),
          variant: "error",
        });
      }
    }

    void (async () => {
      try {
        const { listen } = await import("@tauri-apps/api/event");
        const handle = await listen("tme://open-file", () => void drain());
        if (cancelled) {
          handle();
          return;
        }
        unlisten = handle;
        await drain();
      } catch (err) {
        console.warn("[DeepLinkMount] Failed to subscribe to open-file events", err);
      }
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  return null;
}
