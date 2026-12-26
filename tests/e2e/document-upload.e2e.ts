import { expect, test } from "@playwright/test";
import { sampleEpub, samplePptx } from "../../src/lib/ingest/document-fixtures.test-helpers";
import { installAiMocks } from "./helpers/mock-ai-routes";
import { seedUnlockedVault } from "./helpers/seed-state";

const FILES = [
  {
    file: { name: "biyoloji.pptx", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", buffer: Buffer.from(samplePptx()) },
    title: "biyoloji",
    heading: "Hücre",
    text: "Çekirdek",
  },
  {
    file: { name: "kitap.epub", mimeType: "application/epub+zip", buffer: Buffer.from(sampleEpub()) },
    title: "Işığın Öyküsü",
    heading: "Giriş",
    text: "Işık hem dalga hem parçacıktır.",
  },
];

for (const { file, title, heading, text } of FILES) {
  test(`reads ${file.name} on the device and opens it in the reader`, async ({ page }) => {
    test.setTimeout(120_000);
    await installAiMocks(page);
    const { workspaceId } = await seedUnlockedVault(page);
    await page.goto(`/w/${workspaceId}`);
    await page.waitForLoadState("networkidle");
    await page.locator('input[type="file"]').first().setInputFiles(file);

    const dialog = page.getByRole("dialog");
    await dialog.getByRole("link", { name: /^(oku|read)/i }).click({ timeout: 90_000 });
    await expect(page).toHaveURL(/\/read\//);
    await expect(page.getByRole("heading", { name: title }).first()).toBeVisible();
    const article = page.locator("[data-reader-chunk]").first();
    await expect(article.getByRole("heading", { name: heading }).first()).toBeVisible();
    await expect(article.getByText(text)).toBeVisible();
  });
}
