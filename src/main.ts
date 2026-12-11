import "./styles.css";
import Graph from "graphology";
import Sigma from "sigma";
import type { Settings } from "sigma/settings";
import type { NodeDisplayData, PartialButFor } from "sigma/types";
import type { EChartsOption, SeriesOption } from "echarts";
import type { ECharts } from "./echarts";
import type {
  AppData,
  CityEdgeTuple,
  CityFlowsBucket,
  CityFlowsData,
  CityMetaTuple,
  EdgeTuple,
  ExtendedEdgesData,
  FieldFlowBucket,
  FieldLayerData,
  KkovCatalogItem,
  LayerKey,
  RoundKey,
  SchoolFieldTuple,
  SchoolRecord,
  YearKey,
} from "./types";
import {
  DEFAULT_STATE,
  parseUrlState,
  serializeUrlState,
  type AppUrlState,
  type CompareSubTab,
  type HistoryMode,
  type TabId,
} from "./urlState";
import { trackPageView } from "./analytics";
import {
  captureSigmaDataUrl,
  copyShareUrl,
  exportEChartsPng,
  exportSigmaPng,
  showToast,
} from "./exportUtils";
import type { CompareHost } from "./compareAndScore";
import {
  ARCH_ORDER,
  ARCHETYPE_COLORS,
  ARCHETYPE_TIPS,
  FOUNDER_COLORS,
  FORMA_LABELS,
  JPZ_MIN_TOOLTIP,
  KRAJ_NAMES,
  LAYER_LABELS,
  esc,
  fmtJpzMin,
  fmtJpzRange,
  fmtNum,
  fmtSigned,
  formatPeriodLabel,
  formatSchoolLabel,
  isValidMetric,
  jpzBreakdownHtml,
  jpzBreakdownText,
  renderJpzBadge,
  shortLabel,
  stripDiacritics,
  tipIcon,
} from "./shared";

const MAP_ARCH_ORDER = [
  "Gravitační tahoun",
  "Elitní sběrač přelivu",
  "Smíšený / přestupní uzel",
  "Záchranná síť",
] as const;

const BASE_TITLE = "Konkurenční asymetrie středních škol ČR (2024–2040)";

let appData: AppData | null = null;
let schoolById = new Map<string, SchoolRecord>();
let validSchoolIds = new Set<string>();
let validRegionCodes = new Set<string>();
let kkovByCode = new Map<string, KkovCatalogItem>();
let validSectors = new Set<string>();
let validKkovCodes = new Set<string>();
let validCityNames = new Set<string>();
let extendedEdges: ExtendedEdgesData | null = null;
let extendedEdgesPromise: Promise<ExtendedEdgesData | null> | null = null;
let extendedEdgesFailed = false;
let r1ExtraEdgesLoaded = false;
let r1ExtraEdgesPromise: Promise<boolean> | null = null;
let r1ExtraEdgesFailed = false;
const fieldEdgesCache: Partial<Record<LayerKey, FieldLayerData>> = {};
const fieldEdgesPromises: Partial<Record<LayerKey, Promise<FieldLayerData | null>>> = {};
const fieldEdgesFailed: Partial<Record<LayerKey, boolean>> = {};
let cityFlows: CityFlowsData | null = null;
let cityFlowsPromise: Promise<CityFlowsData | null> | null = null;
let geoJsonLoaded = false;
let geoJsonPromise: Promise<boolean> | null = null;
let geoDataFailed = false;

const defaultInspectorOpen = typeof window === "undefined" || window.innerWidth > 1024;
const inspectorOpenState: Record<"iw" | "fields" | "flows" | "rivals" | "curve", boolean> = {
  iw: false,
  fields: defaultInspectorOpen,
  flows: defaultInspectorOpen,
  rivals: defaultInspectorOpen,
  curve: defaultInspectorOpen,
};
const geoInspectorOpenState: Record<"out" | "in" | "schools", boolean> = {
  out: defaultInspectorOpen,
  in: defaultInspectorOpen,
  schools: defaultInspectorOpen,
};

let currentTab: TabId = DEFAULT_STATE.tab;
let selectedSchoolId = DEFAULT_STATE.school; // Smíchovská SPŠ default (highest betweenness bridge)
let currentField: string = DEFAULT_STATE.field;
let currentLayer: LayerKey = DEFAULT_STATE.layer;
let currentYear: YearKey = DEFAULT_STATE.year;
let currentRound: RoundKey = DEFAULT_STATE.round;
let flowsYear: YearKey = DEFAULT_STATE.flowsYear;
let flowsRound: RoundKey = DEFAULT_STATE.flowsRound;
let geoYear: YearKey = DEFAULT_STATE.geoYear;
let geoRound: RoundKey = DEFAULT_STATE.geoRound;
let geoLayer: LayerKey = DEFAULT_STATE.geoLayer;
let geoCity: string = DEFAULT_STATE.geoCity;
let geoSector: string = DEFAULT_STATE.geoSector;
let geoKkov: string = DEFAULT_STATE.geoKkov;
type GeoCorridorsMode = "top25" | "none";
let geoCorridorsMode: GeoCorridorsMode = "top25";
let mapYear: YearKey = DEFAULT_STATE.mapYear;
let mapRegion: string = DEFAULT_STATE.mapRegion;
let mapFounder: string = DEFAULT_STATE.mapFounder;
let mapArch: string = DEFAULT_STATE.mapArch;
let mapSector: string = DEFAULT_STATE.mapSector;
let mapKkov: string = DEFAULT_STATE.mapKkov;
let mapFocus: string = DEFAULT_STATE.mapFocus;
let compareSub: CompareSubTab = DEFAULT_STATE.compareSub;
let compareSchools: string[] = [...DEFAULT_STATE.compareSchools];
let scoreCj = DEFAULT_STATE.scoreCj;
let scoreMa = DEFAULT_STATE.scoreMa;
let scoreRegion: string = DEFAULT_STATE.scoreRegion;
let scoreFounder: string = DEFAULT_STATE.scoreFounder;
let scoreLength: string = DEFAULT_STATE.scoreLength;
let scoreSector: string = DEFAULT_STATE.scoreSector;
let scoreKkov: string = DEFAULT_STATE.scoreKkov;
let stressYear = DEFAULT_STATE.stressYear;
let whatIfYear: 2035 | 2040 = 2035;

let stressCsuMode: "variants" | "cohorts" = "variants";

type TrajectoryMode = "delta" | "raw";
type TrajectoryScope = "detail" | "all";

let sigmaInstance: Sigma | null = null;
let sigmaBound = false;
let trajectoryChart: ECharts | null = null;
let inspectorCurveChart: ECharts | null = null;
let trajectoryMode: TrajectoryMode = "delta";
let trajectoryScope: TrajectoryScope = "detail";
let trajectoryBgCacheKey = "";
let trajectoryBgCache: [number, number][] = [];
let sankeyChart: ECharts | null = null;
let regionsBalanceChart: ECharts | null = null;
let geoChart: ECharts | null = null;
let geoInitialized = false;
let geoHoverCityIdx: number | null = null;
let geoHoverRaf: number | null = null;
let scatterChart: ECharts | null = null;
let fieldsTrendsChart: ECharts | null = null;
let stressRegionsChart: ECharts | null = null;
let csuNationalChart: ECharts | null = null;
let foundersChart: ECharts | null = null;

type FtScope = "macros" | "kkovs";
type FtMatFilter = "ALL" | "JPZ" | "NO_JPZ";
type FtSort = "kap" | "min_med" | "jpz_avg" | "jump_25_26" | "da35";
let ftScope: FtScope = "macros";
let ftMat: FtMatFilter = "ALL";
let ftSort: FtSort = "kap";
let ftQuery = "";

type EChartsApi = (typeof import("./echarts"))["echarts"];
type OverviewModule = typeof import("./overview");
type CompareModule = typeof import("./compareAndScore");
type SchoolReportModule = typeof import("./schoolReport");

let echartsMod: EChartsApi | null = null;
let echartsModPromise: Promise<EChartsApi> | null = null;
let overviewMod: OverviewModule | null = null;
let overviewModPromise: Promise<OverviewModule> | null = null;
let compareMod: CompareModule | null = null;
let compareModPromise: Promise<CompareModule> | null = null;
let schoolReportMod: SchoolReportModule | null = null;
let schoolReportModPromise: Promise<SchoolReportModule> | null = null;
let lastExplorerInEdges: EdgeTuple[] = [];
let lastExplorerOutEdges: EdgeTuple[] = [];
let isPreparingPrint = false;

const tabRenderKeys: Partial<Record<TabId, string>> = {};
let stressStaticRendered = false;
let resizeRafId: number | null = null;
let graphLoaderTimer: number | null = null;

interface IndexedEdges {
  inBySchool: Map<string, EdgeTuple[]>;
  outBySchool: Map<string, EdgeTuple[]>;
}
const edgeIndexCache = new WeakMap<EdgeTuple[], IndexedEdges>();

function getIndexedEdges(edges: EdgeTuple[]): IndexedEdges {
  let cached = edgeIndexCache.get(edges);
  if (cached) return cached;
  const inBySchool = new Map<string, EdgeTuple[]>();
  const outBySchool = new Map<string, EdgeTuple[]>();
  for (const e of edges) {
    if (e[0] === e[1]) continue;
    let outArr = outBySchool.get(e[0]);
    if (!outArr) {
      outArr = [];
      outBySchool.set(e[0], outArr);
    }
    outArr.push(e);
    let inArr = inBySchool.get(e[1]);
    if (!inArr) {
      inArr = [];
      inBySchool.set(e[1], inArr);
    }
    inArr.push(e);
  }
  for (const arr of inBySchool.values()) arr.sort((a, b) => b[2] - a[2]);
  for (const arr of outBySchool.values()) arr.sort((a, b) => b[2] - a[2]);
  cached = { inBySchool, outBySchool };
  edgeIndexCache.set(edges, cached);
  return cached;
}

function scheduleGraphLoader(title: string, subtitle: string, delayMs = 220): void {
  const loader = document.getElementById("graph-loader");
  if (!loader) return;
  if (graphLoaderTimer !== null) {
    window.clearTimeout(graphLoaderTimer);
    graphLoaderTimer = null;
  }
  const textEl = document.getElementById("graph-loader-text");
  const subEl = document.getElementById("graph-loader-sub");
  if (textEl) textEl.textContent = title;
  if (subEl) subEl.textContent = subtitle;
  if (!loader.hidden && (loader.classList.contains("is-initial") || loader.classList.contains("is-visible"))) {
    return;
  }
  graphLoaderTimer = window.setTimeout(() => {
    graphLoaderTimer = null;
    loader.classList.remove("is-initial");
    loader.classList.add("is-visible");
    loader.hidden = false;
  }, delayMs);
}

function hideGraphLoader(): void {
  if (graphLoaderTimer !== null) {
    window.clearTimeout(graphLoaderTimer);
    graphLoaderTimer = null;
  }
  const loader = document.getElementById("graph-loader");
  if (!loader) return;
  loader.hidden = true;
  loader.classList.remove("is-initial", "is-visible");
}

function loadEcharts(): Promise<EChartsApi> {
  if (echartsMod) return Promise.resolve(echartsMod);
  if (!echartsModPromise) {
    echartsModPromise = import("./echarts").then((m) => {
      echartsMod = m.echarts;
      return m.echarts;
    });
  }
  return echartsModPromise;
}

function loadOverviewMod(): Promise<OverviewModule> {
  if (overviewMod) return Promise.resolve(overviewMod);
  if (!overviewModPromise) {
    overviewModPromise = import("./overview").then((m) => {
      overviewMod = m;
      return m;
    });
  }
  return overviewModPromise;
}

function loadCompareMod(): Promise<CompareModule> {
  if (compareMod) return Promise.resolve(compareMod);
  if (!compareModPromise) {
    compareModPromise = import("./compareAndScore").then((m) => {
      compareMod = m;
      m.wireCompareControls(compareHost);
      return m;
    });
  }
  return compareModPromise;
}

function loadSchoolReportMod(): Promise<SchoolReportModule> {
  if (schoolReportMod) return Promise.resolve(schoolReportMod);
  if (!schoolReportModPromise) {
    schoolReportModPromise = import("./schoolReport").then((m) => {
      schoolReportMod = m;
      return m;
    });
  }
  return schoolReportModPromise;
}

async function ensureExtendedEdges(): Promise<ExtendedEdgesData | null> {
  if (extendedEdges) return extendedEdges;
  if (!extendedEdgesPromise) {
    extendedEdgesPromise = fetch(`./data/edges_extended.json?v=${__EXT_EDGES_HASH__}`)
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json() as Promise<ExtendedEdgesData>;
      })
      .then((data) => {
        extendedEdges = data;
        extendedEdgesFailed = false;
        return data;
      })
      .catch(() => {
        extendedEdgesFailed = true;
        extendedEdgesPromise = null;
        return null;
      });
  }
  return extendedEdgesPromise;
}

function hasR1Edges(year: YearKey, layer: LayerKey): boolean {
  if (year === "2026" && layer === "PRELIV_REALIZOVANY") {
    return Boolean(appData?.edges["2026"]?.PRELIV_REALIZOVANY);
  }
  return r1ExtraEdgesLoaded || Boolean(appData?.edges[year]?.[layer]);
}

async function ensureR1ExtraEdges(): Promise<boolean> {
  if (r1ExtraEdgesLoaded) return true;
  if (!r1ExtraEdgesPromise) {
    r1ExtraEdgesPromise = fetch(`./data/edges_r1_extra.json?v=${__R1_EXTRA_EDGES_HASH__}`)
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json() as Promise<Record<string, Partial<Record<LayerKey, EdgeTuple[]>>>>;
      })
      .then((extra) => {
        if (appData) {
          for (const yr of ["2024", "2025", "2026"] as const) {
            const incomingYr = extra[yr];
            if (!incomingYr) continue;
            const existingYr = appData.edges[yr] ?? ({} as Record<LayerKey, EdgeTuple[]>);
            appData.edges[yr] = { ...existingYr, ...incomingYr };
          }
        }
        r1ExtraEdgesLoaded = true;
        r1ExtraEdgesFailed = false;
        return true;
      })
      .catch(() => {
        r1ExtraEdgesFailed = true;
        r1ExtraEdgesPromise = null;
        return false;
      });
  }
  return r1ExtraEdgesPromise;
}

const FIELD_LAYER_URLS: Record<LayerKey, string> = {
  PRELIV_REALIZOVANY: `./data/edges_by_field_v2.json?v=${__FIELD_EDGES_V2_HASH__}`,
  PRELIV_PREFERENCE: `./data/edges_by_field_v1.json?v=${__FIELD_EDGES_V1_HASH__}`,
  PRELIV_VYSAVANI: `./data/edges_by_field_v3.json?v=${__FIELD_EDGES_V3_HASH__}`,
};

async function ensureFieldEdgesForLayer(layer: LayerKey): Promise<FieldLayerData | null> {
  if (fieldEdgesCache[layer]) return fieldEdgesCache[layer]!;
  if (!fieldEdgesPromises[layer]) {
    fieldEdgesPromises[layer] = fetch(FIELD_LAYER_URLS[layer])
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json() as Promise<FieldLayerData>;
      })
      .then((data) => {
        fieldEdgesCache[layer] = data;
        fieldEdgesFailed[layer] = false;
        return data;
      })
      .catch(() => {
        fieldEdgesFailed[layer] = true;
        return null;
      });
  }
  return fieldEdgesPromises[layer]!;
}

async function ensureGeoData(): Promise<boolean> {
  if (geoJsonLoaded && cityFlows) return true;
  if (!geoJsonPromise) {
    geoJsonPromise = Promise.all([
      loadEcharts(),
      fetch(`./data/cz_kraje.geojson?v=${__CZ_GEOJSON_HASH__}`).then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
      }),
    ])
      .then(([ec, gj]) => {
        ec.registerMap("cz_kraje", gj as Parameters<typeof ec.registerMap>[1]);
        geoJsonLoaded = true;
        return true;
      })
      .catch(() => {
        geoDataFailed = true;
        return false;
      });
  }
  if (!cityFlowsPromise) {
    cityFlowsPromise = fetch(`./data/city_flows.json?v=${__CITY_FLOWS_HASH__}`)
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json() as Promise<CityFlowsData>;
      })
      .then((cf) => {
        cityFlows = cf;
        return cf;
      })
      .catch(() => {
        geoDataFailed = true;
        return null;
      });
  }
  const [gjOk, cfOk] = await Promise.all([geoJsonPromise, cityFlowsPromise]);
  if (gjOk && cfOk) {
    geoDataFailed = false;
    return true;
  }
  return false;
}

function findSchoolMatches(
  rawQuery: string,
  limit: number,
  includeFields: boolean
): Array<{ s: SchoolRecord; fieldNote?: string }> {
  if (!appData) return [];
  const q = stripDiacritics(rawQuery.trim());
  if (q.length < 2) return [];

  const primaryMatches: Array<{ s: SchoolRecord; fieldNote?: string }> = [];
  const fieldMatches: Array<{ s: SchoolRecord; fieldNote?: string }> = [];

  for (const s of appData.schools) {
    const isDirect =
      s.id.includes(q) ||
      stripDiacritics(s.n).includes(q) ||
      (s.u ? stripDiacritics(s.u).includes(q) : false) ||
      stripDiacritics(s.ob).includes(q) ||
      stripDiacritics(s.kn).includes(q);
    if (isDirect) {
      primaryMatches.push({ s });
      continue;
    }
    if (!includeFields) continue;
    const matchedTuple = (s.f ?? []).find((t) => {
      if (stripDiacritics(t[0]).includes(q)) return true;
      if (q.length >= 3) {
        const fname = kkovByCode.get(t[0])?.n;
        if (fname && stripDiacritics(fname).includes(q)) return true;
      }
      return false;
    });
    if (matchedTuple) {
      const fname = kkovByCode.get(matchedTuple[0])?.n ?? matchedTuple[0];
      fieldMatches.push({ s, fieldNote: `${matchedTuple[0]} ${fname}` });
    }
  }
  return [...primaryMatches, ...fieldMatches].slice(0, limit);
}

function getCurrentUrlState(): AppUrlState {
  return {
    tab: currentTab,
    school: selectedSchoolId,
    field: currentField,
    layer: currentLayer,
    year: currentYear,
    round: currentRound,
    flowsYear,
    flowsRound,
    geoYear,
    geoRound,
    geoLayer,
    geoCity,
    geoSector,
    geoKkov,
    mapYear,
    mapRegion,
    mapFounder,
    mapArch,
    mapSector,
    mapKkov,
    mapFocus,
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

function syncDocumentTitle(): void {
  if (currentTab === "overview") {
    document.title = `Studie & shrnutí · ${BASE_TITLE}`;
  } else if (currentTab === "explorer") {
    const s = schoolById.get(selectedSchoolId);
    const fieldSuffix = currentField !== "ALL" ? ` · ${currentField}` : "";
    document.title = s
      ? `${s.n}${fieldSuffix} (${formatPeriodLabel(currentYear, currentRound)}) · ${BASE_TITLE}`
      : BASE_TITLE;
  } else if (currentTab === "compare") {
    document.title =
      compareSub === "score"
        ? `Orientátor JPZ (${scoreCj + scoreMa} b.) · ${BASE_TITLE}`
        : `Porovnávač škol · ${BASE_TITLE}`;
  } else if (currentTab === "regions") {
    document.title = `Kraje a obory (${formatPeriodLabel(flowsYear, flowsRound)}) · ${BASE_TITLE}`;
  } else if (currentTab === "geomap") {
    const cityPrefix = geoCity ? `${geoCity} · ` : "";
    const fieldTag = geoKkov !== "ALL" ? ` · ${geoKkov}` : geoSector !== "ALL" ? ` · ${geoSector}` : "";
    document.title = `${cityPrefix}Mapa ČR (${formatPeriodLabel(geoYear, geoRound)}${fieldTag}) · ${BASE_TITLE}`;
  } else if (currentTab === "map") {
    const myLbl = mapYear === "ALL" ? "2024–2026" : mapYear;
    document.title = `Mapa pozic (NSI×JPZ · ${myLbl}) · ${BASE_TITLE}`;
  } else if (currentTab === "stresstest") {
    document.title = `Stres-test 2026–${stressYear} · ${BASE_TITLE}`;
  } else {
    document.title = `Průvodce & slovník · ${BASE_TITLE}`;
  }
}

function syncUrl(mode: HistoryMode = "push"): void {
  syncDocumentTitle();
  if (mode === "none") return;

  const nextSearch = serializeUrlState(getCurrentUrlState());
  if (nextSearch === window.location.search) return;

  const nextUrl = `${window.location.pathname}${nextSearch}${window.location.hash}`;
  if (mode === "push") {
    window.history.pushState(null, "", nextUrl);
    trackPageView(window.location.href, document.title);
  } else {
    window.history.replaceState(null, "", nextUrl);
  }
}

function syncControlsFromState(): void {
  const searchInput = document.getElementById("school-search") as HTMLInputElement | null;
  const s = schoolById.get(selectedSchoolId);
  if (searchInput) {
    searchInput.value = s ? formatSchoolLabel(s) : "";
  }

  const layerEl = document.getElementById("explorer-layer") as HTMLSelectElement | null;
  if (layerEl) layerEl.value = currentLayer;

  const yearEl = document.getElementById("explorer-year") as HTMLSelectElement | null;
  if (yearEl) yearEl.value = currentYear;

  const roundEl = document.getElementById("explorer-round") as HTMLSelectElement | null;
  if (roundEl) roundEl.value = currentRound;

  if (s) {
    populateExplorerFieldSelect(s);
  }

  const flowsYearEl = document.getElementById("flows-year") as HTMLSelectElement | null;
  if (flowsYearEl) flowsYearEl.value = flowsYear;

  const flowsRoundEl = document.getElementById("flows-round") as HTMLSelectElement | null;
  if (flowsRoundEl) flowsRoundEl.value = flowsRound;

  const geoLayerEl = document.getElementById("geo-layer") as HTMLSelectElement | null;
  if (geoLayerEl) geoLayerEl.value = geoLayer;

  const geoYearEl = document.getElementById("geo-year") as HTMLSelectElement | null;
  if (geoYearEl) geoYearEl.value = geoYear;

  const geoRoundEl = document.getElementById("geo-round") as HTMLSelectElement | null;
  if (geoRoundEl) geoRoundEl.value = geoRound;

  const geoCorrEl = document.getElementById("geo-corridors-mode") as HTMLSelectElement | null;
  if (geoCorrEl) geoCorrEl.value = geoCorridorsMode;

  const geoSearchEl = document.getElementById("geo-city-search") as HTMLInputElement | null;
  if (geoSearchEl && document.activeElement !== geoSearchEl) {
    geoSearchEl.value = geoCity;
  }

  const geoSectorEl = document.getElementById("geo-sector") as HTMLSelectElement | null;
  if (geoSectorEl) geoSectorEl.value = geoSector;

  populateKkovSelect(geoSector, "geo-kkov");
  const geoKkovEl = document.getElementById("geo-kkov") as HTMLSelectElement | null;
  if (geoKkovEl) geoKkovEl.value = geoKkov;

  const mapYearEl = document.getElementById("map-year") as HTMLSelectElement | null;
  if (mapYearEl) mapYearEl.value = mapYear;

  const mapRegionEl = document.getElementById("map-region") as HTMLSelectElement | null;
  if (mapRegionEl) mapRegionEl.value = mapRegion;

  const mapFounderEl = document.getElementById("map-founder") as HTMLSelectElement | null;
  if (mapFounderEl) mapFounderEl.value = mapFounder;

  const mapArchEl = document.getElementById("map-arch") as HTMLSelectElement | null;
  if (mapArchEl) mapArchEl.value = mapArch;

  const mapSectorEl = document.getElementById("map-sector") as HTMLSelectElement | null;
  if (mapSectorEl) mapSectorEl.value = mapSector;

  populateKkovSelect(mapSector);
  const mapKkovEl = document.getElementById("map-kkov") as HTMLSelectElement | null;
  if (mapKkovEl) mapKkovEl.value = mapKkov;

  const mapSearchEl = document.getElementById("map-school-search") as HTMLInputElement | null;
  if (mapSearchEl && document.activeElement !== mapSearchEl) {
    const fs = mapFocus ? schoolById.get(mapFocus) : undefined;
    mapSearchEl.value = fs ? formatSchoolLabel(fs) : "";
  }

  const sliderEl = document.getElementById("stress-year-slider") as HTMLInputElement | null;
  if (sliderEl) sliderEl.value = String(stressYear);

  const sliderLbl = document.getElementById("stress-year-label");
  if (sliderLbl) sliderLbl.textContent = String(stressYear);

  compareMod?.syncCompareControls({
    compareSub,
    compareSchools,
    scoreCj,
    scoreMa,
    scoreRegion,
    scoreFounder,
    scoreLength,
    scoreSector,
    scoreKkov,
  });
}

interface SchoolYearView {
  school: SchoolRecord;
  kap: number;
  prij: number;
  dep: number;
  nsi: number;
  jpz_i: number | null;
  cj_i: number | null;
  ma_i: number | null;
  ro_ri: number;
  arch: string;
  fields: SchoolFieldTuple[];
}

function getKkovName(code: string): string {
  return (
    kkovByCode.get(code)?.n ??
    extendedEdges?.kkov_meta_extra?.[code]?.[0] ??
    extendedEdges?.kkov_names_extra?.[code] ??
    code
  );
}

function getKkovMacro(code: string): string | undefined {
  return kkovByCode.get(code)?.m ?? extendedEdges?.kkov_meta_extra?.[code]?.[1];
}

function resolveSchoolYearView(s: SchoolRecord, year: YearKey): SchoolYearView {
  if (year === "2026") {
    return {
      school: s,
      kap: s.kap,
      prij: s.prij,
      dep: s.dep,
      nsi: s.nsi,
      jpz_i: s.jpz_i,
      cj_i: s.cj_i ?? null,
      ma_i: s.ma_i ?? null,
      ro_ri: s.ro + s.ri,
      arch: s.arch,
      fields: s.f ?? [],
    };
  }
  const st = extendedEdges?.school_stats?.["1"]?.[year]?.[s.id];
  const fields = extendedEdges?.school_fields?.[year]?.[s.id] ?? [];
  if (!st) {
    return {
      school: s,
      kap: s.kap,
      prij: s.prij,
      dep: s.dep,
      nsi: s.nsi,
      jpz_i: s.jpz_i,
      cj_i: s.cj_i ?? null,
      ma_i: s.ma_i ?? null,
      ro_ri: s.ro + s.ri,
      arch: s.arch,
      fields,
    };
  }
  const archIdx = st[6];
  const arch =
    archIdx !== null && archIdx >= 0 && archIdx < ARCH_ORDER.length
      ? ARCH_ORDER[archIdx]
      : s.arch;
  return {
    school: s,
    kap: st[0] ?? 0,
    prij: st[1] ?? 0,
    dep: st[2] ?? 0,
    nsi: st[3] ?? 0,
    jpz_i: st[4],
    cj_i: st[7] ?? null,
    ma_i: st[8] ?? null,
    ro_ri: st[5],
    arch,
    fields,
  };
}

function viewMatchesSector(v: SchoolYearView, sector: string): boolean {
  if (sector === "ALL") return true;
  if (v.fields.length > 0) {
    return v.fields.some((t) => getKkovMacro(t[0]) === sector);
  }
  return v.school.sec === sector;
}

function viewMatchesKkov(v: SchoolYearView, kkov: string): boolean {
  if (kkov === "ALL") return true;
  return v.fields.some((t) => t[0] === kkov);
}

function getMedianJpzForYear(yr: YearKey): number {
  const fallback = appData?.meta.median_real_in_jpz ?? 44.73;
  if (yr === "2026") return fallback;
  return extendedEdges?.median_jpz_by_year?.[yr] ?? fallback;
}

interface TrajectoryPoint {
  year: YearKey;
  label: string;
  nsi: number | null;
  jpz: number | null;
  cj: number | null;
  ma: number | null;
  delta: number | null;
  median: number;
  kap: number | null;
  prij: number | null;
  dep: number | null;
  roRi: number;
  ri: number;
  arch: string;
  plottable: boolean;
  missingReason?: string;
}

function resolveTrajectoryPoint(s: SchoolRecord, yr: YearKey): TrajectoryPoint | null {
  const label = yr === "ALL" ? "2024–2026" : yr;
  const median = getMedianJpzForYear(yr);

  if (yr === "2026") {
    const roRi = s.ro + s.ri;
    const jpz = s.jpz_i;
    const plottable = jpz !== null && roRi > 0;
    const missingReason =
      roRi === 0 ? "bez přelivů v 1. kole" : jpz === null ? "chybí příchozí JPZ" : undefined;
    return {
      year: yr,
      label,
      nsi: s.nsi,
      jpz,
      cj: s.cj_i ?? null,
      ma: s.ma_i ?? null,
      delta: jpz !== null ? +(jpz - median).toFixed(1) : null,
      median,
      kap: s.kap,
      prij: s.prij,
      dep: s.dep,
      roRi,
      ri: s.ri,
      arch: s.arch,
      plottable,
      missingReason,
    };
  }

  if (!extendedEdges) return null;

  const st = extendedEdges.school_stats?.["1"]?.[yr]?.[s.id];
  if (!st) {
    return {
      year: yr,
      label,
      nsi: null,
      jpz: null,
      cj: null,
      ma: null,
      delta: null,
      median,
      kap: null,
      prij: null,
      dep: null,
      roRi: 0,
      ri: 0,
      arch: s.arch,
      plottable: false,
      missingReason: "bez dat v 1. kole",
    };
  }

  const kap = st[0];
  const prij = st[1];
  const dep = st[2];
  const nsi = st[3];
  const jpz = st[4];
  const roRi = st[5];
  const archIdx = st[6];
  const cj = st[7] ?? null;
  const ma = st[8] ?? null;
  const ri = st[9] ?? 0;
  const arch =
    archIdx !== null && archIdx >= 0 && archIdx < ARCH_ORDER.length ? ARCH_ORDER[archIdx] : s.arch;
  const plottable = nsi !== null && jpz !== null && roRi > 0;
  const missingReason =
    roRi === 0
      ? "bez přelivů v 1. kole"
      : jpz === null
        ? "chybí příchozí JPZ"
        : nsi === null
          ? "chybí NSI"
          : undefined;

  return {
    year: yr,
    label,
    nsi,
    jpz,
    cj,
    ma,
    delta: jpz !== null ? +(jpz - median).toFixed(1) : null,
    median,
    kap,
    prij,
    dep,
    roRi,
    ri,
    arch,
    plottable,
    missingReason,
  };
}

function getTrajectoryBackground(bgYear: YearKey, mode: TrajectoryMode): [number, number][] {
  if (!appData) return [];
  const effectiveYear: YearKey = bgYear !== "2026" && !extendedEdges ? "2026" : bgYear;
  const key = `${effectiveYear}|${mode}|${extendedEdges ? 1 : 0}`;
  if (trajectoryBgCacheKey === key) return trajectoryBgCache;

  const med = getMedianJpzForYear(effectiveYear);
  const pts: [number, number][] = [];
  for (const s of appData.schools) {
    const v = resolveSchoolYearView(s, effectiveYear);
    if (v.ro_ri >= 5 && v.jpz_i !== null) {
      pts.push([v.nsi, mode === "delta" ? +(v.jpz_i - med).toFixed(1) : v.jpz_i]);
    }
  }
  trajectoryBgCacheKey = key;
  trajectoryBgCache = pts;
  return pts;
}

function renderSchoolTrajectory(school: SchoolRecord): void {
  if (!appData) return;

  const annualKeys: YearKey[] = ["2024", "2025", "2026"];
  const annualPtsRaw = annualKeys
    .map((yr) => resolveTrajectoryPoint(school, yr))
    .filter((pt): pt is TrajectoryPoint => pt !== null);
  const plottableAnnual = annualPtsRaw.filter((pt) => pt.plottable);
  const allPt = resolveTrajectoryPoint(school, "ALL");

  const pillEl = document.getElementById("trajectory-summary-pill");
  if (pillEl) {
    if (!extendedEdges && !extendedEdgesFailed) {
      pillEl.textContent = "Načítání 2024–2026…";
    } else if (plottableAnnual.length >= 2) {
      pillEl.textContent = plottableAnnual.map((p) => p.year).join(" → ");
    } else if (plottableAnnual.length === 1) {
      pillEl.textContent = `jen ${plottableAnnual[0].year}`;
    } else {
      pillEl.textContent = "bez JPZ";
    }
  }

  const panelEl = document.getElementById("trajectory-panel") as HTMLDetailsElement | null;
  if (!panelEl || !panelEl.open) return;

  const chartEl = document.getElementById("chart-trajectory");
  if (!chartEl) return;
  const ec = echartsMod;
  if (!ec) {
    void loadEcharts().then(() => {
      if (currentTab === "explorer" && selectedSchoolId === school.id) {
        renderSchoolTrajectory(school);
      }
    });
    return;
  }

  if (!extendedEdges && !extendedEdgesFailed) {
    ensureExtendedEdges().then((ext) => {
      if (ext && currentTab === "explorer") {
        const cur = schoolById.get(selectedSchoolId);
        if (cur) renderSchoolTrajectory(cur);
      }
    });
  }

  if (!trajectoryChart) {
    trajectoryChart = ec.init(chartEl);
    trajectoryChart.on("click", (params) => {
      const payload = params.data as { pointYear?: YearKey } | null | undefined;
      const targetYear = payload?.pointYear;
      if (targetYear) {
        currentYear = targetYear;
        currentRound = "1";
        syncControlsFromState();
        renderExplorer();
        syncUrl("push");
      }
    });
  }

  const yVal = (pt: TrajectoryPoint): number =>
    trajectoryMode === "delta" ? (pt.delta ?? 0) : (pt.jpz ?? 0);

  const bgYear: YearKey = currentYear !== "2026" && !extendedEdges ? "2026" : currentYear;
  const bgPoints = getTrajectoryBackground(bgYear, trajectoryMode);
  const activeMedian = getMedianJpzForYear(bgYear);

  const plottedPts = [
    ...plottableAnnual,
    ...(currentYear === "ALL" && allPt?.plottable ? [allPt] : []),
  ];
  const plottedYs = plottedPts.map(yVal);
  const yMin =
    trajectoryMode === "delta"
      ? Math.min(-40, ...plottedYs.map((y) => Math.floor((y - 8) / 20) * 20))
      : 10;
  const yMax =
    trajectoryMode === "delta"
      ? Math.max(60, ...plottedYs.map((y) => Math.ceil((y + 8) / 20) * 20))
      : Math.max(100, ...plottedYs.map((y) => Math.ceil((y + 8) / 15) * 15));
  const ySpan = Math.max(1, yMax - yMin);

  // Render clickable year summary chips directly above the chart
  const stripEl = document.getElementById("trajectory-strip");
  if (stripEl) {
    const chipsHtml = annualPtsRaw
      .map((pt, idx) => {
        const dotColor = ARCHETYPE_COLORS[pt.arch] ?? "#94A3B8";
        const active = currentYear === pt.year;
        const nsiText = pt.nsi !== null ? fmtSigned(pt.nsi, 2) : "—";
        const jpzText = pt.plottable
          ? trajectoryMode === "delta"
            ? fmtSigned(pt.delta, 1, " b.")
            : fmtNum(pt.jpz, 1, " b.")
          : pt.roRi === 0
            ? "bez přelivů"
            : "bez JPZ";
        const splitTip = jpzBreakdownText(pt.cj, pt.ma);
        const tip = `${pt.year} (1. kolo): ${pt.arch} · NSI ${nsiText} · Příchozí JPZ ${fmtNum(pt.jpz, 1, " b.")}${splitTip ? ` (${splitTip})` : ""} · Kliknutím přepnete Průzkumník na rok ${pt.year}.`;
        const sep = idx > 0 ? `<span class="traj-chip-arrow" aria-hidden="true">→</span>` : "";
        return `${sep}<button type="button" class="traj-chip${active ? " is-active" : ""}" data-traj-year="${pt.year}" data-tip="${esc(tip)}"><i class="traj-chip-dot" style="background:${dotColor}"></i><span><strong>${pt.year}</strong> · NSI ${nsiText} · ${jpzText}</span></button>`;
      })
      .join("");
    const allChipHtml =
      allPt && allPt.plottable
        ? `<button type="button" class="traj-chip${currentYear === "ALL" ? " is-active" : ""}" data-traj-year="ALL" data-tip="Souhrn 2024–2026 (1. kolo): NSI ${fmtSigned(allPt.nsi, 2)} · Příchozí JPZ ${fmtNum(allPt.jpz, 1, " b.")}."><i class="traj-chip-dot" style="background:${ARCHETYPE_COLORS[allPt.arch] ?? "#D98E2B"};border-radius:1px;transform:rotate(45deg)"></i><span><strong>2024–26</strong> · NSI ${fmtSigned(allPt.nsi, 2)} · ${trajectoryMode === "delta" ? fmtSigned(allPt.delta, 1, " b.") : fmtNum(allPt.jpz, 1, " b.")}</span></button>`
        : "";
    stripEl.innerHTML = `${chipsHtml}${allChipHtml}`;
    stripEl.querySelectorAll<HTMLButtonElement>("[data-traj-year]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const y = btn.dataset.trajYear as YearKey | undefined;
        if (!y) return;
        currentYear = y;
        currentRound = "1";
        syncControlsFromState();
        renderExplorer();
        syncUrl("push");
      });
    });
  }

  const sizeForAnnual = (yr: YearKey): number =>
    currentYear === yr ? 17 : currentYear === "ALL" ? 14 : 11;

  const arrowData: number[][] = [];
  for (let i = 0; i < plottableAnnual.length - 1; i++) {
    const src = plottableAnnual[i];
    const dst = plottableAnnual[i + 1];
    arrowData.push([
      src.nsi!,
      yVal(src),
      dst.nsi!,
      yVal(dst),
      sizeForAnnual(src.year) / 2,
      sizeForAnnual(dst.year) / 2,
    ]);
  }

  // Detect tight cluster so labels fan out instead of piling on one side (never clip past +-1.0 edges)
  const nsiVals = plottedPts.map((p) => p.nsi ?? 0);
  const nsiSpread = nsiVals.length > 1 ? Math.max(...nsiVals) - Math.min(...nsiVals) : 1;
  const ySpreadRatio =
    plottedYs.length > 1 ? (Math.max(...plottedYs) - Math.min(...plottedYs)) / ySpan : 1;
  const isTightCluster = plottedPts.length >= 2 && nsiSpread < 0.35 && ySpreadRatio < 0.16;

  type LabelPosName = "top" | "bottom" | "left" | "right";
  const singleLabelSlot = (
    pt: TrajectoryPoint,
    idx: number,
    isSingleFocus: boolean
  ): { pos: LabelPosName; dist: number; off: [number, number] } => {
    const x = pt.nsi ?? 0;
    const nearLeftEdge = x < -0.75;
    const nearRightEdge = x > 0.75;
    if (isTightCluster) {
      if (pt.year === "2026") {
        return nearLeftEdge
          ? { pos: "right", dist: 10, off: [4, -10] }
          : nearRightEdge
            ? { pos: "left", dist: 10, off: [-4, -10] }
            : { pos: "top", dist: 10, off: [0, -2] };
      }
      if (pt.year === "2025") {
        return {
          pos: "bottom",
          dist: 10,
          off: nearLeftEdge ? [16, 2] : nearRightEdge ? [-16, 2] : [0, 2],
        };
      }
      return nearLeftEdge
        ? { pos: "right", dist: 10, off: [4, 8] }
        : { pos: "left", dist: 10, off: [-2, 0] };
    }
    const nearPrev =
      idx > 0 &&
      Math.abs(x - (plottableAnnual[idx - 1].nsi ?? 0)) < 0.22 &&
      Math.abs(yVal(pt) - yVal(plottableAnnual[idx - 1])) / ySpan < 0.12;
    if (nearPrev) {
      return {
        pos: idx % 2 === 1 ? "bottom" : "top",
        dist: isSingleFocus ? 9 : 7,
        off: nearLeftEdge ? [14, 0] : nearRightEdge ? [-14, 0] : [0, 0],
      };
    }
    const pos: LabelPosName = nearRightEdge ? "left" : nearLeftEdge ? "right" : "top";
    return { pos, dist: isSingleFocus ? 8 : 6, off: [0, 0] };
  };

  const annualScatterData = plottableAnnual.map((pt, idx) => {
    const isActive = currentYear === "ALL" || currentYear === pt.year;
    const isSingleFocus = currentYear === pt.year;
    const slot = singleLabelSlot(pt, idx, isSingleFocus);
    return {
      value: [pt.nsi!, yVal(pt)],
      pointYear: pt.year,
      pt,
      symbol: "circle" as string,
      symbolSize: sizeForAnnual(pt.year),
      itemStyle: {
        color: ARCHETYPE_COLORS[pt.arch] ?? "#0F4C5C",
        opacity: isActive ? 1 : 0.55,
        borderColor: isActive ? "#141B24" : "#FFFFFF",
        borderWidth: isSingleFocus ? 2.5 : isActive ? 2 : 1.5,
        shadowBlur: isSingleFocus ? 8 : 0,
        shadowColor: "rgba(20, 27, 36, 0.24)",
      },
      label: {
        show: true,
        formatter: String(pt.year),
        position: slot.pos,
        distance: slot.dist,
        offset: slot.off,
        color: isActive ? "#141B24" : "#52606D",
        fontWeight: isActive ? 700 : 500,
        fontSize: isSingleFocus ? 12 : 11,
        backgroundColor: isActive ? "rgba(255, 255, 255, 0.94)" : "rgba(255, 255, 255, 0.8)",
        borderColor: isSingleFocus ? "#141B24" : "transparent",
        borderWidth: isSingleFocus ? 1 : 0,
        borderRadius: 3,
        padding: [2, 5],
      },
    };
  });

  if (currentYear === "ALL" && allPt?.plottable) {
    const allX = allPt.nsi ?? 0;
    const allNearLeft = allX < -0.75;
    const allNearRight = allX > 0.75;
    const allPos: LabelPosName = isTightCluster
      ? allNearLeft
        ? "right"
        : allNearRight
          ? "left"
          : "bottom"
      : allNearRight
        ? "left"
        : allNearLeft
          ? "right"
          : "bottom";
    const allDist = isTightCluster ? 14 : 8;
    const allOff: [number, number] = isTightCluster
      ? allNearLeft
        ? [36, 10]
        : allNearRight
          ? [-36, 10]
          : [-46, 8]
      : [0, 0];
    annualScatterData.push({
      value: [allPt.nsi!, yVal(allPt)],
      pointYear: "ALL" as YearKey,
      pt: allPt,
      symbol: "diamond",
      symbolSize: 18,
      itemStyle: {
        color: ARCHETYPE_COLORS[allPt.arch] ?? "#D98E2B",
        opacity: 1,
        borderColor: "#141B24",
        borderWidth: 2.2,
        shadowBlur: 8,
        shadowColor: "rgba(20, 27, 36, 0.24)",
      },
      label: {
        show: true,
        formatter: "2024–26",
        position: allPos,
        distance: allDist,
        offset: allOff,
        color: "#141B24",
        fontWeight: 700,
        fontSize: 11.5,
        backgroundColor: "rgba(255, 255, 255, 0.95)",
        borderColor: "#141B24",
        borderWidth: 1,
        borderRadius: 3,
        padding: [2, 5],
      },
    });
  }

  const arrowSeries = {
    type: "custom" as const,
    name: "Směr 2024 → 2026",
    silent: true,
    z: 5,
    renderItem: (
      _params: unknown,
      api: {
        value: (idx: number) => number;
        coord: (val: [number, number]) => [number, number];
      }
    ) => {
      const p1 = api.coord([api.value(0), api.value(1)]);
      const p2 = api.coord([api.value(2), api.value(3)]);
      const dx = p2[0] - p1[0];
      const dy = p2[1] - p1[1];
      const dist = Math.hypot(dx, dy);
      if (dist < 4) return null;

      const r1 = Number(api.value(4)) + 2;
      const r2 = Number(api.value(5)) + 4;

      if (dist <= r1 + r2 + 4) {
        return {
          type: "line" as const,
          shape: { x1: p1[0], y1: p1[1], x2: p2[0], y2: p2[1] },
          style: { stroke: "#141B24", lineWidth: 1.8, opacity: 0.65 },
        };
      }

      const ux = dx / dist;
      const uy = dy / dist;
      const sx = p1[0] + ux * r1;
      const sy = p1[1] + uy * r1;
      const ex = p2[0] - ux * r2;
      const ey = p2[1] - uy * r2;
      const headLen = 8;
      const headHalfW = 4.2;
      const shaftEndX = ex - ux * 6;
      const shaftEndY = ey - uy * 6;
      const baseX = ex - ux * headLen;
      const baseY = ey - uy * headLen;
      const px = -uy * headHalfW;
      const py = ux * headHalfW;

      return {
        type: "group" as const,
        children: [
          {
            type: "line" as const,
            shape: { x1: sx, y1: sy, x2: shaftEndX, y2: shaftEndY },
            style: { stroke: "#141B24", lineWidth: 2, opacity: 0.78 },
          },
          {
            type: "polygon" as const,
            shape: {
              points: [
                [ex, ey],
                [baseX + px, baseY + py],
                [baseX - px, baseY - py],
              ],
            },
            style: { fill: "#141B24", opacity: 0.88 },
          },
        ],
      };
    },
    data: arrowData,
  } as unknown as SeriesOption;

  const topLabelY = trajectoryMode === "delta" ? yMax - 6 : Math.min(yMax - 4, activeMedian + 34);
  const bottomLabelY = trajectoryMode === "delta" ? yMin + 6 : Math.max(yMin + 4, activeMedian - 26);

  const series: SeriesOption[] = [
    {
      name: "Ostatní školy ČR",
      type: "scatter",
      silent: true,
      animation: false,
      large: true,
      z: 1,
      symbolSize: 4.5,
      itemStyle: { color: "#94A3B8", opacity: 0.22 },
      data: bgPoints,
      markLine: {
        silent: true,
        symbol: "none",
        lineStyle: { type: "dashed", color: "#94A3B8", width: 1 },
        label: {
          show: true,
          fontSize: 10,
          color: "#64748B",
        },
        data: [
          { xAxis: -0.25, label: { formatter: "−0,25", position: "insideEndTop" } },
          { xAxis: 0.25, label: { formatter: "+0,25", position: "insideEndTop" } },
          {
            yAxis: trajectoryMode === "delta" ? 0 : activeMedian,
            label: {
              formatter:
                trajectoryMode === "delta"
                  ? "Medián roku (0 b.)"
                  : `Medián ${fmtNum(activeMedian, 1, " b.")}`,
              position: "insideEndTop",
            },
          },
        ],
      },
    },
    {
      name: "Kvadranty",
      type: "scatter",
      silent: true,
      clip: true,
      z: 2,
      symbolSize: 0,
      data: [
        { value: [-0.66, topLabelY], label: { show: true, formatter: "Elitní sběrač", position: "inside" } },
        { value: [0, topLabelY], label: { show: true, formatter: "Smíšený uzel", position: "inside" } },
        { value: [0.66, topLabelY], label: { show: true, formatter: "Gravitační tahoun", position: "inside" } },
        { value: [-0.66, bottomLabelY], label: { show: true, formatter: "Záchranná síť", position: "inside" } },
      ],
      label: {
        color: "#94A3B8",
        fontSize: 10.5,
        fontWeight: 500,
        backgroundColor: "rgba(255, 255, 255, 0.85)",
        padding: [2, 5],
        borderRadius: 3,
      },
    } as unknown as SeriesOption,
    arrowSeries,
    {
      name: "Ročníky 2024–2026",
      type: "scatter",
      z: 10,
      cursor: "pointer",
      labelLayout: { moveOverlap: "shiftY" },
      data: annualScatterData,
    } as unknown as SeriesOption,
  ];

  const emptyGraphics: NonNullable<EChartsOption["graphic"]> =
    plottableAnnual.length === 0 && (extendedEdges || extendedEdgesFailed)
      ? [
          {
            type: "text",
            silent: true,
            left: "center",
            top: "middle",
            style: {
              text: "Škola nemá v 1. kole 2024–2026 příchozí přeliv s platným JPZ.",
              fill: "#52606D",
              fontSize: 12.5,
            },
          },
        ]
      : [];

  let dzXStart = -1.06;
  let dzXEnd = 1.06;
  let dzYStart = yMin;
  let dzYEnd = yMax;

  if (trajectoryScope === "detail" && plottedPts.length > 0) {
    const xRawMin = Math.min(...nsiVals);
    const xRawMax = Math.max(...nsiVals);
    const wantXSpan = Math.min(2.12, Math.max(0.55, xRawMax - xRawMin + 0.36));
    const midX = (xRawMin + xRawMax) / 2;
    dzXStart = midX - wantXSpan / 2;
    dzXEnd = midX + wantXSpan / 2;
    if (dzXStart < -1.06) {
      dzXStart = -1.06;
      dzXEnd = Math.min(1.06, -1.06 + wantXSpan);
    }
    if (dzXEnd > 1.06) {
      dzXEnd = 1.06;
      dzXStart = Math.max(-1.06, 1.06 - wantXSpan);
    }

    const yRawMin = Math.min(...plottedYs);
    const yRawMax = Math.max(...plottedYs);
    const wantYSpan = Math.min(ySpan, Math.max(28, yRawMax - yRawMin + 18));
    const midY = (yRawMin + yRawMax) / 2;
    dzYStart = midY - wantYSpan / 2;
    dzYEnd = midY + wantYSpan / 2;
    if (dzYStart < yMin) {
      dzYStart = yMin;
      dzYEnd = Math.min(yMax, yMin + wantYSpan);
    }
    if (dzYEnd > yMax) {
      dzYEnd = yMax;
      dzYStart = Math.max(yMin, yMax - wantYSpan);
    }
  }

  trajectoryChart.setOption(
    {
      grid: { left: 56, right: 20, top: 14, bottom: 42 },
      tooltip: {
        trigger: "item",
        formatter: (p: { data?: { pt?: TrajectoryPoint } }) => {
          const pt = p.data?.pt;
          if (!pt) return "";
          const capLine =
            pt.prij !== null && pt.kap !== null
              ? `Přijatí / kap.: ${fmtNum(pt.prij, 0)} / ${fmtNum(pt.kap, 0)}`
              : "Přijatí / kap.: —";
          const depLine = pt.dep !== null ? ` · Závislost P2+: ${fmtNum(pt.dep, 1, " %")}` : "";
          const lowNote = pt.roRi < 5 ? " (< 5 přelivů)" : "";
          const splitLine = jpzBreakdownHtml(pt.cj, pt.ma);
          return `<strong>${esc(school.n)} (${esc(pt.label)} · 1. kolo)</strong><br/>Archetyp: ${esc(pt.arch)}<br/>NSI: <strong>${fmtSigned(pt.nsi, 2)}</strong> · Příchozí JPZ: <strong>${fmtNum(pt.jpz, 1, " b.")}</strong>${splitLine}<br/>Δ od mediánu roku: <strong>${fmtSigned(pt.delta, 1, " b.")}</strong> (medián ${fmtNum(pt.median, 1, " b.")})<br/>${capLine}${depLine}<br/>Celkem přelivů: ${fmtNum(pt.roRi, 0)}${lowNote}<br/><span style="color:#0F4C5C">Kliknutím přepnete ročník v Průzkumníku</span>`;
        },
      },
      dataZoom: [
        {
          type: "inside",
          xAxisIndex: 0,
          filterMode: "none",
          zoomOnMouseWheel: "ctrl",
          moveOnMouseMove: true,
          moveOnMouseWheel: false,
          minValueSpan: 0.16,
          startValue: dzXStart,
          endValue: dzXEnd,
        },
        {
          type: "inside",
          yAxisIndex: 0,
          filterMode: "none",
          zoomOnMouseWheel: "ctrl",
          moveOnMouseMove: true,
          moveOnMouseWheel: false,
          minValueSpan: 8,
          startValue: dzYStart,
          endValue: dzYEnd,
        },
      ],
      xAxis: {
        name: "Index čistého přelivu (NSI)",
        nameLocation: "middle",
        nameGap: 26,
        min: -1.06,
        max: 1.06,
        axisLabel: {
          color: "#52606D",
          fontSize: 11,
          formatter: (v: number) => fmtSigned(v, 2).replace(",00", ",0").replace(",50", ",5"),
        },
        splitLine: { lineStyle: { color: "#E4E8EE", type: "dashed" } },
      },
      yAxis: {
        name:
          trajectoryMode === "delta"
            ? "Δ JPZ přelivu od mediánu roku (b.)"
            : "Průměrné JPZ přelivu (b.)",
        nameLocation: "middle",
        nameGap: 40,
        min: yMin,
        max: yMax,
        ...(trajectoryScope === "all"
          ? { interval: trajectoryMode === "delta" ? 20 : 15 }
          : {}),
        axisLabel: {
          color: "#52606D",
          fontSize: 11,
          formatter: (v: number) =>
            trajectoryMode === "delta" ? (v === 0 ? "0" : fmtSigned(v, 0)) : `${v}`,
        },
        splitLine: { lineStyle: { color: "#E4E8EE", type: "dashed" } },
      },
      graphic: emptyGraphics,
      series,
    },
    true
  );
  trajectoryChart.resize();

  const noteEl = document.getElementById("trajectory-note");
  if (noteEl) {
    const notes: string[] = [];
    if (!extendedEdges && !extendedEdgesFailed) {
      notes.push("Načítání ročníků 2024 a 2025…");
    } else {
      const missingParts = annualPtsRaw
        .filter((pt) => !pt.plottable)
        .map((pt) => {
          const nsiSuffix = pt.nsi !== null ? `, NSI ${fmtSigned(pt.nsi, 2)}` : "";
          return `${pt.year} nezobrazen (${pt.missingReason ?? "chybí JPZ"}${nsiSuffix})`;
        });
      if (missingParts.length > 0) {
        notes.push(missingParts.join("; ") + ".");
      }
    }
    if (currentRound === "2") {
      notes.push("Zobrazena trajektorie 1. kol (archetypy jsou definovány z 1. kola).");
    }
    if (notes.length === 0) {
      const m24 = fmtNum(getMedianJpzForYear("2024"), 1, " b.");
      const m25 = fmtNum(getMedianJpzForYear("2025"), 1, " b.");
      const m26 = fmtNum(getMedianJpzForYear("2026"), 1, " b.");
      notes.push(
        `Posun tažením myší, zoom +/- nebo Ctrl+kolečko. Mediány JPZ: 2024 (${m24}), 2025 (${m25}), 2026 (${m26}).`
      );
    }
    noteEl.textContent = notes.join(" ");
  }
}

