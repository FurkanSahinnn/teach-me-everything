import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { VaultConsentBanner, VaultScopePicker } from "./VaultChatScope";
import type { NoteRecord } from "@/lib/db/types";
import type { Vault } from "@/lib/obsidian/types";

const vaults: Vault[] = [{
  id: "ov", workspaceId: "ws", name: "Kasa", sourceKey: "k", root: null, linked: false, lastSync: 1, missing: [],
  selection: { excluded: [], attachments: true },
}];
function vaultNote(id: string, path: string): NoteRecord {
  return {
    id, workspaceId: "ws", title: path, path, content: "x", folderId: null, tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
    obsidian: { vaultId: "ov", runId: "r", path, hash: "h", aliases: [], refs: [], linked: true },
  };
}
const notes = [vaultNote("a", "Fizik/Giriş.md"), vaultNote("b", "Fizik/Dalga.md"), vaultNote("c", "Kimya/Bağ.md")];

vi.mock("@/lib/db/hooks", () => ({
  useObsidianVaults: () => vaults,
  useNotesByWorkspace: () => notes,
}));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/ai/model-options", () => ({
  findChatOption: () => ({ presetId: "openai", modelId: "gpt-test", label: "OpenAI · gpt-test" }),
}));
afterEach(cleanup);

const FIZIK = { vaultId: "ov", folder: "Fizik", ids: [] };

describe("VaultConsentBanner", () => {
  it("names the provider, the scope and its note count, and approves on Allow", async () => {
    const user = userEvent.setup();
    const onAllow = vi.fn();
    render(<VaultConsentBanner workspaceId="ws" scope={FIZIK} historyOnly={false} locked={false} onAllow={onAllow} onDismiss={vi.fn()} />);

    const banner = screen.getByRole("region", { name: "Approve vault excerpts" });
    expect(banner).toHaveTextContent("OpenAI · gpt-test");
    expect(banner).toHaveTextContent("Kasa / Fizik (2 notes)");
    await user.click(screen.getByText("Notes in scope"));
    expect(screen.getByText("Fizik/Giriş.md")).toBeInTheDocument();
    expect(screen.queryByText("Kimya/Bağ.md")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Allow for this chat" }));
    expect(onAllow).toHaveBeenCalledTimes(1);
  });

  it("explains that earlier answers would go to the new provider when only history needs approval", async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    render(<VaultConsentBanner workspaceId="ws" scope={FIZIK} historyOnly locked onAllow={vi.fn()} onDismiss={onDismiss} />);

    expect(screen.getByRole("region", { name: "Approve vault excerpts" }))
      .toHaveTextContent("Earlier answers in this chat are based on your vault notes");
    await user.click(screen.getByRole("button", { name: "New chat" }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe("VaultScopePicker", () => {
  it("narrows the scope to a folder and clears the note selection", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<VaultScopePicker workspaceId="ws" scope={{ vaultId: "ov", folder: "", ids: ["c"] }} onChange={onChange} disabled={false} locked={false} onNewChat={vi.fn()} />);

    await user.selectOptions(screen.getByRole("combobox", { name: "Folder" }), "Fizik");

    expect(onChange).toHaveBeenCalledWith(FIZIK);
  });

  it("keeps the scope fixed once the chat has vault answers and offers a new chat", async () => {
    const user = userEvent.setup();
    const onNewChat = vi.fn();
    render(<VaultScopePicker workspaceId="ws" scope={FIZIK} onChange={vi.fn()} disabled={false} locked onNewChat={onNewChat} />);

    expect(screen.getByRole("combobox", { name: "Folder" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "New chat" }));
    expect(onNewChat).toHaveBeenCalledTimes(1);
  });
});
