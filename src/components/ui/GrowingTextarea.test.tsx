import { createRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GrowingTextarea } from "./GrowingTextarea";

afterEach(cleanup);

// The heights themselves need a browser: see tests/e2e/learning-tools.e2e.ts.
it("sizes the field with a copy of the text that is no content of its own", () => {
  const ref = createRef<HTMLTextAreaElement>();
  const onChange = vi.fn();
  const field = (value: string) => (
    <GrowingTextarea ref={ref} aria-label="Ask" placeholder="Ask away" value={value} onChange={onChange} className="max-h-40 px-2" />
  );
  const { container, rerender } = render(field("One\n"));
  const textarea = screen.getByRole("textbox", { name: "Ask" });
  expect(ref.current).toBe(textarea);
  expect(textarea).toHaveValue("One\n");
  const copy = container.querySelector("[aria-hidden]")!;
  expect(copy).toHaveAttribute("data-value", "One\n ");
  expect(copy).toHaveClass("max-h-40", "px-2");
  expect(copy).toBeEmptyDOMElement();

  fireEvent.change(textarea, { target: { value: "Two" } });
  expect(onChange).toHaveBeenCalledOnce();
  rerender(field(""));
  expect(copy).toHaveAttribute("data-value", "Ask away ");
});
