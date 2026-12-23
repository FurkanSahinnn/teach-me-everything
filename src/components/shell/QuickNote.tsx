"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useWorkspaces } from "@/lib/db/hooks";
import { createNote } from "@/lib/db/notes";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { Save } from "@/components/icons";

export function QuickNote({ workspaceId, onClose }: { workspaceId: string | undefined; onClose: () => void }) {
  const pick = useLocalePick();
  const { toast } = useToast();
  // The open workspace stays a valid target even when it is archived.
  const workspaces = useWorkspaces(true).filter((w) => w.archivedAt === null || w.id === workspaceId);
  const [target, setTarget] = useState(workspaceId ?? "");
  const [content, setContent] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const selected = workspaces.find((w) => w.id === target) ?? (!target ? workspaces[0] : undefined);

  async function save() {
    if (!selected || !content.trim() || saving) return;
    setSaving(true);
    setError(false);
    try {
      await createNote({ workspaceId: selected.id, content, title: content.trim().split("\n")[0]?.replace(/^#{1,6}\s+/, "").slice(0, 80) ?? "" });
      toast({ variant: "success", title: pick("Not kaydedildi", "Note saved"), description: pick(selected.name, selected.nameEn ?? selected.name) });
      onClose();
    } catch {
      setSaving(false);
      setError(true);
    }
  }

  return (
    <Modal open onClose={() => { if (!saving) onClose(); }} title={pick("Hızlı not", "Quick note")}
      closeLabel={pick("Kapat", "Close")} initialFocusRef={input} closeOnBackdrop={!content.trim()} closeOnEsc={!content.trim()}
      footer={workspaces.length ? <>
        <Button size="sm" variant="ghost" onClick={onClose} disabled={saving}>{pick("Vazgeç", "Cancel")}</Button>
        <Button size="sm" variant="primary" loading={saving} disabled={!selected || !content.trim()} onClick={() => void save()}>
          <Save className="size-4" aria-hidden />{pick("Notu kaydet", "Save note")}
        </Button>
      </> : null}>
      {workspaces.length ? (
        <div className="space-y-3">
          <label className="block text-[13px] font-medium">
            {pick("Çalışma alanı", "Workspace")}
            <select value={selected?.id ?? ""} onChange={(event) => setTarget(event.target.value)}
              disabled={saving} className="mt-1.5 block h-10 w-full rounded-sm border border-rule bg-paper-2 px-3">
              {!selected && <option value="">{pick("Çalışma alanı seç", "Choose a workspace")}</option>}
              {workspaces.map((w) => <option key={w.id} value={w.id}>{pick(w.name, w.nameEn ?? w.name)}</option>)}
            </select>
          </label>
          <textarea ref={input} autoFocus value={content} rows={6} disabled={saving} aria-label={pick("Not içeriği", "Note content")}
            placeholder={pick("Aklındaki fikri yaz…", "Capture a thought…")}
            onChange={(e) => setContent(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void save();
              }
            }} className="block max-h-[45dvh] min-h-24 w-full resize-y rounded-md border border-rule bg-paper p-3 leading-relaxed" />
          {error && <p role="alert" className="text-sm text-err">{pick("Not kaydedilemedi. Tekrar dene.", "Could not save note. Try again.")}</p>}
        </div>
      ) : (
        <div className="space-y-3">
          <p>{pick("Notlarını saklamak için önce bir çalışma alanı oluştur.", "Create a workspace for your notes first.")}</p>
          <Link href="/dashboard?new=workspace" onClick={onClose} className="inline-block font-semibold text-accent-ink hover:underline">
            {pick("Çalışma alanı oluştur", "Create workspace")}
          </Link>
        </div>
      )}
    </Modal>
  );
}
