import { useRef } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { useRoomForComposer } from "./use-room-for-composer";

let resized = () => {};
const scrollIntoView = vi.fn();
let list: HTMLElement;
let form: HTMLElement;

function Chat() {
  const listRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  useRoomForComposer(listRef, composerRef);
  return <><div ref={listRef} data-testid="list" /><form aria-label="Ask"><textarea ref={composerRef} /></form></>;
}

/** jsdom has no layout: the list and the form share 600px, and the messages take 1000px. */
function layout(formHeight: number) {
  Object.defineProperty(form, "offsetHeight", { configurable: true, value: formHeight });
  Object.defineProperty(list, "clientHeight", { configurable: true, value: 600 - formHeight });
  Object.defineProperty(list, "scrollHeight", { configurable: true, value: 1000 });
  resized();
}

beforeEach(() => {
  scrollIntoView.mockClear();
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resized = callback; }
    observe() {}
    disconnect() {}
  });
  render(<Chat />);
  list = screen.getByTestId("list");
  form = screen.getByRole("form");
  form.scrollIntoView = scrollIntoView;
  layout(100);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("keeps the last message in view, but only if it was in view", () => {
  list.scrollTop = 500;
  layout(300);
  expect(list.scrollTop).toBe(1000);

  layout(100);
  list.scrollTop = 200;
  layout(300);
  expect(list.scrollTop).toBe(200);
});

it("shows the end of a growing composer while it is being typed in", () => {
  layout(200);
  expect(scrollIntoView).not.toHaveBeenCalled();
  screen.getByRole("textbox").focus();
  layout(150);
  expect(scrollIntoView).not.toHaveBeenCalled();
  layout(300);
  expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
});
