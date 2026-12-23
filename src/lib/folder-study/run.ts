// Study material from a notes folder. This module is the enforcement point:
// nothing reaches a provider until the approval matches the provider, the
// folder and the exact text the user reviewed.

import { runFlashcardGen } from "@/lib/ai/flashcard-gen";
import { findChatOption } from "@/lib/ai/model-options";
import { vaultConsentValid } from "@/lib/ai/obsidian";
import type { FlashcardGenCard } from "@/lib/ai/prompts/flashcard-gen";
import type { QuizMode } from "@/lib/ai/prompts/quiz-gen";
import { runQuizGen } from "@/lib/ai/quiz-gen";
import type { Passage } from "@/lib/obsidian/types";
import type { QuizItem } from "@/lib/quiz/types";
import { folderTokenLimit, selectionTokens } from "./budget";
import { gatherFolder, selectionDigest } from "./gather";
import type { FolderConsent, FolderMaterial, NotesOrigin } from "./types";

export type FolderStudyErrorCode =
  | "unknown_model"
  | "no_consent"
  | "wrong_provider"
  | "wrong_folder"
  | "nothing_selected"
  | "folder_missing"
  | "out_of_scope"
  | "material_changed"
  | "over_budget";

export class FolderStudyError extends Error {
  constructor(public readonly code: FolderStudyErrorCode, message: string) {
    super(message);
    this.name = "FolderStudyError";
  }
}

type RunArgs = {
  workspaceId: string;
  folderId: string;
  noteIds: readonly string[];
  consent: FolderConsent | null | undefined;
  /** Stored model binding, e.g. `modelBindings.flashcardGen`. */
  modelId: string;
  apiKey: string;
  authKind?: "oauth" | "api-key";
  locale: "tr" | "en";
  keepEnglishTerms?: boolean;
  count: number;
  signal?: AbortSignal;
};

export type FolderCard = Omit<FlashcardGenCard, "sourceChunkId"> & { notePassages: Passage[] };

export type FolderCardsResult = {
  cards: FolderCard[];
  origin: NotesOrigin;
  model: string;
  estimatedCostUsd: number;
  /** The answer hit the output limit, so fewer items than asked may exist. */
  truncated?: boolean;
};

export type FolderQuizResult = {
  items: QuizItem[];
  origin: NotesOrigin;
  model: string;
  estimatedCostUsd: number;
  truncated?: boolean;
};

/** The approval for sending exactly these notes of the reviewed folder to one provider. */
export async function approveSelection(
  material: FolderMaterial,
  noteIds: ReadonlySet<string>,
  presetId: string,
): Promise<FolderConsent> {
  const selected = material.notes.filter((n) => noteIds.has(n.id));
  return {
    presetId,
    folderId: material.folderId,
    digest: await selectionDigest(material.folderId, selected),
    at: Date.now(),
  };
}

const PASSAGE_REF = /#\s*(\d+)/g;

/**
 * Passages a model reference such as `#3` or `#1, #4` points to. Only `#N`
 * (or a bare number) counts, so digits in a file name never become links.
 */
export function resolvePassageRefs(ref: string | undefined, passages: readonly Passage[]): Passage[] {
  if (!ref) return [];
  const numbers = /^\s*\d+\s*$/.test(ref)
    ? [Number(ref)]
    : Array.from(ref.matchAll(PASSAGE_REF), (m) => Number(m[1]));
  const out: Passage[] = [];
  const seen = new Set<number>();
  for (const n of numbers) {
    const passage = passages[n - 1];
    if (!passage || seen.has(n)) continue;
    seen.add(n);
    out.push(passage);
  }
  return out;
}

type Authorized = { folderPath: string; passages: Passage[]; origin: NotesOrigin };

/**
 * Runs before any provider call and before anything is written. Reads the
 * folder again and accepts only the reviewed notes of that folder, unchanged,
 * for the approved provider, within the model's limit.
 */
