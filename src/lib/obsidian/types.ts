import type { Issue, Selection } from "./scan";

// Only relative paths belong on notes. Device paths and connection state
// are local to this installation and never travel in a workspace backup.
export type Origin = {
  vaultId: string;
  runId: string;
  path: string;
  hash: string;
  aliases: string[];
  refs: string[];
  linked: boolean;
  edited?: boolean;
  missing?: boolean;
};

export type Vault = {
  id: string;
  workspaceId: string;
  name: string;
  sourceKey: string;
  root: string | null;
  selection: Selection;
  linked: boolean;
  lastSync: number;
  problem?: "unavailable" | "partial";
  missing: string[];
};

export type Asset = {
  id: string;
  workspaceId: string;
  vaultId: string;
  runId: string;
  path: string;
  modified: number;
  blob: Blob;
  missing?: boolean;
};

/** Which imported notes a chat may search. Empty `folder`/`ids` mean "all". */
export type Scope = { vaultId: string; folder: string; ids: string[] };

/** One locally matched excerpt. Persisted on chat answers as the record of what was sent. */
export type Passage = { id: string; path: string; line: number; text: string };

/** A chat's approval to send excerpts from its scope to one provider. */
export type VaultConsent = { presetId: string; at: number };

export type ImportRun = {
  id: string;
  workspaceId: string;
  vaultId: string;
  name: string;
  startedAt: number;
  status: "partial" | "done" | "undone";
  added: string[];
  updated: string[];
  skipped: string[];
  issues: Issue[];
};
