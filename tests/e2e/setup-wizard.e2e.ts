import { test, expect, type Page } from "@playwright/test";

import { seedUnlockedVault } from "./helpers/seed-state";

// Only test credentials from isolated browser contexts are read here.
async function readKey(page: Page, provider: string) {
  return page.evaluate((id) => new Promise<string | null>((resolve, reject) => {
    const request = indexedDB.open("tme");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const key = db.transaction("apiKeys").objectStore("apiKeys").get(id);
      key.onsuccess = () => resolve(key.result?.plaintext ?? null);
      key.onerror = () => reject(key.error);
      db.close();
    };
  }), provider);
}

test.describe("setup wizard", () => {
  test("step 1 (welcome) loads at /setup", async ({ page }) => {
    const response = await page.goto("/setup");
    expect(response?.status() ?? 0).toBeLessThan(500);
    await page.waitForLoadState("networkidle");
    // The wizard is the visible content on /setup — body should not be
    // empty and we should see at least one navigable element (next button).
    const buttonCount = await page.locator("button, a[role='button']").count();
    expect(buttonCount).toBeGreaterThan(0);
  });

  test("can skip without entering a key", async ({ page }) => {
    await page.goto("/setup/2", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Şimdilik geç" }).click();
    await expect(page).toHaveURL(/\/setup\/3$/);
    expect(await page.evaluate(() => localStorage.getItem("tme:setup-complete"))).toBeNull();
  });

  test("clearing a manual replacement and choosing Ollama preserves other keys", async ({ page }) => {
    await seedUnlockedVault(page);
    const before = await readKey(page, "openai");
    expect(before).toBeTruthy();
    await page.goto("/setup/2", { waitUntil: "networkidle" });
    await page.getByText("Anahtarları elle gir", { exact: true }).click();
    const input = page.locator("#setup-key-openai");
    await expect(input).toHaveValue("");
    await input.fill("temporary-draft");
    await expect(page.getByRole("radio", { name: /Ollama/ })).toBeDisabled();
    await input.clear();
    await page.getByText("Anahtarları elle gir", { exact: true }).click();
    await page.getByRole("radio", { name: /Ollama/ }).click();
    await page.getByRole("button", { name: /ve devam et/ }).click();
    await expect(page).toHaveURL(/\/setup\/3$/);
    expect(await readKey(page, "openai")).toBe(before);
  });

  test("rejects a bad key without overwriting credentials or models and allows retry", async ({ page }) => {
    await seedUnlockedVault(page, {
      extraApiKeys: [{ provider: "groq", plaintext: "old-groq-key" }],
    });
    const attempts: unknown[] = [];
    await page.route("**/api/ai/test", (route) => {
      attempts.push(route.request().postDataJSON());
      return route.fulfill({
        json: attempts.length === 1 ? { ok: false, status: 401 } : { ok: true },
      });
    });
    await page.goto("/setup/2", { waitUntil: "networkidle" });
    const bindings = () => page.evaluate(() =>
      JSON.parse(localStorage.getItem("tme:prefs") ?? "{}").state?.modelBindings,
    );
    const before = await bindings();
    await page.getByRole("radio", { name: /Groq/ }).click();
    const input = page.locator("#quickstart-key");
    await input.fill("invalid-test-key");
    const apply = page.getByRole("button", { name: "Bağla ve devam et" });
    await expect(page.getByRole("button", { name: /^(Devam|Şimdilik geç)$/ })).toHaveCount(0);
    await apply.click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Groq");
    await expect(page).toHaveURL(/\/setup\/2$/);
    await expect(input).toHaveValue("invalid-test-key");
    expect(await readKey(page, "groq")).toBe("old-groq-key");
    expect(await bindings()).toEqual(before);
    await input.fill("valid-test-key");
    await apply.click();
    await expect(page).toHaveURL(/\/setup\/3$/);
    expect(attempts).toEqual([
      { provider: "groq", key: "invalid-test-key" },
      { provider: "groq", key: "valid-test-key" },
    ]);
    expect(await readKey(page, "groq")).toBe("valid-test-key");
    expect((await bindings()).chat).toContain("groq");
  });

  test("an offline check of a saved key does not apply a preset or expose the key", async ({ page }) => {
    await seedUnlockedVault(page, {
      extraApiKeys: [{ provider: "groq", plaintext: "saved-test-key" }],
    });
    const probes: unknown[] = [];
    await page.route("**/api/ai/test", (route) => {
      probes.push(route.request().postDataJSON());
      return route.abort("internetdisconnected");
    });
    await page.goto("/setup/2", { waitUntil: "networkidle" });
    await page.getByRole("radio", { name: /Groq/ }).click();
    await expect(page.locator("#quickstart-key")).toHaveValue("");
    await page.getByRole("button", { name: "Bağla ve devam et" }).click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Groq doğrulanamadı");
    await expect(page).toHaveURL(/\/setup\/2$/);
    await expect(page.getByText("saved-test-key")).toHaveCount(0);
    expect(probes).toEqual([{ provider: "groq", key: "saved-test-key" }]);
    expect(await readKey(page, "groq")).toBe("saved-test-key");
  });

  test("stored Claude Code access is never submitted as an Anthropic API key", async ({ page }) => {
    await seedUnlockedVault(page, {
      extraApiKeys: [{ provider: "claude-code-oauth", plaintext: "oauth-placeholder" }],
    });
    let probes = 0;
    await page.route("**/api/ai/test", (route) => {
      probes++;
      return route.abort();
    });
    await page.goto("/setup/2", { waitUntil: "networkidle" });
    await page.getByRole("radio", { name: /Anthropic/ }).click();
    await expect(page.getByText(/Claude Code erişimi ilk sohbette/)).toBeVisible();
    await page.getByRole("button", { name: "Ayarla ve devam et" }).click();
    await expect(page).toHaveURL(/\/setup\/3$/);
    expect(probes).toBe(0);
    expect(await readKey(page, "claude-code-oauth")).toBe("oauth-placeholder");
    expect(await readKey(page, "anthropic")).not.toBe("oauth-placeholder");
  });

  test("manual keys are all checked before any of them are saved", async ({ page }) => {
    await page.route("**/api/ai/test", (route) => route.fulfill({
      json: { ok: route.request().postDataJSON().key !== "invalid-test-key" },
    }));
    await page.goto("/setup/2", { waitUntil: "networkidle" });
    await page.getByText("Anahtarları elle gir", { exact: true }).click();
    await page.locator("#setup-key-openai").fill("valid-test-key");
    await page.locator("#setup-key-firecrawl").fill("invalid-test-key");
    const save = page.getByRole("button", { name: "Kaydet ve devam et" });
    await save.click();
    await expect(page.getByRole("main").getByRole("alert")).toContainText("Firecrawl");
    expect(await readKey(page, "openai")).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem("tme:setup-complete"))).toBeNull();
    await page.locator("#setup-key-firecrawl").clear();
    await save.click();
    await expect(page).toHaveURL(/\/setup\/3$/);
    expect(await readKey(page, "openai")).toBe("valid-test-key");
    expect(await readKey(page, "firecrawl")).toBeNull();
  });

  test("step 2 surfaces the quick-start preset chooser (5 tiles)", async ({
    page,
  }) => {
    await page.goto("/setup/2");
    await page.waitForLoadState("networkidle");
    // PresetChooser renders a radiogroup with one role=radio per quick-start
    // preset (currently 5: Gemini / Ollama / Groq / Anthropic / OpenRouter).
    // The radiogroup is *inside* the wizard's "Hızlı başlangıç" card so it
    // doesn't collide with the manual provider rows below.
    const group = page.getByRole("radiogroup").first();
    await expect(group).toBeVisible();
    const tiles = group.getByRole("radio");
    await expect(tiles).toHaveCount(5);
  });

  test("adds the advertised sample only when requested", async ({ page }) => {
    await page.goto("/setup/3", { waitUntil: "networkidle" });
    await page.getByRole("switch").click();
    const next = page.getByRole("button", { name: "Devam", exact: true });
    await next.click();
    await expect(page).toHaveURL(/\/setup\/4$/);
    const browse = page.locator('main a[href="/workspaces"]');
    await browse.click();
    await expect(page).toHaveURL(/\/workspaces$/);
    await page.waitForLoadState("networkidle");
    await expect(page.getByText("Kuantum Alan Teorisi")).toHaveCount(0);
    await page.goto("/setup/3", { waitUntil: "networkidle" });
    await next.click();
    await expect(page).toHaveURL(/\/setup\/4$/);
    await browse.click();
    await expect(page).toHaveURL(/\/workspaces$/);
    await page.getByText("Kuantum Alan Teorisi", { exact: true }).first().click();
    await expect(page.getByText("Bugün 5 kart")).toBeVisible();
    await page.getByText("Alanlardan fotonlara", { exact: true }).first().click();
    await expect(page).toHaveURL(/\/read\//);
    await expect(page.getByText(/Vakum, alanların/).first()).toBeVisible();
  });

  test("step 4 (done) is reachable and offers entry actions", async ({
    page,
  }) => {
    const response = await page.goto("/setup/4");
    expect(response?.status() ?? 0).toBeLessThan(500);
    await page.waitForLoadState("networkidle");
    // DoneStep promises 3 quick-actions; a button or link count >= 2 is a
    // reasonable lower bound (covers the case where one action degrades to
    // disabled state when prereqs are missing).
    const ctaCount = await page
      .locator("a[href], button")
      .filter({ hasText: /.+/ })
      .count();
    expect(ctaCount).toBeGreaterThanOrEqual(2);
  });

  test("a keyless provider is configured in one click and moves on to examples", async ({
    page,
  }) => {
    await page.goto("/setup/2");
    await page.waitForLoadState("networkidle");
    const connect = page.getByRole("button", {
      name: /Ayarla ve devam et|Set up and continue/,
    });
    // The action only appears once a provider is chosen.
    await expect(connect).toHaveCount(0);
    await page.getByRole("radio", { name: /Ollama/ }).click();
    await connect.click();
    await expect(page).toHaveURL(/\/setup\/3$/);
    expect(
      await page.evaluate(() => localStorage.getItem("tme:setup-complete")),
    ).not.toBeNull();
  });

  test("finishing the wizard lands on the dashboard", async ({ page }) => {
    await page.goto("/setup/4");
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("button", { name: /Kontrol paneline git|Open dashboard/ })
      .click();
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});
