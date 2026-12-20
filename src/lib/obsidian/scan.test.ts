import { expect, it, vi } from "vitest";
import { desktopFolder, scanFolder, selectFiles } from "./scan";

const io = vi.hoisted(() => ({
  readDir: vi.fn(async (dir: string) => {
    if (dir === "D:/Demo") return [
      {name:".obsidian", isDirectory:true}, {name:".git", isDirectory:true},
      {name:".trash", isDirectory:true}, {name:"shortcut", isDirectory:true, isSymlink:true},
      {name:"Fizik", isDirectory:true}, {name:"x.png", isFile:true}, {name:"big.pdf", isFile:true},
    ];
    if (dir === "D:/Demo/Fizik") return [{name:"A.md", isFile:true}];
    throw new Error("Unexpected directory " + dir);
  }),
  lstat: vi.fn(async (path:string) => ({isSymlink:false,isFile:path !== "D:/Demo",
    size:path.endsWith("pdf") ? 100000000 : 8, mtime:new Date(100), birthtime:new Date(10)})),
  readFile: vi.fn(async () => new TextEncoder().encode("![[x.png]]")),
}));
vi.mock("@tauri-apps/plugin-fs", () => io);
it("restricts traversal, defers binary reads and rejects files that change after preview", async () => {
  const dir = await desktopFolder("D:/Demo");
  const preview = selectFiles(await scanFolder(dir),{excluded:[], attachments:true});
  expect(io.readDir).toHaveBeenCalledTimes(2);
  expect(io.readFile).toHaveBeenCalledWith("D:/Demo/Fizik/A.md");
  expect(preview.files.map((f)=>f.path)).toEqual(["x.png","Fizik/A.md"]);
  expect(preview.issues).toEqual([{path:"shortcut",reason:"read"},{path:"big.pdf",reason:"large"}]);
  io.lstat.mockResolvedValueOnce({ isSymlink:true, isFile:true, size:8,mtime:new Date(100),birthtime:new Date(10) });
  await expect(preview.files[0]?.read()).rejects.toThrow();
  expect(io.readFile).toHaveBeenCalledTimes(1);
});

it("reports Canvas and Bases files by name and other formats as unsupported", async () => {
  const paths = ["Pano.canvas", "Harita.CANVAS", "Görevler.base", "Arşiv.Base", "notlar.txt", "canvas", "x.canvas.md"];
  const read = vi.fn(async () => new Blob([""]));
  const scan = await scanFolder({ name: "Kasa", root: null, skipped: [],
    entries: paths.map((path) => ({ path, size: 2, modified: 1, read })) });
  expect(scan.issues).toEqual([
    { path: "Pano.canvas", reason: "canvas" }, { path: "Harita.CANVAS", reason: "canvas" },
    { path: "Görevler.base", reason: "bases" }, { path: "Arşiv.Base", reason: "bases" },
    { path: "notlar.txt", reason: "unsupported" }, { path: "canvas", reason: "unsupported" },
  ]);
  expect(scan.files.map((f) => f.path)).toEqual(["x.canvas.md"]);
  expect(read).toHaveBeenCalledTimes(1);
});

it("takes the extension from the file name only, so extensionless files are unsupported", async () => {
  const read = vi.fn(async () => new Blob(["metin"]));
  const scan = await scanFolder({ name: "Kasa", root: null, skipped: [],
    entries: ["md", "v1.2/README", "v1.2/not.md"].map((path) => ({ path, size: 5, modified: 1, read })) });
  expect(scan.issues).toEqual([{ path: "md", reason: "unsupported" }, { path: "v1.2/README", reason: "unsupported" }]);
  expect(scan.files.map((f) => f.path)).toEqual(["v1.2/not.md"]);
});
