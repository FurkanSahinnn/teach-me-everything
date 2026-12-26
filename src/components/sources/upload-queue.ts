// Owns file ingestion independently of the view, like `ChatSession` owns a chat
// turn: leaving the page must not drop queued files. Only an explicit dismiss
// cancels work.

import { EMBED_PRESETS, type EmbedPreset, type EmbedPresetId } from "@/lib/ai/providers/embed-presets";
import { isLocalUrl } from "@/lib/ai/providers/local-bypass";
import { getApiKey } from "@/lib/db/api-keys-repo";
import { bulkAddChunks, deleteChunksBySource, setChunkEmbedding } from "@/lib/db/chunks";
import type { Provider } from "@/lib/db/schema";
import { saveSourceBlob } from "@/lib/db/source-blobs";
import {
  createSource,
  deleteSource,
  getSource,
  setEmbeddingStatus,
  setIngestStatus,
  updateSource,
} from "@/lib/db/sources";
import type { SourceType } from "@/lib/db/types";
import { parseDocument } from "@/lib/ingest/document";
import { parseDocx } from "@/lib/ingest/docx";
import { embedSourceChunks } from "@/lib/ingest/embed";
import { parsePdf, parsePlainText } from "@/lib/ingest/pdf";
import { presetToProviderId } from "@/lib/ingest/reembed";
import { usePrefs } from "@/stores/prefs";

export type QueueStatus = "queued" | "uploading" | "ready" | "error";

export type QueueItem = {
  id: string;
  workspaceId: string;
  file: File;
  status: QueueStatus;
  progress: number;
  error?: string | undefined;
  /** Row created for this file; a retry reuses it. */
  sourceId?: string | undefined;
};

export type UploadNotice =
  | { kind: "missing_key"; presetLabel: string }
  | { kind: "embed_failed" };

const MAX_PARALLEL = 3;

type Job = {
  aborted: boolean;
  cancel: (() => void) | null;
  /** The source became readable: the user may have highlights and chats on it. */
  readable: boolean;
  /** An outcome for the embedding (done, failed, skipped) has been stored. */
  embeddingSettled: boolean;
};

class Aborted extends Error {}

let items: readonly QueueItem[] = [];
const jobs = new Map<string, Job>();
const listeners = new Set<() => void>();
let notify: (notice: UploadNotice) => void = () => {};
let counter = 0;

function publish(next: readonly QueueItem[]): void {
  items = next;
  for (const listener of listeners) listener();
}

function patch(id: string, changes: Partial<QueueItem>): void {
  publish(items.map((it) => (it.id === id ? { ...it, ...changes } : it)));
}

export const getUploads = (): readonly QueueItem[] => items;

export function subscribeUploads(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The latest mounted view shows the warnings; without one they are dropped. */
export function setUploadNoticeHandler(handler: (notice: UploadNotice) => void): void {
  notify = handler;
}

export function detectSourceType(file: File): SourceType | null {
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "pdf" || file.type === "application/pdf") return "pdf";
  if (ext === "docx") return "docx";
  if (ext === "pptx" || file.type === "application/vnd.openxmlformats-officedocument.presentationml.presentation") return "pptx";
  if (ext === "epub" || file.type === "application/epub+zip") return "epub";
  if (ext === "md" || ext === "markdown") return "md";
  if (ext === "txt" || file.type === "text/plain") return "txt";
  return null;
}

export function enqueueUploads(workspaceId: string, files: File[]): void {
  publish([
    ...items,
    ...files.map((file): QueueItem => {
      counter += 1;
      return {
        id: `q_${Date.now().toString(36)}_${counter}`,
        workspaceId,
        file,
        status: "queued",
        progress: 0,
      };
    }),
  ]);
  pump();
}

export function retryUploads(match: (item: QueueItem) => boolean): void {
  publish(
    items.map((it) =>
      it.status === "error" && match(it)
        ? { ...it, status: "queued", progress: 0, error: undefined }
        : it,
    ),
  );
  pump();
}

export function dismissUpload(id: string): void {
  const job = jobs.get(id);
  if (job) {
    job.aborted = true;
    job.cancel?.();
  }
  publish(items.filter((it) => it.id !== id));
  pump();
}

export function clearFinishedUploads(workspaceId: string): void {
  publish(items.filter((it) => it.workspaceId !== workspaceId || it.status !== "ready"));
}

function pump(): void {
  while (jobs.size < MAX_PARALLEL) {
    const next = items.find((it) => it.status === "queued" && !jobs.has(it.id));
    if (!next) return;
    const job: Job = { aborted: false, cancel: null, readable: false, embeddingSettled: false };
    jobs.set(next.id, job);
    patch(next.id, { status: "uploading", progress: 4 });
    void run(next, job).finally(() => {
      jobs.delete(next.id);
      pump();
    });
  }
}

