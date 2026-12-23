import { test, expect } from "@playwright/test";
import { seedGuidedStudyWorkspace } from "./helpers/seed-state";

// Managing a study plan, without AI: quick plan → edit the draft → work through
// lessons → progress → delete. The AI plan, lesson writing, editing, journal and
// PDF are covered by guided-study.e2e.ts.
test.describe("study plan", () => {
  test("edits a quick plan, tracks progress and deletes it", async ({ page }) => {
    test.setTimeout(120_000);
    const seed = await seedGuidedStudyWorkspace(page);
    const dialog = page.getByRole("dialog");

    await page.goto(`/w/${seed.workspaceId}/study`);
    await page.getByRole("button", { name: /ders planı oluştur|create a study plan/i }).click();
    const quick = dialog.getByRole("button", { name: /hızlı plan|quick plan/i });
    await expect(quick).toBeEnabled({ timeout: 10_000 });
    await quick.click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    // Draft: rename, remove, reorder. The seed has one lesson per section.
    const names = page.getByRole("textbox", { name: /dersin adı|name of lesson/i });
    await expect(names).toHaveCount(3);
    await names.first().fill("Duality");
    await names.first().press("Enter");
    await page.getByRole("button", { name: /“Section 3” dersini çıkar|remove “Section 3”/i }).click();
    await dialog.getByRole("button", { name: /^(çıkar|remove)$/i }).click();
    await expect(names).toHaveCount(2);
    await page.getByRole("button", { name: /“Duality” dersini aşağı taşı|move “Duality” down/i }).click();
    await expect(names.first()).toHaveValue("Section 2");
    await page.getByRole("button", { name: /planı kullan|use this plan/i }).click();

    // Work through both lessons from the lesson page.
    await page.getByRole("button", { name: /(sıradaki ders|next lesson): section 2/i }).click();
    await page.waitForURL(/\/study\/les_[^/?]+/, { timeout: 15_000 });
    await page.getByRole("button", { name: /bitti olarak işaretle|mark done/i }).click();
    await page.getByRole("button", { name: /(sonraki ders|next lesson): duality/i }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Duality" })).toBeVisible();
    // Only the lesson page's way back carries the plan id.
    await page.locator(`a[href*="/study?plan="]`).click();

    await expect(page.getByText(/2 dersten 1 tanesi bitti|1 of 2 lessons done/i)).toBeVisible();
    await page
      .getByRole("button", { name: /“Section 2” dersini bitmedi yap|mark “Section 2” as not done/i })
      .click();
    await expect(page.getByText(/2 dersten 0 tanesi bitti|0 of 2 lessons done/i)).toBeVisible();

    // Delete: both lessons were only opened, so their outlines go too.
    await page.getByRole("button", { name: /planı sil|delete plan/i }).click();
    await expect(dialog).toContainText(/dokunulmamış 2|2 untouched/i);
    await dialog.getByRole("button", { name: /^(sil|delete)$/i }).click();
    await expect(page.getByText(/henüz ders planın yok|no study plan yet/i)).toBeVisible();
  });
});