function stepTrajectoryZoom(direction: "in" | "out"): void {
  if (!trajectoryChart) return;
  const opt = trajectoryChart.getOption() as {
    dataZoom?: Array<{ startValue?: number; endValue?: number }>;
    xAxis?: Array<{ min?: number; max?: number }>;
    yAxis?: Array<{ min?: number; max?: number }>;
  };
  const xMinFull = typeof opt.xAxis?.[0]?.min === "number" ? opt.xAxis[0].min : -1.06;
  const xMaxFull = typeof opt.xAxis?.[0]?.max === "number" ? opt.xAxis[0].max : 1.06;
  const yMinFull = typeof opt.yAxis?.[0]?.min === "number" ? opt.yAxis[0].min : -40;
  const yMaxFull = typeof opt.yAxis?.[0]?.max === "number" ? opt.yAxis[0].max : 60;
  const dzX = opt.dataZoom?.[0];
  const dzY = opt.dataZoom?.[1];
  const x0 = typeof dzX?.startValue === "number" ? dzX.startValue : xMinFull;
  const x1 = typeof dzX?.endValue === "number" ? dzX.endValue : xMaxFull;
  const y0 = typeof dzY?.startValue === "number" ? dzY.startValue : yMinFull;
  const y1 = typeof dzY?.endValue === "number" ? dzY.endValue : yMaxFull;
  const factor = direction === "in" ? 0.68 : 1.48;
  const xSpan = Math.min(xMaxFull - xMinFull, Math.max(0.16, (x1 - x0) * factor));
  const ySpan = Math.min(yMaxFull - yMinFull, Math.max(8, (y1 - y0) * factor));
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  let nx0 = cx - xSpan / 2;
  let nx1 = cx + xSpan / 2;
  if (nx0 < xMinFull) {
    nx0 = xMinFull;
    nx1 = Math.min(xMaxFull, xMinFull + xSpan);
  }
  if (nx1 > xMaxFull) {
    nx1 = xMaxFull;
    nx0 = Math.max(xMinFull, xMaxFull - xSpan);
  }
  let ny0 = cy - ySpan / 2;
  let ny1 = cy + ySpan / 2;
  if (ny0 < yMinFull) {
    ny0 = yMinFull;
    ny1 = Math.min(yMaxFull, yMinFull + ySpan);
  }
  if (ny1 > yMaxFull) {
    ny1 = yMaxFull;
    ny0 = Math.max(yMinFull, yMaxFull - ySpan);
  }
  trajectoryChart.dispatchAction({ type: "dataZoom", dataZoomIndex: 0, startValue: nx0, endValue: nx1 });
  trajectoryChart.dispatchAction({ type: "dataZoom", dataZoomIndex: 1, startValue: ny0, endValue: ny1 });
}

function populateKkovSelect(sectorFilter: string, selectId = "map-kkov"): void {
  const kkovEl = document.getElementById(selectId) as HTMLSelectElement | null;
  if (!kkovEl || !appData) return;

  const catalog = appData.kkov_catalog ?? [];
  kkovEl.innerHTML = "";

  const allOpt = document.createElement("option");
  allOpt.value = "ALL";

  if (sectorFilter === "ALL") {
    allOpt.textContent = `Všech ${catalog.length} oborů KKOV`;
    kkovEl.appendChild(allOpt);

    const byMacro = new Map<string, KkovCatalogItem[]>();
    for (const item of catalog) {
      const arr = byMacro.get(item.m) ?? [];
      arr.push(item);
      byMacro.set(item.m, arr);
    }
    const macrosSorted = [...byMacro.keys()].sort((a, b) => a.localeCompare(b, "cs"));
    for (const macro of macrosSorted) {
      const group = document.createElement("optgroup");
      group.label = macro;
      const items = (byMacro.get(macro) ?? []).sort((a, b) => a.n.localeCompare(b.n, "cs"));
      for (const item of items) {
        const opt = document.createElement("option");
        opt.value = item.k;
        opt.textContent = `${item.k} · ${item.n} (${item.c} šk.)`;
        group.appendChild(opt);
      }
      kkovEl.appendChild(group);
    }
  } else {
    const items = catalog
      .filter((item) => item.m === sectorFilter)
      .sort((a, b) => a.n.localeCompare(b.n, "cs"));
    allOpt.textContent = `Všechny obory ve skupině (${items.length})`;
    kkovEl.appendChild(allOpt);
    for (const item of items) {
      const opt = document.createElement("option");
      opt.value = item.k;
      opt.textContent = `${item.k} · ${item.n} (${item.c} šk.)`;
      kkovEl.appendChild(opt);
    }
  }
}

function addSchoolToCompare(schoolId: string): void {
  if (!schoolById.has(schoolId)) return;
  if (!compareSchools.includes(schoolId)) {
    if (compareSchools.length >= 3) {
      showToast("V porovnávači jsou již 3 školy — nejprve jednu odeberte.");
    } else {
      compareSchools = [...compareSchools, schoolId];
    }
  }
  compareSub = "schools";
  selectTab("compare", "push");
}

function getOverviewActions() {
  return {
    openTab: (tab: TabId, patch?: Partial<AppUrlState>) => {
      if (patch) {
        if (patch.mapArch) mapArch = patch.mapArch;
      }
      selectTab(tab, "push");
    },
    openSchool: (schoolId: string) => {
      selectSchool(schoolId, { switchToExplorer: true });
    },
    openCompare: (schoolIds: string[]) => {
      compareSchools = schoolIds.filter((id) => schoolById.has(id)).slice(0, 3);
      compareSub = "schools";
      selectTab("compare", "push");
    },
  };
}

const compareHost: CompareHost = {
  getAppData: () => appData,
  getSchoolById: () => schoolById,
  getKkovName,
  getKkovMacro,
  getState: () => ({
    compareSub,
    compareSchools,
    scoreCj,
    scoreMa,
    scoreRegion,
    scoreFounder,
    scoreLength,
    scoreSector,
    scoreKkov,
  }),
  updateState: (patch, pushHistory = true) => {
    if (patch.compareSub !== undefined) compareSub = patch.compareSub;
    if (patch.compareSchools !== undefined) compareSchools = patch.compareSchools;
    if (patch.scoreCj !== undefined) scoreCj = patch.scoreCj;
    if (patch.scoreMa !== undefined) scoreMa = patch.scoreMa;
    if (patch.scoreRegion !== undefined) scoreRegion = patch.scoreRegion;
    if (patch.scoreFounder !== undefined) scoreFounder = patch.scoreFounder;
    if (patch.scoreLength !== undefined) scoreLength = patch.scoreLength;
    if (patch.scoreSector !== undefined) scoreSector = patch.scoreSector;
    if (patch.scoreKkov !== undefined) scoreKkov = patch.scoreKkov;
    syncUrl(pushHistory ? "push" : "replace");
  },
  openInExplorer: (schoolId) => {
    selectSchool(schoolId, { switchToExplorer: true });
  },
  addToCompare: (schoolId) => {
    addSchoolToCompare(schoolId);
  },
};

function applyUrlState(state: AppUrlState): void {
  currentTab = state.tab;
  selectedSchoolId = state.school;
  currentField = state.field;
  currentLayer = state.layer;
  currentYear = state.year;
  currentRound = state.round;
  flowsYear = state.flowsYear;
  flowsRound = state.flowsRound;
  geoYear = state.geoYear;
  geoRound = state.geoRound;
  geoLayer = state.geoLayer;
  geoCity = state.geoCity;
  geoSector = state.geoSector;
  geoKkov = state.geoKkov;
  if (geoSector !== "ALL" && geoKkov !== "ALL") {
    const cat = kkovByCode.get(geoKkov);
    if (cat && cat.m !== geoSector) {
      geoSector = cat.m;
    }
  }
  mapYear = state.mapYear;
  mapRegion = state.mapRegion;
  mapFounder = state.mapFounder;
  mapArch = state.mapArch;
  mapSector = state.mapSector;
  mapKkov = state.mapKkov;
  mapFocus = state.mapFocus;
  if (mapSector !== "ALL" && mapKkov !== "ALL") {
    const cat = kkovByCode.get(mapKkov);
    if (cat && cat.m !== mapSector) {
      mapSector = cat.m;
    }
  }
  compareSub = state.compareSub;
  compareSchools = [...state.compareSchools];
  scoreCj = state.scoreCj;
  scoreMa = state.scoreMa;
  scoreRegion = state.scoreRegion;
  scoreFounder = state.scoreFounder;
  scoreLength = state.scoreLength;
  scoreSector = state.scoreSector;
  scoreKkov = state.scoreKkov;
  stressYear = state.stressYear;
  syncControlsFromState();
}

function getTabStateKey(tabId: TabId): string {
  if (tabId === "overview") return appData ? "ready" : "";
  if (tabId === "explorer") {
    const extReady = extendedEdges ? "1" : "0";
    const r1Ready = r1ExtraEdgesLoaded ? "1" : "0";
    const fldReady =
      currentField === "ALL"
        ? "1"
        : `${fieldEdgesCache[currentLayer] ? "1" : "0"}:${fieldEdgesCache.PRELIV_REALIZOVANY ? "1" : "0"}`;
    return `${selectedSchoolId}|${currentField}|${currentLayer}|${currentYear}|${currentRound}|${trajectoryMode}|${trajectoryScope}|${extReady}|${r1Ready}|${fldReady}`;
  }
  if (tabId === "compare") {
    return `${compareSub}|${compareSchools.join(",")}|${scoreCj}|${scoreMa}|${scoreRegion}|${scoreFounder}|${scoreLength}|${scoreSector}|${scoreKkov}`;
  }
  if (tabId === "regions") return `${flowsYear}|${flowsRound}`;
  if (tabId === "geomap") {
    const fldFiltered = geoSector !== "ALL" || geoKkov !== "ALL";
    const fldReady = !fldFiltered || fieldEdgesCache[geoLayer] ? "1" : "0";
    return `${geoYear}|${geoRound}|${geoLayer}|${geoCity}|${geoSector}|${geoKkov}|${geoCorridorsMode}|${cityFlows && geoJsonLoaded ? "1" : "0"}|${fldReady}`;
  }
  if (tabId === "map") {
    const extReady = mapYear === "2026" || extendedEdges ? "1" : "0";
    return `${mapYear}|${mapRegion}|${mapFounder}|${mapArch}|${mapSector}|${mapKkov}|${mapFocus}|${extReady}`;
  }
  if (tabId === "stresstest") return `${stressYear}|${appData ? "1" : "0"}`;
  return "static";
}

function resizeActiveTabCharts(tabId: TabId): void {
  if (tabId === "explorer") {
    sigmaInstance?.resize();
    trajectoryChart?.resize();
    inspectorCurveChart?.resize();
  } else if (tabId === "compare") {
    compareMod?.resizeCompareCharts();
  } else if (tabId === "regions") {
    sankeyChart?.resize();
    fieldsTrendsChart?.resize();
    regionsBalanceChart?.resize();
  } else if (tabId === "geomap") {
    geoChart?.resize();
  } else if (tabId === "map") {
    scatterChart?.resize();
  } else if (tabId === "stresstest") {
    stressRegionsChart?.resize();
    csuNationalChart?.resize();
    foundersChart?.resize();
  }
}

function selectTab(tabId: TabId, historyMode: HistoryMode = "push"): void {
  const tipEl = document.getElementById("app-tooltip");
  if (tipEl) tipEl.hidden = true;
  currentTab = tabId;
  let activeTabBtn: HTMLButtonElement | null = null;
  document.querySelectorAll<HTMLButtonElement>(".nav-tab").forEach((btn) => {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle("is-active", active);
    btn.setAttribute("aria-selected", String(active));
    if (active) activeTabBtn = btn;
  });
  if (activeTabBtn && window.innerWidth <= 640) {
    (activeTabBtn as HTMLButtonElement).scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }
  document.querySelectorAll<HTMLElement>(".view-section").forEach((sec) => {
    sec.classList.toggle("is-visible", sec.id === `view-${tabId}`);
  });

  if (tabId !== "explorer") {
    hideGraphLoader();
  }

  const nextKey = getTabStateKey(tabId);
  if (tabRenderKeys[tabId] && tabRenderKeys[tabId] === nextKey) {
    window.requestAnimationFrame(() => resizeActiveTabCharts(tabId));
    syncUrl(historyMode);
    return;
  }

  if (tabId === "overview" && appData) {
    void loadOverviewMod().then((m) => {
      if (!appData) return;
      m.renderOverviewView(appData, schoolById, getOverviewActions());
      tabRenderKeys.overview = getTabStateKey("overview");
    });
  } else if (tabId === "explorer") {
    renderExplorer();
  } else if (tabId === "compare") {
    void Promise.all([loadCompareMod(), ensureR1ExtraEdges()]).then(([m]) => {
      if (currentTab === "compare") {
        m.renderCompareAndScore(compareHost);
        tabRenderKeys.compare = getTabStateKey("compare");
      }
    });
  } else if (tabId === "regions") {
    renderRegionsAndSectors();
  } else if (tabId === "geomap") {
    renderGeoMap();
  } else if (tabId === "map") {
    renderScatterMap();
  } else if (tabId === "stresstest") {
    renderStressTest();
  }
  syncUrl(historyMode);
}

function selectSchool(
  schoolId: string,
  opts?: { switchToExplorer?: boolean; historyMode?: HistoryMode; field?: string }
): void {
  if (!schoolById.has(schoolId)) return;
  selectedSchoolId = schoolId;
  currentField = opts?.field ?? "ALL";
  syncControlsFromState();

  const historyMode = opts?.historyMode ?? "push";
  if (opts?.switchToExplorer && currentTab !== "explorer") {
    selectTab("explorer", historyMode);
    return;
  }

  renderExplorer();
  syncUrl(historyMode);
}

function getSchoolFieldsForYear(school: SchoolRecord, yr: YearKey): SchoolFieldTuple[] {
  if (yr === "2026") return school.f ?? [];
  return extendedEdges?.school_fields?.[yr]?.[school.id] ?? school.f ?? [];
}

function populateExplorerFieldSelect(school: SchoolRecord): void {
  const selEl = document.getElementById("explorer-field") as HTMLSelectElement | null;
  const clearEl = document.getElementById("explorer-field-clear") as HTMLButtonElement | null;
  if (!selEl) return;

  const fields = getSchoolFieldsForYear(school, currentYear);
  const canFilter = fields.length >= 2 || currentField !== "ALL";
  selEl.disabled = !canFilter;

  if (!canFilter) {
    selEl.innerHTML = "";
    const singleOpt = document.createElement("option");
    singleOpt.value = "ALL";
    if (fields.length === 1) {
      const [code] = fields[0];
      singleOpt.textContent = `1 obor: ${code} · ${shortLabel(getKkovName(code), 34)}`;
    } else {
      singleOpt.textContent = "Všechny obory školy";
    }
    selEl.appendChild(singleOpt);
    selEl.value = "ALL";
    if (clearEl) clearEl.hidden = true;
    return;
  }

  selEl.innerHTML = "";
  const allOpt = document.createElement("option");
  allOpt.value = "ALL";
  allOpt.textContent = `Všechny obory školy (${fields.length})`;
  selEl.appendChild(allOpt);

  let hasCurrent = currentField === "ALL";
  for (const [code, forma, , kap, prij] of fields) {
    const opt = document.createElement("option");
    opt.value = code;
    const fname = getKkovName(code);
    const formShort = forma && forma !== "denni" ? ` · ${FORMA_LABELS[forma] ?? forma}` : "";
    opt.textContent = `${code} · ${fname}${formShort} (${fmtNum(prij, 0)}/${fmtNum(kap, 0)})`;
    selEl.appendChild(opt);
    if (code === currentField) hasCurrent = true;
  }
  if (!hasCurrent && currentField !== "ALL") {
    const extraOpt = document.createElement("option");
    extraOpt.value = currentField;
    extraOpt.textContent = `${currentField} · ${getKkovName(currentField)}`;
    selEl.appendChild(extraOpt);
  }
  selEl.value = currentField;
  if (clearEl) clearEl.hidden = currentField === "ALL";
}

type EgoLabelPos = "left" | "right" | "top" | "bottom";

type EgoNodeDisplayData = PartialButFor<
  NodeDisplayData,
  "x" | "y" | "size" | "label" | "color"
> & {
  labelPos?: EgoLabelPos;
  labelPrefix?: string;
  labelSuffix?: string;
  fullLabel?: string;
  isCenter?: boolean;
};

function truncateCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (maxWidth <= 20) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 0 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) {
    end--;
  }
  return end > 0 ? `${text.slice(0, end)}…` : "";
}

function formatFittingLabel(
  ctx: CanvasRenderingContext2D,
  prefix: string,
  suffix: string,
  maxWidth: number
): string {
  if (maxWidth <= 20) return "";
  const full = `${prefix}${suffix}`;
  if (ctx.measureText(full).width <= maxWidth) return full;
  if (!suffix) return truncateCanvasText(ctx, prefix, maxWidth);

  const suffixW = ctx.measureText(suffix).width;
  const ellipsisW = ctx.measureText("…").width;
  if (maxWidth <= suffixW + ellipsisW + 16) {
    return truncateCanvasText(ctx, full, maxWidth);
  }

  const availPrefixW = maxWidth - suffixW;
  let end = prefix.length;
  while (
    end > 0 &&
    ctx.measureText(`${prefix.slice(0, end).trimEnd()}…`).width > availPrefixW
  ) {
    end--;
  }
  const trimmed = prefix.slice(0, end).replace(/[\s,.\-–—]+$/u, "");
  return trimmed
    ? `${trimmed}…${suffix}`
    : truncateCanvasText(ctx, full, maxWidth);
}

function drawRoundedPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

