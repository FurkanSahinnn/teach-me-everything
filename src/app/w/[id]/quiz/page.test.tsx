// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { createQuizSession } from "@/lib/db/quiz-sessions";
import { db } from "@/lib/db/schema";
import { createSource } from "@/lib/db/sources";
import { createWorkspace } from "@/lib/db/workspaces";
import QuizPage from "./page";

let search = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
  notFound: () => { throw new Error("not found"); },
}));
vi.mock("@/lib/utils/route-params", () => ({ useRouteParams: () => ({ id: "ws" }) }));
vi.mock("@/components/shell/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));

beforeEach(async () => {
  await db.delete();
  await db.open();
  await createWorkspace({ id: "ws", name: "Fizik", color: "#000", initials: "F" });
});
afterEach(async () => {
  cleanup();
  search = "";
  await db.delete();
});

it("opens the quiz named in the address, as the folder study flow links to it", async () => {
  const session = await createQuizSession({
    workspaceId: "ws",
    items: [{ kind: "mcq", q: "Foton enerjisi neye bağlı?", choices: ["Frekans", "Kütle", "Renk", "Ses"], correctIndex: 0 }],
  });
  search = "session=" + session.id;

  render(<QuizPage />);

  expect(await screen.findByText("Foton enerjisi neye bağlı?")).toBeInTheDocument();
});

it("starts on the setup screen without a session in the address", async () => {
  render(<QuizPage />);

  expect(await screen.findByRole("heading", { name: "New quiz" })).toBeInTheDocument();
});

it("names the notes folder of a quiz made from notes in the history", async () => {
  await createQuizSession({
    workspaceId: "ws",
    items: [{ kind: "mcq", q: "Foton?", choices: ["a", "b", "c", "d"], correctIndex: 0 }],
    notesOrigin: { folderId: "f", folderPath: "Kasa/Fizik", noteIds: ["n1"], presetId: "anthropic" },
  });

  render(<QuizPage />);

  expect(await screen.findByText("Kasa/Fizik")).toBeInTheDocument();
});

it("preselects the source named in the address", async () => {
  const first = await createSource({ workspaceId: "ws", type: "pdf", title: "First", ingestStatus: "ready" });
  await createSource({ workspaceId: "ws", type: "pdf", title: "Second", ingestStatus: "ready" });
  search = "source=" + first.id;

  render(<QuizPage />);

  await waitFor(() => expect((screen.getByRole("combobox", { name: /source/i }) as HTMLSelectElement).value).toBe(first.id));
});
