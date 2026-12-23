// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ConceptRecord } from "@/lib/concepts/types";
import { ConceptInspector } from "./ConceptInspector";

vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/db/hooks", () => ({ useChunksByIds: () => [{ id: "c7", sourceId: "s1", text: "Excerpt" }] }));

afterEach(cleanup);

it("opens the source at the cited passage", () => {
  const concept = { id: "k", workspaceId: "ws", label: "Wave", chunkRefs: ["c7"] } as unknown as ConceptRecord;
  render(<ConceptInspector concept={concept} concepts={[concept]} edges={[]} onSelect={() => {}} />);
  expect(screen.getByRole("link", { name: /Open source/ })).toHaveAttribute("href", "/w/ws/read/s1?chunk=c7");
});
