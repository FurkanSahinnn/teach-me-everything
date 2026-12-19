import { expect, test } from "@playwright/test";
import { seedUnlockedVault } from "./helpers/seed-state";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("tme:setup-complete", "1"));
});

test("settings search, daily limits and appearance persist across reloads", async ({ page }) => {
  await page.goto("/settings", { waitUntil: "networkidle" });
  const search = page.getByRole("searchbox", { name: "Ayarlarda ara" });
  await search.fill("gunluk kart");
  await search.press("Enter");
  await expect(page).toHaveURL(/settings\/learning/);
  const limit = page.getByLabel("Günlük yeni kart", { exact: true });
  await limit.fill("8");
  await limit.press("Enter");
  await page.reload({ waitUntil: "networkidle" });
  await expect(limit).toHaveValue("8");
  await limit.fill("");
  await limit.pressSequentially("999");
  await expect(limit).toHaveAttribute("aria-invalid", "true");
  await limit.blur();
  await expect(limit).toHaveValue("8");
  await page.getByRole("button", { name: "Varsayılana dön" }).click();
  await expect(limit).toHaveValue("20");

  await page.getByRole("link", { name: "Görünüm" }).click();
  await page.getByText("Sepya", { exact: true }).click();
  await page.getByRole("radio", { name: "Sans-serif" }).click();
  await page.getByRole("radio", { name: "Ferah" }).click();
  await page.reload({ waitUntil: "networkidle" });
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-theme", "sepia");
  await expect(root).toHaveAttribute("data-heading-font", "sans");
  await expect(root).toHaveAttribute("data-density", "comfy");
  await page.emulateMedia({ colorScheme: "light" });
  await page.getByRole("switch", { name: "Sistem temasını izle" }).click();
  await expect(root).toHaveAttribute("data-theme", "white");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveAttribute("data-theme", "dark");
});

test("task models can be changed and undone, and Add key opens the selected provider", async ({ page }) => {
  await page.goto("/settings/models", { waitUntil: "networkidle" });
  const cards = page.getByRole("button", { name: "Kart üretimi için model seç" });
  await cards.click();
  const custom = page.getByRole("textbox", { name: "Özel model ID" });
  await custom.fill("test-cards-only");
  await custom.press("Enter");
  await expect(cards).toContainText("test-cards-only");
  await page.getByRole("button", { name: "Geri al" }).click();
  await expect(cards).not.toContainText("test-cards-only");
  await page.getByRole("button", { name: "Eleştiri için model seç" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^OpenAI\b/ }).first().click();
  await page.getByRole("button", { name: "Anahtar ekle" }).click();
  await expect(page.getByRole("heading", { name: /^OpenAI/ })).toBeVisible();
  await page.getByRole("searchbox", { name: "Sağlayıcı ara" }).fill("ollama");
  await page.getByRole("button", { name: /^Ollama/ }).click();
  await expect(page.getByRole("heading", { name: /^Ollama/ })).toBeVisible();
});

