import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { undo } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import { DEFAULT_NOTE_EDITOR_PREFS } from "@/lib/notes/editor-prefs";
import { NoteEditor, type NoteEditorProps } from "./NoteEditor";

const stable = vi.hoisted(() => ({ t: Object.assign((key: string) => key, { raw: () => ({}) }) }));
vi.mock("next-intl", () => ({ useTranslations: () => stable.t }));

let view: EditorView;
const base: Omit<NoteEditorProps, "noteId" | "content"> = {
  prefs: DEFAULT_NOTE_EDITOR_PREFS,
  onPrefsChange: () => {},
  onColorUsed: () => {},
  onEditorReady: (v) => {
    if (v) view = v;
  },
};

const doc = () => view.state.doc.toString();
const type = (insert: string, at = view.state.doc.length) =>
  act(() => view.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length } }));
const autosave = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(1000);
  });

beforeEach(() => {
  // CodeMirror measures text; jsdom has no layout.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("NoteEditor save target", () => {
  it("saves to the note the text was typed in when the note changes without a key", async () => {
    const saveA = vi.fn();
    const saveB = vi.fn();
    const ui = render(<NoteEditor {...base} noteId="a" content="A" onChange={saveA} />);
    type(" edit");

    ui.rerender(<NoteEditor {...base} noteId="b" content="B" onChange={saveB} />);
    await autosave();

    expect([...saveA.mock.calls, ...saveB.mock.calls].map(([text, id]) => [id, text])).toEqual([["a", "A edit"]]);
    expect(doc()).toBe("B");
  });

  it("flushes on unmount with the id of its note", () => {
    const save = vi.fn();
    const ui = render(<NoteEditor {...base} noteId="a" content="A" onChange={save} />);
    type("!");
    ui.unmount();
    expect(save.mock.calls).toEqual([["A!", "a"]]);
  });
});

describe("NoteEditor external changes", () => {
  const props = (content: string, extra: Partial<NoteEditorProps> = {}) => ({
    ...base,
    noteId: "a",
    content,
    ...extra,
  });

  it("shows an external change, keeps the cursor and does not save it back", async () => {
    const save = vi.fn();
    const ui = render(<NoteEditor {...props("# Old\n\nbody", { onChange: save })} />);
    act(() => view.dispatch({ selection: { anchor: view.state.doc.length } }));

    ui.rerender(<NoteEditor {...props("# Renamed\n\nbody", { onChange: save })} />);
    await autosave();

    expect(doc()).toBe("# Renamed\n\nbody");
    expect(view.state.selection.main.anchor).toBe(doc().length);
    expect(save).not.toHaveBeenCalled();
    type("!");
    await autosave();
    expect(save.mock.calls).toEqual([["# Renamed\n\nbody!", "a"]]);
  });

  it("keeps undo history of the user's own typing", () => {
    const ui = render(<NoteEditor {...props("# Old\n\nbody")} />);
    type("!");
    ui.rerender(<NoteEditor {...props("# Renamed\n\nbody!")} />);
    act(() => void undo(view));
    expect(doc()).toBe("# Renamed\n\nbody");
  });

  it("applies a rename on top of unsaved typing and saves both", async () => {
    const save = vi.fn();
    const onConflict = vi.fn();
    const extra = { onChange: save, onConflict };
    const ui = render(<NoteEditor {...props("# Old\n\nbody\n", extra)} />);
    type("unsaved");

    ui.rerender(<NoteEditor {...props("# Renamed\n\nbody\n", extra)} />);
    await autosave();

    expect(save.mock.calls).toEqual([["# Renamed\n\nbody\nunsaved", "a"]]);
    expect(onConflict).not.toHaveBeenCalled();
  });

  it("hands over the external version when both sides changed the same line", async () => {
    const save = vi.fn();
    const onConflict = vi.fn();
    const extra = { onChange: save, onConflict };
    const ui = render(<NoteEditor {...props("line", extra)} />);
    type(" mine");

    ui.rerender(<NoteEditor {...props("line theirs", extra)} />);
    await autosave();

    expect(save.mock.calls).toEqual([["line mine", "a"]]);
    expect(onConflict.mock.calls).toEqual([["line theirs", "a"]]);
  });

  it("ignores the echo of its own save while the user keeps typing", async () => {
    const save = vi.fn();
    const onConflict = vi.fn();
    const extra = { onChange: save, onConflict };
    const ui = render(<NoteEditor {...props("one", extra)} />);
    type(" two");
    await autosave();
    type(" three");

    ui.rerender(<NoteEditor {...props("one two", extra)} />);

    expect(doc()).toBe("one two three");
    expect(onConflict).not.toHaveBeenCalled();
  });

  it("does not treat a CRLF copy of its own text as a change", () => {
    const save = vi.fn();
    const ui = render(<NoteEditor {...props("a\r\nb", { onChange: save })} />);
    ui.rerender(<NoteEditor {...props("a\nb", { onChange: save })} />);
    ui.unmount();
    expect(save).not.toHaveBeenCalled();
  });
});

