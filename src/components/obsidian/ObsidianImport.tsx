"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLiveQuery } from "dexie-react-hooks";
import { useLocalePick } from "@/i18n/IntlProvider";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ArrowRight, CheckCircle2, Folder, FolderTree, Lock, Upload } from "@/components/icons";
import { db } from "@/lib/db/schema";
import { createWorkspace } from "@/lib/db/workspaces";
import { useWorkspaces } from "@/lib/db/hooks";
import { fingerprint, importVault, vaultNotes } from "@/lib/db/obsidian";
import { isTauriEnv } from "@/lib/tauri/env";
import { parent } from "@/lib/obsidian/markdown";
import { scanFolder, selectFiles, desktopFolder, webFolder, overlaps, type Scan } from "@/lib/obsidian/scan";
import type { ImportRun } from "@/lib/obsidian/types";
import { usePrefs } from "@/stores/prefs";
import { History, Issues, Results } from "./Report";

function folderList(scan: Scan) {
  const folders = new Set<string>();
  for (const f of scan.files) {
    let path = parent(f.path);
    if (!path) folders.add("");
    while (path && !folders.has(path)) { folders.add(path); path = parent(path); }
  }
  return Array.from(folders).sort();
}

export function ObsidianImport({ workspaceId }: { workspaceId?: string }) {
  const pick = useLocalePick();
  const [open, setOpen] = useState(false);
  const label = pick("Obsidian’dan içe aktar", "Import from Obsidian");
  return <>
    {workspaceId ?
      <Button variant="ghost" size="sm" className="w-full min-w-0 justify-start px-2" title={label} onClick={() => setOpen(true)}>
        <Upload size={15} className="shrink-0"/><span className="truncate">{label}</span>
      </Button> :
      <div className="flex flex-wrap items-center gap-4 border-b border-rule p-5">
        <span className="rounded-xl bg-accent-wash p-3 text-accent-ink"><FolderTree size={22}/></span>
        <div className="min-w-48 flex-1">
          <h3 className="text-sm font-semibold">Obsidian</h3>
          <p className="mt-1 text-[13px] text-ink-3">{pick("Notlarını aktar, bağlı kasaları ve geçmişi yönet.", "Bring in notes and manage connected vaults and import history.")}</p>
        </div>
        <Button size="sm" onClick={() => setOpen(true)}>{label}<ArrowRight size={15}/></Button>
      </div>}
    {open && <Wizard title={label} workspaceId={workspaceId} close={() => setOpen(false)} />}
  </>;
}