const drawEgoNodeLabel: Settings["defaultDrawNodeLabel"] = (
  context,
  rawData,
  settings
) => {
  const data = rawData as EgoNodeDisplayData;
  if (!data.label) return;

  context.save();
  try {
    const labelPos: EgoLabelPos = data.labelPos ?? "right";
    const isCenter = Boolean(data.isCenter);
    const size = isCenter ? settings.labelSize + 1 : settings.labelSize;
    const weight = isCenter ? "600" : settings.labelWeight;
    context.font = `${weight} ${size}px ${settings.labelFont}`;

    const viewW = context.canvas.clientWidth || context.canvas.width;
    const edgePad = 10;
    const gap = 7;

    let anchorX = data.x;
    let anchorY = data.y;
    let align: CanvasTextAlign = "left";
    let baseline: CanvasTextBaseline = "middle";
    let maxW = viewW - edgePad * 2;

    if (labelPos === "left") {
      anchorX = data.x - data.size - gap;
      anchorY = data.y;
      align = "right";
      baseline = "middle";
      maxW = anchorX - edgePad;
    } else if (labelPos === "right") {
      anchorX = data.x + data.size + gap;
      anchorY = data.y;
      align = "left";
      baseline = "middle";
      maxW = viewW - edgePad - anchorX;
    } else if (labelPos === "top") {
      anchorX = data.x;
      anchorY = data.y - data.size - gap;
      align = "center";
      baseline = "bottom";
      maxW = Math.min(280, viewW - edgePad * 2);
    } else {
      anchorX = data.x;
      anchorY = data.y + data.size + gap;
      align = "center";
      baseline = "top";
      maxW = Math.min(280, viewW - edgePad * 2);
    }

    const text =
      typeof data.labelPrefix === "string"
        ? formatFittingLabel(
            context,
            data.labelPrefix,
            data.labelSuffix ?? "",
            Math.max(48, maxW)
          )
        : truncateCanvasText(context, data.label, Math.max(48, maxW));
    if (!text) return;

    const textW = context.measureText(text).width;
    if (labelPos === "top" || labelPos === "bottom") {
      anchorX = Math.max(
        edgePad + textW / 2,
        Math.min(viewW - edgePad - textW / 2, anchorX)
      );
    }

    context.textAlign = align;
    context.textBaseline = baseline;

    if (isCenter) {
      const padX = 7;
      const padY = 3;
      const pillW = textW + padX * 2;
      const pillH = size + padY * 2;
      const pillX = anchorX - pillW / 2;
      const pillY =
        baseline === "bottom" ? anchorY - size - padY : anchorY - padY;

      drawRoundedPill(context, pillX, pillY, pillW, pillH, 5);
      context.fillStyle = "rgba(252, 252, 251, 0.94)";
      context.fill();
      context.strokeStyle = "#CBD5E1";
      context.lineWidth = 1;
      context.stroke();

      context.textBaseline = "middle";
      context.fillStyle = "#0F172A";
      context.fillText(text, anchorX, pillY + pillH / 2);
    } else {
      context.lineJoin = "round";
      context.lineWidth = 3.5;
      context.strokeStyle = "rgba(252, 252, 251, 0.92)";
      context.strokeText(text, anchorX, anchorY);

      context.fillStyle = "#1E293B";
      context.fillText(text, anchorX, anchorY);
    }
  } finally {
    context.restore();
  }
};

const drawEgoNodeHover: Settings["defaultDrawNodeHover"] = (
  context,
  rawData,
  settings
) => {
  const data = rawData as EgoNodeDisplayData;
  context.save();
  try {
    context.beginPath();
    context.arc(data.x, data.y, data.size + 3, 0, Math.PI * 2);
    context.strokeStyle = data.color;
    context.lineWidth = 2;
    context.stroke();

    const rawText = data.fullLabel || data.label || "";
    if (!rawText) return;

    const viewW = context.canvas.clientWidth || context.canvas.width;
    const viewH = context.canvas.clientHeight || context.canvas.height;
    const size = settings.labelSize + 0.5;
    context.font = `600 ${size}px ${settings.labelFont}`;

    const text = truncateCanvasText(context, rawText, Math.max(80, viewW - 36));
    if (!text) return;

    const textW = context.measureText(text).width;
    const padX = 8;
    const padY = 5;
    const boxW = textW + padX * 2;
    const boxH = size + padY * 2;
    const gap = 8;
    const labelPos: EgoLabelPos = data.labelPos ?? "right";

    let boxX = data.x + data.size + gap;
    let boxY = data.y - boxH / 2;

    if (labelPos === "left") {
      if (data.x - data.size - gap - boxW < 8) {
        const aboveY = data.y - data.size - gap - boxH;
        boxY = aboveY >= 8 ? aboveY : data.y + data.size + gap;
        boxX = data.x - boxW / 2;
      } else {
        boxX = data.x - data.size - gap - boxW;
      }
    } else if (labelPos === "right") {
      if (data.x + data.size + gap + boxW > viewW - 8) {
        const aboveY = data.y - data.size - gap - boxH;
        boxY = aboveY >= 8 ? aboveY : data.y + data.size + gap;
        boxX = data.x - boxW / 2;
      } else {
        boxX = data.x + data.size + gap;
      }
    } else if (labelPos === "top") {
      boxX = data.x - boxW / 2;
      boxY = data.y - data.size - gap - boxH;
    } else {
      boxX = data.x - boxW / 2;
      boxY = data.y + data.size + gap;
    }

    boxX = Math.max(8, Math.min(viewW - boxW - 8, boxX));
    boxY = Math.max(8, Math.min(viewH - boxH - 8, boxY));

    drawRoundedPill(context, boxX, boxY, boxW, boxH, 6);
    context.fillStyle = "#FFFFFF";
    context.shadowColor = "rgba(15, 23, 42, 0.16)";
    context.shadowBlur = 10;
    context.shadowOffsetY = 2;
    context.fill();

    context.shadowColor = "transparent";
    context.shadowBlur = 0;
    context.shadowOffsetY = 0;
    context.strokeStyle = "#CBD5E1";
    context.lineWidth = 1;
    context.stroke();

    context.fillStyle = "#0F172A";
    context.textAlign = "left";
    context.textBaseline = "middle";
    context.fillText(text, boxX + padX, boxY + boxH / 2);
  } finally {
    context.restore();
  }
};

function renderExplorer(): void {
  if (!appData) return;
  const school = schoolById.get(selectedSchoolId) ?? appData.schools[0];
  if (!school) return;

  populateExplorerFieldSelect(school);
  const metaEl = document.getElementById("graph-meta");

  let incoming: EdgeTuple[] = [];
  let outgoing: EdgeTuple[] = [];
  let totalInCount = 0;
  let totalOutCount = 0;
  let inSum = 0;
  let outSum = 0;
  let fieldBucket: FieldFlowBucket | undefined;
  let v2FieldBucket: FieldFlowBucket | undefined;

  if (currentField !== "ALL") {
    const layerData = fieldEdgesCache[currentLayer];
    if (!layerData) {
      if (metaEl) {
        metaEl.textContent = fieldEdgesFailed[currentLayer]
          ? `Nepodařilo se načíst oborové toky (${currentField}).`
          : `Načítání oborových toků pro ${currentField} (${formatPeriodLabel(currentYear, currentRound)})…`;
      }
      renderInspector(school, [], [], 0, 0, { activeFieldCode: currentField });
      renderSchoolTrajectory(school);
      if (fieldEdgesFailed[currentLayer]) {
        hideGraphLoader();
      } else {
        scheduleGraphLoader(
          `Načítání oborových toků (${currentField})…`,
          `${formatPeriodLabel(currentYear, currentRound)} · ${LAYER_LABELS[currentLayer] ?? currentLayer}`
        );
        ensureFieldEdgesForLayer(currentLayer).then((fd) => {
          if (!fd) {
            hideGraphLoader();
            if (metaEl) metaEl.textContent = `Nepodařilo se načíst oborové toky (${currentField}).`;
            return;
          }
          if (currentTab === "explorer") renderExplorer();
        });
      }
      return;
    }

    if (
      currentLayer !== "PRELIV_REALIZOVANY" &&
      !fieldEdgesCache.PRELIV_REALIZOVANY &&
      !fieldEdgesFailed.PRELIV_REALIZOVANY
    ) {
      ensureFieldEdgesForLayer("PRELIV_REALIZOVANY").then((fd) => {
        if (fd && currentTab === "explorer") renderExplorer();
      });
    }

    fieldBucket = layerData[currentRound]?.[currentYear]?.[school.id]?.[currentField];
    v2FieldBucket =
      currentLayer === "PRELIV_REALIZOVANY"
        ? fieldBucket
        : fieldEdgesCache.PRELIV_REALIZOVANY?.[currentRound]?.[currentYear]?.[school.id]?.[
            currentField
          ];
    incoming = (fieldBucket?.i ?? []).map(([peer, w, j, c, m]) => [
      peer,
      school.id,
      w,
      j ?? null,
      c ?? null,
      m ?? null,
    ]);
    outgoing = (fieldBucket?.o ?? []).map(([peer, w, j, c, m]) => [
      school.id,
      peer,
      w,
      j ?? null,
      c ?? null,
      m ?? null,
    ]);
    incoming.sort((a, b) => b[2] - a[2]);
    outgoing.sort((a, b) => b[2] - a[2]);
    totalInCount = fieldBucket?.s ? fieldBucket.s[0] : incoming.length;
    inSum = fieldBucket?.s ? fieldBucket.s[1] : incoming.reduce((acc, e) => acc + e[2], 0);
    totalOutCount = fieldBucket?.s ? fieldBucket.s[2] : outgoing.length;
    outSum = fieldBucket?.s ? fieldBucket.s[3] : outgoing.reduce((acc, e) => acc + e[2], 0);
  } else {
    let edgesYear: EdgeTuple[];
    if (currentRound === "1" && currentYear !== "ALL") {
      if (!hasR1Edges(currentYear, currentLayer)) {
        if (metaEl) {
          metaEl.textContent = r1ExtraEdgesFailed
            ? `Nepodařilo se načíst data pro ${formatPeriodLabel(currentYear, currentRound)}.`
            : `Načítání dat pro ${formatPeriodLabel(currentYear, currentRound)}…`;
        }
        renderInspector(school, [], [], 0, 0);
        renderSchoolTrajectory(school);
        if (r1ExtraEdgesFailed) {
          hideGraphLoader();
        } else {
          scheduleGraphLoader(
            `Načítání vrstvy a ročníku (${formatPeriodLabel(currentYear, currentRound)})…`,
            LAYER_LABELS[currentLayer] ?? currentLayer
          );
          ensureR1ExtraEdges().then((ok) => {
            if (!ok) {
              hideGraphLoader();
              if (metaEl) metaEl.textContent = "Nepodařilo se načíst data pro vybrané období.";
              return;
            }
            if (currentTab === "explorer") renderExplorer();
          });
        }
        return;
      }
      edgesYear = appData.edges[currentYear]?.[currentLayer] ?? [];
    } else if (extendedEdges) {
      edgesYear = extendedEdges[currentRound]?.[currentYear]?.[currentLayer] ?? [];
    } else {
      if (metaEl) {
        metaEl.textContent = extendedEdgesFailed
          ? "Nepodařilo se načíst data pro vybrané období."
          : `Načítání dat pro ${formatPeriodLabel(currentYear, currentRound)}…`;
      }
      renderInspector(school, [], [], 0, 0);
      renderSchoolTrajectory(school);
      if (extendedEdgesFailed) {
        hideGraphLoader();
      } else {
        scheduleGraphLoader(
          `Načítání dat pro ${formatPeriodLabel(currentYear, currentRound)}…`,
          LAYER_LABELS[currentLayer] ?? currentLayer
        );
        ensureExtendedEdges().then((ext) => {
          if (!ext) {
            hideGraphLoader();
            if (metaEl) metaEl.textContent = "Nepodařilo se načíst data pro vybrané období.";
            return;
          }
          if (currentTab === "explorer") renderExplorer();
        });
      }
      return;
    }

    const indexed = getIndexedEdges(edgesYear);
    incoming = indexed.inBySchool.get(school.id) ?? [];
    outgoing = indexed.outBySchool.get(school.id) ?? [];
    totalInCount = incoming.length;
    totalOutCount = outgoing.length;
    inSum = incoming.reduce((acc, e) => acc + e[2], 0);
    outSum = outgoing.reduce((acc, e) => acc + e[2], 0);
  }

  const topIn = incoming.slice(0, 14);
  const topOut = outgoing.slice(0, 14);
  lastExplorerInEdges = incoming;
  lastExplorerOutEdges = outgoing;

  if (metaEl) {
    const fieldBadge = currentField !== "ALL" ? `Obor ${currentField} · ` : "";
    metaEl.textContent = `${formatPeriodLabel(currentYear, currentRound)} · ${fieldBadge}Příchozí: ${fmtNum(totalInCount, 0)} hran (${fmtNum(inSum, 0)}) · Odchozí: ${fmtNum(totalOutCount, 0)} hran (${fmtNum(outSum, 0)})`;
  }

  // Build directional bipartite-ego layout in Graphology
  const graph = new Graph({ multi: false, type: "directed" });
  const centerLabel =
    currentField !== "ALL"
      ? `${shortLabel(school.n, 24)} · ${currentField}`
      : formatSchoolLabel(school, 28);
  const centerFullLabel =
    currentField !== "ALL" ? `${school.n} · ${currentField}` : school.n;

  const maxW = Math.max(
    1,
    ...topIn.map((e) => e[2]),
    ...topOut.map((e) => e[2])
  );

  // Place incoming nodes on left arc, outgoing nodes on right arc
  const placed = new Set<string>([school.id]);
  const bothIds = new Set(
    topIn.map((e) => e[0]).filter((id) => topOut.some((o) => o[1] === id))
  );

  const onlyIn = topIn.filter((e) => !bothIds.has(e[0]));
  const onlyOut = topOut.filter((e) => !bothIds.has(e[1]));
  const mutual = [...bothIds];

  const getMutualX = (idx: number): number =>
    mutual.length === 1 ? 0 : -0.65 + (idx / (mutual.length - 1)) * 1.3;
  const getMutualY = (idx: number): number => (idx % 2 === 0 ? 1.35 : -1.35);
  const hasTopCenterMutual = mutual.some(
    (_, idx) => getMutualY(idx) > 0 && Math.abs(getMutualX(idx)) < 0.2
  );
  const centerLabelPos: EgoLabelPos = hasTopCenterMutual ? "bottom" : "top";

  graph.addNode(school.id, {
    label: centerLabel,
    labelPrefix: centerLabel,
    labelSuffix: "",
    fullLabel: centerFullLabel,
    labelPos: centerLabelPos,
    isCenter: true,
    forceLabel: true,
    x: 0,
    y: 0,
    size: 16,
    color: "#141B24",
  });

  onlyIn.forEach((e, idx) => {
    const id = e[0];
    if (placed.has(id)) return;
    placed.add(id);
    const nb = schoolById.get(id);
    const t = onlyIn.length === 1 ? 0 : -1 + (2 * idx) / (onlyIn.length - 1);
    const name = nb ? nb.n : id;
    const suffix = ` (${e[2]})`;
    graph.addNode(id, {
      label: `${name}${suffix}`,
      labelPrefix: name,
      labelSuffix: suffix,
      fullLabel: `${name}${suffix}`,
      labelPos: "left" as EgoLabelPos,
      x: -0.82 - Math.sqrt(Math.max(0, 1 - 0.65 * t * t)) * 0.22,
      y: t * 1.25,
      size: 6 + (e[2] / maxW) * 8,
      color: "#2B7A78",
    });
  });

  onlyOut.forEach((e, idx) => {
    const id = e[1];
    if (placed.has(id)) return;
    placed.add(id);
    const nb = schoolById.get(id);
    const t = onlyOut.length === 1 ? 0 : -1 + (2 * idx) / (onlyOut.length - 1);
    const name = nb ? nb.n : id;
    const suffix = ` (${e[2]})`;
    graph.addNode(id, {
      label: `${name}${suffix}`,
      labelPrefix: name,
      labelSuffix: suffix,
      fullLabel: `${name}${suffix}`,
      labelPos: "right" as EgoLabelPos,
      x: 0.82 + Math.sqrt(Math.max(0, 1 - 0.65 * t * t)) * 0.22,
      y: t * 1.25,
      size: 6 + (e[2] / maxW) * 8,
      color: "#C85A32",
    });
  });

  mutual.forEach((id, idx) => {
    if (placed.has(id)) return;
    placed.add(id);
    const nb = schoolById.get(id);
    const xPos = getMutualX(idx);
    const yPos = getMutualY(idx);
    const name = nb ? nb.n : id;
    const suffix = nb ? " (obousm.)" : "";
    graph.addNode(id, {
      label: `${name}${suffix}`,
      labelPrefix: name,
      labelSuffix: suffix,
      fullLabel: nb ? `${nb.n} (obousměrný tok)` : id,
      labelPos: (yPos > 0 ? "top" : "bottom") as EgoLabelPos,
      x: xPos,
      y: yPos,
      size: 9.5,
      color: "#D98E2B",
    });
  });

  for (const e of topIn) {
    if (graph.hasNode(e[0]) && !graph.hasEdge(e[0], school.id)) {
      graph.addEdge(e[0], school.id, {
        size: 1.4 + (e[2] / maxW) * 4.2,
        color: "rgba(43, 122, 120, 0.55)",
        type: "arrow",
      });
    }
  }
  for (const e of topOut) {
    if (graph.hasNode(e[1]) && !graph.hasEdge(school.id, e[1])) {
      graph.addEdge(school.id, e[1], {
        size: 1.4 + (e[2] / maxW) * 4.2,
        color: "rgba(200, 90, 50, 0.55)",
        type: "arrow",
      });
    }
  }

  const container = document.getElementById("sigma-container");
  if (container) {
    if (!sigmaInstance) {
      container.innerHTML = "";
      sigmaInstance = new Sigma(graph, container, {
        allowInvalidContainer: true,
        renderEdgeLabels: false,
        labelFont: "Inter, sans-serif",
        labelSize: 11,
        labelWeight: "500",
        labelDensity: 1,
        labelGridCellSize: 24,
        labelRenderedSizeThreshold: 0,
        stagePadding: container.clientWidth < 520 ? 64 : 84,
        defaultEdgeType: "arrow",
        defaultDrawNodeLabel: drawEgoNodeLabel,
        defaultDrawNodeHover: drawEgoNodeHover,
      });
      if (!sigmaBound) {
        sigmaBound = true;
        sigmaInstance.on("clickNode", ({ node }) => {
          if (node !== selectedSchoolId) {
            selectSchool(node);
          }
        });
      }
    } else {
      sigmaInstance.setGraph(graph);
      sigmaInstance.getCamera().setState({ x: 0.5, y: 0.5, ratio: 1 });
      sigmaInstance.refresh();
    }
  }
  hideGraphLoader();

  renderInspector(
    school,
    topIn,
    topOut,
    totalInCount,
    totalOutCount,
    currentField !== "ALL"
      ? { activeFieldCode: currentField, fieldBucket, v2FieldBucket }
      : undefined
  );
  renderSchoolTrajectory(school);
  tabRenderKeys.explorer = getTabStateKey("explorer");
}

interface FieldMinYoy {
  y2024: number | null;
  y2025: number | null;
  y2026: number | null;
  spread: number | null;
  hasAny: boolean;
  countYears: number;
}

function resolveFieldYearMin(
  fields: SchoolFieldTuple[] | undefined,
  code: string,
  forma?: string
): number | null {
  if (!fields || fields.length === 0) return null;
  let matches = forma ? fields.filter((t) => t[0] === code && t[1] === forma) : [];
  if (matches.length === 0) {
    matches = fields.filter((t) => t[0] === code);
  }
  const vals = matches.map((t) => t[8]).filter((v): v is number => isValidMetric(v));
  return vals.length > 0 ? Math.min(...vals) : null;
}

function getSchoolFieldMinByYear(
  s: SchoolRecord,
  code: string,
  forma?: string
): FieldMinYoy {
  const y2024 = resolveFieldYearMin(extendedEdges?.school_fields?.["2024"]?.[s.id], code, forma);
  const y2025 = resolveFieldYearMin(extendedEdges?.school_fields?.["2025"]?.[s.id], code, forma);
  const y2026 = resolveFieldYearMin(s.f, code, forma);
  const vals = [y2024, y2025, y2026].filter((v): v is number => isValidMetric(v));
  return {
    y2024,
    y2025,
    y2026,
    spread: vals.length >= 2 ? Math.max(...vals) - Math.min(...vals) : null,
    hasAny: vals.length > 0,
    countYears: vals.length,
  };
}

function renderFieldYoySpans(yoy: FieldMinYoy): string {
  const years: Array<{ yr: "2024" | "2025" | "2026"; val: number | null }> = [
    { yr: "2024", val: yoy.y2024 },
    { yr: "2025", val: yoy.y2025 },
    { yr: "2026", val: yoy.y2026 },
  ];
  return (
    years
      .map(({ yr, val }) => {
        const valStr = isValidMetric(val) ? fmtNum(val, 0) : "—";
        const cls = currentYear === yr ? "field-yoy-yr is-active-yr" : "field-yoy-yr";
        return `<span class="${cls}" data-tip="Min. JPZ přijatých ${yr}: ${esc(fmtJpzMin(val, 1))}" tabindex="0">${valStr}</span>`;
      })
      .join(`<span class="field-yoy-arrow">→</span>`) + " b."
  );
}

async function printCurrentSchoolProfile(
  s: SchoolRecord,
  btn: HTMLButtonElement | null
): Promise<void> {
  if (!appData || isPreparingPrint) return;
  const root = document.getElementById("print-report-root");
  if (!root) {
    window.print();
    return;
  }

  isPreparingPrint = true;
  const origText = btn?.textContent ?? "Profil školy (PDF / tisk)";
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Připravuji profil…";
  }

  try {
    const [reportMod, extEdges, v2Fields, , , sigmaImageUrl] = await Promise.all([
      loadSchoolReportMod(),
      ensureExtendedEdges(),
      ensureFieldEdgesForLayer("PRELIV_REALIZOVANY"),
      ensureR1ExtraEdges(),
      ensureGeoData().catch(() => false),
      captureSigmaDataUrl(sigmaInstance),
    ]);

    const html = reportMod.buildSchoolReportHtml({
      school: s,
      appData,
      schoolById,
      extendedEdges: extEdges,
      cityFlows,
      v2FieldEdges: v2Fields,
      activeField: currentField,
      currentLayer,
      currentYear,
      currentRound,
      activeInEdges: lastExplorerInEdges,
      activeOutEdges: lastExplorerOutEdges,
      sigmaImageUrl,
      shareUrl: window.location.href,
      getKkovName,
      getKkovMacro,
    });

    root.innerHTML = html;

    const imgs = Array.from(root.querySelectorAll<HTMLImageElement>("img"));
    await Promise.all(
      imgs.map((img) =>
        img.decode ? img.decode().catch(() => undefined) : Promise.resolve()
      )
    );
    await new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => resolve());
    });

    document.title = `Profil školy – ${s.n} (${s.id})`;
    document.body.classList.add("is-printing-school-report");

    if (btn) {
      btn.disabled = false;
      btn.textContent = origText;
    }
    isPreparingPrint = false;

    window.print();
  } catch {
    document.body.classList.remove("is-printing-school-report");
    root.innerHTML = "";
    syncDocumentTitle();
    if (btn) {
      btn.disabled = false;
      btn.textContent = origText;
    }
    isPreparingPrint = false;
    showToast("Nepodařilo se připravit profil školy k tisku.");
  }
}

interface EvaluatedSchoolIW {
  signals: Array<{
    title: string;
    status: "high" | "med" | "low" | "na";
    badge: string;
    detail: string;
    tip: string;
  }>;
  overallStatus: "high" | "med" | "low" | "na";
  overallBadge: string;
}

function evaluateSchoolIW(s: SchoolRecord): EvaluatedSchoolIW {
  // Live 3-Signal Early Warning (I&W) Scorecard (Chapter 4 thresholds)
  const iwSignals: EvaluatedSchoolIW["signals"] = [];
  const kdemoVal = s.kdemo ?? 0;
  const subCohortTag =
    s.n30 && typeof s.n9 === "number" && s.n9 > 0 && s.n9 < 30
      ? ` · Malý vzorek 9. r. (n₉ = ${fmtNum(s.n9, 0)})`
      : "";
  if (s.dep > 35 && s.nsi < -0.25 && kdemoVal < -8) {
    iwSignals.push({
      title: "1. Strukturální expozice",
      status: "high",
      badge: "Kritické riziko",
      detail: `P2+ ${fmtNum(s.dep, 1, " %")} (> 35 %), NSI ${fmtSigned(s.nsi, 2)}, kraj ${fmtSigned(kdemoVal, 1, " %")}${subCohortTag}`,
      tip: `${fmtNum(s.dep, 1, " %")} přijatých sem šlo až jako na náhradní (2.–5.) volbu a škola hlavně sbírá žáky odmítnuté jinde (NSI ${fmtSigned(s.nsi, 2)}). V kraji navíc do roku 2035 ubyde ${fmtNum(Math.abs(kdemoVal), 1, " %")} deváťáků, takže okolní školy pojmou více uchazečů samy a této škole hrozí výrazný propad zájmu${s.da35 !== null ? ` (projekce DA 2035: ${fmtSigned(s.da35, 1, " %")})` : ""}.`,
    });
  } else if (s.dep > 35 || (s.da35 !== null && s.da35 <= -10)) {
    const depHigh = s.dep > 35;
    const daLow = s.da35 !== null && s.da35 <= -10;
    const daDropAbs = fmtNum(Math.abs(s.da35 ?? 0), 1, " %");
    const medTip =
      depHigh && daLow
        ? `${fmtNum(s.dep, 1, " %")} přijatých tvoří uchazeči z 2.–5. volby a demografický model do roku 2035 pro tuto školu čeká pokles přijatých o ${daDropAbs}. Škola je citlivá na úbytek ročníků a měla by posilovat zájem na 1. prioritě.`
        : depHigh
          ? `${fmtNum(s.dep, 1, " %")} přijatých sem šlo až jako na náhradní (2.–5.) volbu${s.da35 !== null ? ` (projekce přijatých 2035: ${fmtSigned(s.da35, 1, " %")})` : ""}. Pokud okolní preferovanější školy uvolní kapacity, může tato škola snáz ztrácet část uchazečů.`
          : `Přestože většina žáků volí školu jako 1. prioritu (z 2.–5. volby jen ${fmtNum(s.dep, 1, " %")}), demografický model do roku 2035 u ní čeká pokles přijatých o ${daDropAbs} kvůli slábnoucím ročníkům v regionu.`;
    iwSignals.push({
      title: "1. Strukturální expozice",
      status: "med",
      badge: "Zvýšené riziko",
      detail: `P2+ ${fmtNum(s.dep, 1, " %")} · DA 2035: ${fmtSigned(s.da35, 1, " %")}${subCohortTag}`,
      tip: medTip,
    });
  } else {
    const depPart =
      s.dep <= 15
        ? `Jen ${fmtNum(s.dep, 1, " %")} přijatých přišlo z náhradních (2.–5.) voleb — naprostá většina uchazečů volí školu jako 1. prioritu.`
        : `Z náhradních (2.–5.) voleb přišlo ${fmtNum(s.dep, 1, " %")} přijatých (pod rizikovou hranicí 35 %), takže škola stojí převážně na vlastní 1. prioritě.`;
    const daPart =
      s.da35 !== null
        ? ` Projekce do roku 2035 u ní ukazuje ${s.da35 >= 0 ? `stabilitu (${fmtSigned(s.da35, 1, " %")})` : `jen mírnou změnu (${fmtSigned(s.da35, 1, " %")})`}.`
        : "";
    iwSignals.push({
      title: "1. Strukturální expozice",
      status: "low",
      badge: "Stabilní",
      detail: `P2+ ${fmtNum(s.dep, 1, " %")} · DA 2035: ${fmtSigned(s.da35, 1, " %")}${subCohortTag}`,
      tip: `${depPart}${daPart}`,
    });
  }

  const pt24 = resolveTrajectoryPoint(s, "2024");
  const pt25 = resolveTrajectoryPoint(s, "2025");
  const pt26 = resolveTrajectoryPoint(s, "2026");
  const refPt =
    pt24?.delta !== null && pt24?.delta !== undefined
      ? pt24
      : pt25?.delta !== null && pt25?.delta !== undefined
        ? pt25
        : null;
  const trendSpanLbl = refPt?.year === "2024" ? "24→26" : "25→26";
  if (refPt?.delta !== null && refPt?.delta !== undefined && pt26?.delta !== null && pt26?.delta !== undefined) {
    const kapChgPct =
      refPt.kap && refPt.kap > 0 && pt26.kap !== null
        ? ((pt26.kap - refPt.kap) / refPt.kap) * 100
        : 0;
    const wInRef = refPt.ri;
    const wIn26 = s.ri;
    if (Math.abs(kapChgPct) >= 25) {
      iwSignals.push({
        title: `2. Trend JPZ přelivu (${trendSpanLbl})`,
        status: "na",
        badge: "Změna portfolia",
        detail: `Kapacita ${fmtSigned(kapChgPct, 0, " %")} (${fmtNum(refPt.kap, 0)} → ${fmtNum(pt26.kap, 0)}) – sloučení / změna oborů`,
        tip: `Otevřená kapacita školy mezi lety ${refPt.year} a 2026 ${kapChgPct > 0 ? "vzrostla" : "klesla"} o ${fmtNum(Math.abs(kapChgPct), 0, " %")} (${fmtNum(refPt.kap, 0)} → ${fmtNum(pt26.kap, 0)} míst), typicky kvůli sloučení škol nebo změně oborů. Kvalitu přelitých uchazečů v čase proto nejde férově srovnat — nejde o varování.`,
      });
    } else if (wInRef < 10 || wIn26 < 10) {
      iwSignals.push({
        title: `2. Trend JPZ přelivu (${trendSpanLbl})`,
        status: "na",
        badge: "Malý vzorek",
        detail: `Příchozí přeliv pod prahem spolehlivosti (${refPt.year}: n = ${fmtNum(wInRef, 0)}, 2026: n = ${fmtNum(wIn26, 0)}; min. 10)`,
        tip: `Do školy přišlo přelivem v roce ${refPt.year} jen ${fmtNum(wInRef, 0)} a v roce 2026 jen ${fmtNum(wIn26, 0)} žáků. Při tak malém počtu by průměr JPZ zkreslili jednotlivci, takže trend kvality přelivu se u této školy nehodnotí (nejde o varování).`,
      });
    } else {
      const dDelta = +(pt26.delta - refPt.delta).toFixed(1);
      if (dDelta < -2.5) {
        iwSignals.push({
          title: `2. Trend JPZ přelivu (${trendSpanLbl})`,
          status: "high",
          badge: "Varování",
          detail: `${fmtSigned(dDelta, 1, " b.")} oproti mediánu roku (práh < −2,5 b.)`,
          tip: `Žáci, kteří sem přišli přelivem z jiných škol, si mezi lety ${refPt.year} a 2026 oproti celostátnímu mediánu pohoršili o ${fmtNum(Math.abs(dDelta), 1, " b.")} JPZ. Škola tak nabírá znatelně slabší přelitý ročník než dříve.`,
        });
      } else if (dDelta < -1.0) {
        iwSignals.push({
          title: `2. Trend JPZ přelivu (${trendSpanLbl})`,
          status: "med",
          badge: "Mírný pokles",
          detail: `${fmtSigned(dDelta, 1, " b.")} oproti mediánu roku`,
          tip: `Výsledky JPZ u žáků přelitých z jiných škol mezi lety ${refPt.year} a 2026 mírně klesly o ${fmtNum(Math.abs(dDelta), 1, " b.")} oproti celostátnímu mediánu. Zatím nejde o kritický propad, ale trend stojí za sledování.`,
        });
      } else {
        const noDropTip =
          dDelta >= 1.0
            ? `Žáci přicházející přelivem z jiných škol si mezi lety ${refPt.year} a 2026 oproti celostátnímu mediánu polepšili o ${fmtNum(dDelta, 1, " b.")} JPZ — škola si kvalitu příchozích uchazečů zlepšuje.`
            : `Výsledky JPZ u přelitých žáků se mezi lety ${refPt.year} a 2026 oproti celostátnímu mediánu prakticky nezměnily (${fmtSigned(dDelta, 1, " b.")}). Kvalita příchozích uchazečů zůstává stabilní.`;
        iwSignals.push({
          title: `2. Trend JPZ přelivu (${trendSpanLbl})`,
          status: "low",
          badge: "Bez propadu",
          detail: `${fmtSigned(dDelta, 1, " b.")} oproti mediánu roku`,
          tip: noDropTip,
        });
      }
    }
  } else {
    iwSignals.push({
      title: "2. Trend JPZ přelivu (24→26)",
      status: "na",
      badge: extendedEdges ? "Nehodnoceno" : "Načítám…",
      detail: extendedEdges ? "Chybí srovnatelné JPZ přelivu v předchozích letech" : "Čekám na data 2024–2025",
      tip: extendedEdges
        ? "Pro tuto školu nejsou v datech 2024–2025 srovnatelná data o JPZ přelitých uchazečů, proto meziroční trend kvality nelze vyhodnotit."
        : "Historická data přelivů za roky 2024–2025 se právě načítají — po dokončení se zobrazí vyhodnocení pro tuto školu.",
    });
  }

  const edges26V2 = appData?.edges["2026"]?.PRELIV_REALIZOVANY ?? [];
  const inEdges26 = getIndexedEdges(edges26V2).inBySchool.get(s.id) ?? [];
  const wInSum = inEdges26.reduce((acc, e) => acc + e[2], 0);
  if (wInSum >= 5) {
    const hhi = inEdges26.reduce((acc, e) => acc + (e[2] / wInSum) ** 2, 0);
    const cbWeight = inEdges26.reduce((acc, e) => {
      const src = schoolById.get(e[0]);
      return acc + (src && src.kk !== s.kk ? e[2] : 0);
    }, 0);
    const cbPct = (cbWeight / wInSum) * 100;
    const srcCount = inEdges26.length;
    const srcLbl =
      srcCount === 1
        ? "1 zdrojová škola"
        : srcCount <= 4
          ? `${srcCount} zdrojové školy`
          : `${srcCount} zdrojových škol`;
    const topInEdge = inEdges26.reduce<EdgeTuple | null>(
      (best, e) => (!best || e[2] > best[2] ? e : best),
      null
    );
    const topSrcSchool = topInEdge ? schoolById.get(topInEdge[0]) : undefined;
    const topSrcPct = topInEdge && wInSum > 0 ? (topInEdge[2] / wInSum) * 100 : 0;
    const topSrcInfo = topSrcSchool
      ? `${shortLabel(topSrcSchool.n, 38)} (${fmtNum(topSrcPct, 0, " %")})`
      : `${fmtNum(topSrcPct, 0, " %")}`;
    if (hhi > 0.4 || cbPct > 20) {
      const highTip =
        hhi > 0.4 && cbPct > 20
          ? `Škola silně závisí na úzkém okruhu škol (HHI = ${fmtNum(hhi, 2)}; ${srcLbl}, hlavní zdroj: ${topSrcInfo}) a ${fmtNum(cbPct, 1, " %")} přelivu přichází z jiných krajů. Změna kapacity u těchto škol ji může citelně zasáhnout.`
          : hhi > 0.4
            ? `Příchozí přeliv školy silně závisí na malém počtu zdrojových škol (HHI = ${fmtNum(hhi, 2)}; ${srcLbl}, nejvíce: ${topSrcInfo}). Pokud hlavní zdroj upraví kapacitu nebo poptávku, tato škola to rychle pocítí.`
            : `Přeliv sice přichází z více škol (${srcLbl}, HHI = ${fmtNum(hhi, 2)}), ale ${fmtNum(cbPct, 1, " %")} těchto žáků pochází z jiných krajů. Škola je tak citlivá na demografii a kapacity mimo vlastní kraj.`;
      iwSignals.push({
        title: "3. Koncentrace zdrojů (HHI)",
        status: "high",
        badge: "Koncentrované",
        detail: `HHI = ${fmtNum(hhi, 2)} · přeshraničně ${fmtNum(cbPct, 1, " %")}`,
        tip: highTip,
      });
    } else if (hhi > 0.25 || cbPct > 12) {
      const medTip =
        hhi > 0.25 && cbPct > 12
          ? `Příchozí přeliv má střední koncentraci (HHI = ${fmtNum(hhi, 2)}; ${srcLbl}, hlavní zdroj: ${topSrcInfo}) a ${fmtNum(cbPct, 1, " %")} žáků přichází z jiných krajů. Závislost zatím není kritická, ale vyplatí se ji sledovat.`
          : hhi > 0.25
            ? `Část příchozího přelivu se soustředí do několika hlavních škol (HHI = ${fmtNum(hhi, 2)}; ${srcLbl}, nejvíce: ${topSrcInfo}), zatím však pod varovnou hranicí silné závislosti.`
            : `Zdroje přelivu jsou rozložené (${srcLbl}, HHI = ${fmtNum(hhi, 2)}), ale ${fmtNum(cbPct, 1, " %")} žáků přichází z jiných krajů — škola má střední vazbu na dění za hranicí kraje.`;
      iwSignals.push({
        title: "3. Koncentrace zdrojů (HHI)",
        status: "med",
        badge: "Střední vazba",
        detail: `HHI = ${fmtNum(hhi, 2)} · přeshraničně ${fmtNum(cbPct, 1, " %")}`,
        tip: medTip,
      });
    } else {
      const divTip =
        cbPct < 0.05
          ? `Příchozí přeliv je rovnoměrně rozložený (${srcLbl}, HHI = ${fmtNum(hhi, 2)}; největší zdroj tvoří ${fmtNum(topSrcPct, 0, " %")}) a pochází výhradně z vlastního kraje. Výpadek jediné okolní školy tuto školu neohrozí.`
          : `Příchozí přeliv je dobře rozložený (${srcLbl}, HHI = ${fmtNum(hhi, 2)}; největší zdroj tvoří ${fmtNum(topSrcPct, 0, " %")}) a jen ${fmtNum(cbPct, 1, " %")} přichází z jiných krajů. Škola není závislá na jediném zdroji.`;
      iwSignals.push({
        title: "3. Koncentrace zdrojů (HHI)",
        status: "low",
        badge: "Diverzifikované",
        detail: `HHI = ${fmtNum(hhi, 2)} · přeshraničně ${fmtNum(cbPct, 1, " %")}`,
        tip: divTip,
      });
    }
  } else {
    const lowInTip =
      wInSum === 0
        ? "Do této školy v roce 2026 nepřišel žádný přeliv na hranách s alespoň 2 žáky. Škola stojí na vlastních 1. prioritách, takže riziko koncentrace zdrojů se jí netýká."
        : `Do této školy přišlo v roce 2026 přelivem (hrany ≥ 2 žáci) jen ${fmtNum(wInSum, 0)} ${wInSum === 1 ? "žák" : "žáci"} (pod prahem 5). Na přelivu z jiných škol tedy prakticky nezávisí a koncentraci zdrojů není třeba řešit.`;
    iwSignals.push({
      title: "3. Koncentrace zdrojů (HHI)",
      status: "na",
      badge: "Nízký přítok",
      detail: `Příchozí V2 nad prahem w ≥ 2 činí ${fmtNum(wInSum, 0)} žáků`,
      tip: lowInTip,
    });
  }

  const iwHighCount = iwSignals.filter((sig) => sig.status === "high").length;
  const iwMedCount = iwSignals.filter((sig) => sig.status === "med").length;
  const iwNaCount = iwSignals.filter((sig) => sig.status === "na").length;
  const iwOverallStatus: "high" | "med" | "low" | "na" =
    iwHighCount > 0
      ? "high"
      : iwMedCount > 0
        ? "med"
        : iwNaCount === iwSignals.length
          ? "na"
          : "low";
  const iwOverallBadge =
    iwHighCount > 0
      ? `${iwHighCount}/3 varování`
      : iwMedCount > 0
        ? `${iwMedCount}/3 zvýšené`
        : iwNaCount === iwSignals.length
          ? "Nehodnoceno"
          : "Stabilní (0/3)";
  return { signals: iwSignals, overallStatus: iwOverallStatus, overallBadge: iwOverallBadge };
}

