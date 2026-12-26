import { expect, test, type Page } from "@playwright/test";
import { pdfLines, seedShortPagePdf } from "./helpers/seed-pdf";
import { seedGuidedStudyWorkspace } from "./helpers/seed-state";

const PHRASE = "belongs to the paragraph.";

type Place = { page: number; text: string };

/** Client rectangle of `text` in the text layer of a page. */
async function textBox(page: Page, { page: number, text }: Place) {
  return page.locator(`[data-page-number="${number}"] .textLayer`).evaluate((layer, text) => {
    // PDF.js may split one line over several elements.
    const walker = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
    const chars: [Text, number][] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      for (let i = 0; i < node.length; i += 1) chars.push([node, i]);
    }
    const start = chars.map(([node, i]) => node.data[i]).join("").indexOf(text);
    if (start < 0) throw new Error(`Not on the page: ${text}`);
    const range = document.createRange();
    range.setStart(...chars[start]!);
    const [last, offset] = chars[start + text.length - 1]!;
    range.setEnd(last, offset + 1);
    const { x, y, width, height } = range.getBoundingClientRect();
    return { x, y, width, height };
  }, text);
}

/** Drags with the mouse from the start of one text to the end of another. */
async function selectText(page: Page, from: Place, to: Place = from) {
  const start = await textBox(page, from);
  const end = await textBox(page, to);
  await page.mouse.move(start.x + 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(end.x + end.width - 2, end.y + end.height / 2, { steps: 12 });
  await page.mouse.up();
}

/** The highlight must cover its text whatever the zoom and rotation are. */
async function expectDrawnOver(page: Page, place: Place) {
  const mark = page.locator(`[data-page-number="${place.page}"] [data-pdf-highlight] > div`);
  await expect(mark).toHaveCount(1);
  await expect.poll(async () => {
    const drawn = await mark.boundingBox();
    // Zooming and rotating draw the page again; for a moment nothing is there.
    if (!drawn) return Infinity;
    const text = await textBox(page, place);
    return Math.max(...(["x", "y", "width", "height"] as const).map((key) => Math.abs(drawn[key] - text[key])));
  }).toBeLessThan(2);
}

/** Gives the source one chunk per three PDF pages, as reading its text does. */
async function seedChunks(page: Page, sourceId: string, workspaceId: string) {
  const texts = [[1, 2, 3], [4, 5, 6]].map((pages) => ({ page: pages[0]!, text: pages.flatMap(pdfLines).join("\n") }));
  await page.evaluate(async ({ sourceId, workspaceId, texts }) => {
    const name = (await indexedDB.databases()).find((item) => item.name)!.name!;
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction("chunks", "readwrite");
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      const store = transaction.objectStore("chunks");
      store.clear();
      for (const [index, chunk] of texts.entries()) {
        store.put({ id: `ck_pdf_${index}`, sourceId, workspaceId, index, ...chunk, tokenCount: 60, createdAt: 1 });
      }
    });
    db.close();
  }, { sourceId, workspaceId, texts });
}

test("study actions and highlights work on the original PDF and in both views", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1600, height: 1100 });
  const { workspaceId, sourceId } = await seedGuidedStudyWorkspace(page);
  await seedShortPagePdf(page, sourceId);
  await seedChunks(page, sourceId, workspaceId);
  await page.goto(`/w/${workspaceId}/read/${sourceId}?tab=notes`);

  const pdfView = page.getByRole("radio", { name: /orijinal pdf|original pdf/i });
  const readingView = page.getByRole("radio", { name: /^(okuma|reading)$/i });
  const toolbar = page.getByRole("toolbar", { name: /seçim aksiyonları|selection actions/i });
  const addHighlight = toolbar.getByRole("button", { name: /vurgula|highlight/i });
  const removeHighlight = page.getByRole("toolbar").getByRole("button", { name: /vurguyu kaldır|remove highlight/i });
  const highlights = page.locator("[data-pdf-highlight]");
  const marks = page.locator("mark[data-highlight]");
  await pdfView.click({ timeout: 15_000 });
  await expect(page.locator('[data-page-number="2"] .textLayer')).toContainText(PHRASE);

  // The same line is on every page. Only the selected one may be highlighted.
  const place = { page: 2, text: PHRASE };
  await selectText(page, place);
  await addHighlight.click();
  await expect(highlights).toHaveCount(1);
  await expectDrawnOver(page, place);
  await page.getByRole("button", { name: /yakınlaştır|zoom in/i }).click();
  await expectDrawnOver(page, place);
  await page.getByRole("button", { name: /döndür|rotate/i }).click();
  await expectDrawnOver(page, place);
  await page.reload();
  await expectDrawnOver(page, place);
  for (let turn = 0; turn < 3; turn += 1) await page.getByRole("button", { name: /döndür|rotate/i }).click();
  await page.getByRole("button", { name: /^(geniş|width)$/i }).click();
  await expectDrawnOver(page, place);

  // Two lines over a page border make one highlight.
  await selectText(page, { page: 1, text: pdfLines(1)[2] }, { page: 2, text: pdfLines(2)[0] });
  await addHighlight.click();
  await expect(highlights).toHaveCount(3);
  await expect(page.locator('[data-page-number="1"] [data-pdf-highlight]')).toHaveCount(1);

  // The reading view shows both, the repeated line at the right place.
  await readingView.click();
  await expect.poll(async () => (await marks.allTextContents()).join("").replace(/\s+/g, " ")).toBe(
    `${pdfLines(1)[2]} ${pdfLines(2)[0]}${PHRASE}`,
  );

  // A highlight made in the reading view is found on its page of the PDF.
  await page.locator("#chunk-ck_pdf_1").evaluate((section) => {
    const walker = document.createTreeWalker(section, NodeFilter.SHOW_TEXT);
    const text = "Last paragraph line on page 5.";
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      const start = node.data.indexOf(text);
      if (start < 0) continue;
      section.scrollIntoView({ block: "center" });
      window.getSelection()!.setBaseAndExtent(node, start, node, start + text.length);
      node.parentElement!.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
      return;
    }
    throw new Error("Text is not in the reading view");
  });
  await addHighlight.click();
  await pdfView.click();
  await page.locator('[data-page-number="5"]').scrollIntoViewIfNeeded();
  await expectDrawnOver(page, { page: 5, text: "Last paragraph line on page 5." });

  // Selecting over a highlight still works; a click on it offers removal.
  await selectText(page, { page: 5, text: "Last paragraph line" });
  await toolbar.getByRole("button", { name: /^(not|note)$/i }).click();
  await expect(page.getByTestId("note-editor-host")).toContainText("Last paragraph line");
  await selectText(page, { page: 5, text: "Last paragraph line" });
  await toolbar.getByRole("button", { name: /karta ekle|card/i }).click();
  await expect(page.getByRole("dialog")).toContainText("Last paragraph line");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toBeHidden();

  const box = await textBox(page, { page: 5, text: "Last paragraph line on page 5." });
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await removeHighlight.click();
  await expect(page.locator('[data-page-number="5"] [data-pdf-highlight]')).toHaveCount(0);
  await expect(highlights).toHaveCount(3);

  await selectText(page, { page: 5, text: PHRASE });
  await expect(toolbar).toBeVisible();
  await page.keyboard.press("Control+Shift+A");
  await expect(page.getByText(`“${PHRASE}”`, { exact: true })).toBeVisible();
});
