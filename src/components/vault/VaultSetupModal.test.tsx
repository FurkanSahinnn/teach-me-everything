import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { usePrefs } from "@/stores/prefs";
import { VaultSetupModal } from "./VaultSetupModal";

vi.mock("next-intl", () => ({ useTranslations: () => (key: string) => key }));
vi.mock("@/components/ui/Toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/i18n/IntlProvider", () => ({ useLocalePick: () => (_tr: string, en: string) => en }));
vi.mock("@/lib/vault/fs-adapter", () => ({
  mkdirRecursive: vi.fn(),
  openDirectoryDialog: vi.fn(),
  resolveDefaultVaultPath: vi.fn(async () => "/docs/TeachMeEverything"),
}));

beforeEach(() => usePrefs.getState().resetVault());
afterEach(cleanup);

it("'Decide later' only closes the wizard when a folder is already set", () => {
  usePrefs.getState().setVaultRootPath("/my/notes");
  const onClose = vi.fn();
  render(<VaultSetupModal open onClose={onClose} />);
  fireEvent.click(screen.getByTestId("vault-choice-later"));
  expect(onClose).toHaveBeenCalled();
  expect(usePrefs.getState().vault.rootPath).toBe("/my/notes");
});

it("'Decide later' on first run finishes setup without a folder", () => {
  render(<VaultSetupModal open onClose={vi.fn()} />);
  fireEvent.click(screen.getByTestId("vault-choice-later"));
  expect(usePrefs.getState().vault).toMatchObject({ rootPath: null, setupCompleted: true });
});