function renderInspector(
  s: SchoolRecord,
  topIn: EdgeTuple[],
  topOut: EdgeTuple[],
  totalInCount: number,
  totalOutCount: number,
  fieldCtx?: {
    activeFieldCode?: string;
    fieldBucket?: FieldFlowBucket;
    v2FieldBucket?: FieldFlowBucket;
  }
): void {
  const panel = document.getElementById("school-inspector");
  if (!panel) return;
  const activeField =
    fieldCtx?.activeFieldCode && fieldCtx.activeFieldCode !== "ALL"
      ? fieldCtx.activeFieldCode
      : undefined;
  const fBucket = fieldCtx?.fieldBucket;
  const v2FBucket = fieldCtx?.v2FieldBucket ?? (currentLayer === "PRELIV_REALIZOVANY" ? fBucket : undefined);

  const yearLbl = currentYear === "ALL" ? "2024–2026" : currentYear;
  const periodLbl = formatPeriodLabel(currentYear, currentRound);
  const isDefaultRef = currentRound === "1" && currentYear === "2026";

  const periodStats = !isDefaultRef
    ? extendedEdges?.school_stats?.[currentRound]?.[currentYear]?.[s.id]
    : undefined;
  const baseR1Stats =
    currentYear !== "2026"
      ? extendedEdges?.school_stats?.["1"]?.[currentYear]?.[s.id]
      : undefined;

  let kapVal: number | null;
  let prijVal: number | null;
  let depVal: number | null;
  let nsiVal: number | null;
  let jpzInVal: number | null;
  let cjInVal: number | null;
  let maInVal: number | null;
  let activeFields: SchoolFieldTuple[];

  if (isDefaultRef) {
    kapVal = s.kap;
    prijVal = s.prij;
    depVal = s.dep;
    nsiVal = s.nsi;
    jpzInVal = s.jpz_i;
    cjInVal = s.cj_i ?? null;
    maInVal = s.ma_i ?? null;
    activeFields = s.f ?? [];
  } else {
    if (currentRound === "1") {
      kapVal = periodStats ? periodStats[0] : null;
      prijVal = periodStats ? periodStats[1] : null;
      depVal = periodStats ? periodStats[2] : null;
    } else {
      kapVal = currentYear === "2026" ? s.kap : baseR1Stats ? baseR1Stats[0] : null;
      prijVal = currentYear === "2026" ? s.prij : baseR1Stats ? baseR1Stats[1] : null;
      depVal = currentYear === "2026" ? s.dep : baseR1Stats ? baseR1Stats[2] : null;
    }
    nsiVal = periodStats ? periodStats[3] : null;
    jpzInVal = periodStats ? periodStats[4] : null;
    cjInVal = periodStats ? (periodStats[7] ?? null) : null;
    maInVal = periodStats ? (periodStats[8] ?? null) : null;
    activeFields =
      currentYear === "2026"
        ? s.f ?? []
        : extendedEdges?.school_fields?.[currentYear]?.[s.id] ?? [];
  }

  const archIdx = baseR1Stats?.[6] ?? null;
  let activeArch =
    currentYear === "2026"
      ? s.arch
      : archIdx !== null && archIdx >= 0 && archIdx < ARCH_ORDER.length
        ? ARCH_ORDER[archIdx]
        : s.arch;

  const activeMed =
    currentYear === "2026"
      ? appData?.meta.median_real_in_jpz
      : extendedEdges?.median_jpz_by_year?.[currentYear];

  let activeFieldName = "";
  let activeFieldFormsLabel = "";
  let fieldJpzAdm: number | null = null;
  let fieldCjAdm: number | null = null;
  let fieldMaAdm: number | null = null;
  let fieldJpzMin: number | null = null;
  let fieldYoySummary: FieldMinYoy | null = null;
  let fieldIntraIn = 0;
  let fieldIntraOut = 0;

  if (activeField) {
    activeFieldName = getKkovName(activeField);
    const matchingFieldRows = activeFields.filter((t) => t[0] === activeField);
    if (matchingFieldRows.length > 0) {
      kapVal = matchingFieldRows.reduce((acc, t) => acc + (t[3] ?? 0), 0);
      prijVal = matchingFieldRows.reduce((acc, t) => acc + (t[4] ?? 0), 0);

      let wJpz = 0;
      let sumJpz = 0;
      let wCj = 0;
      let sumCj = 0;
      let wMa = 0;
      let sumMa = 0;
      const minVals: number[] = [];
      const formsSet = new Set<string>();

      for (const [, forma, delka, , fPrij, jpz, cj, ma, jpzMin] of matchingFieldRows) {
        const w = Math.max(1, fPrij || 1);
        const fLbl = FORMA_LABELS[forma] ?? forma;
        formsSet.add(`${fLbl} · ${fmtNum(delka, 0)} r.`);
        if (jpz !== null && jpz !== undefined) {
          sumJpz += jpz * w;
          wJpz += w;
        }
        if (cj !== null && cj !== undefined) {
          sumCj += cj * w;
          wCj += w;
        }
        if (ma !== null && ma !== undefined) {
          sumMa += ma * w;
          wMa += w;
        }
        if (isValidMetric(jpzMin)) {
          minVals.push(jpzMin);
        }
      }
      activeFieldFormsLabel = [...formsSet].join(", ");
      fieldJpzAdm = wJpz > 0 ? sumJpz / wJpz : null;
      fieldCjAdm = wCj > 0 ? sumCj / wCj : null;
      fieldMaAdm = wMa > 0 ? sumMa / wMa : null;
      fieldJpzMin = minVals.length > 0 ? Math.min(...minVals) : null;
    } else {
      kapVal = null;
      prijVal = null;
    }
    fieldYoySummary = getSchoolFieldMinByYear(s, activeField);

    const v2In = v2FBucket?.i ?? [];
    const v2Out = v2FBucket?.o ?? [];
    const fInTot = v2FBucket?.s ? v2FBucket.s[1] : v2In.reduce((acc, x) => acc + x[1], 0);
    const fOutTot = v2FBucket?.s ? v2FBucket.s[3] : v2Out.reduce((acc, x) => acc + x[1], 0);

    nsiVal =
      v2FBucket || currentLayer === "PRELIV_REALIZOVANY"
        ? fInTot + fOutTot > 0
          ? (fOutTot - fInTot) / (fOutTot + fInTot)
          : 0
        : null;

    const jpzSrcRows = v2In.length > 0 ? v2In : (fBucket?.i ?? []);
    let iwJ = 0;
    let isJ = 0;
    let iwC = 0;
    let isC = 0;
    let iwM = 0;
    let isM = 0;
    for (const [, w, j, c, m] of jpzSrcRows) {
      if (j !== null && j !== undefined) {
        isJ += j * w;
        iwJ += w;
      }
      if (c !== null && c !== undefined) {
        isC += c * w;
        iwC += w;
      }
      if (m !== null && m !== undefined) {
        isM += m * w;
        iwM += w;
      }
    }
    jpzInVal = iwJ > 0 ? isJ / iwJ : null;
    cjInVal = iwC > 0 ? isC / iwC : null;
    maInVal = iwM > 0 ? isM / iwM : null;

    fieldIntraIn = (v2FBucket?.ii ?? []).reduce((acc, x) => acc + x[1], 0);
    fieldIntraOut = (v2FBucket?.io ?? []).reduce((acc, x) => acc + x[1], 0);

    const medThreshold = activeMed ?? 44.73;
    const estDep = prijVal && prijVal > 0 ? fInTot / prijVal : 0;
    if (fInTot + fOutTot < 5 && estDep < 0.25) {
      activeArch = "Stabilní lokální jádro";
    } else if (nsiVal !== null && nsiVal >= 0.25) {
      activeArch = "Gravitační tahoun";
    } else if (nsiVal !== null && nsiVal <= -0.25) {
      activeArch =
        jpzInVal !== null && jpzInVal >= medThreshold ? "Elitní sběrač přelivu" : "Záchranná síť";
    } else {
      activeArch = "Smíšený / přestupní uzel";
    }
  }

  const archTagClass =
    activeArch === "Gravitační tahoun" || activeArch === "Elitní sběrač přelivu"
      ? "tag-teal"
      : activeArch === "Záchranná síť"
      ? "tag-terra"
      : "tag-amber";

  const daClass = s.da35 !== null && s.da35 <= -8 ? "neg" : s.da35 !== null && s.da35 >= 0 ? "pos" : "";
  const nsiClass = nsiVal !== null && nsiVal > 0.25 ? "pos" : nsiVal !== null && nsiVal < -0.25 ? "neg" : "";

  const { signals: iwSignals, overallStatus: iwOverallStatus, overallBadge: iwOverallBadge } =
    evaluateSchoolIW(s);

  const iwCardHtml = `
    <details class="inspector-section iw-section" data-section="iw"${inspectorOpenState.iw ? " open" : ""}>
      <summary class="inspector-summary">
        <span class="inspector-summary-left">
          <span>Semafor včasného varování (I&amp;W)${activeField ? ` <span class="kpi-scope-tag">celá škola</span>` : ""}</span>
          ${tipIcon("Tři prahové signály včasného varování CI (za celou školu REDIZO): (1) P2+ > 35 % při NSI < −0,25 a poklesu kraje > 8 %; (2) pokles příchozího JPZ oproti mediánu o více než 2,5 b. při n ≥ 10 a bez strukturálního sloučení (|Δkapacita| < 25 %); (3) koncentrace příchozích zdrojů HHI > 0,40 nebo přeshraniční podíl > 20 %.", "Vysvětlení semaforu I&W")}
        </span>
        <span class="iw-badge is-${iwOverallStatus}">${esc(iwOverallBadge)}</span>
      </summary>
      <div class="inspector-section-body iw-section-body">
        <div class="iw-rows">
          ${iwSignals
            .map(
              (sig) => `
            <div class="iw-row">
              <div class="iw-row-top">
                <span class="iw-title-wrap">
                  <span class="iw-title">${esc(sig.title)}</span>
                  ${tipIcon(sig.tip, `Co znamená ${sig.title} pro tuto školu`)}
                </span>
                <span class="iw-badge is-${sig.status}" data-tip="${esc(sig.tip)}" tabindex="0">${esc(sig.badge)}</span>
              </div>
              <div class="iw-detail">${esc(sig.detail)}</div>
            </div>
          `
            )
            .join("")}
        </div>
      </div>
    </details>
  `;

  const rivalsHtml =
    s.sim.length > 0
      ? s.sim
          .map(([rid, score]) => {
            const r = schoolById.get(rid);
            if (!r) return "";
            return `
              <button class="rival-btn" data-jump="${esc(rid)}">
                <span>
                  <span class="rival-name">${esc(r.n)}</span>
                  <span class="rival-meta">${esc(r.ob)} · ${esc(r.z)} · ${esc(r.sec)}</span>
                </span>
                <span class="rival-score">J = ${fmtNum(score, 2)}</span>
              </button>
            `;
          })
          .join("")
      : `<p class="section-desc">Nedostatečná data pro GDS Node Similarity.</p>`;

  const renderFlowRows = (items: EdgeTuple[], isIncoming: boolean): string => {
    if (items.length === 0) {
      return `<tr><td colspan="3" style="color:var(--ink-muted)">Žádné hrany nad prahem pro vybranou vrstvu a rok.</td></tr>`;
    }
    return items
      .slice(0, 6)
      .map((e) => {
        const peerId = isIncoming ? e[0] : e[1];
        const peer = schoolById.get(peerId);
        const peerName = peer ? formatSchoolLabel(peer) : peerId;
        return `
          <tr>
            <td><button class="flow-link" data-jump="${esc(peerId)}">${esc(peerName)}</button></td>
            <td class="num" style="text-align:right;font-variant-numeric:tabular-nums"><strong>${fmtNum(e[2], 0)}</strong></td>
            <td class="num" style="text-align:right;font-variant-numeric:tabular-nums;color:var(--ink-muted)">${renderJpzBadge(e[3], e[4], e[5], 1)}</td>
          </tr>
        `;
      })
      .join("");
  };

  const warningHtml = !s.n30
    ? `<p class="sample-warning">Etický práh (n &lt; 30): škola přijala v 1. kole 2026 pouze ${fmtNum(s.prij, 0)} uchazečů; síťové ukazatele a stres-test interpretujte obezřetně.</p>`
    : typeof s.n9 === "number" && s.n9 > 0 && s.n9 < 30
      ? `<p class="sample-warning">Etický práh sub-kohorty (n₉ &lt; 30): 9. ročník má jen ${fmtNum(s.n9, 0)} přijatých; demografický DA stres-test pro 4leté obory interpretujte obezřetně.</p>`
      : "";

  const canFilterFields = activeFields.length >= 2;
  const hasAnyJpzField = activeFields.some((f) => isValidMetric(f[5]) || isValidMetric(f[8]));
  const showFieldDa35 = currentYear === "2026";
  const fieldsHtml =
    activeFields.length > 0
      ? `
        <div class="fields-table-wrap">
          <table class="fields-mini-table">
            <thead>
              <tr>
                <th>Obor (KKOV)</th>
                <th class="num">Přij. /<br />kap.</th>
                <th class="num">Prům.<br />JPZ (b.)</th>
                <th class="num">
                  Min. JPZ<br />přijatých ${tipIcon(JPZ_MIN_TOOLTIP, "Vysvětlení minimálního JPZ přijatých")}
                </th>
                ${showFieldDa35 ? `<th class="num" title="Simulovaná změna počtu přijatých v tomto 9. r. školoboru do roku 2035 (DA stres-test)">DA<br />2035</th>` : ""}
              </tr>
            </thead>
            <tbody>
              ${activeFields
                .map(([code, forma, delka, kap, prij, jpz, cj, ma, jpzMin, prihl, p1, neprijKap, da35Field]) => {
                  const catItem = kkovByCode.get(code);
                  const fname = getKkovName(code);
                  const formLbl = FORMA_LABELS[forma] ?? forma;
                  const isRowActive = activeField === code;
                  const yoy = getSchoolFieldMinByYear(s, code, forma);
                  const codeBadge = catItem
                    ? `<button type="button" class="kkov-filter-btn" data-filter-kkov="${esc(code)}" title="Filtrovat tento obor v Mapě pozic škol">${esc(code)}</button>`
                    : `<span class="kkov-legacy-badge" title="Obor se v 1. kole 2026 již neotevíral">${esc(code)}</span>`;
                  const nameCell = canFilterFields
                    ? `<button type="button" class="field-filter-link" data-select-field="${esc(code)}" title="${isRowActive ? "Kliknutím zrušíte filtr oboru" : "Kliknutím vyfiltrujete přeliv pouze pro tento obor"}">${esc(fname)}</button>`
                    : esc(fname);
                  const minTipParts: string[] = [];
                  if (yoy.hasAny) {
                    minTipParts.push(
                      `2024: ${fmtJpzMin(yoy.y2024, 1)} · 2025: ${fmtJpzMin(yoy.y2025, 1)} · 2026: ${fmtJpzMin(yoy.y2026, 1)}`
                    );
                  }
                  if (isValidMetric(jpzMin) && isValidMetric(jpz)) {
                    minTipParts.push(`Rozestup od průměru oboru: ${fmtSigned(jpzMin - jpz, 1, " b.")}`);
                  }
                  const minCell = isValidMetric(jpzMin)
                    ? minTipParts.length > 0
                      ? `<span class="jpz-hover field-min-val" data-tip="${esc(minTipParts.join(" · "))}" tabindex="0">${fmtJpzMin(jpzMin, 1)}</span>`
                      : `<span class="field-min-val">${fmtJpzMin(jpzMin, 1)}</span>`
                    : "—";
                  const capTipParts: string[] = [];
                  if (typeof prihl === "number") capTipParts.push(`Přihlášky celkem: ${fmtNum(prihl, 0)}`);
                  if (typeof p1 === "number") capTipParts.push(`1. priorita: ${fmtNum(p1, 0)}`);
                  if (typeof neprijKap === "number") {
                    capTipParts.push(`Nepřijatí pro kapacitu: ${fmtNum(neprijKap, 0)}`);
                  }
                  const capTitle = capTipParts.length > 0 ? ` data-tip="${esc(capTipParts.join(" · "))}" tabindex="0"` : "";
                  const da35Cell = showFieldDa35
                    ? typeof da35Field === "number"
                      ? `<td class="num"><span class="${da35Field <= -10 ? "neg" : da35Field <= -5 ? "warn-amber" : da35Field >= 0 ? "pos" : ""}">${fmtSigned(da35Field, 1, " %")}</span></td>`
                      : `<td class="num" style="color:var(--ink-muted)">—</td>`
                    : "";
                  return `
                    <tr${isRowActive ? ` class="is-field-active"` : ""}>
                      <td>
                        <div class="field-name-line">${nameCell}</div>
                        <div class="field-meta-line">
                          ${codeBadge}
                          <span class="field-form-badge">${esc(formLbl)} · ${fmtNum(delka, 0)} r.</span>
                        </div>
                      </td>
                      <td class="num"><span${capTitle}><strong>${fmtNum(prij, 0)}</strong> / ${fmtNum(kap, 0)}</span></td>
                      <td class="num">${renderJpzBadge(jpz, cj, ma, 1)}</td>
                      <td class="num">${minCell}</td>
                      ${da35Cell}
                    </tr>
                  `;
                })
                .join("")}
            </tbody>
          </table>
        </div>
        ${
          hasAnyJpzField
            ? `<p class="fields-jpz-note">${esc(JPZ_MIN_TOOLTIP)}</p>`
            : `<p class="fields-jpz-note">U oborů bez povinné JPZ (např. učební obory H/E nebo konzervatoře) se průměrné i minimální skóre JPZ zobrazuje jako <strong>—</strong>.</p>`
        }
      `
      : !isDefaultRef && !extendedEdges && !extendedEdgesFailed
        ? `<p class="section-desc">Načítání oborů pro ${esc(yearLbl)}…</p>`
        : `<p class="section-desc">Škola v 1. kole ${esc(yearLbl)} neotevírala obory.</p>`;

  const archTip = ARCHETYPE_TIPS[activeArch] ?? "";
  const archTipFull =
    archTip && activeMed !== undefined && (currentYear !== "2026" || Boolean(activeField))
      ? `${archTip} (Za ${yearLbl} · 1. kolo; medián příchozího JPZ = ${fmtNum(activeMed, 1, " b.")}.)`
      : archTip;
  const activeSectorLabel = activeField ? (getKkovMacro(activeField) ?? s.sec) : s.sec;
  const activeFieldBannerHtml = activeField
    ? `
      <div class="active-field-banner">
        <div class="active-field-banner-main">
          <strong>Aktivní filtr oboru: ${esc(activeField)} · ${esc(activeFieldName)}</strong>
          ${activeFieldFormsLabel ? `<span>${esc(activeFieldFormsLabel)} · ${esc(activeSectorLabel)}</span>` : ""}
        </div>
        <button type="button" id="insp-clear-field" class="active-field-clear">Celá škola ×</button>
      </div>
    `
    : "";
  const scopeParts: string[] = [];
  if (activeField) {
    scopeParts.push(
      `Karta je přepočtena pro obor <strong>${esc(activeField)}</strong> (kapacita, JPZ, oborové NSI V2 a vnitroškolní přesuny). Položky označené <em>celá škola</em> platí souhrnně za celé REDIZO.`
    );
  }
  if (currentRound === "2") {
    scopeParts.push(
      `Ve 2. kole se přepínají síť, toky, NSI a JPZ přelivu; kapacity, P2+, archetyp a obory odpovídají 1. kolu období <strong>${esc(yearLbl)}</strong>.`
    );
  }
  const scopeNoteHtml =
    scopeParts.length > 0 ? `<p class="inspector-scope-note">${scopeParts.join(" ")}</p>` : "";
  const r1Suffix = currentRound === "2" ? " · 1. k." : "";
  const capacityStr =
    prijVal !== null && kapVal !== null
      ? `${fmtNum(prijVal, 0)} / ${fmtNum(kapVal, 0)}`
      : "—";

  const kpiCardsHtml = activeField
    ? `
      <div class="kpi-item">
        <div class="kpi-label">Přijatí / kapacita oboru (${esc(yearLbl)}${r1Suffix})</div>
        <div class="kpi-val">${capacityStr}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">Oborové NSI V2 (${esc(periodLbl)})</span>${tipIcon("Čistý přelivový index Vrstvy 2 pouze pro zvolený obor KKOV této školy v daném období.", "Vysvětlení oborového NSI")}</div>
        <div class="kpi-val ${nsiClass}">${nsiVal !== null ? fmtSigned(nsiVal, 2) : "—"}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">Průměr JPZ přijatých oboru (${esc(yearLbl)}${r1Suffix})</span>${tipIcon("Průměrný bodový výsledek JPZ (0–100 b.) uchazečů přijatých přímo do vybraného oboru školy.", "Vysvětlení JPZ přijatých oboru")}</div>
        <div class="kpi-val">${renderJpzBadge(fieldJpzAdm, fieldCjAdm, fieldMaAdm, 1)}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">Min. JPZ přijatých oboru (${esc(yearLbl)}${r1Suffix})</span>${tipIcon(JPZ_MIN_TOOLTIP, "Vysvětlení minimálního JPZ přijatých oboru")}</div>
        <div class="kpi-val">${fmtJpzMin(fieldJpzMin, 1)}</div>
        ${
          fieldYoySummary && fieldYoySummary.countYears >= 2
            ? `<div class="kpi-sub">24→25→26: ${renderFieldYoySpans(fieldYoySummary)}</div>`
            : ""
        }
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">JPZ příchozího přelivu oboru (${esc(periodLbl)})</span>${tipIcon("Průměrné JPZ uchazečů přelitých do zvoleného oboru z jiných škol (V2 příchozí přeliv).", "Vysvětlení JPZ přelivu oboru")}</div>
        <div class="kpi-val">${renderJpzBadge(jpzInVal, cjInVal, maInVal, 1)}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">Vnitroškolní přeliv oboru (${esc(periodLbl)})</span>${tipIcon("Přesuny uchazečů mezi zvoleným oborem a ostatními obory téže školy (stejné REDIZO) v rámci V2.", "Vysvětlení vnitroškolního přelivu oboru")}</div>
        <div class="kpi-val">+${fmtNum(fieldIntraIn, 0)} / −${fmtNum(fieldIntraOut, 0)}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">Závislost na P2+ <span class="kpi-scope-tag">celá škola</span></span>${tipIcon("Podíl přijatých z 2.+ priorit souhrnně za celou školu (REDIZO) v 1. kole zvoleného roku.", "Vysvětlení závislosti P2+")}</div>
        <div class="kpi-val">${depVal !== null ? fmtNum(depVal, 1, " %") : "—"}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">DA stres-test 2035 / 2040 <span class="kpi-scope-tag">9. r.</span></span>${tipIcon("Simulace Deferred Acceptance (2035 / 2040) je počítána pro 9. ročník na úrovni celého REDIZO.", "Vysvětlení DA stres-testu")}</div>
        <div class="kpi-val ${daClass}">${fmtSigned(s.da35, 1, " %")} / ${fmtSigned(s.da40 ?? null, 1, " %")}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">SpringRank / Trofická úr. <span class="kpi-scope-tag">celá škola</span></span>${tipIcon("Celostátní hierarchická pozice školy v síti V2 (2026) na úrovni REDIZO.", "Vysvětlení SpringRank")}</div>
        <div class="kpi-val">${s.sr !== null ? fmtSigned(s.sr, 2) : "—"} / ${s.tl !== null ? fmtNum(s.tl, 2) : "—"}</div>
      </div>
    `
    : `
      <div class="kpi-item">
        <div class="kpi-label">Přijatí / kapacita (${esc(yearLbl)}${r1Suffix})</div>
        <div class="kpi-val">${capacityStr}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">Index přelivu NSI (${esc(periodLbl)})</span>${tipIcon("Index čistého přelivu (NSI, rozsah −1 až +1): kladné hodnoty označují čistého exportéra (převis poptávky pouští žáky dál), záporné čistého příjemce přelivu z jiných škol.", "Vysvětlení NSI")}</div>
        <div class="kpi-val ${nsiClass}">${nsiVal !== null ? fmtSigned(nsiVal, 2) : "—"}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">Závislost na P2+ (${esc(yearLbl)}${r1Suffix})</span>${tipIcon("Podíl přijatých uchazečů v 1. kole zvoleného období, kteří neměli tuto školu na 1. prioritě (přijati na 2. až 5. volbu).", "Vysvětlení závislosti na P2+")}</div>
        <div class="kpi-val">${depVal !== null ? fmtNum(depVal, 1, " %") : "—"}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">JPZ příchozího přelivu (${esc(periodLbl)})</span>${tipIcon("Průměrný bodový výsledek JPZ (0–100 b., tj. 50 b. ČJ + 50 b. MA) uchazečů, kteří přišli kapacitním přelivem z vyšších priorit. Po najetí na hodnotu se ukáže rozpad ČJ a MA.", "Vysvětlení JPZ příchozího přelivu")}</div>
        <div class="kpi-val">${renderJpzBadge(jpzInVal, cjInVal, maInVal, 1)}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">SpringRank / Trofická úr. (2026)</span>${tipIcon("Svislá pozice školy v celostátní hierarchii přelivů Vrstvy 2 (referenční rok 2026). Vyšší hodnoty označují prestižnější školy nad svými konkurenty.", "Vysvětlení SpringRank a trofické úrovně")}</div>
        <div class="kpi-val">${s.sr !== null ? fmtSigned(s.sr, 2) : "—"} / ${s.tl !== null ? fmtNum(s.tl, 2) : "—"}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">Interní retence portfolia (2026)</span>${tipIcon("Podíl (a počet) uchazečů odmítnutých na preferovaném oboru školy v 1. kole 2026, které si tatáž škola (stejné REDIZO) udržela přijetím na jiný vlastní obor.", "Vysvětlení interní retence")}</div>
        <div class="kpi-val">${fmtNum(s.iret, 1, " %")} (${fmtNum(s.iprel, 0)})</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">DA stres-test 2035 / 2040${typeof s.n9 === "number" && s.n9 > 0 && s.n9 < 30 ? ` <span class="kpi-scope-tag">n₉ &lt; 30</span>` : ""}</span>${tipIcon("Simulovaná procentní změna počtu přijatých v 9. ročníku v letech 2035 a 2040 oproti roku 2026 při zachování dnešních kapacit (Deferred Acceptance nad projekcí ČSÚ).", "Vysvětlení DA stres-testu")}</div>
        <div class="kpi-val ${daClass}">${fmtSigned(s.da35, 1, " %")} / ${fmtSigned(s.da40 ?? null, 1, " %")}</div>
      </div>
      <div class="kpi-item">
        <div class="kpi-label"><span class="kpi-label-text">Demografie kraje 2035 / 2040</span>${tipIcon("Očekávaná procentní změna velikosti kohorty 15letých v kraji do let 2035 a 2040 podle projekce ČSÚ 130052-24.", "Vysvětlení krajské demografie")}</div>
        <div class="kpi-val">${fmtSigned(s.kdemo, 1, " %")} / ${fmtSigned(s.kdemo40 ?? null, 1, " %")}</div>
      </div>
    `;

  panel.innerHTML = `
    <h2 class="inspector-title">${esc(s.n)}</h2>
    <p class="inspector-sub">REDIZO ${esc(s.id)}${s.u ? ` · ${esc(s.u)}, ` : " · "}${esc(s.ob)} (ORP ${esc(s.orp)}) · ${esc(s.kn)}</p>
    <div class="badge-row">
      <span class="tag-pill ${archTagClass}"${archTipFull ? ` data-tip="${esc(archTipFull)}" tabindex="0"` : ""}>${esc(activeArch)}</span>
      <span class="tag-pill">${esc(s.z)}</span>
      <span class="tag-pill">${esc(activeSectorLabel)}</span>
      <span class="tag-pill" data-tip="Funkční spádová komunita škol odvozená algoritmem Leiden v Neo4j GDS z preferenčních vazeb uchazečů (v ČR celkem 13 komunit)." tabindex="0">Leiden #${s.comm >= 0 ? s.comm : "—"}</span>
    </div>
    ${activeFieldBannerHtml}
    <div class="inspector-actions-bar">
      <button type="button" class="btn-secondary btn-xs" id="insp-add-compare">+ Porovnat školu</button>
      <button type="button" class="btn-secondary btn-xs" id="insp-print-profile" title="Vytisknout nebo uložit kompletní analytický profil školy do PDF">Profil školy (PDF / tisk)</button>
    </div>
    ${warningHtml}

    <div class="kpi-grid">
      ${kpiCardsHtml}
    </div>

    ${scopeNoteHtml}

    ${iwCardHtml}

    <details class="inspector-section" data-section="fields"${inspectorOpenState.fields ? " open" : ""}>
      <summary class="inspector-summary">
        <span class="inspector-summary-left">
          <span>Nabízené obory (${esc(yearLbl)} · 1. kolo)</span>
          ${tipIcon("Otevřené obory školy v 1. kole zvoleného období. Kliknutím na modrý kód KKOV přepnete Mapu pozic škol na všechny školy s tímto oborem.", "Vysvětlení tabulky oborů")}
        </span>
        <span class="inspector-count-pill">${fmtNum(activeFields.length, 0)}</span>
      </summary>
      <div class="inspector-section-body">
        ${fieldsHtml}
      </div>
    </details>

    <details class="inspector-section" data-section="flows"${inspectorOpenState.flows ? " open" : ""}>
      <summary class="inspector-summary">
        <span class="inspector-summary-left">
          <span>Toky (${esc(periodLbl)}${activeField ? ` · ${esc(activeField)}` : ""})</span>
        </span>
        <span class="inspector-flow-counts" title="Celkový počet příchozích a odchozích hran pro vybraný pohled">
          <span class="flow-count-in">${fmtNum(totalInCount, 0)} příchozí</span>
          <span class="flow-count-sep">·</span>
          <span class="flow-count-out">${fmtNum(totalOutCount, 0)} odchozí</span>
        </span>
      </summary>
      <div class="inspector-section-body">
        <div class="inspector-flow-sub">Nejsilnější příchozí toky (odkud uchazeči přicházejí)</div>
        <table class="flow-mini-table">
          <thead>
            <tr>
              <th>Škola</th>
              <th class="num">Uchazečů</th>
              <th class="num" title="Průměrné JPZ přesunutých uchazečů (ČJ + MA ze 100 b.)">Prům. JPZ</th>
            </tr>
          </thead>
          <tbody>${renderFlowRows(topIn, true)}</tbody>
        </table>
        <div class="inspector-flow-sub">Nejsilnější odchozí toky (kam uchazeči přetékají)</div>
        <table class="flow-mini-table">
          <thead>
            <tr>
              <th>Škola</th>
              <th class="num">Uchazečů</th>
              <th class="num" title="Průměrné JPZ přesunutých uchazečů (ČJ + MA ze 100 b.)">Prům. JPZ</th>
            </tr>
          </thead>
          <tbody>${renderFlowRows(topOut, false)}</tbody>
        </table>
        ${
          activeField && currentLayer === "PRELIV_REALIZOVANY" && ((fBucket?.ii?.length ?? 0) > 0 || (fBucket?.io?.length ?? 0) > 0)
            ? `
              <div class="intra-flow-box">
                <div class="intra-flow-title">Vnitropodniková retence v rámci školy (${esc(activeField)})</div>
                ${
                  fBucket?.ii && fBucket.ii.length > 0
                    ? fBucket.ii
                        .slice(0, 4)
                        .map(([okkov, w, j, c, m]) => `<div class="intra-flow-row"><span>Z oboru <button type="button" class="field-filter-link" data-select-field="${esc(okkov)}">${esc(okkov)} · ${esc(shortLabel(getKkovName(okkov), 24))}</button></span><span><strong>+${fmtNum(w, 0)}</strong> · ${renderJpzBadge(j, c, m, 1)}</span></div>`)
                        .join("")
                    : ""
                }
                ${
                  fBucket?.io && fBucket.io.length > 0
                    ? fBucket.io
                        .slice(0, 4)
                        .map(([okkov, w, j, c, m]) => `<div class="intra-flow-row"><span>Na obor <button type="button" class="field-filter-link" data-select-field="${esc(okkov)}">${esc(okkov)} · ${esc(shortLabel(getKkovName(okkov), 24))}</button></span><span><strong>${fmtNum(w, 0)}</strong> · ${renderJpzBadge(j, c, m, 1)}</span></div>`)
                        .join("")
                    : ""
                }
              </div>
            `
            : ""
        }
      </div>
    </details>

    <details class="inspector-section" data-section="curve"${inspectorOpenState.curve ? " open" : ""}>
      <summary class="inspector-summary">
        <span class="inspector-summary-left">
          <span>Demografický výhled školy (2026–2040)</span>
          ${tipIcon("Simulovaná změna počtu přijatých žáků konkrétní školy podle modelu Deferred Acceptance nad populační projekcí ČSÚ (báze 2026 = 0 %).", "Vysvětlení demografické křivky školy")}
        </span>
        <span class="inspector-count-pill">${fmtSigned(s.da35, 1, " %")} / ${fmtSigned(s.da40 ?? null, 1, " %")}</span>
      </summary>
      <div class="inspector-section-body">
        <div class="inspector-curve-head">
          <span class="fg-muted">Relativní změna přijatých (2026 = 0 %)</span>
          <button type="button" class="btn-export-png" id="btn-export-insp-curve-png">Stáhnout PNG</button>
        </div>
        <div id="inspector-curve-chart" class="inspector-curve-chart"></div>
      </div>
    </details>

    <details class="inspector-section" data-section="rivals"${inspectorOpenState.rivals ? " open" : ""}>
      <summary class="inspector-summary">
        <span class="inspector-summary-left">
          <span>Top 3 skrytí konkurenti (GDS Node Similarity)</span>
          ${tipIcon("Školy s nejvyšší Jaccardovou podobností J (0 až 1) podle sdílených zdrojů a cílů přelivu uchazečů – často napříč různými zřizovateli.", "Vysvětlení skrytých konkurentů")}
        </span>
        <span class="inspector-count-pill">${fmtNum(s.sim.length, 0)}</span>
      </summary>
      <div class="inspector-section-body">
        <div class="rival-list">${rivalsHtml}</div>
      </div>
    </details>
  `;

  renderInspectorCurveChart(s);

  panel.querySelector("#insp-clear-field")?.addEventListener("click", () => {
    currentField = "ALL";
    syncControlsFromState();
    renderExplorer();
    syncUrl("push");
  });
  panel.querySelector("#insp-add-compare")?.addEventListener("click", () => {
    addSchoolToCompare(s.id);
  });
  panel.querySelector("#insp-print-profile")?.addEventListener("click", () => {
    const btn = panel.querySelector<HTMLButtonElement>("#insp-print-profile");
    void printCurrentSchoolProfile(s, btn);
  });
  panel.querySelector("#btn-export-insp-curve-png")?.addEventListener("click", () => {
    exportEChartsPng(inspectorCurveChart, {
      filename: `demografie-${s.id}-2026-2040.png`,
      title: `Demografický výhled školy: ${s.n}`,
      subtitle: `${s.kn} · ${s.z} · DA 2035: ${fmtSigned(s.da35, 1, " %")} · DA 2040: ${fmtSigned(s.da40 ?? null, 1, " %")}`,
    });
  });

  panel.querySelectorAll<HTMLDetailsElement>(".inspector-section[data-section]").forEach((det) => {
    det.addEventListener("toggle", () => {
      const key = det.dataset.section as keyof typeof inspectorOpenState | undefined;
      if (key && key in inspectorOpenState) {
        inspectorOpenState[key] = det.open;
      }
    });
  });

  panel.querySelectorAll<HTMLButtonElement>("[data-jump]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.jump;
      if (target) selectSchool(target);
    });
  });

  panel.querySelectorAll<HTMLButtonElement>("[data-filter-kkov]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = btn.dataset.filterKkov;
      if (!code) return;
      mapYear = currentYear;
      mapRegion = "ALL";
      mapFounder = "ALL";
      mapArch = "ALL";
      mapSector = getKkovMacro(code) ?? "ALL";
      mapKkov = code;
      syncControlsFromState();
      selectTab("map", "push");
    });
  });

  panel.querySelectorAll<HTMLButtonElement>("[data-select-field]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = btn.dataset.selectField;
      if (!code) return;
      currentField = code === currentField ? "ALL" : code;
      syncControlsFromState();
      renderExplorer();
      syncUrl("push");
    });
  });
}

