import { expect, test, type Page } from "@playwright/test";
import { seedUnlockedVault } from "./helpers/seed-state";
import { installAiMocks } from "./helpers/mock-ai-routes";

async function seedLearningTools(page: Page): Promise<string> {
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
      workspaceId, deckId: "learning-deck", answer: "An example answer", tags: [],
      ease: 2.5, interval: 2, repetitions: 1, lastReviewedAt: now - 120_000,
      lastRating: "good", reviewCount: 1, successCount: 1, againCount: 0,
      leech: false, lapses: 0, ...date,
    };
    const tx = db.transaction(["decks", "flashcards", "quizSessions", "concepts", "conceptEdges", "sources", "chunks"], "readwrite");
    const settled = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
    tx.objectStore("decks").put({ id: "learning-deck", workspaceId, name: "Design practice", color: "#81569f", ...date });
    tx.objectStore("flashcards").put({ ...card, id: "due-card", question: "Due card prompt", dueAt: now - 1_000 });
    tx.objectStore("flashcards").put({ ...card, id: "future-card", question: "Future card prompt", dueAt: now + 86_400_000 });
    tx.objectStore("quizSessions").put({
      id: "practice-quiz", workspaceId, startedAt: now, answers: [],
      items: [
        { kind: "mcq", q: "What is coupling?", choices: ["Wrong first option", "A dependency", "A screen", "A language"], correctIndex: 1, explanation: "The first correction." },
        { kind: "mcq", q: "What is cohesion?", choices: ["A dependency", "A screen", "A focused purpose", "A language"], correctIndex: 2 },
      ],
    });
    for (const [id, label] of [["coupling", "Coupling"], ["cohesion", "Cohesion"]]) {
      tx.objectStore("concepts").put({ id, label, workspaceId, labelNorm: id, kind: "concept", sourceIds: [], chunkRefs: [], ...date });
    }
    tx.objectStore("conceptEdges").put({
      id: "design-relationship", workspaceId, fromId: "coupling", toId: "cohesion",
      kind: "related", evidenceChunkIds: [], createdAt: now,
    });
    for (const suffix of ["A", "B"]) {
      const sourceId = "learning-source-" + suffix;
      tx.objectStore("sources").put({ id: sourceId, workspaceId, title: "Design Source " + suffix, type: "pdf", ingestStatus: "ready", ...date });
      tx.objectStore("chunks").put({
        id: "learning-chunk-" + suffix, sourceId, workspaceId, index: 0,
        text: "Design excerpt from source " + suffix + ".", tokenCount: 25, section: "Introduction", createdAt: now,
      });
    }
    await settled;
    db.close();
  }, workspaceId);
  return workspaceId;
}

test("deck review stops after due and new cards", async ({ page }) => {
  const workspaceId = await seedLearningTools(page);
  await page.goto(`/w/${workspaceId}/cards`);
  await page.getByRole("button", { name: /^(tekrarı başlat|start review): Design practice/i }).click();
  await expect(page.getByText("Due card prompt")).toBeVisible();
  await page.getByRole("button", { name: /cevabı göster|show answer/i }).click();
  await page.getByRole("button", { name: /^(İyi|Good)(?: |$)/ }).click();
  await expect(page.getByRole("heading", { name: /oturum tamamlandı|session complete/i })).toBeVisible();
  await expect(page.getByText("Future card prompt")).toBeHidden();
  await page.getByRole("button", { name: /^(geri al|undo)$/i }).click();
  await expect(page.getByRole("heading", { name: "Due card prompt" })).toBeVisible();
});

