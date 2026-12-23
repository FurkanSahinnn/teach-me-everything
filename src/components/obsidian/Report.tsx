"use client";

import { useId, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { useLocalePick } from "@/i18n/IntlProvider";
import { db } from "@/lib/db/schema";
import { removableEditedNotes, syncVault, undoImport, type UndoOptions } from "@/lib/db/obsidian";
import type { Issue } from "@/lib/obsidian/scan";
import type { ImportRun } from "@/lib/obsidian/types";
import { Button } from "@/components/ui/Button";
import { RefreshCw } from "@/components/icons";

export function Issues({ items }: { items: Issue[] }) {
  const pick = useLocalePick();
  const labels = {
    unsupported: pick("Desteklenmiyor", "Unsupported"),
    canvas: pick("Canvas dosyası, henüz desteklenmiyor", "Canvas file, not supported yet"),
    bases: pick("Bases dosyası, henüz desteklenmiyor", "Bases file, not supported yet"),
    large: pick("Boyut sınırını aşıyor", "Too large"),
    read: pick("Okunamadı", "Unreadable"),
    yaml: pick("Geçersiz YAML", "Invalid YAML"),
    ambiguous: pick("Birden fazla hedef", "Multiple matches"),
    missing: pick("Seçimde bulunamadı", "Missing from selection"),
    gone: pick("Kaynak klasörde artık yok", "No longer in the source folder"),
    changed: pick("Kaynak değişmiş, yerel kopya korundu", "Source changed, local copy kept"),
  };
  if (!items.length) return null;
  return <details className="rounded-xl bg-accent-wash px-3 py-2.5 text-xs text-accent-ink">
    <summary className="cursor-pointer font-semibold">{items.length} {pick("uyarı", items.length === 1 ? "warning" : "warnings")}</summary>
    <ul className="mt-2 max-h-40 overflow-auto break-words leading-6">
      {items.map((i, j) => <li key={j}>{labels[i.reason]} · {i.path}{i.ref && " → " + i.ref}</li>)}
    </ul>
  </details>;
}

export function Results({ run }: { run: ImportRun }) {
  const pick = useLocalePick();
  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      {([[pick("eklenen", "added"), run.added], [pick("güncellenen", "updated"), run.updated],
        [pick("atlanan", "skipped"), run.skipped]] as const).map(([name, rows]) =>
        <details key={name} className="min-w-28 flex-1 rounded-lg bg-paper-2 px-3 py-2 text-xs">
          <summary className="cursor-pointer">{rows.length} {name}</summary>
          <ul className="mt-1 max-h-40 overflow-auto break-words text-ink-2">{rows.map((p) => <li key={p}>{p}</li>)}</ul>
        </details>)}
    </div>
    <Issues items={run.issues} />
  </div>;
}

type UndoConfirmProps = {
  runId: string;
  linked: boolean;
  busy: boolean;
  onUndo: (options: UndoOptions) => void;
  onCancel: () => void;
};

function UndoConfirm({ runId, linked, busy, onUndo, onCancel }: UndoConfirmProps) {
  const pick = useLocalePick();
  const choice = useId();
  // Render nothing until the query settles, so the choice about edited notes
  // never appears after the user may already have reached for a button.
  const edited = useLiveQuery(() => removableEditedNotes(runId), [runId]);
  const [removeEdited, setRemoveEdited] = useState(false);
  if (!edited) return null;
  return <>
    {edited.length ? <div className="w-full space-y-2 text-xs text-ink-2">
      <p>{pick("Orijinal dosyalar ve kaynağa dönüştürülen notlar korunur. Diğer yerel kopyaları kaldırmak istiyor musun?", "Original files and notes used as sources are kept. Remove the other local copies?")}</p>
      <details>
        <summary className="cursor-pointer">{edited.length} {pick("not içe aktarımdan sonra düzenlendi", edited.length === 1 ? "note was edited after import" : "notes were edited after import")}</summary>
        <ul className="mt-1 max-h-40 overflow-auto break-words">{edited.map((n) => <li key={n.id}>{n.obsidian?.path}</li>)}</ul>
      </details>
      <fieldset className="space-y-1">
        <legend className="sr-only">{pick("Düzenlenen notlar", "Edited notes")}</legend>
        {[false, true].map((remove) => <label key={String(remove)} className="flex items-center gap-2">
          <input type="radio" name={choice} checked={removeEdited === remove} onChange={() => setRemoveEdited(remove)}/>
          {remove ? pick("Düzenlenen notları da kaldır", "Remove edited notes too") : pick("Düzenlenen notları koru", "Keep edited notes")}
        </label>)}
      </fieldset>
    </div> : <p className="w-full text-xs text-ink-2">{pick("Orijinal dosyalar, düzenlenen notlar ve kaynağa dönüştürülen notlar korunur. Diğer yerel kopyaları kaldırmak istiyor musun?", "Original files, edited notes and notes used as sources are kept. Remove the other local copies?")}</p>}
    {linked && <Button size="sm" disabled={busy} onClick={() => onUndo({ keepCopies: true })}>{pick("Kopyaları tut", "Keep copies")}</Button>}
    <Button size="sm" variant="danger" disabled={busy} onClick={() => onUndo({ removeEdited })}>{pick("Kopyaları kaldır", "Remove copies")}</Button>
    <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>{pick("Vazgeç", "Cancel")}</Button>
  </>;
}

export function History({ workspaceId }: { workspaceId: string | undefined }) {
  const pick = useLocalePick();
  const runs = useLiveQuery(() => db.obsidianRuns.orderBy("startedAt").reverse()
    .filter((r) => !workspaceId || r.workspaceId === workspaceId).toArray(), [workspaceId], []);
  const vaults = useLiveQuery(() => db.obsidianVaults.toArray(), [], []);
  const spaces = useLiveQuery(() => db.workspaces.toArray(), [], []);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function perform(fn: () => Promise<void>) {
    setFailed(false);
    setBusy(true);
    try { await fn(); setConfirm(""); }
    catch { setFailed(true); }
    finally { setBusy(false); }
  }
  if (!runs.length) return null;
  return <section className="mt-6 border-t border-rule pt-4">
    <h3 className="mb-2 font-semibold">{pick("Aktarım geçmişi", "Import history")}</h3>
    {failed && <p role="alert" className="text-err">{pick("İşlem tamamlanamadı.", "Operation failed.")}</p>}
    {runs.map((run) => {
      const v = vaults.find((v) => v.id === run.vaultId);
      const linked = v?.linked;
      const undone = run.status === "undone";
      return <details key={run.id} onToggle={(event) => {
        const open = event.currentTarget.open;
        setExpanded((ids) => open ? [...ids, run.id] : ids.filter((id) => id !== run.id));
      }} className="border-b border-rule py-3 text-sm">
        <summary className="cursor-pointer break-words">
          <strong>{run.name}</strong> → {spaces.find((s) => s.id === run.workspaceId)?.name}
          <span className="ml-2 text-xs text-ink-3">{new Date(run.startedAt).toLocaleString(pick("tr", "en"))} · +{run.added.length} · {undone ? pick("Geri alındı", "Undone") :
            run.status === "partial" ? pick("Yarım kaldı", "Incomplete") : linked ? pick("Bağlı", "Connected") : pick("Tamamlandı", "Done")}</span>
          {linked && (v.problem || v.missing.length > 0) && <span className="ml-2 text-accent-ink">{pick("Kontrol et", "Review")}</span>}
        </summary>
        <div className="mt-3 space-y-3">
          {expanded.includes(run.id) && <Results run={run} />}
          {run.status === "partial" && !linked && <p>{pick("Devam etmek için aynı klasörü ve hedefi seç.", "Select the same folder and destination to resume.")}</p>}
          {linked && <>
            <p className="break-all text-xs text-ink-2">{v.root} · {v.problem === "unavailable" ? pick("Erişilemiyor, bağlantı duraklatıldı.", "Unavailable, sync paused.") :
              v.lastSync ? new Date(v.lastSync).toLocaleString(pick("tr", "en")) : pick("Devam etmek için yenile.", "Refresh to resume.")}</p>
            {v.problem === "partial" && <p>{pick("Bazı dosyalar okunamadı.", "Some files were unreadable.")}</p>}
            <Issues items={v.missing.map((path) => ({ path, reason: "gone" }))} />
          </>}
          {!undone && v && <div className="flex flex-wrap items-center gap-2">
            {confirm !== run.id ? <>
              {linked && v.problem === "unavailable" && v.root && <Button size="sm" disabled={busy} onClick={() => perform(async () => {
                const { open } = await import("@tauri-apps/plugin-dialog");
                const path = await open({ directory: true, recursive: true, defaultPath: v.root! });
                if (!path) return;
                if (path !== v.root) throw new Error("Select the same folder");
                await syncVault(v);
              })}>{pick("Aynı klasöre yeniden izin ver", "Reauthorize this folder")}</Button>}
              {linked && <Button size="sm" disabled={busy} onClick={() => perform(() => syncVault(v))}><RefreshCw size={14}/>{pick("Yenile", "Refresh")}</Button>}
              {(linked || run.added.length > 0 || run.status === "partial") &&
                <Button variant="ghost" size="sm" disabled={busy} onClick={() => setConfirm(run.id)}>{linked ? pick("Bağlantıyı kes", "Disconnect") : pick("Geri al", "Undo import")}</Button>}
            </> : <UndoConfirm runId={run.id} linked={!!linked} busy={busy}
              onUndo={(options) => perform(() => undoImport(run.id, options))} onCancel={() => setConfirm("")}/>}
          </div>}
        </div>
      </details>;
    })}
  </section>;
}
