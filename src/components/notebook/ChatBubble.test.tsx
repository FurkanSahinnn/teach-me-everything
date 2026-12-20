import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ChatBubble } from "./ChatBubble";
import type { ChatMessageRecord } from "@/lib/db/types";
import type { Passage } from "@/lib/obsidian/types";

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
