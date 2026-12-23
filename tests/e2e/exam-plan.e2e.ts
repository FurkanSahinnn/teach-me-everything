import { expect, test } from "@playwright/test";
import { seedUnlockedVault } from "./helpers/seed-state";

function dateIn(days: number): string {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

test("an exam date set on a workspace shows a daily plan on the overview and on today", async ({ page }) => {
  const { workspaceId } = await seedUnlockedVault(page);

  await page.goto(`/w/${workspaceId}`);
  await page.getByRole("button", { name: /^(Sınav tarihi ekle|Add exam date)$/ }).click();
  await page.getByLabel(/^(Sınav tarihi \(isteğe bağlı\)|Exam date \(optional\))$/).fill(dateIn(10));
  await page.getByRole("button", { name: /^(Kaydet|Save)$/ }).click();

  await expect(page.getByRole("heading", { name: /^(Sınav planı|Exam plan)$/ })).toBeVisible();
  await expect(page.getByText(/^(Sınava 10 gün|10 days left)$/)).toBeVisible();
  await page.getByText(/^(Gün gün plan|Day by day)$/).click();
  await expect(page.getByText(/^(Sınav günü|Exam day)$/)).toBeVisible();

  await page.goto("/today");
  const exams = page.getByRole("region", { name: /^(Sınavların|Your exams)$/ });
  await expect(exams.getByText(/^(Sınava 10 gün|10 days left)$/)).toBeVisible();
  await exams.getByRole("link", { name: /^(Planı gör|See the plan)$/ }).click();
  await expect(page.getByText(/^(Sınav günü|Exam day)$/)).toBeVisible();
});
