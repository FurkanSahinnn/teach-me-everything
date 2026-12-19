/** Accept Turkish queries typed without diacritics, including capital I/İ. */
export function normalizeSearch(value: string): string {
  return value.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replaceAll("ı", "i");
}