function renderInspectorCurveChart(s: SchoolRecord): void {
  if (inspectorCurveChart) {
    inspectorCurveChart.dispose();
    inspectorCurveChart = null;
  }
  const curveEl = document.getElementById("inspector-curve-chart");
  const curveKeys = ["2026", "2028", "2030", "2032", "2035", "2037", "2040"];
  const curveVals = curveKeys.map((yr) => s.curve?.[yr] ?? null);
  if (!curveEl || !curveVals.some((v) => v !== null)) return;

  const ec = echartsMod;
  if (!ec) {
    void loadEcharts().then(() => {
      if (currentTab === "explorer" && selectedSchoolId === s.id) {
        renderInspectorCurveChart(s);
      }
    });
    return;
  }

  const numericVals = curveVals.filter((v): v is number => v !== null);
  const minVal = Math.min(0, ...numericVals);
  const maxVal = Math.max(0, ...numericVals);
  const yMin = Math.min(-10, Math.floor(minVal / 5) * 5 - 5);
  const yMax = Math.max(2, Math.ceil(maxVal / 5) * 5);

  inspectorCurveChart = ec.init(curveEl);
  inspectorCurveChart.setOption({
    tooltip: {
      trigger: "axis",
      valueFormatter: (val: unknown) =>
        typeof val === "number" ? fmtSigned(val, 1, " %") : "—",
    },
    grid: { left: 50, right: 16, top: 14, bottom: 26 },
    xAxis: {
      type: "category",
      data: curveKeys,
      axisLabel: { color: "#475569", fontSize: 11 },
    },
    yAxis: {
      type: "value",
      min: yMin,
      max: yMax,
      axisLabel: {
        color: "#475569",
        fontSize: 11,
        formatter: (val: number) => fmtSigned(val, 0, " %"),
      },
      splitLine: { lineStyle: { color: "#E2E8F0", type: "dashed" } },
    },
    series: [
      {
        name: shortLabel(s.n, 28),
        type: "line",
        smooth: 0.25,
        symbolSize: 7,
        lineStyle: { width: 2.5, color: (s.da35 ?? 0) < -10 ? "#C85A32" : "#0F4C5C" },
        itemStyle: { color: (s.da35 ?? 0) < -10 ? "#C85A32" : "#0F4C5C" },
        areaStyle: {
          color: (s.da35 ?? 0) < -10 ? "rgba(200, 90, 50, 0.14)" : "rgba(15, 76, 92, 0.12)",
        },
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { type: "dashed", color: "#94A3B8", width: 1 },
          label: { show: false },
          data: [{ yAxis: 0 }],
        },
        data: curveVals,
      },
    ],
  });
}

function renderRegionsAndSectors(): void {
  if (!appData) return;
  const ec = echartsMod;
  if (!ec) {
    void loadEcharts().then(() => {
      if (currentTab === "regions") renderRegionsAndSectors();
    });
    return;
  }

  const periodLbl = formatPeriodLabel(flowsYear, flowsRound);
  const sankeyTitleEl = document.getElementById("sankey-title");
  if (sankeyTitleEl) {
    sankeyTitleEl.textContent = `Mezioborový Sankey diagram realizovaného přelivu (${periodLbl}, Top 22 toků, Vrstva 2)`;
  }
  const balTitleEl = document.getElementById("regions-balance-title");
  if (balTitleEl) {
    balTitleEl.textContent = `Čistá mezikrajská bilance všech 14 krajů (${periodLbl})`;
  }
  const corrTitleEl = document.getElementById("corridors-title");
  if (corrTitleEl) {
    corrTitleEl.textContent = `Nejsilnější mezikrajské koridory (${periodLbl}, Vrstva 2)`;
  }

  // 1. KKOV Sankey diagram (use distinct src/dst node prefixes to keep DAG strictly acyclic)
  const sankeyEl = document.getElementById("chart-sankey");
  if (sankeyEl) {
    if (!sankeyChart) sankeyChart = ec.init(sankeyEl);
    const flows = (
      appData.kkov_flows_ext?.[flowsRound]?.[flowsYear] ??
      appData.kkov_flows[flowsYear] ??
      []
    ).slice(0, 22);
    const nodeSet = new Set<string>();
    const links = flows.map((f) => {
      const sName = `${f.s} (zdroj)`;
      const tName = `${f.t} (cíl)`;
      nodeSet.add(sName);
      nodeSet.add(tName);
      return {
        source: sName,
        target: tName,
        value: f.w,
        jpz: f.j,
        cj: f.c ?? null,
        ma: f.m ?? null,
      };
    });
    const nodes = [...nodeSet].map((name) => ({
      name,
      itemStyle: {
        color: name.endsWith("(zdroj)") ? "#0F4C5C" : "#C85A32",
      },
    }));
    sankeyChart.setOption(
      {
        tooltip: {
          trigger: "item",
          formatter: (p: { dataType?: string; data?: { source?: string; target?: string; value?: number; jpz?: number | null; cj?: number | null; ma?: number | null }; name?: string }) => {
            if (p.dataType === "edge" && p.data) {
              const s = (p.data.source ?? "").replace(" (zdroj)", "");
              const t = (p.data.target ?? "").replace(" (cíl)", "");
              const splitLine = jpzBreakdownHtml(p.data.cj, p.data.ma);
              const jpzStr = p.data.jpz ? `<br/>Průměrné JPZ: <strong>${fmtNum(p.data.jpz, 1, " b.")}</strong>${splitLine}` : "";
              return `<strong>${esc(s)} → ${esc(t)}</strong><br/>Přelití uchazeči: <strong>${fmtNum(p.data.value, 0)}</strong>${jpzStr}`;
            }
            return `<strong>${esc((p.name ?? "").replace(/ \((zdroj|cíl)\)$/, ""))}</strong>`;
          },
        },
        graphic:
          links.length === 0
            ? [
                {
                  type: "text" as const,
                  left: "center",
                  top: "middle",
                  style: {
                    text: "Žádné mezioborové přelivy pro vybrané období.",
                    fill: "#52606D",
                    fontSize: 13,
                  },
                },
              ]
            : [],
        series: [
          {
            type: "sankey",
            left: 16,
            right: window.innerWidth <= 640 ? 112 : 185,
            top: 12,
            bottom: 12,
            nodeWidth: 14,
            nodeGap: 10,
            draggable: false,
            emphasis: { focus: "adjacency" },
            label: {
              fontSize: window.innerWidth <= 640 ? 10 : 11.5,
              color: "#141B24",
              formatter: (p: { name: string }) => {
                const clean = p.name.replace(/ \((zdroj|cíl)\)$/, "");
                return window.innerWidth <= 640 && clean.length > 18
                  ? `${clean.slice(0, 17).trimEnd()}…`
                  : clean;
              },
            },
            lineStyle: { color: "gradient", curveness: 0.45, opacity: 0.36 },
            data: nodes,
            links,
          },
        ],
      },
      true
    );
    sankeyChart.resize();
  }

  // 2. Regions diverging net balance for active (flowsRound, flowsYear)
  const balEl = document.getElementById("chart-regions-balance");
  if (balEl) {
    if (!regionsBalanceChart) regionsBalanceChart = ec.init(balEl);
    const v1ByKraj = new Map(appData.kraje.map((r) => [r.kraj_kod, r.l1_podil_mezikraj_pct]));
    const extRows = appData.kraj_balance_ext?.[flowsRound]?.[flowsYear];
    const sorted = extRows
      ? [...extRows]
          .map((r) => ({
            kraj_kod: r.k,
            kraj_nazev: KRAJ_NAMES[r.k] ?? r.k,
            bal: r.bal,
            exp: r.exp,
            imp: r.imp,
            l1Pct: flowsRound === "1" && flowsYear === "2026" ? (v1ByKraj.get(r.k) ?? null) : null,
          }))
          .sort((a, b) => a.bal - b.bal)
      : [...appData.kraje]
          .map((r) => ({
            kraj_kod: r.kraj_kod,
            kraj_nazev: r.kraj_nazev,
            bal: r.l2_cista_bilance,
            exp: r.l2_mezikrajsky_export,
            imp: r.l2_mezikrajsky_import,
            l1Pct: r.l1_podil_mezikraj_pct as number | null,
          }))
          .sort((a, b) => a.bal - b.bal);

    regionsBalanceChart.setOption({
      grid: { left: 126, right: 32, top: 10, bottom: 32 },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        formatter: (params: { dataIndex: number }[]) => {
          const r = sorted[params[0].dataIndex];
          const l1Line =
            r.l1Pct !== null
              ? `<br/>Přeshraniční podíl V1: ${fmtNum(r.l1Pct, 1, " %")}`
              : "";
          return `<strong>${esc(r.kraj_nazev)}</strong> (${esc(periodLbl)})<br/>Čistá bilance V2: <strong>${fmtSigned(r.bal, 0)}</strong><br/>Export: ${fmtNum(r.exp, 0)} · Import: ${fmtNum(r.imp, 0)}${l1Line}`;
        },
      },
      xAxis: {
        type: "value",
        axisLabel: { color: "#52606D", fontSize: 11 },
        splitLine: { lineStyle: { color: "#E4E8EE", type: "dashed" } },
      },
      yAxis: {
        type: "category",
        data: sorted.map((r) => r.kraj_nazev),
        axisLabel: { color: "#141B24", fontSize: 11.5 },
        axisTick: { show: false },
      },
      series: [
        {
          type: "bar",
          data: sorted.map((r) => ({
            value: r.bal,
            itemStyle: { color: r.bal < 0 ? "#0F4C5C" : "#C85A32" },
          })),
          barMaxWidth: 16,
        },
      ],
    });
    regionsBalanceChart.resize();
  }

  // 3. Corridors table for selected (flowsRound, flowsYear)
  const tbody = document.querySelector("#corridors-table tbody");
  if (tbody) {
    const corr = (
      appData.kraj_flows_ext?.[flowsRound]?.[flowsYear] ??
      appData.kraj_flows[flowsYear] ??
      []
    ).slice(0, 18);
    tbody.innerHTML =
      corr.length > 0
        ? corr
            .map(
              (c) => `
                <tr>
                  <td>${esc(KRAJ_NAMES[c.s] ?? c.s)}</td>
                  <td>${esc(KRAJ_NAMES[c.t] ?? c.t)}</td>
                  <td class="num"><strong>${fmtNum(c.w, 0)}</strong></td>
                  <td class="num">${renderJpzBadge(c.j, c.c, c.m, 1)}</td>
                </tr>
              `
            )
            .join("")
        : `<tr><td colspan="4" style="color:var(--ink-muted)">Žádné mezikrajské koridory pro vybrané období.</td></tr>`;
  }

  // 4. Phase 3B: Regional Trophic Coherence & Gravity Excess Lift
  const adv = appData.advanced;
  if (adv) {
    const tNote = document.getElementById("trophic-summary-note");
    if (tNote) {
      tNote.textContent = `ČR Vrstva 2: koherence ${fmtNum(adv.hierarchy.l2_trophic_coherence, 3)} (F₀ = ${fmtNum(adv.hierarchy.l2_trophic_f0, 3)}) oproti Vrstvě 1 (${fmtNum(adv.hierarchy.l1_trophic_coherence, 3)}) — 4,4× vyšší hierarchičnost po kapacitním omezení.`;
    }
    const tBody = document.querySelector("#trophic-table tbody");
    if (tBody) {
      tBody.innerHTML = adv.hierarchy.regional_trophic
        .map(
          (r) => `
            <tr>
              <td>${esc(r.kraj_nazev)}</td>
              <td class="num"><strong>${fmtNum(r.trophic_coherence, 3)}</strong></td>
              <td class="num">${fmtNum(r.trophic_f0, 3)}</td>
              <td class="num">${fmtNum(r.reciprocity_pct, 1, " %")}</td>
            </tr>
          `
        )
        .join("");
    }

    const gNote = document.getElementById("gravity-summary-note");
    if (gNote) {
      const gm = adv.gravity_null_model;
      const samePsc = gm.share_same_psc_pct ?? gm.share_same_municipality_pct ?? 20.1;
      const pairsTxt = gm.n_pairs_full_matrix ? `${fmtNum(gm.n_pairs_full_matrix, 0)} párů` : `${fmtNum(gm.n_edges, 0)} hran`;
      const feTxt = typeof gm.ppml_fe_beta_ln_dist1 === "number" ? ` · FE β_dist = ${fmtNum(gm.ppml_fe_beta_ln_dist1, 3)}` : "";
      gNote.textContent = `PPML gravitační model (${pairsTxt}, pseudo-R² = corr(w, μ̂)² = ${fmtNum(gm.r2, 3)}, β_dist = ${fmtNum(gm.beta_ln_dist1, 3)}${feTxt}): průměrná PSČ vzdálenost ${fmtNum(gm.weighted_mean_dist_km, 1)} km (medián ${fmtNum(gm.weighted_median_dist_km, 1)} km), ${fmtNum(samePsc, 1)} % ve stejném PSČ. Extrémní lift také odhaluje skrytá odloučená pracoviště evidovaná pod jediným sídlem.`;
    }
    const gBody = document.querySelector("#gravity-lift-table tbody");
    if (gBody) {
      gBody.innerHTML = adv.top_15_excess_lift
        .map(
          (r) => {
            const krajLbl = r.src_kraj === r.dst_kraj ? r.src_kraj : `${r.src_kraj} → ${r.dst_kraj}`;
            const badgeHtml = r.branch_note
              ? `<div class="lift-branch-note" title="${esc(r.branch_note)}">${esc(r.branch_note)}</div>`
              : "";
            return `
              <tr>
                <td>
                  <button class="flow-link" data-jump-tab="${esc(r.src_redizo)}">${esc(shortLabel(r.src_nazev, 24))}</button>
                  → <button class="flow-link" data-jump-tab="${esc(r.dst_redizo)}">${esc(shortLabel(r.dst_nazev, 24))}</button>
                  ${badgeHtml}
                </td>
                <td class="lift-kraj-cell">${esc(krajLbl)}</td>
                <td class="num">${fmtNum(r.weight, 0)}</td>
                <td class="num"><strong>${fmtNum(r.excess_lift, 1)}×</strong></td>
                <td class="num">${fmtNum(r.dist_km, 1)}</td>
              </tr>
            `;
          }
        )
        .join("");
      gBody.querySelectorAll<HTMLButtonElement>("[data-jump-tab]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const sid = btn.dataset.jumpTab;
          if (sid) {
            selectSchool(sid, { switchToExplorer: true, historyMode: "push" });
          }
        });
      });
    }
  }

  // 5. Multi-year field trends (jpz_min_med, jpz_min_lo–hi, 2024–2026)
  renderFieldsTrends();
  tabRenderKeys.regions = getTabStateKey("regions");
}

function renderFieldsTrends(): void {
  const ft = appData?.fields_trends;
  if (!ft) return;

  const summaryEl = document.getElementById("fields-trends-summary");
  if (summaryEl) {
    const t24 = ft.total["2024"];
    const t25 = ft.total["2025"];
    const t26 = ft.total["2026"];
    summaryEl.innerHTML = `
      <div class="ft-kpi-box">
        <span class="ft-kpi-lbl">ČR medián min. JPZ (2024 → 2025 → 2026)</span>
        <strong class="ft-kpi-val">${fmtJpzMin(t24.jpz_min_med, 1)} → ${fmtJpzMin(t25.jpz_min_med, 1)} → ${fmtJpzMin(t26.jpz_min_med, 1)}</strong>
      </div>
      <div class="ft-kpi-box">
        <span class="ft-kpi-lbl">Celostátní rozpětí min. JPZ (1. kolo)</span>
        <strong class="ft-kpi-val">${fmtJpzRange(t26.jpz_min_lo, t26.jpz_min_hi, 1)}</strong>
        <span class="ft-kpi-sub">2024: ${fmtJpzRange(t24.jpz_min_lo, t24.jpz_min_hi, 0)} · 2025: ${fmtJpzRange(t25.jpz_min_lo, t25.jpz_min_hi, 0)}</span>
      </div>
      <div class="ft-kpi-box">
        <span class="ft-kpi-lbl">ČR průměr JPZ přijatých (2024 → 2026)</span>
        <strong class="ft-kpi-val">${fmtJpzMin(t24.jpz_avg, 1)} → ${fmtJpzMin(t25.jpz_avg, 1)} → ${fmtJpzMin(t26.jpz_avg, 1)}</strong>
      </div>
      <div class="ft-kpi-box">
        <span class="ft-kpi-lbl">Přijatí / kapacita (1. kolo 2026)</span>
        <strong class="ft-kpi-val">${fmtNum(t26.prij, 0)} / ${fmtNum(t26.kap, 0)}</strong>
        <span class="ft-kpi-sub">Naplněné třídy: ${fmtNum(t26.plne, 0)} z ${fmtNum(t26.trid, 0)}</span>
      </div>
    `;
  }

  const chartEl = document.getElementById("chart-fields-trends-jpz");
  if (chartEl) {
    const ec = echartsMod;
    if (!ec) {
      void loadEcharts().then(() => {
        if (currentTab === "regions") renderFieldsTrends();
      });
    } else {
      if (!fieldsTrendsChart) fieldsTrendsChart = ec.init(chartEl);
    const jpzMacros = [...ft.macros]
      .filter(
        (m) =>
          isValidMetric(m.y["2026"].jpz_min_med) ||
          isValidMetric(m.y["2025"].jpz_min_med) ||
          isValidMetric(m.y["2024"].jpz_min_med)
      )
      .sort((a, b) => (a.y["2026"].jpz_min_med ?? -1) - (b.y["2026"].jpz_min_med ?? -1));

    const isMobile = window.innerWidth <= 640;
    const names = jpzMacros.map((m) => shortLabel(m.n, isMobile ? 16 : 32));
    const rangeData = jpzMacros.map((m, idx) => [
      idx,
      m.y["2026"].jpz_min_lo ?? 0,
      m.y["2026"].jpz_min_hi ?? 0,
    ]);
    const med24Data = jpzMacros.map((m, idx) => [m.y["2024"].jpz_min_med, idx]);
    const med25Data = jpzMacros.map((m, idx) => [m.y["2025"].jpz_min_med, idx]);
    const med26Data = jpzMacros.map((m, idx) => [m.y["2026"].jpz_min_med, idx]);
    const avg26Data = jpzMacros.map((m, idx) => [m.y["2026"].jpz_avg, idx]);

    fieldsTrendsChart.setOption(
      {
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          confine: true,
          extraCssText: "white-space: normal; max-width: 280px;",
          formatter: (params: unknown) => {
            const arr = Array.isArray(params) ? params : [params];
            const first = arr[0] as { dataIndex?: number } | undefined;
            const idx = first?.dataIndex ?? -1;
            const row = jpzMacros[idx];
            if (!row) return "";
            const y24 = row.y["2024"];
            const y25 = row.y["2025"];
            const y26 = row.y["2026"];
            return [
              `<strong>${esc(row.n)}</strong>`,
              `2026: medián min. <strong>${fmtJpzMin(y26.jpz_min_med, 1)}</strong> (rozpětí ${fmtJpzRange(y26.jpz_min_lo, y26.jpz_min_hi, 1)}) · prům. ${fmtJpzMin(y26.jpz_avg, 1)}`,
              `2025: medián min. <strong>${fmtJpzMin(y25.jpz_min_med, 1)}</strong> (rozpětí ${fmtJpzRange(y25.jpz_min_lo, y25.jpz_min_hi, 1)}) · prům. ${fmtJpzMin(y25.jpz_avg, 1)}`,
              `2024: medián min. <strong>${fmtJpzMin(y24.jpz_min_med, 1)}</strong> (rozpětí ${fmtJpzRange(y24.jpz_min_lo, y24.jpz_min_hi, 1)}) · prům. ${fmtJpzMin(y24.jpz_avg, 1)}`,
              `Škol 2026: ${fmtNum(y26.skol, 0)} · Přijatí / kap.: ${fmtNum(y26.prij, 0)} / ${fmtNum(y26.kap, 0)}`,
            ].join("<br/>");
          },
        },
        legend: {
          top: 0,
          itemGap: isMobile ? 8 : 14,
          textStyle: { fontSize: isMobile ? 10.5 : 11.5, color: "#334155" },
        },
        grid: {
          left: isMobile ? 114 : 210,
          right: isMobile ? 12 : 22,
          top: isMobile ? 76 : 40,
          bottom: 34,
        },
        xAxis: {
          type: "value",
          min: 0,
          max: 100,
          interval: 20,
          name: "JPZ (0–100 b.)",
          nameLocation: "middle",
          nameGap: 22,
          nameTextStyle: { color: "#52606D", fontSize: 11 },
          axisLabel: { color: "#52606D", fontSize: isMobile ? 10 : 11, formatter: "{value} b." },
          splitLine: { lineStyle: { color: "#E4E8EE", type: "dashed" } },
        },
        yAxis: {
          type: "category",
          data: names,
          axisLabel: { color: "#141B24", fontSize: isMobile ? 10 : 11 },
          axisTick: { show: false },
          axisLine: { lineStyle: { color: "#CBD5E1" } },
        },
        series: [
          {
            name: "Rozpětí min. 2026 (lo–hi)",
            type: "custom",
            itemStyle: {
              color: "rgba(148, 163, 184, 0.45)",
              borderColor: "#94A3B8",
              borderWidth: 1,
            },
            renderItem: (_params: unknown, api: { value: (dim: number) => number; coord: (pt: [number, number]) => [number, number] }) => {
              const catIdx = api.value(0);
              const lo = api.value(1);
              const hi = api.value(2);
              const row = jpzMacros[catIdx];
              if (!row || !isValidMetric(row.y["2026"].jpz_min_lo) || !isValidMetric(row.y["2026"].jpz_min_hi)) {
                return null;
              }
              const start = api.coord([lo, catIdx]);
              const end = api.coord([hi, catIdx]);
              const h = 7;
              return {
                type: "rect",
                shape: {
                  x: Math.min(start[0], end[0]),
                  y: start[1] - h / 2,
                  width: Math.max(2, Math.abs(end[0] - start[0])),
                  height: h,
                  r: 3.5,
                },
                style: {
                  fill: "rgba(148, 163, 184, 0.35)",
                  stroke: "#94A3B8",
                  lineWidth: 0.75,
                },
              };
            },
            data: rangeData,
            z: 2,
          },
          {
            name: "Medián min. 2024",
            type: "scatter",
            symbol: "diamond",
            symbolSize: 8,
            itemStyle: { color: "#64748B" },
            data: med24Data,
            z: 4,
          },
          {
            name: "Medián min. 2025",
            type: "scatter",
            symbol: "triangle",
            symbolSize: 8,
            itemStyle: { color: "#D98E2B" },
            data: med25Data,
            z: 5,
          },
          {
            name: "Medián min. 2026",
            type: "scatter",
            symbol: "circle",
            symbolSize: 10,
            itemStyle: { color: "#0F4C5C", borderColor: "#FFFFFF", borderWidth: 1.5 },
            data: med26Data,
            z: 6,
          },
          {
            name: "Průměr JPZ 2026",
            type: "scatter",
            symbol: "circle",
            symbolSize: 7,
            itemStyle: { color: "#FFFFFF", borderColor: "#C85A32", borderWidth: 2 },
            data: avg26Data,
            z: 5,
          },
        ],
      },
      true
    );
    fieldsTrendsChart.resize();
    }
  }

  renderFieldsTrendsTable();
}

function renderFieldsTrendsTable(): void {
  const ft = appData?.fields_trends;
  const tbody = document.querySelector("#fields-trends-table tbody");
  if (!ft || !tbody) return;

  const sourceRows = ftScope === "macros" ? ft.macros : ft.kkovs;
  const qNorm = stripDiacritics(ftQuery.trim());

  const filtered = sourceRows.filter((r) => {
    const hasJpz =
      isValidMetric(r.y["2026"].jpz_min_med) ||
      isValidMetric(r.y["2025"].jpz_min_med) ||
      isValidMetric(r.y["2024"].jpz_min_med) ||
      isValidMetric(r.y["2026"].jpz_avg);
    if (ftMat === "JPZ" && !hasJpz) return false;
    if (ftMat === "NO_JPZ" && hasJpz) return false;
    if (qNorm.length > 0 && !stripDiacritics(`${r.id} ${r.n} ${r.m}`).includes(qNorm)) {
      return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    const a26 = a.y["2026"];
    const b26 = b.y["2026"];
    const a25 = a.y["2025"];
    const b25 = b.y["2025"];
    if (ftSort === "min_med") {
      const av = a26.jpz_min_med ?? -Infinity;
      const bv = b26.jpz_min_med ?? -Infinity;
      return bv - av || b26.kap - a26.kap;
    }
    if (ftSort === "jpz_avg") {
      const av = a26.jpz_avg ?? -Infinity;
      const bv = b26.jpz_avg ?? -Infinity;
      return bv - av || b26.kap - a26.kap;
    }
    if (ftSort === "jump_25_26") {
      const aj =
        isValidMetric(a26.jpz_min_med) && isValidMetric(a25.jpz_min_med)
          ? a26.jpz_min_med - a25.jpz_min_med
          : -Infinity;
      const bj =
        isValidMetric(b26.jpz_min_med) && isValidMetric(b25.jpz_min_med)
          ? b26.jpz_min_med - b25.jpz_min_med
          : -Infinity;
      return bj - aj || b26.kap - a26.kap;
    }
    if (ftSort === "da35") {
      const av = a.da35 ?? Infinity;
      const bv = b.da35 ?? Infinity;
      return av - bv || b26.kap - a26.kap;
    }
    return b26.kap - a26.kap;
  });

  const shown = filtered;
  if (shown.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" style="color:var(--ink-muted)">Vybranému filtru neodpovídá žádný obor.</td></tr>`;
    return;
  }

  const rowsHtml = shown
    .map((r) => {
      const y24 = r.y["2024"];
      const y25 = r.y["2025"];
      const y26 = r.y["2026"];
      const hasJpz =
        isValidMetric(y26.jpz_min_med) ||
        isValidMetric(y25.jpz_min_med) ||
        isValidMetric(y24.jpz_min_med);
      const d25_26 =
        isValidMetric(y26.jpz_min_med) && isValidMetric(y25.jpz_min_med)
          ? y26.jpz_min_med - y25.jpz_min_med
          : null;
      const deltaBadge =
        d25_26 !== null && Math.abs(d25_26) >= 0.1
          ? `<span class="${d25_26 > 0 ? "ft-delta-pos" : "ft-delta-neg"}">${fmtSigned(d25_26, 1)}</span>`
          : "";
      const subRanges: string[] = [];
      if (isValidMetric(y24.jpz_min_lo) && isValidMetric(y24.jpz_min_hi)) {
        subRanges.push(`24: ${fmtNum(y24.jpz_min_lo, 0)}–${fmtNum(y24.jpz_min_hi, 0)}`);
      }
      if (isValidMetric(y25.jpz_min_lo) && isValidMetric(y25.jpz_min_hi)) {
        subRanges.push(`25: ${fmtNum(y25.jpz_min_lo, 0)}–${fmtNum(y25.jpz_min_hi, 0)}`);
      }
      const noJpzBadge = !hasJpz ? ` <span class="ft-no-jpz-badge">bez JPZ</span>` : "";
      const titleHtml =
        ftScope === "macros"
          ? `<button type="button" class="flow-link" data-ft-map-sector="${esc(r.id)}">${esc(r.n)}</button>${noJpzBadge}`
          : `<div><strong>${esc(r.n)}</strong>${noJpzBadge}</div><div class="ft-range-sub"><button type="button" class="kkov-filter-btn" data-ft-map-kkov="${esc(r.id)}" title="Filtrovat obor v Mapě pozic">${esc(r.id)}</button> · ${esc(r.m)}</div>`;
      const daCls = r.da35 !== null && r.da35 <= -8 ? "text-coral" : "";
      return `
        <tr>
          <td>${titleHtml}</td>
          <td class="num">${fmtNum(y26.skol, 0)} · ${fmtNum(y26.kap, 0)}</td>
          <td class="num">${fmtJpzMin(y26.jpz_avg, 1)}</td>
          <td class="num">${fmtJpzMin(y24.jpz_min_med, 1)}</td>
          <td class="num">${fmtJpzMin(y25.jpz_min_med, 1)}</td>
          <td class="num"><strong>${fmtJpzMin(y26.jpz_min_med, 1)}</strong>${deltaBadge}</td>
          <td class="num">
            <div>${fmtJpzRange(y26.jpz_min_lo, y26.jpz_min_hi, 1)}</div>
            ${subRanges.length > 0 ? `<div class="ft-range-sub">${esc(subRanges.join(" · "))}</div>` : ""}
          </td>
          <td class="num ${daCls}">${r.da35 !== null ? fmtSigned(r.da35, 1, " %") : "—"}</td>
        </tr>
      `;
    })
    .join("");

  tbody.innerHTML = rowsHtml;

  tbody.querySelectorAll<HTMLButtonElement>("[data-ft-map-sector]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sec = btn.dataset.ftMapSector;
      if (!sec) return;
      mapYear = "2026";
      mapRegion = "ALL";
      mapFounder = "ALL";
      mapArch = "ALL";
      mapSector = validSectors.has(sec) ? sec : "ALL";
      mapKkov = "ALL";
      syncControlsFromState();
      selectTab("map", "push");
    });
  });

  tbody.querySelectorAll<HTMLButtonElement>("[data-ft-map-kkov]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = btn.dataset.ftMapKkov;
      if (!code) return;
      mapYear = "2026";
      mapRegion = "ALL";
      mapFounder = "ALL";
      mapArch = "ALL";
      mapSector = getKkovMacro(code) ?? "ALL";
      mapKkov = code;
      syncControlsFromState();
      selectTab("map", "push");
    });
  });
}

const GEO_CAPITALS = new Set([
  "Praha",
  "Brno",
  "Ostrava",
  "Plzeň",
  "Liberec",
  "Olomouc",
  "České Budějovice",
  "Hradec Králové",
  "Pardubice",
  "Ústí nad Labem",
  "Zlín",
  "Jihlava",
  "Karlovy Vary",
  "Kladno",
]);

interface CityAggStats {
  outSum: number[];
  inSum: number[];
  outCnt: number[];
  inCnt: number[];
  intra: number[];
  nsi: number[];
  avgJpzOut: (number | null)[];
  avgCjOut: (number | null)[];
  avgMaOut: (number | null)[];
  avgJpzIn: (number | null)[];
  avgCjIn: (number | null)[];
  avgMaIn: (number | null)[];
  outByCity: CityEdgeTuple[][];
  inByCity: CityEdgeTuple[][];
  totalInterWeight: number;
  totalIntraWeight: number;
}

function buildCityStats(cities: CityMetaTuple[], bucket: CityFlowsBucket | undefined): CityAggStats {
  const n = cities.length;
  const outSum = new Array<number>(n).fill(0);
  const inSum = new Array<number>(n).fill(0);
  const outCnt = new Array<number>(n).fill(0);
  const inCnt = new Array<number>(n).fill(0);
  const intra = new Array<number>(n).fill(0);
  const outJw = new Array<number>(n).fill(0);
  const outJn = new Array<number>(n).fill(0);
  const outCw = new Array<number>(n).fill(0);
  const outMw = new Array<number>(n).fill(0);
  const outCn = new Array<number>(n).fill(0);
  const inJw = new Array<number>(n).fill(0);
  const inJn = new Array<number>(n).fill(0);
  const inCw = new Array<number>(n).fill(0);
  const inMw = new Array<number>(n).fill(0);
  const inCn = new Array<number>(n).fill(0);
  const outByCity: CityEdgeTuple[][] = Array.from({ length: n }, () => []);
  const inByCity: CityEdgeTuple[][] = Array.from({ length: n }, () => []);

  let totalInterWeight = 0;
  let totalIntraWeight = 0;

  if (bucket) {
    for (const [idxStr, val] of Object.entries(bucket.intra)) {
      const idx = Number(idxStr);
      if (idx >= 0 && idx < n) {
        intra[idx] = val;
        totalIntraWeight += val;
      }
    }
    for (const e of bucket.e) {
      const [s, d, w, j, c, m] = e;
      if (s < 0 || s >= n || d < 0 || d >= n) continue;
      totalInterWeight += w;
      outSum[s] += w;
      outCnt[s] += 1;
      inSum[d] += w;
      inCnt[d] += 1;
      outByCity[s].push(e);
      inByCity[d].push(e);
      if (j !== null && j !== undefined) {
        outJw[s] += j * w;
        outJn[s] += w;
        inJw[d] += j * w;
        inJn[d] += w;
      }
      if (c !== null && c !== undefined && m !== null && m !== undefined) {
        outCw[s] += c * w;
        outMw[s] += m * w;
        outCn[s] += w;
        inCw[d] += c * w;
        inMw[d] += m * w;
        inCn[d] += w;
      }
    }
  }

  for (let i = 0; i < n; i++) {
    outByCity[i].sort((a, b) => b[2] - a[2]);
    inByCity[i].sort((a, b) => b[2] - a[2]);
  }

  const nsi = new Array<number>(n).fill(0);
  const avgJpzOut = new Array<number | null>(n).fill(null);
  const avgCjOut = new Array<number | null>(n).fill(null);
  const avgMaOut = new Array<number | null>(n).fill(null);
  const avgJpzIn = new Array<number | null>(n).fill(null);
  const avgCjIn = new Array<number | null>(n).fill(null);
  const avgMaIn = new Array<number | null>(n).fill(null);
  for (let i = 0; i < n; i++) {
    const tot = outSum[i] + inSum[i];
    nsi[i] = tot > 0 ? (outSum[i] - inSum[i]) / tot : 0;
    if (outJn[i] > 0) avgJpzOut[i] = +(outJw[i] / outJn[i]).toFixed(1);
    if (outCn[i] > 0) {
      avgCjOut[i] = +(outCw[i] / outCn[i]).toFixed(1);
      avgMaOut[i] = +(outMw[i] / outCn[i]).toFixed(1);
    }
    if (inJn[i] > 0) avgJpzIn[i] = +(inJw[i] / inJn[i]).toFixed(1);
    if (inCn[i] > 0) {
      avgCjIn[i] = +(inCw[i] / inCn[i]).toFixed(1);
      avgMaIn[i] = +(inMw[i] / inCn[i]).toFixed(1);
    }
  }

  return {
    outSum,
    inSum,
    outCnt,
    inCnt,
    intra,
    nsi,
    avgJpzOut,
    avgCjOut,
    avgMaOut,
    avgJpzIn,
    avgCjIn,
    avgMaIn,
    outByCity,
    inByCity,
    totalInterWeight,
    totalIntraWeight,
  };
}

let cachedGeoStatsKey = "";
let cachedGeoBucket: CityFlowsBucket | undefined = undefined;
let cachedGeoStats: CityAggStats | null = null;
let cachedCityIdxByName = new Map<string, number>();

