import type { Passage, VaultConsent } from "@/lib/obsidian/types";

/** Study material that can be generated from a notes folder. */
export type FolderMaterialKind = "cards" | "quiz";

/**
 * Stored on generated material: which notes of which folder were sent, and
 * to which provider. Note and folder ids are remapped on backup restore.
 */
export type NotesOrigin = {
  folderId: string;
  folderPath: string;
  noteIds: string[];
  presetId: string;
};

/**
 * One generation's approval. Bound to the provider, the folder and a digest
 * of exactly the text the user reviewed, so a change after approval stops
 * the send. Never stored or reused.
 */
export type FolderConsent = VaultConsent & { folderId: string; digest: string };

/** One note of the folder, cut into the passages that would be sent. */
export type GatheredNote = {
  id: string;
  path: string;
  title: string;
  /** Estimated prompt tokens for this note's passages. */
  tokens: number;
  passages: Passage[];
};

/** A note in the folder that cannot be sent, shown to the user with the reason. */
export type ExcludedNote = {
  id: string;
  path: string;
  reason: "missing" | "empty";
};

/** Everything in a folder's subtree, read fresh from Dexie. */
export type FolderMaterial = {
  workspaceId: string;
  folderId: string;
  folderName: string;
  folderPath: string;
  notes: GatheredNote[];
  excluded: ExcludedNote[];
};
