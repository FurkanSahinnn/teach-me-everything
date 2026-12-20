"use client";

import { useId } from "react";
import { Button } from "@/components/ui/Button";
import { ShieldCheck } from "@/components/icons";
import { useLocalePick } from "@/i18n/IntlProvider";
import { findChatOption } from "@/lib/ai/model-options";
import { useNotesByWorkspace, useObsidianVaults } from "@/lib/db/hooks";
import type { NoteRecord } from "@/lib/db/types";
import { parent } from "@/lib/obsidian/markdown";
import { inScope } from "@/lib/obsidian/search";
import type { Scope, Vault } from "@/lib/obsidian/types";
import { usePrefs } from "@/stores/prefs";

function scopeLabel(scope: Scope, vaults: readonly Vault[], pick: (tr: string, en: string) => string): string {
  const name = vaults.find((v) => v.id === scope.vaultId)?.name ?? pick("Kasa", "Vault");
  return scope.folder ? `${name} / ${scope.folder}` : `${name} (${pick("tüm kasa", "whole vault")})`;
}

function vaultFolders(members: readonly NoteRecord[]): string[] {
  const dirs = new Set<string>();
  for (const n of members) {
    let dir = parent(n.obsidian?.path ?? "");
    while (dir && !dirs.has(dir)) { dirs.add(dir); dir = parent(dir); }
  }
  return [...dirs].sort();
}

type PickerProps = {
  workspaceId: string;
  scope: Scope | null;
  onChange: (next: Scope | null) => void;
  /** The vault chip is off or a turn is running. */
  disabled: boolean;
  /** An answer here was grounded in this scope; changing it needs a new chat. */
  locked: boolean;
  onNewChat: () => void;
};

