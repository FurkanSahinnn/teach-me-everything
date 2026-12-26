import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useEffect } from "react";
import { db } from "@/lib/db/schema";
import { SourceUploadProvider, useSourceUpload } from "./SourceUploader";
import { dismissUpload, getUploads } from "./upload-queue";

// Stable identities, like the real hooks: the provider's callbacks depend on them.
const h = vi.hoisted(() => ({
  toast: vi.fn(),
  pick: (_tr: string, en: string) => en,
  parseText: vi.fn(),
  parsePdf: vi.fn(),
}));

vi.mock("@/lib/ingest/pdf", () => ({ parsePlainText: h.parseText, parsePdf: h.parsePdf }));
vi.mock("@/lib/ingest/docx", () => ({ parseDocx: vi.fn() }));
vi.mock("@/lib/db/source-blobs", () => ({ saveSourceBlob: async () => undefined }));
vi.mock("@/lib/db/api-keys-repo", () => ({
  getApiKey: async () => null,
  hasApiKey: async () => false,
}));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: h.toast }) }));
vi.mock("@/i18n/IntlProvider", () => ({
  useLocalePick: () => h.pick,
}));

const parsed = {
  meta: { pageCount: 1, byteSize: 1, contentHash: "h" },
  chunks: [{ index: 0, text: "a", tokenCount: 1 }],
};

function Enqueue({ files }: { files: File[] }) {
  const { enqueue } = useSourceUpload();
  useEffect(() => {
    enqueue(files);
  }, [enqueue, files]);
  return null;
}

const mount = (files: File[]) =>
  render(
    <SourceUploadProvider workspaceId="ws">
      <Enqueue files={files} />
    </SourceUploadProvider>,
  );

const txt = (name: string): File => new File(["x"], name, { type: "text/plain" });

beforeEach(async () => {
  // The queue outlives the view, so it also outlives a test.
  for (const item of getUploads()) dismissUpload(item.id);
  await db.delete();
  await db.open();
  h.parseText.mockReset();
  h.parsePdf.mockReset();
});

afterEach(async () => {
  cleanup();
  await db.delete();
});

describe("SourceUploadProvider", () => {
  it("finishes the queued files after the page is left", async () => {
    const waiting: (() => void)[] = [];
    h.parseText.mockImplementation(
      () => new Promise((resolve) => waiting.push(() => resolve(parsed))),
    );
    const view = mount(["a", "b", "c", "d", "e"].map((n) => txt(`${n}.txt`)));
    await waitFor(() => expect(waiting).toHaveLength(3));

    view.unmount();
    await act(async () => {
      for (let i = 0; i < 5; i += 1) {
        await vi.waitFor(() => expect(waiting.length).toBeGreaterThan(i));
        waiting[i]!();
      }
    });

    await waitFor(async () => {
      const rows = await db.sources.toArray();
      expect(rows.filter((s) => s.ingestStatus === "ready")).toHaveLength(5);
    });
  });

  it("aborts the work and removes the row when an uploading file is dismissed", async () => {
    let reject: (err: Error) => void = () => {};
    const cancel = vi.fn(() => reject(new Error("cancelled")));
    h.parsePdf.mockImplementation(() => ({
      promise: new Promise((_, r) => {
        reject = r;
      }),
      cancel,
    }));
    mount([new File(["x"], "p.pdf", { type: "application/pdf" })]);
    await waitFor(() => expect(h.parsePdf).toHaveBeenCalled());

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    expect(cancel).toHaveBeenCalled();
    await waitFor(async () => expect(await db.sources.count()).toBe(0));
  });

  it("offers the next step on the row of a finished file, not on a failed one", async () => {
    h.parseText.mockImplementation(async (file: File) => {
      if (file.name === "bad.txt") throw new Error("boom");
      return parsed;
    });
    mount([txt("good.txt"), txt("bad.txt")]);

    const read = await screen.findByRole("link", { name: "Read · good.txt" });
    const id = (await db.sources.toArray()).find((s) => s.title === "good")!.id;
    expect(read).toHaveAttribute("href", `/w/ws/read/${id}`);
    await screen.findByRole("button", { name: "Retry" });
    expect(screen.queryByRole("link", { name: /bad\.txt/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/chunk|Dexie|embedding/i)).not.toBeInTheDocument();
  });

  it("explains what to do with an old .ppt and with a file that cannot be read", async () => {
    h.toast.mockClear();
    mount([new File(["x"], "eski.ppt"), txt("korumali.txt")]);
    h.parseText.mockRejectedValue(new Error("document_drm"));
    expect(h.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining("save it as .pptx") }));
    expect(await screen.findByText(/copy protected/)).toBeInTheDocument();
  });

  it("reuses the source row when a failed file is retried", async () => {
    h.parseText.mockRejectedValueOnce(new Error("boom")).mockResolvedValue(parsed);
    mount([txt("r.txt")]);
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));

    await waitFor(async () => {
      const rows = await db.sources.toArray();
      expect(rows.map((s) => s.ingestStatus)).toEqual(["ready"]);
    });
    expect(await db.chunks.count()).toBe(1);
  });
});
