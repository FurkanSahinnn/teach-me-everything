export type WorkspaceColor = {
  id: string;
  hex: string;
  nameTr: string;
  nameEn: string;
};

export const WORKSPACE_COLORS: WorkspaceColor[] = [
  { id: "amber", hex: "#B86E00", nameTr: "Kehribar", nameEn: "Amber" },
  { id: "plum", hex: "#6E3A7B", nameTr: "Erik", nameEn: "Plum" },
  { id: "teal", hex: "#0F6E68", nameTr: "Çam", nameEn: "Teal" },
  { id: "slate", hex: "#3D4756", nameTr: "Çelik", nameEn: "Slate" },
  { id: "rose", hex: "#A8294F", nameTr: "Gül", nameEn: "Rose" },
  { id: "sage", hex: "#4F6B3D", nameTr: "Adaçayı", nameEn: "Sage" },
  { id: "indigo", hex: "#3946A8", nameTr: "Çivit", nameEn: "Indigo" },
  { id: "sand", hex: "#876B3C", nameTr: "Kum", nameEn: "Sand" },
];

export function deriveInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return "";
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toUpperCase();
  }
  return ((parts[0]![0] ?? "") + (parts[1]![0] ?? "")).toUpperCase();
}

// Choose the higher contrast foreground for the workspace's own cover color.
export function workspaceBadgeStyle(backgroundColor: string) {
  const rgb = Number.parseInt(backgroundColor.slice(1), 16);
  function linear(channel: number) {
    const c = (channel & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }
  const luminance = 0.2126 * linear(rgb >> 16) + 0.7152 * linear(rgb >> 8) + 0.0722 * linear(rgb);
  return { backgroundColor, color: luminance > 0.179 ? "black" : "white" };
}
