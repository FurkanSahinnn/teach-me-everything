import type { SqlJsStatic } from "sql.js";

export type LoadSql = () => Promise<SqlJsStatic>;

/** Loaded on demand: the script is about 1 MB. */
export const loadSql: LoadSql = async () => (await import("sql.js/dist/sql-wasm-inline.js")).default();
