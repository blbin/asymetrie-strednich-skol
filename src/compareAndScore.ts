import { echarts, type ECharts } from "./echarts";
import { exportEChartsPng } from "./exportUtils";
import {
  ARCHETYPE_COLORS,
  FORMA_LABELS,
  JPZ_MIN_TOOLTIP,
  KRAJ_NAMES,
  esc,
  fmtJpzMin,
  fmtJpzRange,
  fmtNum,
  fmtSigned,
  formatSchoolLabel,
  isValidMetric,
  renderJpzBadge,
  shortLabel,
  stripDiacritics,
  tipIcon,
} from "./shared";
import type { AppData, EdgeTuple, SchoolFieldTuple, SchoolRecord } from "./types";
import type { CompareSubTab } from "./urlState";

export interface CompareScoreState {
  compareSub: CompareSubTab;
  compareSchools: string[];
  scoreCj: number;
  scoreMa: number;
  scoreRegion: string;
  scoreFounder: string;
  scoreLength: string;
  scoreSector: string;
  scoreKkov: string;
}

export interface CompareHost {
  getAppData: () => AppData | null;
  getSchoolById: () => Map<string, SchoolRecord>;
  getKkovName: (code: string) => string;
  getKkovMacro: (code: string) => string | undefined;
  getState: () => CompareScoreState;
  updateState: (patch: Partial<CompareScoreState>, pushHistory?: boolean) => void;
  openInExplorer: (schoolId: string) => void;
  addToCompare: (schoolId: string) => void;
}

const COMPARE_LINE_COLORS = ["#0F766E", "#4F46E5", "#E11D48"];
const CURVE_YEARS = ["2026", "2028", "2030", "2032", "2035"];

let compareCurvesChart: ECharts | null = null;
let wired = false;

type ScoreSortKey =
  | "proximity"
  | "school"
  | "field"
  | "capacity"
  | "avgJpz"
  | "minJpz"
  | "diff"
  | "dep";
type SortDir = "asc" | "desc";

let scoreSortKey: ScoreSortKey = "proximity";
let scoreSortDir: SortDir = "asc";
let scorePage = 1;
let scorePageSize = 50; // 0 = show all rows
let scoreQuery = "";

function buildEdgeWeightMap(edges: EdgeTuple[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of edges) {
    m.set(`${e[0]}>${e[1]}`, e[2]);
  }
  return m;
}

function getJaccardOverlap(a: SchoolRecord, b: SchoolRecord, realEdges: EdgeTuple[]): number {
  const fromSimA = a.sim.find(([id]) => id === b.id);
  if (fromSimA) return fromSimA[1];
  const fromSimB = b.sim.find(([id]) => id === a.id);
  if (fromSimB) return fromSimB[1];

  const nbrA = new Set<string>();
  const nbrB = new Set<string>();
  for (const [src, dst] of realEdges) {
    if (src === a.id) nbrA.add(dst);
    else if (dst === a.id) nbrA.add(src);
    if (src === b.id) nbrB.add(dst);
    else if (dst === b.id) nbrB.add(src);
  }
  if (nbrA.size === 0 && nbrB.size === 0) return 0;
  let inter = 0;
  for (const x of nbrA) {
    if (nbrB.has(x)) inter += 1;
  }
  const union = nbrA.size + nbrB.size - inter;
  return union > 0 ? inter / union : 0;
}

function renderCompareCurvesChart(schools: SchoolRecord[]): void {
  const chartEl = document.getElementById("compare-curves-chart");
  if (compareCurvesChart) {
    compareCurvesChart.dispose();
    compareCurvesChart = null;
  }
  if (!chartEl || schools.length === 0) {
    return;
  }
  compareCurvesChart = echarts.init(chartEl);

  const allVals = schools.flatMap((s) => CURVE_YEARS.map((yr) => s.curve?.[yr] ?? 0));
  const minVal = Math.min(0, ...allVals);
  const maxVal = Math.max(0, ...allVals);
  const yMin = Math.min(-10, Math.floor(minVal / 5) * 5 - 5);
  const yMax = Math.max(2, Math.ceil(maxVal / 5) * 5);
  const symbols = ["circle", "diamond", "triangle"];
  const symbolSizes = [9, 8, 7];
  const lineTypes: Array<"solid" | "dashed" | "dotted"> = ["solid", "dashed", "dotted"];

  const series = schools.map((s, idx) => ({
    name: formatSchoolLabel(s, 30),
    type: "line" as const,
    smooth: 0.25,
    symbol: symbols[idx % symbols.length],
    symbolSize: symbolSizes[idx % symbolSizes.length],
    lineStyle: {
      width: 2.8,
      type: lineTypes[idx % lineTypes.length],
      color: COMPARE_LINE_COLORS[idx % COMPARE_LINE_COLORS.length],
    },
    itemStyle: { color: COMPARE_LINE_COLORS[idx % COMPARE_LINE_COLORS.length] },
    data: CURVE_YEARS.map((yr) => s.curve?.[yr] ?? 0),
    ...(idx === 0
      ? {
          markLine: {
            silent: true,
            symbol: "none",
            lineStyle: { type: "dashed" as const, color: "#94A3B8", width: 1 },
            label: { show: false },
            data: [{ yAxis: 0 }],
          },
        }
      : {}),
  }));

  compareCurvesChart.setOption(
    {
      tooltip: {
        trigger: "axis",
        valueFormatter: (val: unknown) =>
          typeof val === "number" ? fmtSigned(val, 1, " %") : "—",
      },
      legend: {
        bottom: 0,
        type: "plain",
        itemGap: 14,
        textStyle: { fontSize: 11.5, color: "#334155" },
      },
      grid: { left: 62, right: 20, top: 18, bottom: 68 },
      xAxis: {
        type: "category",
        data: CURVE_YEARS,
        axisLabel: { color: "#475569", fontSize: 12 },
      },
      yAxis: {
        type: "value",
        min: yMin,
        max: yMax,
        name: "Změna vs. 2026 (%)",
        nameLocation: "middle",
        nameGap: 44,
        nameTextStyle: { color: "#64748B", fontSize: 11 },
        axisLabel: {
          color: "#475569",
          formatter: (val: number) => fmtSigned(val, 0, " %"),
        },
        splitLine: { lineStyle: { color: "#E2E8F0", type: "dashed" } },
      },
      series,
    },
    true
  );
}

