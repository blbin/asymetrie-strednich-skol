import type { LayerKey, RoundKey, SchoolRecord, YearKey } from "./types";

export const ARCH_ORDER = [
  "Gravitační tahoun",
  "Elitní sběrač přelivu",
  "Smíšený / přestupní uzel",
  "Stabilní lokální jádro",
  "Záchranná síť",
] as const;

export const ARCHETYPE_COLORS: Record<string, string> = {
  "Gravitační tahoun": "#0F4C5C",
  "Elitní sběrač přelivu": "#2B7A78",
  "Smíšený / přestupní uzel": "#D98E2B",
  "Stabilní lokální jádro": "#64748B",
  "Záchranná síť": "#C85A32",
};

export const FOUNDER_COLORS: Record<string, string> = {
  Veřejný: "#0F766E",
  Soukromý: "#E11D48",
  Církevní: "#D97706",
};

export const LEIDEN_PALETTE = [
  "#0F766E",
  "#4F46E5",
  "#D97706",
  "#E11D48",
  "#0284C7",
  "#7C3AED",
  "#059669",
  "#DC2626",
  "#2563EB",
  "#CA8A04",
  "#9333EA",
  "#0D9488",
  "#EA580C",
  "#BE185D",
];

export const KRAJ_NAMES: Record<string, string> = {
  CZ010: "Hl. m. Praha",
  CZ020: "Středočeský",
  CZ031: "Jihočeský",
  CZ032: "Plzeňský",
  CZ041: "Karlovarský",
  CZ042: "Ústecký",
  CZ051: "Liberecký",
  CZ052: "Královéhradecký",
  CZ053: "Pardubický",
  CZ063: "Vysočina",
  CZ064: "Jihomoravský",
  CZ071: "Olomoucký",
  CZ072: "Zlínský",
  CZ080: "Moravskoslezský",
};

export const KRAJ_PALETTE: Record<string, string> = {
  CZ010: "#0F766E",
  CZ020: "#0284C7",
  CZ031: "#059669",
  CZ032: "#4F46E5",
  CZ041: "#E11D48",
  CZ042: "#DC2626",
  CZ051: "#2563EB",
  CZ052: "#D97706",
  CZ053: "#CA8A04",
  CZ063: "#7C3AED",
  CZ064: "#0D9488",
  CZ071: "#9333EA",
  CZ072: "#EA580C",
  CZ080: "#BE185D",
};

export const FORMA_LABELS: Record<string, string> = {
  den: "denní",
  dal: "dálková",
  komb: "kombinovaná",
  dist: "distanční",
  vec: "večerní",
  den2: "denní zkr.",
};

export const LAYER_LABELS: Record<LayerKey, string> = {
  PRELIV_REALIZOVANY: "Realizovaný přeliv (V2)",
  PRELIV_PREFERENCE: "Preferenční spád (V1)",
  PRELIV_VYSAVANI: "Kanonické vysávání (V3)",
};

export function esc(str: unknown): string {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function fmtNum(val: number | null | undefined, decimals = 1, suffix = ""): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const sign = val < 0 ? "−" : "";
  const abs = Math.abs(val);
  const fixed = abs.toFixed(decimals);
  const [intPart, decPart] = fixed.split(".");
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  return `${sign}${grouped}${decPart ? `,${decPart}` : ""}${suffix}`;
}

export function fmtSigned(val: number | null | undefined, decimals = 1, suffix = ""): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const prefix = val > 0 ? "+" : "";
  return `${prefix}${fmtNum(val, decimals, suffix)}`;
}

export function stripDiacritics(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function tipIcon(text: string, label: string): string {
  return `<button type="button" class="tip-btn" data-tip="${esc(text)}" aria-label="${esc(label)}">?</button>`;
}

export function jpzBreakdownText(
  cj: number | null | undefined,
  ma: number | null | undefined
): string {
  if (cj === null || cj === undefined || ma === null || ma === undefined) return "";
  return `ČJ: ${fmtNum(cj, 1, " b.")} (${fmtNum(cj * 2, 0, " %")}) · MA: ${fmtNum(ma, 1, " b.")} (${fmtNum(ma * 2, 0, " %")})`;
}

export function jpzBreakdownHtml(
  cj: number | null | undefined,
  ma: number | null | undefined
): string {
  const txt = jpzBreakdownText(cj, ma);
  return txt ? `<br/><span style="color:#52606D">${esc(txt)}</span>` : "";
}

export function renderJpzBadge(
  val: number | null | undefined,
  cj: number | null | undefined,
  ma: number | null | undefined,
  decimals = 1
): string {
  if (val === null || val === undefined || Number.isNaN(val)) return "—";
  const label = fmtNum(val, decimals, " b.");
  const tip = jpzBreakdownText(cj, ma);
  if (!tip) return label;
  return `<span class="jpz-hover" data-tip="${esc(tip)}" tabindex="0">${label}</span>`;
}

export function formatPeriodLabel(year: YearKey, round: RoundKey): string {
  return `${year === "ALL" ? "2024–2026" : year} · ${round}. kolo`;
}

export function shortLabel(name: string, maxLen = 24): string {
  return name.length > maxLen ? `${name.slice(0, maxLen - 1).trimEnd()}…` : name;
}

export function formatSchoolLabel(s: SchoolRecord, maxLen?: number): string {
  const base = maxLen ? shortLabel(s.n, maxLen) : s.n;
  if (s.ob && stripDiacritics(s.n).includes(stripDiacritics(s.ob))) {
    return base;
  }
  return s.ob ? `${base} (${s.ob})` : base;
}