/** Vault → folder → notes, the scope a workspace chat may search. */
export function VaultScopePicker({ workspaceId, scope, onChange, disabled, locked, onNewChat }: PickerProps) {
  const pick = useLocalePick();
  const vaults = useObsidianVaults(workspaceId);
  const notes = useNotesByWorkspace(workspaceId);
  const vaultId = scope?.vaultId ?? "";
  const members = notes.filter((n) => inScope(n, { vaultId, folder: "", ids: [] }));
  const available = members.filter((n) => inScope(n, { vaultId, folder: scope?.folder ?? "", ids: [] }));
  const ids = scope?.ids ?? [];
  const field = "min-w-0 rounded-lg border border-rule bg-paper p-1.5 text-xs";
  return (
    <div className="mt-1.5 space-y-2 px-1 pb-1">
      <fieldset disabled={disabled || locked} className="space-y-1.5">
        <select
          aria-label={pick("Kasa", "Vault")}
          value={vaultId}
          className={`${field} w-full`}
          onChange={(e) => onChange(e.target.value ? { vaultId: e.target.value, folder: "", ids: [] } : null)}
        >
          <option value="">{pick("Kasa seç", "Choose a vault")}</option>
          {vaults.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
        {scope ? (
          <>
            <select
              aria-label={pick("Klasör", "Folder")}
              value={scope.folder}
              className={`${field} w-full`}
              onChange={(e) => onChange({ vaultId, folder: e.target.value, ids: [] })}
            >
              <option value="">{pick("Tüm klasörler", "All folders")}</option>
              {vaultFolders(members).map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <details className="rounded-lg bg-paper px-2 py-1.5 text-xs">
              <summary className="cursor-pointer">
                {pick("Not seç", "Select notes")} · {ids.length ? `${ids.length} / ${available.length}` : `${pick("Tümü", "All")} (${available.length})`}
              </summary>
              <div className="mt-1.5 max-h-36 overflow-auto">
                {available.map((n) => (
                  <label key={n.id} className="flex items-center gap-2 py-0.5">
                    <input
                      type="checkbox"
                      checked={ids.includes(n.id)}
                      onChange={(e) => onChange({ ...scope, ids: e.target.checked ? [...ids, n.id] : ids.filter((id) => id !== n.id) })}
                    />
                    <span className="break-all">{n.obsidian?.path}</span>
                  </label>
                ))}
              </div>
            </details>
          </>
        ) : null}
      </fieldset>
      {locked ? (
        <p className="text-[11px] leading-relaxed text-ink-3">
          {pick("Bu sohbetin yanıtları bu kapsama dayanıyor, kapsam sabit.", "Answers in this chat used this scope, so it is fixed.")}{" "}
          <button type="button" className="font-semibold text-accent-ink underline" onClick={onNewChat}>
            {pick("Yeni sohbet", "New chat")}
          </button>
        </p>
      ) : null}
    </div>
  );
}

type BannerProps = {
  workspaceId: string;
  scope: Scope | null;
  /** Only earlier vault answers need approval (the vault chip is off). */
  historyOnly: boolean;
  /** Earlier answers in this chat were grounded in the vault. */
  locked: boolean;
  onAllow: () => void;
  /** Turns the vault off, or starts a new chat when only history needs approval. */
  onDismiss: () => void;
};

/** Asks once per chat and provider before any note text leaves the device. */
export function VaultConsentBanner({ workspaceId, scope, historyOnly, locked, onAllow, onDismiss }: BannerProps) {
  const pick = useLocalePick();
  const headingId = useId();
  const vaults = useObsidianVaults(workspaceId);
  const notes = useNotesByWorkspace(workspaceId);
  const chatBinding = usePrefs((s) => s.modelBindings.chat);
  const option = findChatOption(chatBinding);
  const provider = option ? `${option.label.split(" · ")[0] ?? option.presetId} · ${option.modelId}` : null;
  const inScopeNotes = scope ? notes.filter((n) => inScope(n, scope)) : [];
  const target = provider ?? pick("seçili sağlayıcı", "the selected provider");
  let message: string;
  if (historyOnly || !scope) {
    message = pick(
      `Bu sohbetteki önceki yanıtlar kasandaki notlara dayanıyor. Devam edersen bu yanıtlar ${target} sağlayıcısına gönderilecek.`,
      `Earlier answers in this chat are based on your vault notes. Continuing sends them to ${target}.`,
    );
  } else {
    const count = inScopeNotes.length;
    const label = `${scopeLabel(scope, vaults, pick)} (${count} ${pick("not", count === 1 ? "note" : "notes")})`;
    message = pick(
      `Her soruyla birlikte ${label} içinden en fazla 6 eşleşen alıntı ${target} sağlayıcısına gönderilecek.`,
      `With each question, up to 6 matching excerpts from ${label} will be sent to ${target}.`,
    ) + (locked ? " " + pick(
      "Bu sohbetteki önceki yanıtlar da gönderilir.",
      "Earlier answers in this chat will be sent too.",
    ) : "");
  }
  return (
    <section aria-labelledby={headingId} className="mx-auto mb-2 max-w-[48rem] rounded-xl border border-accent-soft bg-accent-wash px-4 py-3 text-[13px] leading-relaxed text-ink">
      <h2 id={headingId} className="flex items-center gap-2 font-semibold text-accent-ink">
        <ShieldCheck className="size-4" aria-hidden />
        {pick("Kasa alıntılarını onayla", "Approve vault excerpts")}
      </h2>
      <p className="mt-1">{message}</p>
      {!provider ? <p className="mt-1 text-ink-3">{pick("Ayarlardan bir sohbet modeli seç.", "Choose a chat model in Settings.")}</p> : null}
      {inScopeNotes.length > 0 && !historyOnly ? (
        <details className="mt-1.5 text-xs">
          <summary className="cursor-pointer text-ink-3">{pick("Kapsamdaki notlar", "Notes in scope")}</summary>
          <ul className="mt-1 max-h-32 overflow-auto">
            {inScopeNotes.map((n) => <li key={n.id} className="break-all">{n.obsidian?.path}</li>)}
          </ul>
        </details>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" disabled={!provider} onClick={onAllow}>
          {pick("Bu sohbet için izin ver", "Allow for this chat")}
        </Button>
        <Button size="sm" variant="ghost" onClick={onDismiss}>
          {historyOnly ? pick("Yeni sohbet", "New chat") : pick("Kasayı kapat", "Turn off vault")}
        </Button>
      </div>
    </section>
  );
}
