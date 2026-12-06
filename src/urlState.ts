import type { LayerKey, YearKey } from "./types.ts";

export type TabId = "explorer" | "regions" | "map" | "stresstest" | "guide";
export type HistoryMode = "push" | "replace" | "none";

export interface AppUrlState {
  tab: TabId;
  school: string;
  layer: LayerKey;
  year: YearKey;
  flowsYear: YearKey;
  mapRegion: string;
  mapFounder: string;
  mapArch: string;
  mapSector: string;
  mapKkov: string;
  stressYear: number;
}

export const DEFAULT_STATE: AppUrlState = {
  tab: "explorer",
  school: "600005542",
  layer: "PRELIV_REALIZOVANY",
  year: "2026",
  flowsYear: "2026",
  mapRegion: "ALL",
  mapFounder: "ALL",
  mapArch: "ALL",
  mapSector: "ALL",
  mapKkov: "ALL",
  stressYear: 2035,
};

const VALID_TABS = new Set<TabId>(["explorer", "regions", "map", "stresstest", "guide"]);
const VALID_YEARS = new Set<YearKey>(["2024", "2025", "2026"]);

const LAYER_TO_SLUG: Record<LayerKey, string> = {
  PRELIV_REALIZOVANY: "realizovany",
  PRELIV_PREFERENCE: "preference",
  PRELIV_VYSAVANI: "vysavani",
};

const SLUG_TO_LAYER: Record<string, LayerKey> = {
  realizovany: "PRELIV_REALIZOVANY",
  PRELIV_REALIZOVANY: "PRELIV_REALIZOVANY",
  preference: "PRELIV_PREFERENCE",
  PRELIV_PREFERENCE: "PRELIV_PREFERENCE",
  vysavani: "PRELIV_VYSAVANI",
  PRELIV_VYSAVANI: "PRELIV_VYSAVANI",
};

const FOUNDER_TO_SLUG: Record<string, string> = {
  "Veřejný": "verejny",
  "Soukromý": "soukromy",
  "Církevní": "cirkevni",
};

const SLUG_TO_FOUNDER: Record<string, string> = {
  verejny: "Veřejný",
  "Veřejný": "Veřejný",
  soukromy: "Soukromý",
  "Soukromý": "Soukromý",
  cirkevni: "Církevní",
  "Církevní": "Církevní",
};

const ARCH_TO_SLUG: Record<string, string> = {
  "Gravitační tahoun": "tahoun",
  "Elitní sběrač přelivu": "sberac",
  "Smíšený / přestupní uzel": "uzel",
  "Stabilní lokální jádro": "jadro",
  "Záchranná síť": "zachranna-sit",
};

const SLUG_TO_ARCH: Record<string, string> = {
  tahoun: "Gravitační tahoun",
  "Gravitační tahoun": "Gravitační tahoun",
  sberac: "Elitní sběrač přelivu",
  "Elitní sběrač přelivu": "Elitní sběrač přelivu",
  uzel: "Smíšený / přestupní uzel",
  "Smíšený / přestupní uzel": "Smíšený / přestupní uzel",
  jadro: "Stabilní lokální jádro",
  "Stabilní lokální jádro": "Stabilní lokální jádro",
  "zachranna-sit": "Záchranná síť",
  "Záchranná síť": "Záchranná síť",
};

function parseYearKey(raw: string | null, fallback: YearKey): YearKey {
  if (raw && VALID_YEARS.has(raw as YearKey)) {
    return raw as YearKey;
  }
  return fallback;
}

function parseStressYear(raw: string | null, fallback: number): number {
  if (!raw || !/^\d{4}$/.test(raw)) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 2026 || n > 2035) return fallback;
  return n;
}

