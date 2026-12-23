import { test, expect } from "@playwright/test";
import {
  installAiMocks,
  isCurriculumRequest,
  isLessonNoteRequest,
  chunkifyText,
} from "./helpers/mock-ai-routes";
import { seedGuidedStudyWorkspace } from "./helpers/seed-state";

// The AI path through guided study. The free quick plan, draft editing, progress
// and deleting a plan are covered by study-plan.e2e.ts.
//
// Both AI runners use /api/ai/chat, so the mock branches on the system prompt.
// The answers must cite the ids seedGuidedStudyWorkspace wrote, otherwise the
// runners drop them.
test.describe("guided study: AI plan → lesson → edit → Q&A → PDF", () => {
  test("generates a plan, writes a lesson, autosaves edits, saves Q&A, exports PDF", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const seed = await seedGuidedStudyWorkspace(page);
    const ref = (chunk: number) => ({
      sourceId: seed.sourceId,
      chunkIds: [seed.chunkIds[chunk]!],
    });

    // Refined lessons are matched to the app's own draft by `draftId`.
    const plan = JSON.stringify({
      title: "Quantum study plan",
      items: [
        { draftId: "d1", title: "Wave-Particle Duality", objective: "Explain duality.", sourceRefs: [ref(0)], estimatedMinutes: 30 },
        { draftId: "d2", title: "Superposition", objective: "Explain superposition.", sourceRefs: [ref(1)], estimatedMinutes: 35 },
      ],
    });
    const lessonMarkdown = [
      "# Wave-Particle Duality",
      "",
      "## Key concepts",
      "",
      "- The double-slit experiment shows interference for individual particles.",
    ].join("\n");
    const lesson = JSON.stringify({
      title: "Wave-Particle Duality",
      contentMarkdown: lessonMarkdown,
      sourceRefs: [ref(0)],
    });
    const mocks = await installAiMocks(page, {
      chatResponders: [
        { label: "curriculum", match: isCurriculumRequest, textChunks: chunkifyText(plan, 6) },
        { label: "lesson-note", match: isLessonNoteRequest, textChunks: chunkifyText(lesson, 6) },
      ],
    });

    // Generate the plan.
    await page.goto(`/w/${seed.workspaceId}/study`);
    await page.getByRole("button", { name: /ders planı oluştur|create a study plan/i }).click();
    const dialog = page.getByRole("dialog");
    const generate = dialog.getByRole("button", { name: /ai ile oluştur|generate with ai/i });
    await expect(generate).toBeEnabled({ timeout: 10_000 });
    await generate.click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    expect(mocks.responderHits("curriculum")).toBeGreaterThanOrEqual(1);

    // The draft holds the two refined lessons and the section the AI left out.
    await expect(
      page.getByRole("textbox", { name: /1\. dersin adı|name of lesson 1/i }),
    ).toHaveValue("Wave-Particle Duality");
    await expect(page.getByRole("textbox", { name: /dersin adı|name of lesson/i })).toHaveCount(3);
    await page.getByRole("button", { name: /planı kullan|use this plan/i }).click();

    // Open the first lesson and let AI replace the starting outline.
    await page
      .getByRole("button", { name: /(sıradaki ders|next lesson): wave-particle duality/i })
      .click();
    await page.waitForURL(/\/study\/les_[^/?]+/, { timeout: 15_000 });
    await page.getByRole("button", { name: /dersi ai yazsın|let ai write the lesson/i }).click();
    await dialog.getByRole("button", { name: /yeniden üret|regenerate/i }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    expect(mocks.responderHits("lesson-note")).toBeGreaterThanOrEqual(1);
    await expect(page.getByText(/double-slit experiment shows/i).first()).toBeVisible();

    // Edit, and watch the autosave.
    await page.getByRole("button", { name: /^(düzenle|edit)$/i }).click();
    await page
      .getByTestId("lesson-note-editor")
      .fill(`${lessonMarkdown}\n\n## My notes\n\nE2E user added this paragraph.`);
    await expect(page.getByTestId("autosave-status")).toHaveText(/^(kaydedildi|saved)$/i, {
      timeout: 8_000,
    });
    await page.getByRole("button", { name: /^(önizle|preview)$/i }).click();
    await expect(page.getByText(/E2E user added this paragraph/i)).toBeVisible();

    // Study journal.
    await page
      .getByPlaceholder(/^(soru|question)$/i)
      .fill("What does the double-slit experiment reveal?");
    await page.getByPlaceholder(/^(cevap|answer)$/i).fill("Particles behave like waves.");
    await page.getByRole("button", { name: /soru-cevabı kaydet|save q&a/i }).click();
    await expect(page.getByPlaceholder(/^(soru|question)$/i)).toHaveValue("");
    await expect(page.getByText(/double-slit experiment reveal/i).first()).toBeVisible();

    // PDF export.
    const downloadPromise = page.waitForEvent("download", { timeout: 30_000 });
    await page.getByRole("button", { name: /(not|note) \.pdf/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
    const path = await download.path();
    const { stat } = await import("node:fs/promises");
    expect((await stat(path)).size).toBeGreaterThan(0);
  });
});