describe("NoteEditor saves in flight", () => {
  const BASE = "one\n\ntwo\n\nthree";
  const MINE = "one\n\ntwo\n\nthree mine";
  const EXT = "one ext\n\ntwo\n\nthree";
  const BOTH = "one ext\n\ntwo\n\nthree mine";

  function setup() {
    const saves: { text: string; resolve: () => void; reject: () => void }[] = [];
    const save = vi.fn(
      (text: string) =>
        new Promise<void>((resolve, reject) => {
          saves.push({ text, resolve, reject: () => reject(new Error("quota")) });
        }),
    );
    const onConflict = vi.fn();
    const el = (content: string) => (
      <NoteEditor {...base} noteId="a" content={content} onChange={save} onConflict={onConflict} />
    );
    const ui = render(el(BASE));
    return {
      saves,
      onConflict,
      texts: () => saves.map((s) => s.text),
      arrive: (content: string) => ui.rerender(el(content)),
      finish: (i: number) => act(async () => saves[i]!.resolve()),
      fail: (i: number) => act(async () => saves[i]!.reject()),
    };
  }

  it("keeps both texts when an external version arrives before the save commits", async () => {
    const t = setup();
    type(" mine");
    await autosave();

    t.arrive(EXT);
    await t.finish(0);
    // The older save commits after the external write and is echoed.
    t.arrive(MINE);
    await autosave();

    expect(doc()).toBe(BOTH);
    expect(t.texts()).toEqual([MINE, BOTH]);
    type("!");
    expect(doc()).toBe(BOTH + "!");
    expect(t.onConflict).not.toHaveBeenCalled();
  });

  it("merges an external version that follows the echo of its save", async () => {
    const t = setup();
    type(" mine");
    await autosave();
    await t.finish(0);
    t.arrive(MINE);

    t.arrive("one ext\n\ntwo\n\nthree mine");
    await autosave();

    expect(doc()).toBe(BOTH);
    expect(t.texts()).toEqual([MINE]);
    expect(t.onConflict).not.toHaveBeenCalled();
  });

  it("keeps both texts when the save resolved but its echo has not arrived", async () => {
    const t = setup();
    type(" mine");
    await autosave();
    await t.finish(0);

    t.arrive(EXT);
    await autosave();

    expect(doc()).toBe(BOTH);
    expect(t.texts()).toEqual([MINE, BOTH]);
  });

  it("saves the user's text again when an external version clashes with a save in flight", async () => {
    const t = setup();
    type(" mine");
    await autosave();

    t.arrive(BASE + " theirs");
    await autosave();

    expect(doc()).toBe(MINE);
    expect(t.onConflict.mock.calls).toEqual([[BASE + " theirs", "a"]]);
    expect(t.texts()).toEqual([MINE, MINE]);
  });

  it("does not merge or lose keystrokes with two saves in flight", async () => {
    const t = setup();
    type(" a");
    await autosave();
    type(" b");
    await autosave();
    type(" c");

    await t.finish(0);
    t.arrive(BASE + " a");
    await t.finish(1);
    t.arrive(BASE + " a b");
    await autosave();
    await t.finish(2);
    t.arrive(BASE + " a b c");

    expect(doc()).toBe(BASE + " a b c");
    expect(t.texts()).toEqual([BASE + " a", BASE + " a b", BASE + " a b c"]);
    expect(t.onConflict).not.toHaveBeenCalled();
  });

  it("still counts the text of a failed save as unsaved", async () => {
    const t = setup();
    type(" mine");
    await autosave();
    await t.fail(0);

    t.arrive(EXT);
    await autosave();

    expect(doc()).toBe(BOTH);
    expect(t.texts()).toEqual([MINE, BOTH]);
  });

  it("adds nothing when the external version equals the user's text", async () => {
    const t = setup();
    type(" mine");
    await autosave();

    t.arrive(MINE);
    await autosave();

    expect(doc()).toBe(MINE);
    expect(t.texts()).toEqual([MINE]);
    expect(t.onConflict).not.toHaveBeenCalled();
  });

  it("keeps a later external version undoable only for the user's own typing", async () => {
    const t = setup();
    type(" mine");
    await autosave();
    t.arrive(EXT);

    act(() => void undo(view));

    expect(doc()).toBe(EXT);
  });
});
