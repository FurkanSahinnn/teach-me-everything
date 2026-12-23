// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StreamEvent } from "@/lib/ai/providers/types";
import { db } from "@/lib/db/schema";
import { createWorkspace } from "@/lib/db/workspaces";
import { usePrefs } from "@/stores/prefs";

const sent: unknown[] = [];
const toast = vi.fn();
let keyless = true;
let presetId = "openai";
let gate: Promise<void> = Promise.resolve();
let script: StreamEvent[] = [];
let workspaceId = "";
/** Holds the stream open after its first event. */
let after: Promise<void> | null = null;
const search = new URLSearchParams("tab=chat");

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => search,
}));
vi.mock("@/lib/utils/route-params", () => ({ useRouteParams: () => ({ id: workspaceId, sourceId: "src" }) }));
vi.mock("next/dynamic", () => ({ default: () => () => null }));
vi.mock("next-intl", () => {
  const t = (key: string) => key;
  return { useTranslations: () => t };
});
vi.mock("@/i18n/IntlProvider", () => {
  const pick = (_tr: string, en: string) => en;
  return { useLocalePick: () => pick };
});
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/components/shell/AppShell", () => ({ AppShell: ({ children }: { children: ReactNode }) => children }));
vi.mock("@/components/shell/TweaksPanel", () => ({ TweaksPanel: () => null }));
vi.mock("@/components/notebook/ReaderLayout", () => ({
  ReaderLayout: ({ reader, chat }: { reader: ReactNode; chat: ReactNode }) => <>{reader}{chat}</>,
}));
vi.mock("@/components/flashcards/GenerateBatchModal", () => ({ GenerateBatchModal: () => null }));
vi.mock("@/components/study/SaveJournalEntryModal", () => ({ SaveJournalEntryModal: () => null }));
vi.mock("@/lib/ai/providers/registry", () => ({
  getChatProvider: () => ({
    streamChat: (payload: unknown) => {
      sent.push(payload);
      const events = script;
      const wait = gate;
      return {
        abort: vi.fn(),
        events: (async function* (): AsyncGenerator<StreamEvent> {
          await wait;
          const [first, ...rest] = events;
          if (first) yield first;
          await after;
          yield* rest;
        })(),
      };
    },
  }),
  getEmbedProvider: () => { throw new Error("no embeddings in this test"); },
}));
vi.mock("@/lib/ai/model-options", () => ({
  findChatOption: () => ({ presetId, modelId: "fake-model", label: "OpenAI · fake" }),
}));
vi.mock("@/lib/ai/anthropic-credential", async (original) => {
  const actual = await original<typeof import("@/lib/ai/anthropic-credential")>();
  return {
    ...actual,
    resolvePresetEndpoint: (id: string) =>
      id.startsWith("custom:") ? actual.resolvePresetEndpoint(id) : { baseUrl: "", keyless },
    resolveAnthropicCredential: async () => null,
  };
});
vi.mock("@/lib/db/api-keys-repo", () => ({ getApiKey: async () => null }));

class NoopResizeObserver { observe() {} unobserve() {} disconnect() {} }
vi.stubGlobal("ResizeObserver", NoopResizeObserver);

const { default: NotebookReaderPage } = await import("./page");

const ALL = ["First question", "Old answer"];

async function stored(): Promise<string[]> {
  return (await db.chatMessages.orderBy("createdAt").toArray()).map((m) => m.content);
}

beforeEach(async () => {
  await db.delete();
  await db.open();
  sent.length = 0;
  toast.mockReset();
  keyless = true;
  presetId = "openai";
  gate = Promise.resolve();
  after = null;
  script = [{ kind: "text", delta: "New answer" }, { kind: "stop" }];
  workspaceId = (await createWorkspace({ name: "Ws", color: "#000", initials: "W" })).id;
  await db.sources.add({
    id: "src", workspaceId, type: "pdf", title: "Optics", ingestStatus: "ready", embeddingStatus: "missing",
    createdAt: 1, updatedAt: 1,
  });
  await db.chunks.add({
    id: "c1", sourceId: "src", workspaceId, index: 0, section: "Waves",
    text: "# Refraction\n\nLight **bends** when it enters glass.", tokenCount: 10, createdAt: 1,
  });
  await db.chatThreads.add({
    id: "thr", workspaceId, sourceId: "src", title: "T", pinned: false, scope: "source", createdAt: 1, updatedAt: 1,
  });
  await db.chatMessages.bulkAdd([
    { id: "u1", threadId: "thr", workspaceId, role: "user", content: "First question", createdAt: 1 },
    { id: "a1", threadId: "thr", workspaceId, role: "assistant", content: "Old answer", createdAt: 2 },
  ]);
});

