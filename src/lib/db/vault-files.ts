// Device-local record of which file belongs to which note (folder sync).
// Deliberately not part of backups: paths mean nothing on another machine.

import { db } from "./schema";
import type { VaultFileRecord, VaultWorkspaceRecord } from "./types";

export async function getVaultFile(noteId: string): Promise<VaultFileRecord | undefined> {
  return db.vaultFiles.get(noteId);
}

export async function listVaultFiles(root: string): Promise<VaultFileRecord[]> {
  return db.vaultFiles
    .where("[root+pathKey]")
    .between([root, ""], [root, "\uffff"])
    .toArray();
}

export async function findVaultFilesByPath(root: string, pathKey: string): Promise<VaultFileRecord[]> {
  return db.vaultFiles.where("[root+pathKey]").equals([root, pathKey]).toArray();
}

export async function putVaultFile(record: VaultFileRecord): Promise<void> {
  await db.vaultFiles.put(record);
}

export async function removeVaultFile(noteId: string): Promise<void> {
  await db.vaultFiles.delete(noteId);
}

/** Records that the user deleted the note, as opposed to it merely being gone. */
export async function markVaultFileDeleted(noteId: string): Promise<void> {
  await db.vaultFiles.update(noteId, { deletedAt: Date.now() });
}

export async function getVaultWorkspace(workspaceId: string): Promise<VaultWorkspaceRecord | undefined> {
  return db.vaultWorkspaces.get(workspaceId);
}

export async function listVaultWorkspaces(root: string): Promise<VaultWorkspaceRecord[]> {
  return db.vaultWorkspaces.where("root").equals(root).toArray();
}

export async function putVaultWorkspace(record: VaultWorkspaceRecord): Promise<void> {
  await db.vaultWorkspaces.put(record);
}

export async function deleteVaultRowsByWorkspace(workspaceId: string): Promise<void> {
  await db.vaultFiles.where("workspaceId").equals(workspaceId).delete();
  await db.vaultWorkspaces.delete(workspaceId);
}