function isGeoFieldFiltered(): boolean {
  return geoSector !== "ALL" || geoKkov !== "ALL";
}

function getGeoTargetKkovs(): Set<string> | null {
  if (geoKkov !== "ALL") return new Set([geoKkov]);
  if (geoSector !== "ALL" && appData) {
    const res = new Set<string>();
    for (const item of appData.kkov_catalog ?? []) {
      if (item.m === geoSector) res.add(item.k);
    }
    return res;
  }
  return null;
}

function getGeoFieldLabel(short = false): string {
  if (geoKkov !== "ALL") {
    if (short) return geoKkov;
    const nm = getKkovName(geoKkov);
    return nm ? `${geoKkov} (${nm})` : geoKkov;
  }
  if (geoSector !== "ALL") return geoSector;
  return "";
}

interface AggPairAcc {
  s: string;
  d: string;
  w: number;
  jw: number;
  jn: number;
  cw: number;
  mw: number;
  cn: number;
}

function addToPairAcc(
  map: Map<string, AggPairAcc>,
  key: string,
  s: string,
  d: string,
  w: number,
  j: number | null | undefined,
  c: number | null | undefined,
  m: number | null | undefined
): void {
  let acc = map.get(key);
  if (!acc) {
    acc = { s, d, w: 0, jw: 0, jn: 0, cw: 0, mw: 0, cn: 0 };
    map.set(key, acc);
  }
  acc.w += w;
  if (j !== null && j !== undefined) {
    acc.jw += j * w;
    acc.jn += w;
  }
  if (c !== null && c !== undefined && m !== null && m !== undefined) {
    acc.cw += c * w;
    acc.mw += m * w;
    acc.cn += w;
  }
}

function buildFieldCityBucket(
  cities: CityMetaTuple[],
  layerData: FieldLayerData,
  round: RoundKey,
  year: YearKey,
  targetKkovs: Set<string>
): CityFlowsBucket {
  if (cachedCityIdxByName.size !== cities.length) {
    cachedCityIdxByName = new Map(cities.map((c, idx) => [c[0], idx]));
  }
  const yearMap = layerData[round]?.[year];
  if (!yearMap) return { e: [], intra: {} };

  const outPairs = new Map<string, AggPairAcc>();
  const inPairs = new Map<string, AggPairAcc>();

  for (const [redizo, kmap] of Object.entries(yearMap)) {
    for (const [kkov, bucket] of Object.entries(kmap)) {
      if (!targetKkovs.has(kkov)) continue;
      for (const tup of bucket.o ?? []) {
        const [peer, w, j, c, m] = tup;
        addToPairAcc(outPairs, `${redizo}|${peer}`, redizo, peer, w, j, c, m);
      }
      for (const tup of bucket.i ?? []) {
        const [peer, w, j, c, m] = tup;
        addToPairAcc(inPairs, `${peer}|${redizo}`, peer, redizo, w, j, c, m);
      }
    }
  }

  const allKeys = new Set<string>([...outPairs.keys(), ...inPairs.keys()]);
  const cityPairMap = new Map<
    string,
    { sc: number; dc: number; w: number; jw: number; jn: number; cw: number; mw: number; cn: number }
  >();
  const intra: Record<string, number> = {};

  for (const key of allKeys) {
    const oAcc = outPairs.get(key);
    const iAcc = inPairs.get(key);
    const chosen = oAcc && iAcc ? (oAcc.w >= iAcc.w ? oAcc : iAcc) : (oAcc ?? iAcc);
    if (!chosen || chosen.w <= 0) continue;
    const sSchool = schoolById.get(chosen.s);
    const dSchool = schoolById.get(chosen.d);
    if (!sSchool || !dSchool) continue;
    const sc = cachedCityIdxByName.get(sSchool.ob);
    const dc = cachedCityIdxByName.get(dSchool.ob);
    if (sc === undefined || dc === undefined) continue;

    if (sc === dc) {
      const kIdx = String(sc);
      intra[kIdx] = (intra[kIdx] ?? 0) + chosen.w;
    } else {
      const cpKey = `${sc}|${dc}`;
      let cp = cityPairMap.get(cpKey);
      if (!cp) {
        cp = { sc, dc, w: 0, jw: 0, jn: 0, cw: 0, mw: 0, cn: 0 };
        cityPairMap.set(cpKey, cp);
      }
      cp.w += chosen.w;
      cp.jw += chosen.jw;
      cp.jn += chosen.jn;
      cp.cw += chosen.cw;
      cp.mw += chosen.mw;
      cp.cn += chosen.cn;
    }
  }

  const e: CityEdgeTuple[] = [];
  for (const cp of cityPairMap.values()) {
    const avgJ = cp.jn > 0 ? +(cp.jw / cp.jn).toFixed(1) : null;
    const avgC = cp.cn > 0 ? +(cp.cw / cp.cn).toFixed(1) : null;
    const avgM = cp.cn > 0 ? +(cp.mw / cp.cn).toFixed(1) : null;
    if (avgC !== null && avgM !== null) {
      e.push([cp.sc, cp.dc, cp.w, avgJ, avgC, avgM]);
    } else if (avgJ !== null) {
      e.push([cp.sc, cp.dc, cp.w, avgJ]);
    } else {
      e.push([cp.sc, cp.dc, cp.w]);
    }
  }
  e.sort((a, b) => b[2] - a[2]);
  return { e, intra };
}

function getGeoStats(): { cities: CityMetaTuple[]; bucket: CityFlowsBucket | undefined; stats: CityAggStats } | null {
  if (!cityFlows) return null;
  if (cachedCityIdxByName.size !== cityFlows.cities.length) {
    cachedCityIdxByName = new Map(cityFlows.cities.map((c, idx) => [c[0], idx]));
  }
  const filtered = isGeoFieldFiltered();
  const fieldLayerData = filtered ? fieldEdgesCache[geoLayer] : undefined;
  if (filtered && !fieldLayerData) return null;

  const key = `${geoRound}|${geoYear}|${geoLayer}|${geoSector}|${geoKkov}`;
  if (cachedGeoStatsKey !== key || !cachedGeoStats) {
    const targetKkovs = filtered ? getGeoTargetKkovs() : null;
    const bucket =
      filtered && fieldLayerData && targetKkovs
        ? buildFieldCityBucket(cityFlows.cities, fieldLayerData, geoRound, geoYear, targetKkovs)
        : cityFlows.flows[geoRound]?.[geoYear]?.[geoLayer];
    cachedGeoBucket = bucket;
    cachedGeoStats = buildCityStats(cityFlows.cities, bucket);
    cachedGeoStatsKey = key;
  }
  return { cities: cityFlows.cities, bucket: cachedGeoBucket, stats: cachedGeoStats };
}

function cityColorByNsi(nsiVal: number, total: number): string {
  if (total === 0) return "#CBD5E1";
  if (nsiVal >= 0.2) return "#0F4C5C";
  if (nsiVal <= -0.2) return "#C85A32";
  return "#D98E2B";
}

function stepGeoZoom(action: "in" | "out" | "reset"): void {
  if (!geoChart) return;
  if (action === "reset") {
    geoChart.setOption({ geo: { center: [15.47, 49.82], zoom: 1.16 } });
    return;
  }
  const opt = geoChart.getOption() as { geo?: Array<{ zoom?: number }> };
  const curZoom = typeof opt.geo?.[0]?.zoom === "number" ? opt.geo[0].zoom : 1.16;
  const nextZoom =
    action === "in"
      ? Math.min(14, +(curZoom * 1.55).toFixed(3))
      : Math.max(0.9, +(curZoom / 1.55).toFixed(3));
  geoChart.setOption({ geo: { zoom: nextZoom } });
}

function renderGeoMap(): void {
  if (!appData) return;
  const metaEl = document.getElementById("geo-meta");
  const clearEl = document.getElementById("geo-city-clear") as HTMLButtonElement | null;
  if (clearEl) clearEl.hidden = geoCity === "";
  const fieldClearEl = document.getElementById("geo-field-clear") as HTMLButtonElement | null;
  if (fieldClearEl) fieldClearEl.hidden = !isGeoFieldFiltered();

  if (!geoJsonLoaded || !cityFlows) {
    if (metaEl) {
      metaEl.textContent = geoDataFailed
        ? "Nepodařilo se načíst mapová data ČR."
        : "Načítání mapy ČR a meziměstských přelivů…";
    }
    if (!geoDataFailed) {
      ensureGeoData().then((ok) => {
        if (ok && currentTab === "geomap") renderGeoMap();
      });
    }
    return;
  }

  const layerShort =
    geoLayer === "PRELIV_REALIZOVANY" ? "V2" : geoLayer === "PRELIV_PREFERENCE" ? "V1" : "V3";

  if (isGeoFieldFiltered() && !fieldEdgesCache[geoLayer]) {
    if (metaEl) {
      metaEl.textContent = fieldEdgesFailed[geoLayer]
        ? `Nepodařilo se načíst oborová data pro vrstvu ${layerShort}.`
        : `Načítání oborových přelivů (${layerShort})…`;
    }
    if (!fieldEdgesFailed[geoLayer]) {
      ensureFieldEdgesForLayer(geoLayer).then((fd) => {
        if (fd && currentTab === "geomap") renderGeoMap();
      });
    }
    return;
  }

  const resolved = getGeoStats();
  if (!resolved) return;
  const { cities, bucket, stats } = resolved;

  const chartEl = document.getElementById("chart-geomap");
  if (!chartEl) return;
  const ec = echartsMod;
  if (!ec) {
    void loadEcharts().then(() => {
      if (currentTab === "geomap") renderGeoMap();
    });
    return;
  }

  if (!geoChart) {
    geoChart = ec.init(chartEl);
    geoChart.on("click", (params) => {
      const pData = params.data as { cityIdx?: number; srcIdx?: number } | null | undefined;
      if (params.seriesType === "scatter" && typeof pData?.cityIdx === "number") {
        const name = cityFlows?.cities[pData.cityIdx]?.[0];
        if (!name) return;
        geoCity = geoCity === name ? "" : name;
        geoHoverCityIdx = null;
        syncControlsFromState();
        updateGeoMapSeries();
        renderGeoInspector();
        syncUrl("push");
      } else if (params.seriesType === "lines" && typeof pData?.srcIdx === "number") {
        const name = cityFlows?.cities[pData.srcIdx]?.[0];
        if (!name) return;
        geoCity = name;
        geoHoverCityIdx = null;
        syncControlsFromState();
        updateGeoMapSeries();
        renderGeoInspector();
        syncUrl("push");
      }
    });

    geoChart.on("mouseover", (params) => {
      if (geoCity !== "") return;
      if (params.seriesType === "scatter") {
        const pData = params.data as { cityIdx?: number } | null | undefined;
        if (typeof pData?.cityIdx === "number" && pData.cityIdx !== geoHoverCityIdx) {
          geoHoverCityIdx = pData.cityIdx;
          if (geoHoverRaf !== null) cancelAnimationFrame(geoHoverRaf);
          geoHoverRaf = requestAnimationFrame(() => {
            geoHoverRaf = null;
            if (currentTab === "geomap" && geoCity === "") updateGeoMapSeries();
          });
        }
      }
    });

    geoChart.on("mouseout", (params) => {
      if (geoCity !== "") return;
      if (params.seriesType === "scatter" && geoHoverCityIdx !== null) {
        geoHoverCityIdx = null;
        if (geoHoverRaf !== null) cancelAnimationFrame(geoHoverRaf);
        geoHoverRaf = requestAnimationFrame(() => {
          geoHoverRaf = null;
          if (currentTab === "geomap" && geoCity === "") updateGeoMapSeries();
        });
      }
    });

    const zr = geoChart.getZr();
    let downPt: [number, number] | null = null;
    zr.on("mousedown", (ev) => {
      downPt = [ev.offsetX, ev.offsetY];
    });
    zr.on("click", (ev) => {
      if (ev.target || geoCity === "") return;
      if (downPt && Math.hypot(ev.offsetX - downPt[0], ev.offsetY - downPt[1]) > 5) return;
      geoCity = "";
      geoHoverCityIdx = null;
      syncControlsFromState();
      updateGeoMapSeries();
      renderGeoInspector();
      syncUrl("push");
    });
  }

  if (!geoInitialized) {
    geoInitialized = true;
    geoChart.setOption({
      geo: {
        map: "cz_kraje",
        roam: true,
        aspectScale: 0.65,
        scaleLimit: { min: 0.9, max: 14 },
        center: [15.47, 49.82],
        zoom: 1.16,
        selectedMode: false,
        itemStyle: {
          areaColor: "#FBFBF9",
          borderColor: "#CBD5E1",
          borderWidth: 1,
        },
        emphasis: { disabled: true },
      },
    });
  }

  if (metaEl) {
    const periodLbl = formatPeriodLabel(geoYear, geoRound);
    const fieldLbl = getGeoFieldLabel(true);
    const fieldPart = fieldLbl ? ` · ${fieldLbl}` : "";
    const lockIdx = geoCity ? (cachedCityIdxByName.get(geoCity) ?? null) : null;
    if (lockIdx !== null) {
      const bal = stats.inSum[lockIdx] - stats.outSum[lockIdx];
      metaEl.textContent = `${periodLbl} · ${layerShort}${fieldPart} · ${geoCity}: přítok ${fmtNum(stats.inSum[lockIdx], 0)} · výtok ${fmtNum(stats.outSum[lockIdx], 0)} (bilance ${fmtSigned(bal, 0)})`;
    } else {
      const nPairs = bucket?.e.length ?? 0;
      metaEl.textContent = `${periodLbl} · ${layerShort}${fieldPart} · ${fmtNum(stats.totalInterWeight, 0)} meziměstských přesunů (${fmtNum(nPairs, 0)} párů)`;
    }
  }

  updateGeoMapSeries();
  geoChart.resize();
  renderGeoInspector();
}

