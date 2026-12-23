import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContextBar } from "./ContextBar";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
afterEach(cleanup);

const base = { scopes: [], onToggleScope: vi.fn(), webEnabled: false, onToggleWeb: vi.fn() };

it("does not offer the vault chip in a workspace without an imported vault", () => {
  render(<ContextBar {...base} />);
  expect(screen.queryByRole("switch", { name: "ctx_vault" })).not.toBeInTheDocument();
});

it("does not offer web search for a provider that cannot search", async () => {
  const user = userEvent.setup();
  const onToggleWeb = vi.fn();
  render(<ContextBar {...base} webEnabled webSupported={false} onToggleWeb={onToggleWeb} />);
  const web = screen.getByRole("switch", { name: "ctx_web" });

  await user.click(web);

  expect(web).toBeDisabled();
  expect(web).not.toBeChecked();
  expect(web).toHaveAccessibleDescription("toggle_unsupported");
  expect(onToggleWeb).not.toHaveBeenCalled();
});

it("offers the vault chip with its scope picker when the workspace has a vault", async () => {
  const user = userEvent.setup();
  const onToggleScope = vi.fn();
  render(<ContextBar {...base} onToggleScope={onToggleScope} vaultPicker={<p>picker</p>} />);

  await user.click(screen.getByRole("switch", { name: "ctx_vault" }));

  expect(onToggleScope).toHaveBeenCalledWith("vault");
  expect(screen.getByText("picker")).toBeInTheDocument();
});
