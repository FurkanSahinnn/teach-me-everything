import { expect, test, type Page } from "@playwright/test";
import { seedUnlockedVault } from "./helpers/seed-state";

async function seedTwoWorkspaces(page: Page): Promise<void> {
  const { workspaceId } = await seedUnlockedVault(page);
  await page.evaluate(async (workspaceId) => {
    const name = (await indexedDB.databases()).find((entry) => entry.name)?.name;
    if (!name) throw new Error("Workspace database is unavailable");
    const request = indexedDB.open(name);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const now = Date.now();
    const date = { createdAt: now - 60_000, updatedAt: now - 60_000 };
    const card = {
      answer: "An example answer", tags: [], ease: 2.5, interval: 2, repetitions: 1,
      dueAt: now - 1_000, lastReviewedAt: now - 120_000, lastRating: "good",
      reviewCount: 1, successCount: 1, againCount: 0, leech: false, lapses: 0, ...date,
    };
    const tx = db.transaction(["workspaces", "flashcards"], "readwrite");
    const settled = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    tx.objectStore("workspaces").put({ id: "today-second", name: "Second Workspace", color: "#0F6E68", initials: "SW", archivedAt: null, ...date });
    tx.objectStore("flashcards").put({ ...card, id: "today-first-card", workspaceId, question: "First workspace prompt" });
    tx.objectStore("flashcards").put({ ...card, id: "today-second-card", workspaceId: "today-second", question: "Second workspace prompt" });
    await settled;
    db.close();
  }, workspaceId);
}

test("one session reviews the cards of every workspace from the dashboard", async ({ page }) => {
  await seedTwoWorkspaces(page);
  await page.goto("/dashboard");
  await page.getByRole("link", { name: /^(Bugün başla|Start today) · 2 / }).click();
  await expect(page).toHaveURL(/\/today/);
  await page.getByRole("button", { name: /^(Bugün başla|Start today)$/ }).click();
  for (const position of ["1 / 2", "2 / 2"]) {
    await expect(page.getByText(position)).toBeVisible();
    await expect(page.getByTestId("card-workspace")).toBeVisible();
    await page.getByRole("button", { name: /cevabı göster|show answer/i }).click();
    await page.getByRole("button", { name: /^(İyi|Good)(?: |$)/ }).click();
  }
  await expect(page.getByRole("heading", { name: /oturum tamamlandı|session complete/i })).toBeVisible();
  await page.getByRole("button", { name: /bugüne dön|back to today/i }).click();
  await expect(page.getByRole("heading", { name: /bugünlük tamam|all done for today/i })).toBeVisible();
});
