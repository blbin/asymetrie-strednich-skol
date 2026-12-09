import { echarts } from "./echarts";
import { EXPORT_ATTRIBUTION } from "./exportUtils";
import {
  ARCH_ORDER,
  ARCHETYPE_TIPS,
  FORMA_LABELS,
  JPZ_MIN_TOOLTIP,
  LAYER_LABELS,
  esc,
  fmtJpzMin,
  fmtNum,
  fmtSigned,
  formatPeriodLabel,
  formatSchoolLabel,
  isValidMetric,
  jpzBreakdownText,
  shortLabel,
} from "./shared";
import type {
  AppData,
  CityFlowsData,
  EdgeTuple,
  ExtendedEdgesData,
  FieldLayerData,
  FieldTrendRow,
  LayerKey,
  RoundKey,
  SchoolFieldTuple,
  SchoolRecord,
  YearKey,
} from "./types";

export interface SchoolReportInput {
  school: SchoolRecord;
  appData: AppData;
  schoolById: Map<string, SchoolRecord>;
  extendedEdges: ExtendedEdgesData | null;
  cityFlows: CityFlowsData | null;
  v2FieldEdges: FieldLayerData | null;
  activeField: string;
  currentLayer: LayerKey;
  currentYear: YearKey;
  currentRound: RoundKey;
  activeInEdges: EdgeTuple[];
  activeOutEdges: EdgeTuple[];
  sigmaImageUrl: string | null;
  shareUrl: string;
  getKkovName: (code: string) => string;
  getKkovMacro: (code: string) => string | undefined;
}

interface YearSummaryRow {
  year: YearKey;
  label: string;
  kap: number | null;
  prij: number | null;
  dep: number | null;
  nsi: number | null;
  jpzIn: number | null;
  cjIn: number | null;
  maIn: number | null;
  median: number;
  delta: number | null;
  roRi: number;
  ri: number;
  arch: string;
  plottable: boolean;
}

interface IwSignal {
  title: string;
  status: "high" | "med" | "low" | "na";
  badge: string;
  detail: string;
}

function getMedianJpz(appData: AppData, ext: ExtendedEdgesData | null, yr: YearKey): number {
  const fallback = appData.meta.median_real_in_jpz ?? 44.73;
  if (yr === "2026") return fallback;
  return ext?.median_jpz_by_year?.[yr] ?? fallback;
}

function resolveYearRow(
  s: SchoolRecord,
  appData: AppData,
  ext: ExtendedEdgesData | null,
  yr: YearKey
): YearSummaryRow {
  const label = yr === "ALL" ? "2024–2026 (souhrn)" : `${yr} · 1. kolo`;
  const median = getMedianJpz(appData, ext, yr);

  if (yr === "2026") {
    const roRi = s.ro + s.ri;
    const jpzIn = s.jpz_i;
    return {
      year: yr,
      label,
      kap: s.kap,
      prij: s.prij,
      dep: s.dep,
      nsi: s.nsi,
      jpzIn,
      cjIn: s.cj_i ?? null,
      maIn: s.ma_i ?? null,
      median,
      delta: jpzIn !== null ? +(jpzIn - median).toFixed(1) : null,
      roRi,
      ri: s.ri,
      arch: s.arch,
      plottable: jpzIn !== null && roRi > 0,
    };
  }

  const st = ext?.school_stats?.["1"]?.[yr]?.[s.id];
  if (!st) {
    return {
      year: yr,
      label,
      kap: null,
      prij: null,
      dep: null,
      nsi: null,
      jpzIn: null,
      cjIn: null,
      maIn: null,
      median,
      delta: null,
      roRi: 0,
      ri: 0,
      arch: s.arch,
      plottable: false,
    };
  }
  const archIdx = st[6];
  const arch =
    archIdx !== null && archIdx >= 0 && archIdx < ARCH_ORDER.length ? ARCH_ORDER[archIdx] : s.arch;
  const nsi = st[3];
  const jpzIn = st[4];
  const roRi = st[5];
  return {
    year: yr,
    label,
    kap: st[0],
    prij: st[1],
    dep: st[2],
    nsi,
    jpzIn,
    cjIn: st[7] ?? null,
    maIn: st[8] ?? null,
    median,
    delta: jpzIn !== null ? +(jpzIn - median).toFixed(1) : null,
    roRi,
    ri: st[9] ?? Math.round(roRi / 2),
    arch,
    plottable: nsi !== null && jpzIn !== null && roRi > 0,
  };
}

function formatJpzWithBreakdown(
  val: number | null | undefined,
  cj: number | null | undefined,
  ma: number | null | undefined,
  decimals = 1
): string {
  if (!isValidMetric(val)) return "—";
  const main = fmtNum(val, decimals, " b.");
  if (isValidMetric(cj) && isValidMetric(ma)) {
    return `${main} <span class="pr-sub-inline">(ČJ ${fmtNum(cj, 1)} / MA ${fmtNum(ma, 1)})</span>`;
  }
  return main;
}

function renderOffscreenChartPng(
  width: number,
  height: number,
  buildOption: () => Record<string, unknown>
): string | null {
  if (typeof document === "undefined") return null;
  const el = document.createElement("div");
  el.style.position = "fixed";
  el.style.left = "-10000px";
  el.style.top = "0";
  el.style.width = `${width}px`;
  el.style.height = `${height}px`;
  el.style.pointerEvents = "none";
  el.style.background = "#ffffff";
  document.body.appendChild(el);

  let chart: ReturnType<typeof echarts.init> | null = null;
  try {
    chart = echarts.init(el, undefined, { renderer: "canvas", width, height });
    chart.setOption({
      animation: false,
      ...buildOption(),
    });
    return chart.getDataURL({
      type: "png",
      pixelRatio: 2,
      backgroundColor: "#ffffff",
    });
  } catch {
    return null;
  } finally {
    if (chart) {
      chart.dispose();
    }
    if (el.parentNode) {
      el.parentNode.removeChild(el);
    }
  }
}

