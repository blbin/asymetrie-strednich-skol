import type { LayerKey, RoundKey, YearKey } from "./types.ts";

export type TabId =
  | "overview"
  | "explorer"
  | "regions"
  | "geomap"
  | "map"
  | "fullgraph"
  | "compare"
  | "stresstest"
  | "guide";
export type FullGraphLayout = "fa2" | "gps" | "hier";
export type FullGraphColor = "leiden" | "arch" | "kraj" | "founder" | "da35";
export type CompareSubTab = "schools" | "score";
export type HistoryMode = "push" | "replace" | "none";

export interface AppUrlState {
  tab: TabId;
  school: string;
  field: string;
  layer: LayerKey;
  year: YearKey;
  round: RoundKey;
  flowsYear: YearKey;
  flowsRound: RoundKey;
  geoYear: YearKey;
  geoRound: RoundKey;
  geoLayer: LayerKey;
  geoCity: string;
  mapYear: YearKey;
  mapRegion: string;
  mapFounder: string;
  mapArch: string;
  mapSector: string;
  mapKkov: string;
  mapFocus: string;
  fgLayout: FullGraphLayout;
  fgColor: FullGraphColor;
  fgLayer: LayerKey;
  fgYear: YearKey;
  fgRound: RoundKey;
  fgMinWeight: number;
  fgRegion: string;
  fgComm: string;
  fgFounder: string;
  fgSector: string;
  fgFocus: string;
  compareSub: CompareSubTab;
  compareSchools: string[];
  scoreCj: number;
  scoreMa: number;
  scoreRegion: string;
  scoreFounder: string;
  scoreLength: string;
  scoreSector: string;
  scoreKkov: string;
  stressYear: number;
}

export const DEFAULT_STATE: AppUrlState = {
  tab: "explorer",
  school: "600005542",
  field: "ALL",
  layer: "PRELIV_REALIZOVANY",
  year: "2026",
  round: "1",
  flowsYear: "2026",
  flowsRound: "1",
  geoYear: "2026",
  geoRound: "1",
  geoLayer: "PRELIV_REALIZOVANY",
  geoCity: "",
  mapYear: "2026",
  mapRegion: "ALL",
  mapFounder: "ALL",
  mapArch: "ALL",
  mapSector: "ALL",
  mapKkov: "ALL",
  mapFocus: "",
  fgLayout: "fa2",
  fgColor: "leiden",
  fgLayer: "PRELIV_REALIZOVANY",
  fgYear: "2026",
  fgRound: "1",
  fgMinWeight: 3,
  fgRegion: "ALL",
  fgComm: "ALL",
  fgFounder: "ALL",
  fgSector: "ALL",
  fgFocus: "",
  compareSub: "schools",
  compareSchools: [],
  scoreCj: 32,
  scoreMa: 30,
  scoreRegion: "ALL",
  scoreFounder: "ALL",
  scoreLength: "ALL",
  scoreSector: "ALL",
  scoreKkov: "ALL",
  stressYear: 2035,
};

const VALID_TABS = new Set<TabId>([
  "overview",
  "explorer",
  "regions",
  "geomap",
  "map",
  "fullgraph",
  "compare",
  "stresstest",
  "guide",
]);
const VALID_YEARS = new Set<YearKey>(["2024", "2025", "2026", "ALL"]);
const VALID_ROUNDS = new Set<RoundKey>(["1", "2"]);
const VALID_FG_LAYOUTS = new Set<FullGraphLayout>(["fa2", "gps", "hier"]);
const VALID_FG_COLORS = new Set<FullGraphColor>(["leiden", "arch", "kraj", "founder", "da35"]);
const VALID_COMPARE_SUBS = new Set<CompareSubTab>(["schools", "score"]);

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
  "Záchranná síť": "zachranna-sit",
};

const SLUG_TO_ARCH: Record<string, string> = {
  tahoun: "Gravitační tahoun",
  "Gravitační tahoun": "Gravitační tahoun",
  sberac: "Elitní sběrač přelivu",
  "Elitní sběrač přelivu": "Elitní sběrač přelivu",
  uzel: "Smíšený / přestupní uzel",
  "Smíšený / přestupní uzel": "Smíšený / přestupní uzel",
  "zachranna-sit": "Záchranná síť",
  "Záchranná síť": "Záchranná síť",
};

function parseYearKey(raw: string | null, fallback: YearKey): YearKey {
  if (!raw) return fallback;
  const normalized = raw.toLowerCase() === "all" ? "ALL" : raw;
  if (VALID_YEARS.has(normalized as YearKey)) {
    return normalized as YearKey;
  }
  return fallback;
}

