"use client";

import { useEffect, useMemo, useState } from "react";

import { Input } from "@/components/ui/Input";
import { Switch } from "@/components/ui/Switch";
import { normalizeSearch } from "@/lib/utils/normalize-search";
import { Plus, RefreshCw, Search } from "@/components/icons";
import { CustomEndpointModal } from "@/components/settings/CustomEndpointModal";
import { Button } from "@/components/ui/Button";
import { useApiKeyManager } from "@/hooks/useApiKeyManager";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useAgentStatus } from "@/lib/ai/agent-status/store";
import { buildProviderCatalog } from "@/lib/ai/provider-catalog";
import type { Provider } from "@/lib/db/schema";
import { cn } from "@/lib/utils/cn";
import { usePrefs } from "@/stores/prefs";

import { ApiProviderDetail } from "./ApiProviderDetail";
import { CliProviderDetail } from "./CliProviderDetail";
import { formatProviderStatus, ProviderList } from "./ProviderList";

/** Every key slot a chat provider on this page can use. */
const KEY_PROVIDERS: Provider[] = [
  "anthropic",
  "claude-code-oauth",
  "openai",
  "google-gemini",
  "openrouter",
  "groq",
  "deepseek",
  "glm",
  "xai",
  "mistral",
  "together",
  "cerebras",
  "perplexity",
  "ollama",
  "lm-studio",
  "llama-cpp",
];

export function ProvidersManager() {
  const pick = useLocalePick();
  const keys = useApiKeyManager(KEY_PROVIDERS);
  const statuses = useAgentStatus((s) => s.statuses);
  const refreshing = useAgentStatus((s) => s.refreshing);
  const loading = useAgentStatus((s) => s.loading);
  const refresh = useAgentStatus((s) => s.refresh);
  const customEndpoints = usePrefs((s) => s.customEndpoints);
  const disabledProviders = usePrefs((s) => s.disabledProviders);
  const setProviderEnabled = usePrefs((s) => s.setProviderEnabled);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("provider");
    if (requested) queueMicrotask(() => setSelectedId(requested));
    void refresh();
  }, [refresh]);

  const storedKeySignature = KEY_PROVIDERS.filter((p) => keys.isStored(p)).join(",");
  const entries = useMemo(
    () =>
      buildProviderCatalog({
        storedKeys: new Set(storedKeySignature ? storedKeySignature.split(",") : []),
        agentStatuses: statuses,
        refreshingClis: refreshing,
        customEndpoints,
        disabledProviders: new Set(disabledProviders),
      }),
    [storedKeySignature, statuses, refreshing, customEndpoints, disabledProviders],
  );

  const visible = entries.filter((e) => normalizeSearch(e.label + " " + e.id).includes(normalizeSearch(query)));
  const selected = entries.find((e) => e.id === selectedId) ?? entries[0] ?? null;
  const lastChecked = Math.max(0, ...Object.values(statuses).map((s) => s?.checkedAt ?? 0));

  const searchLabel = pick("Sağlayıcı ara", "Find a provider");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-end gap-2 text-xs text-ink-3">
        <Button size="sm" className="mr-auto" onClick={() => setAddOpen(true)}>
          <Plus className="size-4" aria-hidden />{pick("Sağlayıcı ekle", "Add provider")}
        </Button>
        <span aria-live="polite">
          {loading
            ? pick("Yerel CLI'lar kontrol ediliyor…", "Checking local CLIs…")
            : lastChecked > 0
              ? pick(`Son kontrol ${new Date(lastChecked).toLocaleTimeString("tr-TR")}`, `Checked at ${new Date(lastChecked).toLocaleTimeString("en-US")}`)
              : null}
        </span>
        <Button size="sm" variant="ghost" onClick={() => void refresh(undefined, { force: true })} disabled={loading}>
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} aria-hidden />
          {pick("Yeniden kontrol et", "Check again")}
        </Button>
      </div>

      <div className="grid overflow-hidden rounded-lg border border-rule bg-paper-2 @3xl/settings:grid-cols-[280px_minmax(0,1fr)]">
        <div className="hidden min-h-0 flex-col border-r border-rule @3xl/settings:flex">
          <div className="relative border-b border-rule p-3">
            <Search className="pointer-events-none absolute left-6 top-1/2 size-4 -translate-y-1/2 text-ink-3" aria-hidden />
            <Input type="search" placeholder={searchLabel} aria-label={searchLabel} value={query}
              onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => {
                if (e.key === "Enter" && visible[0]) setSelectedId(visible[0].id);
              }} className="h-9 pl-9 text-[13px]" />
          </div>
          <div className="max-h-[max(21rem,55dvh)] overflow-auto">
            <ProviderList entries={visible} selectedId={selected?.id ?? null} onSelect={setSelectedId} onToggle={setProviderEnabled} />
            {!visible.length && <p className="px-4 pb-4 text-sm text-ink-3" role="status">{pick("Sağlayıcı bulunamadı.", "No providers found.")}</p>}
          </div>
        </div>
        {selected && (
          <div className="space-y-3 border-b border-rule p-3 @3xl/settings:hidden">
            <select aria-label={pick("Sağlayıcı seç", "Choose provider")} className="h-10 w-full min-w-0 rounded-sm border border-rule bg-paper px-2"
              value={selected.id} onChange={(e) => setSelectedId(e.target.value)}>
              {entries.map((entry) => <option key={entry.id} value={entry.id}>{entry.label} · {formatProviderStatus(entry.status, pick)}</option>)}
            </select>
            <div className="flex items-center justify-between gap-2 text-sm font-medium">
              {pick("Model listesinde göster", "Show in model list")}
              <Switch size="sm" checked={selected.enabled} onCheckedChange={(v) => setProviderEnabled(selected.id, v)}
                ariaLabel={pick(`${selected.label} etkin`, `${selected.label} enabled`)} />
            </div>
          </div>
        )}
        <div className="min-w-0 bg-paper p-4 @xl/settings:p-5">
          {selected?.cli ? (
            <CliProviderDetail key={selected.id} cli={selected.cli} label={selected.label} />
          ) : selected ? (
            <ApiProviderDetail key={selected.id} entry={selected} keys={keys} />
          ) : null}
        </div>
      </div>

      <CustomEndpointModal open={addOpen} onClose={() => setAddOpen(false)} pick={pick} />
    </div>
  );
}
