import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NoteReadingView } from "./NoteReadingView";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
afterEach(cleanup);
beforeAll(() => {
  // jsdom has no layout; the view only needs the call to exist.
  Element.prototype.scrollIntoView = vi.fn();
});

const content = "# Özet\n\nFoton enerjisi frekans ile artar.";

it("keeps a cited line highlighted when the notes page re-renders after opening it", () => {
  const props = { content, vault: true, line: "2", width: 720, fontSize: 16 };
  const { rerender } = render(<NoteReadingView {...props} onWikilinkClick={vi.fn()} />);
  expect(screen.getByText("Foton enerjisi frekans ile artar.")).toHaveClass("ring-accent");

  // Live queries resolving after a fresh navigation re-render the page with
  // the same note; the highlight must survive that.
  rerender(<NoteReadingView {...props} onWikilinkClick={vi.fn()} />);

  expect(screen.getByText("Foton enerjisi frekans ile artar.")).toHaveClass("ring-accent");
});
