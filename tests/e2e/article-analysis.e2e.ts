import { test, expect, type Page } from "@playwright/test";
import { installAiMocks } from "./helpers/mock-ai-routes";
import { seedGuidedStudyWorkspace, seedUnlockedVault } from "./helpers/seed-state";

const PAPER = "Quantum Mechanics — E2E Source";
const QUOTE = "quantum objects exhibit both wave-like and particle-like behavior";
const BRIEF = {
  paperType: "Empirical study",
  field: "Physics",
  thesis: { kind: "prose", text: "Matter exhibits wave-like and particle-like behavior.", grounding: "source", citations: [{ quote: QUOTE }] },
  sections: [{ kind: "findings", title: "Evidence from the experiment", blocks: [{
    kind: "result", text: "The observed behavior depends on the experimental context.", grounding: "source", citations: [{ quote: QUOTE }],
  }] }],
};

async function openGenerator(page: Page, workspaceId: string, sourceId: string) {
  await page.goto(`/w/${workspaceId}/analysis`);
  await page.getByRole("button", { name: /^(analiz et|analyze)$/i }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: /kayıtlı kaynak|saved source/i }).selectOption(sourceId, { timeout: 5_000 });
  await dialog.getByRole("button", { name: /^(analiz et|analyze)$/i }).click();
}

test("analyzes a saved paper and opens the quoted source passage", async ({ page }) => {
  test.setTimeout(60_000);
  const { workspaceId, sourceId, chunkIds } = await seedGuidedStudyWorkspace(page);
  await installAiMocks(page, { chat: { textChunks: [JSON.stringify(BRIEF)] } });
  await openGenerator(page, workspaceId, sourceId);
  await expect(page.getByRole("heading", { name: PAPER, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: BRIEF.sections[0]!.title, exact: true })).toBeVisible();
  await page.getByRole("button", { name: /kaynak pasajını aç|open source passage/i }).first().click();
  // The dev server compiles the reader on its first visit, which can outlast the default 5 s.
  await expect(page).toHaveURL(new RegExp(`/read/${sourceId}(?:\\?|$)`), { timeout: 20_000 });
  await expect(page.locator(`#chunk-${chunkIds[0]}`)).toHaveClass(/\bcitation-pulse\b/);
});

test("a newly uploaded PDF becomes the selected paper", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { workspaceId } = await seedUnlockedVault(page);
  await page.goto(`/w/${workspaceId}/analysis`);
  await page.getByRole("button", { name: /^(analiz et|analyze)$/i }).click();
  const dialog = page.getByRole("dialog");
  await dialog.locator('input[type="file"]').setInputFiles("tests/e2e/fixtures/sample.pdf");
  await expect(dialog.getByRole("combobox", { name: /kayıtlı kaynak|saved source/i })).toHaveValue(/^src_/);
  await expect(dialog.getByRole("button", { name: /^(analiz et|analyze)$/i })).toBeEnabled();
});

test("an incomplete response preserves completed sections as a draft", async ({ page }) => {
  const { workspaceId, sourceId } = await seedGuidedStudyWorkspace(page);
  await installAiMocks(page, { chat: { textChunks: [JSON.stringify(BRIEF).slice(0, -1)] } });
  await openGenerator(page, workspaceId, sourceId);
  // The list behind the dialog also shows the title and a "draft" filter option.
  await page.waitForURL(/\/analysis\/[^/?]+/);
  await expect(page.getByRole("heading", { name: BRIEF.sections[0]!.title, exact: true })).toBeVisible();
  await expect(page.getByText(/^(taslak|draft)$/i)).toBeVisible();
  await expect(page.getByRole("button", { name: /pdf/i })).toBeEnabled();
  await page.reload();
  await expect(page.getByRole("heading", { name: BRIEF.sections[0]!.title, exact: true })).toBeVisible();
});

test("an analysis opens only within its own workspace", async ({ page }) => {
  const { workspaceId, sourceId } = await seedGuidedStudyWorkspace(page);
  await page.evaluate(async ({ workspaceId, sourceId }) => {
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
        const tx = db.transaction(["articleAnalyses", "workspaces"], "readwrite");
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.objectStore("workspaces").put({
          id: "ws_other", name: "Other workspace", color: "#3946A8", initials: "OW", archivedAt: null, createdAt: now, updatedAt: now,
        });
        tx.objectStore("articleAnalyses").put({
          id: "ana_scoped", workspaceId, sourceId, title: "Private workspace analysis",
          targetLang: "en", status: "error", modelSnapshot: { extract: "x", synthesize: "x", critique: "x" },
          usage: { inputTokens: 0, outputTokens: 0 }, createdAt: now, updatedAt: now,
        });
      });
    } finally {
      db.close();
    }
  }, { workspaceId, sourceId });
  await page.goto("/w/ws_other/analysis/ana_scoped");
  await expect(page.getByText(/analiz bulunamadı|analysis not found/i)).toBeVisible({ timeout: 5_000 });
  await expect(page.getByRole("heading", { name: "Private workspace analysis" })).toHaveCount(0);
});
