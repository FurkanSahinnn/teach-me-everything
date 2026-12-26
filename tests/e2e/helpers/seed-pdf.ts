import type { Page } from "@playwright/test";

export function pdfLines(pageNumber: number): [string, string, string] {
  return [
    `Page ${pageNumber}: Select this exact phrase.`,
    "This line belongs to the paragraph.",
    `Last paragraph line on page ${pageNumber}.`,
  ];
}

/** Stores a six-page PDF, with `pdfLines` on each page, as the source's original file. */
export async function seedShortPagePdf(page: Page, sourceId: string, workspaceId?: string) {
  const pageCount = 6;
  const fontId = pageCount + 3;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${Array.from({ length: pageCount }, (_, i) => `${i + 3} 0 R`).join(" ")}] /Count ${pageCount} /MediaBox [0 0 612 210] >>`,
    ...Array.from({ length: pageCount }, (_, i) =>
      `<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${fontId + 1 + i} 0 R >>`,
    ),
    "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>",
    ...Array.from({ length: pageCount }, (_, i) => {
      const lines = pdfLines(i + 1).map((line) => `(${line}) Tj`).join("\n0 -26 Td\n");
      const stream = `BT /F1 20 Tf 130 Tz 48 164 Td\n${lines}\nET\n`;
      return `<< /Length ${stream.length} >>\nstream\n${stream}endstream`;
    }),
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  const entries = offsets.map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${entries}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  await page.evaluate(async ({ sourceId, pdf, workspaceId }) => {
    const name = (await indexedDB.databases()).find((item) => item.name)?.name;
    if (!name) throw new Error("IndexedDB is missing");
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction(["sourceBlobs", "sources"], "readwrite");
        const blob = new Blob([pdf], { type: "application/pdf" });
        const now = Date.now();
        if (workspaceId) {
          transaction.objectStore("sources").put({
            id: sourceId, workspaceId, type: "pdf", title: "Second PDF",
            ingestStatus: "ready", createdAt: now, updatedAt: now,
          });
        }
        transaction.objectStore("sourceBlobs").put({
          sourceId, blob, contentType: blob.type, byteSize: blob.size, createdAt: now,
        });
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
      });
    } finally {
      db.close();
    }
  }, { sourceId, pdf, workspaceId });
}
