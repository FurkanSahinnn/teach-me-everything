import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { addChunk } from "@/lib/db/chunks";
import { createSource } from "@/lib/db/sources";
import { createQuizSession, getQuizSession } from "@/lib/db/quiz-sessions";
import { usePrefs } from "@/stores/prefs";
import { db } from "@/lib/db/schema";
import { QuizSession } from "./QuizSession";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

beforeEach(async () => {
  await db.delete();
  await db.open();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

it("links a checked question back to the note passage it was made from", async () => {
  const notePassage = { id: "n1", path: "Fizik/Giriş.md", line: 4, text: "Foton enerjisi frekans ile artar." };
  const session = await createQuizSession({
    workspaceId: "ws",
    items: [{ kind: "mcq", q: "Foton enerjisi neye bağlı?", choices: ["Frekans", "Kütle", "Renk", "Ses"], correctIndex: 0, notePassage }],
    notesOrigin: { folderId: "f", folderPath: "Kasa/Fizik", noteIds: ["n1"], presetId: "anthropic" },
  });
  const user = userEvent.setup();
  render(<QuizSession sessionId={session.id} onClose={() => {}} onFinish={() => {}} />);

  expect(await screen.findByText("Foton enerjisi neye bağlı?")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Open in note/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole("radio", { name: "Frekans" }));
  await user.click(screen.getByRole("button", { name: "Check answer" }));

  expect(await screen.findByRole("button", { name: "Open in note: Fizik/Giriş.md, line 5" })).toBeInTheDocument();
});

it("can be finished without grading when the evaluation cannot run", async () => {
  usePrefs.setState({ modelBindings: { ...usePrefs.getState().modelBindings, summary: "anthropic::claude-sonnet-4-6" } });
  const session = await createQuizSession({
    workspaceId: "ws",
    items: [
      { kind: "open", q: "Explain waves", rubric: "r" },
      { kind: "open", q: "Explain light", rubric: "r" },
    ],
  });
  const onFinish = vi.fn();
  const user = userEvent.setup();
  render(<QuizSession sessionId={session.id} onClose={() => {}} onFinish={onFinish} />);

  await user.type(await screen.findByRole("textbox"), "first");
  await user.click(screen.getByRole("button", { name: "Check answer" }));
  expect(await screen.findByRole("alert")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Retry grading" })).toBeEnabled();

  await user.click(screen.getByRole("button", { name: "Continue without grading" }));
  await user.type(screen.getByRole("textbox"), "second");
  await user.click(screen.getByRole("button", { name: "Check answer" }));
  await user.click(await screen.findByRole("button", { name: "Finish without grading" }));

  await waitFor(() => expect(onFinish).toHaveBeenCalled());
  const stored = await getQuizSession(session.id);
  expect(stored?.answers.map((a) => a.correct)).toEqual([null, null]);
  expect(stored?.finishedAt).toBeDefined();
});

it("keeps an unsubmitted draft across questions and after leaving the quiz", async () => {
  const session = await createQuizSession({
    workspaceId: "ws",
    items: [
      { kind: "open", q: "Explain waves", rubric: "r" },
      { kind: "open", q: "Explain light", rubric: "r" },
    ],
  });
  const onClose = vi.fn();
  const user = userEvent.setup();
  render(<QuizSession sessionId={session.id} onClose={onClose} onFinish={() => {}} />);

  await user.type(await screen.findByRole("textbox"), "half an idea");
  await user.click(screen.getByRole("button", { name: "Question 2" }));
  await user.type(screen.getByRole("textbox"), "other");
  await user.click(screen.getByRole("button", { name: "Question 1" }));
  expect(screen.getByRole("textbox")).toHaveValue("half an idea");

  await user.click(screen.getByRole("button", { name: /Back to quizzes/ }));
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  const stored = await getQuizSession(session.id);
  expect(stored?.answers.map((a) => (a.kind === "open" ? a.text : ""))).toEqual(["half an idea", "other"]);
});

const openPair = () =>
  createQuizSession({
    workspaceId: "ws",
    items: [
      { kind: "open", q: "Explain waves", rubric: "r" },
      { kind: "open", q: "Explain light", rubric: "r" },
    ],
  });
const storedTexts = async (id: string) =>
  (await getQuizSession(id))?.answers.map((a) => (a.kind === "open" ? a.text : ""));

it("stores a typed draft when the page is left through another link", async () => {
  const session = await openPair();
  const user = userEvent.setup();
  const view = render(<QuizSession sessionId={session.id} onClose={() => {}} onFinish={() => {}} />);

  await user.type(await screen.findByRole("textbox"), "not yet sent");
  view.unmount();

  await waitFor(async () => expect(await storedTexts(session.id)).toEqual(["not yet sent"]));
  expect((await getQuizSession(session.id))?.answers[0]?.correct).toBeNull();
});

it("stores an edited ungraded answer left through the question list before finishing", async () => {
  usePrefs.setState({ modelBindings: { ...usePrefs.getState().modelBindings, summary: "anthropic::claude-sonnet-4-6" } });
  const session = await openPair();
  const onFinish = vi.fn();
  const user = userEvent.setup();
  render(<QuizSession sessionId={session.id} onClose={() => {}} onFinish={onFinish} />);

  await user.type(await screen.findByRole("textbox"), "first");
  await user.click(screen.getByRole("button", { name: "Check answer" }));
  await screen.findByRole("button", { name: "Retry grading" });
  await user.type(screen.getByRole("textbox"), " and more");
  await user.click(screen.getByRole("button", { name: "Question 2" }));
  await waitFor(async () => expect(await storedTexts(session.id)).toEqual(["first and more"]));
  await user.type(screen.getByRole("textbox"), "second");
  await user.click(screen.getByRole("button", { name: "Check answer" }));
  await user.click(await screen.findByRole("button", { name: "Finish without grading" }));

  await waitFor(() => expect(onFinish).toHaveBeenCalled());
  expect(await storedTexts(session.id)).toEqual(["first and more", "second"]);
});

it("still treats a draft stored by navigation as a question to answer", async () => {
  usePrefs.setState({ modelBindings: { ...usePrefs.getState().modelBindings, summary: "anthropic::claude-sonnet-4-6" } });
  const session = await openPair();
  const user = userEvent.setup();
  render(<QuizSession sessionId={session.id} onClose={() => {}} onFinish={() => {}} />);

  await user.type(await screen.findByRole("textbox"), "half");
  await user.click(screen.getByRole("button", { name: "Question 2" }));
  await waitFor(async () => expect(await storedTexts(session.id)).toEqual(["half"]));
  await user.type(screen.getByRole("textbox"), "second");
  await user.click(screen.getByRole("button", { name: "Check answer" }));
  // The draft was never submitted, so the quiz must not offer to finish over it.
  await user.click(await screen.findByRole("button", { name: "Continue without grading" }));

  expect(screen.getByRole("textbox")).toHaveValue("half");
  expect(screen.getByRole("textbox")).not.toHaveAttribute("readonly");
  expect(screen.getByRole("button", { name: "Check answer" })).toBeEnabled();
  expect(screen.queryByRole("button", { name: /without grading/ })).not.toBeInTheDocument();
});

it("shows a draft that could not be stored while moving on", async () => {
  const session = await openPair();
  const user = userEvent.setup();
  render(<QuizSession sessionId={session.id} onClose={() => {}} onFinish={() => {}} />);

  await user.type(await screen.findByRole("textbox"), "half");
  const update = vi.spyOn(db.quizSessions, "update").mockRejectedValueOnce(new Error("disk full"));
  await user.click(screen.getByRole("button", { name: "Question 2" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("disk full");
  update.mockRestore();
});

it("does not write a draft back into a deleted quiz", async () => {
  const session = await openPair();
  const user = userEvent.setup();
  const view = render(<QuizSession sessionId={session.id} onClose={() => {}} onFinish={() => {}} />);

  await user.type(await screen.findByRole("textbox"), "gone");
  await db.quizSessions.delete(session.id);
  view.unmount();
  await new Promise((resolve) => setTimeout(resolve, 50));

  expect(await db.quizSessions.count()).toBe(0);
});

it("leads from a checked question back to its passage, and offers to explain only a mistake", async () => {
  const source = await createSource({ workspaceId: "ws", type: "pdf", title: "Optics", ingestStatus: "ready" });
  await addChunk({ id: "ck1", sourceId: source.id, workspaceId: "ws", index: 2, text: "Light bends.", tokenCount: 1 });
  const session = await createQuizSession({
    workspaceId: "ws", sourceId: source.id,
    // The second reference is what quizzes stored before passage ids were kept.
    items: ["ck1", "#2"].map((sourceChunkId, i) => ({ kind: "mcq", q: `Q${i}`, choices: ["Yes", "No"], correctIndex: 0, sourceChunkId })),
  });
  const user = userEvent.setup();
  render(<QuizSession sessionId={session.id} onClose={() => {}} onFinish={() => {}} />);
  const href = `/w/ws/read/${source.id}?chunk=ck1`;

  await user.click(await screen.findByRole("radio", { name: "Yes" }));
  await user.click(screen.getByRole("button", { name: "Check answer" }));
  expect(await screen.findByRole("link", { name: "Open in source" })).toHaveAttribute("href", href);
  expect(screen.queryByRole("button", { name: "Explain my mistake" })).not.toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Next" }));
  await user.click(await screen.findByRole("radio", { name: "No" }));
  await user.click(screen.getByRole("button", { name: "Check answer" }));
  expect(await screen.findByRole("button", { name: "Explain my mistake" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Open in source" })).toHaveAttribute("href", href);
});