test("mobile navigation, quick note and global search work together", async ({ page }) => {
  const { workspaceId } = await seedUnlockedVault(page);
  // The fixture writes via native IndexedDB, outside Dexie live query notifications.
  await page.reload({ waitUntil: "networkidle" });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Hızlı not" }).click();
  await page.getByRole("textbox", { name: "Not içeriği" }).fill("# Serendipity\n\nNotes on discovery");
  await page.getByRole("button", { name: "Notu kaydet" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("navigation", { name: "Hızlı erişim" }).getByRole("button", { name: "Ara" }).click();
  await page.getByRole("combobox").fill("Serendipity");
  await page.getByRole("option", { name: /Serendipity/ }).first().click();
  await expect(page).toHaveURL(new RegExp(workspaceId + "/notes"));
  await page.getByRole("link", { name: "Ayarlar" }).click();
  await expect(page.getByRole("heading", { name: "Genel" })).toBeVisible();
  await page.getByRole("button", { name: "Menüyü aç" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Sağlayıcılar" }).click();
  await page.getByRole("combobox", { name: "Sağlayıcı seç" }).selectOption("openai");
  await expect(page.getByRole("heading", { name: /^OpenAI/ })).toBeVisible();
  expect(await page.locator("main").first().evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.getByRole("button", { name: "Menüyü aç" }).click();
  await page.getByRole("link", { name: "Uygulamaya dön" }).click();
  await expect(page).toHaveURL(new RegExp(workspaceId + "/notes"));
});

test("all workspace sidebar tools open from Overview and survive reload", async ({ page }) => {
  test.setTimeout(90_000);
  const { workspaceId } = await seedUnlockedVault(page);
  const root = `/w/${workspaceId}`;
  await page.goto(root, { waitUntil: "networkidle" });
  const nav = page.getByRole("navigation", { name: "Ana menü" });
  for (const tool of ["chat", "notes", "cards", "quiz", "map", "audio", "research", "roadmap", "analysis"]) {
    const path = `${root}/${tool}`;
    const link = nav.locator(`a[href="${path}"]`);
    await link.click();
    await expect(page).toHaveURL(path);
    await expect(link).toHaveAttribute("aria-current", "page");
    const response = await page.reload({ waitUntil: "networkidle" });
    expect(response?.status(), path).toBe(200);
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { name: "Sayfa bulunamadı" })).toHaveCount(0);
  }
  const overview = nav.locator(`a[href="${root}"]`);
  await overview.click();
  await expect(overview).toHaveAttribute("aria-current", "page");
});

test("workspace navigation marks only the current tool and keeps a fast path to create another workspace", async ({ page }) => {
  const { workspaceId } = await seedUnlockedVault(page);
  await page.goto(`/w/${workspaceId}/cards`);
  const nav = page.getByRole("navigation", { name: "Ana menü" });
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await expect(nav.locator('[aria-current="page"]')).toHaveAttribute("href", `/w/${workspaceId}/cards`);
  await nav.getByRole("link", { name: "Yeni çalışma alanı" }).click();
  const modal = page.getByRole("dialog", { name: "Yeni çalışma alanı" });
  await expect(modal).toBeVisible();
  await modal.getByRole("button", { name: "İptal" }).click();
  await nav.getByRole("link", { name: "Yeni çalışma alanı" }).click();
  await expect(modal).toBeVisible();
});

test("search priorities, keys and comma-separated filters stay in sync", async ({ page }) => {
  await page.goto("/settings/research", { waitUntil: "networkidle" });
  await page.getByTestId("search-providers-add").click();
  await page.getByRole("button", { name: /^Exa/i }).click();
  const row = page.locator('[data-provider-id="exa-search"]');
  await expect(row.getByRole("switch")).toBeDisabled();
  const key = page.getByLabel("Exa", { exact: true });
  await key.fill("mock-exa-local");
  await key.press("Enter");
  await expect(row.getByRole("switch")).toBeEnabled();
  await row.getByRole("button", { name: /Yukarı taşı/ }).click();
  const allowed = page.locator("#ws-allowed");
  await allowed.pressSequentially("arxiv.org,doi.org");
  await allowed.blur();
  await page.reload({ waitUntil: "networkidle" });
  await expect(page.getByTestId("search-provider-row").first()).toHaveAttribute("data-provider-id", "exa-search");
  await expect(allowed).toHaveValue("arxiv.org, doi.org");
  await expect(key).toHaveValue("mock-exa-local");
  await page.getByRole("button", { name: "Exa · Sil" }).click();
  await page.getByRole("button", { name: "Sil", exact: true }).click();
  await expect(row.getByRole("switch")).toBeDisabled();
  await expect(key).toHaveValue("");
});

test("turning off audio hides creation and keeps a way back to the setting", async ({ page }) => {
  const { workspaceId } = await seedUnlockedVault(page);
  await page.goto("/settings/audio", { waitUntil: "networkidle" });
  const feature = page.getByRole("switch", { name: "Ses özeti üretimi" });
  await expect(feature).toBeChecked();
  await feature.click();
  await page.goto(`/w/${workspaceId}/audio`, { waitUntil: "networkidle" });
  const nav = page.getByRole("navigation", { name: "Ana menü" });
  await expect(nav.getByRole("link", { name: "Ses Özeti" })).toHaveCount(0);
  await page.getByRole("link", { name: "Ses ayarlarına git" }).click();
  await expect(feature).not.toBeChecked();
  await feature.click();
  await page.getByRole("link", { name: "Uygulamaya dön" }).click();
  await expect(nav.getByRole("link", { name: "Ses Özeti" })).toHaveAttribute("aria-current", "page");
});
