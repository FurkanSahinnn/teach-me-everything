import { readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Next 16 can report ready after a partial initial Watchpack scan. Dynamic
// workspace routes then keep returning 404 until the next app directory event.
// Remove this dev-only workaround once vercel/next.js#97920 ships in our version.
export async function ensureWorkspaceRoutes(root = process.cwd()): Promise<void> {
  const app = join(root, "src", "app");
  const types = join(root, ".next", "dev", "types", "routes.d.ts");
  const files = await readdir(join(app, "w"), { recursive: true });
  const routes = files
    .map((file) => file.replaceAll("\\", "/"))
    .filter((file) => file.endsWith("/page.tsx"))
    .map((file) => `"/w/${file.slice(0, -"/page.tsx".length)}"`);

  async function complete() {
    const manifest = await readFile(types, "utf8");
    const pages = manifest.split("\n").find((line) => line.startsWith("type AppRoutes ="));
    return pages && routes.every((route) => pages.includes(route));
  }

  if (await complete()) return;
  // Give an in-flight scan time to settle before requesting a fresh one.
  await delay(150);
  if (await complete()) return;

  const marker = join(app, `.tme-rescan-${process.pid}.tmp`);
  await writeFile(marker, "", { flag: "wx" });
  try {
    for (let i = 0; i < 20; i++) {
      await delay(100);
      if (await complete()) return;
    }
    console.warn("[dev] Workspace routes still missing after requesting a rescan.");
  } finally {
    await unlink(marker);
  }
}
