import { StrictMode, useRef } from "react";
import { afterEach, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { useTutorQuestion } from "@/stores/tutor-question";
import { usePreparedDraft } from "./use-prepared-draft";

function Composer({ sourceId, ready }: { sourceId: string; ready: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [draft, setDraft] = usePreparedDraft(sourceId, ref, ready);
  return <textarea ref={ref} value={draft} disabled={!ready} onChange={(event) => setDraft(event.target.value)} />;
}

afterEach(() => {
  cleanup();
  useTutorQuestion.getState().setPending(null);
});

it("starts with the prepared question once, and focuses it when the source is ready", () => {
  useTutorQuestion.getState().setPending({ sourceId: "s1", draft: "Why?" });
  const { rerender, unmount } = render(<StrictMode><Composer sourceId="s1" ready={false} /></StrictMode>);
  expect(screen.getByRole("textbox")).toHaveValue("Why?");
  rerender(<StrictMode><Composer sourceId="s1" ready /></StrictMode>);
  expect(screen.getByRole("textbox")).toHaveFocus();

  unmount();
  render(<Composer sourceId="s1" ready />);
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(screen.getByRole("textbox")).not.toHaveFocus();
});

it("keeps a question that was meant for another source", () => {
  useTutorQuestion.getState().setPending({ sourceId: "s2", draft: "Why?" });
  render(<Composer sourceId="s1" ready />);
  expect(screen.getByRole("textbox")).toHaveValue("");
  expect(useTutorQuestion.getState().pending?.sourceId).toBe("s2");
});
