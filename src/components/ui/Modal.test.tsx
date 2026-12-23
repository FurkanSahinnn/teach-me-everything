import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Modal } from "./Modal";
import { usePrefs } from "@/stores/prefs";

afterEach(cleanup);

it("keeps focus while updating the close handler and Escape policy", () => {
  const initial = vi.fn(), updated = vi.fn();
  const { rerender } = render(<Modal open onClose={initial} title="Edit"><input aria-label="Title" /></Modal>);
  const input = screen.getByRole("textbox");
  input.focus();
  rerender(<Modal open onClose={updated} title="Edit"><input aria-label="Title" /></Modal>);
  expect(input).toHaveFocus();
  fireEvent.keyDown(window, { key: "Escape" });
  expect(initial).not.toHaveBeenCalled();
  expect(updated).toHaveBeenCalledTimes(1);
  rerender(<Modal open onClose={updated} closeOnEsc={false} title="Edit"><input aria-label="Title" /></Modal>);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(updated).toHaveBeenCalledTimes(1);
});

it("keeps an autoFocus field focused and returns focus to the opener", async () => {
  const opener = document.body.appendChild(document.createElement("button"));
  opener.focus();
  const view = render(<Modal open onClose={vi.fn()} title="Edit"><input aria-label="One" /><input aria-label="Two" autoFocus /></Modal>);
  await nextFrames();
  expect(screen.getByRole("textbox", { name: "Two" })).toHaveFocus();
  view.rerender(<Modal open={false} onClose={vi.fn()} title="Edit" />);
  expect(opener).toHaveFocus();
  opener.remove();
});

it("focuses the first field rather than the close button", async () => {
  render(<Modal open onClose={vi.fn()} title="Edit"><input aria-label="One" /></Modal>);
  await nextFrames();
  expect(screen.getByRole("textbox")).toHaveFocus();
});

it("closes only the topmost dialog on Escape", () => {
  const outer = vi.fn(), inner = vi.fn();
  const view = render(<><Modal open onClose={outer} title="Outer" /><Modal open={false} onClose={inner} title="Inner" /></>);
  view.rerender(<><Modal open onClose={outer} title="Outer" /><Modal open onClose={inner} title="Inner" /></>);
  fireEvent.keyDown(window, { key: "Escape" });
  expect(inner).toHaveBeenCalledTimes(1);
  expect(outer).not.toHaveBeenCalled();
});

it("labels the close button in the interface language", () => {
  usePrefs.setState({ locale: "tr" });
  render(<Modal open onClose={vi.fn()} title="Edit" />);
  expect(screen.getByRole("button", { name: "Kapat" })).toBeTruthy();
  usePrefs.setState({ locale: "en" });
});

function nextFrames(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}