export function parseUrlState(
  search: string,
  validSchoolIds: ReadonlySet<string>,
  validRegionCodes: ReadonlySet<string>,
  validSectors: ReadonlySet<string> = new Set(),
  validKkovCodes: ReadonlySet<string> = new Set()
): AppUrlState {
  const params = new URLSearchParams(search);

  const rawTab = params.get("tab");
  const tab: TabId =
    rawTab && VALID_TABS.has(rawTab as TabId) ? (rawTab as TabId) : DEFAULT_STATE.tab;

  const fallbackSchool = validSchoolIds.has(DEFAULT_STATE.school)
    ? DEFAULT_STATE.school
    : validSchoolIds.values().next().value ?? DEFAULT_STATE.school;
  const rawSchool = params.get("school");
  const school = rawSchool && validSchoolIds.has(rawSchool) ? rawSchool : fallbackSchool;

  const rawLayer = params.get("layer");
  const layer: LayerKey =
    rawLayer && SLUG_TO_LAYER[rawLayer] ? SLUG_TO_LAYER[rawLayer] : DEFAULT_STATE.layer;

  const rawYear = params.get("year");
  const year = tab === "explorer" ? parseYearKey(rawYear, DEFAULT_STATE.year) : DEFAULT_STATE.year;
  const flowsYear =
    tab === "regions"
      ? parseYearKey(rawYear ?? params.get("flowsYear"), DEFAULT_STATE.flowsYear)
      : parseYearKey(params.get("flowsYear"), DEFAULT_STATE.flowsYear);
  const stressYear =
    tab === "stresstest"
      ? parseStressYear(rawYear ?? params.get("stressYear"), DEFAULT_STATE.stressYear)
      : parseStressYear(params.get("stressYear"), DEFAULT_STATE.stressYear);

  const rawRegion = params.get("region");
  const mapRegion =
    rawRegion && validRegionCodes.has(rawRegion) ? rawRegion : DEFAULT_STATE.mapRegion;

  const rawFounder = params.get("founder");
  const mapFounder =
    rawFounder && SLUG_TO_FOUNDER[rawFounder]
      ? SLUG_TO_FOUNDER[rawFounder]
      : DEFAULT_STATE.mapFounder;

  const rawArch = params.get("arch");
  const mapArch =
    rawArch && SLUG_TO_ARCH[rawArch] ? SLUG_TO_ARCH[rawArch] : DEFAULT_STATE.mapArch;

  const rawSector = params.get("sector");
  const mapSector =
    rawSector && validSectors.has(rawSector) ? rawSector : DEFAULT_STATE.mapSector;

  const rawKkov = params.get("kkov");
  const mapKkov =
    rawKkov && validKkovCodes.has(rawKkov) ? rawKkov : DEFAULT_STATE.mapKkov;

  return {
    tab,
    school,
    layer,
    year,
    flowsYear,
    mapRegion,
    mapFounder,
    mapArch,
    mapSector,
    mapKkov,
    stressYear,
  };
}

export function serializeUrlState(state: AppUrlState): string {
  const params = new URLSearchParams();

  if (state.tab === "explorer") {
    if (state.school !== DEFAULT_STATE.school) {
      params.set("school", state.school);
    }
    if (state.layer !== DEFAULT_STATE.layer) {
      params.set("layer", LAYER_TO_SLUG[state.layer] ?? state.layer);
    }
    if (state.year !== DEFAULT_STATE.year) {
      params.set("year", state.year);
    }
  } else if (state.tab === "regions") {
    params.set("tab", "regions");
    if (state.flowsYear !== DEFAULT_STATE.flowsYear) {
      params.set("year", state.flowsYear);
    }
  } else if (state.tab === "map") {
    params.set("tab", "map");
    if (state.mapRegion !== DEFAULT_STATE.mapRegion) {
      params.set("region", state.mapRegion);
    }
    if (state.mapFounder !== DEFAULT_STATE.mapFounder) {
      params.set("founder", FOUNDER_TO_SLUG[state.mapFounder] ?? state.mapFounder);
    }
    if (state.mapArch !== DEFAULT_STATE.mapArch) {
      params.set("arch", ARCH_TO_SLUG[state.mapArch] ?? state.mapArch);
    }
    if (state.mapSector !== DEFAULT_STATE.mapSector) {
      params.set("sector", state.mapSector);
    }
    if (state.mapKkov !== DEFAULT_STATE.mapKkov) {
      params.set("kkov", state.mapKkov);
    }
  } else if (state.tab === "stresstest") {
    params.set("tab", "stresstest");
    if (state.stressYear !== DEFAULT_STATE.stressYear) {
      params.set("year", String(state.stressYear));
    }
  } else if (state.tab === "guide") {
    params.set("tab", "guide");
  }

  const qs = params.toString();
  return qs ? `?${qs}` : "";
}
