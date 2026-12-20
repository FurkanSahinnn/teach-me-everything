// Vault-scoped workspace chat helpers. Retrieval is the session-only lexical
// LocalIndex over notes read fresh from Dexie: no vectors, no persistent index.
// The runner owns the turn; these functions only decide what may be sent and
// how a saved citation finds its way back to a note.

import { vaultNotes } from "@/lib/db/obsidian";
import type { ChatMessageRecord, NoteRecord } from "@/lib/db/types";
import { LocalIndex } from "@/lib/obsidian/search";
import type { Passage, Scope, VaultConsent } from "@/lib/obsidian/types";

const VAULT_CITATION = /\[(?:Â§|§)vault:(\d+)\]/g;

/** What the workspace chat exposes to its view about the vault scope. */
export type WorkspaceChatVault = {
  /** The workspace has an imported vault, so the Vault chip is offered. */
  available: boolean;
  scope: Scope | null;
  setScope: (next: Scope | null) => void;
  /** An answer here was grounded in sent excerpts, so the scope is fixed. */
  locked: boolean;
  /** Sending needs the user's approval for the current provider. */
  consentNeeded: boolean;
  /** Approval is needed only because earlier vault answers would go to a new provider. */
  historyOnly: boolean;
  grantConsent: () => void;
};

// One lexical index per chat session (the owner), so its token cache is reused
// across questions and lives as long as the session, not the view.
const indexes = new WeakMap<object, LocalIndex>();
export function vaultIndexFor(owner: object): LocalIndex {
  let index = indexes.get(owner);
  if (!index) {
    index = new LocalIndex();
    indexes.set(owner, index);
  }
  return index;
}

/** Reads the scope's notes at send time, so edits and deletions apply immediately. */
export async function findVaultExcerpts(
  workspaceId: string,
  scope: Scope,
  query: string,
  index: LocalIndex,
): Promise<Passage[]> {
  const notes = await vaultNotes(workspaceId, scope.vaultId);
  return index.search(notes, scope, query);
}

/** Consent is bound to the provider that receives the excerpts. */
export function vaultConsentValid(
  consent: VaultConsent | null | undefined,
  presetId: string | undefined,
): boolean {
  return !!consent && !!presetId && consent.presetId === presetId;
}

/** True when an earlier answer in this history was grounded in sent excerpts. */
export function hasVaultAnswers(messages: readonly ChatMessageRecord[]): boolean {
  return messages.some((m) => (m.vaultExcerpts?.length ?? 0) > 0);
}

/** The model saw excerpts but cited none of them by a valid number. */
export function vaultAnswerUnsupported(answer: string, sentCount: number): boolean {
  if (sentCount === 0) return false;
  for (const match of answer.matchAll(VAULT_CITATION)) {
    const n = Number(match[1]);
    if (n >= 1 && n <= sentCount) return false;
  }
  return true;
}

/** Excerpt numbers belong to one turn; earlier ones must not be re-cited. */
export function stripVaultCitations(text: string): string {
  return text.replace(/\s?\[(?:Â§|§)vault:\d+\]/g, "");
}

export type ExcerptLocation =
  | { kind: "exact"; line: number }
  | { kind: "changed"; line: number }
  | { kind: "missing" };

/**
 * Where a saved excerpt is now. Survives edits above it (line recomputed),
 * edits to it (saved line), restored copies that lost their vault binding, and
 * deleted notes. Never throws.
 */
export function locateExcerpt(
  note: NoteRecord | null | undefined,
  passage: Passage,
  workspaceId: string,
): ExcerptLocation {
  if (!note || note.workspaceId !== workspaceId) return { kind: "missing" };
  const content = note.content.replace(/\r\n/g, "\n");
  let best: number | undefined;
  for (let at = content.indexOf(passage.text); at >= 0; at = content.indexOf(passage.text, at + 1)) {
    const line = content.slice(0, at).split("\n").length - 1;
    if (best === undefined || Math.abs(line - passage.line) < Math.abs(best - passage.line)) best = line;
  }
  return best === undefined ? { kind: "changed", line: passage.line } : { kind: "exact", line: best };
}
