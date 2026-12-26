"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  Check,
  FileText,
  RotateCcw,
  Upload,
  X,
} from "lucide-react";
import { SourceNextSteps } from "@/components/sources/SourceNextSteps";
import { Modal } from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import {
  clearFinishedUploads,
  detectSourceType,
  dismissUpload,
  enqueueUploads,
  getUploads,
  retryUploads,
  setUploadNoticeHandler,
  subscribeUploads,
  type QueueItem,
} from "./upload-queue";
import { useLocalePick } from "@/i18n/IntlProvider";
import { MAX_DOCUMENT_BYTES } from "@/lib/ingest/document";
import { ingestErrorText } from "@/lib/ingest/document-error";
import { cn } from "@/lib/utils/cn";

const ACCEPT =
  ".pdf,.docx,.pptx,.epub,.md,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.presentationml.presentation,application/epub+zip,text/markdown,text/plain";
const FORMATS = "PDF, DOCX, PPTX, EPUB, MD, TXT";
const SIZE_LIMITS = "PDF/MD/TXT 50 MB · DOCX 80 MB · PPTX/EPUB 100 MB";
const MAX_BYTES_DEFAULT = 50 * 1024 * 1024; // PDF / TXT / MD
const MAX_BYTES_DOCX = 80 * 1024 * 1024; // DOCX is page-less so larger files are common

function maxBytesFor(file: File): number {
  const type = detectSourceType(file);
  if (type === "pptx" || type === "epub") return MAX_DOCUMENT_BYTES;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (
    ext === "docx" ||
    file.type ===
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return MAX_BYTES_DOCX;
  }
  return MAX_BYTES_DEFAULT;
}

function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

type SourceUploadApi = {
  openPicker: () => void;
  enqueue: (files: FileList | File[]) => void;
};

const SourceUploadCtx = createContext<SourceUploadApi | null>(null);

export function useSourceUpload(): SourceUploadApi {
  const ctx = useContext(SourceUploadCtx);
  if (!ctx) {
    throw new Error("useSourceUpload must be used inside <SourceUploadProvider>");
  }
  return ctx;
}

