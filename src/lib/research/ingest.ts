// Research ingest orchestrator — single entry point that turns a user-pasted
// URL into a ready-to-query `SourceRecord` + `ChunkRecord` rows.
//
// Pipeline:
//   classifyUrl(input)
//     ├─ "doi"     → fetchDoi(doi)
//     ├─ "youtube" → fetchYoutubeTranscript(videoId)
//     ├─ "arxiv"   → fetchArxiv(arxivId)
//     └─ "web"     → getResearchProvider(prefs).fetchContent(url)
//   → chunkPages([{ page: 1, text: markdown }])
//   → persist the source and its chunks together

import { bulkAddChunks, deleteChunksBySource } from "@/lib/db/chunks";
import { db } from "@/lib/db/schema";
import {
  createSource,
  listSources,
  setIngestStatus,
  updateSource,
} from "@/lib/db/sources";
import type { SourceRecord, SourceType } from "@/lib/db/types";
import { chunkPages } from "@/lib/ingest/chunker";
import { fetchArxiv } from "./arxiv-fetch";
import { fetchDoi } from "./doi-fetch";
import { getResearchProvider } from "./providers/registry";
import { ResearchError, type ResearchProviderId, type ResearchResult } from "./providers/types";
import { classifyUrl, researchUrlKey, type ClassifiedUrl } from "./url-classifier";
import { fetchYoutubeTranscript } from "./youtube-fetch";

export type ResearchIngestInput = {
  workspaceId: string;
  /** The user's raw input — URL, DOI, or arXiv id. */
  rawInput: string;
  /** Which web provider to use for the "web" branch. Default: readability. */
  webProvider?: ResearchProviderId;
  /** API key for cloud providers (BYOK). Ignored for readability. */
  apiKey?: string;
  signal?: AbortSignal;
};

export type ResearchIngestOutput = {
  source: SourceRecord;
  chunkCount: number;
  byteSize: number;
};

export type ResearchFetchOptions = {
  webProvider?: ResearchProviderId;
  apiKey?: string;
  signal?: AbortSignal;
};

export type ResearchFetchOutput = {
  result: ResearchResult;
  sourceType: SourceType;
  displayUrl: string;
};

async function findImportedSource(workspaceId: string, urls: string[]): Promise<SourceRecord | undefined> {
  const keys = new Set(urls.map(researchUrlKey).filter(Boolean));
  const matches = (await listSources(workspaceId)).filter((source) =>
    [source.url, source.meta?.importedFromUrl].some((url) => typeof url === "string" && keys.has(researchUrlKey(url))),
  );
  return matches.find((source) => source.ingestStatus === "ready") ?? matches[0];
}

function existingImport(source: SourceRecord): ResearchIngestOutput {
  return { source, chunkCount: 0, byteSize: source.byteSize ?? 0 };
}

/**
 * Fetch step on its own, so re-chunking an existing URL source can re-pull the
 * same markdown without re-running the create-source half of the pipeline.
 */
export async function fetchResearchContent(
  classified: Exclude<ClassifiedUrl, { kind: "invalid" }>,
  opts: ResearchFetchOptions = {},
): Promise<ResearchFetchOutput> {
  // Built once so each branch picks it up without re-handling the optional.
  const fetchOpts: { signal?: AbortSignal } = {};
  if (opts.signal !== undefined) fetchOpts.signal = opts.signal;

  switch (classified.kind) {
    case "doi": {
      const result = await fetchDoi(classified.doi, fetchOpts);
      return { result, sourceType: "doi", displayUrl: result.url };
    }
    case "youtube": {
      const result = await fetchYoutubeTranscript(classified.videoId, fetchOpts);
      return { result, sourceType: "youtube", displayUrl: result.url };
    }
    case "arxiv": {
      const result = await fetchArxiv(classified.arxivId, fetchOpts);
      return { result, sourceType: "arxiv", displayUrl: result.url };
    }
    case "web": {
      const providerId = opts.webProvider ?? "readability";
      const provider = getResearchProvider(providerId);
      const req: {
        url: string;
        apiKey?: string;
        signal?: AbortSignal;
      } = { url: classified.url };
      if (opts.apiKey !== undefined) req.apiKey = opts.apiKey;
      if (opts.signal !== undefined) req.signal = opts.signal;
      const result = await provider.fetchContent(req);
      return { result, sourceType: "url", displayUrl: result.url };
    }
  }
}

export async function ingestResearchUrl(
  input: ResearchIngestInput,
): Promise<ResearchIngestOutput> {
  input.signal?.throwIfAborted();
  const classified = classifyUrl(input.rawInput);
  if (classified.kind === "invalid") {
    throw new ResearchError(
      400,
      `invalid_input_${classified.reason}`,
      `Invalid input: ${classified.reason}`,
    );
  }

  const existing = await findImportedSource(input.workspaceId, [input.rawInput]);
  input.signal?.throwIfAborted();
  if (existing?.ingestStatus === "ready") return existingImport(existing);

  // Step 1: fetch content from the right channel.
  const fetchOptions: ResearchFetchOptions = {};
  if (input.webProvider !== undefined) fetchOptions.webProvider = input.webProvider;
  if (input.apiKey !== undefined) fetchOptions.apiKey = input.apiKey;
  if (input.signal !== undefined) fetchOptions.signal = input.signal;
  const { result, sourceType, displayUrl } = await fetchResearchContent(
    classified,
    fetchOptions,
  );

  input.signal?.throwIfAborted();
  const chunked = chunkPages({ pages: [{ page: 1, text: result.markdown }], format: "markdown" });
  if (chunked.length === 0) {
    throw new ResearchError(422, "empty_chunks", "Content extracted but produced no chunks");
  }

  // Check canonical and input URLs inside the write transaction. Multiple
  // import entry points can fetch the same URL at once.
  return db.transaction("rw", [db.sources, db.chunks], async () => {
    const previous = await findImportedSource(input.workspaceId, [input.rawInput, displayUrl]);
    input.signal?.throwIfAborted();
    if (previous?.ingestStatus === "ready") return existingImport(previous);
    const content = {
      url: displayUrl,
      byteSize: result.byteSize,
      meta: { ...previous?.meta, ...result.meta, researchProvider: result.providerId, importedFromUrl: input.rawInput.trim() },
      ...(result.author !== undefined ? { author: result.author } : {}),
    };
    const source = previous ?? await createSource({
      ...content, workspaceId: input.workspaceId, type: sourceType, title: result.title,
    });
    if (previous) {
      await updateSource(source.id, { ...content, embeddingStatus: "missing" });
      await deleteChunksBySource(source.id);
    }
    const records = chunked.map((c) => ({
      sourceId: source.id,
      workspaceId: input.workspaceId,
      index: c.index,
      text: c.text,
      tokenCount: c.tokenCount,
      page: c.page,
      section: c.section,
      headings: c.headings,
    }));
    await bulkAddChunks(records);
    await setIngestStatus(source.id, "ready");
    return {
      source: { ...source, ...content, ingestStatus: "ready", errorMessage: undefined },
      chunkCount: chunked.length,
      byteSize: result.byteSize,
    };
  });
}