afterEach(async () => {
  cleanup();
  window.getSelection()?.removeAllRanges();
  await db.delete();
});

async function openReader() {
  const user = userEvent.setup();
  render(<NotebookReaderPage />);
  await screen.findByText("Old answer");
  const composer = await screen.findByRole("textbox", { name: "bir_sey_sor" });
  return { user, composer };
}

async function retryLast(user: ReturnType<typeof userEvent.setup>) {
  const menus = screen.getAllByRole("button", { name: "Message menu" });
  await user.click(menus[menus.length - 1]!);
  await user.click(screen.getByRole("menuitem", { name: "retry" }));
}

describe("reader retry", () => {
  it("works with a custom server on this network that needs no key", async () => {
    usePrefs.setState({ customEndpoints: [{
      id: "home", label: "Home server", baseUrl: "http://192.168.1.20:8080/v1", family: "openai-compat", hasKey: false, createdAt: 1,
    }] });
    presetId = "custom:home";
    const { user } = await openReader();
    await retryLast(user);
    await screen.findByText("New answer");
    expect(sent[0]).toMatchObject({ apiKey: "" });
  });

  it("keeps the question and answer when no API key is configured", async () => {
    keyless = false;
    const { user } = await openReader();
    await retryLast(user);
    await screen.findByRole("alert");
    expect(await stored()).toEqual(ALL);
  });

  it("keeps the old answer when the request fails before any text", async () => {
    script = [{ kind: "error", status: 500, message: "boom" }];
    const { user } = await openReader();
    await retryLast(user);
    await screen.findByRole("alert");
    expect(await stored()).toEqual(ALL);
  });

  it("replaces the last answer once the new one arrives", async () => {
    const { user } = await openReader();
    await retryLast(user);
    await waitFor(async () => expect(await stored()).toEqual(["First question", "New answer"]));
  });
});

describe("reader retry that does not finish", () => {
  it("keeps the old answer when the request fails after the first text", async () => {
    script = [{ kind: "text", delta: "Half an ans" }, { kind: "error", status: 500, message: "boom" }];
    const { user } = await openReader();
    await retryLast(user);
    await screen.findByRole("alert");
    await screen.findByText("Old answer");
    expect(await stored()).toEqual(ALL);
  });

  it("hides the old answer while streaming and restores it on Stop", async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    script = [{ kind: "text", delta: "Half an ans" }, { kind: "stop" }];
    after = hold;
    const { user } = await openReader();
    await retryLast(user);
    await screen.findByText("Half an ans");
    expect(screen.queryByText("Old answer")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /durdur|stop|cancel/i }));
    await act(async () => { release(); });

    await screen.findByText("Old answer");
    await waitFor(async () => expect(await stored()).toEqual(ALL));
  });
});

describe("reader composer", () => {
  it("keeps the typed question when it cannot be sent", async () => {
    keyless = false;
    const { user, composer } = await openReader();
    await user.type(composer, "Why?{Enter}");
    await screen.findByRole("alert");
    expect(composer).toHaveValue("Why?");
  });

  it("keeps what was typed when Enter is pressed during a reply", async () => {
    let release!: () => void;
    gate = new Promise<void>((resolve) => { release = resolve; });
    const { user, composer } = await openReader();
    await user.type(composer, "One{Enter}");
    await waitFor(() => expect(composer).toHaveValue(""));
    await waitFor(() => expect(sent).toHaveLength(1));
    await user.type(composer, "Two{Enter}");
    expect(composer).toHaveValue("Two");
    await act(async () => { release(); });
  });
});

function select(element: Element) {
  const range = document.createRange();
  range.selectNodeContents(element);
  range.getBoundingClientRect = () => ({ left: 0, right: 10, top: 10, bottom: 20, width: 10, height: 10 }) as DOMRect;
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
  act(() => {
    element.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0 }));
  });
}

async function selectPassage() {
  const view = await openReader();
  const paragraph = document.querySelector("[data-reader-scroll] p")!;
  select(paragraph);
  await screen.findByRole("toolbar");
  return view;
}

const PASSAGE = "Light bends when it enters glass.";

