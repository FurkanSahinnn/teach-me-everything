import { test, expect } from "@playwright/test";
import { installAiMocks } from "./helpers/mock-ai-routes";
import { seedUnlockedVault } from "./helpers/seed-state";

const WORKSPACE_ID = "ws_rmp_e2e";
const ROADMAP_ID = "rmp_e2e_seed";
const ROADMAP_PATH = `/w/${WORKSPACE_ID}/roadmap/${ROADMAP_ID}`;

async function seedRoadmap(page: import("@playwright/test").Page): Promise<void> {
  await page.evaluate(
    async (args: { workspaceId: string; roadmapId: string }) => {
      // Wait for Dexie's open transaction. We poll because the singleton
      // `db = new TmeDb()` runs on first module import but the upgrade
      // transaction (v27/v28) can lag a frame behind first paint.
      let candidates = await indexedDB.databases();
      for (let i = 0; candidates.length === 0 && i < 50; i += 1) {
        await new Promise((r) => setTimeout(r, 100));
        candidates = await indexedDB.databases();
      }
      const handle = candidates.find(
        (d) => typeof d.name === "string" && d.name.length > 0,
      );
      if (!handle || typeof handle.name !== "string") {
        throw new Error("seedRoadmap: IndexedDB never opened");
      }
      const open = indexedDB.open(handle.name);
      const idb: IDBDatabase = await new Promise((resolve, reject) => {
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        const now = Date.now();
        await new Promise<void>((resolve, reject) => {
          const tx = idb.transaction(
            ["workspaces", "roadmaps", "roadmapNodes", "roadmapEdges"],
            "readwrite",
          );
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
          tx.objectStore("workspaces").put({
            id: args.workspaceId,
            name: "Roadmap E2E",
            color: "#6B3A5E",
            initials: "RE",
            createdAt: now,
            updatedAt: now,
            archivedAt: null,
          });
          tx.objectStore("roadmaps").put({
            id: args.roadmapId,
            workspaceId: args.workspaceId,
            title: "Backprop temelleri",
            topic: "Neural network backpropagation",
            timeframe: "weekly",
            level: "beginner",
            usedSources: false,
            model: "claude-sonnet-4-6",
            createdAt: now,
            updatedAt: now,
          });
          // Two root nodes + a directed edge between them.
          const nodes = [
            {
              id: "rmn_a",
              roadmapId: args.roadmapId,
              parentId: null,
              depth: 0,
              title: "Gradient",
              description: "Türevin yön bilgisi.",
              status: "todo",
              createdAt: now,
              updatedAt: now,
            },
            {
              id: "rmn_b",
              roadmapId: args.roadmapId,
              parentId: null,
              depth: 0,
              title: "Chain rule",
              description: "Bileşik fonksiyon türevi.",
              status: "todo",
              createdAt: now - 1,
              updatedAt: now - 1,
            },
          ];
          for (const n of nodes) tx.objectStore("roadmapNodes").put(n);
          tx.objectStore("roadmapEdges").put({
            id: "rme_a_b",
            roadmapId: args.roadmapId,
            fromNodeId: "rmn_a",
            toNodeId: "rmn_b",
            createdAt: now,
          });
        });
      } finally {
        idb.close();
      }
    },
    { workspaceId: WORKSPACE_ID, roadmapId: ROADMAP_ID },
  );
}

test.describe("Roadmap study flow", () => {
  test("suggests steps in prerequisite order and supports keyboard selection on the map", async ({
    page,
  }) => {
    test.setTimeout(60_000);

    await seedUnlockedVault(page);
    await seedRoadmap(page);

    // List page card.
    await page.goto(`/w/${WORKSPACE_ID}/roadmap`);
    await page.waitForLoadState("networkidle");
    const cardTitle = page.getByText("Backprop temelleri", { exact: false });
    await expect(cardTitle).toBeVisible({ timeout: 15_000 });

    await cardTitle.first().click();
    await expect(page).toHaveURL(
      new RegExp(`/w/${WORKSPACE_ID}/roadmap/${ROADMAP_ID}$`),
      { timeout: 10_000 },
    );

    const next = page.getByRole("button", { name: /sıradaki adım|next step/i });
    await expect(next).toContainText("Gradient");
    const rows = page.getByRole("region", { name: /çalışma planı|study plan/i }).getByRole("listitem");
    await expect(rows.first()).toContainText("Gradient");
    await page.getByRole("button", { name: /Chain rule.*(önkoşul bekliyor|prerequisite pending)/i }).click();
    const inspector = page.getByRole("complementary", { name: /adım ayrıntıları|step details/i });
    await expect(inspector.getByRole("heading", { name: "Chain rule" })).toBeVisible();
    await inspector.getByRole("button", { name: "Gradient", exact: true }).click();
    await inspector.getByRole("switch").click();
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "1");
    await expect(next).toContainText("Chain rule");

    await page.getByRole("button", { name: /^(harita|map)$/i }).click();
    const graph = page.getByRole("group", { name: /roadmap grafiği|roadmap graph/i });
    const fitted = (await graph.getAttribute("viewBox")) ?? "";
    await page.getByRole("button", { name: /yakınlaştır|zoom in/i }).click();
    await expect(graph).not.toHaveAttribute("viewBox", fitted);
    await page.getByRole("button", { name: /^(sığdır|fit)$/i }).click();
    await expect(graph).toHaveAttribute("viewBox", fitted);
    const chainRule = graph.getByRole("button", { name: "Chain rule", exact: true });
    await chainRule.focus();
    await page.keyboard.press("Enter");
    await expect(inspector.getByRole("heading", { name: "Chain rule" })).toBeVisible();
    await inspector.getByRole("switch").click();
    await expect(page.getByRole("progressbar")).toHaveAttribute("value", "2");
    await expect(next).toHaveCount(0);
  });
});

