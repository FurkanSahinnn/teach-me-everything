import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ensureWorkspaceRoutes } from "./dev-workspace-routes";

describe("dev workspace route scan", () => {
  let root: string;
  let app: string;
  let types: string;
  const complete = 'type AppRoutes = "/w/[id]" | "/w/[id]/chat" | "/w/[id]/read/[sourceId]"';

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "tme-dev-routes-"));
    app = join(root, "src", "app");
    types = join(root, ".next", "dev", "types", "routes.d.ts");
    await mkdir(join(root, ".next", "dev", "types"), { recursive: true });
    for (const route of ["[id]", "[id]/chat", "[id]/read/[sourceId]"]) {
      const folder = join(app, "w", route);
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, "page.tsx"), "");
    }
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("leaves the app alone when the first scan is complete", async () => {
    await writeFile(types, complete);
    await ensureWorkspaceRoutes(root);
    expect(await readdir(app)).toEqual(["w"]);
  });

  it("requests a rescan for a missing page even when a rewrite already names it", async () => {
    await writeFile(types, 'type AppRoutes = "/w/[id]" | "/w/[id]/chat"\ntype RewriteRoutes = "/w/[id]/read/[sourceId]"');
    const pending = ensureWorkspaceRoutes(root);
    await vi.waitFor(async () => {
      expect((await readdir(app)).some((name) => name.startsWith(".tme-rescan-"))).toBe(true);
    });
    await writeFile(types, complete);
    await pending;
    expect(await readdir(app)).toEqual(["w"]);
  });
});
