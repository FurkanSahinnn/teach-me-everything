import { isUntouchedOutline, LOCAL_DRAFT_MODEL_ID } from "@/lib/study/plan";
import { newId } from "@/lib/utils/id";
import { db } from "./schema";
import type { SourceRecord } from "./types";
import type {
  AiUsageRecord,
  CurriculumItemRecord,
  CurriculumItemStatus,
  CurriculumRecord,
  CurriculumStatus,
  LessonNoteRecord,
  LessonNoteStatus,
  StudyJournalEntryRecord,
  StudySourceRef,
} from "@/lib/study/types";

export type CreateCurriculumItemInput = {
  parentId?: string | undefined;
  title: string;
  objective: string;
  sourceRefs: StudySourceRef[];
  prerequisites: string[];
  estimatedMinutes: number;
  status?: CurriculumItemStatus | undefined;
};

export type CreateCurriculumInput = {
  workspaceId: string;
  title: string;
  goal?: string | undefined;
  level?: string | undefined;
  sourceIds: string[];
  status?: CurriculumStatus | undefined;
  items: CreateCurriculumItemInput[];
};

export async function createCurriculum(
  input: CreateCurriculumInput,
): Promise<{ curriculum: CurriculumRecord; items: CurriculumItemRecord[] }> {
  const now = Date.now();
  const curriculum: CurriculumRecord = {
    id: newId("cur"),
    workspaceId: input.workspaceId,
    title: input.title,
    sourceIds: input.sourceIds,
    status: input.status ?? "draft",
    createdAt: now,
    updatedAt: now,
  };
  if (input.goal) curriculum.goal = input.goal;
  if (input.level) curriculum.level = input.level;

  const items: CurriculumItemRecord[] = input.items.map((item, order) => {
    const record: CurriculumItemRecord = {
      id: newId("curi"),
      workspaceId: input.workspaceId,
      curriculumId: curriculum.id,
      order,
      title: item.title,
      objective: item.objective,
      sourceRefs: item.sourceRefs,
      prerequisites: item.prerequisites,
      status: item.status ?? "not_started",
      estimatedMinutes: item.estimatedMinutes,
      createdAt: now,
      updatedAt: now,
    };
    if (item.parentId) record.parentId = item.parentId;
    return record;
  });

  await db.transaction("rw", [db.curricula, db.curriculumItems], async () => {
    await db.curricula.add(curriculum);
    if (items.length > 0) await db.curriculumItems.bulkAdd(items);
  });

  return { curriculum, items };
}

export async function getCurriculum(
  id: string,
): Promise<CurriculumRecord | undefined> {
  return db.curricula.get(id);
}

