"use client";

import { CalendarDays, ChevronsDownUp, FilePlus, FolderPlus, NotebookPen, Search, Tag, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { useLocalePick } from "@/i18n/IntlProvider";
import {
  useCallback,
  useMemo,
  useState,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from "react";
import { EmptyState } from "@/components/ui/EmptyState";
import {
  useNoteFoldersByWorkspace,
  useNoteSourcesByWorkspace,
  useNotesByWorkspace,
} from "@/lib/db/hooks";
import {
  createNoteFolder,
  renameNoteFolder,
  moveNoteFolder,
} from "@/lib/db/note-folders";
import {
  createNote,
  moveNote,
} from "@/lib/db/notes";
import { renameNoteTitleWithSweep } from "@/lib/notes/wikilink-rename";
import {
  findOrCreateDailyNote,
  formatDateForLocale,
  getDefaultDailyFolderName,
  getDefaultDailyTemplate,
} from "@/lib/notes/daily";
import {
  buildNoteTree,
  isDropForbidden,
  isTreeEmpty,
  readDragPayload,
  type DragPayload,
  type FolderNode,
  type NoteNode,
  type RootBucket,
  type TreeNode,
} from "@/lib/notes/tree";
import { usePrefs } from "@/stores/prefs";
import { cn } from "@/lib/utils/cn";
import {
  buildDragStartHandler,
  NoteTreeItem,
  type DropPosition,
} from "./NoteTreeItem";
import type { ContextMenuKind } from "./NoteTreeContextMenu";
import { NoteTreeMenuLayer, useNoteTreeMenu, useTreeFailureToast } from "./NoteTreeMenu";

export type NoteTreeProps = {
  workspaceId: string;
  /** Currently open note in the editor — highlights in the tree. */
  selectedNoteId?: string | undefined;
  onSelectNote: (id: string) => void;
  /** Fired after a brand-new note is created so the parent can open it. */
  onNoteCreated?: (id: string) => void;
  /**
   * Phase 6.6 — Lowercased `#tag` path that the surrounding shell (page or
   * sibling `TagPanel`) wants to filter the tree by. When null/undefined,
   * no filtering is applied. The tree owns the clear-X button and calls
   * `onClearTagFilter` to reset state in the parent.
   */
  activeTagFilter?: string | null | undefined;
  onClearTagFilter?: () => void;
};

type RenameTarget = {
  kind: ContextMenuKind;
  id: string;
  initial: string;
} | null;

type DropTarget =
  | { kind: "folder"; id: string; position: DropPosition }
  | { kind: "root" }
  | null;

const ROOT_DROP_KEY = "__root__";

export function NoteTree({
  workspaceId,
  selectedNoteId,
  onSelectNote,
  onNoteCreated,
  activeTagFilter,
  onClearTagFilter,
}: NoteTreeProps): ReactNode {
  const t = useTranslations("notes.tree");
  const tActions = useTranslations("notes.tree.actions");
  const tTags = useTranslations("notes.tags");
  const pick = useLocalePick();
  const reportFailure = useTreeFailureToast();
  const loadedFolders = useNoteFoldersByWorkspace(workspaceId);
  const folders = useMemo(() => loadedFolders ?? [], [loadedFolders]);
  const loadedNotes = useNotesByWorkspace(workspaceId);
  const notes = useMemo(() => loadedNotes ?? [], [loadedNotes]);
  const expandedIds = usePrefs((s) => s.notesUi.expandedFolders);
  const toggleExpanded = usePrefs((s) => s.toggleNotesFolderExpanded);
  const setExpandedFolders = usePrefs((s) => s.setNotesExpandedFolders);
  const locale = usePrefs((s) => s.locale);
  const dailyTemplate = usePrefs((s) => s.notesUi.dailyTemplate);
  const dailyFolderName = usePrefs((s) => s.notesUi.dailyFolderName);

  const [searchQuery, setSearchQuery] = useState("");
  const locked = useMemo(() => {
    const vaults = new Set(notes.flatMap((n) => n.obsidian?.linked ? [n.obsidian.vaultId] : []));
    return new Set(folders.filter((f) => f.obsidianVaultId && vaults.has(f.obsidianVaultId)).map((f) => f.id)
      .concat(notes.filter((n) => n.obsidian?.linked).map((n) => n.id)));
  }, [notes, folders]);
  const [renameTarget, setRenameTarget] = useState<RenameTarget>(null);
  // A folder being named; it is only written once the name is committed.
  const [draftFolder, setDraftFolder] = useState<{ parentId: string | null } | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget>(null);

  const expandedSet = useMemo(() => new Set(expandedIds), [expandedIds]);

  // Pre-compute descendants by folder id once per render so the per-row drop
  // forbidden check is O(1) instead of O(folders) per call.
  const descendantsByFolder = useMemo(() => {
    const childrenByParent = new Map<string, string[]>();
    for (const f of folders) {
      if (f.parentId === null) continue;
      const bucket = childrenByParent.get(f.parentId);
      if (bucket) bucket.push(f.id);
      else childrenByParent.set(f.parentId, [f.id]);
    }
    const cache = new Map<string, Set<string>>();
    function walk(id: string): Set<string> {
      const cached = cache.get(id);
      if (cached) return cached;
      const out = new Set<string>();
      const queue = [...(childrenByParent.get(id) ?? [])];
      while (queue.length > 0) {
        const cur = queue.shift()!;
        if (out.has(cur)) continue;
        out.add(cur);
        const grand = childrenByParent.get(cur);
        if (grand) queue.push(...grand);
      }
      cache.set(id, out);
      return out;
    }
    for (const folder of folders) walk(folder.id);
    return (id: string): Set<string> => cache.get(id) ?? new Set<string>();
  }, [folders]);

  const tree: RootBucket = useMemo(
    () =>
      buildNoteTree({
        folders,
        notes,
        expandedFolderIds: expandedSet,
        searchQuery,
        activeTagFilter: activeTagFilter ?? null,
      }),
    [folders, notes, expandedSet, searchQuery, activeTagFilter],
  );

  // ─── Action handlers ────────────────────────────────────────────────────

  const handleCreateFolder = useCallback(
    (parentId: string | null) => {
      if (parentId !== null && !expandedSet.has(parentId)) toggleExpanded(parentId);
      setDraftFolder({ parentId });
    },
    [expandedSet, toggleExpanded],
  );

  const commitDraftFolder = useCallback(
    async (parentId: string | null, name: string) => {
      setDraftFolder(null);
      const trimmed = name.trim();
      if (trimmed.length === 0) return;
      try {
        const created = await createNoteFolder({ workspaceId, parentId, name: trimmed });
        // Expand the new folder so the user sees it land.
        if (!expandedSet.has(created.id)) toggleExpanded(created.id);
      } catch (error) {
        reportFailure("Klasör oluşturulamadı", "Could not create the folder", error);
      }
    },
    [workspaceId, expandedSet, toggleExpanded, reportFailure],
  );

  const handleCreateNote = useCallback(
    async (folderId: string | null) => {
      let created: Awaited<ReturnType<typeof createNote>>;
      try {
        created = await createNote({
          workspaceId,
          folderId,
          title: t("new_note_default"),
          // Seed with an H1 of the default title so the editor preview lands
          // on something the user can immediately overwrite.
          content: `# ${t("new_note_default")}\n\n`,
        });
      } catch (error) {
        reportFailure("Not oluşturulamadı", "Could not create the note", error);
        return;
      }
      if (folderId !== null && !expandedSet.has(folderId)) {
        toggleExpanded(folderId);
      }
      onSelectNote(created.id);
      onNoteCreated?.(created.id);
    },
    [workspaceId, expandedSet, toggleExpanded, t, onSelectNote, onNoteCreated, reportFailure],
  );

  const handleCreateDaily = useCallback(async () => {
    const dailyLocale = locale === "tr" ? "tr" : "en";
    const folderName =
      dailyFolderName.trim().length > 0
        ? dailyFolderName
        : getDefaultDailyFolderName(dailyLocale);
    const template =
      dailyTemplate.trim().length > 0
        ? dailyTemplate
        : getDefaultDailyTemplate(dailyLocale);
    const dateString = formatDateForLocale(new Date(), dailyLocale);
    let note: Awaited<ReturnType<typeof findOrCreateDailyNote>>["note"];
    try {
      ({ note } = await findOrCreateDailyNote({
        workspaceId,
        folderName,
        dateString,
        template,
        locale: dailyLocale,
      }));
    } catch (error) {
      reportFailure("Günün notu açılamadı", "Could not open today's note", error);
      return;
    }
    if (note.folderId !== null && !expandedSet.has(note.folderId)) {
      toggleExpanded(note.folderId);
    }
    onSelectNote(note.id);
    onNoteCreated?.(note.id);
  }, [
    workspaceId,
    locale,
    dailyFolderName,
    dailyTemplate,
    expandedSet,
    toggleExpanded,
    onSelectNote,
    onNoteCreated,
    reportFailure,
  ]);

  const handleRenameCommit = useCallback(
    async (next: string) => {
      const target = renameTarget;
      setRenameTarget(null);
      if (!target) return;
      const trimmed = next.trim();
      if (trimmed.length === 0) return;
      try {
        if (target.kind === "folder") {
          await renameNoteFolder(target.id, trimmed);
        } else {
          // Phase 6.5 — atomic rename + sweep. The repo wrapper rewrites
          // every other note in the workspace whose `[[<old title>]]`
          // wikilinks need updating, then swaps the renamed note's H1.
          // Both writes happen inside one Dexie `rw` txn so a crash can't
          // leave dangling references.
          const note = notes.find((n) => n.id === target.id);
          if (!note) return;
          if (note.title === trimmed) return;
          await renameNoteTitleWithSweep(target.id, trimmed);
        }
      } catch (error) {
        reportFailure("Yeniden adlandırılamadı", "Could not rename", error);
      }
    },
    [renameTarget, notes, reportFailure],
  );

  const handleRenameCancel = useCallback(() => {
    setRenameTarget(null);
  }, []);

  const startRename = useCallback(
    (kind: ContextMenuKind, id: string, label: string) => {
      setRenameTarget({ kind, id, initial: label });
    },
    [],
  );

  // ─── Context menu and its dialogs (NoteTreeMenu.tsx) ─────────────────────

  const { openContextMenu, layerProps: menuLayerProps } = useNoteTreeMenu({
    workspaceId,
    folders,
    notes,
    locked,
    selectedNoteId,
    descendantsByFolder,
    expandedIds,
    setExpandedFolders,
    onCreateNote: handleCreateNote,
    onCreateFolder: handleCreateFolder,
    onStartRename: startRename,
  });

  // ─── DnD ────────────────────────────────────────────────────────────────

  const onRowDragOver = useCallback(
    (
      kind: "folder" | "note",
      ownerFolderId: string | null,
      rowFolderOrNoteId: string,
      event: ReactDragEvent,
    ) => {
      const payload = readDragPayload(event.dataTransfer);
      if (!payload) return;
      const targetFolderId =
        kind === "folder" ? rowFolderOrNoteId : ownerFolderId;
      // Look up source row state for the forbidden check.
      const current =
        payload.kind === "note"
          ? { folderIdOfNote: notes.find((n) => n.id === payload.id)?.folderId ?? null }
          : { parentIdOfFolder: folders.find((f) => f.id === payload.id)?.parentId ?? null };
      const forbidden = isDropForbidden(
        payload,
        targetFolderId,
        current,
        descendantsByFolder,
      );
      if (forbidden) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      if (kind === "folder") {
        setDropTarget({ kind: "folder", id: rowFolderOrNoteId, position: "into" });
      } else {
        // Dropping onto a note row places into the same folder bucket the
        // note lives in; visually we just highlight the row's folder
        // ancestor or root.
        setDropTarget(
          ownerFolderId === null
            ? { kind: "root" }
            : { kind: "folder", id: ownerFolderId, position: "into" },
        );
      }
    },
    [folders, notes, descendantsByFolder],
  );

  const onRowDragLeave = useCallback(() => {
    // Defer clearing — the next row's dragover will overwrite, and an
    // immediate clear causes flicker between adjacent rows.
    setTimeout(() => setDropTarget(null), 30);
  }, []);

  const performDrop = useCallback(
    async (payload: DragPayload, targetFolderId: string | null) => {
      try {
        if (payload.kind === "note") {
          await moveNote(payload.id, targetFolderId);
        } else {
          await moveNoteFolder(payload.id, targetFolderId);
        }
      } catch (error) {
        reportFailure("Taşınamadı", "Could not move", error);
      }
    },
    [reportFailure],
  );

  const onRowDrop = useCallback(
    (
      kind: "folder" | "note",
      ownerFolderId: string | null,
      rowFolderOrNoteId: string,
      event: ReactDragEvent,
    ) => {
      event.preventDefault();
      event.stopPropagation();
      const payload = readDragPayload(event.dataTransfer);
      setDropTarget(null);
      if (!payload) return;
      const targetFolderId =
        kind === "folder" ? rowFolderOrNoteId : ownerFolderId;
      void performDrop(payload, targetFolderId);
    },
    [performDrop],
  );

  const onRootDragOver = useCallback(
    (event: ReactDragEvent) => {
      const payload = readDragPayload(event.dataTransfer);
      if (!payload) return;
      const current =
        payload.kind === "note"
          ? { folderIdOfNote: notes.find((n) => n.id === payload.id)?.folderId ?? null }
          : { parentIdOfFolder: folders.find((f) => f.id === payload.id)?.parentId ?? null };
      if (isDropForbidden(payload, null, current, descendantsByFolder)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      setDropTarget({ kind: "root" });
    },
    [folders, notes, descendantsByFolder],
  );

  const onRootDrop = useCallback(
    (event: ReactDragEvent) => {
      event.preventDefault();
      const payload = readDragPayload(event.dataTransfer);
      setDropTarget(null);
      if (!payload) return;
      void performDrop(payload, null);
    },
    [performDrop],
  );

  // ─── Render helpers ─────────────────────────────────────────────────────

  const itemLabels = useMemo(
    () => ({
      expand: t("expand_folder"),
      collapse: t("collapse_folder"),
      openMenu: t("open_menu"),
      untitledNote: t("untitled_note"),
      untitledFolder: t("untitled_folder"),
      renameSave: t("rename.save"),
      renameCancel: t("rename.cancel"),
      embeddedTooltip: t("embed_badge.tooltip"),
    }),
    [t],
  );

  // Phase 6.9.8 — workspace-wide note-source map for the Sparkles dot. One
  // hook call instead of N (per-row hook) so the live-query overhead stays
  // O(1) per workspace.
  const noteSourceMap = useNoteSourcesByWorkspace(workspaceId);

  function renderDraftFolder(parentId: string | null, depth: number): ReactNode {
    if (!draftFolder || draftFolder.parentId !== parentId) return null;
    const ignore = () => {};
    return (
      <NoteTreeItem
        variant="folder"
        id="draft"
        label=""
        depth={depth}
        renaming
        initialRenameValue={t("new_folder_default")}
        labels={itemLabels}
        onClick={ignore}
        onContextMenu={ignore}
        onMenuButtonClick={ignore}
        onDragStart={ignore}
        onDragOver={ignore}
        onDragLeave={ignore}
        onDrop={ignore}
        onRenameCommit={(name) => void commitDraftFolder(parentId, name)}
        onRenameCancel={() => setDraftFolder(null)}
      />
    );
  }

  function renderFolder(node: FolderNode): ReactNode {
    const indicator: DropPosition | null =
      dropTarget?.kind === "folder" && dropTarget.id === node.id
        ? dropTarget.position
        : null;
    return (
      <div key={`folder-${node.id}`}>
        <NoteTreeItem
          variant="folder"
          id={node.id}
          label={node.name}
          depth={node.depth}
          expanded={node.expanded}
          dropIndicator={indicator}
          renaming={renameTarget?.kind === "folder" && renameTarget.id === node.id}
          initialRenameValue={renameTarget?.initial}
          labels={itemLabels}
          onClick={() => toggleExpanded(node.id)}
          onContextMenu={(e) => openContextMenu("folder", node.id, node.name, e)}
          onMenuButtonClick={(e) =>
            openContextMenu("folder", node.id, node.name, e)
          }
          onToggleExpand={() => toggleExpanded(node.id)}
          onDragStart={buildDragStartHandler({ kind: "folder", id: node.id })}
          onDragOver={(e) => onRowDragOver("folder", node.parentId, node.id, e)}
          onDragLeave={onRowDragLeave}
          onDrop={(e) => onRowDrop("folder", node.parentId, node.id, e)}
          onRenameCommit={(v) => void handleRenameCommit(v)}
          onRenameCancel={handleRenameCancel}
        />
        {node.expanded ? (
          <div role="group">
            {renderDraftFolder(node.id, node.depth + 1)}
            {node.children.map((c) => renderTreeNode(c))}
            {node.notes.map((n) => renderNote(n, node.id))}
          </div>
        ) : null}
      </div>
    );
  }

  function renderNote(node: NoteNode, ownerFolderId: string | null): ReactNode {
    return (
      <NoteTreeItem
        key={`note-${node.id}`}
        variant="note"
        id={node.id}
        label={node.title}
        depth={node.depth}
        selected={selectedNoteId === node.id}
        renaming={renameTarget?.kind === "note" && renameTarget.id === node.id}
        initialRenameValue={renameTarget?.initial}
        embedded={noteSourceMap.has(node.id)}
        labels={itemLabels}
        onClick={() => onSelectNote(node.id)}
        onContextMenu={(e) => openContextMenu("note", node.id, node.title, e)}
        onMenuButtonClick={(e) =>
          openContextMenu("note", node.id, node.title, e)
        }
        onDragStart={buildDragStartHandler({ kind: "note", id: node.id })}
        onDragOver={(e) =>
          onRowDragOver("note", ownerFolderId, node.id, e)
        }
        onDragLeave={onRowDragLeave}
        onDrop={(e) => onRowDrop("note", ownerFolderId, node.id, e)}
        onRenameCommit={(v) => void handleRenameCommit(v)}
        onRenameCancel={handleRenameCancel}
      />
    );
  }

  function renderTreeNode(node: TreeNode): ReactNode {
    if (node.kind === "folder") return renderFolder(node);
    return renderNote(node, node.folderId);
  }

  const empty = isTreeEmpty(tree);
  const searching = searchQuery.trim().length > 0;
  const tagFiltering = !!activeTagFilter && activeTagFilter.length > 0;
  const rootHighlighted = dropTarget?.kind === "root";

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-testid="note-tree"
    >
      {/* Header: create actions (icon row, like Obsidian's explorer) + search */}
      <div className="flex flex-col gap-2 px-2 pb-2 pt-2">
        <div className="flex items-center gap-0.5">
          <TreeIconButton
            label={tActions("new_note")}
            onClick={() => void handleCreateNote(null)}
            testid="note-tree-new-note"
          >
            <FilePlus className="h-4 w-4" aria-hidden />
          </TreeIconButton>
          <TreeIconButton
            label={tActions("new_folder")}
            onClick={() => void handleCreateFolder(null)}
            testid="note-tree-new-folder"
          >
            <FolderPlus className="h-4 w-4" aria-hidden />
          </TreeIconButton>
          <TreeIconButton
            label={tActions("today_aria")}
            onClick={() => void handleCreateDaily()}
            testid="note-tree-today"
          >
            <CalendarDays className="h-4 w-4" aria-hidden />
          </TreeIconButton>
          {expandedIds.length > 0 ? (
            <TreeIconButton
              label={t("collapse_all")}
              onClick={() => setExpandedFolders([])}
              testid="note-tree-collapse-all"
              className="ml-auto"
            >
              <ChevronsDownUp className="h-4 w-4" aria-hidden />
            </TreeIconButton>
          ) : null}
        </div>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-4"
            aria-hidden
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("search_placeholder")}
            data-testid="note-tree-search"
            className={cn(
              "h-7 w-full rounded-[7px] border border-transparent bg-paper-3/60 pl-7 pr-7 text-[12.5px] text-ink",
              "focus:border-accent focus:bg-paper focus:outline-none",
              "placeholder:text-ink-4",
            )}
          />
          {searchQuery.length > 0 ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label={t("search_clear")}
              className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded-[4px] text-ink-3 hover:bg-paper-3 hover:text-ink"
            >
              <X className="h-3 w-3" aria-hidden />
            </button>
          ) : null}
        </div>
        {tagFiltering && activeTagFilter ? (
          <div
            className="flex items-center gap-1.5 rounded-md border border-accent-soft bg-accent-wash px-2 py-1"
            data-testid="note-tree-active-tag-filter"
          >
            <Tag className="h-3 w-3 text-accent" aria-hidden />
            <span className="flex-1 truncate text-[11.5px] font-medium text-accent-ink">
              #{activeTagFilter}
            </span>
            {onClearTagFilter ? (
              <button
                type="button"
                onClick={onClearTagFilter}
                aria-label={tTags("clear_filter")}
                className="grid h-4 w-4 place-items-center rounded text-accent-ink hover:bg-accent-soft"
                data-testid="note-tree-clear-tag-filter"
              >
                <X className="h-2.5 w-2.5" aria-hidden />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Body: tree or empty state */}
      <div
        className={cn(
          "flex-1 overflow-y-auto px-1.5 py-1.5",
          rootHighlighted && "bg-accent-soft/20",
        )}
        onDragOver={onRootDragOver}
        onDrop={onRootDrop}
        data-testid="note-tree-body"
        data-drop-target-root={rootHighlighted ? "true" : "false"}
        data-drop-key={ROOT_DROP_KEY}
      >
        {empty && !draftFolder ? (
          searching ? (
            <EmptyState
              icon={<Search />}
              title={t("empty_search_title")}
              description={t("empty_search_description", { query: searchQuery })}
            />
          ) : tagFiltering && activeTagFilter ? (
            <EmptyState
              icon={<Tag />}
              title={tTags("empty_filter_title")}
              description={tTags("empty_filter_description", {
                tag: activeTagFilter,
              })}
            />
          ) : (
            <EmptyState
              icon={<NotebookPen />}
              title={t("empty_title")}
              description={t("empty_description")}
              action={{
                label: t("empty_cta"),
                onClick: () => void handleCreateNote(null),
              }}
            />
          )
        ) : (
          <div role="tree" aria-label={pick("Notlar", "Notes")} className="flex flex-col gap-px">
            {renderDraftFolder(null, 0)}
            {tree.folders.map((f) => renderFolder(f))}
            {tree.notes.map((n) => renderNote(n, null))}
          </div>
        )}
      </div>

      <NoteTreeMenuLayer {...menuLayerProps} />
    </div>
  );
}

function TreeIconButton({
  label,
  onClick,
  testid,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  testid: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      data-testid={testid}
      className={cn(
        "grid h-7 w-7 place-items-center rounded-[6px] text-ink-3 transition-colors hover:bg-paper-3 hover:text-ink",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
        className,
      )}
    >
      {children}
    </button>
  );
}
