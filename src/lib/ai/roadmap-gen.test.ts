import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePrefs } from "@/stores/prefs";
import { reply, scriptedProvider } from "./test-fake-provider";

let provider = scriptedProvider([]);
vi.mock("./providers/registry", () => ({ getChatProvider: () => provider }));

const { resolveRoadmapCredential, runRoadmapSubtask, runRoadmapTranslate } = await import("./roadmap-gen");

beforeEach(() => {
  provider = scriptedProvider([]);
});

describe("resolveRoadmapCredential", () => {
  it("treats a localhost custom endpoint as keyless", async () => {
    usePrefs.setState({
      customEndpoints: [
        { id: "home", label: "Home", baseUrl: "http://localhost:8080/v1", defaultChatModel: "m" },
      ],
    } as never);
    await expect(resolveRoadmapCredential("custom:home::m")).resolves.toEqual({ apiKey: "" });
  });
});

describe("roadmap generation with a cut-off answer", () => {
  it("reports the length limit instead of a parse error", async () => {
    provider = scriptedProvider([reply('{"children":[{"id":"n1","title":"A"', "max_tokens")]);
    await expect(
      runRoadmapSubtask({
        modelId: "anthropic::claude-sonnet-4-6",
        apiKey: "k",
        locale: "tr",
        roadmapTitle: "R",
        parentTitle: "P",
        parentDescription: "D",
      } as unknown as Parameters<typeof runRoadmapSubtask>[0]),
    ).rejects.toMatchObject({ code: "truncated" });
  });

  it("keeps the translations that did arrive and marks the pass partial", async () => {
    provider = scriptedProvider([
      reply('{"items":[{"id":"a","title":"T","description":"D"},{"id":"b","ti', "max_tokens"),
    ]);
    const result = await runRoadmapTranslate({
      modelId: "anthropic::claude-sonnet-4-6",
      apiKey: "k",
      target: "en",
      items: [
        { id: "a", title: "x", description: "y" },
        { id: "b", title: "z", description: "w" },
      ],
    });
    expect([...result.translations.keys()]).toEqual(["a"]);
    expect(result.partial).toBe(true);
  });
});
