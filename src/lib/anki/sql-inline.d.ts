// The build with the WebAssembly inside the script: no asset path to get right
// in the static export or in Tauri.
declare module "sql.js/dist/sql-wasm-inline.js" {
  import type { InitSqlJsStatic } from "sql.js";
  const initSqlJs: InitSqlJsStatic;
  export default initSqlJs;
}