function parseRoundKey(raw: string | null, fallback: RoundKey): RoundKey {
  if (raw && VALID_ROUNDS.has(raw as RoundKey)) {
    return raw as RoundKey;
  }
  return fallback;
}

function parseStressYear(raw: string | null, fallback: number): number {
  if (!raw || !/^\d{4}$/.test(raw)) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 2026 || n > 2035) return fallback;
  return n;
}

function parseIntClamped(raw: string | null, fallback: number, min: number, max: number): number {
  if (!raw || !/^\d+$/.test(raw)) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max) return fallback;
  return n;
}

export function parseUrlState(
  search: string,
  validSchoolIds: ReadonlySet<string>,
  validRegionCodes: ReadonlySet<string>,
  validSectors: ReadonlySet<string> = new Set(),
  validKkovCodes: ReadonlySet<string> = new Set(),
  validCityNames: ReadonlySet<string> = new Set()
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

  const rawField = params.get("field");
  const field =
    tab === "explorer" && rawField && /^\d{2}-\d{2}-[A-Z]\/\d{2}$/.test(rawField)
      ? rawField
      : DEFAULT_STATE.field;

  const rawLayer = params.get("layer");
  const layer: LayerKey =
    tab === "explorer" && rawLayer && SLUG_TO_LAYER[rawLayer]
      ? SLUG_TO_LAYER[rawLayer]
      : DEFAULT_STATE.layer;

  const rawYear = params.get("year");
  const rawRound = params.get("round");
  const year = tab === "explorer" ? parseYearKey(rawYear, DEFAULT_STATE.year) : DEFAULT_STATE.year;
  const round = tab === "explorer" ? parseRoundKey(rawRound, DEFAULT_STATE.round) : DEFAULT_STATE.round;
  const flowsYear =
    tab === "regions"
      ? parseYearKey(rawYear ?? params.get("flowsYear"), DEFAULT_STATE.flowsYear)
      : parseYearKey(params.get("flowsYear"), DEFAULT_STATE.flowsYear);
  const flowsRound =
    tab === "regions"
      ? parseRoundKey(rawRound ?? params.get("flowsRound"), DEFAULT_STATE.flowsRound)
      : parseRoundKey(params.get("flowsRound"), DEFAULT_STATE.flowsRound);
  const geoYear =
    tab === "geomap"
      ? parseYearKey(rawYear ?? params.get("geoYear"), DEFAULT_STATE.geoYear)
      : parseYearKey(params.get("geoYear"), DEFAULT_STATE.geoYear);
  const geoRound =
    tab === "geomap"
      ? parseRoundKey(rawRound ?? params.get("geoRound"), DEFAULT_STATE.geoRound)
      : parseRoundKey(params.get("geoRound"), DEFAULT_STATE.geoRound);
  const geoLayer: LayerKey =
    tab === "geomap" && rawLayer && SLUG_TO_LAYER[rawLayer]
      ? SLUG_TO_LAYER[rawLayer]
      : DEFAULT_STATE.geoLayer;
  const rawCity = params.get("city");
  const geoCity =
    tab === "geomap" && rawCity && (validCityNames.size === 0 || validCityNames.has(rawCity))
      ? rawCity
      : DEFAULT_STATE.geoCity;
  const mapYear =
    tab === "map"
      ? parseYearKey(rawYear ?? params.get("mapYear"), DEFAULT_STATE.mapYear)
      : parseYearKey(params.get("mapYear"), DEFAULT_STATE.mapYear);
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

  const rawFocus = params.get("focus");
  const mapFocus =
    tab === "map" && rawFocus && validSchoolIds.has(rawFocus) ? rawFocus : DEFAULT_STATE.mapFocus;

  const rawFgLayout = params.get("layout");
  const fgLayout: FullGraphLayout =
    tab === "fullgraph" && rawFgLayout && VALID_FG_LAYOUTS.has(rawFgLayout as FullGraphLayout)
      ? (rawFgLayout as FullGraphLayout)
      : DEFAULT_STATE.fgLayout;
  const rawFgColor = params.get("color");
  const fgColor: FullGraphColor =
    tab === "fullgraph" && rawFgColor && VALID_FG_COLORS.has(rawFgColor as FullGraphColor)
      ? (rawFgColor as FullGraphColor)
      : DEFAULT_STATE.fgColor;
  const fgLayer: LayerKey =
    tab === "fullgraph" && rawLayer && SLUG_TO_LAYER[rawLayer]
      ? SLUG_TO_LAYER[rawLayer]
      : DEFAULT_STATE.fgLayer;
  const fgYear =
    tab === "fullgraph"
      ? parseYearKey(rawYear ?? params.get("fgYear"), DEFAULT_STATE.fgYear)
      : parseYearKey(params.get("fgYear"), DEFAULT_STATE.fgYear);
  const fgRound =
    tab === "fullgraph"
      ? parseRoundKey(rawRound ?? params.get("fgRound"), DEFAULT_STATE.fgRound)
      : parseRoundKey(params.get("fgRound"), DEFAULT_STATE.fgRound);
  const fgMinWeight =
    tab === "fullgraph"
      ? parseIntClamped(params.get("minw"), DEFAULT_STATE.fgMinWeight, 2, 20)
      : DEFAULT_STATE.fgMinWeight;
  const fgRegion =
    tab === "fullgraph" && rawRegion && validRegionCodes.has(rawRegion)
      ? rawRegion
      : DEFAULT_STATE.fgRegion;
  const rawComm = params.get("comm");
  const fgComm =
    tab === "fullgraph" && rawComm && /^-?\d+$/.test(rawComm) ? rawComm : DEFAULT_STATE.fgComm;
  const fgFounder =
    tab === "fullgraph" && rawFounder && SLUG_TO_FOUNDER[rawFounder]
      ? SLUG_TO_FOUNDER[rawFounder]
      : DEFAULT_STATE.fgFounder;
  const fgSector =
    tab === "fullgraph" && rawSector && validSectors.has(rawSector)
      ? rawSector
      : DEFAULT_STATE.fgSector;
  const fgFocus =
    tab === "fullgraph" && rawFocus && validSchoolIds.has(rawFocus)
      ? rawFocus
      : DEFAULT_STATE.fgFocus;

  const rawSub = params.get("sub");
  const compareSub: CompareSubTab =
    tab === "compare" && rawSub && VALID_COMPARE_SUBS.has(rawSub as CompareSubTab)
      ? (rawSub as CompareSubTab)
      : DEFAULT_STATE.compareSub;
  const rawSchools = params.get("schools");
  const compareSchools: string[] = [];
  if (rawSchools) {
    for (const candidate of rawSchools.split(",").map((s) => s.trim())) {
      if (candidate && validSchoolIds.has(candidate) && !compareSchools.includes(candidate)) {
        compareSchools.push(candidate);
        if (compareSchools.length >= 3) break;
      }
    }
  }

  const scoreCj = parseIntClamped(params.get("cj"), DEFAULT_STATE.scoreCj, 0, 50);
  const scoreMa = parseIntClamped(params.get("ma"), DEFAULT_STATE.scoreMa, 0, 50);
  const scoreRegion =
    tab === "compare" && rawRegion && validRegionCodes.has(rawRegion)
      ? rawRegion
      : DEFAULT_STATE.scoreRegion;
  const scoreFounder =
    tab === "compare" && rawFounder && SLUG_TO_FOUNDER[rawFounder]
      ? SLUG_TO_FOUNDER[rawFounder]
      : DEFAULT_STATE.scoreFounder;
  const rawLength = params.get("len");
  const scoreLength =
    tab === "compare" && rawLength && ["4", "6", "8"].includes(rawLength)
      ? rawLength
      : DEFAULT_STATE.scoreLength;
  const scoreSector =
    tab === "compare" && rawSector && validSectors.has(rawSector)
      ? rawSector
      : DEFAULT_STATE.scoreSector;
  const scoreKkov =
    tab === "compare" && rawKkov && validKkovCodes.has(rawKkov)
      ? rawKkov
      : DEFAULT_STATE.scoreKkov;

  return {
    tab,
    school,
    field,
    layer,
    year,
    round,
    flowsYear,
    flowsRound,
    geoYear,
    geoRound,
    geoLayer,
    geoCity,
    mapYear,
    mapRegion,
    mapFounder,
    mapArch,
    mapSector,
    mapKkov,
    mapFocus,
    fgLayout,
    fgColor,
    fgLayer,
    fgYear,
    fgRound,
    fgMinWeight,
    fgRegion,
    fgComm,
    fgFounder,
    fgSector,
    fgFocus,
    compareSub,
    compareSchools,
    scoreCj,
    scoreMa,
    scoreRegion,
    scoreFounder,
    scoreLength,
    scoreSector,
    scoreKkov,
    stressYear,
  };
}

