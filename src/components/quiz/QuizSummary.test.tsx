// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createQuizSession, finishQuizSession, getQuizSession, saveQuizAnswer } from "@/lib/db/quiz-sessions";
import { db } from "@/lib/db/schema";
import { usePrefs } from "@/stores/prefs";
import { QuizSummary } from "./QuizSummary";

const mocks = vi.hoisted(() => ({ eval: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/ai/quiz-eval", () => ({ runQuizEval: mocks.eval }));

const initial = usePrefs.getState();
beforeEach(async () => {
  await db.delete();
  await db.open();
  usePrefs.setState({
    customEndpoints: [{ id: "lan", label: "LAN", baseUrl: "http://localhost:11434/v1" }] as never,
    modelBindings: { ...initial.modelBindings, summary: "custom:lan::llama3" },
  });
});
afterEach(async () => {
  cleanup();
  usePrefs.setState({ customEndpoints: [], modelBindings: initial.modelBindings });
  await db.delete();
});

it("says how many answers were left ungraded and can grade them afterwards", async () => {
  const session = await createQuizSession({
    workspaceId: "ws",
    items: [
      { kind: "mcq", q: "Pick", choices: ["a", "b", "c", "d"], correctIndex: 0 },
      { kind: "open", q: "Explain", rubric: "r" },
    ],
  });
  await saveQuizAnswer(session.id, 0, { kind: "mcq", selectedIndex: 0 });
  await saveQuizAnswer(session.id, 1, { kind: "open", text: "my text" });
  await finishQuizSession(session.id, 1, { allowUngraded: true });
  mocks.eval.mockResolvedValue({ correct: false, feedback: "Missing detail." });
  const user = userEvent.setup();
  render(<QuizSummary sessionId={session.id} onClose={() => {}} onRetry={() => {}} />);

  expect(await screen.findByText(/1 of 2 correct · 1 not graded/)).toBeInTheDocument();
  await user.click(screen.getByText("Explain"));
  await user.click(screen.getByRole("button", { name: "Grade now" }));

  await waitFor(async () => expect((await getQuizSession(session.id))?.score).toBe(0.5));
  expect(screen.queryByText(/not graded/i)).not.toBeInTheDocument();
});