describe("reader selection toolbar", () => {
  it("stores a highlight, marks it in the text and lists it", async () => {
    const { user } = await selectPassage();
    await user.click(screen.getByRole("button", { name: "highlight" }));
    await waitFor(async () => expect(await db.highlights.toArray()).toMatchObject([
      { sourceId: "src", chunkId: "c1", text: PASSAGE },
    ]));
    await waitFor(() => expect(
      [...document.querySelectorAll("mark[data-highlight]")].map((m) => m.textContent).join(""),
    ).toBe(PASSAGE));
    await user.click(screen.getByRole("button", { name: /icindekiler/ }));
    expect(screen.getByRole("menu")).toHaveTextContent(PASSAGE);
  });

  it("appends the selection to the document note", async () => {
    await db.notes.add({
      id: "n1", workspaceId, readerSourceId: "src", title: "Mine", path: "Mine.md", content: "# Mine\n\nKept line.",
      folderId: null, tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
    });
    const { user } = await selectPassage();
    await user.click(screen.getByRole("button", { name: "not" }));
    await waitFor(async () => expect((await db.notes.get("n1"))?.content).toBe(`# Mine\n\nKept line.\n\n> ${PASSAGE}\n`));
  });

  it("creates the document note when there is none", async () => {
    const { user } = await selectPassage();
    await user.click(screen.getByRole("button", { name: "not" }));
    await waitFor(async () => expect(await db.notes.toArray()).toMatchObject([
      { readerSourceId: "src", content: `# Notes on Optics\n\n> ${PASSAGE}\n` },
    ]));
  });

  it("opens the card editor with the selection as the answer", async () => {
    const { user } = await selectPassage();
    await user.click(screen.getByRole("button", { name: "karta_ekle" }));
    expect(await screen.findByDisplayValue(PASSAGE)).toBeInTheDocument();
    await user.type(screen.getByLabelText("question_label"), "Why?");
    await user.click(screen.getByRole("button", { name: "save" }));
    await waitFor(async () => expect(await db.flashcards.toArray()).toMatchObject([
      { workspaceId, sourceId: "src", question: "Why?", answer: PASSAGE },
    ]));
    expect((await db.flashcards.toArray())[0]?.generatedFrom).toBeUndefined();
  });

  it("asks about the selection with the keyboard shortcut", async () => {
    const { user } = await selectPassage();
    await user.keyboard("{Control>}{Shift>}A{/Shift}{/Control}");
    await waitFor(() => expect(screen.queryByRole("toolbar")).not.toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Remove quote" })).toBeInTheDocument();
  });
});

describe("reader outline and transcript", () => {
  it("jumps to a heading from the contents list", async () => {
    const scrolled: string[] = [];
    Element.prototype.scrollIntoView = function scrollIntoView() { scrolled.push(this.id); };
    const { user } = await openReader();
    await user.click(screen.getByRole("button", { name: /icindekiler/ }));
    await user.click(screen.getByRole("menuitem", { name: "Refraction" }));
    expect(scrolled).toEqual(["reader-heading-c1-0"]);
  });

  it("reports a failed highlight extraction", async () => {
    await db.highlights.add({
      id: "h1", sourceId: "src", workspaceId, chunkId: "c1", text: "Light", color: "red",
      spanStart: 0, spanEnd: 5, createdAt: 1, updatedAt: 1,
    });
    const { user } = await openReader();
    await user.click(screen.getByRole("button", { name: /icindekiler/ }));
    const add = vi.spyOn(db.notes, "add").mockRejectedValueOnce(new Error("disk full"));
    await user.click(await screen.findByTestId("highlight-extract-note"));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "error" })));
    add.mockRestore();
  });

  it("leaves the transcript where the reader scrolled it while a reply streams", async () => {
    const { user, composer } = await openReader();
    const list = screen.getByTestId("reader-transcript");
    let height = 1000;
    Object.defineProperty(list, "scrollHeight", { get: () => height });
    Object.defineProperty(list, "clientHeight", { get: () => 200 });
    list.scrollTop = 100;
    act(() => { list.dispatchEvent(new Event("scroll", { bubbles: true })); });
    height = 1400;
    await act(async () => {
      await db.chatMessages.update("a1", { content: "Old answer, extended" });
    });
    await screen.findByText("Old answer, extended");
    expect(list.scrollTop).toBe(100);
    // Sending is a request to see the reply.
    await user.type(composer, "Next{Enter}");
    await waitFor(() => expect(list.scrollTop).toBe(1400));
  });

  it("shows no internal wording when a source has no content yet", async () => {
    await db.chunks.clear();
    await openReader();
    expect(document.body.textContent).not.toMatch(/Phase 2|pipeline|worker/i);
    expect(screen.getByRole("button", { name: "Open chats" })).toBeInTheDocument();
  });
});
