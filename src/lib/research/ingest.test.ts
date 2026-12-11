import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db/schema";
import { createSource, listSources } from "@/lib/db/sources";
import { listChunksBySource } from "@/lib/db/chunks";
import { ingestResearchUrl } from "./ingest";
import { getResearchProvider } from "./providers/registry";

const workspaceId = "research-workspace";
const url = "https://example.org/causal-models";
const article = {
  url,
  title: "Causal models",
  markdown: "# Causal models\n\nA causal model represents assumptions about how one variable affects another.",
  byteSize: 101,
  providerId: "readability" as const,
};

beforeEach(async () => {
  await db.open();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await db.delete();
});

describe("ingestResearchUrl", () => {
  it("retries a failed import and fills the existing source", async () => {
    const failed = await createSource({ workspaceId, url, type: "url", title: "Causal models", ingestStatus: "error" });
    vi.spyOn(getResearchProvider("readability"), "fetchContent").mockResolvedValue(article);

    const imported = await ingestResearchUrl({ workspaceId, rawInput: url });

    expect(imported.source).toMatchObject({ id: failed.id, ingestStatus: "ready" });
    expect(await listChunksBySource(failed.id)).toHaveLength(1);
    expect(await listSources(workspaceId)).toHaveLength(1);
  });

  it("retains one source when simultaneous imports resolve the same URL", async () => {
    vi.spyOn(getResearchProvider("readability"), "fetchContent").mockResolvedValue(article);

    const [first, second] = await Promise.all([
      ingestResearchUrl({ workspaceId, rawInput: url }),
      ingestResearchUrl({ workspaceId, rawInput: url }),
    ]);

    expect(first.source.id).toBe(second.source.id);
    expect(await listSources(workspaceId)).toHaveLength(1);
  });
});
