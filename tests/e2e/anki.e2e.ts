import { expect, test } from "@playwright/test";
import { seedUnlockedVault } from "./helpers/seed-state";

const DECK = [
  "#separator:tab",
  "#html:true",
  "#deck column:1",
  "Biyoloji::Hücre\t<b>Mitokondri</b> ne yapar?\tATP üretir",
  "Biyoloji::Hücre\t{{c1::Ribozom}} protein sentezler\t",
].join("\n");

test("cards come in from Anki once and go back out as a package", async ({ page }) => {
  const { workspaceId } = await seedUnlockedVault(page);
  await page.goto(`/w/${workspaceId}/cards`);
  const file = { name: "biyoloji.txt", mimeType: "text/plain", buffer: Buffer.from(DECK) };

  const open = () => page.getByRole("button", { name: /anki['’]den al|import from anki/i }).first().click();
  await open();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(/anki dosyası|anki file/i).setInputFiles(file);
  await expect(dialog.getByRole("checkbox", { name: /Biyoloji \/ Hücre/ })).toBeChecked();
  await dialog.getByRole("button", { name: /^(2 kartı al|import 2 cards)$/i }).click();
  await expect(dialog.getByText(/^(2 kart alındı|2 cards imported)$/i)).toBeVisible();
  await dialog.getByRole("button", { name: /^(bitti|done)$/i }).click();
  await expect(page.getByText("ATP üretir")).toBeVisible();

  // The same file again adds nothing.
  await open();
  await dialog.getByLabel(/anki dosyası|anki file/i).setInputFiles(file);
  await dialog.getByRole("button", { name: /^(2 kartı al|import 2 cards)$/i }).click();
  await expect(dialog.getByText(/^(0 kart alındı|0 cards imported)$/i)).toBeVisible();
  await dialog.getByRole("button", { name: /^(bitti|done)$/i }).click();

  await page.getByRole("button", { name: /anki['’]ye aktar|export to anki/i }).click();
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: /^(2 kartı aktar|export 2 cards)$/i }).click();
  expect((await download).suggestedFilename()).toMatch(/\.apkg$/);
});
