"use client";

import {
  Brain,
  Check,
  FileText,
  Globe,
  Library,
  Notebook,
  Route,
  SlidersHorizontal,
  Target,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, type ComponentType, type ReactNode } from "react";
import {
  SourceScopePicker,
  type PickableSource,
} from "@/components/notebook/SourceScopePicker";
import type { ContextScope } from "@/lib/ai/context/types";
import { cn } from "@/lib/utils/cn";

type ContextBarProps = {
  /** Active non-web context scopes for the current thread. `"web"` is handled
   *  separately via `webEnabled` so the native-search toggle can live next to
   *  the grounding chips without leaking into the prompt-context dispatch. */
  scopes: ContextScope[];
  onToggleScope: (scope: ContextScope) => void;
  webEnabled: boolean;
  onToggleWeb: (next: boolean) => void;
  /** Whether the bound chat provider can search the web. */
  webSupported?: boolean;
  /** Ready sources for the source-scope picker. The picker only renders when
   *  there are ≥2 (no point narrowing among 0 or 1). */
  sources?: PickableSource[];
  /** Empty ⇒ all sources; non-empty ⇒ that subset. */
  selectedSourceIds?: string[];
  onChangeSelectedSources?: (next: string[]) => void;
  /** Scope picker shown under the Vault chip. The chip is offered only when
   *  this is provided, i.e. the workspace has an imported Obsidian vault. */
  vaultPicker?: ReactNode;
  /** Disabled while a chat turn is in flight so toggling context mid-stream
   *  can't diverge from the value that turn actually used. */
  disabled?: boolean;
};

// Stable identity for the "no explicit selection" case. Inlining `?? []` at the
// call site would hand SourceScopePicker a fresh array every render, busting the
// `useMemo(() => new Set(selectedSourceIds))` it builds from this prop.
const NO_SOURCE_IDS: string[] = [];

type ScopeItem = {
  scope: ContextScope;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  labelKey:
    | "ctx_sources"
    | "ctx_notes"
    | "ctx_concepts"
    | "ctx_roadmap"
    | "ctx_performance"
    | "ctx_web"
    | "ctx_vault";
  hintKey:
    | "ctx_sources_hint"
    | "ctx_notes_hint"
    | "ctx_concepts_hint"
    | "ctx_roadmap_hint"
    | "ctx_performance_hint"
    | "ctx_web_hint"
    | "ctx_vault_hint";
};

const SCOPES: ScopeItem[] = [
  {
    scope: "sources",
    icon: FileText,
    labelKey: "ctx_sources",
    hintKey: "ctx_sources_hint",
  },
  {
    scope: "notes",
    icon: Notebook,
    labelKey: "ctx_notes",
    hintKey: "ctx_notes_hint",
  },
  {
    scope: "vault",
    icon: Library,
    labelKey: "ctx_vault",
    hintKey: "ctx_vault_hint",
  },
  {
    scope: "concepts",
    icon: Brain,
    labelKey: "ctx_concepts",
    hintKey: "ctx_concepts_hint",
  },
  {
    scope: "roadmap",
    icon: Route,
    labelKey: "ctx_roadmap",
    hintKey: "ctx_roadmap_hint",
  },
  {
    scope: "performance",
    icon: Target,
    labelKey: "ctx_performance",
    hintKey: "ctx_performance_hint",
  },
  {
    scope: "web",
    icon: Globe,
    labelKey: "ctx_web",
    hintKey: "ctx_web_hint",
  },
];

export function ContextBar({
  scopes,
  onToggleScope,
  webEnabled,
  onToggleWeb,
  webSupported = true,
  sources,
  selectedSourceIds,
  onChangeSelectedSources,
  vaultPicker,
  disabled = false,
}: ContextBarProps) {
  const t = useTranslations("workspace_chat");
  const tWeb = useTranslations("web_search");
  const headingId = useId();
  const active = new Set(scopes);
  const items = vaultPicker === undefined ? SCOPES.filter((s) => s.scope !== "vault") : SCOPES;

  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="mb-3 flex items-center gap-2 px-2 text-sm font-semibold text-ink">
        <SlidersHorizontal className="size-4 text-ink-3" aria-hidden />
        {t("context_label")}
      </h2>
      <ul className="space-y-1 rounded-xl border border-rule bg-paper p-1.5">
        {items.map(({ scope, icon: Icon, labelKey, hintKey }) => {
          const unsupported = scope === "web" && !webSupported;
          const isOn = scope === "web" ? webEnabled && webSupported : active.has(scope);
          const hint = unsupported ? tWeb("toggle_unsupported") : t(hintKey);
          const hintId = `${headingId}-${scope}`;
          return (
            <li key={scope}>
              <button
                type="button"
                role="switch"
                aria-checked={isOn}
                aria-describedby={hintId}
                data-scope={scope}
                data-testid={scope === "web" ? "workspace-web-toggle" : undefined}
                disabled={disabled || unsupported}
                onClick={() => scope === "web" ? onToggleWeb(!webEnabled) : onToggleScope(scope)}
                title={hint}
                className={cn(
                  "flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60",
                  isOn ? "bg-accent-wash text-accent-ink" : "text-ink-2 hover:bg-paper-2",
                )}
              >
                <Icon className={cn("size-4 shrink-0", !isOn && "text-ink-3")} aria-hidden />
                <span className="flex-1">{t(labelKey)}</span>
                <span
                  aria-hidden
                  className={cn(
                    "flex h-4 w-7 shrink-0 items-center rounded-full border p-px",
                    isOn ? "justify-end border-accent bg-accent" : "border-rule-strong bg-paper-3",
                  )}
                >
                  <span className={cn("grid size-3 place-items-center rounded-full", isOn ? "bg-paper text-ink" : "bg-ink-3")}>
                    {isOn ? <Check className="size-2.5" strokeWidth={2.5} /> : null}
                  </span>
                </span>
              </button>
              <span id={hintId} className="sr-only">{hint}</span>
              {scope === "sources" && onChangeSelectedSources && sources && sources.length >= 2 ? (
                <SourceScopePicker
                  sources={sources}
                  selectedSourceIds={selectedSourceIds ?? NO_SOURCE_IDS}
                  onChange={onChangeSelectedSources}
                  disabled={disabled || !isOn}
                />
              ) : null}
              {scope === "vault" ? vaultPicker : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