export function SourceUploadProvider({
  workspaceId,
  children,
}: {
  workspaceId: string;
  children: ReactNode;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const uploads = useSyncExternalStore(subscribeUploads, getUploads, getUploads);
  const queue = useMemo(
    () => uploads.filter((q) => q.workspaceId === workspaceId),
    [uploads, workspaceId],
  );
  // Coming back to a workspace with unfinished uploads shows them again.
  const [open, setOpen] = useState(() =>
    getUploads().some((q) => q.workspaceId === workspaceId && q.status !== "ready"),
  );
  const [dragOver, setDragOver] = useState(false);
  const dragCounterRef = useRef(0);
  const { toast } = useToast();
  const pick = useLocalePick();

  useEffect(() => {
    setUploadNoticeHandler((notice) =>
      toast(
        notice.kind === "missing_key"
          ? {
              variant: "warn",
              title: pick(
                `${notice.presetLabel} anahtarı yok`,
                `${notice.presetLabel} key missing`,
              ),
              description: pick(
                "Kaynak okunabilir ama henüz aramaya hazır değil. Anahtarı Ayarlar'dan ekle.",
                "The source can be read but is not ready for search yet. Add the key in Settings.",
              ),
            }
          : {
              variant: "warn",
              title: pick("Arama dizini hazırlanamadı", "Search index failed"),
              description: pick(
                "Kaynak okunabilir durumda. Ayarlar → Arama dizini bölümünden tekrar deneyebilirsin.",
                "The source can still be read. Retry from Settings → Search index.",
              ),
            },
      ),
    );
  }, [pick, toast]);

  const enqueue = useCallback(
    (files: FileList | File[]): void => {
      const arr = Array.from(files);
      const accepted: File[] = [];
      let rejected = 0;
      let rejectReason: "size" | "type" | "mixed" | null = null;
      let legacy = false;
      for (const f of arr) {
        if (/\.ppt$/i.test(f.name)) legacy = true;
        if (f.size > maxBytesFor(f)) {
          rejected += 1;
          rejectReason = rejectReason === "type" ? "mixed" : "size";
          continue;
        }
        const type = detectSourceType(f);
        if (!type) {
          rejected += 1;
          rejectReason = rejectReason === "size" ? "mixed" : "type";
          continue;
        }
        accepted.push(f);
      }
      if (accepted.length > 0) {
        enqueueUploads(workspaceId, accepted);
        setOpen(true);
      }
      if (rejected > 0) {
        const desc =
          rejectReason === "size"
            ? pick(
                `Bazı dosyalar boyut sınırını aştı (${SIZE_LIMITS}).`,
                `Some files exceeded the size limit (${SIZE_LIMITS}).`,
              )
            : rejectReason === "type"
              ? pick(
                  `Yalnız ${FORMATS} desteklenir.`,
                  `Only ${FORMATS} are supported.`,
                )
              : pick(
                  "Bazıları büyük, bazıları desteklenmeyen tip.",
                  "Some too large, others unsupported type.",
                );
        toast({
          variant: "warn",
          title: pick(
            `${rejected} dosya atlandı`,
            `${rejected} files skipped`,
          ),
          description: legacy ? ingestErrorText("document_legacy_ppt", pick) : desc,
        });
      }
    },
    [pick, toast, workspaceId],
  );

  const openPicker = useCallback((): void => {
    inputRef.current?.click();
  }, []);

  useEffect(() => {
    function isFileDrag(e: DragEvent): boolean {
      const types = e.dataTransfer?.types;
      if (!types) return false;
      for (let i = 0; i < types.length; i += 1) {
        if (types[i] === "Files") return true;
      }
      return false;
    }

    function onDragEnter(e: DragEvent): void {
      if (!isFileDrag(e)) return;
      dragCounterRef.current += 1;
      if (dragCounterRef.current === 1) setDragOver(true);
    }
    function onDragLeave(e: DragEvent): void {
      if (!isFileDrag(e)) return;
      dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
      if (dragCounterRef.current === 0) setDragOver(false);
    }
    function onDragOver(e: DragEvent): void {
      if (!isFileDrag(e)) return;
      e.preventDefault();
    }
    function onDrop(e: DragEvent): void {
      if (!isFileDrag(e)) return;
      e.preventDefault();
      dragCounterRef.current = 0;
      setDragOver(false);
      const dt = e.dataTransfer;
      if (dt && dt.files.length > 0) enqueue(dt.files);
    }
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop);
    };
  }, [enqueue]);

  function retry(id: string): void {
    retryUploads((q) => q.id === id);
  }

  function clearDone(): void {
    clearFinishedUploads(workspaceId);
  }

  function retryAllFailed(): void {
    retryUploads((q) => q.workspaceId === workspaceId);
  }

  const allDone = queue.length > 0 && queue.every((q) => q.status === "ready");
  const hasFailed = queue.some((q) => q.status === "error");

  return (
    <SourceUploadCtx.Provider value={{ openPicker, enqueue }}>
      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) {
            enqueue(e.target.files);
            e.target.value = "";
          }
        }}
      />

      <div
        aria-hidden={!dragOver}
        className={cn(
          "pointer-events-none fixed inset-0 z-[90] grid place-items-center transition-opacity duration-[160ms]",
          dragOver ? "opacity-100" : "opacity-0",
        )}
      >
        <div className="absolute inset-0 bg-accent/15 backdrop-blur-[1px]" />
        <div className="relative rounded-[var(--radius-lg)] border-2 border-dashed border-accent bg-paper p-8 shadow-[var(--shadow-deep)]">
          <Upload className="mx-auto h-7 w-7 text-accent" aria-hidden />
          <p className="mt-3 text-center font-serif text-[18px] text-ink">
            {pick("Bırak yüklenmeye başlasın", "Drop to upload")}
          </p>
          <p className="mt-1 text-center text-[12.5px] text-ink-3">
            {FORMATS} · {SIZE_LIMITS}
          </p>
        </div>
      </div>

      {children}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={pick("Yükleme kuyruğu", "Upload queue")}
        description={pick(
          "Dosyalar bu cihazda okunur ve kaydedilir. Biten dosyada sıradaki adımı seçebilirsin.",
          "Files are read and saved on this device. Pick the next step on a finished file.",
        )}
        size="lg"
        footer={
          <>
            {hasFailed ? (
              <Button variant="default" onClick={retryAllFailed}>
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                {pick("Hataları yeniden dene", "Retry failed")}
              </Button>
            ) : null}
            {allDone ? (
              <Button variant="default" onClick={clearDone}>
                {pick("Listeyi temizle", "Clear list")}
              </Button>
            ) : null}
            <Button variant="accent" onClick={() => setOpen(false)}>
              {pick("Kapat", "Close")}
            </Button>
          </>
        }
      >
        {queue.length === 0 ? (
          <p className="py-6 text-center text-[13px] text-ink-3">
            {pick("Kuyruk boş.", "Queue is empty.")}
          </p>
        ) : (
          <ul className="m-0 divide-y divide-rule-soft">
            {queue.map((q) => (
              <UploadRow
                key={q.id}
                item={q}
                onNavigate={() => setOpen(false)}
                onRetry={retry}
                onDismiss={dismissUpload}
              />
            ))}
          </ul>
        )}
      </Modal>
    </SourceUploadCtx.Provider>
  );
}

