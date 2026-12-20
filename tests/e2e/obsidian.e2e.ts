import { expect, test } from "@playwright/test";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { join } from "node:path";
import { seedUnlockedVault } from "./helpers/seed-state";

// In order, one worker. On a fresh `next dev`, the first request to each
// dynamic /w/[id] route makes the dev server read, edit and rewrite
// .next/dev/prerender-manifest.json without atomic writes
// (next-dev-server.js, getStaticPaths). These tests all open /w/<id>/notes
// first; in parallel one of them can read the half-written file and get a 500
// "Unexpected end of JSON input". Dev-server only: the app ships as a static export.
test.describe.configure({ mode: "default" });

function anthropicStream(text: string): string {
  const event = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
  return [
    event("message_start", { type: "message_start", message: { id: "vault-answer", type: "message", role: "assistant", model: "claude-sonnet-4-6", content: [], usage: { input_tokens: 0, output_tokens: 0 } } }),
    event("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } }),
    event("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } }),
    event("content_block_stop", { type: "content_block_stop", index: 0 }),
    event("message_delta", { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { input_tokens: 50, output_tokens: 30 } }),
    event("message_stop", { type: "message_stop" }),
  ].join("");
}

for (const locale of ["tr","en"]) {
  test("Obsidian preview, offline import, scoped search, links and undo · " + locale, async ({ page }, info) => {
    test.setTimeout(100000);
    page.setDefaultTimeout(12000);
    const root = info.outputPath("Kasa");
    await mkdir(join(root, "Fizik"), { recursive: true });
    await mkdir(join(root, "Kimya"), { recursive: true });
    const content = "[[Giriş]] [[Fizik/Giriş#Özet|Git]] ![[a.png]] ![External](https://example.org/private.png)";
    await writeFile(join(root, "Başla.md"), content);
    await writeFile(join(root, "Fizik", "Giriş.md"), "# Özet\n\nFoton enerjisi frekans ile artar.");
    await writeFile(join(root, "Kimya", "Giriş.md"), "Foton CHEMISTRY_PRIVATE");
    await writeFile(join(root,"a.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a1OcAAAAASUVORK5CYII=","base64"));
    const outside: string[] = [];
    await page.route("**/*", (route) => {
      const u = new URL(route.request().url());
      if (["localhost", "127.0.0.1"].includes(u.hostname) || u.protocol === "blob:") return route.continue();
      outside.push(u.host);
      return route.abort();
    });
    await page.addInitScript((locale) => {
      localStorage.setItem("tme:prefs", JSON.stringify({ state:{locale},version:26 }));
    },locale);
    const {workspaceId} = await seedUnlockedVault(page);
    await page.goto("/w/" + workspaceId + "/notes");
    const button = (name: RegExp) => page.getByRole("button", {name});
    await button(/Obsidian’dan içe aktar|Import from Obsidian/).click();
    await page.locator("input[webkitdirectory]").setInputFiles(root);
    await expect(page.locator("#obsidian-target")).toBeVisible();
    await page.locator("#obsidian-target").selectOption(workspaceId);
    await page.getByLabel("Kimya",{exact:true}).uncheck();
    await expect(page.locator("summary").filter({hasText:/uyarı|warning/})).toHaveCount(0);
    await page.getByLabel("Kimya",{exact:true}).check();
    await expect(page.locator("summary").filter({hasText:/uyarı|warning/})).toHaveCount(1);
    await page.screenshot({path:info.outputPath("preview.png")});
    await button(/^(İçe aktar|Import)$/).click();
    await button(/Notları aç|Open notes/).click();
    const reading = page.getByTestId("note-reading-view");
    await expect(reading).toBeVisible();
    const dialog = page.getByRole("dialog");
    // Vault-scoped workspace chat: only Fizik excerpts leave, after approval,
    // and the saved citation opens the paragraph, also after a reload.
    const chatBodies: string[] = [];
    await page.route("**/api/ai/chat", async (route) => {
      chatBodies.push(route.request().postData() ?? "");
      await route.fulfill({
        status: 200,
        headers: { "content-type": "text/event-stream; charset=utf-8" },
        body: anthropicStream("Foton enerjisi frekansla artar [§vault:1]."),
      });
    });
    await page.goto("/w/" + workspaceId + "/chat");
    const tools = button(/Sohbet araçları|Chat tools/);
    if (await tools.isVisible()) await tools.click();
    await page.getByRole("switch", {name:/Obsidian kasası|Obsidian vault/}).click();
    await page.getByLabel(/^(Kasa|Vault)$/).selectOption({label:"Kasa"});
    await page.getByLabel(/^(Klasör|Folder)$/).selectOption("Fizik");
    await expect(page.getByRole("region", {name:/Kasa alıntılarını onayla|Approve vault excerpts/})).toContainText("(1 ");
    await button(/Bu sohbet için izin ver|Allow for this chat/).click();
    await page.getByRole("textbox", {name:/^(Mesaj|Message)$/}).fill("Foton nedir?");
    await page.keyboard.press("Enter");
    const cite = button(/^1 · Giriş$/);
    await expect(cite).toBeVisible();
    expect(chatBodies).toHaveLength(1);
    expect(chatBodies[0]).toContain("Foton enerjisi frekans ile artar.");
    expect(chatBodies[0]).not.toContain("CHEMISTRY_PRIVATE");
    await page.screenshot({path:info.outputPath("vault-chat.png")});
    await page.reload();
    await cite.click();
    await expect(reading.locator("[data-vault-line='2']")).toHaveClass(/ring-accent/);
    await expect(page.getByTestId("backlinks-count")).toHaveText("1");
    await page.getByTestId("backlinks-panel").getByText("Başla",{exact:true}).click();
    await reading.getByText("Giriş",{exact:true}).click();
    await expect(dialog).toContainText("Kimya/Giriş.md");
    await dialog.getByText("Fizik/Giriş.md").click();
    await page.getByTestId("backlinks-panel").getByText("Başla",{exact:true}).click();
    await reading.getByText("a.png").click();
    await expect(dialog.locator("img")).toHaveJSProperty("naturalWidth",1);
    await page.keyboard.press("Escape");
    await reading.getByText("Git",{exact:true}).click();
    await expect(reading.locator("h1")).toHaveClass(/ring-accent/);
    await page.goto("/settings/data");
    await page.waitForLoadState("networkidle");
    await button(/Obsidian’dan içe aktar|Import from Obsidian/).click();
    await dialog.locator("summary").filter({hasText:"Kasa"}).click();
    await button(/Geri al|Undo import/).click();
    await button(/Kopyaları kaldır|Remove copies/).click();
    await expect(dialog).toContainText(/Geri alındı|Undone/);
    expect(await readFile(join(root, "Başla.md"), "utf8")).toBe(content);
    expect(outside).toEqual([]);
  });
}

test("study cards from one vault folder send only that folder and link back to the note line", async ({ page }, info) => {
  test.setTimeout(100000);
  page.setDefaultTimeout(12000);
  const root = info.outputPath("Kasa");
  await mkdir(join(root, "Fizik"), { recursive: true });
  await mkdir(join(root, "Kimya"), { recursive: true });
  await writeFile(join(root, "Fizik", "Giriş.md"), "---\ngizli: PROPS_PRIVATE\n---\n# Özet\n\nFoton enerjisi frekans ile artar.");
  await writeFile(join(root, "Kimya", "Giriş.md"), "Foton CHEMISTRY_PRIVATE");
  const outside: string[] = [];
  await page.route("**/*", (route) => {
    const u = new URL(route.request().url());
    if (["localhost", "127.0.0.1"].includes(u.hostname) || u.protocol === "blob:") return route.continue();
    outside.push(u.host);
    return route.abort();
  });
  await page.addInitScript(() => {
    localStorage.setItem("tme:prefs", JSON.stringify({ state:{locale:"tr"},version:26 }));
  });
  const {workspaceId} = await seedUnlockedVault(page);
  await page.goto("/w/" + workspaceId + "/notes");
  const button = (name: RegExp) => page.getByRole("button", {name});
  await button(/Obsidian’dan içe aktar|Import from Obsidian/).click();
  await page.locator("input[webkitdirectory]").setInputFiles(root);
  await page.locator("#obsidian-target").selectOption(workspaceId);
  await button(/^(İçe aktar|Import)$/).click();
  await button(/Notları aç|Open notes/).click();

  // The model cites passage #2: the Fizik paragraph on line 6 (index 5).
  const chatBodies: string[] = [];
  await page.route("**/api/ai/chat", async (route) => {
    chatBodies.push(route.request().postData() ?? "");
    await route.fulfill({
      status: 200,
      headers: { "content-type": "text/event-stream; charset=utf-8" },
      body: anthropicStream(JSON.stringify({ cards: [{ question: "Foton enerjisi neye bağlı?", answer: "Frekansa", sourceChunkId: "#2" }] })),
    });
  });
  const tree = page.getByTestId("note-tree");
  const fizik = tree.getByText("Fizik", { exact: true });
  if (!(await fizik.isVisible())) await tree.getByText("Kasa", { exact: true }).click();
  await fizik.click({ button: "right" });
  await page.getByRole("menuitem", { name: /Bu klasörden çalış|Study from this folder/ }).click();
  const review = page.getByRole("region", { name: /Gönderilecekler|What will be sent/ });
  await expect(review).toContainText("Fizik/Giriş.md");
  await expect(review).not.toContainText("Kimya");
  await expect(review).toContainText(/YAML/);
  expect(chatBodies).toEqual([]);
  await page.screenshot({ path: info.outputPath("folder-study-review.png") });
  await button(/Onayla ve gönder|Approve and send/).click();
  await expect(button(/Notta aç: Fizik\/Giriş\.md, satır 6|Open in note: Fizik\/Giriş\.md, line 6/)).toBeVisible();
  await page.screenshot({ path: info.outputPath("folder-study.png") });
  await button(/Seçili 1 kartı kaydet|Save 1 card/).click();
  expect(chatBodies).toHaveLength(1);
  expect(chatBodies[0]).toContain("Foton enerjisi frekans ile artar.");
  expect(chatBodies[0]).not.toContain("CHEMISTRY_PRIVATE");
  expect(chatBodies[0]).not.toContain("PROPS_PRIVATE");

  // The saved card, read back on a fresh page load, opens its note at the cited line.
  await page.goto("/w/" + workspaceId + "/cards");
  await button(/Tekrarı başlat: Fizik|Start review: Fizik/).click();
  await button(/Cevabı göster|Show answer/).click();
  await button(/Notta aç: Fizik\/Giriş\.md, satır 6|Open in note: Fizik\/Giriş\.md, line 6/).click();
  await expect(page).toHaveURL(/\/notes\?id=.+&line=5$/);
  await expect(page.getByTestId("note-reading-view").locator("[data-vault-line='5']")).toHaveClass(/ring-accent/);
  expect(outside).toEqual([]);
});

test("connected vault uses read-only Tauri calls and refreshes the same note", async ({ page }) => {
  test.setTimeout(60000);
  page.setDefaultTimeout(12000);
  const { workspaceId } = await seedUnlockedVault(page);
  await page.goto("/w/" + workspaceId + "/notes");
  await page.waitForLoadState("networkidle");
  await page.evaluate(() => {
    const calls: string[] = [];
    const fixture = { calls, text: "İlk içerik", notify: () => {} };
    Object.assign(window, { fixture, __TAURI_INTERNALS__: {
      transformCallback: () => 1,
      invoke: async (op: string, args: { path: string; onEvent: { onmessage: (e: unknown) => void } }) => {
        calls.push(op);
        if (op === "plugin:dialog|open") return "D:/Deneme";
        if (op === "plugin:fs|read_dir") return [{name:"Not.md",isFile:true,isSymlink:false}];
        if (op === "plugin:fs|lstat") return { isFile:args.path.endsWith(".md"),isSymlink:false,mtime:100, birthtime:90, size:fixture.text.length };
        if (op === "plugin:fs|read_file") return new TextEncoder().encode(fixture.text);
        if (op === "plugin:fs|watch") {
          fixture.notify = () => args.onEvent.onmessage({type:"modify"});
          return 1;
        }
        if (op === "plugin:opener|open_url" || op === "plugin:resources|close") return;
        throw new Error(op);
      },
    } });
  });
  const button = (name:RegExp) => page.getByRole("button",{name});
  await button(/Obsidian’dan içe aktar|Import from Obsidian/).click();
  await button(/Klasör seç|Choose folder/).click();
  await page.locator("#obsidian-target").selectOption(workspaceId);
  await page.getByText(/Salt okunur bağla|Connect read-only/).click();
  await button(/Kasayı bağla|Connect vault/).click();
  await button(/Notları aç|Open notes/).click();
  const reader = page.getByTestId("note-reading-view");
  await expect(reader).toContainText("İlk içerik");
  await expect(page.getByTestId("note-mode-live")).toHaveCount(0);
  const getCalls = () => page.evaluate(() => (window as unknown as {fixture:{calls:string[]}}).fixture.calls);
  await expect.poll(getCalls).toContain("plugin:fs|watch");
  await button(/Obsidian’da aç|Open in Obsidian/).click();
  await expect.poll(getCalls).toContain("plugin:opener|open_url");
  await page.evaluate(() => {
    const f = (window as unknown as {fixture:{text:string;notify:()=>void}}).fixture;
    f.text = "Düzenlenmiş içerik";
    f.notify();
  });
  await expect(reader).toContainText("Düzenlenmiş içerik",{timeout:9000});
  expect((await getCalls()).filter((op) => op.startsWith("plugin:fs|") && !/\|(read_dir|read_file|lstat|watch)$/.test(op))).toEqual([]);
  await button(/Obsidian’dan içe aktar|Import from Obsidian/).click();
  await page.getByRole("dialog").locator("summary").filter({hasText:"Deneme"}).click();
  await button(/Bağlantıyı kes|Disconnect/).click();
  await button(/Kopyaları tut|Keep copies/).click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("note-mode-live")).toBeVisible();
});
