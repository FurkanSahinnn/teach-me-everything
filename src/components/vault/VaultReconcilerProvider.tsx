"use client";

// Mounts folder sync for the focused workspace (workspace layout), so it only
// runs while the user is inside `/w/[id]/*` and swaps on workspace change.
// Holds the cross-machine `.tme-lock` and turns sync reports into toasts.
//
// `getPolicy` reads prefs on demand so a Settings change applies without
// restarting the session.

import { useEffect, useMemo, useRef } from "react";
import { useTranslations } from "next-intl";
import { useToast } from "@/components/ui/Toast";
import { isTauriEnv } from "@/lib/tauri/env";
import { usePrefs } from "@/stores/prefs";
import type { VaultConflict, VaultReport } from "@/lib/vault/engine";
import { VaultUnreachableError } from "@/lib/vault/fs-adapter";
import {
  acquireVaultProcessLock,
  type AcquireLockResult,
} from "@/lib/vault/process-lock";
import {
  afterTeardown,
  startVaultSession,
  trackTeardown,
  type VaultSession,
} from "@/lib/vault/session";
import { conflictStamp } from "./conflict-label";

export type VaultReconcilerProviderProps = {
  workspaceId: string | null | undefined;
};

export function VaultReconcilerProvider({
  workspaceId,
}: VaultReconcilerProviderProps) {
  const rootPath = usePrefs((s) => s.vault.rootPath);
  const autoSync = usePrefs((s) => s.vault.autoSync);
  const setupCompleted = usePrefs((s) => s.vault.setupCompleted);
  const { toast } = useToast();
  const t = useTranslations("vault_sync.reconcile");
  const tLock = useTranslations("vault_sync.process_lock");

  // Refs keep a new `toast` or `t` identity from restarting the session.
  const toastRef = useRef(toast);
  const tRef = useRef(t);
  const tLockRef = useRef(tLock);
  useEffect(() => {
    toastRef.current = toast;
    tRef.current = t;
    tLockRef.current = tLock;
  }, [toast, t, tLock]);

  const enabled = useMemo(() => {
    if (!isTauriEnv()) return false;
    if (!setupCompleted) return false;
    if (rootPath === null || rootPath.length === 0) return false;
    if (!autoSync) return false;
    if (workspaceId === null || workspaceId === undefined) return false;
    if (workspaceId.length === 0 || workspaceId === "_") return false;
    return true;
  }, [autoSync, rootPath, setupCompleted, workspaceId]);

  useEffect(() => {
    if (!enabled || rootPath === null || workspaceId == null) return;
    let session: VaultSession | null = null;
    let lockRelease: (() => Promise<void>) | null = null;
    let cancelled = false;

    const showError = (err: unknown): void => {
      if (err instanceof VaultUnreachableError) {
        toastRef.current({ title: tRef.current("unreachable", { path: rootPath }), variant: "error" });
        return;
      }
      const message = err instanceof Error ? err.message : String(err);
      toastRef.current({
        title: tRef.current("error_toast", { message }),
        variant: "error",
      });
    };

    const showConflict = (conflict: VaultConflict): void => {
      const { title } = conflict;
      if (conflict.keep === "copy") {
        toastRef.current({
          title: tRef.current("conflict_copy", { title }),
          variant: "warn",
          duration: 0,
        });
        return;
      }
      toastRef.current({
        title: tRef.current(
          conflict.winner === "disk" ? "conflict_disk_won" : "conflict_app_won",
          { title },
        ),
        variant: "warn",
        // The other version lives only in this toast, so it must not expire.
        duration: 0,
        action: {
          label: tRef.current("conflict_undo_label"),
          onClick: () => {
            void session?.undoConflict(conflict).then(() => {
              toastRef.current({
                title: tRef.current("conflict_undo_toast"),
                variant: "success",
              });
            });
          },
        },
      });
    };

    const onReport = (report: VaultReport): void => {
      const counts = [
        ["imported", report.imported, "info"],
        ["updated", report.updated, "info"],
        ["detached", report.detached, "warn"],
        ["trashed", report.trashed, "info"],
        ["kept", report.kept, "warn"],
      ] as const;
      for (const [key, count, variant] of counts) {
        if (count > 0) toastRef.current({ title: tRef.current(key, { count }), variant });
      }
      report.conflicts.forEach(showConflict);
      const failure = report.errors[0];
      if (failure?.code === "link") {
        toastRef.current({ title: tRef.current("link_skipped", { path: failure.title }), variant: "warn" });
      } else if (failure) {
        showError(`${failure.title}: ${failure.message}`);
      }
    };

    const start = (lock: Extract<AcquireLockResult, { kind: "acquired" }>): void => {
      lockRelease = lock.release;
      session = startVaultSession({
        workspaceId,
        root: rootPath,
        getPolicy: () => usePrefs.getState().vault.conflictPolicy,
        conflictLabel: () =>
          tRef.current("conflict_label", { date: conflictStamp(new Date()) }),
        renewLock: lock.renew,
        onReport,
        onError: showError,
        onLockLost: () => {
          toastRef.current({
            title: tLockRef.current("lost_title"),
            description: tLockRef.current("lost_body"),
            variant: "error",
            duration: 0,
          });
        },
      });
    };

    const startWithLock = async (held?: AcquireLockResult): Promise<void> => {
      let lock: AcquireLockResult;
      try {
        await afterTeardown();
        if (cancelled) return;
        lock = held ?? (await acquireVaultProcessLock(rootPath));
      } catch (err) {
        showError(err);
        return;
      }
      if (cancelled) {
        if (lock.kind === "acquired") void lock.release();
        return;
      }
      if (lock.kind === "held") {
        toastRef.current({
          title: tLockRef.current("held_title"),
          description: tLockRef.current("held_body"),
          variant: "warn",
          duration: 0,
          action: {
            label: tLockRef.current("steal_button"),
            onClick: () => {
              void lock.force().then((next) => startWithLock(next), showError);
            },
          },
        });
        return;
      }
      start(lock);
    };

    void startWithLock();

    return () => {
      cancelled = true;
      const stopping = session;
      const release = lockRelease;
      trackTeardown(
        (async () => {
          try {
            await stopping?.stop();
          } finally {
            await release?.();
          }
        })().catch(showError),
      );
    };
  }, [enabled, rootPath, workspaceId]);

  return null;
}
