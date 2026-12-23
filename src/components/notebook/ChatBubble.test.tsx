import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatBubble } from "./ChatBubble";
import type { ChatMessageRecord } from "@/lib/db/types";
import { fetchImageUrl } from "@/lib/markdown/fetch-image";
import type { Passage } from "@/lib/obsidian/types";

vi.mock("@/lib/markdown/fetch-image", () => ({ fetchImageUrl: vi.fn() }));
vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
afterEach(cleanup);

it("can change from an ordinary message to a tool message and back without changing hook order", () => {
  const message: ChatMessageRecord = {
    id: "message", threadId: "thread", workspaceId: "workspace", role: "assistant",
    content: "First answer", createdAt: 1,
  };
  const props = { chunks: [], isStreaming: false, onJumpCitation: vi.fn() };
  const { rerender } = render(<ChatBubble {...props} message={message} />);
  expect(screen.getByText("First answer")).toBeInTheDocument();
  rerender(<ChatBubble {...props} message={{ ...message, role: "tool", content: "Tool result" }} />);
  expect(screen.queryByText("First answer")).not.toBeInTheDocument();
  rerender(<ChatBubble {...props} message={{ ...message, content: "Second answer" }} />);
  expect(screen.getByText("Second answer")).toBeInTheDocument();
});

const excerpts: Passage[] = [
  { id: "n1", path: "Fizik/Giriş.md", line: 2, text: "Foton enerjisi frekans ile artar." },
  { id: "n2", path: "Fizik/Dalga.md", line: 0, text: "Dalga boyu kısaldıkça enerji artar." },
];

function vaultAnswer(content: string): ChatMessageRecord {
  return {
    id: "answer", threadId: "thread", workspaceId: "workspace", role: "assistant",
    content, createdAt: 1, vaultExcerpts: excerpts,
  };
}

it("opens the saved excerpt when its vault citation is clicked", async () => {
  const user = userEvent.setup();
  const onJumpVaultExcerpt = vi.fn();
  render(
    <ChatBubble
      message={vaultAnswer("Enerji artar [§vault:2].")}
      chunks={[]}
      isStreaming={false}
      onJumpCitation={vi.fn()}
      onJumpVaultExcerpt={onJumpVaultExcerpt}
    />,
  );

  await user.click(screen.getByRole("button", { name: "2 · Dalga" }));

  expect(onJumpVaultExcerpt).toHaveBeenCalledWith(excerpts[1]);
});

it("disables a vault citation whose number was never sent", () => {
  render(
    <ChatBubble
      message={vaultAnswer("Uydurma [§vault:3].")}
      chunks={[]}
      isStreaming={false}
      onJumpCitation={vi.fn()}
      onJumpVaultExcerpt={vi.fn()}
    />,
  );

  expect(screen.getByRole("button", { name: "vault:3" })).toBeDisabled();
});

it("lists exactly the excerpts that were sent with the answer", async () => {
  const user = userEvent.setup();
  const onJumpVaultExcerpt = vi.fn();
  render(
    <ChatBubble
      message={vaultAnswer("Enerji artar [§vault:1].")}
      chunks={[]}
      isStreaming={false}
      onJumpCitation={vi.fn()}
      onJumpVaultExcerpt={onJumpVaultExcerpt}
    />,
  );

  await user.click(screen.getByRole("button", { name: "Sent from your vault (2)" }));

  expect(screen.getByText("Foton enerjisi frekans ile artar.")).toBeInTheDocument();
  expect(screen.getByText("Dalga boyu kısaldıkça enerji artar.")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "[1] Fizik/Giriş.md:3" }));
  expect(onJumpVaultExcerpt).toHaveBeenCalledWith(excerpts[0]);
});

function answer(content: string): ChatMessageRecord {
  return { id: "m", threadId: "t", workspaceId: "w", role: "assistant", content, createdAt: 1 };
}
const base = { chunks: [], isStreaming: false, onJumpCitation: vi.fn() };

it("loads a remote image only when the reader asks for it", async () => {
  const user = userEvent.setup();
  const { container } = render(
    <ChatBubble {...base} message={answer("![chart](https://tracker.example/p.png?secret=1)")} />,
  );
  expect(container.querySelector("img")).toBeNull();
  expect(fetchImageUrl).not.toHaveBeenCalled();

  vi.mocked(fetchImageUrl).mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce("blob:chart");
  await user.click(screen.getByRole("button", { name: /Load image from tracker\.example/ }));
  await user.click(await screen.findByRole("button", { name: /Could not load .*tracker\.example/ }));

  expect(await screen.findByRole("img", { name: "chart" })).toHaveAttribute("src", "blob:chart");
  expect(fetchImageUrl).toHaveBeenLastCalledWith("https://tracker.example/p.png?secret=1");
});

it("opens a protocol-relative link outside the app window", () => {
  render(<ChatBubble {...base} message={answer("[here](//evil.example/x)")} />);
  expect(screen.getByRole("link", { name: "here" })).toHaveAttribute("target", "_blank");
});

it("adds and removes Retry when the turn stops being the last one", async () => {
  const user = userEvent.setup();
  const message = answer("Text");
  const { rerender } = render(<ChatBubble {...base} message={message} onRetry={vi.fn()} />);
  await user.click(screen.getByRole("button", { name: "Message menu" }));
  expect(screen.getByRole("menuitem", { name: "retry" })).toBeInTheDocument();
  rerender(<ChatBubble {...base} message={message} />);
  expect(screen.queryByRole("menuitem", { name: "retry" })).not.toBeInTheDocument();
});

it("hides a JSON tool block while it streams but keeps an ordinary one", () => {
  const { container } = render(
    <ChatBubble
      {...base}
      isStreaming
      message={answer('```json\n{"a": 1}\n```\nThen:\n```json\n{"tool": "search_sources", "args": {')}
    />,
  );
  expect(container).toHaveTextContent('{"a": 1}');
  expect(container).not.toHaveTextContent("search_sources");
});