export async function listCurriculaByWorkspace(
  workspaceId: string,
): Promise<CurriculumRecord[]> {
  const rows = await db.curricula
    .where("workspaceId")
    .equals(workspaceId)
    .toArray();
  return rows.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function listCurriculumItems(
  curriculumId: string,
): Promise<CurriculumItemRecord[]> {
  const rows = await db.curriculumItems
    .where("curriculumId")
    .equals(curriculumId)
    .toArray();
  return rows.sort((a, b) => a.order - b.order);
}

export async function getCurriculumItem(
  id: string,
): Promise<CurriculumItemRecord | undefined> {
  return db.curriculumItems.get(id);
}

export async function setCurriculumItemStatus(
  id: string,
  status: CurriculumItemStatus,
): Promise<void> {
  await db.curriculumItems.update(id, { status, updatedAt: Date.now() });
}

export type CreateLessonNoteInput = {
  workspaceId: string;
  curriculumItemId: string;
  title: string;
  contentMarkdown: string;
  sourceRefs: StudySourceRef[];
  generationPromptVersion: string;
  modelId: string;
  usage?: AiUsageRecord | undefined;
  status?: LessonNoteStatus | undefined;
};

export async function createLessonNote(
  input: CreateLessonNoteInput,
): Promise<LessonNoteRecord> {
  const now = Date.now();
  const record: LessonNoteRecord = {
    id: newId("les"),
    workspaceId: input.workspaceId,
    curriculumItemId: input.curriculumItemId,
    title: input.title,
    format: "markdown",
    contentMarkdown: input.contentMarkdown,
    sourceRefs: input.sourceRefs,
    generationPromptVersion: input.generationPromptVersion,
    modelId: input.modelId,
    status: input.status ?? "draft",
    createdAt: now,
    updatedAt: now,
  };
  if (input.usage) record.usage = input.usage;
  await db.lessonNotes.add(record);
  return record;
}

export async function getLessonNote(
  id: string,
): Promise<LessonNoteRecord | undefined> {
  return db.lessonNotes.get(id);
}

export type UpdateLessonNoteInput = {
  title?: string | undefined;
  contentMarkdown?: string | undefined;
  sourceRefs?: StudySourceRef[] | undefined;
  generationPromptVersion?: string | undefined;
  modelId?: string | undefined;
  usage?: AiUsageRecord | undefined;
  status?: LessonNoteStatus | undefined;
};

/**
 * Patch a lesson note in place. Always advances `updatedAt`. Used by the
 * editor autosave (contentMarkdown only) and AI regenerate (full overwrite).
 */
export async function updateLessonNote(
  id: string,
  patch: UpdateLessonNoteInput,
): Promise<void> {
  const update: Partial<LessonNoteRecord> = { updatedAt: Date.now() };
  if (patch.title !== undefined) update.title = patch.title;
  if (patch.contentMarkdown !== undefined)
    update.contentMarkdown = patch.contentMarkdown;
  if (patch.sourceRefs !== undefined) update.sourceRefs = patch.sourceRefs;
  if (patch.generationPromptVersion !== undefined)
    update.generationPromptVersion = patch.generationPromptVersion;
  if (patch.modelId !== undefined) update.modelId = patch.modelId;
  if (patch.usage !== undefined) update.usage = patch.usage;
  if (patch.status !== undefined) update.status = patch.status;
  await db.lessonNotes.update(id, update);
}

export async function listLessonNotesByWorkspace(
  workspaceId: string,
): Promise<LessonNoteRecord[]> {
  const rows = await db.lessonNotes
    .where("workspaceId")
    .equals(workspaceId)
    .toArray();
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function listLessonNotesByItem(
  curriculumItemId: string,
): Promise<LessonNoteRecord[]> {
  const rows = await db.lessonNotes
    .where("curriculumItemId")
    .equals(curriculumItemId)
    .toArray();
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export type CreateStudyJournalEntryInput = {
  workspaceId: string;
  lessonNoteId?: string | undefined;
  sourceId?: string | undefined;
  question: string;
  answerMarkdown: string;
  sourceRefs: StudySourceRef[];
  tags: string[];
};

export async function createStudyJournalEntry(
  input: CreateStudyJournalEntryInput,
): Promise<StudyJournalEntryRecord> {
  const record: StudyJournalEntryRecord = {
    id: newId("sj"),
    workspaceId: input.workspaceId,
    question: input.question,
    answerMarkdown: input.answerMarkdown,
    sourceRefs: input.sourceRefs,
    tags: input.tags,
    createdAt: Date.now(),
  };
  if (input.lessonNoteId) record.lessonNoteId = input.lessonNoteId;
  if (input.sourceId) record.sourceId = input.sourceId;
  await db.studyJournalEntries.add(record);
  return record;
}

export async function listStudyJournalEntries(
  workspaceId: string,
): Promise<StudyJournalEntryRecord[]> {
  const rows = await db.studyJournalEntries
    .where("workspaceId")
    .equals(workspaceId)
    .toArray();
  return rows.sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteStudyJournalEntry(id: string): Promise<void> {
  await db.studyJournalEntries.delete(id);
}

export type StudyLocale = "tr" | "en";

const DRAFT_PLAN_LESSONS = 8;

/**
 * Take `limit` entries, shared as evenly as possible between the groups, so one
 * long source cannot crowd every other source out of a plan. Groups stay in
 * order and are never mixed.
 */
export function shareBetweenSources<T>(groups: readonly T[][], limit: number): T[] {
  const taken = groups.map(() => 0);
  let total = 0;
  for (let grew = true; grew && total < limit; ) {
    grew = false;
    for (let i = 0; i < groups.length && total < limit; i += 1) {
      if (taken[i]! >= groups[i]!.length) continue;
      taken[i]! += 1;
      total += 1;
      grew = true;
    }
  }
  return groups.flatMap((group, i) => group.slice(0, taken[i]));
}

export async function createDraftCurriculumForWorkspace(
  workspaceId: string,
  opts: { sourceIds?: string[] | undefined; locale?: StudyLocale | undefined } = {},
): Promise<{ curriculum: CurriculumRecord; items: CurriculumItemRecord[] }> {
  const workspace = await db.workspaces.get(workspaceId);
  if (!workspace) {
    throw new Error(`Workspace not found: ${workspaceId}`);
  }
  const sources = await db.sources
    .where("workspaceId")
    .equals(workspaceId)
    .toArray();
  const selectedSourceIds =
    opts.sourceIds && opts.sourceIds.length > 0
      ? new Set(opts.sourceIds)
      : undefined;
  const readySources = sources
    .filter(
      (source) =>
        source.ingestStatus === "ready" &&
        (!selectedSourceIds || selectedSourceIds.has(source.id)),
    )
    .sort((a, b) => a.createdAt - b.createdAt);
  if (readySources.length === 0) {
    throw new Error("draft-curriculum: no ready sources");
  }
  const sourceIds = readySources.map((source) => source.id);
  const chunks = await db.chunks
    .where("workspaceId")
    .equals(workspaceId)
    .toArray();
  const chunksBySource = new Map<string, typeof chunks>();
  for (const chunk of chunks.sort((a, b) => a.index - b.index)) {
    const bucket = chunksBySource.get(chunk.sourceId) ?? [];
    bucket.push(chunk);
    chunksBySource.set(chunk.sourceId, bucket);
  }

  const tr = opts.locale === "tr";
  const seenTitles = new Set<string>();
  const candidates = readySources.map((source) =>
    (chunksBySource.get(source.id) ?? []).flatMap((chunk) => {
      const title = titleForChunk(source, chunk.section ?? chunk.headings?.[0]);
      const titleKey = title.toLowerCase();
      if (seenTitles.has(titleKey)) return [];
      seenTitles.add(titleKey);
      return [{ source, chunk, title }];
    }),
  );
  const items: CreateCurriculumItemInput[] = [];
  for (const { source, chunk, title } of shareBetweenSources(candidates, DRAFT_PLAN_LESSONS)) {
    items.push({
      title,
      objective: tr
        ? `${source.title} kaynağından ${title} konusunu çalış.`
        : `Study ${title} from ${source.title}.`,
      sourceRefs: [
        {
          sourceId: source.id,
          chunkIds: [chunk.id],
          ...(chunk.section ? { section: chunk.section } : {}),
        },
      ],
      prerequisites: items.length > 0 ? [items[items.length - 1]!.title] : [],
      estimatedMinutes: estimateMinutes(chunk.tokenCount),
    });
  }
  if (items.length === 0) {
    throw new Error("draft-curriculum: no chunks in ready sources");
  }

  return createCurriculum({
    workspaceId,
    title: tr ? `${workspace.name} ders planı` : `${workspace.name} curriculum`,
    goal: workspace.goal,
    sourceIds,
    status: "draft",
    items,
  });
}

function titleForChunk(source: SourceRecord, section: string | undefined): string {
  const trimmed = section?.trim();
  if (trimmed) return trimmed;
  return source.title.replace(/\.[^.]+$/, "");
}

function estimateMinutes(tokenCount: number): number {
  if (!Number.isFinite(tokenCount) || tokenCount <= 0) return 25;
  return Math.max(15, Math.min(90, Math.round(tokenCount / 25) * 5));
}

export async function createDraftLessonNoteForItem(
  curriculumItemId: string,
  locale: StudyLocale = "en",
): Promise<LessonNoteRecord> {
  // One transaction, so a double click cannot write two outlines for a lesson.
  return db.transaction(
    "rw",
    [db.lessonNotes, db.curriculumItems, db.chunks, db.sources],
    () => findOrWriteOutline(curriculumItemId, locale),
  );
}

async function findOrWriteOutline(
  curriculumItemId: string,
  locale: StudyLocale,
): Promise<LessonNoteRecord> {
  const [existing] = await listLessonNotesByItem(curriculumItemId);
  if (existing) return existing;

  const item = await db.curriculumItems.get(curriculumItemId);
  if (!item) {
    throw new Error(`Curriculum item not found: ${curriculumItemId}`);
  }
  const refs = item.sourceRefs;
  if (refs.length === 0) {
    throw new Error("draft-lesson-note: item has no source refs");
  }

  const chunkIds = refs.flatMap((ref) => ref.chunkIds ?? []);
  const chunks = chunkIds.length > 0 ? await db.chunks.bulkGet(chunkIds) : [];
  const chunksById = new Map(
    chunks
      .filter((chunk): chunk is NonNullable<(typeof chunks)[number]> => chunk !== undefined)
      .map((chunk) => [chunk.id, chunk]),
  );
  const sections = refs
    .map((ref) => ref.section)
    .filter((section): section is string => typeof section === "string" && section.length > 0);
  const sourceTitles = await db.sources
    .bulkGet(Array.from(new Set(refs.map((ref) => ref.sourceId))))
    .then((sources) =>
      sources
        .filter((source): source is NonNullable<(typeof sources)[number]> => source !== undefined)
        .map((source) => source.title),
    );

  const primaryFocus = sections[0] ?? sourceTitles[0] ?? item.title;
  const text = outlineText(locale, item, primaryFocus);
  const body: string[] = [
    `# ${item.title}`,
    "",
    `## ${text.goal}`,
    "",
    item.objective,
    "",
    `## ${text.learn}`,
    "",
    ...text.learnSteps.map((step) => `- ${step}`),
  ];
  body.push("", `## ${text.passages}`, "");
  for (const ref of refs) {
    const ids = ref.chunkIds ?? [];
    if (ids.length === 0) {
      body.push(`- ${text.source} ${ref.sourceId}`);
      continue;
    }
    for (const id of ids) {
      const chunk = chunksById.get(id);
      const preview = chunk ? firstSentence(chunk.text) : text.missingPassage;
      body.push(`- ${preview} [§${id}]`);
    }
  }
  body.push(
    "",
    `## ${text.check}`,
    "",
    ...text.questions.map((question) => `- ${question}`),
    "",
    `## ${text.recap}`,
    "",
    text.recapLine,
  );

  return createLessonNote({
    workspaceId: item.workspaceId,
    curriculumItemId: item.id,
    title: item.title,
    contentMarkdown: body.join("\n"),
    sourceRefs: refs,
    generationPromptVersion: "deterministic-draft-v1",
    modelId: LOCAL_DRAFT_MODEL_ID,
    status: "ready",
  });
}

function outlineText(
  locale: StudyLocale,
  item: CurriculumItemRecord,
  focus: string,
) {
  if (locale === "tr") {
    return {
      goal: "Amaç",
      learn: "Neler öğreneceksin",
      learnSteps: [
        `**${item.title}** bu kaynakta ne demek, tanımla.`,
        `**${focus}** konusunun asıl sorununu ya da ikilemini açıkla.`,
        "Kaynaktaki bölümü kendi cümlelerinle konuya bağla.",
        "Okuduktan sonra en az bir hatırlama sorusu yaz.",
      ],
      passages: "Önemli bölümler",
      source: "Kaynak",
      missingPassage: "İlgili bölüm",
      check: "Kendini sına",
      questions: [
        `**${item.title}** konusunun ana fikri nedir?`,
        `**${focus}** burada neden önemli?`,
        "Açıklamanı kaynağın hangi kısmı destekliyor?",
      ],
      recap: "Özet",
      recapLine: `Şunu anlatabilene kadar çalış: ${item.objective}`,
    };
  }
  return {
    goal: "Goal",
    learn: "What to learn",
    learnSteps: [
      `Define what **${item.title}** means in this source.`,
      `Explain the main problem or tradeoff behind **${focus}**.`,
      "Connect the source passage to the topic in your own words.",
      "Create at least one recall question after reading.",
    ],
    passages: "Key passages",
    source: "Source",
    missingPassage: "Referenced passage",
    check: "Check yourself",
    questions: [
      `What is the core idea of **${item.title}**?`,
      `Why does **${focus}** matter here?`,
      "Which part of the source passage supports your explanation?",
    ],
    recap: "Recap",
    recapLine: `Study this topic until you can explain: ${item.objective}`,
  };
}

function firstSentence(text: string): string {
  const compact = text.replace(/\s+/g, " ").trim();
  if (compact.length <= 180) return compact;
  const sentenceEnd = compact.slice(0, 180).search(/[.!?]\s/);
  if (sentenceEnd > 40) return compact.slice(0, sentenceEnd + 1);
  return `${compact.slice(0, 177)}...`;
}

/** The lesson's note, written on first open, and the lesson marked as started. */
export async function openLessonNote(
  curriculumItemId: string,
  locale: StudyLocale = "en",
): Promise<LessonNoteRecord> {
  const note = await createDraftLessonNoteForItem(curriculumItemId, locale);
  const item = await db.curriculumItems.get(curriculumItemId);
  if (item?.status === "not_started") {
    await setCurriculumItemStatus(curriculumItemId, "active");
  }
  return note;
}

export async function activateCurriculum(id: string): Promise<void> {
  await db.curricula.update(id, { status: "active", updatedAt: Date.now() });
}

async function renumber(items: CurriculumItemRecord[]): Promise<void> {
  const now = Date.now();
  for (const [order, item] of items.entries()) {
    if (item.order !== order) {
      await db.curriculumItems.update(item.id, { order, updatedAt: now });
    }
  }
}

export async function moveCurriculumItem(
  id: string,
  direction: "up" | "down",
): Promise<void> {
  await db.transaction("rw", db.curriculumItems, async () => {
    const item = await db.curriculumItems.get(id);
    if (!item) return;
    const items = await listCurriculumItems(item.curriculumId);
    const from = items.findIndex((other) => other.id === id);
    const to = direction === "up" ? from - 1 : from + 1;
    if (to < 0 || to >= items.length) return;
    [items[from], items[to]] = [items[to]!, items[from]!];
    await renumber(items);
  });
}

export async function renameCurriculumItem(
  id: string,
  title: string,
): Promise<void> {
  const next = title.trim();
  if (!next) throw new Error("A lesson needs a name");
  await db.transaction("rw", [db.curriculumItems, db.lessonNotes], async () => {
    const item = await db.curriculumItems.get(id);
    if (!item || item.title === next) return;
    await db.curriculumItems.update(id, { title: next, updatedAt: Date.now() });
    // `updatedAt` of a note stays: renaming is not writing in it.
    for (const note of await listLessonNotesByItem(id)) {
      if (note.title === item.title) await db.lessonNotes.update(note.id, { title: next });
    }
    await rewritePrerequisites(item.curriculumId, item.title, next);
  });
}

async function rewritePrerequisites(
  curriculumId: string,
  from: string,
  to: string | undefined,
): Promise<void> {
  for (const item of await listCurriculumItems(curriculumId)) {
    if (!item.prerequisites.includes(from)) continue;
    const prerequisites = item.prerequisites.flatMap((title) =>
      title !== from ? [title] : to ? [to] : [],
    );
    await db.curriculumItems.update(item.id, { prerequisites });
  }
}

/** Notes of these lessons that go with them, and those the user keeps. */
async function splitNotes(itemIds: string[]): Promise<{ dropped: string[]; kept: number }> {
  const notes = await db.lessonNotes.where("curriculumItemId").anyOf(itemIds).toArray();
  const asked = new Set(
    (
      await db.studyJournalEntries
        .where("lessonNoteId")
        .anyOf(notes.map((note) => note.id))
        .toArray()
    ).map((entry) => entry.lessonNoteId),
  );
  const dropped = notes
    .filter((note) => isUntouchedOutline(note, asked.has(note.id)))
    .map((note) => note.id);
  return { dropped, kept: notes.length - dropped.length };
}

export async function removeCurriculumItem(id: string): Promise<void> {
  await db.transaction(
    "rw",
    [db.curriculumItems, db.lessonNotes, db.studyJournalEntries],
    async () => {
      const item = await db.curriculumItems.get(id);
      if (!item) return;
      const { dropped } = await splitNotes([id]);
      await db.lessonNotes.bulkDelete(dropped);
      await db.curriculumItems.delete(id);
      await rewritePrerequisites(item.curriculumId, item.title, undefined);
      await renumber(await listCurriculumItems(item.curriculumId));
    },
  );
}

export type CurriculumDeletion = {
  lessons: number;
  droppedOutlines: number;
  keptNotes: number;
};

export async function describeCurriculumDeletion(
  curriculumId: string,
): Promise<CurriculumDeletion> {
  const items = await listCurriculumItems(curriculumId);
  const { dropped, kept } = await splitNotes(items.map((item) => item.id));
  return { lessons: items.length, droppedOutlines: dropped.length, keptNotes: kept };
}

/** Written notes, journal entries and sources stay; see `describeCurriculumDeletion`. */
export async function deleteCurriculum(id: string): Promise<void> {
  await db.transaction(
    "rw",
    [db.curricula, db.curriculumItems, db.lessonNotes, db.studyJournalEntries],
    async () => {
      const items = await listCurriculumItems(id);
      const { dropped } = await splitNotes(items.map((item) => item.id));
      await db.lessonNotes.bulkDelete(dropped);
      await db.curriculumItems.bulkDelete(items.map((item) => item.id));
      await db.curricula.delete(id);
    },
  );
}

export async function deleteLessonNote(id: string): Promise<void> {
  await db.lessonNotes.delete(id);
}
