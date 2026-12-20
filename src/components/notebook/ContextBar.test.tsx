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

it("offers the vault chip with its scope picker when the workspace has a vault", async () => {
  const user = userEvent.setup();
  const onToggleScope = vi.fn();
  render(<ContextBar {...base} onToggleScope={onToggleScope} vaultPicker={<p>picker</p>} />);

  await user.click(screen.getByRole("switch", { name: "ctx_vault" }));

  expect(onToggleScope).toHaveBeenCalledWith("vault");
  expect(screen.getByText("picker")).toBeInTheDocument();
});