test("quiz keeps feedback visible until the learner proceeds", async ({ page }) => {
  const workspaceId = await seedLearningTools(page);
  await page.goto(`/w/${workspaceId}/quiz`);
  await page.getByRole("button", { name: /devam ediyor|in progress/i }).click();
  await page.getByRole("radio", { name: /wrong first option/i }).click();
  await expect(page.getByText("The first correction.")).toBeHidden();
  await page.getByRole("button", { name: /yanıtı kontrol et|check answer/i }).click();
  await expect(page.getByText("The first correction.")).toBeVisible();
  await page.getByRole("button", { name: /^(sonraki|next)$/i }).click();
  await expect(page.getByText("What is cohesion?")).toBeVisible();
  await page.getByRole("radio", { name: "A focused purpose" }).click();
  await page.getByRole("button", { name: /yanıtı kontrol et|check answer/i }).click();
  await page.getByRole("button", { name: /quiz’i bitir|finish quiz/i }).click();
  await expect(page.getByRole("heading", { name: /quiz sonucu|quiz result/i })).toBeVisible();
  await page.getByRole("button", { name: /eksikleri tekrar çöz|retry missed questions/i }).click();
  await expect(page.getByRole("heading", { name: "What is coupling?" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Wrong first option" })).not.toBeChecked();
});

test("cards can be created and edited from the library on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 830 });
  const workspaceId = await seedLearningTools(page);
  await page.goto(`/w/${workspaceId}/cards`);
  await page.getByRole("button", { name: /kart oluştur|create card/i }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").selectOption("learning-deck");
  const textareas = dialog.locator("textarea");
  await textareas.nth(0).fill("A manual practice card");
  await textareas.nth(1).fill("The answer");
  await dialog.getByRole("button", { name: /kaydet|save/i }).click();
  await page.getByRole("button", { name: /a manual practice card/i }).click();
  await expect(textareas.nth(1)).toHaveValue("The answer");
});

test("generated cards are saved only to the chosen deck", async ({ page }) => {
  const workspaceId = await seedLearningTools(page);
  await installAiMocks(page, {
    chat: { textChunks: [JSON.stringify({ cards: [
      { question: "A source card prompt", answer: "Card answer", tags: ["design"], sourceSection: "Introduction" },
    ] })] },
  });
  await page.goto(`/w/${workspaceId}/cards`);
  await page.getByRole("button", { name: /yapay zekâyla üret|generate with ai/i }).click();
  const modal = page.getByRole("dialog");
  await modal.getByRole("button", { name: /10 kart üret|generate 10 cards/i }).click();
  await modal.getByRole("combobox", { name: /hedef deste|destination deck/i }).selectOption("learning-deck");
  await modal.getByRole("button", { name: /seçili 1 kartı kaydet|save 1 card/i }).click();
  await expect(modal).toBeHidden();
  await page.getByRole("button", { name: /^Design practice/ }).click();
  await expect(page.getByRole("button", { name: /a source card prompt/i })).toBeVisible();
});

test("generated written quiz preserves an answer and displays its evaluation", async ({ page }) => {
  const workspaceId = await seedLearningTools(page);
  let brokenEvaluation = true;
  await installAiMocks(page, {
    chat: { textChunks: [JSON.stringify({ items: [
      { kind: "open", q: "Explain a module boundary.", rubric: "Names the contract.", sourceSection: "Introduction" },
    ] })] },
    chatResponders: [{
      label: "malformed-evaluation",
      match: (body) => brokenEvaluation && JSON.stringify(body.system).includes("My assessed answer"),
      textChunks: ["Temporarily invalid response"],
    }, {
      label: "evaluation",
      match: (body) => JSON.stringify(body.system).includes("My assessed answer"),
      textChunks: [JSON.stringify({ correct: true, feedback: "You identified the contract." })],
    }],
  });
  await page.goto(`/w/${workspaceId}/quiz`);
  await page.getByRole("radio", { name: /açık uçlu|written answers/i }).check();
  await page.getByRole("button", { name: /quiz oluştur|create quiz/i }).click();
  await expect(page.getByRole("heading", { name: "Explain a module boundary." })).toBeVisible();
  await page.getByRole("textbox", { name: /yanıtın|your answer/i }).fill("My assessed answer");
  await page.getByRole("button", { name: /yanıtı kontrol et|check answer/i }).click();
  await expect(page.getByRole("alert").filter({ hasText: "quiz-eval:" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: /Design Source A.*(?:devam ediyor|in progress)/i }).click();
  await expect(page.getByRole("textbox", { name: /yanıtın|your answer/i })).toHaveValue("My assessed answer");
  brokenEvaluation = false;
  await page.getByRole("button", { name: /değerlendirmeyi yeniden dene|retry grading/i }).click();
  await expect(page.getByText("You identified the contract.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /quiz’i bitir|finish quiz/i }).click();
  await expect(page.getByRole("heading", { name: /quiz sonucu|quiz result/i })).toBeVisible();
});

test("a wrong answer leads back to its passage and to an unsent question for the tutor", async ({ page }) => {
  const workspaceId = await seedLearningTools(page);
  await installAiMocks(page, {
    chat: { textChunks: [JSON.stringify({ items: [
      { kind: "mcq", q: "What does the excerpt describe? " + "Think of its purpose, its parts and its reader. ".repeat(3), choices: ["A design", "A recipe", "A route", "A song"], correctIndex: 0, sourceChunkId: "#0" },
    ] })] },
  });
  const start = async () => {
    await page.goto(`/w/${workspaceId}/quiz?source=learning-source-A`);
    await page.getByRole("button", { name: /quiz oluştur|create quiz/i }).click();
    await page.getByRole("radio", { name: "A recipe" }).click();
    await page.getByRole("button", { name: /yanıtı kontrol et|check answer/i }).click();
  };

  await start();
  await page.getByRole("button", { name: /pasajı göster|show passage/i }).click();
  await expect(page.getByText("Design excerpt from source A.")).toBeVisible();
  await page.getByRole("link", { name: /kaynakta aç|open in source/i }).click();
  // The dev server compiles the reader on its first visit, which can take longer than an assertion waits.
  await page.waitForURL(/\/read\/learning-source-A/);
  await expect(page.locator("#chunk-learning-chunk-A")).toBeVisible();

  await start();
  await page.getByRole("button", { name: /hatamı açıkla|explain my mistake/i }).click();
  await expect(page).toHaveURL(/\/read\/learning-source-A\/?\?tab=chat/);
  const composer = page.getByRole("textbox", { name: /bir şey sor|ask/i });
  await expect(composer).toHaveValue(/What does the excerpt describe\?[\s\S]*A recipe[\s\S]*A design/);
  await expect(composer).toBeFocused();
  await expect(page.getByText("“Design excerpt from source A.”")).toBeVisible();

  // The whole question can be read before it is sent, and the composer shrinks again after it.
  const hidden = () => composer.evaluate((field) => field.scrollHeight - field.clientHeight);
  const height = async () => (await composer.boundingBox())!.height;
  expect(await hidden()).toBe(0);
  const prepared = await height();
  await composer.fill("Why this wrapped question without a single line break? ".repeat(60));
  expect(await hidden()).toBeGreaterThan(0);
  expect(await height()).toBeLessThanOrEqual(page.viewportSize()!.height * 0.4);
  await expect(page.getByTestId("reader-transcript")).toBeInViewport();
  await composer.fill("Why?");
  expect(await height()).toBeLessThan(prepared / 2);
});

test("a highlight becomes a quiz question that leads back to it", async ({ page }) => {
  const workspaceId = await seedLearningTools(page);
  await installAiMocks(page, {
    chat: { textChunks: [JSON.stringify({ items: [
      { kind: "mcq", q: "What was marked?", choices: ["An excerpt", "A recipe", "A route", "A song"], correctIndex: 0, sourceChunkId: "#1" },
    ] })] },
  });
  await page.goto(`/w/${workspaceId}/read/learning-source-A`);
  const passage = page.locator("#chunk-learning-chunk-A");
  await expect(passage).toContainText("Design excerpt");
  await passage.getByText("Design excerpt from source A.").selectText();
  await passage.getByText("Design excerpt from source A.").dispatchEvent("mouseup");
  await page.getByRole("button", { name: /^(vurgula|highlight)$/i }).click();

  await page.getByRole("button", { name: /^(vurgular|highlights)/i }).click();
  await expect(page.getByRole("dialog").getByText("Design excerpt from source A.")).toBeVisible();
  await page.getByRole("button", { name: /quiz oluştur|create quiz/i }).click();
  await page.getByRole("button", { name: /\d+ (soru üret|questions?)|generate \d+/i }).click();
  await page.waitForURL(/\/quiz\/?\?session=/);
  await page.getByRole("radio", { name: "An excerpt" }).click();
  await page.getByRole("button", { name: /yanıtı kontrol et|check answer/i }).click();
  await expect(page.getByRole("link", { name: /kaynakta aç|open in source/i })).toHaveAttribute("href", /chunk=learning-chunk-A$/);
});

test("the daily review limit carries over to the next session", async ({ page }) => {
  const workspaceId = await seedLearningTools(page);
  await page.evaluate(async () => {
    const prefs = JSON.parse(localStorage.getItem("tme:prefs") ?? '{"version":26,"state":{}}');
    prefs.state.srs = { dailyReview: 1, dailyNew: 20 };
    localStorage.setItem("tme:prefs", JSON.stringify(prefs));
    const name = (await indexedDB.databases()).find((entry) => entry.name)?.name;
    if (!name) throw new Error("Workspace database is unavailable");
    const request = indexedDB.open(name);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const tx = db.transaction("flashcards", "readwrite");
    const store = tx.objectStore("flashcards");
    const card = store.get("future-card");
    card.onsuccess = () => store.put({ ...card.result, dueAt: Date.now() - 500 });
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  });
  await page.goto(`/w/${workspaceId}/cards`);
  const start = page.getByRole("button", { name: /tekrara başla|start review/i });
  await start.click();
  await page.getByRole("button", { name: /cevabı göster|show answer/i }).click();
  await page.getByRole("button", { name: /^(İyi|Good)(?: |$)/ }).click();
  await page.getByRole("button", { name: /kartlara dön|back to cards/i }).click();
  await expect(start).toBeDisabled();
});

test("map extraction cites the right source even when chunk indexes match", async ({ page }) => {
  const workspaceId = await seedLearningTools(page);
  await installAiMocks(page, {
    chatResponders: ["A", "B"].map((suffix) => ({
      label: "graph-" + suffix,
      match: (body) => JSON.stringify(body.system).includes("Design Source " + suffix),
      textChunks: [JSON.stringify({
        concepts: [{ label: "Framework " + suffix, kind: "concept", definition: "Definition " + suffix, chunkRefs: ["#0"] }],
        edges: [],
      })],
    })),
  });
  await page.goto(`/w/${workspaceId}/map`);
  const extract = page.getByRole("button", { name: /kavramları çıkar|extract concepts/i });
  await extract.click();
  const modal = page.getByRole("dialog");
  await modal.getByRole("button", { name: /^(çıkar|extract)$/iu }).click();
  await page.getByRole("button", { name: "Framework A" }).click();
  await expect(page.getByText("Design excerpt from source A.", { exact: true })).toBeVisible();
  await expect(page.getByText("Design excerpt from source B.", { exact: true })).toBeHidden();
  await extract.click();
  await modal.getByRole("combobox").selectOption("learning-source-A");
  await modal.getByRole("button", { name: /^(çıkar|extract)$/iu }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByRole("button", { name: "Framework B" })).toBeVisible();
});

test("mind map canvas fills the graph area on initial load and resize", async ({ page }) => {
  await page.setViewportSize({ width: 1660, height: 960 });
  const workspaceId = await seedLearningTools(page);
  await page.goto(`/w/${workspaceId}/map`);
  const canvas = page.locator("canvas");
  await expect(canvas).toBeVisible();
  const widthMismatch = () => canvas.evaluate((node) =>
    Math.abs(node.clientWidth - node.parentElement!.clientWidth),
  );
  await expect.poll(widthMismatch).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1370, height: 850 });
  await expect.poll(widthMismatch).toBeLessThanOrEqual(1);
});