function Wizard({ title, workspaceId, close }: { title: string; workspaceId: string | undefined; close: () => void }) {
  const pick = useLocalePick();
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const controller = useRef<AbortController | null>(null);
  const paused = useRef(false);
  const [busy, setBusy] = useState<"reading" | "writing" | "paused" | null>(null);
  const [progress, setProgress] = useState([0, 0]);
  const [error, setError] = useState("");
  const [scan, setScan] = useState<Scan>();
  const [target, setTarget] = useState("");
  const [excluded, setExcluded] = useState<string[]>([]);
  const [attachments, setAttachments] = useState(true);
  const [linked, setLinked] = useState(false);
  const [result, setResult] = useState<ImportRun>();
  const workspaces = useWorkspaces();
  const root = usePrefs((s) => s.vault.rootPath);
  const selection = useMemo(() => ({ excluded, attachments }), [excluded, attachments]);
  const folders = useMemo(() => scan ? folderList(scan) : [], [scan]);
  const preview = useMemo(() => scan && selectFiles(scan, selection), [scan, selection]);
  const existing = useLiveQuery(async () => {
    if (!target || !scan || busy || result) return null;
    const v = await db.obsidianVaults.where("[workspaceId+sourceKey]").equals([target, await fingerprint(scan)]).first();
    if (!v) return null;
    const notes = await vaultNotes(target, v.id);
    const assets = await db.obsidianAssets.where("vaultId").equals(v.id).toArray();
    return { linked: v.linked, files: new Map([...notes.map((n) => [n.obsidian!.path, n.obsidian!.hash] as const),
      ...assets.map((a) => [a.path, ""] as const)]) };
  }, [target, scan, busy, result]);
  const conflicts = preview?.files.filter((f) => existing?.files.has(f.path)) ?? [];
  const blocked = existing?.linked || (linked && !!existing) || existing === undefined;
  const notes = preview?.files.filter((f) => f.content !== undefined) ?? [];
  const pdfs = preview?.files.filter((f) => f.mime === "application/pdf").length ?? 0;
  const size = preview?.files.reduce((a, f) => a + f.size, 0) ?? 0;
  useEffect(() => () => controller.current?.abort(), []);

  async function read(files?: File[]) {
    if (!files && !isTauriEnv()) { input.current?.click(); return; }
    const ctrl = new AbortController();
    controller.current = ctrl;
    setError("");
    setBusy("reading");
    setProgress([0, 0]);
    try {
      const path = files ? null : await (await import("@tauri-apps/plugin-dialog")).open({ directory: true, recursive: true });
      if (!files && !path) return;
      if (overlaps(root, path)) {
        setError(pick("İki yönlü eşitleme klasöründen ayrı bir kasa seç.", "Choose a vault separate from the two-way sync folder."));
        return;
      }
      const folder = files ? webFolder(files) : await desktopFolder(path!, ctrl.signal);
      const next = await scanFolder(folder, ctrl.signal, (n) => setProgress([n, folder.entries.length]));
      ctrl.signal.throwIfAborted();
      setExcluded([]);
      setAttachments(true);
      setLinked(false);
      setTarget("");
      setScan(next);
    } catch {
      if (!ctrl.signal.aborted) setError(pick("Klasör okunamadı. Konumu ve okuma iznini kontrol et.", "Could not read this folder. Check its location and permissions."));
    } finally { setBusy(null); }
  }

  async function start() {
    if (!preview || !notes.length || blocked || overlaps(root, preview.root)) return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    paused.current = false;
    setProgress([0, preview.files.length]);
    setBusy("writing");
    setError("");
    try {
      const workspaceId = target || (await createWorkspace({ name: preview.name, color: "#8961c4",
        initials: preview.name.slice(0,2).toUpperCase() })).id;
      setTarget(workspaceId);
      const report = await importVault(preview, { workspaceId, selection, linked, signal: ctrl.signal,
        checkpoint: async (done) => {
          setProgress([done, preview.files.length]);
          while (paused.current && !ctrl.signal.aborted) await new Promise((resolve) => setTimeout(resolve, 150));
        } });
      setResult(report);
    } catch (e) {
      setScan(undefined);
      setError(ctrl.signal.aborted ? pick("Aktarım durduruldu. Kaydedilen grupları geçmişten yönetebilirsin.", "Import stopped. Manage saved batches in history.") :
        e instanceof Error && e.name === "QuotaExceededError" ? pick("Yeterli depolama alanı yok. Yer açtıktan sonra devam et.", "Out of storage. Free up space before resuming.") :
        pick("Aktarım tamamlanamadı. Geçmişi ve kullanılabilir alanı kontrol et.", "Import incomplete. Check history and available storage."));
    } finally { setBusy(null); }
  }

  const back = () => { setScan(undefined); setResult(undefined); setError(""); };
  const total = progress[1] ?? 0;
  const done = progress[0] ?? 0;

  return <Modal open title={title} size={preview && !result ? "xl" : "lg"} onClose={() => { if (!busy) close(); }}
    closeOnBackdrop={!busy} closeOnEsc={!busy} hideClose={!!busy}
    footer={busy ? <>
      <Button variant="ghost" onClick={() => controller.current?.abort()}>{pick("İptal et", "Cancel")}</Button>
      {busy !== "reading" && <Button onClick={() => {
        paused.current = !paused.current;
        setBusy(paused.current ? "paused" : "writing");
      }}>{busy === "paused" ? pick("Devam et", "Resume") : pick("Duraklat", "Pause")}</Button>}
    </> : result ? <>
      <Button variant="ghost" onClick={back}>{pick("Geçmiş", "History")}</Button>
      <Button variant="primary" onClick={async () => {
        const rows = await vaultNotes(result.workspaceId, result.vaultId);
        const first = rows.find((n) => n.obsidian?.runId === result.id) ?? rows[0];
        close();
        router.push("/w/" + result.workspaceId + "/notes" + (first ? "?id=" + first.id : ""));
      }}>{pick("Notları aç", "Open notes")}<ArrowRight size={15}/></Button>
    </> : preview ? <>
      <Button variant="ghost" onClick={back}>{pick("Geri", "Back")}</Button>
      <Button variant="primary" disabled={!!blocked || !notes.length || overlaps(root, preview.root)} onClick={start}>
        {linked ? pick("Kasayı bağla", "Connect vault") : pick("İçe aktar", "Import")}<ArrowRight size={15}/>
      </Button>
    </> : undefined}>
    <input hidden type="file" multiple {...{ webkitdirectory: "" }} ref={input} onChange={(e) => {
      const files = Array.from(e.target.files ?? []); e.target.value = "";
      if (files.length) void read(files);
    }}/>
    {error && <p className="mb-4 rounded-lg bg-paper-2 p-3 text-sm text-err" role="alert">{error}</p>}
    {busy ? <div className="space-y-4 py-6 text-sm" role="status">
      <p className="font-semibold">{busy === "reading" ? pick("Kasa taranıyor…", "Scanning vault…") : busy === "paused" ?
        pick("Duraklatıldı", "Paused") : pick("Dosyalar kaydediliyor…", "Saving files…")}</p>
      <progress className="h-2 w-full accent-[var(--color-accent)]" max={total || 1} value={total ? done : undefined} />
      {!!total && <p className="text-xs tabular-nums text-ink-3">{done} / {total}</p>}
    </div> : result ? <div className="space-y-4">
      <h3 className="flex items-center gap-2 font-semibold"><CheckCircle2 size={20} className="text-accent-ink"/>{result.name} · {pick("Aktarım tamamlandı", "Import complete")}</h3>
      <Results run={result}/>
      <p className="text-sm text-ink-3">{pick("Sohbette “Obsidian kasası” bağlamını açarak yalnızca seçtiğin notlara dayalı yanıt alabilirsin.", "Turn on the “Obsidian vault” context in Chat for answers based on the notes you choose.")}</p>
    </div> : !preview ? <>
      <div className="flex flex-col items-center rounded-2xl border border-dashed border-rule-strong bg-paper-2 px-6 py-9 text-center">
        <span className="mb-4 rounded-2xl border border-rule bg-paper p-3 text-accent-ink"><FolderTree size={28}/></span>
        <h3 className="text-lg font-semibold">{pick("Kasa klasörünü seç", "Choose your vault folder")}</h3>
        <p className="mb-5 mt-1 max-w-sm text-sm leading-6 text-ink-2">{pick("Önce notlarını, bağlantılarını ve eklerini gözden geçir. Obsidian’ın kurulu olması gerekmez.", "Preview notes, links and attachments before importing. Obsidian doesn’t need to be installed.")}</p>
        <Button variant="primary" onClick={() => read()}><Folder size={16}/>{pick("Klasör seç", "Choose folder")}</Button>
      </div>
      <p className="mt-4 flex items-center gap-2 text-xs text-ink-3"><Lock size={14} className="shrink-0"/>{pick("Dosyalar bilgisayarında okunur. Kaynak klasöre hiçbir şey yazılmaz.", "Files are read locally. Nothing is written to the source folder.")}</p>
      <History workspaceId={target || workspaceId}/>
    </> : <div className="space-y-4 text-sm [&_input]:accent-accent">
      <h3 className="flex items-center gap-2 break-all text-base font-semibold"><Folder size={18} className="text-accent-ink"/>{preview.name}
        <span className="ml-auto shrink-0 text-xs font-normal text-ink-3">{size < 1048576 ? Math.ceil(size / 1024) + " KB" : (size / 1048576).toFixed(1) + " MB"}</span>
      </h3>
      <div className="grid grid-cols-3 gap-px overflow-hidden rounded-xl border border-rule bg-rule sm:grid-cols-6">
        {[[pick("Not", "Notes"),notes.length], [pick("Klasör", "Folders"),folderList(preview).filter(Boolean).length],
          [pick("Görsel", "Images"),preview.files.length - notes.length - pdfs], ["PDF",pdfs],
          [pick("Etiket", "Tags"), new Set(notes.flatMap((n) => n.tags)).size],
          [pick("Bağlantı", "Links"), notes.reduce((a,n) => a + n.refs.length,0)]].map(([label,count]) =>
          <div key={label} className="bg-paper-2 px-3 py-2.5"><div className="text-lg font-semibold tabular-nums">{count}</div><div className="text-xs text-ink-3">{label}</div></div>)}
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-2">
          <h4 className="font-semibold">{pick("Aktarılacak klasörler", "Folders to import")}</h4>
          <div className="max-h-44 space-y-1 overflow-auto rounded-xl border border-rule p-2">
            {folders.map((dir) => {
              const disabled = excluded.some((d) => !!d && dir.startsWith(d + "/"));
              return <label key={dir} className="flex cursor-pointer items-center gap-2 break-all rounded-md px-1.5 py-1 hover:bg-paper-2">
                <input type="checkbox" disabled={disabled} checked={!disabled && !excluded.includes(dir)}
                  onChange={() => setExcluded(excluded.includes(dir) ? excluded.filter((d) => d !== dir) : [...excluded, dir])}/>
                {dir || pick("Ana klasördeki dosyalar", "Files at vault root")}
              </label>;
            })}
            {!folders.length && pick("Uygun dosya yok.", "No supported files.")}
          </div>
          <label className="flex items-center gap-2"><input type="checkbox" checked={attachments} onChange={() => setAttachments(!attachments)}/>{pick("Görsel ve PDF eklerini al", "Include images and PDFs")}</label>
        </div>

        <div className="space-y-2">
          <label className="block font-semibold" htmlFor="obsidian-target">{pick("Çalışma alanı", "Workspace")}</label>
          <select id="obsidian-target" className="w-full rounded-lg border border-rule bg-paper p-2" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">{pick("Yeni alan", "New workspace")} · {preview.name}</option>
            {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          {[false, true].map((mode) =>
            <label key={String(mode)} className={"flex items-start gap-2 rounded-xl border p-3 " + (mode === linked ? "border-accent bg-accent-wash" : "border-rule")}>
              <input type="radio" name="obsidian-mode" className="mt-1" checked={mode === linked} disabled={mode && !preview.root} onChange={() => setLinked(mode)}/>
              <span><strong>{mode ? pick("Salt okunur bağla", "Connect read-only") : pick("Bir kez içe aktar", "Import once")}</strong>
                <span className="mt-0.5 block text-xs leading-5 text-ink-2">{!mode ? pick("Düzenleyebileceğin bağımsız bir kopya oluştur.", "Make an independent, editable copy.") :
                  preview.root ? pick("Bu alan açıldığında diskteki değişiklikleri izle.", "Track changes while this workspace is open.") :
                  pick("Masaüstü uygulamasında kullanılabilir.", "Available in the desktop app.")}</span>
              </span>
            </label>)}
        </div>
      </div>
      {blocked && existing ? <p className="text-err">{pick("Bu kasanın hedefte bir kopyası var. Geçmişten yönet veya başka bir alan seç.", "This vault already exists here. Manage it in history or choose another workspace.")}</p> :
        !!conflicts.length && <details className="text-xs text-ink-2">
          <summary className="cursor-pointer">{pick("Mevcut dosyalar korunacak", "Existing files will be kept")} · {conflicts.length}</summary>
          <ul className="mt-2 max-h-32 overflow-auto">{conflicts.map((f) => <li key={f.path}>{f.path} {f.hash && existing?.files.get(f.path) !== f.hash && pick("· değişmiş", "· changed")}</li>)}</ul>
        </details>}
      {!notes.length && <p className="text-err">{pick("En az bir Markdown notu seç.", "Select at least one Markdown note.")}</p>}
      <Issues items={preview.issues}/>
    </div>}
  </Modal>;
}
