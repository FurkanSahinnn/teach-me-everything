import { test, expect, type Page } from "@playwright/test";
import { installAiMocks, type ChatRequestBody } from "./helpers/mock-ai-routes";
import { seedGuidedStudyWorkspace } from "./helpers/seed-state";

const CONTRADICTIONS = {
  contradictions: [{ aRef: "p0.kr0", bRef: "p1.kr0", kind: "direct", explanation: "The two results point in opposite directions." }],
};
const SYNTHESIS = {
  consensus: ["Both papers study quantum behaviour."],
  divergences: ["They observe different setups."],
  readingOrder: [{ paperIndex: 1, why: "It introduces the setup." }, { paperIndex: 0, why: "It adds the measurement." }],
  synthesis: "Together the papers leave the role of measurement open.",
};

const asks = (marker: string) => (body: ChatRequestBody) => JSON.stringify(body.system ?? "").includes(marker);

async function seedAnalyses(page: Page, workspaceId: string, sourceId: string, chunkId: string) {
  await page.evaluate(async ({ workspaceId, sourceId, chunkId }) => {
    const name = (await indexedDB.databases()).find((entry) => entry.name)?.name;
    if (!name) throw new Error("Database unavailable");
    const opening = indexedDB.open(name);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => reject(opening.error);
    });
    try {
      const now = Date.now();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(["articleAnalyses"], "readwrite");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        for (const [id, title, result] of [
          ["ana_wave", "Wave behaviour study", "Interference appears without measurement."],
          ["ana_particle", "Particle behaviour study", "Interference never appears."],
        ]) {
          tx.objectStore("articleAnalyses").put({
            id, workspaceId, sourceId, title, targetLang: "en", status: "ready",
            modelSnapshot: { extract: "x", synthesize: "x", critique: "x" },
            usage: { inputTokens: 0, outputTokens: 0 }, createdAt: now, updatedAt: now,
            payload: {
              ataGlance: { paperType: "Empirical study", field: "Physics", purpose: `Test ${title}`, headlineFinding: result },
              contributions: [], howItSolves: [], assumptionsLimitations: [],
              keyResults: [{ text: result, grounding: "source", citations: [{ quote: "wave-like", chunkId, verification: "exact" }] }],
            },
          });
        }
      });
    } finally {
      db.close();
    }
  }, { workspaceId, sourceId, chunkId });
}

test("compares two analyzed papers, saves the result and opens a quoted passage", async ({ page }) => {
  const { workspaceId, sourceId, chunkIds } = await seedGuidedStudyWorkspace(page);
  await seedAnalyses(page, workspaceId, sourceId, chunkIds[0]!);
  await installAiMocks(page, {
    chatResponders: [
      { label: "contradictions", match: asks("aRef"), textChunks: [JSON.stringify(CONTRADICTIONS)] },
      { label: "synthesis", match: asks("readingOrder"), textChunks: [JSON.stringify(SYNTHESIS)] },
    ],
  });

  await page.goto(`/w/${workspaceId}/analysis`);
  await page.getByRole("button", { name: /^(karşılaştır|compare)$/i }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: /^(karşılaştır|compare)$/i }).click();

  await expect(page).toHaveURL(/\/analysis\?compare=xan_/);
  await expect(page.getByRole("table")).toBeVisible();
  await expect(page.getByText(CONTRADICTIONS.contradictions[0]!.explanation)).toBeVisible();
  await expect(page.getByText(SYNTHESIS.synthesis)).toBeVisible();

  await page.reload();
  await expect(page.getByText(SYNTHESIS.synthesis)).toBeVisible();

  await page.getByRole("link", { name: /pasajı aç|open passage/i }).first().click();
  await expect(page.locator(`#chunk-${chunkIds[0]}`)).toHaveClass(/\bcitation-pulse\b/);

  await page.goBack();
  await expect(page.getByRole("table")).toBeVisible();
  await page.getByRole("link", { name: /^(tüm analizler|all analyses)$/i }).click();
  // The comparison itself has the same delete button, so wait until it is gone.
  await expect(page.getByRole("heading", { name: /^(karşılaştırmalar|comparisons)$/i })).toBeVisible();
  await page.getByRole("button", { name: /karşılaştırmasını sil|^delete .*↔/i }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^(sil|delete)$/i }).click();
  await expect(page.getByText(/henüz karşılaştırma yok|no comparisons yet/i)).toBeVisible();
});