test("opens the linked note and preserves completion after a reload", async ({ page }) => {
  await seedUnlockedVault(page);
  await seedRoadmap(page);
  await page.goto(ROADMAP_PATH);
  const gradient = page.getByRole("button", { name: /^Gradient (?:başlamaya hazır|ready to start|tamamlandı|completed)$/i });
  await gradient.click();
  await page.getByRole("switch", { name: /tamamlandı|completed/i }).click();
  await page.reload();
  await gradient.click();
  await expect(page.getByRole("switch", { name: /tamamlandı|completed/i })).toBeChecked();
  await page.getByRole("button", { name: /bu konuyu çalış|study this/i }).click();
  await expect(page).toHaveURL(/\/notes\?id=note_/);
  const noteUrl = page.url();

  await page.goto(ROADMAP_PATH);
  await gradient.click();
  await page.getByRole("button", { name: /notu aç|open note/i }).click();
  await expect(page).toHaveURL(noteUrl);
});

test("creates a roadmap through the wizard and expands a step with the configured OAuth credential", async ({ page }) => {
  const { workspaceId } = await seedUnlockedVault(page, {
    extraApiKeys: [{ provider: "claude-code-oauth", plaintext: "sk-ant-oat01-e2e-mock" }],
  });
  await page.evaluate(() => {
    const prefs = JSON.parse(localStorage.getItem("tme:prefs") ?? '{"state":{},"version":26}');
    prefs.state.preferredAnthropicAuth = "oauth";
    prefs.state.strictAnthropicAuth = true;
    localStorage.setItem("tme:prefs", JSON.stringify(prefs));
  });
  const children = [{ id: "c1", title: "Directional derivative", description: "Apply the gradient to one direction." }];
  const ai = await installAiMocks(page, {
    chat: { textChunks: [JSON.stringify({
      title: "Calculus essentials",
      nodes: [{ id: "n1", title: "Gradient", description: "Compute the gradient." }],
      edges: [],
    })] },
    chatResponders: [{
      label: "subtasks",
      match: ({ system }) => JSON.stringify(system).includes("Child ID"),
      textChunks: [JSON.stringify({ children, edges: [] })],
    }],
  });
  await page.goto(`/w/${workspaceId}/roadmap`);
  await page.getByRole("button", { name: /yeni (yol haritası|roadmap)|new roadmap/i }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox").first().fill("Differential calculus");
  await dialog.getByRole("button", { name: /^(İleri|Next)$/ }).click();
  await dialog.getByRole("button", { name: /^(İleri|Next)$/ }).click();
  await Promise.all([
    page.waitForRequest("**/api/ai/chat-oauth"),
    dialog.getByRole("button", { name: /(?:roadmap|yol haritası) oluştur|create roadmap/i }).click(),
  ]);
  await expect(page.getByRole("heading", { name: "Calculus essentials" })).toBeVisible();
  await page.getByRole("button", { name: /^(sıradaki adım|next step).*Gradient/i }).click();
  await Promise.all([
    page.waitForRequest("**/api/ai/chat-oauth"),
    page.getByRole("button", { name: /alt konuları üret|create subtasks/i }).click(),
  ]);
  await expect(page.getByRole("button", { name: /Directional derivative.*(önkoşul bekliyor|prerequisite pending)/i })).toBeVisible();
  expect(ai.responderHits("subtasks")).toBe(1);
  await page.getByRole("switch").click();
  const next = page.getByRole("button", { name: /^(sıradaki adım|next step).*Directional derivative/i });
  await next.click();
  const remove = page.getByRole("button", { name: /^(adımı sil|delete step)$/i });
  await remove.click();
  await page.getByRole("dialog").getByRole("button", { name: /^(İptal|Cancel)$/ }).click();
  await expect(next).toBeVisible();
  await remove.click();
  await page.getByRole("dialog").getByRole("button", { name: /^(adımı sil|delete step)$/i }).click();
  await expect(page.getByText(/tüm adımlar tamamlandı|all steps complete/i)).toBeVisible();
});

test("a generated deck opens directly and a successful review advances the roadmap", async ({ page }) => {
  await seedUnlockedVault(page);
  await seedRoadmap(page);
  await installAiMocks(page, {
    chat: { textChunks: [JSON.stringify({ cards: [{ question: "What is a gradient?", answer: "A vector of partial derivatives." }] })] },
  });
  await page.goto(ROADMAP_PATH);
  const next = page.getByRole("button", { name: /^(sıradaki adım|next step)/i });
  await next.click();
  await page.getByRole("button", { name: /flashcard üret|make flashcards/i }).click();
  await expect(page).toHaveURL(/\/cards\?deck=deck_/);
  const deckUrl = page.url();
  await expect(page.getByRole("button", { name: /what is a gradient/i })).toBeVisible();
  await page.getByRole("button", { name: /^(tekrarı başlat|start review): Gradient$/i }).click();
  await page.getByRole("button", { name: /cevabı göster|show answer/i }).click();
  await page.getByRole("button", { name: /^(İyi|Good)(?: |$)/ }).click();
  await expect(page.getByRole("heading", { name: /oturum tamamlandı|session complete/i })).toBeVisible();

  await page.goto(ROADMAP_PATH);
  await expect(next).toContainText("Chain rule");
  await page.getByRole("button", { name: /^Gradient (?:tamamlandı|completed)$/i }).click();
  const deckLink = page.getByRole("link", { name: /desteyi aç|open deck/i });
  expect(new URL((await deckLink.getAttribute("href")) ?? "", page.url()).href).toBe(deckUrl);
});