function UploadRow({
  item,
  onRetry,
  onDismiss,
  onNavigate,
}: {
  item: QueueItem;
  onNavigate: () => void;
  onRetry: (id: string) => void;
  onDismiss: (id: string) => void;
}) {
  const pick = useLocalePick();
  const Icon =
    item.status === "error"
      ? AlertCircle
      : item.status === "ready"
        ? Check
        : FileText;
  const tone =
    item.status === "error"
      ? "text-err"
      : item.status === "ready"
        ? "text-ok"
        : "text-ink-3";
  return (
    <li className="flex items-center gap-3 py-2.5">
      <Icon className={cn("h-4 w-4 shrink-0", tone)} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-[13.5px] font-medium text-ink">
            {item.file.name}
          </span>
          <span className="font-mono text-[11px] text-ink-4">
            {fmtBytes(item.file.size)}
          </span>
        </div>
        {item.status === "ready" && item.sourceId ? (
          <SourceNextSteps
            workspaceId={item.workspaceId}
            sourceId={item.sourceId}
            title={item.file.name}
            onNavigate={onNavigate}
            className="mt-1.5"
          />
        ) : (
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-paper-3">
            <div
              className={cn(
                "h-full rounded-full transition-[width] duration-[200ms]",
                item.status === "error" ? "bg-err" : "bg-accent",
              )}
              style={{ width: `${item.progress}%` }}
            />
          </div>
        )}
        {item.error ? (
          <p className="mt-1 text-[12px] text-err">{ingestErrorText(item.error, pick)}</p>
        ) : null}
      </div>
      {item.status === "error" ? (
        <Button
          size="icon-sm"
          variant="ghost"
          onClick={() => onRetry(item.id)}
          aria-label={pick("Yeniden dene", "Retry")}
        >
          <RotateCcw className="h-3.5 w-3.5" aria-hidden />
        </Button>
      ) : null}
      <Button
        size="icon-sm"
        variant="ghost"
        onClick={() => onDismiss(item.id)}
        aria-label={pick("Kaldır", "Dismiss")}
      >
        <X className="h-3.5 w-3.5" aria-hidden />
      </Button>
    </li>
  );
}