async function run(item: QueueItem, job: Job): Promise<void> {
  const { id, file, workspaceId } = item;
  let sourceId = item.sourceId;
  const check = (): void => {
    if (job.aborted) throw new Aborted();
  };
  try {
    const type = detectSourceType(file);
    if (!type) throw new Error("unsupported_type");

    if (sourceId && (await getSource(sourceId))) {
      await deleteChunksBySource(sourceId);
      await setIngestStatus(sourceId, "parsing");
    } else {
      const source = await createSource({
        workspaceId,
        type,
        title: file.name.replace(/\.[^.]+$/, ""),
        byteSize: file.size,
        ingestStatus: "parsing",
      });
      sourceId = source.id;
      patch(id, { sourceId });
    }
    check();
    await ingest(item, job, sourceId, type);
    check();
    patch(id, { status: "ready", progress: 100 });
  } catch (err) {
    if (job.aborted) {
      if (!sourceId) return;
      // Dismissed before it was readable: leave nothing half-built behind.
      // Afterwards a dismiss only stops the embedding. This runs after every
      // write the job made, so none of them can flip the status back.
      if (!job.readable) await deleteSource(sourceId);
      else if (!job.embeddingSettled) await setEmbeddingStatus(sourceId, "missing");
      return;
    }
    const message = err instanceof Error ? err.message : String(err);
    if (sourceId) {
      try {
        await setIngestStatus(sourceId, "error", message);
      } catch {
        // The queue row still shows the error.
      }
    }
    patch(id, { status: "error", error: message });
  }
}

async function ingest(
  item: QueueItem,
  job: Job,
  sourceId: string,
  type: SourceType,
): Promise<void> {
  const { id, file, workspaceId } = item;
  const check = (): void => {
    if (job.aborted) throw new Aborted();
  };

  let lastPhase: "parsing" | "chunking" | null = null;
  const onProgress = (p: { phase: "parsing" | "chunking"; pct: number }): void => {
    if (job.aborted) return;
    patch(id, { progress: Math.min(80, 4 + Math.floor((p.pct / 100) * 76)) });
    if (p.phase !== lastPhase) {
      lastPhase = p.phase;
      void setIngestStatus(sourceId, p.phase);
    }
  };

  let parsed;
  let book: { title?: string; author?: string; language?: string } = {};
  if (type === "pptx" || type === "epub") {
    const handle = parseDocument(type, file, { onProgress });
    job.cancel = handle.cancel;
    parsed = await handle.promise;
    book = parsed.meta;
  } else if (type === "pdf" || type === "docx") {
    const handle = type === "pdf" ? parsePdf(file, { onProgress }) : parseDocx(file, { onProgress });
    job.cancel = handle.cancel;
    parsed = await handle.promise;
  } else {
    parsed = await parsePlainText(file);
  }
  check();

  const records =
    parsed.chunks.length > 0
      ? await bulkAddChunks(
          parsed.chunks.map((c) => ({
            sourceId,
            workspaceId,
            index: c.index,
            text: c.text,
            tokenCount: c.tokenCount,
            page: c.page,
            section: c.section,
            headings: c.headings,
          })),
        )
      : [];

  await updateSource(sourceId, {
    ...(parsed.meta.pageCount !== undefined ? { pageCount: parsed.meta.pageCount } : {}),
    contentHash: parsed.meta.contentHash,
    byteSize: parsed.meta.byteSize,
    ...(book.title ? { title: book.title } : {}),
    ...(book.author ? { author: book.author } : {}),
    ...(book.language ? { meta: { language: book.language } } : {}),
  });

  // Persist the original file. For PDF/DOCX the reader renders it visually
  // (canvas + textLayer); for every type it is what a later re-chunk (Settings →
  // Source structure) rebuilds the chunks from.
  try {
    await saveSourceBlob(sourceId, file);
  } catch {
    // Best-effort: a quota or private-mode failure surfaces later as the
    // missing-blob banner; the chunked reader works without the original.
  }

  check();
  await setIngestStatus(sourceId, "ready");
  job.readable = true;
  check();

  if (records.length === 0) {
    await setEmbeddingStatus(sourceId, "missing");
    return;
  }

  const { embedPresetId } = usePrefs.getState().modelBindings;
  const preset: EmbedPreset =
    EMBED_PRESETS[embedPresetId as EmbedPresetId] ?? EMBED_PRESETS["openai-3-small"];
  const providerId = presetToProviderId(preset.id);
  const isLocal = preset.isLocal === true || isLocalUrl(preset.baseUrl);
  const apiKey = isLocal
    ? ""
    : await getApiKey(providerId as Provider).catch(() => null);
  check();

  // A missing key is not an upload failure: the source stays readable and
  // retrieval starts once a key is added.
  if (apiKey == null) {
    await setEmbeddingStatus(sourceId, "skipped", {
      provider: String(providerId),
      model: preset.model,
      errorMessage: "missing_key",
    });
    job.embeddingSettled = true;
    notify({ kind: "missing_key", presetLabel: preset.label });
    return;
  }

  await setEmbeddingStatus(sourceId, "embedding", {
    provider: String(providerId),
    model: preset.model,
  });
  try {
    check();
    const handle = embedSourceChunks({
      apiKey,
      providerId,
      model: preset.model,
      chunks: records.map((r) => ({ id: r.id, text: r.text })),
      onProgress: ({ done, total }) => {
        if (job.aborted) return;
        patch(id, { progress: 80 + Math.floor((done / Math.max(1, total)) * 18) });
      },
    });
    job.cancel = handle.cancel;
    const result = await handle.promise;
    check();
    for (const e of result.embeddings) {
      await setChunkEmbedding(e.id, e.vector, result.model, {
        dim: result.dim,
        provider: result.providerId,
      });
    }
    await setEmbeddingStatus(sourceId, "ready", {
      provider: String(result.providerId),
      model: result.model,
    });
    job.embeddingSettled = true;
  } catch (err) {
    check();
    await setEmbeddingStatus(sourceId, "error", {
      provider: String(providerId),
      model: preset.model,
      errorMessage: err instanceof Error ? err.message : String(err),
    });
    job.embeddingSettled = true;
    notify({ kind: "embed_failed" });
  }
}