function renderSchoolsComparison(host: CompareHost): void {
  const appData = host.getAppData();
  const schoolById = host.getSchoolById();
  const st = host.getState();
  const chipsEl = document.getElementById("compare-chips");
  const contentEl = document.getElementById("compare-content");
  if (!appData || !chipsEl || !contentEl) return;

  const selected = st.compareSchools
    .map((id) => schoolById.get(id))
    .filter((s): s is SchoolRecord => Boolean(s));

  chipsEl.innerHTML = selected
    .map(
      (s, idx) => `
      <span class="cmp-chip" style="--chip-color:${COMPARE_LINE_COLORS[idx % COMPARE_LINE_COLORS.length]}">
        <span class="cmp-chip-dot"></span>
        <span>${esc(formatSchoolLabel(s, 36))}</span>
        <button type="button" class="cmp-chip-rm" data-cmp-remove="${esc(s.id)}" aria-label="Odebrat školu">✕</button>
      </span>
    `
    )
    .join("");

  chipsEl.querySelectorAll<HTMLButtonElement>("[data-cmp-remove]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.cmpRemove;
      host.updateState(
        { compareSchools: st.compareSchools.filter((x) => x !== id) },
        true
      );
      renderCompareAndScore(host);
    });
  });

  if (selected.length < 2) {
    renderCompareCurvesChart([]);
    contentEl.innerHTML = `
      <div class="cmp-empty-state">
        <h4>Vyberte 2 nebo 3 školy pro popisné srovnání</h4>
        <p>Přidejte školy pomocí vyhledávání výše, tlačítkem <strong>+ Porovnat</strong> u libovolné školy v Průzkumníkovi, nebo zvolte jednu z ukázkových trojic:</p>
        <div class="cmp-presets">
          <button type="button" class="btn-secondary btn-sm" data-cmp-preset="600005542,600005691,600005267">Praha: Smíchovská SPŠ · Kepler · KG Modřany</button>
          <button type="button" class="btn-secondary btn-sm" data-cmp-preset="600013626,600013481,600013421">Brno: Matyáše Lercha · tř. Kpt. Jaroše · Gymnázium Elgartova</button>
        </div>
      </div>
    `;
    contentEl.querySelectorAll<HTMLButtonElement>("[data-cmp-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ids = (btn.dataset.cmpPreset ?? "")
          .split(",")
          .filter((id) => schoolById.has(id));
        if (ids.length >= 2) {
          host.updateState({ compareSchools: ids.slice(0, 3) }, true);
          renderCompareAndScore(host);
        }
      });
    });
    return;
  }

  const v1Map = buildEdgeWeightMap(appData.edges["2026"]?.PRELIV_PREFERENCE ?? []);
  const v2List = appData.edges["2026"]?.PRELIV_REALIZOVANY ?? [];
  const v2Map = buildEdgeWeightMap(v2List);
  const v3Map = buildEdgeWeightMap(appData.edges["2026"]?.PRELIV_VYSAVANI ?? []);

  const kpiRows: Array<{ label: string; tip?: string; render: (s: SchoolRecord) => string }> = [
    { label: "Kraj & obec", render: (s) => `${esc(s.kn)} · ${esc(s.ob)}` },
    { label: "Zřizovatel", render: (s) => esc(s.z) },
    {
      label: "Síťový archetyp",
      render: (s) =>
        `<span class="archetype-badge" style="--arch-color:${ARCHETYPE_COLORS[s.arch] ?? "#64748B"}">${esc(s.arch)}</span>`,
    },
    { label: "Kapacita / přijatí (2026)", render: (s) => `${fmtNum(s.kap, 0)} / ${fmtNum(s.prij, 0)}` },
    { label: "Závislost na P2+ (%)", render: (s) => fmtNum(s.dep, 1, " %") },
    {
      label: "Index NSI (čistý přítok)",
      render: (s) =>
        `<strong class="${s.nsi >= 0 ? "text-teal" : "text-coral"}">${fmtSigned(s.nsi, 2)}</strong>`,
    },
    {
      label: "Průměr JPZ přijatých (2026)",
      render: (s) => renderJpzBadge(s.jpz_i, s.cj_i, s.ma_i, 1),
    },
    {
      label: "Rozsah min. JPZ oborů (2026)",
      tip: JPZ_MIN_TOOLTIP,
      render: (s) => {
        const mins = (s.f ?? [])
          .map((t) => t[8])
          .filter((v): v is number => isValidMetric(v));
        if (mins.length === 0) return "—";
        const lo = Math.min(...mins);
        const hi = Math.max(...mins);
        const txt = lo === hi ? fmtJpzMin(lo, 1) : fmtJpzRange(lo, hi, 1);
        return `<span class="jpz-hover" data-tip="${esc(JPZ_MIN_TOOLTIP)}" tabindex="0">${txt}</span>`;
      },
    },
    {
      label: "Projekce DA35 celkem",
      render: (s) =>
        `<span class="${(s.da35 ?? 0) < -10 ? "text-coral" : ""}">${fmtSigned(s.da35, 1, " %")}</span>`,
    },
    {
      label: "Projekce DA35 z P2+",
      render: (s) => `<span class="text-coral">${fmtSigned(s.p2_35, 1, " %")}</span>`,
    },
    {
      label: "Počet aktivních oborů (2026)",
      render: (s) => fmtNum(s.f?.length ?? 0, 0),
    },
  ];

  const kpiHeaderCells = selected
    .map(
      (s, idx) => `
      <th>
        <div class="cmp-th-school">
          <span class="cmp-chip-dot" style="background:${COMPARE_LINE_COLORS[idx % COMPARE_LINE_COLORS.length]}"></span>
          <button type="button" class="link-school" data-cmp-open="${esc(s.id)}">${esc(formatSchoolLabel(s, 34))}</button>
        </div>
      </th>
    `
    )
    .join("");

  const kpiBodyRows = kpiRows
    .map(
      (row) => `
      <tr>
        <th scope="row">${esc(row.label)}${row.tip ? ` ${tipIcon(row.tip, `Vysvětlení: ${row.label}`)}` : ""}</th>
        ${selected.map((s) => `<td>${row.render(s)}</td>`).join("")}
      </tr>
    `
    )
    .join("");

  const pairRows: string[] = [];
  for (let i = 0; i < selected.length; i += 1) {
    for (let j = i + 1; j < selected.length; j += 1) {
      const a = selected[i];
      const b = selected[j];
      const v1ab = v1Map.get(`${a.id}>${b.id}`) ?? 0;
      const v1ba = v1Map.get(`${b.id}>${a.id}`) ?? 0;
      const v2ab = v2Map.get(`${a.id}>${b.id}`) ?? 0;
      const v2ba = v2Map.get(`${b.id}>${a.id}`) ?? 0;
      const v3ab = v3Map.get(`${a.id}>${b.id}`) ?? 0;
      const v3ba = v3Map.get(`${b.id}>${a.id}`) ?? 0;
      const jacc = getJaccardOverlap(a, b, v2List);

      pairRows.push(`
        <tr>
          <td><strong>${esc(shortLabel(a.n, 26))}</strong> ↔ <strong>${esc(shortLabel(b.n, 26))}</strong></td>
          <td>${v1ab > 0 || v1ba > 0 ? `${v1ab} → / ← ${v1ba}` : "0 / 0"}</td>
          <td>${v2ab > 0 || v2ba > 0 ? `<strong>${v2ab} → / ← ${v2ba}</strong>` : "0 / 0"}</td>
          <td>${v3ab > 0 || v3ba > 0 ? `${v3ab} → / ← ${v3ba}` : "0 / 0"}</td>
          <td>${fmtNum(jacc, 2)}</td>
        </tr>
      `);
    }
  }

  // Group all KKOV codes across selected schools to highlight shared fields
  const fieldMap = new Map<string, Map<string, SchoolFieldTuple>>();
  for (const s of selected) {
    for (const f of s.f ?? []) {
      const code = f[0];
      if (!fieldMap.has(code)) fieldMap.set(code, new Map());
      fieldMap.get(code)?.set(s.id, f);
    }
  }

  const sharedOrAllFields = Array.from(fieldMap.entries()).sort((a, b) => {
    const diffCount = b[1].size - a[1].size;
    return diffCount !== 0 ? diffCount : a[0].localeCompare(b[0]);
  });

  const fieldOverlapRows = sharedOrAllFields
    .slice(0, 24)
    .map(([kkov, bySchool]) => {
      const cells = selected
        .map((s) => {
          const tuple = bySchool.get(s.id);
          if (!tuple) return `<td class="fg-muted">—</td>`;
          const len = `${tuple[2]}l (${FORMA_LABELS[tuple[1]] ?? tuple[1]})`;
          const jpz = isValidMetric(tuple[5]) ? `prům. ${fmtNum(tuple[5], 1, " b.")}` : "bez JPZ";
          const minPart = isValidMetric(tuple[8]) ? ` · min. ${fmtJpzMin(tuple[8], 1)}` : "";
          return `<td>${esc(len)} · přijato ${fmtNum(tuple[4], 0)}/${fmtNum(tuple[3], 0)} · <strong>${jpz}</strong>${minPart}</td>`;
        })
        .join("");
      return `
        <tr class="${bySchool.size >= 2 ? "cmp-shared-field" : ""}">
          <td>
            <div class="cmp-kkov-name">${esc(host.getKkovName(kkov))}</div>
            <div class="cmp-kkov-code">${esc(kkov)}${bySchool.size >= 2 ? " · společný obor" : ""}</div>
          </td>
          ${cells}
        </tr>
      `;
    })
    .join("");

  contentEl.innerHTML = `
    <div class="cmp-grid">
      <div class="cmp-card cmp-card-wide">
        <div class="cmp-card-head">
          <h4>Srovnání ukazatelů poptávky a citlivosti (bez žebříčků)</h4>
        </div>
        <div class="table-wrap">
          <table class="data-table cmp-table">
            <thead>
              <tr>
                <th>Ukazatel</th>
                ${kpiHeaderCells}
              </tr>
            </thead>
            <tbody>${kpiBodyRows}</tbody>
          </table>
        </div>
      </div>

      <div class="cmp-card">
        <div class="cmp-card-head">
          <h4>Vzájemné přelivové vazby a překryv sousedů (2026)</h4>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Dvojice škol (A ↔ B)</th>
                <th>V1 Preference</th>
                <th>V2 Realizovaný</th>
                <th>V3 Vysávání</th>
                <th>Jaccard J</th>
              </tr>
            </thead>
            <tbody>${pairRows.join("")}</tbody>
          </table>
        </div>
      </div>

      <div class="cmp-card">
        <div class="cmp-card-head">
          <h4>Demografický výhled počtu přijatých (2026–2035)</h4>
          <button type="button" class="btn-export-png" id="cmp-export-curves-png" title="Stáhnout PNG">Stáhnout PNG</button>
        </div>
        <div id="compare-curves-chart" class="chart-box-sm"></div>
        ${
          selected.every((s) => CURVE_YEARS.every((yr) => (s.curve?.[yr] ?? 0) === 0))
            ? `<p class="fg-muted mt-sm">Všechny vybrané školy si v simulaci DA do roku 2035 udrží plnou naplněnost (0 % změna celkového počtu přijatých); demografický pokles u nich tlumí převis poptávky.</p>`
            : ""
        }
      </div>

      <div class="cmp-card cmp-card-wide">
        <div class="cmp-card-head">
          <h4>Nabízené obory KKOV — průměrné a min. JPZ přijatých (1. kolo 2026) ${tipIcon(JPZ_MIN_TOOLTIP, "Vysvětlení minimálního JPZ přijatých")}</h4>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>Obor (KKOV)</th>
                ${selected.map((s) => `<th>${esc(shortLabel(s.n, 28))}</th>`).join("")}
              </tr>
            </thead>
            <tbody>${fieldOverlapRows || `<tr><td colspan="${selected.length + 1}">Oborová data nejsou k dispozici.</td></tr>`}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;

  renderCompareCurvesChart(selected);

  contentEl.querySelectorAll<HTMLButtonElement>("[data-cmp-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.cmpOpen;
      if (id) host.openInExplorer(id);
    });
  });

  contentEl.querySelector("#cmp-export-curves-png")?.addEventListener("click", () => {
    exportEChartsPng(compareCurvesChart, {
      filename: `porovnani-krivek-${selected.map((s) => s.id).join("-")}.png`,
      title: "Porovnání demografické projekce přijatých (2026–2035)",
      subtitle: selected.map((s) => shortLabel(s.n, 32)).join(" vs. "),
      legendItems: selected.map((s, idx) => ({
        label: shortLabel(s.n, 28),
        color: COMPARE_LINE_COLORS[idx % COMPARE_LINE_COLORS.length],
      })),
    });
  });
}

function populateScoreFilters(appData: AppData, currentSector: string): void {
  const regSel = document.getElementById("score-region") as HTMLSelectElement | null;
  if (regSel && regSel.options.length <= 1) {
    const krajCodes = Array.from(new Set(appData.schools.map((s) => s.kk))).sort();
    for (const kk of krajCodes) {
      const opt = document.createElement("option");
      opt.value = kk;
      opt.textContent = KRAJ_NAMES[kk] ?? kk;
      regSel.appendChild(opt);
    }
  }

  const secSel = document.getElementById("score-sector") as HTMLSelectElement | null;
  if (secSel && secSel.options.length <= 1 && appData.kkov_catalog) {
    const sectors = Array.from(new Set(appData.kkov_catalog.map((k) => k.m))).sort();
    for (const sec of sectors) {
      const opt = document.createElement("option");
      opt.value = sec;
      opt.textContent = sec;
      secSel.appendChild(opt);
    }
  }

  const kkovSel = document.getElementById("score-kkov") as HTMLSelectElement | null;
  if (kkovSel && appData.kkov_catalog) {
    const prev = kkovSel.value || "ALL";
    kkovSel.innerHTML = `<option value="ALL">Všechny obory</option>`;
    const filtered = appData.kkov_catalog
      .filter((k) => currentSector === "ALL" || k.m === currentSector)
      .sort((a, b) => b.c - a.c);
    for (const item of filtered) {
      const opt = document.createElement("option");
      opt.value = item.k;
      opt.textContent = `${item.n} (${item.k})`;
      kkovSel.appendChild(opt);
    }
    if (Array.from(kkovSel.options).some((o) => o.value === prev)) {
      kkovSel.value = prev;
    } else {
      kkovSel.value = "ALL";
    }
  }
}

interface ScoreRow {
  school: SchoolRecord;
  field: SchoolFieldTuple;
  fieldName: string;
  avgJpz: number;
  minJpz: number | null;
  diff: number;
  band: "nad" | "hrana" | "pod";
}

function getPageTokens(current: number, total: number): Array<number | "..."> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const tokens: Array<number | "..."> = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);
  if (left > 2) tokens.push("...");
  for (let p = left; p <= right; p += 1) {
    tokens.push(p);
  }
  if (right < total - 1) tokens.push("...");
  tokens.push(total);
  return tokens;
}

function syncScoreSortHeaders(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-score-sort]").forEach((btn) => {
    const key = btn.dataset.scoreSort as ScoreSortKey | undefined;
    const th = btn.closest("th");
    const ind = btn.querySelector<HTMLElement>(".sort-ind");
    const isActive = key === scoreSortKey;
    btn.classList.toggle("is-sorted", isActive);
    if (th) {
      th.setAttribute("aria-sort", isActive ? (scoreSortDir === "asc" ? "ascending" : "descending") : "none");
    }
    if (ind) {
      ind.textContent = isActive ? (scoreSortDir === "asc" ? "▲" : "▼") : "↕";
    }
  });
}

function renderScorePagination(
  host: CompareHost,
  total: number,
  startIdx: number,
  endIdx: number,
  totalPages: number
): void {
  const pagEl = document.getElementById("score-pagination");
  if (!pagEl) return;

  const rangeText =
    total === 0
      ? "0 výsledků"
      : `Zobrazeno <strong>${fmtNum(startIdx + 1, 0)}–${fmtNum(endIdx, 0)}</strong> z <strong>${fmtNum(total, 0)}</strong> oborů`;

  const sizeOptions = [50, 100, 250, 0]
    .map(
      (sz) =>
        `<option value="${sz}"${scorePageSize === sz ? " selected" : ""}>${sz === 0 ? `Vše (${fmtNum(total, 0)})` : sz}</option>`
    )
    .join("");

  let buttonsHtml = "";
  if (totalPages > 1) {
    const tokens = getPageTokens(scorePage, totalPages);
    const prevDisabled = scorePage <= 1 ? " disabled" : "";
    const nextDisabled = scorePage >= totalPages ? " disabled" : "";
    buttonsHtml = `
      <div class="score-page-controls">
        <button type="button" class="score-page-btn" data-score-page="1" title="První stránka"${prevDisabled}>«</button>
        <button type="button" class="score-page-btn" data-score-page="${scorePage - 1}" title="Předchozí stránka"${prevDisabled}>‹</button>
        ${tokens
          .map((tok) =>
            tok === "..."
              ? `<span class="score-page-ellipsis">…</span>`
              : `<button type="button" class="score-page-btn${tok === scorePage ? " is-active" : ""}" data-score-page="${tok}" aria-current="${tok === scorePage ? "page" : "false"}">${tok}</button>`
          )
          .join("")}
        <button type="button" class="score-page-btn" data-score-page="${scorePage + 1}" title="Další stránka"${nextDisabled}>›</button>
        <button type="button" class="score-page-btn" data-score-page="${totalPages}" title="Poslední stránka (${totalPages})"${nextDisabled}>»</button>
      </div>
    `;
  }

  pagEl.innerHTML = `
    <div class="score-page-meta">
      <span>${rangeText}</span>
      <label class="score-page-size">
        Na stránku
        <select id="score-page-size" aria-label="Počet řádků na stránku">${sizeOptions}</select>
      </label>
    </div>
    ${buttonsHtml}
  `;

  pagEl.querySelector<HTMLSelectElement>("#score-page-size")?.addEventListener("change", (e) => {
    scorePageSize = Number((e.target as HTMLSelectElement).value);
    scorePage = 1;
    renderScoreOrientator(host);
  });

  pagEl.querySelectorAll<HTMLButtonElement>("[data-score-page]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = Number(btn.dataset.scorePage);
      if (!Number.isFinite(next) || next === scorePage) return;
      scorePage = Math.max(1, Math.min(totalPages, next));
      renderScoreOrientator(host);
      document.getElementById("score-summary")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });
}

function renderScoreOrientator(host: CompareHost): void {
  const appData = host.getAppData();
  const st = host.getState();
  const bodyEl = document.getElementById("score-results-body");
  const summaryEl = document.getElementById("score-summary");
  if (!appData || !bodyEl || !summaryEl) return;

  populateScoreFilters(appData, st.scoreSector);

  const userTotal = st.scoreCj + st.scoreMa;
  const totalBadge = document.getElementById("score-total-badge");
  if (totalBadge) totalBadge.textContent = `${fmtNum(userTotal, 0)} / 100 b.`;

  const bandFilter =
    (document.getElementById("score-band") as HTMLSelectElement | null)?.value ?? "ALL";
  const qNorm = stripDiacritics(scoreQuery.trim());

  const rows: ScoreRow[] = [];
  for (const s of appData.schools) {
    if (st.scoreRegion !== "ALL" && s.kk !== st.scoreRegion) continue;
    if (st.scoreFounder !== "ALL" && s.z !== st.scoreFounder) continue;
    for (const f of s.f ?? []) {
      const [code, , delka, , , avgJpz] = f;
      if (avgJpz === null || avgJpz === undefined) continue;
      if (st.scoreLength !== "ALL" && String(delka) !== st.scoreLength) continue;
      if (st.scoreKkov !== "ALL" && code !== st.scoreKkov) continue;
      if (st.scoreSector !== "ALL" && host.getKkovMacro(code) !== st.scoreSector) continue;

      const fieldName = host.getKkovName(code);
      if (
        qNorm.length > 0 &&
        !stripDiacritics(`${s.n} ${s.ob} ${s.kn} ${s.id} ${code} ${fieldName}`).includes(qNorm)
      ) {
        continue;
      }

      const diff = userTotal - avgJpz;
      const band: "nad" | "hrana" | "pod" =
        diff >= 6 ? "nad" : diff <= -6 ? "pod" : "hrana";
      if (bandFilter !== "ALL" && band !== bandFilter) continue;

      rows.push({
        school: s,
        field: f,
        fieldName,
        avgJpz,
        minJpz: isValidMetric(f[8]) ? f[8] : null,
        diff,
        band,
      });
    }
  }

  const countNad = rows.filter((r) => r.band === "nad").length;
  const countHrana = rows.filter((r) => r.band === "hrana").length;
  const countPod = rows.filter((r) => r.band === "pod").length;

  rows.sort((a, b) => {
    const tie = () =>
      a.school.n.localeCompare(b.school.n, "cs") || a.field[0].localeCompare(b.field[0]);
    if (scoreSortKey === "proximity") {
      return Math.abs(a.diff) - Math.abs(b.diff) || tie();
    }
    const sign = scoreSortDir === "asc" ? 1 : -1;
    let cmp = 0;
    if (scoreSortKey === "school") {
      cmp = a.school.n.localeCompare(b.school.n, "cs");
    } else if (scoreSortKey === "field") {
      cmp = a.fieldName.localeCompare(b.fieldName, "cs") || a.field[0].localeCompare(b.field[0]);
    } else if (scoreSortKey === "capacity") {
      cmp = a.field[4] - b.field[4] || a.field[3] - b.field[3];
    } else if (scoreSortKey === "avgJpz") {
      cmp = a.avgJpz - b.avgJpz;
    } else if (scoreSortKey === "minJpz") {
      if (a.minJpz === null && b.minJpz === null) return tie();
      if (a.minJpz === null) return 1;
      if (b.minJpz === null) return -1;
      cmp = a.minJpz - b.minJpz;
    } else if (scoreSortKey === "diff") {
      cmp = a.diff - b.diff;
    } else if (scoreSortKey === "dep") {
      cmp = a.school.dep - b.school.dep;
    }
    return cmp !== 0 ? cmp * sign : tie();
  });

  syncScoreSortHeaders();

  const total = rows.length;
  const effectiveSize = scorePageSize > 0 ? scorePageSize : Math.max(1, total);
  const totalPages = Math.max(1, Math.ceil(total / effectiveSize));
  scorePage = Math.max(1, Math.min(scorePage, totalPages));
  const startIdx = total === 0 ? 0 : (scorePage - 1) * effectiveSize;
  const endIdx = Math.min(total, startIdx + effectiveSize);
  const shown = rows.slice(startIdx, endIdx);

  const resetSortHtml =
    scoreSortKey !== "proximity"
      ? `<button type="button" class="btn-secondary btn-xs" id="score-sort-reset">↺ Řadit dle blízkosti k vašim bodům</button>`
      : "";

  summaryEl.innerHTML = `
    <span>Odpovídající obory: <strong>${fmtNum(total, 0)}</strong>${total > 0 ? ` <span class="fg-muted">(zobrazeno ${fmtNum(startIdx + 1, 0)}–${fmtNum(endIdx, 0)})</span>` : ""}</span>
    <span class="band-pill nad">Jste nad průměrem (+6 b. a více): <strong>${fmtNum(countNad, 0)}</strong></span>
    <span class="band-pill hrana">Jste okolo průměru (±6 b.): <strong>${fmtNum(countHrana, 0)}</strong></span>
    <span class="band-pill pod">Jste pod průměrem (−6 b. a méně): <strong>${fmtNum(countPod, 0)}</strong></span>
    ${resetSortHtml}
  `;

  summaryEl.querySelector<HTMLButtonElement>("#score-sort-reset")?.addEventListener("click", () => {
    scoreSortKey = "proximity";
    scoreSortDir = "asc";
    scorePage = 1;
    renderScoreOrientator(host);
  });

  renderScorePagination(host, total, startIdx, endIdx, totalPages);

  if (shown.length === 0) {
    bodyEl.innerHTML = `<tr><td colspan="9" class="fg-muted">Zadaným filtrům neodpovídá žádný obor s daty JPZ.</td></tr>`;
    return;
  }

  const bandLabels: Record<ScoreRow["band"], string> = {
    nad: "Jste nad průměrem",
    hrana: "Jste okolo průměru",
    pod: "Jste pod průměrem",
  };

  bodyEl.innerHTML = shown
    .map((r) => {
      const f = r.field;
      const formaLabel = FORMA_LABELS[f[1]] ?? f[1];
      const minJpz = r.minJpz;
      const diffMin = minJpz !== null ? userTotal - minJpz : null;
      const minCellHtml =
        minJpz !== null
          ? `<span class="jpz-hover" data-tip="${esc(JPZ_MIN_TOOLTIP)}" tabindex="0"><strong>${fmtJpzMin(minJpz, 1)}</strong></span>` +
            (diffMin !== null
              ? `<div class="score-min-diff ${diffMin >= 0 ? "text-teal" : "text-coral"}">${fmtSigned(diffMin, 1, " b.")}</div>`
              : "")
          : "—";
      return `
        <tr>
          <td>
            <button type="button" class="link-school" data-score-open="${esc(r.school.id)}">${esc(formatSchoolLabel(r.school, 36))}</button>
            <div class="cmp-kkov-code">${esc(r.school.kn)} · ${esc(r.school.z)}</div>
          </td>
          <td>
            <div>${esc(r.fieldName)}</div>
            <div class="cmp-kkov-code">${esc(f[0])} · ${f[2]} let (${esc(formaLabel)})</div>
          </td>
          <td class="num">${fmtNum(f[4], 0)} / ${fmtNum(f[3], 0)}</td>
          <td class="num">${renderJpzBadge(r.avgJpz, f[6], f[7], 1)}</td>
          <td class="num">${minCellHtml}</td>
          <td class="num ${r.diff >= 6 ? "text-teal" : r.diff <= -6 ? "text-coral" : ""}"><strong>${fmtSigned(r.diff, 1, " b.")}</strong></td>
          <td><span class="band-pill ${r.band}">${bandLabels[r.band]}</span></td>
          <td class="num">${fmtNum(r.school.dep, 1, " %")}</td>
          <td>
            <button type="button" class="btn-secondary btn-xs" data-score-cmp="${esc(r.school.id)}">+ Porovnat</button>
          </td>
        </tr>
      `;
    })
    .join("");

  bodyEl.querySelectorAll<HTMLButtonElement>("[data-score-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.scoreOpen;
      if (id) host.openInExplorer(id);
    });
  });
  bodyEl.querySelectorAll<HTMLButtonElement>("[data-score-cmp]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.scoreCmp;
      if (id) host.addToCompare(id);
    });
  });
}

function renderCompareSearchDropdown(query: string, host: CompareHost): void {
  const resultsEl = document.getElementById("cmp-search-results");
  const appData = host.getAppData();
  if (!resultsEl || !appData) return;
  const norm = stripDiacritics(query.trim());
  if (norm.length < 2) {
    resultsEl.hidden = true;
    resultsEl.innerHTML = "";
    return;
  }
  const matches = appData.schools
    .filter((s) => stripDiacritics(`${s.n} ${s.ob} ${s.id}`).includes(norm))
    .slice(0, 10);

  if (matches.length === 0) {
    resultsEl.innerHTML = `<div class="search-option"><span class="search-option-meta">Žádná odpovídající škola</span></div>`;
    resultsEl.hidden = false;
    return;
  }

  resultsEl.innerHTML = matches
    .map(
      (s) => `
      <button type="button" class="search-option" data-cmp-pick="${esc(s.id)}">
        <span class="search-option-name">${esc(s.n)}</span>
        <span class="search-option-meta">${esc(s.ob)} · ${esc(s.kn)}</span>
      </button>
    `
    )
    .join("");
  resultsEl.hidden = false;

  resultsEl.querySelectorAll<HTMLButtonElement>("[data-cmp-pick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.cmpPick;
      resultsEl.hidden = true;
      if (id) {
        host.addToCompare(id);
      }
    });
  });
}

export function syncCompareControls(state: CompareScoreState): void {
  document.querySelectorAll<HTMLButtonElement>("[data-compare-sub]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.compareSub === state.compareSub);
  });
  const schoolsPane = document.getElementById("compare-pane-schools");
  const scorePane = document.getElementById("compare-pane-score");
  if (schoolsPane) schoolsPane.hidden = state.compareSub !== "schools";
  if (scorePane) scorePane.hidden = state.compareSub !== "score";

  const setVal = (id: string, val: string) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLSelectElement | null;
    if (el) el.value = val;
  };
  setVal("score-cj", String(state.scoreCj));
  setVal("score-cj-num", String(state.scoreCj));
  setVal("score-ma", String(state.scoreMa));
  setVal("score-ma-num", String(state.scoreMa));
  setVal("score-region", state.scoreRegion);
  setVal("score-founder", state.scoreFounder);
  setVal("score-length", state.scoreLength);
  setVal("score-sector", state.scoreSector);
  setVal("score-kkov", state.scoreKkov);
}

export function wireCompareControls(host: CompareHost): void {
  if (wired) return;
  wired = true;

  document.querySelectorAll<HTMLButtonElement>("[data-compare-sub]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sub = btn.dataset.compareSub as CompareSubTab | undefined;
      if (!sub) return;
      host.updateState({ compareSub: sub }, true);
      renderCompareAndScore(host);
    });
  });

  const searchInput = document.getElementById("cmp-search-input") as HTMLInputElement | null;
  searchInput?.addEventListener("input", () => {
    renderCompareSearchDropdown(searchInput.value, host);
  });
  document.addEventListener("click", (evt) => {
    const resultsEl = document.getElementById("cmp-search-results");
    if (
      resultsEl &&
      evt.target instanceof Node &&
      !resultsEl.contains(evt.target) &&
      evt.target !== searchInput
    ) {
      resultsEl.hidden = true;
    }
  });

  const syncScorePair = (rangeId: string, numId: string, key: "scoreCj" | "scoreMa") => {
    const range = document.getElementById(rangeId) as HTMLInputElement | null;
    const num = document.getElementById(numId) as HTMLInputElement | null;
    const apply = (raw: string, push: boolean) => {
      const clamped = Math.max(0, Math.min(50, Math.round(Number(raw) || 0)));
      if (range) range.value = String(clamped);
      if (num) num.value = String(clamped);
      scorePage = 1;
      host.updateState({ [key]: clamped } as Partial<CompareScoreState>, push);
      renderScoreOrientator(host);
    };
    range?.addEventListener("input", () => apply(range.value, false));
    range?.addEventListener("change", () => apply(range.value, true));
    num?.addEventListener("change", () => apply(num.value, true));
  };
  syncScorePair("score-cj", "score-cj-num", "scoreCj");
  syncScorePair("score-ma", "score-ma-num", "scoreMa");

  const bindSelect = (id: string, key: keyof CompareScoreState, resetKkov = false) => {
    const el = document.getElementById(id) as HTMLSelectElement | null;
    el?.addEventListener("change", () => {
      scorePage = 1;
      const patch: Partial<CompareScoreState> = { [key]: el.value };
      if (resetKkov) patch.scoreKkov = "ALL";
      host.updateState(patch, true);
      renderCompareAndScore(host);
    });
  };
  bindSelect("score-region", "scoreRegion");
  bindSelect("score-founder", "scoreFounder");
  bindSelect("score-length", "scoreLength");
  bindSelect("score-sector", "scoreSector", true);
  bindSelect("score-kkov", "scoreKkov");

  document.getElementById("score-band")?.addEventListener("change", () => {
    scorePage = 1;
    renderScoreOrientator(host);
  });

  document.getElementById("score-query")?.addEventListener("input", (e) => {
    scoreQuery = (e.target as HTMLInputElement).value;
    scorePage = 1;
    renderScoreOrientator(host);
  });

  document.querySelectorAll<HTMLButtonElement>("[data-score-sort]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.scoreSort as ScoreSortKey | undefined;
      if (!key) return;
      if (scoreSortKey === key) {
        scoreSortDir = scoreSortDir === "asc" ? "desc" : "asc";
      } else {
        scoreSortKey = key;
        scoreSortDir = key === "school" || key === "field" ? "asc" : "desc";
      }
      scorePage = 1;
      renderScoreOrientator(host);
    });
  });
}

export function renderCompareAndScore(host: CompareHost): void {
  const st = host.getState();
  syncCompareControls(st);
  if (st.compareSub === "schools") {
    renderSchoolsComparison(host);
  } else {
    renderScoreOrientator(host);
  }
}

export function resizeCompareCharts(): void {
  compareCurvesChart?.resize();
}
