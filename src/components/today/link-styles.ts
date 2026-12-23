// Navigation that looks like a button stays a link; a <button> inside an <a> is invalid.
const BASE =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] border px-4 py-2 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-paper";

export const PRIMARY_LINK = `${BASE} border-transparent bg-action text-on-action hover:brightness-105`;
export const SECONDARY_LINK = `${BASE} border-rule-strong bg-paper text-ink hover:bg-paper-3`;
