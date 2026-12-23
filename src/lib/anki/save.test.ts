import { afterEach, describe, expect, it, vi } from "vitest";
import { saveExport } from "./save";

const state = vi.hoisted(() => ({ desktop: false, path: null as string | null }));
const download = vi.fn();
const writeFile = vi.fn();
const writeTextFile = vi.fn();
vi.mock("@/lib/storage/file-handle", () => ({ downloadBlob: (...args: unknown[]) => download(...args) }));
vi.mock("@/lib/tauri/env", () => ({ isTauriEnvWithOverride: () => state.desktop }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: async () => state.path }));
vi.mock("@tauri-apps/plugin-fs", () => ({ writeFile: (...a: unknown[]) => writeFile(...a), writeTextFile: (...a: unknown[]) => writeTextFile(...a) }));

describe("saveExport", () => {
  afterEach(() => vi.clearAllMocks());

  it("downloads in the browser", async () => {
    state.desktop = false;
    expect(await saveExport("x", "a.txt")).toBe("started");
    expect(download).toHaveBeenCalledWith(expect.any(Blob), "a.txt");
  });

  it("writes where the desktop user chooses", async () => {
    state.desktop = true;
    state.path = null;
    expect(await saveExport(new Uint8Array([1]), "a.apkg")).toBe("cancelled");
    state.path = "C:/a.apkg";
    expect(await saveExport(new Uint8Array([1]), "a.apkg")).toBe("saved");
    expect(writeFile).toHaveBeenCalledWith("C:/a.apkg", new Uint8Array([1]));
    state.path = "C:/a.txt";
    await saveExport("x", "a.txt");
    expect(writeTextFile).toHaveBeenCalledWith("C:/a.txt", "x");
  });
});