export function serializeUrlState(state: AppUrlState): string {
  const params = new URLSearchParams();

  if (state.tab === "overview") {
    params.set("tab", "overview");
  } else if (state.tab === "explorer") {
    if (state.school !== DEFAULT_STATE.school) {
      params.set("school", state.school);
    }
    if (state.field !== DEFAULT_STATE.field) {
      params.set("field", state.field);
    }
    if (state.layer !== DEFAULT_STATE.layer) {
      params.set("layer", LAYER_TO_SLUG[state.layer] ?? state.layer);
    }
    if (state.year !== DEFAULT_STATE.year) {
      params.set("year", state.year === "ALL" ? "all" : state.year);
    }
    if (state.round !== DEFAULT_STATE.round) {
      params.set("round", state.round);
    }
  } else if (state.tab === "regions") {
    params.set("tab", "regions");
    if (state.flowsYear !== DEFAULT_STATE.flowsYear) {
      params.set("year", state.flowsYear === "ALL" ? "all" : state.flowsYear);
    }
    if (state.flowsRound !== DEFAULT_STATE.flowsRound) {
      params.set("round", state.flowsRound);
    }
  } else if (state.tab === "geomap") {
    params.set("tab", "geomap");
    if (state.geoCity !== DEFAULT_STATE.geoCity) {
      params.set("city", state.geoCity);
    }
    if (state.geoLayer !== DEFAULT_STATE.geoLayer) {
      params.set("layer", LAYER_TO_SLUG[state.geoLayer] ?? state.geoLayer);
    }
    if (state.geoYear !== DEFAULT_STATE.geoYear) {
      params.set("year", state.geoYear === "ALL" ? "all" : state.geoYear);
    }
    if (state.geoRound !== DEFAULT_STATE.geoRound) {
      params.set("round", state.geoRound);
    }
  } else if (state.tab === "map") {
    params.set("tab", "map");
    if (state.mapYear !== DEFAULT_STATE.mapYear) {
      params.set("year", state.mapYear === "ALL" ? "all" : state.mapYear);
    }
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
    if (state.mapFocus !== DEFAULT_STATE.mapFocus) {
      params.set("focus", state.mapFocus);
    }
  } else if (state.tab === "fullgraph") {
    params.set("tab", "fullgraph");
    if (state.fgLayout !== DEFAULT_STATE.fgLayout) {
      params.set("layout", state.fgLayout);
    }
    if (state.fgColor !== DEFAULT_STATE.fgColor) {
      params.set("color", state.fgColor);
    }
    if (state.fgLayer !== DEFAULT_STATE.fgLayer) {
      params.set("layer", LAYER_TO_SLUG[state.fgLayer] ?? state.fgLayer);
    }
    if (state.fgYear !== DEFAULT_STATE.fgYear) {
      params.set("year", state.fgYear === "ALL" ? "all" : state.fgYear);
    }
    if (state.fgRound !== DEFAULT_STATE.fgRound) {
      params.set("round", state.fgRound);
    }
    if (state.fgMinWeight !== DEFAULT_STATE.fgMinWeight) {
      params.set("minw", String(state.fgMinWeight));
    }
    if (state.fgRegion !== DEFAULT_STATE.fgRegion) {
      params.set("region", state.fgRegion);
    }
    if (state.fgComm !== DEFAULT_STATE.fgComm) {
      params.set("comm", state.fgComm);
    }
    if (state.fgFounder !== DEFAULT_STATE.fgFounder) {
      params.set("founder", FOUNDER_TO_SLUG[state.fgFounder] ?? state.fgFounder);
    }
    if (state.fgSector !== DEFAULT_STATE.fgSector) {
      params.set("sector", state.fgSector);
    }
    if (state.fgFocus !== DEFAULT_STATE.fgFocus) {
      params.set("focus", state.fgFocus);
    }
  } else if (state.tab === "compare") {
    params.set("tab", "compare");
    if (state.compareSub !== DEFAULT_STATE.compareSub) {
      params.set("sub", state.compareSub);
    }
    if (state.compareSchools.length > 0) {
      params.set("schools", state.compareSchools.join(","));
    }
    if (state.compareSub === "score") {
      if (state.scoreCj !== DEFAULT_STATE.scoreCj) {
        params.set("cj", String(state.scoreCj));
      }
      if (state.scoreMa !== DEFAULT_STATE.scoreMa) {
        params.set("ma", String(state.scoreMa));
      }
      if (state.scoreRegion !== DEFAULT_STATE.scoreRegion) {
        params.set("region", state.scoreRegion);
      }
      if (state.scoreFounder !== DEFAULT_STATE.scoreFounder) {
        params.set("founder", FOUNDER_TO_SLUG[state.scoreFounder] ?? state.scoreFounder);
      }
      if (state.scoreLength !== DEFAULT_STATE.scoreLength) {
        params.set("len", state.scoreLength);
      }
      if (state.scoreSector !== DEFAULT_STATE.scoreSector) {
        params.set("sector", state.scoreSector);
      }
      if (state.scoreKkov !== DEFAULT_STATE.scoreKkov) {
        params.set("kkov", state.scoreKkov);
      }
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
