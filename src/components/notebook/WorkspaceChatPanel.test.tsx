import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps, ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { db } from "@/lib/db/schema";
import type { ChatMessageRecord, ChatThreadRecord, ChunkRecord, SourceRecord } from "@/lib/db/types";
import { WorkspaceChatPanel } from "./WorkspaceChatPanel";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("next-intl", () => {
  const t = (key: string) => key;
  return { useTranslations: () => t };
});
vi.mock("@/i18n/IntlProvider", () => {
  const pick = (_tr: string, en: string) => en;
  return { useLocalePick: () => pick };
});
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/notebook/ContextBar", () => ({ ContextBar: () => null }));
vi.mock("@/components/obsidian/VaultChatScope", () => ({
  VaultConsentBanner: (): ReactNode => null,
  VaultScopePicker: () => null,
}));
vi.mock("@/components/obsidian/useOpenPassage", () => ({ useOpenPassage: () => vi.fn() }));

beforeEach(async () => {
  await db.delete();
  await db.open();
  push.mockReset();
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

function message(id: string, role: "user" | "assistant", content: string, extra: Partial<ChatMessageRecord> = {}): ChatMessageRecord {
  return { id, threadId: "thr", workspaceId: "ws", role, content, createdAt: 1, ...extra };
}

const thread: ChatThreadRecord = {
  id: "thr", workspaceId: "ws", title: "Optics chat", pinned: false, scope: "workspace", createdAt: 1, updatedAt: 1,
};

function props(over: Partial<ComponentProps<typeof WorkspaceChatPanel>> = {}): ComponentProps<typeof WorkspaceChatPanel> {
  return {
    workspaceId: "ws", threads: [thread], activeThreadId: "thr", selectThread: vi.fn(), newThread: vi.fn(),
    messages: [], chunks: [], chatStatus: { kind: "idle" }, contextScopes: ["sources"], setContextScopes: vi.fn(),
    webSearchEnabled: false, setWebSearchEnabled: vi.fn(), sendMessage: vi.fn(), cancelStream: vi.fn(),
    retry: vi.fn(), fork: vi.fn(), ...over,
  };
}

it("keeps the draft until the send is accepted", async () => {
  const user = userEvent.setup();
  let accept: (() => void) | undefined;
  const sendMessage = vi.fn((_text: string, onAccepted?: () => void) => { accept = onAccepted; });
  render(<WorkspaceChatPanel {...props({ sendMessage })} />);
  const composer = screen.getByRole("textbox", { name: "composer_label" });
  await user.type(composer, "Why?{Enter}");
  expect(composer).toHaveValue("Why?");
  accept!();
  await waitFor(() => expect(composer).toHaveValue(""));
});

it("offers Retry only on the last turn", async () => {
  const user = userEvent.setup();
  render(<WorkspaceChatPanel {...props({ messages: [
    message("u1", "user", "One"), message("a1", "assistant", "First"),
    message("u2", "user", "Two"), message("a2", "assistant", "Second"),
  ] })} />);
  const menus = screen.getAllByRole("button", { name: "Message menu" });
  await user.click(menus[1]!);
  expect(screen.queryByRole("menuitem", { name: "retry" })).not.toBeInTheDocument();
  await user.click(menus[3]!);
  expect(screen.getByRole("menuitem", { name: "retry" })).toBeInTheDocument();
});

it("opens the cited source at the cited passage", async () => {
  const user = userEvent.setup();
  const chunk = (id: string, sourceId: string) =>
    ({ id, sourceId, workspaceId: "ws", index: 0, section: "Results", text: "x", tokenCount: 1, createdAt: 1 }) as ChunkRecord;
  const source = (id: string, title: string) =>
    ({ id, workspaceId: "ws", type: "pdf", title, ingestStatus: "ready", createdAt: 1, updatedAt: 1 }) as SourceRecord;
  render(<WorkspaceChatPanel {...props({
    messages: [message("a1", "assistant", "See [§Second Paper · Results].")],
    chunks: [chunk("c1", "s1"), chunk("c2", "s2")],
    sources: [source("s1", "First Paper"), source("s2", "Second Paper")],
  })} />);
  await user.click(screen.getByRole("button", { name: "Second Paper · Results" }));
  expect(push).toHaveBeenCalledWith("/w/ws/read/s2?chunk=c2");
});

it("opens a web citation", async () => {
  const user = userEvent.setup();
  render(<WorkspaceChatPanel {...props({ messages: [message("a1", "assistant", "Answer", {
    webSearchUsed: true,
    webCitations: [{ messageBlockIndex: 0, result: { url: "https://example.org/a", title: "Example page", snippet: "Snippet text", provider: "anthropic" } }],
  })] })} />);
  await user.click(screen.getByRole("button", { name: /Sources \(1\)/ }));
  await user.click(screen.getByTestId("web-citation-chip"));
  expect(await screen.findByRole("dialog")).toHaveTextContent("Snippet text");
});

it("renames, pins and deletes a chat after confirmation", async () => {
  await db.chatThreads.add(thread);
  await db.chatMessages.add(message("u1", "user", "Hello"));
  const user = userEvent.setup();
  render(<WorkspaceChatPanel {...props()} />);
  const menu = () => screen.getByRole("button", { name: "Thread menu", hidden: true });

  await user.click(menu());
  await user.click(screen.getByRole("menuitem", { name: "pin", hidden: true }));
  await waitFor(async () => expect((await db.chatThreads.get("thr"))?.pinned).toBe(true));

  await user.click(menu());
  await user.click(screen.getByRole("menuitem", { name: "rename", hidden: true }));
  const input = screen.getByDisplayValue("Optics chat");
  await user.clear(input);
  await user.type(input, "Lenses{Enter}");
  await waitFor(async () => expect((await db.chatThreads.get("thr"))?.title).toBe("Lenses"));

  await user.click(menu());
  await user.click(screen.getByRole("menuitem", { name: "delete", hidden: true }));
  expect(await db.chatThreads.count()).toBe(1);
  await user.type(screen.getByRole("textbox", { name: /Type 'delete'/ }), "delete");
  await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "delete" }));
  await waitFor(async () => expect(await db.chatThreads.count()).toBe(0));
  expect(await db.chatMessages.count()).toBe(0);
});

it("hides the answer being replaced while the new one streams", () => {
  const messages = [
    message("u1", "user", "Question"),
    message("a1", "assistant", "Old answer"),
    message("a2", "assistant", "New partial"),
  ];
  const { rerender } = render(
    <WorkspaceChatPanel {...props({ messages, chatStatus: { kind: "streaming", messageId: "a2", replacing: ["a1"] } })} />,
  );
  expect(screen.getByText("New partial")).toBeInTheDocument();
  expect(screen.queryByText("Old answer")).not.toBeInTheDocument();

  rerender(<WorkspaceChatPanel {...props({ messages, chatStatus: { kind: "idle" } })} />);
  expect(screen.getByText("Old answer")).toBeInTheDocument();
});
