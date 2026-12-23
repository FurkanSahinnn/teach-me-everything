import type { WebCitation } from "@/lib/ai/web-search/types";
import { resolveResearchCredential } from "@/lib/research/credential";
import { ingestResearchUrl } from "@/lib/research/ingest";
import type { ResearchProviderId } from "@/lib/research/providers/types";
import { usePrefs } from "@/stores/prefs";

const PROVIDERS: readonly ResearchProviderId[] = [
  "readability",
  "firecrawl",
  "exa",
  "jina-reader",
  "tavily",
  "diffbot",
  "brightdata",
];

/** Ingests a cited web page with the user's research provider. */
export async function addCitationAsSource(
  workspaceId: string,
  citation: WebCitation,
): Promise<{ id: string; title: string }> {
  const bound = usePrefs.getState().modelBindings.researchProvider as ResearchProviderId;
  const provider = PROVIDERS.includes(bound) ? bound : "readability";
  const apiKey = await resolveResearchCredential(provider);
  const { source } = await ingestResearchUrl({
    workspaceId,
    rawInput: citation.result.url,
    webProvider: provider,
    ...(apiKey ? { apiKey } : {}),
  });
  return { id: source.id, title: source.title };
}
