import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ChatRequest, StreamEvent } from "@/lib/ai/providers/types";
import { db } from "@/lib/db/schema";
import type { NoteFolderRecord, NoteRecord } from "@/lib/db/types";
import { FolderStudyModal } from "./FolderStudyModal";

const push = vi.fn();
const requests: ChatRequest[] = [];
let reply = "";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
// Boundaries: the stored key and the provider that would receive the notes.
vi.mock("@/lib/ai/anthropic-credential", () => ({
  resolveChatCredentialForPreset: async () => ({ apiKey: "test-key" }),
  resolvePresetEndpoint: () => ({ keyless: false }),
}));
vi.mock("@/lib/ai/providers/registry", () => ({
  getChatProvider: () => ({
    streamChat: (request: ChatRequest) => {
      requests.push(request);
      const text = reply;
      return {
        abort: () => {},
        events: (async function* (): AsyncGenerator<StreamEvent> {
          yield { kind: "text", delta: text };
          yield { kind: "stop" };
        })(),
      };
    },
  }),
}));

const FIZIK_TEXT = "Foton enerjisi frekans ile artar.";
const OPTIK_TEXT = "Işık bir dalgadır.";

function folder(id: string, parentId: string | null, path: string): NoteFolderRecord {
  return { id, workspaceId: "ws", parentId, name: path.split("/").pop()!, path, createdAt: 1 };
}
function note(id: string, folderId: string, vaultPath: string, content: string, missing = false): NoteRecord {
  return {
    id, workspaceId: "ws", folderId, title: id, path: "Kasa/" + vaultPath, content, tags: [], wikilinks: [], createdAt: 1, updatedAt: 1,
    obsidian: { vaultId: "v", runId: "r", path: vaultPath, hash: "h", aliases: [], refs: [], linked: true, ...(missing ? { missing } : {}) },
  };
}

beforeEach(async () => {
  push.mockReset();
  requests.length = 0;
  reply = JSON.stringify({ cards: [{ question: "Foton enerjisi neye bağlı?", answer: "Frekansa", sourceChunkId: "#2" }] });
  await db.delete();
  await db.open();
  await db.noteFolders.bulkAdd([
    folder("kasa", null, "Kasa"), folder("fizik", "kasa", "Kasa/Fizik"),
    folder("optik", "fizik", "Kasa/Fizik/Optik"), folder("kimya", "kasa", "Kasa/Kimya"),
  ]);
  await db.notes.bulkAdd([
    note("giris", "fizik", "Fizik/Giriş.md", "---\ngizli: PROPS_PRIVATE\n---\n# Özet\n\n" + FIZIK_TEXT),
    note("isik", "optik", "Fizik/Optik/Işık.md", OPTIK_TEXT),
    note("kayip", "fizik", "Fizik/Kayıp.md", "Eski metin", true),
    note("kimya", "kimya", "Kimya/Giriş.md", "Foton CHEMISTRY_PRIVATE"),
  ]);
});
afterEach(async () => {
  cleanup();
  await db.delete();
});

function review() {
  return screen.findByRole("region", { name: "What will be sent" });
}

describe("FolderStudyModal", () => {
  it("shows the provider, the notes and the estimated size before anything is sent", async () => {
    render(<FolderStudyModal workspaceId="ws" folderId="fizik" onClose={() => {}} />);

    const box = await review();
    expect(box).toHaveTextContent("Anthropic · claude-sonnet-4-6");
    expect(box).toHaveTextContent(/2 notes · 3 passages · ~\d+ tokens/);
    expect(box).toHaveTextContent(/properties \(YAML\) and attachments are not sent/);
    expect(within(box).getByText("Not found in the vault")).toBeInTheDocument();
    expect(requests).toEqual([]);
  });

  it("sends only the checked notes of the folder after approval and proposes linked cards", async () => {
    const user = userEvent.setup();
    render(<FolderStudyModal workspaceId="ws" folderId="fizik" onClose={() => {}} />);
    const box = await review();
    const before = box.textContent;

    await user.click(within(box).getByRole("checkbox", { name: /Fizik\/Optik\/Işık\.md/ }));
    expect(box).toHaveTextContent(/1 note · 2 passages/);
    expect(box.textContent).not.toBe(before);
    await user.click(screen.getByRole("button", { name: "Approve and send" }));

    expect(await screen.findByText("Proposed cards")).toBeInTheDocument();
    expect(requests).toHaveLength(1);
    // Also for a server that needs no key: a stored one must still reach it.
    expect(requests[0]?.apiKey).toBe("test-key");
    const sent = JSON.stringify(requests[0]);
    expect(sent).toContain(FIZIK_TEXT);
    expect(sent).not.toContain(OPTIK_TEXT);
    expect(sent).not.toContain("CHEMISTRY_PRIVATE");
    expect(sent).not.toContain("PROPS_PRIVATE");
    expect(await screen.findByRole("button", { name: "Open in note: Fizik/Giriş.md, line 6" })).toBeInTheDocument();
  });

  it("blocks approval while the selection is too large for the model, without cutting notes", async () => {
    // Each note fits the 100k-token limit on its own (~63k); together they do not.
    await db.notes.update("giris", { content: "Uzun metin. ".repeat(20_000) });
    await db.notes.update("isik", { content: "Başka metin ".repeat(20_000) });
    const user = userEvent.setup();
    render(<FolderStudyModal workspaceId="ws" folderId="fizik" onClose={() => {}} />);
    const box = await review();
    const approve = screen.getByRole("button", { name: "Approve and send" });

    expect(approve).toBeDisabled();
    expect(box).toHaveTextContent(/Nothing is cut off/);
    await user.click(approve);
    expect(requests).toEqual([]);

    await user.click(within(box).getByRole("checkbox", { name: /Fizik\/Optik\/Işık\.md/ }));
    expect(approve).toBeEnabled();
  });

  it("shows a note too large for the model on its own as listed but not selectable", async () => {
    await db.notes.update("isik", { content: "Uzun metin. ".repeat(40_000) });
    render(<FolderStudyModal workspaceId="ws" folderId="fizik" onClose={() => {}} />);
    const box = await review();

    expect(box).toHaveTextContent("Too large for this model on its own");
    expect(within(box).getByRole("checkbox", { name: /Fizik\/Optik\/Işık\.md/ })).toBeDisabled();
    expect(within(box).getByRole("checkbox", { name: /Fizik\/Optik\/Işık\.md/ })).not.toBeChecked();
  });

  it("creates a quiz linked to its notes and opens it", async () => {
    reply = JSON.stringify({ items: [
      { kind: "mcq", q: "Işık nedir?", choices: ["Dalga", "Taş", "Su", "Ses"], correctIndex: 0, sourceChunkId: "#3" },
    ] });
    const user = userEvent.setup();
    render(<FolderStudyModal workspaceId="ws" folderId="fizik" onClose={() => {}} />);
    await review();

    await user.click(screen.getByRole("radio", { name: "Quiz" }));
    await user.click(screen.getByRole("button", { name: "Approve and send" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/w\/ws\/quiz\?session=/)));
    const [session] = await db.quizSessions.toArray();
    expect(session?.notesOrigin).toEqual({ folderId: "fizik", folderPath: "Kasa/Fizik", noteIds: ["giris", "isik"], presetId: "anthropic" });
    expect(session?.items[0]?.notePassage).toEqual({ id: "isik", path: "Fizik/Optik/Işık.md", line: 0, text: OPTIK_TEXT });
  });
});