function renderPrintTrajectoryPng(
  school: SchoolRecord,
  appData: AppData,
  annualRows: YearSummaryRow[]
): string | null {
  const plottable = annualRows.filter((r) => r.plottable && r.nsi !== null && r.delta !== null);
  if (plottable.length === 0) return null;

  const med26 = appData.meta.median_real_in_jpz ?? 44.73;
  const bgPoints: [number, number][] = [];
  for (const s of appData.schools) {
    if (s.ro + s.ri >= 5 && s.jpz_i !== null) {
      bgPoints.push([s.nsi, +(s.jpz_i - med26).toFixed(1)]);
    }
  }

  const xs = plottable.map((r) => r.nsi as number);
  const ys = plottable.map((r) => r.delta as number);
  const minX = Math.min(...xs, 0);
  const maxX = Math.max(...xs, 0);
  const minY = Math.min(...ys, 0);
  const maxY = Math.max(...ys, 0);
  const padX = Math.max(0.28, (maxX - minX) * 0.45);
  const padY = Math.max(8, (maxY - minY) * 0.45);
  const xMin = Math.max(-1.05, +(minX - padX).toFixed(2));
  const xMax = Math.min(1.05, +(maxX + padX).toFixed(2));
  const yMin = Math.max(-45, Math.floor((minY - padY) / 5) * 5);
  const yMax = Math.min(55, Math.ceil((maxY + padY) / 5) * 5);

  const lineData = plottable.map((r, idx) => ({
    value: [r.nsi as number, r.delta as number],
    name: r.year,
    label: { position: (idx % 2 === 1 ? "bottom" : "top") as "bottom" | "top" },
  }));

  return renderOffscreenChartPng(860, 290, () => ({
    grid: { left: 62, right: 26, top: 26, bottom: 42 },
    xAxis: {
      type: "value",
      name: "Index čistého přelivu NSI (V2)",
      nameLocation: "middle",
      nameGap: 25,
      nameTextStyle: { color: "#475569", fontSize: 11 },
      min: xMin,
      max: xMax,
      axisLabel: {
        color: "#475569",
        fontSize: 10.5,
        formatter: (v: number) => fmtSigned(v, 2),
      },
      splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
    },
    yAxis: {
      type: "value",
      name: "Δ JPZ přelivu vs. medián (b.)",
      nameLocation: "middle",
      nameGap: 44,
      nameTextStyle: { color: "#475569", fontSize: 11 },
      min: yMin,
      max: yMax,
      axisLabel: {
        color: "#475569",
        fontSize: 10.5,
        formatter: (v: number) => fmtSigned(v, 0),
      },
      splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
    },
    series: [
      {
        name: "Ostatní školy ČR (2026)",
        type: "scatter",
        symbolSize: 5,
        silent: true,
        itemStyle: { color: "rgba(148, 163, 184, 0.35)" },
        data: bgPoints,
        z: 1,
      },
      {
        name: shortLabel(school.n, 32),
        type: "line",
        symbol: "circle",
        symbolSize: 11,
        lineStyle: { color: "#0F4C5C", width: 2.8 },
        itemStyle: {
          color: (p: { dataIndex: number }) =>
            p.dataIndex === plottable.length - 1 ? "#C85A32" : "#0F4C5C",
          borderColor: "#ffffff",
          borderWidth: 2,
        },
        label: {
          show: true,
          position: "top",
          distance: 6,
          fontSize: 10.5,
          fontWeight: 700,
          color: "#0f172a",
          backgroundColor: "rgba(255,255,255,0.88)",
          borderRadius: 3,
          padding: [1, 4],
          formatter: (p: { data: { name: string } }) => p.data.name,
        },
        labelLayout: { hideOverlap: true },
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { color: "#94a3b8", type: "dashed", width: 1 },
          label: { show: false },
          data: [{ xAxis: 0 }, { yAxis: 0 }],
        },
        data: lineData,
        z: 4,
      },
    ],
  }));
}

function renderPrintDemoComparisonPng(school: SchoolRecord, appData: AppData): string | null {
  const reg = appData.reg_curves[school.kk];
  const years = reg?.years?.map(String) ?? ["2026", "2027", "2028", "2029", "2030", "2031", "2032", "2033", "2034", "2035"];
  const schoolSeries = years.map((yr) => (school.curve?.[yr] !== undefined ? school.curve[yr] : null));
  const hasSchool = schoolSeries.some((v) => v !== null);
  if (!hasSchool && !reg) return null;

  const allVals = [
    ...schoolSeries.filter((v): v is number => v !== null),
    ...(reg?.da_tot_pct ?? []),
    ...(reg?.csu_pct ?? []),
    0,
  ];
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const yMin = Math.min(-10, Math.floor(minVal / 5) * 5 - 5);
  const yMax = Math.max(4, Math.ceil(maxVal / 5) * 5 + 3);
  const schoolColor = (school.da35 ?? 0) < -10 ? "#C85A32" : "#0F4C5C";
  const regLabel = school.kn === "Hl. m. Praha" ? "Hl. m. Praha" : `${school.kn} kraj`;

  return renderOffscreenChartPng(860, 250, () => ({
    legend: {
      bottom: 2,
      itemGap: 18,
      textStyle: { color: "#334155", fontSize: 11 },
    },
    grid: { left: 58, right: 24, top: 18, bottom: 52 },
    xAxis: {
      type: "category",
      data: years,
      axisLabel: { color: "#475569", fontSize: 11 },
    },
    yAxis: {
      type: "value",
      min: yMin,
      max: yMax,
      name: "Změna vs. 2026 (%)",
      nameLocation: "middle",
      nameGap: 42,
      nameTextStyle: { color: "#475569", fontSize: 11 },
      axisLabel: {
        color: "#475569",
        fontSize: 10.5,
        formatter: (v: number) => fmtSigned(v, 0, " %"),
      },
      splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
    },
    series: [
      {
        name: `Škola (${shortLabel(school.n, 30)})`,
        type: "line",
        smooth: 0.2,
        connectNulls: true,
        symbol: "circle",
        symbolSize: 7,
        lineStyle: { width: 2.8, color: schoolColor },
        itemStyle: { color: schoolColor },
        data: schoolSeries,
        markLine: {
          silent: true,
          symbol: "none",
          lineStyle: { type: "dashed", color: "#94a3b8", width: 1 },
          label: { show: false },
          data: [{ yAxis: 0 }],
        },
      },
      ...(reg
        ? [
            {
              name: `${regLabel} – DA přijatí`,
              type: "line",
              smooth: 0.2,
              symbol: "none",
              lineStyle: { width: 2, type: "dashed", color: "#475569" },
              itemStyle: { color: "#475569" },
              data: reg.da_tot_pct,
            },
            {
              name: `${regLabel} – ČSÚ kohorta 15letých`,
              type: "line",
              smooth: 0.2,
              symbol: "none",
              lineStyle: { width: 1.8, type: "dotted", color: "#D98E2B" },
              itemStyle: { color: "#D98E2B" },
              data: reg.csu_pct,
            },
          ]
        : []),
    ],
  }));
}

