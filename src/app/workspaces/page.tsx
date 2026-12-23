"use client";

import { Plus, Search } from "@/components/icons";
import { useCallback, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { AppShell } from "@/components/shell/AppShell";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { ArchivedWorkspaces } from "@/components/workspaces/ArchivedWorkspaces";
import {
  DeleteWorkspaceDialog,
  WorkspaceCard,
} from "@/components/workspaces/WorkspaceCard";
import { WorkspaceFormModal } from "@/components/workspaces/WorkspaceFormModal";
import { useArchivedWorkspaces, useLoadedWorkspaces } from "@/lib/db/hooks";
import type { WorkspaceRecord } from "@/lib/db/types";
import { useLocalePick } from "@/i18n/IntlProvider";
import { normalizeSearch } from "@/lib/utils/normalize-search";

export default function WorkspacesPage() {
  const t = useTranslations("dashboard");
  const pick = useLocalePick();
  const { toast } = useToast();
  const loadedWorkspaces = useLoadedWorkspaces();
  const loading = loadedWorkspaces === undefined;
  const workspaces = useMemo(() => loadedWorkspaces ?? [], [loadedWorkspaces]);

  const archived = useArchivedWorkspaces();

  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<WorkspaceRecord | null>(null);
  const [deleting, setDeleting] = useState<WorkspaceRecord | null>(null);
  const [query, setQuery] = useState("");

  const matching = useCallback(
    (list: WorkspaceRecord[]) => {
      const q = normalizeSearch(query);
      if (!q) return list;
      return list.filter((w) =>
        normalizeSearch([w.name, w.nameEn, w.goal, w.goalEn].join(" ")).includes(q),
      );
    },
    [query],
  );
  const filtered = useMemo(() => matching(workspaces), [matching, workspaces]);

  const totalCount = workspaces.length;
  const hasAny = totalCount > 0;
  // The search box stays when everything is archived, so the archive can be searched.
  const searchable = hasAny || Boolean(archived?.length);
  const matchedCount = filtered.length;

  return (
    <AppShell title={pick("Çalışma alanları", "Workspaces")}>
      <div className="page-container">
        <section className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="page-title text-ink">
              {pick("Çalışma alanları", "Workspaces")}
              <span className="ml-3 align-middle font-sans text-base tabular-nums text-ink-3">{totalCount}</span>
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="accent" onClick={() => setCreateOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              {t("yeni_workspace")}
            </Button>
          </div>
        </section>

        {searchable ? (
          <section className="mb-5">
            <div className="relative max-w-lg">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-3"
                aria-hidden
              />
              <Input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={pick("Çalışma alanı ara…", "Search workspaces…")}
                aria-label={pick("Çalışma alanlarında ara", "Search workspaces")}
                className="pl-9"
              />
            </div>
            {query.trim() && matchedCount !== totalCount ? (
              <p className="mt-2 text-[12.5px] text-ink-3">
                {pick(
                  `${matchedCount} / ${totalCount} eşleşme`,
                  `${matchedCount} of ${totalCount} matches`,
                )}
              </p>
            ) : null}
          </section>
        ) : null}

        {loading ? (
          <p role="status" className="py-10 text-center text-[13px] text-ink-3">
            {pick("Yükleniyor…", "Loading…")}
          </p>
        ) : !hasAny ? (
          <Card
            variant="sunken"
            padding="md"
            className="mt-4 grid min-h-[260px] place-items-center text-center"
          >
            <div>
              <h3 className="text-[17px] font-semibold text-ink">
                {archived?.length
                  ? pick("Tüm çalışma alanların arşivde", "All your workspaces are archived")
                  : pick("Henüz çalışma alanı yok", "No workspaces yet")}
              </h3>
              <p className="mt-2 max-w-[42ch] text-[13px] text-ink-3">
                {archived?.length
                  ? pick(
                      "Aşağıdaki arşivden birini geri al ya da yeni bir alan oluştur.",
                      "Restore one from the archive below, or create a new one.",
                    )
                  : pick(
                      "İlk çalışma alanını oluşturup PDF'lerini eklemeye başla.",
                      "Create your first workspace and start adding PDFs.",
                    )}
              </p>
              <Button
                size="sm"
                variant="accent"
                className="mt-4"
                onClick={() => setCreateOpen(true)}
              >
                <Plus className="h-3.5 w-3.5" aria-hidden />
                {t("yeni_workspace_2")}
              </Button>
            </div>
          </Card>
        ) : matchedCount === 0 ? (
          <Card variant="sunken" padding="md" className="grid min-h-[200px] place-items-center text-center">
            <div>
              <h3 className="text-[15px] font-semibold text-ink">
                {pick("Eşleşme yok", "No matches")}
              </h3>
              <p className="mt-1 max-w-[40ch] text-[13px] text-ink-3">
                {pick(
                  `"${query}" araması hiçbir çalışma alanıyla eşleşmedi.`,
                  `"${query}" did not match any workspace.`,
                )}
              </p>
              <Button size="sm" className="mt-3" onClick={() => setQuery("")}>
                {pick("Aramayı temizle", "Clear search")}
              </Button>
            </div>
          </Card>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] gap-4">
            {filtered.map((w) => (
              <WorkspaceCard
                key={w.id}
                workspace={w}
                onEdit={() => setEditing(w)}
                onDelete={() => setDeleting(w)}
              />
            ))}
          </div>
        )}

        <ArchivedWorkspaces workspaces={matching(archived ?? [])} onDelete={setDeleting} />
      </div>

      <WorkspaceFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        mode="create"
      />
      <WorkspaceFormModal
        open={editing !== null}
        onClose={() => setEditing(null)}
        mode="edit"
        initial={editing}
      />
      {deleting ? (
        <DeleteWorkspaceDialog
          workspace={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            toast({
              variant: "success",
              title: pick("Çalışma alanı silindi", "Workspace deleted"),
            });
            setDeleting(null);
          }}
          onError={(message) => {
            toast({
              variant: "error",
              title: pick("Silme başarısız", "Delete failed"),
              description: message,
            });
          }}
        />
      ) : null}
    </AppShell>
  );
}
