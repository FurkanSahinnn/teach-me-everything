/** "31.01.2026 14.05": titles become file names, so no colons or slashes. */
export function conflictStamp(date: Date): string {
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${two(date.getDate())}.${two(date.getMonth() + 1)}.${date.getFullYear()} ${two(date.getHours())}.${two(date.getMinutes())}`;
}