function computeIwSignals(
  s: SchoolRecord,
  appData: AppData,
  schoolById: Map<string, SchoolRecord>,
  annualRows: YearSummaryRow[]
): { signals: IwSignal[]; overallStatus: IwSignal["status"]; overallBadge: string; hhi: number | null; cbInPct: number | null; cbOutPct: number | null } {
  const signals: IwSignal[] = [];
  const kdemoVal = s.kdemo ?? 0;

  if (s.dep > 35 && s.nsi < -0.25 && kdemoVal < -8) {
    signals.push({
      title: "1. Strukturální expozice",
      status: "high",
      badge: "Kritické riziko",
      detail: `P2+ ${fmtNum(s.dep, 1, " %")} (> 35 %), NSI ${fmtSigned(s.nsi, 2)}, kraj ${fmtSigned(kdemoVal, 1, " %")}`,
    });
  } else if (s.dep > 35 || (s.da35 !== null && s.da35 <= -10)) {
    signals.push({
      title: "1. Strukturální expozice",
      status: "med",
      badge: "Zvýšené riziko",
      detail: `P2+ ${fmtNum(s.dep, 1, " %")} · DA 2035: ${fmtSigned(s.da35, 1, " %")}`,
    });
  } else {
    signals.push({
      title: "1. Strukturální expozice",
      status: "low",
      badge: "Stabilní",
      detail: `P2+ ${fmtNum(s.dep, 1, " %")} · DA 2035: ${fmtSigned(s.da35, 1, " %")}`,
    });
  }

  const pt24 = annualRows.find((r) => r.year === "2024");
  const pt25 = annualRows.find((r) => r.year === "2025");
  const pt26 = annualRows.find((r) => r.year === "2026");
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
      signals.push({
        title: `2. Trend JPZ přelivu (${trendSpanLbl})`,
        status: "na",
        badge: "Změna portfolia",
        detail: `Kapacita ${fmtSigned(kapChgPct, 0, " %")} (${fmtNum(refPt.kap, 0)} → ${fmtNum(pt26.kap, 0)}) – sloučení / změna oborů`,
      });
    } else if (wInRef < 10 || wIn26 < 10) {
      signals.push({
        title: `2. Trend JPZ přelivu (${trendSpanLbl})`,
        status: "na",
        badge: "Malý vzorek",
        detail: `Příchozí přeliv pod prahem spolehlivosti (${refPt.year}: n = ${fmtNum(wInRef, 0)}, 2026: n = ${fmtNum(wIn26, 0)}; min. 10)`,
      });
    } else {
      const dDelta = +(pt26.delta - refPt.delta).toFixed(1);
      if (dDelta < -2.5) {
        signals.push({
          title: `2. Trend JPZ přelivu (${trendSpanLbl})`,
          status: "high",
          badge: "Varování",
          detail: `${fmtSigned(dDelta, 1, " b.")} oproti mediánu roku (práh < −2,5 b.)`,
        });
      } else if (dDelta < -1.0) {
        signals.push({
          title: `2. Trend JPZ přelivu (${trendSpanLbl})`,
          status: "med",
          badge: "Mírný pokles",
          detail: `${fmtSigned(dDelta, 1, " b.")} oproti mediánu roku`,
        });
      } else {
        signals.push({
          title: `2. Trend JPZ přelivu (${trendSpanLbl})`,
          status: "low",
          badge: "Bez propadu",
          detail: `${fmtSigned(dDelta, 1, " b.")} oproti mediánu roku`,
        });
      }
    }
  } else {
    signals.push({
      title: "2. Trend JPZ přelivu (24→26)",
      status: "na",
      badge: "Nehodnoceno",
      detail: "Chybí srovnatelné JPZ přelivu v předchozích letech",
    });
  }

  const edges26V2 = appData.edges["2026"]?.PRELIV_REALIZOVANY ?? [];
  const inEdges26 = edges26V2.filter((e) => e[1] === s.id);
  const outEdges26 = edges26V2.filter((e) => e[0] === s.id);
  const wInSum = inEdges26.reduce((acc, e) => acc + e[2], 0);
  const wOutSum = outEdges26.reduce((acc, e) => acc + e[2], 0);

  let hhi: number | null = null;
  let cbInPct: number | null = null;
  const cbOutPct =
    wOutSum > 0
      ? (outEdges26.reduce((acc, e) => {
          const dst = schoolById.get(e[1]);
          return acc + (dst && dst.kk !== s.kk ? e[2] : 0);
        }, 0) /
          wOutSum) *
        100
      : null;

  if (wInSum >= 5) {
    hhi = inEdges26.reduce((acc, e) => acc + (e[2] / wInSum) ** 2, 0);
    const cbWeight = inEdges26.reduce((acc, e) => {
      const src = schoolById.get(e[0]);
      return acc + (src && src.kk !== s.kk ? e[2] : 0);
    }, 0);
    cbInPct = (cbWeight / wInSum) * 100;
    if (hhi > 0.4 || cbInPct > 20) {
      signals.push({
        title: "3. Koncentrace zdrojů (HHI)",
        status: "high",
        badge: "Koncentrované",
        detail: `HHI = ${fmtNum(hhi, 2)} · přeshraničně ${fmtNum(cbInPct, 1, " %")}`,
      });
    } else if (hhi > 0.25 || cbInPct > 12) {
      signals.push({
        title: "3. Koncentrace zdrojů (HHI)",
        status: "med",
        badge: "Střední vazba",
        detail: `HHI = ${fmtNum(hhi, 2)} · přeshraničně ${fmtNum(cbInPct, 1, " %")}`,
      });
    } else {
      signals.push({
        title: "3. Koncentrace zdrojů (HHI)",
        status: "low",
        badge: "Diverzifikované",
        detail: `HHI = ${fmtNum(hhi, 2)} · přeshraničně ${fmtNum(cbInPct, 1, " %")}`,
      });
    }
  } else {
    signals.push({
      title: "3. Koncentrace zdrojů (HHI)",
      status: "na",
      badge: "Nízký přítok",
      detail: `Příchozí V2 nad prahem w ≥ 2 činí ${fmtNum(wInSum, 0)} žáků`,
    });
  }

  const hi = signals.filter((sig) => sig.status === "high").length;
  const med = signals.filter((sig) => sig.status === "med").length;
  const na = signals.filter((sig) => sig.status === "na").length;
  const overallStatus: IwSignal["status"] =
    hi > 0 ? "high" : med > 0 ? "med" : na === signals.length ? "na" : "low";
  const overallBadge =
    hi > 0
      ? `${hi}/3 varování`
      : med > 0
        ? `${med}/3 zvýšené`
        : na === signals.length
          ? "Nehodnoceno"
          : "Stabilní (0/3)";

  return { signals, overallStatus, overallBadge, hhi, cbInPct, cbOutPct };
}

function computeRegionalRanks(
  s: SchoolRecord,
  appData: AppData
): { srRank: string; jpzRank: string } {
  const regSchools = appData.schools.filter((x) => x.kk === s.kk);

  const srList = regSchools
    .filter((x) => x.sr !== null)
    .sort((a, b) => (b.sr as number) - (a.sr as number));
  const srIdx = srList.findIndex((x) => x.id === s.id);
  const srRank = srIdx >= 0 ? `${srIdx + 1}. z ${srList.length}` : "—";

  const jpzList = regSchools
    .filter((x) => x.jpz_a !== null)
    .sort((a, b) => (b.jpz_a as number) - (a.jpz_a as number));
  const jpzIdx = jpzList.findIndex((x) => x.id === s.id);
  const jpzRank = jpzIdx >= 0 ? `${jpzIdx + 1}. z ${jpzList.length}` : "—";

  return { srRank, jpzRank };
}

