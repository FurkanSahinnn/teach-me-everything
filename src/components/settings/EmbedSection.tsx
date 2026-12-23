"use client";

import { useCallback, useEffect, useState } from "react";
import { Layers, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/Toast";
import { useLocalePick } from "@/i18n/IntlProvider";
import { useWorkspaces } from "@/lib/db/hooks";
import { deriveEmbedStatus, planReembed } from "@/lib/ingest/reembed";
import { pruneEmbeddings } from "@/lib/storage/quota";
import { useCurrentEmbedPreset } from "./use-current-embed-preset";
import { ReembedModal } from "./ReembedModal";

// Probe snapshot per workspace. `embedded` is preset-independent (any chunk
// carrying embedding metadata); `toReembed` is measured against the model the
// user currently has bound.
type Probe = { total: number; embedded: number; toReembed: number };

export function EmbedSection() {
  const pick = useLocalePick();
  const { toast } = useToast();
  const workspaces = useWorkspaces(false);
  const probePreset = useCurrentEmbedPreset();
  const list = workspaces ?? [];
  const workspaceIds = JSON.stringify(list.map((workspace) => workspace.id).sort());

  // workspaceId → probe against the current embedding model. The probe only
  // tells the user "you have a mismatch / nothing embedded"; the Reembed modal
  // recomputes per chosen target.
  const [probes, setProbes] = useState<Record<string, Probe>>({});
  const [openWorkspaceId, setOpenWorkspaceId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const probeWorkspace = useCallback(async (id: string): Promise<Probe> => {
    try {
      const p = await planReembed(
        { kind: "workspace", workspaceId: id },
        probePreset,
      );
      return {
        total: p.totalChunks,
        embedded: p.embeddedCount,
        toReembed: p.toReembed,
      };
    } catch {
      return { total: 0, embedded: 0, toReembed: 0 };
    }
  }, [probePreset]);

  useEffect(() => {
    const ids: string[] = JSON.parse(workspaceIds);
    let cancelled = false;
    void (async () => {
      const next: Record<string, Probe> = {};
      for (const id of ids) {
        next[id] = await probeWorkspace(id);
      }
      if (!cancelled) setProbes(next);
    })();
    return () => {
      cancelled = true;
    };
    // Re-probe when workspace set changes (count or ids).
  }, [workspaceIds, probeWorkspace]);

  async function handleDelete(id: string): Promise<void> {
    setDeleting(true);
    try {
      const { cleared } = await pruneEmbeddings(id);
      const fresh = await probeWorkspace(id);
      setProbes((prev) => ({ ...prev, [id]: fresh }));
      toast({
        variant: "success",
        title: pick("Arama dizini silindi", "Search index deleted"),
        description: pick(
          `${cleared} bölüm dizinden silindi.`,
          `Removed ${cleared} section(s) from the index.`,
        ),
      });
      setConfirmId(null);
    } catch (err) {
      toast({
        variant: "error",
        title: pick("Silme başarısız", "Delete failed"),
        description: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setDeleting(false);
    }
  }

  const confirmWs = confirmId
    ? list.find((w) => w.id === confirmId) ?? null
    : null;
  const confirmEmbedded = confirmId ? probes[confirmId]?.embedded ?? 0 : 0;

  return (
    <Card padding="md" id="embed">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-ink-3" aria-hidden />
            <h3 className="font-serif text-[15px] font-medium">
              {pick("Arama dizini (embedding) tutarlılığı", "Search index (embedding) consistency")}
            </h3>
          </div>
          <p className="mt-1 text-[12.5px] text-ink-3">
            {pick(
              "Aynı çalışma alanında farklı modellerle dizine eklenen bölümler aramada atlanır. Dizini tek modelle yeniden oluştur veya tamamen sil.",
              "Sections indexed with a different model are skipped in search. Rebuild the index with one model, or delete it entirely.",
            )}
          </p>
        </div>
      </div>

      <div className="mt-4 space-y-2">
        {list.length === 0 ? (
          <p className="text-[12.5px] text-ink-3">
            {pick("Henüz workspace yok.", "No workspaces yet.")}
          </p>
        ) : (
          list.map((w) => {
            const probe = probes[w.id];
            const total = probe?.total ?? 0;
            const embedded = probe?.embedded ?? 0;
            const toReembed = probe?.toReembed ?? 0;

            const status = deriveEmbedStatus(total, embedded, toReembed);
            const statusLabel =
              status === "not-embedded"
                ? pick(
                    `Dizinde değil · ${total} bölüm bekliyor`,
                    `Not indexed · ${total} sections waiting`,
                  )
                : status === "mismatch"
                  ? pick(
                      `${toReembed} bölüm farklı modelde · uyumsuz`,
                      `${toReembed} sections on a different model · mismatch`,
                    )
                  : pick("Tutarlı.", "Consistent.");

            return (
              <div
                key={w.id}
                className="flex items-center justify-between gap-3 rounded-md border border-rule-soft bg-paper-2 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="truncate text-[13.5px] font-medium text-ink">
                    {w.name}
                  </div>
                  <div className="font-mono text-[11px] text-ink-3">
                    {statusLabel}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Button size="sm" onClick={() => setOpenWorkspaceId(w.id)}>
                    {pick("Yeniden oluştur…", "Rebuild…")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setConfirmId(w.id)}
                    disabled={embedded === 0}
                    aria-label={pick("Arama dizinini sil", "Delete search index")}
                    title={pick("Arama dizinini sil", "Delete search index")}
                    className="text-err hover:text-err disabled:text-ink-3"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {openWorkspaceId ? (
        <ReembedModal
          open={true}
          onClose={() => setOpenWorkspaceId(null)}
          workspaceId={openWorkspaceId}
        />
      ) : null}

      <Modal
        open={confirmId !== null}
        onClose={deleting ? () => {} : () => setConfirmId(null)}
        title={pick("Arama dizini silinsin mi?", "Delete search index?")}
        description={pick(
          confirmWs
            ? `"${confirmWs.name}" çalışma alanının arama dizini silinecek. Metin ve kartlar kalır; arama için dizinin yeniden oluşturulması gerekir.`
            : "Arama dizininin tamamı silinecek.",
          confirmWs
            ? `The search index of "${confirmWs.name}" will be deleted. Text and cards stay; search needs the index rebuilt before it works again.`
            : "The whole search index will be deleted.",
        )}
        size="sm"
        closeOnBackdrop={!deleting}
        closeOnEsc={!deleting}
        footer={
          <>
            <Button
              variant="default"
              onClick={() => setConfirmId(null)}
              disabled={deleting}
            >
              {pick("Vazgeç", "Cancel")}
            </Button>
            <Button
              variant="danger"
              onClick={() => confirmId && void handleDelete(confirmId)}
              loading={deleting}
              disabled={confirmEmbedded === 0}
            >
              {pick("Evet, sil", "Yes, delete")}
            </Button>
          </>
        }
      />
    </Card>
  );
}
