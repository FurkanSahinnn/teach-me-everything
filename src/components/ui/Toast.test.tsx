import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { usePrefs } from "@/stores/prefs";
import { ToastProvider, useToast } from "./Toast";

afterEach(cleanup);

function Raise() {
  const { toast } = useToast();
  return <button onClick={() => toast({ variant: "error", title: "Failed", description: "401 Incorrect API key: sk-proj-abcdEFGH12345678" })}>raise</button>;
}

it("localises its labels and never shows an API key from an error", () => {
  usePrefs.setState({ locale: "tr" });
  render(<ToastProvider><Raise /></ToastProvider>);
  fireEvent.click(screen.getByText("raise"));
  expect(screen.getByRole("region", { name: "Bildirimler" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "Bildirimi kapat" })).toBeTruthy();
  expect(document.body.textContent).not.toContain("abcdEFGH");
});