async function authorize(args: RunArgs): Promise<Authorized> {
  const option = findChatOption(args.modelId);
  if (!option) throw new FolderStudyError("unknown_model", `Model not in registry: ${args.modelId}`);
  const { consent } = args;
  if (!consent) throw new FolderStudyError("no_consent", "Approve sending these notes first");
  if (!vaultConsentValid(consent, option.presetId)) {
    throw new FolderStudyError("wrong_provider", "The approval was given for another provider");
  }
  if (consent.folderId !== args.folderId) {
    throw new FolderStudyError("wrong_folder", "The approval was given for another folder");
  }
  if (args.noteIds.length === 0) throw new FolderStudyError("nothing_selected", "No note is selected");
  const material = await gatherFolder(args.workspaceId, args.folderId);
  if (!material) throw new FolderStudyError("folder_missing", "The folder is no longer in this workspace");
  const wanted = new Set(args.noteIds);
  const inFolder = new Set(material.notes.map((n) => n.id));
  if (args.noteIds.some((id) => !inFolder.has(id))) {
    throw new FolderStudyError("out_of_scope", "The selection no longer matches this folder");
  }
  const selected = material.notes.filter((n) => wanted.has(n.id));
  if (await selectionDigest(args.folderId, selected) !== consent.digest) {
    throw new FolderStudyError("material_changed", "The notes changed after they were approved");
  }
  if (selectionTokens(selected, wanted) > folderTokenLimit(option.modelId)) {
    throw new FolderStudyError("over_budget", "The selection is too large for this model");
  }
  return {
    folderPath: material.folderPath,
    passages: selected.flatMap((n) => n.passages),
    origin: {
      folderId: material.folderId,
      folderPath: material.folderPath,
      noteIds: selected.map((n) => n.id),
      presetId: option.presetId,
    },
  };
}

function promptInput(auth: Authorized) {
  return {
    source: { title: auth.folderPath, type: "note" as const },
    chunks: auth.passages.map((p, i) => ({ index: i + 1, section: p.path, text: p.text })),
  };
}

function credentials(args: RunArgs) {
  return {
    modelId: args.modelId,
    apiKey: args.apiKey,
    ...(args.authKind ? { authKind: args.authKind } : {}),
    ...(args.signal ? { signal: args.signal } : {}),
    locale: args.locale,
    ...(args.keepEnglishTerms !== undefined ? { keepEnglishTerms: args.keepEnglishTerms } : {}),
    count: args.count,
    requireCitations: true,
  };
}

/** Flashcards from the approved notes, each linked to the passages it cites. */
export async function runFolderFlashcards(args: RunArgs): Promise<FolderCardsResult> {
  const auth = await authorize(args);
  const result = await runFlashcardGen({ ...credentials(args), ...promptInput(auth), mode: "batch" });
  const cards = result.cards.map(({ sourceChunkId, ...card }): FolderCard => ({
    ...card,
    notePassages: resolvePassageRefs(sourceChunkId, auth.passages),
  }));
  return {
    cards, origin: auth.origin, model: result.model, estimatedCostUsd: result.estimatedCostUsd,
    ...(result.truncated ? { truncated: true } : {}),
  };
}

/** A quiz from the approved notes, each question linked to its passage. */
export async function runFolderQuiz(args: RunArgs & { mode: QuizMode }): Promise<FolderQuizResult> {
  const auth = await authorize(args);
  const result = await runQuizGen({ ...credentials(args), ...promptInput(auth), mode: args.mode });
  const items = result.items.map((item): QuizItem => {
    const [passage] = resolvePassageRefs(item.sourceChunkId, auth.passages);
    const next: QuizItem = { ...item, ...(passage ? { notePassage: passage } : {}) };
    delete next.sourceChunkId;
    return next;
  });
  return {
    items, origin: auth.origin, model: result.model, estimatedCostUsd: result.estimatedCostUsd,
    ...(result.truncated ? { truncated: true } : {}),
  };
}