function buildEdgeMap(edges: EdgeTuple[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of edges) {
    m.set(`${e[0]}>${e[1]}`, e[2]);
  }
  return m;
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

function buildCitySummaryHtml(s: SchoolRecord, cityFlows: CityFlowsData | null): string {
  if (!cityFlows) {
    return `<p class="pr-muted">Městské agregace nejsou k dispozici.</p>`;
  }
  const cityIdx = cityFlows.cities.findIndex((c) => c[0] === s.ob && c[1] === s.kk);
  if (cityIdx < 0) {
    return `<p class="pr-muted">Obec <strong>${esc(s.ob)}</strong> nemá v agregaci samostatný uzel.</p>`;
  }
  const meta = cityFlows.cities[cityIdx];
  const bucket = cityFlows.flows["1"]?.["2026"]?.PRELIV_REALIZOVANY;
  if (!bucket) {
    return `<p class="pr-muted">Data toků obce pro rok 2026 nejsou k dispozici.</p>`;
  }
  let cityIn = 0;
  let cityOut = 0;
  for (const e of bucket.e) {
    if (e[1] === cityIdx) cityIn += e[2];
    if (e[0] === cityIdx) cityOut += e[2];
  }
  const intra = bucket.intra[String(cityIdx)] ?? 0;
  const bal = cityIn - cityOut;
  return `
    <div class="pr-context-grid">
      <div class="pr-ctx-item">
        <span class="pr-ctx-lbl">Škol v obci (${esc(s.ob)})</span>
        <strong class="pr-ctx-val">${fmtNum(meta[4], 0)}</strong>
      </div>
      <div class="pr-ctx-item">
        <span class="pr-ctx-lbl">Meziměstský přítok V2</span>
        <strong class="pr-ctx-val">${fmtNum(cityIn, 0)}</strong>
      </div>
      <div class="pr-ctx-item">
        <span class="pr-ctx-lbl">Meziměstský výtok V2</span>
        <strong class="pr-ctx-val">${fmtNum(cityOut, 0)}</strong>
      </div>
      <div class="pr-ctx-item">
        <span class="pr-ctx-lbl">Bilance obce / vnitroměstský</span>
        <strong class="pr-ctx-val">${fmtSigned(bal, 0)} / ${fmtNum(intra, 0)}</strong>
      </div>
    </div>
  `;
}

export function buildSchoolReportHtml(input: SchoolReportInput): string {
  const {
    school: s,
    appData,
    schoolById,
    extendedEdges,
    cityFlows,
    v2FieldEdges,
    activeField,
    currentLayer,
    currentYear,
    currentRound,
    activeInEdges,
    activeOutEdges,
    sigmaImageUrl,
    shareUrl,
    getKkovName,
    getKkovMacro,
  } = input;

  const annualKeys: YearKey[] = ["2024", "2025", "2026"];
  const annualRows = annualKeys.map((yr) => resolveYearRow(s, appData, extendedEdges, yr));
  const allRow = resolveYearRow(s, appData, extendedEdges, "ALL");
  const trajectoryPng = renderPrintTrajectoryPng(s, appData, annualRows);
  const demoPng = renderPrintDemoComparisonPng(s, appData);

  const iw = computeIwSignals(s, appData, schoolById, annualRows);
  const ranks = computeRegionalRanks(s, appData);

  const todayStr = new Intl.DateTimeFormat("cs-CZ", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date());

  const periodLabel = formatPeriodLabel(currentYear, currentRound);
  const layerLabel = LAYER_LABELS[currentLayer];
  const activeFieldTitle = activeField !== "ALL" ? `${activeField} · ${getKkovName(activeField)}` : null;

  // Benchmarks (Region, Founder, Archetype)
  const krajRow = appData.kraje.find((k) => k.kraj_kod === s.kk);
  const krajSchools = appData.schools.filter((x) => x.kk === s.kk);
  const krajOut = krajSchools.reduce((acc, x) => acc + x.ro, 0);
  const krajIn = krajSchools.reduce((acc, x) => acc + x.ri, 0);
  const krajNsi = krajOut + krajIn > 0 ? (krajOut - krajIn) / (krajOut + krajIn) : null;
  const krajJpzWeighted = (() => {
    let sum = 0;
    let w = 0;
    for (const x of krajSchools) {
      if (x.jpz_a !== null && x.prij > 0) {
        sum += x.jpz_a * x.prij;
        w += x.prij;
      }
    }
    return w > 0 ? sum / w : null;
  })();

  const founderRow = appData.founders?.find((f) => f.zrizovatel_skupina === s.z);
  const archRow = appData.archetypes.find((a) => a.archetyp === s.arch);
  const archSchools = appData.schools.filter((x) => x.arch === s.arch);
  const archOut = archSchools.reduce((acc, x) => acc + x.ro, 0);
  const archIn = archSchools.reduce((acc, x) => acc + x.ri, 0);
  const archNsi = archOut + archIn > 0 ? (archOut - archIn) / (archOut + archIn) : null;
  const archJpzWeighted = (() => {
    let sum = 0;
    let w = 0;
    for (const x of archSchools) {
      if (x.jpz_a !== null && x.prij > 0) {
        sum += x.jpz_a * x.prij;
        w += x.prij;
      }
    }
    return w > 0 ? sum / w : null;
  })();

  const fillPct = s.kap > 0 ? (s.prij / s.kap) * 100 : null;
  const archDesc = ARCHETYPE_TIPS[s.arch] ?? "";
  const regionLabel = s.kn === "Hl. m. Praha" ? "Hl. m. Praha" : `${s.kn} kraj`;

  // Layer summary 2026 R1 + Round 2 note
  const layerSummaryRows = (
    [
      ["PRELIV_PREFERENCE", "V1: Deklarované preference"],
      ["PRELIV_REALIZOVANY", "V2: Realizovaný kapacitní přeliv"],
      ["PRELIV_VYSAVANI", "V3: Konkurenční vysávání"],
    ] as Array<[LayerKey, string]>
  ).map(([lk, lbl]) => {
    const edges = appData.edges["2026"]?.[lk] ?? [];
    const ins = edges.filter((e) => e[1] === s.id).sort((a, b) => b[2] - a[2]);
    const outs = edges.filter((e) => e[0] === s.id).sort((a, b) => b[2] - a[2]);
    const inSum = ins.reduce((acc, e) => acc + e[2], 0);
    const outSum = outs.reduce((acc, e) => acc + e[2], 0);
    const topInPeer = ins[0] ? schoolById.get(ins[0][0]) : undefined;
    const topOutPeer = outs[0] ? schoolById.get(outs[0][1]) : undefined;
    return `
      <tr>
        <td><strong>${esc(lbl)}</strong></td>
        <td class="num">${fmtNum(ins.length, 0)} hran · <strong>${fmtNum(inSum, 0)}</strong></td>
        <td class="num">${fmtNum(outs.length, 0)} hran · <strong>${fmtNum(outSum, 0)}</strong></td>
        <td>${topInPeer ? `${esc(formatSchoolLabel(topInPeer, 28))} (${fmtNum(ins[0][2], 0)})` : "—"}</td>
        <td>${topOutPeer ? `${esc(formatSchoolLabel(topOutPeer, 28))} (${fmtNum(outs[0][2], 0)})` : "—"}</td>
      </tr>
    `;
  });

  const r2Stats26 = extendedEdges?.school_stats?.["2"]?.["2026"]?.[s.id];
  const r2Edges26 = extendedEdges?.["2"]?.["2026"]?.PRELIV_REALIZOVANY ?? [];
  const r2In26 = r2Edges26.filter((e) => e[1] === s.id).reduce((a, e) => a + e[2], 0);
  const r2Out26 = r2Edges26.filter((e) => e[0] === s.id).reduce((a, e) => a + e[2], 0);
  const r2SummaryHtml =
    r2Stats26 || r2In26 > 0 || r2Out26 > 0
      ? `<p class="pr-note"><strong>2. kolo 2026 (V2):</strong> příchozí přeliv ${fmtNum(r2In26, 0)} žáků, odchozí ${fmtNum(r2Out26, 0)} žáků${r2Stats26 && r2Stats26[3] !== null ? ` · NSI ${fmtSigned(r2Stats26[3], 2)}` : ""}${r2Stats26 && r2Stats26[4] !== null ? ` · JPZ přelivu ${fmtNum(r2Stats26[4], 1, " b.")}` : ""}.</p>`
      : `<p class="pr-note"><strong>2. kolo 2026:</strong> škola neměla v 2. kole DiPSy nadprahové přelivy (w ≥ 1).</p>`;

  const renderTopFlowRows = (edges: EdgeTuple[], incoming: boolean): string => {
    const top = edges.slice(0, 10);
    if (top.length === 0) {
      return `<tr><td colspan="3" class="pr-muted">Žádné hrany nad prahem pro zvolený pohled.</td></tr>`;
    }
    return top
      .map((e) => {
        const peerId = incoming ? e[0] : e[1];
        const peer = schoolById.get(peerId);
        const name = peer ? formatSchoolLabel(peer, 36) : peerId;
        return `
          <tr>
            <td>${esc(name)}</td>
            <td class="num"><strong>${fmtNum(e[2], 0)}</strong></td>
            <td class="num">${formatJpzWithBreakdown(e[3], e[4], e[5], 1)}</td>
          </tr>
        `;
      })
      .join("");
  };

  // Fields table (Page 3)
  const fields26 = s.f ?? [];
  const kkovTrendMap = new Map<string, FieldTrendRow>(
    (appData.fields_trends?.kkovs ?? []).map((row) => [row.id, row])
  );
  const fieldsRowsHtml =
    fields26.length > 0
      ? fields26
          .map(([code, forma, delka, kap, prij, jpz, cj, ma, jpzMin, prihl, p1, neprijKap, da35Field]) => {
            const fname = getKkovName(code);
            const formLbl = FORMA_LABELS[forma] ?? forma;
            const fillF = kap > 0 ? (prij / kap) * 100 : null;
            const min24 = resolveFieldYearMin(extendedEdges?.school_fields?.["2024"]?.[s.id], code, forma);
            const min25 = resolveFieldYearMin(extendedEdges?.school_fields?.["2025"]?.[s.id], code, forma);
            const min26 = isValidMetric(jpzMin) ? jpzMin : null;
            const trendStr =
              min24 !== null || min25 !== null || min26 !== null
                ? `${min24 !== null ? fmtNum(min24, 0) : "—"} → ${min25 !== null ? fmtNum(min25, 0) : "—"} → ${min26 !== null ? fmtNum(min26, 0) : "—"}`
                : "—";
            const da35Cls =
              isValidMetric(da35Field)
                ? da35Field <= -8
                  ? " is-neg"
                  : da35Field >= 0
                    ? " is-pos"
                    : ""
                : "";
            const natRow = kkovTrendMap.get(code);
            const natMed = natRow?.y?.["2026"]?.jpz_min_med ?? null;
            const natDa35 = natRow?.da35 ?? null;
            const natCell = natRow
              ? `${natMed !== null ? `med. min. ${fmtNum(natMed, 0)} b.` : "bez JPZ"} · DA35 ${fmtSigned(natDa35, 1, " %")}`
              : "—";
            const isHighlighted = activeField !== "ALL" && activeField === code;
            return `
              <tr${isHighlighted ? ` class="pr-row-highlight"` : ""}>
                <td>
                  <div class="pr-field-name">${esc(fname)}</div>
                  <div class="pr-field-meta">${esc(code)} · ${esc(formLbl)} · ${fmtNum(delka, 0)} r.${getKkovMacro(code) ? ` · ${esc(getKkovMacro(code))}` : ""}</div>
                </td>
                <td class="num">${typeof prihl === "number" ? fmtNum(prihl, 0) : "—"} / ${typeof p1 === "number" ? fmtNum(p1, 0) : "—"}</td>
                <td class="num"><strong>${fmtNum(prij, 0)}</strong> / ${fmtNum(kap, 0)}${fillF !== null ? ` <span class="pr-sub-inline">(${fmtNum(fillF, 0)} %)</span>` : ""}</td>
                <td class="num">${typeof neprijKap === "number" ? fmtNum(neprijKap, 0) : "—"}</td>
                <td class="num">${formatJpzWithBreakdown(jpz, cj, ma, 1)}</td>
                <td class="num"><strong>${fmtJpzMin(jpzMin, 1)}</strong></td>
                <td class="num">${trendStr}</td>
                <td class="num${da35Cls}">${isValidMetric(da35Field) ? `<strong>${fmtSigned(da35Field, 1, " %")}</strong>` : "—"}</td>
                <td class="num">${natCell}</td>
              </tr>
            `;
          })
          .join("")
      : `<tr><td colspan="9" class="pr-muted">Škola v 1. kole 2026 neotevírala obory.</td></tr>`;

  // Intra-school V2 flows (2026 R1)
  const schoolV2Fields = v2FieldEdges?.["1"]?.["2026"]?.[s.id];
  const intraTransfers: Array<{ from: string; to: string; w: number; j: number | null; c: number | null; m: number | null }> = [];
  if (schoolV2Fields) {
    for (const [fromCode, bucket] of Object.entries(schoolV2Fields)) {
      for (const [toCode, w, j, c, m] of bucket.io ?? []) {
        intraTransfers.push({
          from: fromCode,
          to: toCode,
          w,
          j: j ?? null,
          c: c ?? null,
          m: m ?? null,
        });
      }
    }
    intraTransfers.sort((a, b) => b.w - a.w);
  }

  const intraHtml =
    intraTransfers.length > 0
      ? `
        <h3 class="pr-h3">Vnitropodniková retence mezi obory školy (V2 · 2026 · 1. kolo)</h3>
        <table class="pr-table">
          <thead>
            <tr>
              <th>Z oboru (odmítnutá priorita)</th>
              <th>Na obor (přijat v téže škole)</th>
              <th class="num">Uchazečů</th>
              <th class="num">Prům. JPZ (ČJ / MA)</th>
            </tr>
          </thead>
          <tbody>
            ${intraTransfers
              .slice(0, 12)
              .map(
                (t) => `
                <tr>
                  <td>${esc(t.from)} · ${esc(shortLabel(getKkovName(t.from), 34))}</td>
                  <td>${esc(t.to)} · ${esc(shortLabel(getKkovName(t.to), 34))}</td>
                  <td class="num"><strong>${fmtNum(t.w, 0)}</strong></td>
                  <td class="num">${formatJpzWithBreakdown(t.j, t.c, t.m, 1)}</td>
                </tr>
              `
              )
              .join("")}
          </tbody>
        </table>
      `
      : "";

  // Rivals matrix (Page 4)
  const rivals = s.sim
    .map(([rid, jScore]) => {
      const peer = schoolById.get(rid);
      return peer ? { peer, jScore } : null;
    })
    .filter((x): x is { peer: SchoolRecord; jScore: number } => x !== null)
    .slice(0, 3);

  const v1Map26 = buildEdgeMap(appData.edges["2026"]?.PRELIV_PREFERENCE ?? []);
  const v2Map26 = buildEdgeMap(appData.edges["2026"]?.PRELIV_REALIZOVANY ?? []);

  const rivalsSectionHtml =
    rivals.length > 0
      ? `
        <table class="pr-table">
          <thead>
            <tr>
              <th>Ukazatel (2026 · 1. kolo)</th>
              <th>Tato škola (${esc(shortLabel(s.n, 22))})</th>
              ${rivals
                .map(
                  (r, i) =>
                    `<th>${i + 1}. ${esc(shortLabel(r.peer.n, 22))} <span class="pr-sub-inline">(J = ${fmtNum(r.jScore, 2)})</span></th>`
                )
                .join("")}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Obec &amp; zřizovatel</td>
              <td>${esc(s.ob)} · ${esc(s.z)}</td>
              ${rivals.map((r) => `<td>${esc(r.peer.ob)} · ${esc(r.peer.z)}</td>`).join("")}
            </tr>
            <tr>
              <td>Síťový archetyp</td>
              <td>${esc(s.arch)}</td>
              ${rivals.map((r) => `<td>${esc(r.peer.arch)}</td>`).join("")}
            </tr>
            <tr>
              <td>Přijatí / kapacita</td>
              <td class="num">${fmtNum(s.prij, 0)} / ${fmtNum(s.kap, 0)}</td>
              ${rivals.map((r) => `<td class="num">${fmtNum(r.peer.prij, 0)} / ${fmtNum(r.peer.kap, 0)}</td>`).join("")}
            </tr>
            <tr>
              <td>Závislost na P2+</td>
              <td class="num">${fmtNum(s.dep, 1, " %")}</td>
              ${rivals.map((r) => `<td class="num">${fmtNum(r.peer.dep, 1, " %")}</td>`).join("")}
            </tr>
            <tr>
              <td>Index NSI (V2)</td>
              <td class="num"><strong>${fmtSigned(s.nsi, 2)}</strong></td>
              ${rivals.map((r) => `<td class="num">${fmtSigned(r.peer.nsi, 2)}</td>`).join("")}
            </tr>
            <tr>
              <td>Průměr JPZ přijatých</td>
              <td class="num">${fmtNum(s.jpz_a, 1, " b.")}</td>
              ${rivals.map((r) => `<td class="num">${fmtNum(r.peer.jpz_a, 1, " b.")}</td>`).join("")}
            </tr>
            <tr>
              <td>JPZ příchozího přelivu</td>
              <td class="num">${fmtNum(s.jpz_i, 1, " b.")}</td>
              ${rivals.map((r) => `<td class="num">${fmtNum(r.peer.jpz_i, 1, " b.")}</td>`).join("")}
            </tr>
            <tr>
              <td>DA stres-test 2035</td>
              <td class="num">${fmtSigned(s.da35, 1, " %")}</td>
              ${rivals.map((r) => `<td class="num">${fmtSigned(r.peer.da35, 1, " %")}</td>`).join("")}
            </tr>
            <tr>
              <td>Vzájemný přeliv V2 (→ / ←)</td>
              <td class="num">—</td>
              ${rivals
                .map((r) => {
                  const ab = v2Map26.get(`${s.id}>${r.peer.id}`) ?? 0;
                  const ba = v2Map26.get(`${r.peer.id}>${s.id}`) ?? 0;
                  return `<td class="num">→ ${fmtNum(ab, 0)} / ← ${fmtNum(ba, 0)}</td>`;
                })
                .join("")}
            </tr>
            <tr>
              <td>Preference V1 (→ / ←)</td>
              <td class="num">—</td>
              ${rivals
                .map((r) => {
                  const ab = v1Map26.get(`${s.id}>${r.peer.id}`) ?? 0;
                  const ba = v1Map26.get(`${r.peer.id}>${s.id}`) ?? 0;
                  return `<td class="num">→ ${fmtNum(ab, 0)} / ← ${fmtNum(ba, 0)}</td>`;
                })
                .join("")}
            </tr>
          </tbody>
        </table>
      `
      : `<p class="pr-muted">Nedostatečná data pro výpočet GDS Node Similarity.</p>`;

  // Demographic milestones table (Page 4)
  const regCurve = appData.reg_curves[s.kk];
  const milestoneYears = ["2026", "2028", "2030", "2032", "2035", "2037", "2040"];
  const demoMilestonesHtml = milestoneYears
    .map((yr) => {
      const sVal = s.curve?.[yr] ?? null;
      const idx = regCurve?.years?.indexOf(Number(yr)) ?? -1;
      const rDa = idx >= 0 ? regCurve.da_tot_pct[idx] : null;
      const rCsu = idx >= 0 ? regCurve.csu_pct[idx] : null;
      return `
        <tr>
          <td><strong>${yr}</strong></td>
          <td class="num"><strong>${fmtSigned(sVal, 1, " %")}</strong></td>
          <td class="num">${fmtSigned(rDa, 1, " %")}</td>
          <td class="num">${fmtSigned(rCsu, 1, " %")}</td>
        </tr>
      `;
    })
    .join("");

  // Excess lift check
  const excessHits = (appData.advanced?.top_15_excess_lift ?? []).filter(
    (row) => row.src_redizo === s.id || row.dst_redizo === s.id
  );
  const excessCalloutHtml =
    excessHits.length > 0
      ? `
        <div class="pr-callout">
          <strong>Nadgravitační vazba (Top 15 ČR):</strong>
          ${excessHits
            .map(
              (hit) =>
                `${esc(hit.src_nazev)} → ${esc(hit.dst_nazev)}: ${fmtNum(hit.weight, 0)} žáků vs. očekávaných ${fmtNum(hit.expected_w, 1)} (přebytek ${fmtSigned(hit.excess_lift, 1)}, vzdálenost ${fmtNum(hit.dist_km, 1, " km")})`
            )
            .join(" · ")}
        </div>
      `
      : "";

  return `
    <article class="pr-doc">
      <!-- STRANA 1: MANAŽERSKÝ PŘEHLED -->
      <section class="pr-page">
        <header class="pr-top-bar">
          <div>
            <div class="pr-kicker">ANALYTICKÝ PROFIL ŠKOLY · KONKURENČNÍ ASYMETRIE STŘEDNÍCH ŠKOL ČR</div>
            <div class="pr-top-sub">Síťová analýza CERMAT DiPSy (2024–2026), Neo4j GDS a demografický stres-test ČSÚ do roku 2040</div>
          </div>
          <div class="pr-top-meta">
            <div>Vygenerováno: <strong>${esc(todayStr)}</strong></div>
            <div>Pohled: <strong>${esc(periodLabel)}</strong></div>
          </div>
        </header>

        <div class="pr-hero">
          <h1 class="pr-school-name">${esc(s.n)}</h1>
          <div class="pr-school-sub">
            REDIZO <strong>${esc(s.id)}</strong>${s.u ? ` · ${esc(s.u)}` : ""} · ${esc(s.ob)} (ORP ${esc(s.orp)}) · ${esc(regionLabel)}
          </div>
          <div class="pr-badges">
            <span class="pr-pill pr-pill-arch">${esc(s.arch)}</span>
            <span class="pr-pill">${esc(s.z)} zřizovatel</span>
            <span class="pr-pill">${esc(s.sec)}</span>
            <span class="pr-pill">Leiden komunita #${s.comm >= 0 ? s.comm : "—"}</span>
            ${activeFieldTitle ? `<span class="pr-pill pr-pill-focus">Aktivní filtr oboru: ${esc(activeFieldTitle)}</span>` : ""}
          </div>
          ${archDesc ? `<p class="pr-arch-note"><strong>Charakteristika pozice (${esc(s.arch)}):</strong> ${esc(archDesc)}</p>` : ""}
        </div>

        ${
          !s.n30
            ? `<div class="pr-warning"><strong>Etický práh (n &lt; 30):</strong> Škola přijala v 1. kole 2026 pouze ${fmtNum(s.prij, 0)} uchazečů; síťové ukazatele a projekce DA interpretujte s opatrností.</div>`
            : ""
        }

        <h2 class="pr-h2">Klíčové ukazatele školy (1. kolo 2026 · celé REDIZO)</h2>
        <div class="pr-kpi-grid">
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">Přijatí / kapacita</div>
            <div class="pr-kpi-val">${fmtNum(s.prij, 0)} / ${fmtNum(s.kap, 0)}</div>
            <div class="pr-kpi-sub">${fillPct !== null ? `Naplněnost ${fmtNum(fillPct, 1, " %")}` : "—"}</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">Index přelivu NSI (V2)</div>
            <div class="pr-kpi-val ${s.nsi >= 0.25 ? "is-pos" : s.nsi <= -0.25 ? "is-neg" : ""}">${fmtSigned(s.nsi, 2)}</div>
            <div class="pr-kpi-sub">Výtok ${fmtNum(s.ro, 0)} / Přítok ${fmtNum(s.ri, 0)}</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">Závislost na P2+</div>
            <div class="pr-kpi-val">${fmtNum(s.dep, 1, " %")}</div>
            <div class="pr-kpi-sub">Přijatí z 2.–5. priority</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">Průměr JPZ přijatých</div>
            <div class="pr-kpi-val">${fmtNum(s.jpz_a, 1, " b.")}</div>
            <div class="pr-kpi-sub">Všichni přijatí (0–100 b.)</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">JPZ příchozího přelivu</div>
            <div class="pr-kpi-val">${fmtNum(s.jpz_i, 1, " b.")}</div>
            <div class="pr-kpi-sub">${jpzBreakdownText(s.cj_i, s.ma_i) || "Bez rozpadu ČJ/MA"}</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">JPZ odchozího přelivu</div>
            <div class="pr-kpi-val">${fmtNum(s.jpz_o, 1, " b.")}</div>
            <div class="pr-kpi-sub">Odmítnutí na 1. prioritě</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">SpringRank / Trofická úr.</div>
            <div class="pr-kpi-val">${s.sr !== null ? fmtSigned(s.sr, 2) : "—"} / ${s.tl !== null ? fmtNum(s.tl, 2) : "—"}</div>
            <div class="pr-kpi-sub">Hierarchie v síti V2</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">DA stres-test 2035 / 2040</div>
            <div class="pr-kpi-val ${(s.da35 ?? 0) <= -8 ? "is-neg" : (s.da35 ?? 0) >= 0 ? "is-pos" : ""}">${fmtSigned(s.da35, 1, " %")} / ${fmtSigned(s.da40 ?? null, 1, " %")}</div>
            <div class="pr-kpi-sub">P2+ 2035: ${fmtSigned(s.p2_35, 1, " %")} · 2040: ${fmtSigned(s.p2_40 ?? null, 1, " %")}</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">Demografie kraje 2035 / 2040</div>
            <div class="pr-kpi-val">${fmtSigned(s.kdemo, 1, " %")} / ${fmtSigned(s.kdemo40 ?? null, 1, " %")}</div>
            <div class="pr-kpi-sub">${esc(regionLabel)} (ČSÚ)</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">Interní retence portfolia</div>
            <div class="pr-kpi-val">${fmtNum(s.iret, 1, " %")}</div>
            <div class="pr-kpi-sub">Udrženo ${fmtNum(s.iprel, 0)} žáků v REDIZO</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">Síťová centralita (GDS)</div>
            <div class="pr-kpi-val">Btw ${fmtNum(s.btw, 1)}</div>
            <div class="pr-kpi-sub">PR prestiž ${fmtNum(s.pr_p, 2)} · přeliv ${fmtNum(s.pr_s, 2)}</div>
          </div>
          <div class="pr-kpi">
            <div class="pr-kpi-lbl">Pořadí v kraji (${esc(s.kn)})</div>
            <div class="pr-kpi-val">${ranks.srRank}</div>
            <div class="pr-kpi-sub">Dle JPZ přij.: ${ranks.jpzRank}</div>
          </div>
        </div>

        <div class="pr-iw-header">
          <h2 class="pr-h2">Semafor včasného varování (I&amp;W)</h2>
          <span class="pr-iw-pill is-${iw.overallStatus}">${esc(iw.overallBadge)}</span>
        </div>
        <div class="pr-iw-grid">
          ${iw.signals
            .map(
              (sig) => `
            <div class="pr-iw-card">
              <div class="pr-iw-top">
                <span class="pr-iw-title">${esc(sig.title)}</span>
                <span class="pr-iw-pill is-${sig.status}">${esc(sig.badge)}</span>
              </div>
              <div class="pr-iw-detail">${esc(sig.detail)}</div>
            </div>
          `
            )
            .join("")}
        </div>

        <h2 class="pr-h2">Benchmark pozice školy vůči kraji, zřizovateli a archetypu (2026)</h2>
        <table class="pr-table">
          <thead>
            <tr>
              <th>Referenční skupina</th>
              <th class="num">Závislost P2+</th>
              <th class="num">Index NSI (V2)</th>
              <th class="num">Prům. JPZ přijatých</th>
              <th class="num">DA 2035 celkem</th>
              <th class="num">DA 2035 z P2+</th>
              <th class="num">DA 2040 celkem</th>
              <th class="num">DA 2040 z P2+</th>
            </tr>
          </thead>
          <tbody>
            <tr class="pr-row-highlight">
              <td><strong>Tato škola</strong></td>
              <td class="num"><strong>${fmtNum(s.dep, 1, " %")}</strong></td>
              <td class="num"><strong>${fmtSigned(s.nsi, 2)}</strong></td>
              <td class="num"><strong>${fmtNum(s.jpz_a, 1, " b.")}</strong></td>
              <td class="num"><strong>${fmtSigned(s.da35, 1, " %")}</strong></td>
              <td class="num"><strong>${fmtSigned(s.p2_35, 1, " %")}</strong></td>
              <td class="num"><strong>${fmtSigned(s.da40 ?? null, 1, " %")}</strong></td>
              <td class="num"><strong>${fmtSigned(s.p2_40 ?? null, 1, " %")}</strong></td>
            </tr>
            <tr>
              <td>Kraj: ${esc(s.kn)} (${fmtNum(krajRow?.pocet_skol, 0)} škol)</td>
              <td class="num">${fmtNum(krajRow?.podil_prijatych_p2plus_pct, 1, " %")}</td>
              <td class="num">${fmtSigned(krajNsi, 2)}</td>
              <td class="num">${fmtNum(krajJpzWeighted, 1, " b.")}</td>
              <td class="num">${fmtSigned(krajRow?.da_zmena_prijatych_2035_pct, 1, " %")}</td>
              <td class="num">${fmtSigned(krajRow?.da_zmena_p2plus_2035_pct, 1, " %")}</td>
              <td class="num">${fmtSigned(krajRow?.da_zmena_prijatych_2040_pct ?? null, 1, " %")}</td>
              <td class="num">${fmtSigned(krajRow?.da_zmena_p2plus_2040_pct ?? null, 1, " %")}</td>
            </tr>
            <tr>
              <td>Zřizovatel: ${esc(s.z)} (${fmtNum(founderRow?.pocet_skol, 0)} škol)</td>
              <td class="num">${fmtNum(founderRow?.podil_p2plus_2026_pct, 1, " %")}</td>
              <td class="num">${fmtSigned(founderRow?.nsi_agregat, 2)}</td>
              <td class="num">${fmtNum(founderRow?.prumerny_jpz_prijati, 1, " b.")}</td>
              <td class="num">${fmtSigned(founderRow?.da_zmena_2035_pct, 1, " %")}</td>
              <td class="num">${fmtSigned(founderRow?.da_zmena_p2plus_2035_pct, 1, " %")}</td>
              <td class="num">${fmtSigned(founderRow?.da_zmena_2040_pct ?? null, 1, " %")}</td>
              <td class="num">${fmtSigned(founderRow?.da_zmena_p2plus_2040_pct ?? null, 1, " %")}</td>
            </tr>
            <tr>
              <td>Archetyp: ${esc(s.arch)} (${fmtNum(archRow?.pocet_skol, 0)} škol)</td>
              <td class="num">${fmtNum(archRow?.prum_zavislost_p2plus_pct, 1, " %")}</td>
              <td class="num">${fmtSigned(archNsi, 2)}</td>
              <td class="num">${fmtNum(archJpzWeighted, 1, " b.")}</td>
              <td class="num">${fmtSigned(archRow?.da_zmena_2035_pct, 1, " %")}</td>
              <td class="num">${fmtSigned(archRow?.da_zmena_p2plus_2035_pct, 1, " %")}</td>
              <td class="num">${fmtSigned(archRow?.da_zmena_2040_pct ?? null, 1, " %")}</td>
              <td class="num">${fmtSigned(archRow?.da_zmena_p2plus_2040_pct ?? null, 1, " %")}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <!-- STRANA 2: SÍŤOVÁ POZICE, TRAJEKTORIE A PŘELIVY -->
      <section class="pr-page pr-page-break">
        <h2 class="pr-h2">Ego-síť přelivů a pozice školy v čase</h2>
        <div class="pr-visual-card">
          <div class="pr-visual-head">
            <span><strong>Ego-síť školy:</strong> ${esc(layerLabel)} · ${esc(periodLabel)}${activeFieldTitle ? ` · ${esc(activeFieldTitle)}` : ""}</span>
            <span class="pr-legend-inline">
              <span><i class="pr-dot is-in"></i> Příchozí zdroje</span>
              <span><i class="pr-dot is-center"></i> Vybraná škola</span>
              <span><i class="pr-dot is-out"></i> Odchozí cíle</span>
              <span><i class="pr-dot is-both"></i> Obousměrné</span>
            </span>
          </div>
          ${
            sigmaImageUrl
              ? `<img class="pr-chart-img pr-chart-sigma" src="${sigmaImageUrl}" alt="Ego-síť vybrané školy" />`
              : `<p class="pr-muted">Síťový graf není pro aktuální výběr vykreslen.</p>`
          }
        </div>

        <div class="pr-visual-card">
          <div class="pr-visual-head">
            <span><strong>Trajektorie 2024 → 2026:</strong> NSI × rozdíl příchozího JPZ od mediánu roku (V2 · 1. kolo)</span>
          </div>
          ${
            trajectoryPng
              ? `<img class="pr-chart-img" src="${trajectoryPng}" alt="Trajektorie pozice školy 2024 až 2026" />`
              : `<p class="pr-muted">Škola nemá v datech 2024–2026 body s příchozím JPZ pro vykreslení trajektorie.</p>`
          }
          <table class="pr-table pr-table-tight">
            <thead>
              <tr>
                <th>Období</th>
                <th class="num">Přij. / kap.</th>
                <th class="num">Závislost P2+</th>
                <th class="num">NSI (V2)</th>
                <th class="num">JPZ přelivu (ČJ / MA)</th>
                <th class="num">Δ vs. medián</th>
                <th>Archetyp</th>
              </tr>
            </thead>
            <tbody>
              ${[...annualRows, allRow]
                .map(
                  (r) => `
                  <tr>
                    <td><strong>${esc(r.label)}</strong></td>
                    <td class="num">${r.prij !== null && r.kap !== null ? `${fmtNum(r.prij, 0)} / ${fmtNum(r.kap, 0)}` : "—"}</td>
                    <td class="num">${fmtNum(r.dep, 1, " %")}</td>
                    <td class="num">${fmtSigned(r.nsi, 2)}</td>
                    <td class="num">${formatJpzWithBreakdown(r.jpzIn, r.cjIn, r.maIn, 1)}</td>
                    <td class="num">${r.delta !== null ? fmtSigned(r.delta, 1, " b.") : "—"}</td>
                    <td>${esc(r.arch)}</td>
                  </tr>
                `
                )
                .join("")}
            </tbody>
          </table>
        </div>

        <h3 class="pr-h3">Multiplexní přehled vrstev (2026 · 1. kolo)</h3>
        <table class="pr-table">
          <thead>
            <tr>
              <th>Vrstva grafu</th>
              <th class="num">Příchozí (celkem)</th>
              <th class="num">Odchozí (celkem)</th>
              <th>Nejsilnější příchozí vazba</th>
              <th>Nejsilnější odchozí vazba</th>
            </tr>
          </thead>
          <tbody>
            ${layerSummaryRows.join("")}
          </tbody>
        </table>
        ${r2SummaryHtml}

        <h3 class="pr-h3">Top 10 přelivových toků (${esc(layerLabel)} · ${esc(periodLabel)}${activeField !== "ALL" ? ` · ${esc(activeField)}` : ""})</h3>
        <div class="pr-two-col">
          <div>
            <div class="pr-col-title">Příchozí toky (odkud uchazeči přicházejí)</div>
            <table class="pr-table pr-table-tight">
              <thead>
                <tr>
                  <th>Škola</th>
                  <th class="num">Žáků</th>
                  <th class="num">Prům. JPZ</th>
                </tr>
              </thead>
              <tbody>${renderTopFlowRows(activeInEdges, true)}</tbody>
            </table>
          </div>
          <div>
            <div class="pr-col-title">Odchozí toky (kam uchazeči přetékají)</div>
            <table class="pr-table pr-table-tight">
              <thead>
                <tr>
                  <th>Škola</th>
                  <th class="num">Žáků</th>
                  <th class="num">Prům. JPZ</th>
                </tr>
              </thead>
              <tbody>${renderTopFlowRows(activeOutEdges, false)}</tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- STRANA 3: PORTFOLIO OBORŮ A CELOSTÁTNÍ TRENDY -->
      <section class="pr-page pr-page-break">
        <h2 class="pr-h2">Nabízené obory školy (KKOV · 1. kolo 2026) a celostátní kontext</h2>
        ${
          currentYear !== "2026"
            ? `<p class="pr-note">Tabulka níže zachycuje kompletní strukturu oborů školy v referenčním 1. kole 2026 (včetně přihlášek a celostátní projekce oboru); vývoj minimálního JPZ pokrývá roky 2024–2026.</p>`
            : ""
        }
        <table class="pr-table">
          <thead>
            <tr>
              <th>Obor KKOV &amp; forma</th>
              <th class="num">Přihl. / P1</th>
              <th class="num">Přij. / kap.</th>
              <th class="num">Nepřij. kap.</th>
              <th class="num">Prům. JPZ (ČJ / MA)</th>
              <th class="num">Min. JPZ 2026</th>
              <th class="num">Min. 24→25→26</th>
              <th class="num">DA 2035 oboru</th>
              <th class="num">ČR obor (2026 &amp; DA35)</th>
            </tr>
          </thead>
          <tbody>
            ${fieldsRowsHtml}
          </tbody>
        </table>
        <p class="pr-footnote">${esc(JPZ_MIN_TOOLTIP)}</p>
        ${intraHtml}
      </section>

      <!-- STRANA 4: KONKURENTI, DEMOGRAFIE A SPÁDOVÝ KONTEXT -->
      <section class="pr-page pr-page-break">
        <h2 class="pr-h2">Top 3 skrytí konkurenti (GDS Node Similarity)</h2>
        ${rivalsSectionHtml}

        <h2 class="pr-h2 pr-mt">Demografický stres-test 2026–2040 (Škola vs. ${esc(regionLabel)})</h2>
        <div class="pr-visual-card">
          ${
            demoPng
              ? `<img class="pr-chart-img" src="${demoPng}" alt="Demografický stres-test školy a kraje 2026 až 2040" />`
              : `<p class="pr-muted">Demografická projekce není pro tuto školu k dispozici.</p>`
          }
          <table class="pr-table pr-table-tight">
            <thead>
              <tr>
                <th>Rok projekce</th>
                <th class="num">Škola (DA přijatí)</th>
                <th class="num">${esc(regionLabel)} (DA přijatí)</th>
                <th class="num">${esc(regionLabel)} (ČSÚ 15letí)</th>
              </tr>
            </thead>
            <tbody>${demoMilestonesHtml}</tbody>
          </table>
        </div>

        <h2 class="pr-h2 pr-mt">Spádový a geografický kontext (2026 · V2)</h2>
        ${buildCitySummaryHtml(s, cityFlows)}
        <div class="pr-context-grid pr-mt-sm">
          <div class="pr-ctx-item">
            <span class="pr-ctx-lbl">Koncentrace zdrojů (HHI)</span>
            <strong class="pr-ctx-val">${iw.hhi !== null ? fmtNum(iw.hhi, 2) : "—"}</strong>
          </div>
          <div class="pr-ctx-item">
            <span class="pr-ctx-lbl">Přeshraniční přítok z jiných krajů</span>
            <strong class="pr-ctx-val">${iw.cbInPct !== null ? fmtNum(iw.cbInPct, 1, " %") : "—"}</strong>
          </div>
          <div class="pr-ctx-item">
            <span class="pr-ctx-lbl">Přeshraniční výtok do jiných krajů</span>
            <strong class="pr-ctx-val">${iw.cbOutPct !== null ? fmtNum(iw.cbOutPct, 1, " %") : "—"}</strong>
          </div>
          <div class="pr-ctx-item">
            <span class="pr-ctx-lbl">Mezikrajský přítok / odtok (V2)</span>
            <strong class="pr-ctx-val">${krajRow ? `${fmtNum(krajRow.l2_mezikrajsky_import, 0)} / ${fmtNum(krajRow.l2_mezikrajsky_export, 0)}` : "—"}</strong>
          </div>
        </div>
        ${excessCalloutHtml}

        <div class="pr-glossary">
          <div class="pr-glossary-title">Metodická legenda a zdroje</div>
          <div class="pr-glossary-grid">
            <div><strong>NSI (−1 až +1):</strong> čistý přelivový index V2 <code>(odchozí − příchozí) / (odchozí + příchozí)</code>; kladné = exportér, záporné = příjemce přelivu.</div>
            <div><strong>P2+:</strong> podíl přijatých z 2.–5. priority přihlášky (bez přijatých na 1. volbu).</div>
            <div><strong>Vrstvy V1 / V2 / V3:</strong> V1 deklarované preference, V2 realizovaný kapacitní přeliv po odmítnutí, V3 ztráta přijatého ve prospěch vyšší priority.</div>
            <div><strong>JPZ (0–100 b.):</strong> součet ČJ (0–50 b.) a MA (0–50 b.); minimální JPZ nezahrnuje školní část přijímací zkoušky.</div>
            <div><strong>SpringRank &amp; Trofická úr.:</strong> hierarchické skóre a svislá úroveň školy v síti přelivů V2 (vyšší = prestižnější pozice).</div>
            <div><strong>DA stres-test 2035:</strong> 100 replikací Deferred Acceptance při fixních kapacitách 2026 nad demografickou projekcí ČSÚ 130052-24.</div>
          </div>
        </div>

        <footer class="pr-footer">
          <div>${esc(EXPORT_ATTRIBUTION)} · Licence: CC BY 4.0</div>
          <div class="pr-share-url">Odkaz na pohled: ${esc(shareUrl)}</div>
        </footer>
      </section>
    </article>
  `;
}