function updateGeoMapSeries(): void {
  if (!geoChart || !geoInitialized) return;
  const resolved = getGeoStats();
  if (!resolved) return;
  const { cities, bucket, stats } = resolved;

  const lockedIdx = geoCity ? (cachedCityIdxByName.get(geoCity) ?? null) : null;
  const activeIdx = lockedIdx ?? geoHoverCityIdx;

  let activeOutEdges: CityEdgeTuple[] = [];
  let activeInEdges: CityEdgeTuple[] = [];
  const connectedPeerSet = new Set<number>();
  const labeledPeerSet = new Set<number>();

  if (activeIdx !== null) {
    activeOutEdges = stats.outByCity[activeIdx].slice(0, 18);
    activeInEdges = stats.inByCity[activeIdx].slice(0, 18);
    for (const e of activeOutEdges) connectedPeerSet.add(e[1]);
    for (const e of activeInEdges) connectedPeerSet.add(e[0]);
    const peerWeights = new Map<number, number>();
    for (const e of [...activeOutEdges, ...activeInEdges]) {
      const peer = e[0] === activeIdx ? e[1] : e[0];
      peerWeights.set(peer, (peerWeights.get(peer) ?? 0) + e[2]);
    }
    [...peerWeights.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .forEach(([peer]) => labeledPeerSet.add(peer));
  }

  let maxTot = 1;
  for (let i = 0; i < cities.length; i++) {
    const t = stats.outSum[i] + stats.inSum[i];
    if (t > maxTot) maxTot = t;
  }

  const scatterData = cities.map((c, idx) => {
    const tot = stats.outSum[idx] + stats.inSum[idx];
    const baseSize = tot === 0 ? 4.5 : 6 + Math.sqrt(tot / maxTot) * 18;
    const isActive = activeIdx === idx;
    const isConnected = connectedPeerSet.has(idx);
    const dimmed = activeIdx !== null && !isActive && !isConnected;
    const showLabel =
      activeIdx === null
        ? GEO_CAPITALS.has(c[0])
        : isActive || labeledPeerSet.has(idx);

    return {
      name: c[0],
      cityIdx: idx,
      value: [c[3], c[2], tot],
      symbolSize: isActive ? Math.max(15, baseSize + 3) : baseSize,
      itemStyle: {
        color: cityColorByNsi(stats.nsi[idx], tot),
        opacity: dimmed ? 0.22 : tot === 0 ? 0.45 : 0.9,
        borderColor: isActive ? "#141B24" : "#FFFFFF",
        borderWidth: isActive ? 2.5 : 1.1,
      },
      label: {
        show: showLabel,
        formatter: c[0],
        position: "top" as const,
        distance: 4,
        fontSize: isActive ? 11.5 : 10,
        fontWeight: isActive ? 700 : 500,
        color: isActive ? "#141B24" : "#334155",
        backgroundColor: isActive ? "rgba(255, 255, 255, 0.94)" : "rgba(255, 255, 255, 0.78)",
        borderColor: isActive ? "#141B24" : "transparent",
        borderWidth: isActive ? 1 : 0,
        borderRadius: 3,
        padding: isActive ? [2, 5] : [1, 3],
      },
    };
  });

  const makeLineItem = (e: CityEdgeTuple, maxW: number, color: string, opacity: number, dir: "out" | "in" | "corridor") => {
    const [sc, dc, w, j, cj, ma] = e;
    const sCity = cities[sc];
    const dCity = cities[dc];
    const wNorm = w / Math.max(1, maxW);
    return {
      coords: [
        [sCity[3], sCity[2]],
        [dCity[3], dCity[2]],
      ],
      srcIdx: sc,
      dstIdx: dc,
      weight: w,
      jpz: j ?? null,
      cj: cj ?? null,
      ma: ma ?? null,
      dir,
      lineStyle: {
        color,
        width: 1.3 + wNorm * 4.2,
        opacity,
      },
      symbolSize: [4, 7 + Math.round(wNorm * 5)],
    };
  };

  let outLinesData: ReturnType<typeof makeLineItem>[] = [];
  let inLinesData: ReturnType<typeof makeLineItem>[] = [];

  if (activeIdx !== null) {
    const maxPairW = Math.max(
      1,
      ...activeOutEdges.map((e) => e[2]),
      ...activeInEdges.map((e) => e[2])
    );
    outLinesData = activeOutEdges.map((e) => makeLineItem(e, maxPairW, "#C85A32", 0.78, "out"));
    inLinesData = activeInEdges.map((e) => makeLineItem(e, maxPairW, "#0F4C5C", 0.78, "in"));
  } else if (geoCorridorsMode === "top25" && bucket) {
    const top25 = bucket.e.slice(0, 25);
    const maxCorrW = top25.length > 0 ? top25[0][2] : 1;
    outLinesData = top25.map((e) => makeLineItem(e, maxCorrW, "#0F4C5C", 0.36, "corridor"));
  }

  geoChart.setOption({
    tooltip: {
      trigger: "item",
      formatter: (p: {
        seriesType?: string;
        data?: {
          cityIdx?: number;
          srcIdx?: number;
          dstIdx?: number;
          weight?: number;
          jpz?: number | null;
          cj?: number | null;
          ma?: number | null;
          dir?: string;
        };
      }) => {
        if (p.seriesType === "lines" && p.data && typeof p.data.srcIdx === "number" && typeof p.data.dstIdx === "number") {
          const sName = cities[p.data.srcIdx][0];
          const dName = cities[p.data.dstIdx][0];
          const splitLine = jpzBreakdownHtml(p.data.cj, p.data.ma);
          const jpzLine =
            p.data.jpz !== null && p.data.jpz !== undefined
              ? `<br/>Průměrné JPZ: <strong>${fmtNum(p.data.jpz, 1, " b.")}</strong>${splitLine}`
              : "";
          return `<strong>${esc(sName)} → ${esc(dName)}</strong><br/>Přelito uchazečů: <strong>${fmtNum(p.data.weight, 0)}</strong>${jpzLine}<br/><span style="color:#0F4C5C">Kliknutím vyberete zdrojové město</span>`;
        }
        const idx = p.data?.cityIdx;
        if (typeof idx !== "number") return "";
        const [name, kk, , , nSch] = cities[idx];
        const krName = KRAJ_NAMES[kk] ?? kk;
        const o = stats.outSum[idx];
        const iVal = stats.inSum[idx];
        const bal = iVal - o;
        const inSplit = jpzBreakdownHtml(stats.avgCjIn[idx], stats.avgMaIn[idx]);
        const jpzStr =
          stats.avgJpzIn[idx] !== null
            ? `<br/>JPZ přítoku: <strong>${fmtNum(stats.avgJpzIn[idx], 1, " b.")}</strong>${inSplit}`
            : "";
        return `<strong>${esc(name)}</strong> (${esc(krName)})<br/>Středních škol: ${fmtNum(nSch, 0)} · NSI města: <strong>${fmtSigned(stats.nsi[idx], 2)}</strong><br/>Meziměstský výtok: <strong>${fmtNum(o, 0)}</strong> · přítok: <strong>${fmtNum(iVal, 0)}</strong> (bilance ${fmtSigned(bal, 0)})<br/>Vnitroměstský přeliv: ${fmtNum(stats.intra[idx], 0)}${jpzStr}<br/><span style="color:#0F4C5C">Kliknutím zamknete výběr města</span>`;
      },
    },
    series: [
      {
        id: "geo-lines-out",
        type: "lines",
        coordinateSystem: "geo",
        animation: false,
        z: 5,
        effect: { show: false },
        symbol: ["none", "arrow"],
        lineStyle: { curveness: 0.22 },
        data: outLinesData,
      },
      {
        id: "geo-lines-in",
        type: "lines",
        coordinateSystem: "geo",
        animation: false,
        z: 5,
        effect: { show: false },
        symbol: ["none", "arrow"],
        lineStyle: { curveness: 0.22 },
        data: inLinesData,
      },
      {
        id: "geo-cities",
        type: "scatter",
        coordinateSystem: "geo",
        animation: false,
        z: 10,
        cursor: "pointer",
        data: scatterData,
      },
    ],
  });
  tabRenderKeys.geomap = getTabStateKey("geomap");
}

function renderGeoInspector(): void {
  const panel = document.getElementById("geo-inspector");
  if (!panel) return;
  const resolved = getGeoStats();
  if (!resolved) {
    panel.innerHTML = `<p class="section-desc">Načítání dat obcí…</p>`;
    return;
  }
  const { cities, bucket, stats } = resolved;
  const periodLbl = formatPeriodLabel(geoYear, geoRound);
  const fieldLbl = getGeoFieldLabel(false);
  const targetKkovs = isGeoFieldFiltered() ? getGeoTargetKkovs() : null;
  const lockedIdx = geoCity ? (cachedCityIdxByName.get(geoCity) ?? null) : null;

  if (lockedIdx === null) {
    const topCorridors = (bucket?.e ?? []).slice(0, 12);
    const rankedByBal = cities
      .map((c, idx) => ({ idx, name: c[0], kk: c[1], bal: stats.inSum[idx] - stats.outSum[idx], out: stats.outSum[idx], inVal: stats.inSum[idx] }))
      .filter((r) => r.out + r.inVal > 0);
    const topExporters = [...rankedByBal].sort((a, b) => a.bal - b.bal).slice(0, 6);
    const topReceivers = [...rankedByBal].sort((a, b) => b.bal - a.bal).slice(0, 6);

    const corrHtml =
      topCorridors.length > 0
        ? topCorridors
            .map(([sc, dc, w, j, cj, ma]) => `
              <tr>
                <td><button type="button" class="flow-link" data-geo-city="${esc(cities[sc][0])}">${esc(cities[sc][0])}</button> → <button type="button" class="flow-link" data-geo-city="${esc(cities[dc][0])}">${esc(cities[dc][0])}</button></td>
                <td class="num" style="text-align:right"><strong>${fmtNum(w, 0)}</strong></td>
                <td class="num" style="text-align:right;color:var(--ink-muted)">${renderJpzBadge(j, cj, ma, 1)}</td>
              </tr>
            `)
            .join("")
        : `<tr><td colspan="3" style="color:var(--ink-muted)">${
            isGeoFieldFiltered()
              ? "Žádné meziměstské toky pro vybraný obor v této vrstvě (zkuste Vrstvu 1: Preference nebo souhrn 2024–2026)."
              : "Žádné meziměstské toky pro vybrané období."
          }</td></tr>`;

    panel.innerHTML = `
      <h2 class="inspector-title">Meziměstské přelivy ČR</h2>
      <p class="inspector-sub">${esc(periodLbl)}${fieldLbl ? ` · ${esc(fieldLbl)}` : " · 329 obcí se středními školami"}</p>
      <div class="kpi-grid">
        <div class="kpi-item">
          <div class="kpi-label">Meziměstský přeliv</div>
          <div class="kpi-val">${fmtNum(stats.totalInterWeight, 0)}</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">Vnitroměstský přeliv</div>
          <div class="kpi-val">${fmtNum(stats.totalIntraWeight, 0)}</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">Aktivní páry měst</div>
          <div class="kpi-val">${fmtNum(bucket?.e.length ?? 0, 0)}</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">Podíl meziměstských</div>
          <div class="kpi-val">${
            stats.totalInterWeight + stats.totalIntraWeight > 0
              ? fmtNum((stats.totalInterWeight / (stats.totalInterWeight + stats.totalIntraWeight)) * 100, 1, " %")
              : "—"
          }</div>
        </div>
      </div>

      <p class="section-desc">Kliknutím na město v mapě nebo v tabulkách níže zobrazíte jeho detailní příchozí a odchozí šipky.</p>

      <h3 class="sub-heading">Nejsilnější meziměstské koridory</h3>
      <table class="flow-mini-table">
        <thead>
          <tr>
            <th>Koridor</th>
            <th class="num">Uchazečů</th>
            <th class="num" title="Průměrné JPZ přesunutých uchazečů (ČJ + MA ze 100 b.)">Prům. JPZ</th>
          </tr>
        </thead>
        <tbody>${corrHtml}</tbody>
      </table>

      <h3 class="sub-heading">Největší čistí exportéři / příjemci</h3>
      <div class="rival-list">
        ${topExporters
          .slice(0, 3)
          .map((r) => `
            <button type="button" class="rival-btn" data-geo-city="${esc(r.name)}">
              <span><span class="rival-name">${esc(r.name)}</span><span class="rival-meta">Výtok ${fmtNum(r.out, 0)} · Přítok ${fmtNum(r.inVal, 0)}</span></span>
              <span class="rival-score" title="Čistá bilance (přítok − výtok)">${fmtSigned(r.bal, 0)}</span>
            </button>
          `)
          .join("")}
        ${topReceivers
          .slice(0, 3)
          .map((r) => `
            <button type="button" class="rival-btn" data-geo-city="${esc(r.name)}">
              <span><span class="rival-name">${esc(r.name)}</span><span class="rival-meta">Přítok ${fmtNum(r.inVal, 0)} · Výtok ${fmtNum(r.out, 0)}</span></span>
              <span class="rival-score" style="color:var(--terracotta)" title="Čistá bilance (přítok − výtok)">${fmtSigned(r.bal, 0)}</span>
            </button>
          `)
          .join("")}
      </div>
    `;
  } else {
    const [cName, kk, , , nSch] = cities[lockedIdx];
    const krName = KRAJ_NAMES[kk] ?? kk;
    const outV = stats.outSum[lockedIdx];
    const inV = stats.inSum[lockedIdx];
    const balV = inV - outV;
    const nsiV = stats.nsi[lockedIdx];
    const intraV = stats.intra[lockedIdx];
    const nsiCls = nsiV >= 0.2 ? "pos" : nsiV <= -0.2 ? "neg" : "";
    const outList = stats.outByCity[lockedIdx];
    const inList = stats.inByCity[lockedIdx];
    const allSchoolsInCity = (appData?.schools ?? []).filter((s) => s.ob === cName);
    const schoolsInCity = (
      targetKkovs
        ? allSchoolsInCity.filter((s) => (s.f ?? []).some((ft) => targetKkovs.has(ft[0])))
        : allSchoolsInCity
    ).sort((a, b) => b.ro + b.ri - (a.ro + a.ri));

    const renderCityFlowRows = (items: CityEdgeTuple[], isIn: boolean): string => {
      if (items.length === 0) {
        return `<tr><td colspan="3" style="color:var(--ink-muted)">Žádné meziměstské toky pro vybranou vrstvu.</td></tr>`;
      }
      return items
        .slice(0, 10)
        .map((e) => {
          const peerIdx = isIn ? e[0] : e[1];
          const peerName = cities[peerIdx][0];
          return `
            <tr>
              <td><button type="button" class="flow-link" data-geo-city="${esc(peerName)}">${esc(peerName)}</button></td>
              <td class="num" style="text-align:right"><strong>${fmtNum(e[2], 0)}</strong></td>
              <td class="num" style="text-align:right;color:var(--ink-muted)">${renderJpzBadge(e[3], e[4], e[5], 1)}</td>
            </tr>
          `;
        })
        .join("");
    };

    const schoolsHtml = schoolsInCity
      .slice(0, 12)
      .map((s) => `
        <button type="button" class="rival-btn" data-open-school="${esc(s.id)}">
          <span>
            <span class="rival-name">${esc(shortLabel(s.n, 34))}</span>
            <span class="rival-meta">${esc(s.arch)} · NSI ${fmtSigned(s.nsi, 2)}</span>
          </span>
          <span class="rival-score" title="Celkem realizovaných přelivů V2 (výtok + přítok)">${fmtNum(s.ro + s.ri, 0)} přel.</span>
        </button>
      `)
      .join("");

    panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px">
        <span class="tag-pill">${esc(krName)}</span>
        <button type="button" class="geo-back-btn" id="geo-inspector-reset">← Celá ČR</button>
      </div>
      <h2 class="inspector-title">${esc(cName)}</h2>
      <p class="inspector-sub">${esc(periodLbl)}${fieldLbl ? ` · ${esc(fieldLbl)}` : ""} · ${fmtNum(nSch, 0)} středních škol ve městě</p>
      <div class="kpi-grid">
        <div class="kpi-item">
          <div class="kpi-label">Meziměstský výtok</div>
          <div class="kpi-val">${fmtNum(outV, 0)}</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">Meziměstský přítok</div>
          <div class="kpi-val">${fmtNum(inV, 0)}</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">Čistá bilance / NSI</div>
          <div class="kpi-val ${nsiCls}">${fmtSigned(balV, 0)} (${fmtSigned(nsiV, 2)})</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">Vnitroměstský přeliv</div>
          <div class="kpi-val">${fmtNum(intraV, 0)}</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">Prům. JPZ výtoku</div>
          <div class="kpi-val">${renderJpzBadge(stats.avgJpzOut[lockedIdx], stats.avgCjOut[lockedIdx], stats.avgMaOut[lockedIdx], 1)}</div>
        </div>
        <div class="kpi-item">
          <div class="kpi-label">Prům. JPZ přítoku</div>
          <div class="kpi-val">${renderJpzBadge(stats.avgJpzIn[lockedIdx], stats.avgCjIn[lockedIdx], stats.avgMaIn[lockedIdx], 1)}</div>
        </div>
      </div>

      <details class="inspector-section" data-geo-section="out"${geoInspectorOpenState.out ? " open" : ""}>
        <summary class="inspector-summary">
          <span class="inspector-summary-left"><span>Kam žáci z města přetékají</span></span>
          <span class="inspector-count-pill">${fmtNum(outList.length, 0)} měst</span>
        </summary>
        <div class="inspector-section-body">
          <table class="flow-mini-table">
            <thead>
              <tr>
                <th>Město</th>
                <th class="num">Uchazečů</th>
                <th class="num" title="Průměrné JPZ přesunutých uchazečů (ČJ + MA ze 100 b.)">Prům. JPZ</th>
              </tr>
            </thead>
            <tbody>${renderCityFlowRows(outList, false)}</tbody>
          </table>
        </div>
      </details>

      <details class="inspector-section" data-geo-section="in"${geoInspectorOpenState.in ? " open" : ""}>
        <summary class="inspector-summary">
          <span class="inspector-summary-left"><span>Odkud žáci do města přicházejí</span></span>
          <span class="inspector-count-pill">${fmtNum(inList.length, 0)} měst</span>
        </summary>
        <div class="inspector-section-body">
          <table class="flow-mini-table">
            <thead>
              <tr>
                <th>Město</th>
                <th class="num">Uchazečů</th>
                <th class="num" title="Průměrné JPZ přesunutých uchazečů (ČJ + MA ze 100 b.)">Prům. JPZ</th>
              </tr>
            </thead>
            <tbody>${renderCityFlowRows(inList, true)}</tbody>
          </table>
        </div>
      </details>

      <details class="inspector-section" data-geo-section="schools"${geoInspectorOpenState.schools ? " open" : ""}>
        <summary class="inspector-summary">
          <span class="inspector-summary-left"><span>${targetKkovs ? "Školy ve městě s vybraným oborem" : "Střední školy ve městě"}</span></span>
          <span class="inspector-count-pill">${fmtNum(schoolsInCity.length, 0)}</span>
        </summary>
        <div class="inspector-section-body">
          <div class="rival-list mt-sm">${schoolsHtml}</div>
        </div>
      </details>
    `;
  }

  panel.querySelectorAll<HTMLDetailsElement>("[data-geo-section]").forEach((det) => {
    det.addEventListener("toggle", () => {
      const k = det.dataset.geoSection as keyof typeof geoInspectorOpenState | undefined;
      if (k && k in geoInspectorOpenState) {
        geoInspectorOpenState[k] = det.open;
      }
    });
  });

  panel.querySelectorAll<HTMLButtonElement>("[data-geo-city]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetCity = btn.dataset.geoCity;
      if (!targetCity) return;
      geoCity = targetCity;
      geoHoverCityIdx = null;
      syncControlsFromState();
      renderGeoMap();
      syncUrl("push");
    });
  });

  panel.querySelectorAll<HTMLButtonElement>("[data-open-school]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sid = btn.dataset.openSchool;
      if (sid) selectSchool(sid, { switchToExplorer: true, historyMode: "push" });
    });
  });

  panel.querySelector<HTMLButtonElement>("#geo-inspector-reset")?.addEventListener("click", () => {
    geoCity = "";
    geoHoverCityIdx = null;
    syncControlsFromState();
    renderGeoMap();
    syncUrl("push");
  });
}

function renderScatterMap(): void {
  const data = appData;
  if (!data) return;
  const el = document.getElementById("chart-scatter");
  if (!el) return;
  const ec = echartsMod;
  if (!ec) {
    void loadEcharts().then(() => {
      if (currentTab === "map") renderScatterMap();
    });
    return;
  }
  if (!scatterChart) {
    scatterChart = ec.init(el);
    scatterChart.on("click", (params) => {
      const payload = params.data as { schoolId?: string } | null | undefined;
      const sid = payload?.schoolId;
      if (sid) {
        selectSchool(sid, { switchToExplorer: true, historyMode: "push" });
      }
    });
  }

  const summaryEl = document.getElementById("map-filter-summary");
  if (mapYear !== "2026" && !extendedEdges) {
    if (!extendedEdgesFailed) {
      const yrLbl = mapYear === "ALL" ? "2024–2026" : mapYear;
      if (summaryEl) {
        summaryEl.textContent = `Načítání dat Mapy pozic pro období ${yrLbl}…`;
      }
      ensureExtendedEdges().then((ext) => {
        if (!ext) {
          if (summaryEl) summaryEl.textContent = `Nepodařilo se načíst data pro ${yrLbl}.`;
          return;
        }
        if (currentTab === "map") renderScatterMap();
      });
      return;
    }
  }

  const yrFilter = mapYear !== "2026" && !extendedEdges ? "2026" : mapYear;
  const yrLabel = yrFilter === "ALL" ? "2024–2026" : yrFilter;
  const activeMedianJpz =
    yrFilter === "2026"
      ? data.meta.median_real_in_jpz
      : extendedEdges?.median_jpz_by_year?.[yrFilter] ?? data.meta.median_real_in_jpz;

  const regFilter = mapRegion;
  const founderFilter = mapFounder;
  const archFilter = mapArch;
  const sectorFilter = mapSector;
  const kkovFilter = mapKkov;

  const views = data.schools.map((s) => resolveSchoolYearView(s, yrFilter));

  const matchingOffer = views.filter((v) => {
    if (regFilter !== "ALL" && v.school.kk !== regFilter) return false;
    if (founderFilter !== "ALL" && v.school.z !== founderFilter) return false;
    if (archFilter !== "ALL" && v.arch !== archFilter) return false;
    if (!viewMatchesSector(v, sectorFilter)) return false;
    if (!viewMatchesKkov(v, kkovFilter)) return false;
    return true;
  });

  const filtered = matchingOffer.filter((v) => v.ro_ri >= 5 && v.jpz_i !== null);

  if (summaryEl) {
    const activeKkov = kkovFilter !== "ALL" ? kkovByCode.get(kkovFilter) : undefined;
    const scopeLabel = activeKkov
      ? ` · Obor ${activeKkov.k} ${activeKkov.n}`
      : sectorFilter !== "ALL"
        ? ` · Skupina ${sectorFilter}`
        : "";
    const extraCount =
      filtered.length < matchingOffer.length
        ? ` z ${fmtNum(matchingOffer.length, 0)} splňujících (školy s ≥ 5 přelivy a platným JPZ)`
        : " (školy s ≥ 5 přelivy a platným JPZ)";
    summaryEl.textContent = `${yrLabel} · Zobrazeno ${fmtNum(filtered.length, 0)} škol${extraCount} · medián JPZ ${fmtNum(activeMedianJpz, 1, " b.")}${scopeLabel}`;
  }

  const resetBtn = document.getElementById("map-reset-filters") as HTMLButtonElement | null;
  if (resetBtn) {
    const hasActiveFilter =
      regFilter !== "ALL" ||
      founderFilter !== "ALL" ||
      archFilter !== "ALL" ||
      sectorFilter !== "ALL" ||
      kkovFilter !== "ALL";
    resetBtn.hidden = !hasActiveFilter;
  }

  const focusedSchool = mapFocus ? schoolById.get(mapFocus) : undefined;
  const focusedView = focusedSchool ? resolveSchoolYearView(focusedSchool, yrFilter) : undefined;
  const focusEligible = focusedView ? focusedView.ro_ri >= 5 && focusedView.jpz_i !== null : false;
  const focusInFiltered = focusedView ? filtered.some((v) => v.school.id === focusedView.school.id) : false;

  const focusStatusEl = document.getElementById("map-focus-status");
  if (focusStatusEl) {
    if (!focusedSchool || focusInFiltered) {
      focusStatusEl.hidden = true;
      focusStatusEl.innerHTML = "";
    } else {
      focusStatusEl.hidden = false;
      focusStatusEl.classList.add("is-warning");
      if (!focusEligible) {
        focusStatusEl.innerHTML = `
          <span><strong>${esc(formatSchoolLabel(focusedSchool))}</strong> se v mapě pro ${esc(yrLabel)} nezobrazuje (má méně než 5 přelivů nebo chybí příchozí JPZ).</span>
          <button type="button" class="focus-action-btn" data-focus-open="${esc(focusedSchool.id)}">Otevřít v Průzkumníku →</button>
          <button type="button" class="focus-clear-btn" data-focus-clear>Zrušit</button>
        `;
      } else {
        focusStatusEl.innerHTML = `
          <span><strong>${esc(formatSchoolLabel(focusedSchool))}</strong> je skryta aktivním filtrem.</span>
          <button type="button" class="focus-action-btn" data-focus-reset-filters>Zrušit filtry</button>
          <button type="button" class="focus-action-btn" data-focus-open="${esc(focusedSchool.id)}">Otevřít v Průzkumníku →</button>
          <button type="button" class="focus-clear-btn" data-focus-clear>Zrušit</button>
        `;
      }

      focusStatusEl.querySelector<HTMLButtonElement>("[data-focus-open]")?.addEventListener("click", () => {
        currentYear = yrFilter;
        currentRound = "1";
        selectSchool(focusedSchool.id, { switchToExplorer: true, historyMode: "push" });
      });
      focusStatusEl.querySelector<HTMLButtonElement>("[data-focus-clear]")?.addEventListener("click", () => {
        mapFocus = "";
        syncControlsFromState();
        renderScatterMap();
        syncUrl("push");
      });
      focusStatusEl.querySelector<HTMLButtonElement>("[data-focus-reset-filters]")?.addEventListener("click", () => {
        mapRegion = "ALL";
        mapFounder = "ALL";
        mapArch = "ALL";
        mapSector = "ALL";
        mapKkov = "ALL";
        syncControlsFromState();
        renderScatterMap();
        syncUrl("push");
      });
    }
  }

  const sizeDivisor = yrFilter === "ALL" ? 3 : 1;
  const series: SeriesOption[] = MAP_ARCH_ORDER.map((arch) => ({
    name: arch,
    type: "scatter" as const,
    animation: false,
    itemStyle: { color: ARCHETYPE_COLORS[arch], opacity: focusedView && focusInFiltered ? 0.62 : 0.78 },
    symbolSize: (val: number[]) => Math.max(7, Math.min(26, Math.sqrt((val[2] || 30) / sizeDivisor) * 1.15)),
    data: filtered
      .filter((v) => v.arch === arch)
      .map((v) => ({
        value: [v.nsi, v.jpz_i, v.kap],
        schoolId: v.school.id,
        view: v,
      })),
    markLine:
      arch === "Gravitační tahoun"
        ? {
            silent: true,
            symbol: "none",
            lineStyle: { type: "dashed", color: "#94A3B8", width: 1 },
            data: [
              { xAxis: -0.25 },
              { xAxis: 0.25 },
              { yAxis: activeMedianJpz },
            ],
          }
        : undefined,
  }));

  if (focusedView && focusInFiltered && focusedView.jpz_i !== null) {
    const focusSeries = {
      name: "Zvýrazněná škola",
      type: "effectScatter" as const,
      z: 12,
      symbolSize: 15,
      rippleEffect: { scale: 2.7, brushType: "stroke" as const, period: 3.5 },
      itemStyle: {
        color: "#141B24",
        borderColor: "#FFFFFF",
        borderWidth: 2,
      },
      label: {
        show: true,
        position: "top" as const,
        distance: 8,
        formatter: formatSchoolLabel(focusedView.school, 30),
        backgroundColor: "rgba(255, 255, 255, 0.95)",
        borderColor: "#141B24",
        borderWidth: 1,
        borderRadius: 4,
        padding: [3, 6],
        color: "#141B24",
        fontWeight: 600,
        fontSize: 11.5,
      },
      data: [
        {
          value: [focusedView.nsi, focusedView.jpz_i, focusedView.kap],
          schoolId: focusedView.school.id,
          view: focusedView,
        },
      ],
    };
    series.push(focusSeries as unknown as SeriesOption);
  }

  scatterChart.setOption(
    {
      legend: { top: 4, textStyle: { color: "#141B24", fontSize: 12 } },
      grid: { left: 60, right: 28, top: 44, bottom: 52 },
      tooltip: {
        trigger: "item",
        formatter: (p: { data?: { view?: SchoolYearView } }) => {
          const v = p.data?.view;
          if (!v) return "";
          const s = v.school;
          let fieldLine = `${esc(s.sec)} (${v.fields.length} oborů)`;
          if (kkovFilter !== "ALL") {
            const matchedRows = v.fields.filter((t) => t[0] === kkovFilter);
            if (matchedRows.length > 0) {
              const fname = getKkovName(kkovFilter);
              const sumPrij = matchedRows.reduce((acc, t) => acc + t[4], 0);
              const sumKap = matchedRows.reduce((acc, t) => acc + t[3], 0);
              const jpzRows = matchedRows.filter((t) => t[5] !== null);
              const jpzStr =
                jpzRows.length > 0
                  ? `, JPZ ${fmtNum(jpzRows[0][5], 1, " b.")}${
                      jpzRows[0][6] !== null && jpzRows[0][6] !== undefined && jpzRows[0][7] !== null && jpzRows[0][7] !== undefined
                        ? ` (ČJ ${fmtNum(jpzRows[0][6], 1)} + MA ${fmtNum(jpzRows[0][7], 1)})`
                        : ""
                    }`
                  : "";
              fieldLine = `Obor ${esc(kkovFilter)} (${esc(fname)}): přijatí ${fmtNum(sumPrij, 0)}/${fmtNum(sumKap, 0)}${jpzStr}`;
            }
          } else if (sectorFilter !== "ALL") {
            const cnt = v.fields.filter((t) => getKkovMacro(t[0]) === sectorFilter).length;
            const unit = cnt === 1 ? "obor" : cnt < 5 ? "obory" : "oborů";
            fieldLine = `Skupina: ${esc(sectorFilter)} (${cnt} ${unit} na škole)`;
          }
          const inSplit = jpzBreakdownHtml(v.cj_i, v.ma_i);
          return `<strong>${esc(s.n)}</strong> (${esc(yrLabel)})<br/>${esc(s.ob)} · ${esc(s.kn)} · ${esc(s.z)}<br/>${fieldLine}<br/>Archetyp: ${esc(v.arch)}<br/>NSI: <strong>${fmtSigned(v.nsi, 2)}</strong> · Příchozí JPZ: <strong>${fmtNum(v.jpz_i, 1, " b.")}</strong>${inSplit}<br/>Závislost P2+: ${fmtNum(v.dep, 1, " %")} · Kapacita: ${fmtNum(v.kap, 0)} · DA 2035: <strong>${fmtSigned(s.da35, 1, " %")}</strong><br/><span style="color:#0F4C5C">Kliknutím otevřete síť školy</span>`;
        },
      },
      xAxis: {
        name: "Index čistého realizovaného přelivu (NSI)",
        nameLocation: "middle",
        nameGap: 32,
        min: -1.05,
        max: 1.05,
        splitLine: { lineStyle: { color: "#E4E8EE", type: "dashed" } },
      },
      yAxis: {
        name: "Průměrné JPZ příchozího přelivu (b.)",
        nameLocation: "middle",
        nameGap: 44,
        min: 10,
        max: 100,
        interval: 15,
        splitLine: { lineStyle: { color: "#E4E8EE", type: "dashed" } },
      },
      graphic:
        filtered.length === 0
          ? [
              {
                type: "text" as const,
                left: "center",
                top: "middle",
                style: {
                  text: "Žádná škola nesplňuje zvolenou kombinaci filtrů.",
                  fill: "#52606D",
                  fontSize: 13,
                  fontFamily: "IBM Plex Sans, sans-serif",
                },
              },
            ]
          : [],
      series,
    },
    true
  );
  scatterChart.resize();
  tabRenderKeys.map = getTabStateKey("map");
}

function renderStressCsuChart(): void {
  if (!appData) return;
  const csuEl = document.getElementById("chart-csu-national");
  if (!csuEl) return;
  const ec = echartsMod;
  if (!ec) {
    void loadEcharts().then(() => {
      if (currentTab === "stresstest") renderStressCsuChart();
    });
    return;
  }
  if (!csuNationalChart) csuNationalChart = ec.init(csuEl);
  const nc = appData.nat_curves;
  const titleEl = document.getElementById("csu-national-title");

  if (stressCsuMode === "cohorts" && nc.cohorts_11_13_15_series) {
    const cs = nc.cohorts_11_13_15_series;
    if (titleEl) {
      titleEl.textContent = "Srovnání tří věkových kohort ČSÚ 2024–2040 (11 / 13 / 15 let)";
    }
    csuNationalChart.setOption(
      {
        legend: { top: 0, textStyle: { fontSize: 11.5 } },
        grid: { left: 56, right: 18, top: 36, bottom: 28 },
        tooltip: {
          trigger: "axis",
          valueFormatter: (v: unknown) => (typeof v === "number" ? `${fmtNum(v, 0)} osob` : "—"),
        },
        xAxis: {
          type: "category",
          data: cs.years.map(String),
          axisLabel: { color: "#52606D", fontSize: 11 },
        },
        yAxis: {
          type: "value",
          min: 80000,
          max: 135000,
          interval: 10000,
          axisLabel: {
            color: "#52606D",
            fontSize: 11,
            formatter: (v: number) => `${Math.round(v / 1000)} tis.`,
          },
          splitLine: { lineStyle: { color: "#E4E8EE", type: "dashed" } },
        },
        series: [
          {
            name: "15letí (4l./3l. obory)",
            type: "line",
            data: cs.age15,
            symbolSize: 5,
            lineStyle: { color: "#0F4C5C", width: 2.5 },
            itemStyle: { color: "#0F4C5C" },
          },
          {
            name: "13letí (6letá gymn.)",
            type: "line",
            data: cs.age13,
            symbolSize: 5,
            lineStyle: { color: "#D98E2B", width: 2.2 },
            itemStyle: { color: "#D98E2B" },
          },
          {
            name: "11letí (8letá gymn.)",
            type: "line",
            data: cs.age11,
            symbolSize: 5,
            lineStyle: { color: "#9E2A2B", type: "dashed", width: 2.4 },
            itemStyle: { color: "#9E2A2B" },
          },
        ],
      },
      true
    );
  } else {
    if (titleEl) {
      titleEl.textContent = "Národní demografická projekce ČSÚ 2024–2040 (kohorta 15letých)";
    }
    csuNationalChart.setOption(
      {
        legend: { top: 0, textStyle: { fontSize: 11.5 } },
        grid: { left: 56, right: 18, top: 36, bottom: 28 },
        tooltip: {
          trigger: "axis",
          valueFormatter: (v: unknown) => (typeof v === "number" ? `${fmtNum(v, 0)} osob` : "—"),
        },
        xAxis: {
          type: "category",
          data: nc.years.map(String),
          axisLabel: { color: "#52606D", fontSize: 11 },
        },
        yAxis: {
          type: "value",
          min: 85000,
          max: 135000,
          interval: 10000,
          axisLabel: {
            color: "#52606D",
            fontSize: 11,
            formatter: (v: number) => `${Math.round(v / 1000)} tis.`,
          },
          splitLine: { lineStyle: { color: "#E4E8EE", type: "dashed" } },
        },
        series: [
          {
            name: "Vysoká varianta",
            type: "line",
            data: nc.vysoka,
            symbol: "none",
            itemStyle: { color: "#2B7A78" },
            lineStyle: { color: "#2B7A78", type: "dashed", width: 1.5 },
          },
          {
            name: "Střední varianta",
            type: "line",
            data: nc.stredni,
            symbolSize: 6,
            lineStyle: { color: "#0F4C5C", width: 2.5 },
            itemStyle: { color: "#0F4C5C" },
          },
          {
            name: "Nízká varianta",
            type: "line",
            data: nc.nizka,
            symbol: "none",
            itemStyle: { color: "#C85A32" },
            lineStyle: { color: "#C85A32", type: "dashed", width: 1.5 },
          },
        ],
      },
      true
    );
  }
  csuNationalChart.resize();
}

function renderStressTest(): void {
  if (!appData) return;
  const ec = echartsMod;
  if (!ec) {
    void loadEcharts().then(() => {
      if (currentTab === "stresstest") renderStressTest();
    });
    return;
  }

  const yearIdx = Math.max(0, Math.min(14, stressYear - 2026));
  const titleEl = document.getElementById("stress-regions-title");
  if (titleEl) {
    titleEl.textContent = `Dopad napříč 14 kraji v roce ${stressYear} vs. 2026 (%)`;
  }

  const regRows = appData.kraje
    .map((k) => {
      const c = appData!.reg_curves[k.kraj_kod];
      return {
        name: k.kraj_nazev,
        csu: c ? c.csu_pct[yearIdx] : 0,
        daTot: c ? c.da_tot_pct[yearIdx] : 0,
        daP2: c ? c.da_p2_pct[yearIdx] : 0,
      };
    })
    .sort((a, b) => a.daP2 - b.daP2);

  const minBarVal = Math.min(0, ...regRows.flatMap((r) => [r.csu, r.daTot, r.daP2]));
  const xAxisMin = Math.min(-50, Math.floor((minBarVal - 5) / 10) * 10);
  const xAxisInterval = stressYear > 2035 ? 20 : 10;

  const stressEl = document.getElementById("chart-stress-regions");
  if (stressEl) {
    const isNarrow = window.innerWidth <= 640;
    if (!stressRegionsChart) stressRegionsChart = ec.init(stressEl);
    stressRegionsChart.setOption({
      animationDurationUpdate: 150,
      legend: { top: 0, textStyle: { fontSize: 11.5, color: "#141B24" } },
      grid: { left: isNarrow ? 96 : 126, right: isNarrow ? 14 : 24, top: isNarrow ? 48 : 36, bottom: 32 },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        valueFormatter: (v: unknown) => (typeof v === "number" ? fmtSigned(v, 1, " %") : "—"),
      },
      xAxis: {
        type: "value",
        min: xAxisMin,
        max: 10,
        interval: xAxisInterval,
        axisLabel: { formatter: (val: number) => fmtSigned(val, 0, " %"), color: "#52606D", fontSize: 11 },
        splitLine: { lineStyle: { color: "#E4E8EE", type: "dashed" } },
      },
      yAxis: {
        type: "category",
        data: regRows.map((r) => r.name),
        axisLabel: { color: "#141B24", fontSize: 11.5 },
        axisTick: { show: false },
      },
      series: [
        {
          name: "ČSÚ kohorta 15letých",
          type: "bar",
          data: regRows.map((r) => r.csu),
          itemStyle: { color: "#64748B" },
        },
        {
          name: "DA všichni přijatí",
          type: "bar",
          data: regRows.map((r) => r.daTot),
          itemStyle: { color: "#0F4C5C" },
        },
        {
          name: "DA přeliv P2+",
          type: "bar",
          data: regRows.map((r) => r.daP2),
          itemStyle: { color: "#C85A32" },
        },
      ],
    });
    stressRegionsChart.resize();
  }

  if (stressStaticRendered) {
    renderWhatIfSimulator();
    tabRenderKeys.stresstest = getTabStateKey("stresstest");
    return;
  }

  // National ČSÚ 3-variant or 3-cohort chart
  renderStressCsuChart();

  // Archetypes table
  const tbody = document.querySelector("#archetypes-table tbody");
  if (tbody) {
    const sorted = [...appData.archetypes].sort((a, b) => a.da_zmena_2035_pct - b.da_zmena_2035_pct);
    tbody.innerHTML = sorted
      .map(
        (a) => `
          <tr>
            <td><strong>${esc(a.archetyp)}</strong></td>
            <td class="num">${fmtNum(a.pocet_skol, 0)}</td>
            <td class="num">${fmtNum(a.prum_zavislost_p2plus_pct, 1, " %")}</td>
            <td class="num"><strong>${fmtSigned(a.da_zmena_2035_pct, 2, " %")}</strong></td>
            <td class="num" style="color:var(--crimson)">${fmtSigned(a.da_zmena_p2plus_2035_pct, 2, " %")}</td>
            <td class="num"><strong>${fmtSigned(a.da_zmena_2040_pct ?? null, 2, " %")}</strong></td>
            <td class="num" style="color:var(--crimson)">${fmtSigned(a.da_zmena_p2plus_2040_pct ?? null, 2, " %")}</td>
          </tr>
        `
      )
      .join("");
  }

  // Phase 3B: 3 age cohorts (11, 13, 15) + 500x bootstrap 95% CI summary
  const adv = appData.advanced;
  if (adv) {
    const bNote = document.getElementById("bootstrap-summary-note");
    if (bNote && adv.bootstrap_95_ci) {
      const bA = adv.bootstrap_95_ci.l2_mean_abs_asymmetry;
      const bG = adv.bootstrap_95_ci.private_vs_public_p2plus_gap_pb;
      const nMeet = adv.bootstrap_95_ci.ethical_threshold_n30_schools_meeting;
      const nSmall = adv.bootstrap_95_ci.ethical_threshold_n30_schools_1_to_29 ?? 280;
      const nInact = adv.bootstrap_95_ci.ethical_threshold_n30_schools_inactive_2026 ?? 31;
      const oos = adv.da_validation_2026?.oos_2025_to_2026;
      const oosStr = oos
        ? ` Out-of-sample validace DA (2025→2026): r = ${fmtNum(oos.school_pearson_r, 3)} (MAE ${fmtNum(oos.school_mae, 2)} žáků).`
        : "";
      bNote.textContent = `500× neparametrický bootstrap (95% CI): průměrná asymetrie V2 |A_uv| = ${fmtNum(bA.point, 4)} [${fmtNum(bA.ci95_low, 4)}–${fmtNum(bA.ci95_high, 4)}]; rozdíl P2+ soukromé vs. veřejné = +${fmtNum(bG.point, 2)} p. b. [+${fmtNum(bG.ci95_low, 2)} až +${fmtNum(bG.ci95_high, 2)}]; etický práh n ≥ 30 splňuje ${fmtNum(nMeet, 0)} škol (${fmtNum(nSmall, 0)} pod prahem, ${fmtNum(nInact, 0)} bez přijatých v 1. kole 2026).${oosStr}`;
    }
    const cBody = document.querySelector("#cohorts-3-table tbody");
    if (cBody) {
      const c11 = adv.csu_cohorts_11_13_15["11"];
      const c13 = adv.csu_cohorts_11_13_15["13"];
      const c15 = adv.csu_cohorts_11_13_15["15"];
      const da8 = adv.da_multi_cohort_2035["8lete_age11"];
      const da6 = adv.da_multi_cohort_2035["6lete_age13"];
      const da8_40 = adv.da_multi_cohort_2040?.["8lete_age11"];
      const da6_40 = adv.da_multi_cohort_2040?.["6lete_age13"];
      const da9_40 = adv.da_multi_cohort_2040?.["9lete_age15"];
      const total26 = appData.archetypes.reduce((acc, a) => acc + a.prijati_2026_sim, 0);
      const da9Tot = total26 > 0
        ? appData.archetypes.reduce((acc, a) => acc + a.prijati_2026_sim * a.da_zmena_2035_pct, 0) / total26
        : -4.92;
      const rows = [
        {
          lbl: "8letá gymnázia (5. ročník, věk 11 let)",
          c: c11,
          daTot: da8?.da_total_chg_2035_pct ?? null,
          daP2: da8?.da_p2plus_chg_2035_pct ?? null,
          daTot40: da8_40?.da_total_chg_2040_pct ?? null,
          daP240: da8_40?.da_p2plus_chg_2040_pct ?? null,
        },
        {
          lbl: "6letá gymnázia (7. ročník, věk 13 let)",
          c: c13,
          daTot: da6?.da_total_chg_2035_pct ?? null,
          daP2: da6?.da_p2plus_chg_2035_pct ?? null,
          daTot40: da6_40?.da_total_chg_2040_pct ?? null,
          daP240: da6_40?.da_p2plus_chg_2040_pct ?? null,
        },
        {
          lbl: "4leté, 3leté a 2leté obory (9. ročník, věk 15 let)",
          c: c15,
          daTot: adv.da_multi_cohort_2035["9lete_age15"]?.da_total_chg_2035_pct ?? da9Tot,
          daP2: adv.da_multi_cohort_2035["9lete_age15"]?.da_p2plus_chg_2035_pct ?? -20.04,
          daTot40: da9_40?.da_total_chg_2040_pct ?? null,
          daP240: da9_40?.da_p2plus_chg_2040_pct ?? null,
        },
      ];
      cBody.innerHTML = rows
        .map(
          (r) => `
            <tr>
              <td><strong>${esc(r.lbl)}</strong></td>
              <td class="num">${fmtNum(r.c?.["2026"], 0)}</td>
              <td class="num">${fmtNum(r.c?.["2035"], 0)}</td>
              <td class="num">${fmtSigned(r.c?.chg_2026_2035_pct, 2, " %")}</td>
              <td class="num">${fmtSigned(r.c?.chg_2026_2040_pct, 2, " %")}</td>
              <td class="num"><strong>${fmtSigned(r.daTot, 2, " %")}</strong></td>
              <td class="num" style="color:var(--crimson)">${fmtSigned(r.daP2, 2, " %")}</td>
              <td class="num"><strong>${fmtSigned(r.daTot40, 2, " %")}</strong></td>
              <td class="num" style="color:var(--crimson)">${fmtSigned(r.daP240, 2, " %")}</td>
            </tr>
          `
        )
        .join("");
    }
  }

  // Founders comparison (Veřejný / Soukromý / Církevní)
  const founders = appData.founders ?? [];
  const foundersBody = document.querySelector("#founders-table tbody");
  if (foundersBody && founders.length > 0) {
    foundersBody.innerHTML = founders
      .map(
        (f) => `
          <tr>
            <td><strong>${esc(f.zrizovatel_skupina)}</strong></td>
            <td class="num">${fmtNum(f.pocet_skol, 0)}</td>
            <td class="num">${fmtNum(f.prijati_2026, 0)}</td>
            <td class="num">${fmtNum(f.podil_p2plus_2026_pct, 1, " %")}</td>
            <td class="num ${f.nsi_agregat >= 0 ? "text-teal" : "text-coral"}">${fmtSigned(f.nsi_agregat, 3)}</td>
            <td class="num">${fmtNum(f.prumerny_jpz_prijati, 1, " b.")}</td>
            <td class="num"><strong>${fmtSigned(f.da_zmena_2035_pct, 2, " %")}</strong></td>
            <td class="num" style="color:var(--crimson)">${fmtSigned(f.da_zmena_p2plus_2035_pct, 2, " %")}</td>
            <td class="num"><strong>${fmtSigned(f.da_zmena_2040_pct ?? null, 2, " %")}</strong></td>
            <td class="num" style="color:var(--crimson)">${fmtSigned(f.da_zmena_p2plus_2040_pct ?? null, 2, " %")}</td>
          </tr>
        `
      )
      .join("");
  }

  const foundersEl = document.getElementById("chart-founders");
  if (foundersEl && founders.length > 0) {
    if (!foundersChart) foundersChart = ec.init(foundersEl);
    foundersChart.setOption({
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        valueFormatter: (v: unknown) => (typeof v === "number" ? fmtNum(v, 1, " %") : "—"),
      },
      legend: { top: 0, textStyle: { fontSize: 11.5, color: "#141B24" } },
      grid: { left: 48, right: 18, top: 36, bottom: 28 },
      xAxis: {
        type: "category",
        data: founders.map((f) => f.zrizovatel_skupina),
        axisLabel: { color: "#141B24", fontWeight: 600 },
      },
      yAxis: {
        type: "value",
        axisLabel: { color: "#52606D", formatter: "{value} %" },
        splitLine: { lineStyle: { color: "#E4E8EE", type: "dashed" } },
      },
      series: [
        {
          name: "P2+ podíl 2026 (%)",
          type: "bar",
          data: founders.map((f) => f.podil_p2plus_2026_pct),
          itemStyle: { color: "#4F46E5" },
        },
        {
          name: "DA celkem 2035 (%)",
          type: "bar",
          data: founders.map((f) => f.da_zmena_2035_pct),
          itemStyle: { color: "#0F4C5C" },
        },
        {
          name: "DA přeliv P2+ 2035 (%)",
          type: "bar",
          data: founders.map((f) => f.da_zmena_p2plus_2035_pct),
          itemStyle: { color: "#C85A32" },
        },
      ],
    });
    foundersChart.resize();
  }
  renderWhatIfSimulator();
  stressStaticRendered = true;
  tabRenderKeys.stresstest = getTabStateKey("stresstest");
}

function renderWhatIfSimulator(): void {
  if (!appData) return;
  const sel = document.getElementById("whatif-school-select") as HTMLSelectElement | null;
  const capSlider = document.getElementById("whatif-cap-slider") as HTMLInputElement | null;
  const p1Slider = document.getElementById("whatif-p1-slider") as HTMLInputElement | null;
  const outEl = document.getElementById("whatif-results");
  if (!sel || !capSlider || !p1Slider || !outEl) return;

  if (sel.options.length === 0) {
    const sorted = [...appData.schools]
      .filter((x) => x.kap > 0)
      .sort((a, b) => a.n.localeCompare(b.n, "cs"));
    sel.innerHTML = sorted
      .map((sc) => `<option value="${esc(sc.id)}">${esc(shortLabel(sc.n, 48))} (${esc(sc.ob)})</option>`)
      .join("");
  }
  if (!sel.dataset.userPicked && schoolById.has(selectedSchoolId)) {
    sel.value = selectedSchoolId;
  }
  const s = schoolById.get(sel.value) ?? schoolById.get(selectedSchoolId);
  if (!s) return;

  const yrTitle = document.getElementById("whatif-year-title");
  if (yrTitle) yrTitle.textContent = String(whatIfYear);

  const capAdjPct = Number(capSlider.value);
  const p1BoostPct = Number(p1Slider.value);
  const capLbl = document.getElementById("whatif-cap-label");
  const p1Lbl = document.getElementById("whatif-p1-label");
  if (capLbl) capLbl.textContent = fmtSigned(capAdjPct, 0, " %");
  if (p1Lbl) p1Lbl.textContent = fmtSigned(p1BoostPct, 0, " %");

  const baseCap = Math.max(s.kap, 1);
  const basePrij = Math.max(s.prij, 0);
  const adv = appData.advanced;
  const da8Pct =
    whatIfYear === 2040
      ? (adv?.da_multi_cohort_2040?.["8lete_age11"]?.da_total_chg_2040_pct ?? -4.67)
      : (adv?.da_multi_cohort_2035?.["8lete_age11"]?.da_total_chg_2035_pct ?? -2.55);
  const da6Pct =
    whatIfYear === 2040
      ? (adv?.da_multi_cohort_2040?.["6lete_age13"]?.da_total_chg_2040_pct ?? -5.86)
      : (adv?.da_multi_cohort_2035?.["6lete_age13"]?.da_total_chg_2035_pct ?? 0.08);
  const da9Raw = whatIfYear === 2040 ? (s.da40 ?? s.da35 ?? -26.72) : (s.da35 ?? 0);
  const p2_9Raw = whatIfYear === 2040 ? (s.p2_40 ?? s.p2_35 ?? null) : s.p2_35;

  const fields = s.f ?? [];
  const prij8 = fields.reduce((acc, f) => acc + (f[2] === 8 ? f[4] : 0), 0);
  const prij6 = fields.reduce((acc, f) => acc + (f[2] === 6 ? f[4] : 0), 0);
  const prij9 = Math.max(0, basePrij - prij8 - prij6);
  const isMixedGym = (prij8 > 0 || prij6 > 0) && prij9 > 0;
  const isPureMulti = (prij8 > 0 || prij6 > 0) && prij9 === 0;

  const p2Share = s.dep / 100;
  const da9Factor = 1 + da9Raw / 100;
  const p2_9Factor = p2_9Raw !== null ? 1 + p2_9Raw / 100 : Math.max(0.15, da9Factor - 0.15);
  const base9P2 = prij9 * p2Share;
  const sim9Tot = prij9 * da9Factor;
  const sim9P2 = base9P2 * p2_9Factor;
  const sim9P1 = Math.max(0, sim9Tot - sim9P2);

  const f8 = 1 + da8Pct / 100;
  const f6 = 1 + da6Pct / 100;
  const sim8P1 = prij8 * (1 - p2Share) * f8;
  const sim8P2 = prij8 * p2Share * f8;
  const sim6P1 = prij6 * (1 - p2Share) * f6;
  const sim6P2 = prij6 * p2Share * f6;

  const adjCap = Math.max(1, Math.round(baseCap * (1 + capAdjPct / 100)));
  const simDemandTarget = Math.max(
    0,
    (sim9P1 + sim8P1 + sim6P1) * (1 + p1BoostPct / 100) + (sim9P2 + sim8P2 + sim6P2)
  );
  const projPrij = Math.min(adjCap, Math.round(simDemandTarget));
  const occTarget = (projPrij / adjCap) * 100;
  const chgVs26 = basePrij > 0 ? ((projPrij / basePrij) - 1) * 100 : 0;
  const baselineBlended = basePrij > 0 ? ((sim9Tot + prij8 * f8 + prij6 * f6) / basePrij - 1) * 100 : da9Raw;
  const cohortNote = isMixedGym
    ? `Smíšené gymnázium (${fmtNum(prij9, 0)} z 9. r. + ${fmtNum(prij8 + prij6, 0)} víceletí)`
    : isPureMulti
      ? `Víceleté gymnázium (křivka ${prij8 >= prij6 ? "11letých" : "13letých"})`
      : `Základní DA ${whatIfYear} bez zásahu`;

  let riskBadge = "Stabilní";
  let riskCls = "is-low";
  let riskTip = `Při tomto nastavení by si škola v roce ${whatIfYear} udržela dobrou naplněnost ${fmtNum(occTarget, 1, " %")} (${fmtNum(projPrij, 0)} z ${fmtNum(adjCap, 0)} míst, ${fmtSigned(chgVs26, 1, " %")} oproti 2026) bez rizika výrazného propadu.`;
  if (occTarget < 75 || chgVs26 <= -15) {
    riskBadge = "Kritické riziko";
    riskCls = "is-high";
    riskTip = `Při tomto nastavení by škola v roce ${whatIfYear} naplnila jen ${fmtNum(occTarget, 1, " %")} kapacity (${fmtNum(projPrij, 0)} z ${fmtNum(adjCap, 0)} míst, změna ${fmtSigned(chgVs26, 1, " %")} oproti 2026). Hrozí výrazné nenaplnění tříd (kritický práh < 75 % nebo pokles ≤ −15 %).`;
  } else if (occTarget < 88 || chgVs26 <= -7) {
    riskBadge = "Zvýšené riziko";
    riskCls = "is-med";
    riskTip = `Při tomto nastavení by škola v roce ${whatIfYear} dosáhla naplněnosti ${fmtNum(occTarget, 1, " %")} (${fmtNum(projPrij, 0)} z ${fmtNum(adjCap, 0)} míst, ${fmtSigned(chgVs26, 1, " %")} oproti 2026). Vyplatí se hlídat naplněnost nebo upravit kapacitu.`;
  }

  outEl.innerHTML = `
    <div class="whatif-kpi">
      <span class="ft-kpi-lbl">Upravená kapacita ${whatIfYear}</span>
      <strong class="ft-kpi-val">${fmtNum(adjCap, 0)} míst</strong>
      <span class="ft-kpi-sub">Výchozí 2026: ${fmtNum(baseCap, 0)}</span>
    </div>
    <div class="whatif-kpi">
      <span class="ft-kpi-lbl">Projekce přijatých ${whatIfYear}</span>
      <strong class="ft-kpi-val">${fmtNum(projPrij, 0)} žáků</strong>
      <span class="ft-kpi-sub">Změna vs. 2026: ${fmtSigned(chgVs26, 1, " %")}</span>
    </div>
    <div class="whatif-kpi">
      <span class="ft-kpi-lbl">Naplněnost kapacity ${whatIfYear}</span>
      <strong class="ft-kpi-val">${fmtNum(occTarget, 1, " %")}</strong>
      <span class="ft-kpi-sub">Volných míst: ${fmtNum(Math.max(0, adjCap - projPrij), 0)}</span>
    </div>
    <div class="whatif-kpi">
      <span class="ft-kpi-lbl">Signál I&amp;W po zásahu ${tipIcon(riskTip, "Co znamená výsledek simulace I&W pro tuto školu")}</span>
      <div><span class="iw-badge ${riskCls}" data-tip="${esc(riskTip)}" tabindex="0">${riskBadge}</span></div>
      <span class="ft-kpi-sub">${cohortNote}: ${fmtSigned(baselineBlended, 1, " %")}</span>
    </div>
  `;
}

function csvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? "" : String(val);
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, "\"\"")}"` : s;
}

async function exportRegionalIwCsv(): Promise<void> {
  if (!appData) return;
  const regSel = document.getElementById("iw-export-region") as HTMLSelectElement | null;
  const sumEl = document.getElementById("iw-export-summary");
  const regionCode = regSel?.value || "ALL";
  if (!extendedEdges) {
    if (sumEl) sumEl.textContent = "Načítám 2024–2025 trajektorie…";
    await ensureExtendedEdges();
  }
  const rows = appData.schools
    .filter((s) => regionCode === "ALL" || s.kk === regionCode)
    .sort((a, b) => (a.da35 ?? 0) - (b.da35 ?? 0));

  const header = [
    "redizo",
    "nazev",
    "obec",
    "kraj",
    "zrizovatel",
    "archetyp",
    "prijati_2026",
    "n9_2026",
    "podil_p2plus_pct",
    "nsi_2026",
    "jpz_prichozi_2026",
    "da_2035_pct",
    "da_2040_pct",
    "iw_celkovy_stav",
    "iw_1_exp",
    "iw_1_detail",
    "iw_2_jpz_trend",
    "iw_2_detail",
    "iw_3_hhi",
    "iw_3_detail",
  ];
  const lines = [header.join(",")];
  let highCount = 0;
  let medCount = 0;
  for (const s of rows) {
    const iw = evaluateSchoolIW(s);
    if (iw.overallStatus === "high") highCount++;
    else if (iw.overallStatus === "med") medCount++;
    const s1 = iw.signals[0];
    const s2 = iw.signals[1];
    const s3 = iw.signals[2];
    lines.push(
      [
        s.id,
        s.n,
        s.ob,
        s.kn,
        s.z,
        s.arch,
        s.prij,
        s.n9 ?? "",
        s.dep,
        s.nsi,
        s.jpz_i ?? "",
        s.da35 ?? "",
        s.da40 ?? "",
        iw.overallBadge,
        s1?.badge ?? "",
        s1?.detail ?? "",
        s2?.badge ?? "",
        s2?.detail ?? "",
        s3?.badge ?? "",
        s3?.detail ?? "",
      ]
        .map(csvCell)
        .join(",")
    );
  }
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = regionCode === "ALL" ? "iw_registr_skol_CR_2026_2040.csv" : `iw_registr_${regionCode}_2026_2040.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  if (sumEl) {
    sumEl.textContent = `Exportováno ${fmtNum(rows.length, 0)} škol (${highCount} kritických, ${medCount} zvýšených).`;
  }
  showToast(`Stažen I&W registr (${rows.length} škol).`);
}

function setupTooltips(): void {
  const tipEl = document.getElementById("app-tooltip");
  if (!tipEl) return;

  let activeTrigger: HTMLElement | null = null;
  let pinnedTrigger: HTMLElement | null = null;

  const hideTooltip = (): void => {
    if (activeTrigger) {
      activeTrigger.classList.remove("is-open");
      activeTrigger.removeAttribute("aria-describedby");
    }
    activeTrigger = null;
    pinnedTrigger = null;
    tipEl.hidden = true;
    tipEl.textContent = "";
  };

  const showTooltip = (trigger: HTMLElement): void => {
    const text = trigger.dataset.tip;
    if (!text) return;
    if (activeTrigger && activeTrigger !== trigger) {
      activeTrigger.classList.remove("is-open");
      activeTrigger.removeAttribute("aria-describedby");
    }
    activeTrigger = trigger;
    trigger.classList.add("is-open");
    trigger.setAttribute("aria-describedby", "app-tooltip");

    tipEl.textContent = text;
    tipEl.hidden = false;
    tipEl.style.left = "0px";
    tipEl.style.top = "0px";

    const rect = trigger.getBoundingClientRect();
    const tipRect = tipEl.getBoundingClientRect();
    let top = rect.top - tipRect.height - 8;
    if (top < 8) {
      top = rect.bottom + 8;
    }
    const centeredLeft = rect.left + rect.width / 2 - tipRect.width / 2;
    const left = Math.max(10, Math.min(centeredLeft, window.innerWidth - tipRect.width - 10));

    tipEl.style.top = `${Math.round(top)}px`;
    tipEl.style.left = `${Math.round(left)}px`;
  };

  document.addEventListener("pointerover", (ev) => {
    if (ev.pointerType === "touch") return;
    const trigger = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-tip]");
    if (trigger && !pinnedTrigger) {
      showTooltip(trigger);
    }
  });

  document.addEventListener("pointerout", (ev) => {
    if (!activeTrigger || pinnedTrigger === activeTrigger) return;
    const related = ev.relatedTarget as Node | null;
    if (related && activeTrigger.contains(related)) return;
    if ((ev.target as HTMLElement | null)?.closest("[data-tip]") === activeTrigger) {
      hideTooltip();
    }
  });

  document.addEventListener("focusin", (ev) => {
    const trigger = (ev.target as HTMLElement | null)?.closest<HTMLElement>("[data-tip]");
    if (trigger) {
      showTooltip(trigger);
    }
  });

  document.addEventListener("focusout", (ev) => {
    if (!activeTrigger || pinnedTrigger === activeTrigger) return;
    const related = ev.relatedTarget as Node | null;
    if (related && activeTrigger.contains(related)) return;
    if ((ev.target as HTMLElement | null)?.closest("[data-tip]") === activeTrigger) {
      hideTooltip();
    }
  });

  document.addEventListener("click", (ev) => {
    const target = ev.target as HTMLElement | null;
    const trigger = target?.closest<HTMLElement>("[data-tip]");
    if (trigger) {
      ev.preventDefault();
      ev.stopPropagation();
      if (pinnedTrigger === trigger && !tipEl.hidden) {
        hideTooltip();
      } else {
        pinnedTrigger = trigger;
        showTooltip(trigger);
      }
      return;
    }
    if (pinnedTrigger || !tipEl.hidden) {
      hideTooltip();
    }
  });

  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") {
      hideTooltip();
    }
  });

  window.addEventListener("scroll", hideTooltip, true);
  window.addEventListener("resize", hideTooltip);
}

function setupGuideView(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-goto-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetTab = btn.dataset.gotoTab as TabId | undefined;
      if (targetTab) {
        selectTab(targetTab, "push");
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-scroll-to]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.scrollTo;
      if (targetId) {
        document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  });

  const filterInput = document.getElementById("glossary-filter") as HTMLInputElement | null;
  const countEl = document.getElementById("glossary-count");
  const tbody = document.querySelector<HTMLTableSectionElement>("#glossary-table tbody");
  if (!tbody) return;

  const rows = [...tbody.querySelectorAll<HTMLTableRowElement>("tr[data-glossary-row]")];
  const emptyRow = document.createElement("tr");
  emptyRow.id = "glossary-empty";
  emptyRow.hidden = true;
  emptyRow.innerHTML = `<td colspan="3" style="color:var(--ink-muted)">Žádná zkratka ani pojem neodpovídá hledanému výrazu.</td>`;
  tbody.appendChild(emptyRow);

  const updateGlossary = (): void => {
    const q = stripDiacritics((filterInput?.value ?? "").trim());
    let visible = 0;
    for (const row of rows) {
      const match = q.length === 0 || stripDiacritics(row.textContent ?? "").includes(q);
      row.hidden = !match;
      if (match) visible++;
    }
    emptyRow.hidden = visible > 0;
    if (countEl) {
      countEl.textContent =
        visible === rows.length
          ? `${rows.length} pojmů`
          : `Zobrazeno ${visible} z ${rows.length} pojmů`;
    }
  };

  filterInput?.addEventListener("input", updateGlossary);
  updateGlossary();
}

function wireControls(): void {
  setupTooltips();
  setupGuideView();

  document.querySelectorAll<HTMLButtonElement>(".nav-tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab as TabId | undefined;
      if (tab) selectTab(tab, "push");
    });
  });

  // Search autocomplete (Průzkumník školy)
  const searchInput = document.getElementById("school-search") as HTMLInputElement;
  const dropdown = document.getElementById("search-results") as HTMLDivElement;

  searchInput.addEventListener("input", () => {
    if (!appData) return;
    if (searchInput.value.trim().length < 2) {
      dropdown.hidden = true;
      return;
    }
    const matches = findSchoolMatches(searchInput.value, 12, true);
    if (matches.length === 0) {
      dropdown.innerHTML = `<div class="search-option"><span class="search-option-meta">Žádná odpovídající škola</span></div>`;
      dropdown.hidden = false;
      return;
    }
    dropdown.innerHTML = matches
      .map(
        ({ s, fieldNote }) => `
          <button type="button" class="search-option" data-sid="${esc(s.id)}">
            <span class="search-option-name">${esc(s.n)}</span>
            <span class="search-option-meta">${s.u ? `${esc(s.u)}, ` : ""}${esc(s.ob)} · ${esc(s.kn)} · ${esc(s.id)}${fieldNote ? ` · Obor ${esc(fieldNote)}` : ""}</span>
          </button>
        `
      )
      .join("");
    dropdown.hidden = false;

    dropdown.querySelectorAll<HTMLButtonElement>("[data-sid]").forEach((opt) => {
      opt.addEventListener("click", () => {
        const sid = opt.dataset.sid;
        dropdown.hidden = true;
        if (sid) selectSchool(sid);
      });
    });
  });

  // Search autocomplete (Mapa pozic škol highlight)
  const mapSearchInput = document.getElementById("map-school-search") as HTMLInputElement | null;
  const mapDropdown = document.getElementById("map-search-results") as HTMLDivElement | null;

  mapSearchInput?.addEventListener("input", () => {
    if (!appData || !mapDropdown) return;
    const raw = mapSearchInput.value.trim();
    if (raw.length === 0 && mapFocus !== "") {
      mapFocus = "";
      mapDropdown.hidden = true;
      renderScatterMap();
      syncUrl("push");
      return;
    }
    if (raw.length < 2) {
      mapDropdown.hidden = true;
      return;
    }
    const matches = findSchoolMatches(raw, 10, false);
    if (matches.length === 0) {
      mapDropdown.innerHTML = `<div class="search-option"><span class="search-option-meta">Žádná odpovídající škola</span></div>`;
      mapDropdown.hidden = false;
      return;
    }
    mapDropdown.innerHTML = matches
      .map(
        ({ s }) => `
          <button type="button" class="search-option" data-map-sid="${esc(s.id)}">
            <span class="search-option-name">${esc(s.n)}</span>
            <span class="search-option-meta">${s.u ? `${esc(s.u)}, ` : ""}${esc(s.ob)} · ${esc(s.kn)} · ${esc(s.id)}</span>
          </button>
        `
      )
      .join("");
    mapDropdown.hidden = false;

    mapDropdown.querySelectorAll<HTMLButtonElement>("[data-map-sid]").forEach((opt) => {
      opt.addEventListener("click", () => {
        const sid = opt.dataset.mapSid;
        mapDropdown.hidden = true;
        if (sid) {
          mapFocus = sid;
          const fs = schoolById.get(sid);
          if (mapSearchInput && fs) mapSearchInput.value = formatSchoolLabel(fs);
          renderScatterMap();
          syncUrl("push");
        }
      });
    });
  });

  mapSearchInput?.addEventListener("search", () => {
    if (mapSearchInput.value.trim() === "" && mapFocus !== "") {
      mapFocus = "";
      if (mapDropdown) mapDropdown.hidden = true;
      renderScatterMap();
      syncUrl("push");
    }
  });

  const geoSearchInput = document.getElementById("geo-city-search") as HTMLInputElement | null;
  const geoDropdown = document.getElementById("geo-city-results") as HTMLDivElement | null;

  geoSearchInput?.addEventListener("input", () => {
    if (!appData || !geoDropdown) return;
    const raw = geoSearchInput.value.trim();
    if (raw.length === 0 && geoCity !== "") {
      geoCity = "";
      geoHoverCityIdx = null;
      geoDropdown.hidden = true;
      renderGeoMap();
      syncUrl("push");
      return;
    }
    if (raw.length < 2) {
      geoDropdown.hidden = true;
      return;
    }
    const q = stripDiacritics(raw);
    const cityMap = new Map<string, { ob: string; kn: string; count: number }>();
    for (const s of appData.schools) {
      if (stripDiacritics(s.ob).includes(q) || stripDiacritics(s.kn).includes(q)) {
        const cur = cityMap.get(s.ob);
        if (cur) {
          cur.count += 1;
        } else {
          cityMap.set(s.ob, { ob: s.ob, kn: s.kn, count: 1 });
        }
      }
    }
    const matches = [...cityMap.values()]
      .sort((a, b) => {
        const aStarts = stripDiacritics(a.ob).startsWith(q) ? 0 : 1;
        const bStarts = stripDiacritics(b.ob).startsWith(q) ? 0 : 1;
        if (aStarts !== bStarts) return aStarts - bStarts;
        return b.count - a.count;
      })
      .slice(0, 12);

    if (matches.length === 0) {
      geoDropdown.innerHTML = `<div class="search-option"><span class="search-option-meta">Žádná odpovídající obec</span></div>`;
      geoDropdown.hidden = false;
      return;
    }
    geoDropdown.innerHTML = matches
      .map(
        (m) => `
          <button type="button" class="search-option" data-geo-opt="${esc(m.ob)}">
            <span class="search-option-name">${esc(m.ob)}</span>
            <span class="search-option-meta">${esc(m.kn)} · ${fmtNum(m.count, 0)} šk.</span>
          </button>
        `
      )
      .join("");
    geoDropdown.hidden = false;

    geoDropdown.querySelectorAll<HTMLButtonElement>("[data-geo-opt]").forEach((opt) => {
      opt.addEventListener("click", () => {
        const cname = opt.dataset.geoOpt;
        geoDropdown.hidden = true;
        if (cname) {
          geoCity = cname;
          geoHoverCityIdx = null;
          geoSearchInput.value = cname;
          syncControlsFromState();
          renderGeoMap();
          syncUrl("push");
        }
      });
    });
  });

  geoSearchInput?.addEventListener("search", () => {
    if (geoSearchInput.value.trim() === "" && geoCity !== "") {
      geoCity = "";
      geoHoverCityIdx = null;
      if (geoDropdown) geoDropdown.hidden = true;
      renderGeoMap();
      syncUrl("push");
    }
  });

  document.addEventListener("click", (ev) => {
    const target = ev.target as Node;
    if (!searchInput.contains(target) && !dropdown.contains(target)) {
      dropdown.hidden = true;
    }
    if (mapSearchInput && mapDropdown && !mapSearchInput.contains(target) && !mapDropdown.contains(target)) {
      mapDropdown.hidden = true;
    }
    if (geoSearchInput && geoDropdown && !geoSearchInput.contains(target) && !geoDropdown.contains(target)) {
      geoDropdown.hidden = true;
    }
  });

  document.getElementById("explorer-layer")?.addEventListener("change", (e) => {
    currentLayer = (e.target as HTMLSelectElement).value as LayerKey;
    renderExplorer();
    syncUrl("push");
  });
  document.getElementById("explorer-year")?.addEventListener("change", (e) => {
    currentYear = (e.target as HTMLSelectElement).value as YearKey;
    renderExplorer();
    syncUrl("push");
  });
  document.getElementById("explorer-round")?.addEventListener("change", (e) => {
    currentRound = (e.target as HTMLSelectElement).value as RoundKey;
    renderExplorer();
    syncUrl("push");
  });
  document.getElementById("explorer-field")?.addEventListener("change", (e) => {
    currentField = (e.target as HTMLSelectElement).value || "ALL";
    syncControlsFromState();
    renderExplorer();
    syncUrl("push");
  });
  document.getElementById("explorer-field-clear")?.addEventListener("click", () => {
    if (currentField === "ALL") return;
    currentField = "ALL";
    syncControlsFromState();
    renderExplorer();
    syncUrl("push");
  });

  document.getElementById("geo-layer")?.addEventListener("change", (e) => {
    geoLayer = (e.target as HTMLSelectElement).value as LayerKey;
    renderGeoMap();
    syncUrl("push");
  });
  document.getElementById("geo-year")?.addEventListener("change", (e) => {
    geoYear = (e.target as HTMLSelectElement).value as YearKey;
    renderGeoMap();
    syncUrl("push");
  });
  document.getElementById("geo-round")?.addEventListener("change", (e) => {
    geoRound = (e.target as HTMLSelectElement).value as RoundKey;
    renderGeoMap();
    syncUrl("push");
  });
  document.getElementById("geo-corridors-mode")?.addEventListener("change", (e) => {
    geoCorridorsMode = (e.target as HTMLSelectElement).value as GeoCorridorsMode;
    renderGeoMap();
  });
  document.getElementById("geo-sector")?.addEventListener("change", (e) => {
    geoSector = (e.target as HTMLSelectElement).value;
    populateKkovSelect(geoSector, "geo-kkov");
    if (geoKkov !== "ALL") {
      const cat = kkovByCode.get(geoKkov);
      if (geoSector !== "ALL" && (!cat || cat.m !== geoSector)) {
        geoKkov = "ALL";
      }
    }
    const geoKkovEl = document.getElementById("geo-kkov") as HTMLSelectElement | null;
    if (geoKkovEl) geoKkovEl.value = geoKkov;
    renderGeoMap();
    syncUrl("push");
  });
  document.getElementById("geo-kkov")?.addEventListener("change", (e) => {
    geoKkov = (e.target as HTMLSelectElement).value;
    renderGeoMap();
    syncUrl("push");
  });
  document.getElementById("geo-field-clear")?.addEventListener("click", () => {
    if (!isGeoFieldFiltered()) return;
    geoSector = "ALL";
    geoKkov = "ALL";
    syncControlsFromState();
    renderGeoMap();
    syncUrl("push");
  });
  document.getElementById("geo-city-clear")?.addEventListener("click", () => {
    if (geoCity === "") return;
    geoCity = "";
    geoHoverCityIdx = null;
    syncControlsFromState();
    renderGeoMap();
    syncUrl("push");
  });
  document.querySelectorAll<HTMLButtonElement>("[data-geo-zoom]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const act = btn.dataset.geoZoom as "in" | "out" | "reset" | undefined;
      if (act) stepGeoZoom(act);
    });
  });

  document.querySelectorAll<HTMLButtonElement>(".traj-mode-btn[data-traj-scope]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const scope = btn.dataset.trajScope as TrajectoryScope | undefined;
      if (!scope || scope === trajectoryScope) return;
      trajectoryScope = scope;
      document.querySelectorAll<HTMLButtonElement>(".traj-mode-btn[data-traj-scope]").forEach((b) => {
        const active = b.dataset.trajScope === trajectoryScope;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      const cur = schoolById.get(selectedSchoolId);
      if (cur) renderSchoolTrajectory(cur);
    });
  });

  document.querySelectorAll<HTMLButtonElement>(".traj-zoom-btn[data-traj-zoom]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const dir = btn.dataset.trajZoom as "in" | "out" | undefined;
      if (dir) stepTrajectoryZoom(dir);
    });
  });

  document.querySelectorAll<HTMLButtonElement>(".traj-mode-btn[data-traj-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.trajMode as TrajectoryMode | undefined;
      if (!mode || mode === trajectoryMode) return;
      trajectoryMode = mode;
      document.querySelectorAll<HTMLButtonElement>(".traj-mode-btn[data-traj-mode]").forEach((b) => {
        const active = b.dataset.trajMode === trajectoryMode;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", String(active));
      });
      const cur = schoolById.get(selectedSchoolId);
      if (cur) renderSchoolTrajectory(cur);
    });
  });

  document.getElementById("trajectory-panel")?.addEventListener("toggle", (e) => {
    const det = e.currentTarget as HTMLDetailsElement;
    if (det.open) {
      const cur = schoolById.get(selectedSchoolId);
      if (cur) renderSchoolTrajectory(cur);
    }
  });

  document.getElementById("trajectory-open-map")?.addEventListener("click", () => {
    mapFocus = selectedSchoolId;
    mapYear = currentYear;
    mapRegion = "ALL";
    mapFounder = "ALL";
    mapArch = "ALL";
    mapSector = "ALL";
    mapKkov = "ALL";
    syncControlsFromState();
    selectTab("map", "push");
  });
  document.getElementById("flows-year")?.addEventListener("change", (e) => {
    flowsYear = (e.target as HTMLSelectElement).value as YearKey;
    renderRegionsAndSectors();
    syncUrl("push");
  });
  document.getElementById("flows-round")?.addEventListener("change", (e) => {
    flowsRound = (e.target as HTMLSelectElement).value as RoundKey;
    renderRegionsAndSectors();
    syncUrl("push");
  });
  document.querySelectorAll<HTMLButtonElement>("[data-ft-scope]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const scope = btn.dataset.ftScope as FtScope | undefined;
      if (!scope) return;
      ftScope = scope;
      document.querySelectorAll<HTMLButtonElement>("[data-ft-scope]").forEach((b) => {
        b.classList.toggle("active", b.dataset.ftScope === ftScope);
      });
      renderFieldsTrendsTable();
    });
  });
  document.getElementById("ft-mat-filter")?.addEventListener("change", (e) => {
    ftMat = (e.target as HTMLSelectElement).value as FtMatFilter;
    renderFieldsTrendsTable();
  });
  document.getElementById("ft-sort")?.addEventListener("change", (e) => {
    ftSort = (e.target as HTMLSelectElement).value as FtSort;
    renderFieldsTrendsTable();
  });
  document.getElementById("ft-search")?.addEventListener("input", (e) => {
    ftQuery = (e.target as HTMLInputElement).value;
    renderFieldsTrendsTable();
  });
  document.getElementById("map-year")?.addEventListener("change", (e) => {
    mapYear = (e.target as HTMLSelectElement).value as YearKey;
    renderScatterMap();
    syncUrl("push");
  });
  document.getElementById("map-region")?.addEventListener("change", (e) => {
    mapRegion = (e.target as HTMLSelectElement).value;
    renderScatterMap();
    syncUrl("push");
  });
  document.getElementById("map-founder")?.addEventListener("change", (e) => {
    mapFounder = (e.target as HTMLSelectElement).value;
    renderScatterMap();
    syncUrl("push");
  });
  document.getElementById("map-arch")?.addEventListener("change", (e) => {
    mapArch = (e.target as HTMLSelectElement).value;
    renderScatterMap();
    syncUrl("push");
  });
  document.getElementById("map-sector")?.addEventListener("change", (e) => {
    mapSector = (e.target as HTMLSelectElement).value;
    populateKkovSelect(mapSector);
    if (mapKkov !== "ALL") {
      const cat = kkovByCode.get(mapKkov);
      if (mapSector !== "ALL" && (!cat || cat.m !== mapSector)) {
        mapKkov = "ALL";
      }
    }
    const mapKkovEl = document.getElementById("map-kkov") as HTMLSelectElement | null;
    if (mapKkovEl) mapKkovEl.value = mapKkov;
    renderScatterMap();
    syncUrl("push");
  });
  document.getElementById("map-kkov")?.addEventListener("change", (e) => {
    mapKkov = (e.target as HTMLSelectElement).value;
    renderScatterMap();
    syncUrl("push");
  });
  document.getElementById("map-reset-filters")?.addEventListener("click", () => {
    mapRegion = "ALL";
    mapFounder = "ALL";
    mapArch = "ALL";
    mapSector = "ALL";
    mapKkov = "ALL";
    syncControlsFromState();
    renderScatterMap();
    syncUrl("push");
  });
  const stressSlider = document.getElementById("stress-year-slider");
  stressSlider?.addEventListener("input", (e) => {
    stressYear = Number((e.target as HTMLInputElement).value);
    const lbl = document.getElementById("stress-year-label");
    if (lbl) lbl.textContent = String(stressYear);
    renderStressTest();
    syncUrl("replace");
  });
  stressSlider?.addEventListener("change", () => {
    syncUrl("push");
  });
  document.getElementById("whatif-school-select")?.addEventListener("change", (e) => {
    (e.target as HTMLSelectElement).dataset.userPicked = "1";
    renderWhatIfSimulator();
  });
  document.getElementById("whatif-cap-slider")?.addEventListener("input", () => {
    renderWhatIfSimulator();
  });
  document.getElementById("whatif-p1-slider")?.addEventListener("input", () => {
    renderWhatIfSimulator();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-whatif-year]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const yr = Number(btn.dataset.whatifYear) === 2040 ? 2040 : 2035;
      if (yr === whatIfYear) return;
      whatIfYear = yr;
      document.querySelectorAll<HTMLButtonElement>("[data-whatif-year]").forEach((b) => {
        const active = Number(b.dataset.whatifYear) === whatIfYear;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      });
      renderWhatIfSimulator();
    });
  });
  document.getElementById("btn-export-iw-csv")?.addEventListener("click", () => {
    void exportRegionalIwCsv();
  });

  document.getElementById("btn-share-url")?.addEventListener("click", () => {
    void copyShareUrl();
  });

  document.getElementById("btn-export-ego-png")?.addEventListener("click", () => {
    const s = schoolById.get(selectedSchoolId);
    exportSigmaPng(sigmaInstance, {
      filename: `ego-sit-${selectedSchoolId}-${currentYear}.png`,
      title: `Ego-síť školy: ${s ? formatSchoolLabel(s) : selectedSchoolId}`,
      subtitle: `${LAYER_LABELS[currentLayer] ?? currentLayer} · ${formatPeriodLabel(currentYear, currentRound)}${currentField !== "ALL" ? ` · obor ${currentField}` : ""}`,
      legendItems: [
        { label: "Příchozí zdroje přelivu", color: "#0F4C5C" },
        { label: "Vybraná škola", color: "#141B24" },
        { label: "Odchozí cíle přelivu", color: "#C85A32" },
      ],
    });
  });

  document.getElementById("btn-export-trajectory-png")?.addEventListener("click", () => {
    const s = schoolById.get(selectedSchoolId);
    void exportEChartsPng(trajectoryChart, {
      filename: `trajektorie-${selectedSchoolId}.png`,
      title: `Trajektorie pozice v čase (2024–2026): ${s ? shortLabel(s.n, 48) : selectedSchoolId}`,
      subtitle: `Mapa NSI × příchozí JPZ · režim ${trajectoryMode === "delta" ? "Δ od mediánu" : "surové body"} · rozsah ${trajectoryScope === "detail" ? "detail školy" : "celá ČR"}`,
    });
  });

  document.getElementById("btn-export-sankey-png")?.addEventListener("click", () => {
    void exportEChartsPng(sankeyChart, {
      filename: `sankey-obory-${flowsYear}-k${flowsRound}.png`,
      title: "Mezioborový Sankey diagram realizovaného přelivu (Top 22 toků)",
      subtitle: `Období: ${formatPeriodLabel(flowsYear, flowsRound)} · Vrstva 2`,
    });
  });

  document.getElementById("btn-export-fields-trends-png")?.addEventListener("click", () => {
    void exportEChartsPng(fieldsTrendsChart, {
      filename: "obory-min-jpz-2024-2026.png",
      title: "Oborový přehled: medián a rozpětí min. JPZ přijatých (2024–2026, 1. kolo)",
      subtitle: "Nejnižší skóre JPZ (ČJ + MA, 0–100 b.) bez školní části",
      legendItems: [
        { label: "Medián min. 2024", color: "#64748B" },
        { label: "Medián min. 2025", color: "#D98E2B" },
        { label: "Medián min. 2026", color: "#0F4C5C" },
        { label: "Průměr JPZ 2026", color: "#C85A32" },
      ],
    });
  });

  document.getElementById("btn-export-balance-png")?.addEventListener("click", () => {
    void exportEChartsPng(regionsBalanceChart, {
      filename: `bilance-kraju-${flowsYear}-k${flowsRound}.png`,
      title: "Čistá mezikrajská bilance všech 14 krajů ČR",
      subtitle: `Období: ${formatPeriodLabel(flowsYear, flowsRound)} · Export vs. import přelivů`,
    });
  });

  document.getElementById("btn-export-geomap-png")?.addEventListener("click", () => {
    const fieldLbl = getGeoFieldLabel(false);
    void exportEChartsPng(geoChart, {
      filename: `mapa-cr-prelivy-${geoYear}-k${geoRound}${geoKkov !== "ALL" ? `-${geoKkov.replace(/[^0-9A-Za-z]+/g, "")}` : ""}.png`,
      title: "Meziměstská mapa přelivů uchazečů v ČR",
      subtitle: `${geoCity ? `Město: ${geoCity} · ` : ""}${fieldLbl ? `Obor: ${fieldLbl} · ` : ""}${LAYER_LABELS[geoLayer] ?? geoLayer} · ${formatPeriodLabel(geoYear, geoRound)}`,
      legendItems: [
        { label: "Čistý exportér", color: "#0F4C5C" },
        { label: "Vyvážený uzel", color: "#D98E2B" },
        { label: "Čistý příjemce", color: "#C85A32" },
      ],
    });
  });

  document.getElementById("btn-export-scatter-png")?.addEventListener("click", () => {
    const parts = [
      `Ročník ${mapYear === "ALL" ? "2024–2026" : mapYear}`,
      mapRegion !== "ALL" ? KRAJ_NAMES[mapRegion] ?? mapRegion : "celá ČR",
    ];
    if (mapFounder !== "ALL") parts.push(mapFounder);
    if (mapArch !== "ALL") parts.push(mapArch);
    if (mapSector !== "ALL") parts.push(mapSector);
    void exportEChartsPng(scatterChart, {
      filename: `mapa-pozic-nsi-jpz-${mapYear}.png`,
      title: "Mapa pozic středních škol ČR (NSI × příchozí JPZ)",
      subtitle: parts.join(" · "),
      legendItems: MAP_ARCH_ORDER.map((a) => ({
        label: a,
        color: ARCHETYPE_COLORS[a] ?? "#64748B",
      })),
    });
  });

  document.getElementById("btn-export-stress-regions-png")?.addEventListener("click", () => {
    void exportEChartsPng(stressRegionsChart, {
      filename: `stres-test-kraje-${stressYear}.png`,
      title: `Demografický stres-test 14 krajů v roce ${stressYear} vs. 2026`,
      subtitle: "Porovnání kohorty 15letých ČSÚ a simulace Deferred Acceptance (celkem vs. P2+)",
      legendItems: [
        { label: "ČSÚ 15letí", color: "#64748B" },
        { label: "DA všichni přijatí", color: "#0F4C5C" },
        { label: "DA přeliv P2+", color: "#C85A32" },
      ],
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-csu-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode = btn.dataset.csuMode as "variants" | "cohorts" | undefined;
      if (!mode || mode === stressCsuMode) return;
      stressCsuMode = mode;
      document.querySelectorAll<HTMLButtonElement>("[data-csu-mode]").forEach((b) => {
        const active = b.dataset.csuMode === stressCsuMode;
        b.classList.toggle("is-active", active);
        b.setAttribute("aria-pressed", active ? "true" : "false");
      });
      renderStressCsuChart();
    });
  });

  document.getElementById("btn-export-csu-national-png")?.addEventListener("click", () => {
    void exportEChartsPng(csuNationalChart, {
      filename: stressCsuMode === "cohorts" ? "csu-kohorty-11-13-15-2024-2040.png" : "csu-projekce-15leti-2024-2040.png",
      title:
        stressCsuMode === "cohorts"
          ? "Srovnání tří věkových kohort ČSÚ 2024–2040 (11 / 13 / 15 let)"
          : "Národní demografická projekce ČSÚ 2024–2040 (kohorta 15letých)",
      subtitle:
        stressCsuMode === "cohorts"
          ? "Krajský součet ČSÚ 130052-24 pro 8letá (11), 6letá (13) a 4leté obory (15 let)"
          : "Střední, nízká a vysoká varianta projekce ČSÚ",
    });
  });

  document.getElementById("btn-export-founders-png")?.addEventListener("click", () => {
    void exportEChartsPng(foundersChart, {
      filename: "srovnani-zrizovatelu-2026-2035.png",
      title: "Srovnání podle zřizovatele (Veřejný / Soukromý / Církevní)",
      subtitle: "Podíl přijatých z P2+ (2026) vs. dopad demografické projekce 2035",
      legendItems: [
        { label: "Veřejný", color: FOUNDER_COLORS["Veřejný"] },
        { label: "Soukromý", color: FOUNDER_COLORS["Soukromý"] },
        { label: "Církevní", color: FOUNDER_COLORS["Církevní"] },
      ],
    });
  });

  window.addEventListener("popstate", () => {
    if (!appData) return;
    const nextState = parseUrlState(
      window.location.search,
      validSchoolIds,
      validRegionCodes,
      validSectors,
      validKkovCodes,
      validCityNames,
      selectedSchoolId
    );
    applyUrlState(nextState);
    selectTab(currentTab, "none");
    trackPageView(window.location.href, document.title);
  });

  const siteHeader = document.querySelector<HTMLElement>(".site-header");
  let lastScrollY = window.scrollY || 0;
  window.addEventListener(
    "scroll",
    () => {
      if (!siteHeader) return;
      if (window.innerWidth > 768) {
        siteHeader.classList.remove("is-compact");
        return;
      }
      const y = window.scrollY || 0;
      if (y > 72 && y > lastScrollY + 8) {
        siteHeader.classList.add("is-compact");
      } else if (y < 24 || y < lastScrollY - 14) {
        siteHeader.classList.remove("is-compact");
      }
      lastScrollY = y;
    },
    { passive: true }
  );

  window.addEventListener("beforeprint", () => {
    if (document.body.classList.contains("is-printing-school-report")) return;
    document.querySelectorAll<HTMLDetailsElement>(".inspector-section").forEach((det) => {
      if (!det.open && det.dataset.preprintOpen === undefined) {
        det.dataset.preprintOpen = "0";
        det.open = true;
      }
    });
  });

  window.addEventListener("afterprint", () => {
    if (document.body.classList.contains("is-printing-school-report")) {
      document.body.classList.remove("is-printing-school-report");
      const root = document.getElementById("print-report-root");
      if (root) root.innerHTML = "";
      syncDocumentTitle();
    }
    document.querySelectorAll<HTMLDetailsElement>(".inspector-section").forEach((det) => {
      if (det.dataset.preprintOpen !== undefined) {
        det.open = det.dataset.preprintOpen === "1";
        delete det.dataset.preprintOpen;
      }
    });
  });

  window.addEventListener("resize", () => {
    if (siteHeader && window.innerWidth > 768) {
      siteHeader.classList.remove("is-compact");
    }
    if (resizeRafId !== null) return;
    resizeRafId = window.requestAnimationFrame(() => {
      resizeRafId = null;
      resizeActiveTabCharts(currentTab);
    });
  });
}

function pickRandomRichSchoolId(schools: SchoolRecord[]): string {
  const rich = schools.filter((s) => s.ro + s.ri >= 25 && s.jpz_i !== null);
  const pool = rich.length > 0 ? rich : schools;
  if (pool.length === 0) return DEFAULT_STATE.school;
  return pool[Math.floor(Math.random() * pool.length)].id;
}

function scheduleBackgroundPrefetch(): void {
  const startPrefetch = () => {
    void loadEcharts();
    void ensureExtendedEdges()
      .then((ext) => {
        if (!ext || currentTab !== "explorer") return;
        const cur = schoolById.get(selectedSchoolId) ?? appData?.schools[0];
        if (!cur) return;
        if (currentRound === "1" && currentYear !== "ALL" && currentField === "ALL") {
          populateExplorerFieldSelect(cur);
          renderInspector(
            cur,
            lastExplorerInEdges.slice(0, 14),
            lastExplorerOutEdges.slice(0, 14),
            lastExplorerInEdges.length,
            lastExplorerOutEdges.length
          );
          renderSchoolTrajectory(cur);
          tabRenderKeys.explorer = getTabStateKey("explorer");
        } else {
          renderExplorer();
        }
      })
      .finally(() => {
        const ric = (
          window as unknown as {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
          }
        ).requestIdleCallback;
        if (ric) {
          ric(
            () => {
              void ensureR1ExtraEdges();
            },
            { timeout: 1500 }
          );
        } else {
          window.setTimeout(() => {
            void ensureR1ExtraEdges();
          }, 250);
        }
      });
  };

  window.requestAnimationFrame(() => {
    window.setTimeout(startPrefetch, 80);
  });
}

async function init(): Promise<void> {
  wireControls();
  const loading = document.getElementById("loading-banner");
  try {
    const resp = await fetch(`./data/app_data_core.json?v=${__APP_DATA_CORE_HASH__}`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    appData = (await resp.json()) as AppData;
    schoolById = new Map(appData.schools.map((s) => [s.id, s]));
    validSchoolIds = new Set(schoolById.keys());
    validRegionCodes = new Set(appData.kraje.map((k) => k.kraj_kod));
    validCityNames = new Set(appData.schools.map((s) => s.ob));

    const catalog = appData.kkov_catalog ?? [];
    kkovByCode = new Map(catalog.map((item) => [item.k, item]));
    validKkovCodes = new Set(kkovByCode.keys());
    validSectors = new Set(catalog.map((item) => item.m));

    // Populate region dropdown on scatter map and I&W export before restoring URL state
    const mapRegionEl = document.getElementById("map-region") as HTMLSelectElement | null;
    const iwExportRegionEl = document.getElementById("iw-export-region") as HTMLSelectElement | null;
    const sortedKraje = [...appData.kraje].sort((a, b) => a.kraj_nazev.localeCompare(b.kraj_nazev, "cs"));
    for (const targetSel of [mapRegionEl, iwExportRegionEl]) {
      if (!targetSel) continue;
      sortedKraje.forEach((k) => {
        const opt = document.createElement("option");
        opt.value = k.kraj_kod;
        opt.textContent = k.kraj_nazev;
        targetSel.appendChild(opt);
      });
    }

    const mapSectorEl = document.getElementById("map-sector") as HTMLSelectElement | null;
    const geoSectorEl = document.getElementById("geo-sector") as HTMLSelectElement | null;
    const sortedSectors = [...validSectors].sort((a, b) => a.localeCompare(b, "cs"));
    if (mapSectorEl) {
      sortedSectors.forEach((sec) => {
        const opt = document.createElement("option");
        opt.value = sec;
        opt.textContent = sec;
        mapSectorEl.appendChild(opt);
      });
    }
    if (geoSectorEl) {
      sortedSectors.forEach((sec) => {
        const opt = document.createElement("option");
        opt.value = sec;
        opt.textContent = sec;
        geoSectorEl.appendChild(opt);
      });
    }
    populateKkovSelect("ALL", "map-kkov");
    populateKkovSelect("ALL", "geo-kkov");

    const initialState = parseUrlState(
      window.location.search,
      validSchoolIds,
      validRegionCodes,
      validSectors,
      validKkovCodes,
      validCityNames,
      pickRandomRichSchoolId(appData.schools)
    );
    applyUrlState(initialState);

    if (loading) loading.hidden = true;
    selectTab(currentTab, "replace");
    scheduleBackgroundPrefetch();
    trackPageView(window.location.href, document.title);
  } catch (err) {
    hideGraphLoader();
    if (loading) {
      loading.hidden = false;
      loading.classList.add("is-error");
      loading.textContent = `Chyba při načítání datové sady: ${String(err)}`;
    }
  }
}

init();
