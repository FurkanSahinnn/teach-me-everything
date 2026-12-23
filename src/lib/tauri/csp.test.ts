import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The desktop shell has no next.config headers, so tauri.conf.json is the only
// CSP the packaged app gets. These assertions pin what it must block and allow.
const read = (file: string): unknown =>
  JSON.parse(readFileSync(resolve(process.cwd(), file), "utf8"));

const security = (
  read("src-tauri/tauri.conf.json") as {
    app: {
      security: {
        csp: string | null;
        dangerousDisableAssetCspModification?: string[] | boolean;
      };
    };
  }
).app.security;

const directives = new Map(
  (security.csp ?? "")
    .split(";")
    .map((part) => part.trim().split(/\s+/))
    .filter((parts) => parts[0])
    .map((parts) => [parts[0] as string, parts.slice(1)]),
);
const sources = (name: string): string[] => directives.get(name) ?? [];

// onnxruntime-web (local embeddings) loads its wasm loader from jsDelivr.
const ort = (read("node_modules/onnxruntime-web/package.json") as { version: string }).version;
const ORT_DIST = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort}/dist/`;

describe("desktop CSP", () => {
  it("blocks remote images, frames and objects", () => {
    expect(sources("default-src")).toEqual(["'self'"]);
    expect(sources("img-src")).toEqual(["'self'", "data:", "blob:"]);
    expect(sources("frame-src")).toEqual(["blob:"]);
    expect(sources("object-src")).toEqual(["blob:"]);
  });

  it("allows no remote script beyond the pinned onnxruntime files, and no eval", () => {
    expect(sources("script-src")).toEqual([
      "'self'",
      "'wasm-unsafe-eval'",
      "blob:",
      ORT_DIST,
    ]);
  });

  it("allows IPC, workers, blob audio and the webview's native fetch targets", () => {
    for (const source of [
      "'self'",
      "ipc:",
      "http://ipc.localhost",
      "https://api.crossref.org",
      "https://huggingface.co",
      ORT_DIST,
      "http://localhost:*",
      "http://127.0.0.1:*",
      "http://*.local:*",
    ]) {
      expect(sources("connect-src")).toContain(source);
    }
    expect(sources("connect-src")).not.toContain("http:");
    expect(sources("connect-src")).not.toContain("https:");
    expect(sources("worker-src")).toEqual(["'self'", "blob:"]);
    expect(sources("media-src")).toContain("blob:");
    expect(sources("font-src")).toContain("'self'");
  });

  it("keeps inline styles working: Tauri must not add a nonce to style-src", () => {
    expect(sources("style-src")).toEqual(["'self'", "'unsafe-inline'"]);
    expect(security.dangerousDisableAssetCspModification).toEqual(["style-src"]);
  });
});
