"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useRouter } from "next/navigation";
import { useLocalePick } from "@/i18n/IntlProvider";
import { ExternalLink, Lock, Paperclip } from "@/components/icons";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { db } from "@/lib/db/schema";
import type { NoteRecord } from "@/lib/db/types";
import type { Asset } from "@/lib/obsidian/types";
import { buildVaultIndex } from "@/lib/obsidian/markdown";
import { safePath } from "@/lib/obsidian/scan";

type Target = { path: string; aliases?: string[]; noteId?: string };

function Preview({ file, close }: { file: Asset; close: () => void }) {
  return <Modal open onClose={close} title={file.path} size="xl"><PreviewContent file={file}/></Modal>;
}

function PreviewContent({ file }: { file: Asset }) {
  const pick = useLocalePick();
  const image = useRef<HTMLImageElement>(null);
  const pdf = useRef<HTMLIFrameElement>(null);
  const download = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const src = URL.createObjectURL(file.blob);
    if (image.current) image.current.src = src;
    if (pdf.current) pdf.current.src = src;
    if (download.current) download.current.href = src;
    return () => URL.revokeObjectURL(src);
  }, [file]);
  return <>
      {file.blob.type === "application/pdf" ?
        <iframe title={file.path} className="h-[58vh] w-full rounded-xl" ref={pdf}/> :
        // eslint-disable-next-line @next/next/no-img-element
        <img ref={image} alt={file.path} className="mx-auto max-h-[58vh] max-w-full rounded-xl object-contain"/>}
      <a className="mt-3 inline-block text-sm text-accent-ink underline" ref={download} download={file.path.split("/").pop()}>{pick("İndir", "Download")}</a>
  </>;
}

export function useVaultLinks(note: NoteRecord | null | undefined, notes: NoteRecord[]) {
  const o = note?.obsidian;
  const vaultId = o?.vaultId;
  const router = useRouter();
  const pick = useLocalePick();
  const { toast } = useToast();
  const [file, setFile] = useState<Asset>();
  const [choice, setChoice] = useState<{ hits: Target[]; anchor: string }>();
  const data = useLiveQuery(async () => {
    if (!vaultId) return;
    const v = await db.obsidianVaults.get(vaultId);
    const paths: Target[] = [];
    await db.obsidianAssets.where("vaultId").equals(vaultId).each((a) => {
      if (!a.missing) paths.push({ path: a.path });
    });
    return { v, paths };
  }, [vaultId]);
  const resolve = useMemo(() => buildVaultIndex<Target>(!vaultId ? [] : [
    ...notes.flatMap((n) => n.obsidian?.vaultId === vaultId && !n.obsidian.missing ?
      [{ noteId: n.id, path: n.obsidian.path, aliases: n.obsidian.aliases }] : []),
    ...(data?.v?.id === vaultId ? data.paths : []),
  ]), [vaultId, notes, data]);
  if (!o || !note) return null;
  const warn = () => toast({ title: pick("Hedef bulunamadı veya seçime dahil edilmedi.", "Target is missing or outside your selection."), variant: "warn" });
  async function visit(hit: Target, anchor: string) {
    setChoice(undefined);
    if (hit.noteId) {
      let value = anchor;
      try { value = decodeURIComponent(anchor); } catch { /* literal percent */ }
      router.push("/w/" + note!.workspaceId + "/notes?id=" + hit.noteId + (value ? "&anchor=" + encodeURIComponent(value) : ""), { scroll: false });
    } else {
      const row = await db.obsidianAssets.where("[vaultId+path]").equals([o!.vaultId, hit.path]).first();
      if (row && !row.missing) setFile(row);
      else warn();
    }
  }
  function follow(raw: string) {
    const hits = resolve(o!.path, raw);
    const anchor = raw.split("|")[0]?.split("#")[1] ?? "";
    if (hits.length > 1) setChoice({ hits, anchor });
    else if (hits[0]) void visit(hits[0], anchor);
    else warn();
  }
  const attachments = Array.from(new Set(o.refs.flatMap((ref) => {
    const hits = resolve(o.path, ref);
    return hits.length === 1 && !hits[0]?.noteId ? [hits[0]!.path] : [];
  })));
  async function open() {
    const root = data?.v?.root;
    if (!root || !safePath(o!.path)) return warn();
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl("obsidian://open?path=" + encodeURIComponent(root.replace(/[\\/]+$/, "") + "/" + o!.path));
    } catch {
      toast({ title: pick("Obsidian açılamadı. Uygulamanın kurulu olduğunu kontrol et.", "Could not open Obsidian. Check that it is installed."), variant: "error" });
    }
  }
  const bar = <div className="flex min-h-10 shrink-0 items-center gap-3 overflow-x-auto whitespace-nowrap border-b border-rule bg-paper-2 px-4 py-1 text-xs text-ink-2">
    {o.linked && <Lock size={13} className="shrink-0 text-accent-ink"/>}
    <span>{o.path}</span>
    {o.missing && <strong className="text-err">{pick("Kaynak bulunamadı", "Source missing")}</strong>}
    {o.aliases.length > 0 && <span className="text-ink-3">{o.aliases.join(" · ")}</span>}
    {attachments.map((path) => <button type="button" key={path} className="inline-flex items-center gap-1 text-accent-ink hover:underline" onClick={() => visit({path},"")}><Paperclip size={13}/>{path}</button>)}
    {o.linked && !o.missing && <Button size="sm" variant="ghost" className="ml-auto shrink-0" onClick={open}>{pick("Obsidian’da aç", "Open in Obsidian")}<ExternalLink size={13}/></Button>}
    {choice && <Modal open onClose={() => setChoice(undefined)} title={pick("Hangi dosya açılsın?", "Which file should open?")}>
      <div className="grid gap-2">{choice.hits.map((hit) => <Button key={hit.path} className="justify-start" onClick={() => visit(hit, choice.anchor)}>{hit.path}</Button>)}</div>
    </Modal>}
    {file && <Preview file={file} close={() => setFile(undefined)}/>}
  </div>;
  return { follow, bar };
}
