import Graph from "graphology";
import Sigma from "sigma";
import { exportSigmaPng, type ExportLegendItem } from "./exportUtils";
import {
  ARCHETYPE_COLORS,
  ARCH_ORDER,
  FOUNDER_COLORS,
  KRAJ_NAMES,
  KRAJ_PALETTE,
  LAYER_LABELS,
  LEIDEN_PALETTE,
  esc,
  fmtNum,
  fmtSigned,
  formatPeriodLabel,
  formatSchoolLabel,
  renderJpzBadge,
  shortLabel,
  stripDiacritics,
} from "./shared";
import type {
  AppData,
  EdgeTuple,
  ExtendedEdgesData,
  FullGraphLayoutData,
  LayerKey,
  RoundKey,
  SchoolRecord,
  YearKey,
} from "./types";
import type { FullGraphColor, FullGraphLayout } from "./urlState";

export interface FullGraphControlState {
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
}

export interface FullGraphHost {
  getAppData: () => AppData | null;
  getSchoolById: () => Map<string, SchoolRecord>;
  getExtendedEdges: () => ExtendedEdgesData | null;
  ensureExtendedEdges: () => Promise<ExtendedEdgesData | null>;
  viewMatchesSector: (s: SchoolRecord, year: YearKey, sector: string) => boolean;
  getKkovName: (code: string) => string;
  getState: () => FullGraphControlState;
  updateState: (patch: Partial<FullGraphControlState>, pushHistory?: boolean) => void;
  openInExplorer: (schoolId: string) => void;
  addToCompare: (schoolId: string) => void;
}

let layoutCache: FullGraphLayoutData | null = null;
let layoutPromise: Promise<FullGraphLayoutData | null> | null = null;
let layoutFailed = false;

let fgSigma: Sigma | null = null;
let fgGraph: Graph | null = null;
let fgHoverNode: string | null = null;
let activeTargetNode: string | null = null;
let activeNeighborNodes = new Set<string>();
let activeIncidentEdges = new Set<string>();
let sortedCommIds: number[] = [];
let lastLayoutRendered: FullGraphLayout | null = null;
let lastColorRendered: FullGraphColor | null = null;
let lastGraphKey = "";
let hoverRafId: number | null = null;
let minWeightTimer: number | null = null;
let hostRef: FullGraphHost | null = null;
let controlsWired = false;

async function ensureFullGraphLayout(): Promise<FullGraphLayoutData | null> {
  if (layoutCache) return layoutCache;
  if (!layoutPromise) {
    layoutPromise = fetch(`./data/fullgraph_layout.json?v=${__FULLGRAPH_LAYOUT_HASH__}`)
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json() as Promise<FullGraphLayoutData>;
      })
      .then((data) => {
        layoutCache = data;
        layoutFailed = false;
        return data;
      })
      .catch(() => {
        layoutFailed = true;
        return null;
      });
  }
  return layoutPromise;
}

function getCommIndexMap(appData: AppData): number[] {
  if (sortedCommIds.length > 0) return sortedCommIds;
  const counts = new Map<number, number>();
  for (const s of appData.schools) {
    if (s.comm >= 0) {
      counts.set(s.comm, (counts.get(s.comm) ?? 0) + 1);
    }
  }
  sortedCommIds = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([cid]) => cid);
  return sortedCommIds;
}

function getNodeColor(s: SchoolRecord, mode: FullGraphColor, appData: AppData): string {
  if (mode === "arch") {
    return ARCHETYPE_COLORS[s.arch] ?? "#64748B";
  }
  if (mode === "kraj") {
    return KRAJ_PALETTE[s.kk] ?? "#64748B";
  }
  if (mode === "founder") {
    return FOUNDER_COLORS[s.z] ?? "#64748B";
  }
  if (mode === "da35") {
    if (s.da35 === null || s.da35 === undefined) return "#94A3B8";
    if (s.da35 >= 0) return "#059669";
    if (s.da35 >= -10) return "#0D9488";
    if (s.da35 >= -25) return "#D97706";
    return "#E11D48";
  }
  if (s.comm < 0) return "#94A3B8";
  const ordered = getCommIndexMap(appData);
  const idx = ordered.indexOf(s.comm);
  return LEIDEN_PALETTE[(idx >= 0 ? idx : s.comm) % LEIDEN_PALETTE.length];
}

function getLegendItems(mode: FullGraphColor, appData: AppData): ExportLegendItem[] {
  if (mode === "arch") {
    return ARCH_ORDER.filter((a) => a !== "Stabilní lokální jádro").map((arch) => ({
      label: arch,
      color: ARCHETYPE_COLORS[arch] ?? "#64748B",
    }));
  }
  if (mode === "founder") {
    return Object.entries(FOUNDER_COLORS).map(([label, color]) => ({ label, color }));
  }
  if (mode === "da35") {
    return [
      { label: "Růst / stagnace (>= 0 %)", color: "#059669" },
      { label: "Mírný pokles (−10 až 0 %)", color: "#0D9488" },
      { label: "Citelný pokles (−25 až −10 %)", color: "#D97706" },
      { label: "Vysoký pokles (< −25 %)", color: "#E11D48" },
    ];
  }
  if (mode === "kraj") {
    return Object.entries(KRAJ_PALETTE)
      .slice(0, 7)
      .map(([kk, color]) => ({
        label: KRAJ_NAMES[kk]?.replace(" kraj", "").replace("Hlavní město ", "") ?? kk,
        color,
      }));
  }
  const ordered = getCommIndexMap(appData);
  const items: ExportLegendItem[] = ordered.slice(0, 8).map((cid, idx) => ({
    label: `Komunita ${cid}`,
    color: LEIDEN_PALETTE[idx % LEIDEN_PALETTE.length],
  }));
  items.push({ label: "Další / mimo klastr", color: "#94A3B8" });
  return items;
}

function getEdgesForPeriod(
  appData: AppData,
  ext: ExtendedEdgesData | null,
  year: YearKey,
  round: RoundKey,
  layer: LayerKey
): EdgeTuple[] {
  if (round === "1" && year === "2026") {
    return appData.edges["2026"]?.[layer] ?? [];
  }
  return ext?.[round]?.[year]?.[layer] ?? [];
}

function recomputeActiveNeighborhood(): void {
  activeNeighborNodes.clear();
  activeIncidentEdges.clear();
  if (!fgGraph || !hostRef) {
    activeTargetNode = null;
    return;
  }
  const focus = hostRef.getState().fgFocus;
  const candidate =
    fgHoverNode && fgGraph.hasNode(fgHoverNode)
      ? fgHoverNode
      : focus && fgGraph.hasNode(focus)
        ? focus
        : null;
  activeTargetNode = candidate;
  if (!candidate) return;

  activeNeighborNodes.add(candidate);
  fgGraph.forEachNeighbor(candidate, (nbr) => {
    activeNeighborNodes.add(nbr);
  });
  fgGraph.forEachEdge(candidate, (edgeKey) => {
    activeIncidentEdges.add(edgeKey);
  });
}

function scheduleHoverRefresh(): void {
  if (hoverRafId !== null) return;
  hoverRafId = window.requestAnimationFrame(() => {
    hoverRafId = null;
    recomputeActiveNeighborhood();
    fgSigma?.setSetting("zIndex", Boolean(activeTargetNode));
    fgSigma?.refresh({ skipIndexation: true });
  });
}

function renderLegend(mode: FullGraphColor, appData: AppData): void {
  const legendEl = document.getElementById("fg-legend");
  if (!legendEl) return;
  const items = getLegendItems(mode, appData);
  legendEl.innerHTML = items
    .map(
      (it) =>
        `<span class="legend-item"><span class="legend-swatch" style="background:${it.color}"></span>${esc(it.label)}</span>`
    )
    .join("");
}

function renderInspector(
  edgesForPeriod: EdgeTuple[],
  schoolById: Map<string, SchoolRecord>,
  host: FullGraphHost
): void {
  const box = document.getElementById("fg-inspector");
  if (!box) return;
  const st = host.getState();
  const focusId = st.fgFocus;
  const school = focusId ? schoolById.get(focusId) : null;

  if (!school) {
    box.innerHTML = `
      <div class="fg-inspector-empty">
        <h4>Celostátní síť přelivů ČR</h4>
        <p>Klikněte na libovolný uzel v grafu nebo vyhledejte školu v horním poli. Zvýrazní se její bezprostřední 1-hop sousedství a detaily vazeb.</p>
        <ul class="fg-tips-list">
          <li><strong>Velikost uzlu:</strong> podle přijatých žáků (2026).</li>
          <li><strong>Posuvník hran:</strong> upravuje minimální sílu vazby pro čitelnost grafu.</li>
          <li><strong>Rozvržení:</strong> Komunitní (síťové shluky), GPS mapa ČR nebo Trofická hierarchie.</li>
        </ul>
      </div>
    `;
    return;
  }

  const incoming: Array<{ id: string; w: number; jpz: number | null }> = [];
  const outgoing: Array<{ id: string; w: number; jpz: number | null }> = [];
  for (const e of edgesForPeriod) {
    if (e[2] < st.fgMinWeight) continue;
    if (e[1] === school.id && (!fgGraph || fgGraph.hasNode(e[0]))) {
      incoming.push({ id: e[0], w: e[2], jpz: e[3] });
    } else if (e[0] === school.id && (!fgGraph || fgGraph.hasNode(e[1]))) {
      outgoing.push({ id: e[1], w: e[2], jpz: e[3] });
    }
  }
  incoming.sort((a, b) => b.w - a.w);
  outgoing.sort((a, b) => b.w - a.w);

  const renderPeerRows = (rows: Array<{ id: string; w: number; jpz: number | null }>, dir: string) => {
    if (rows.length === 0) {
      return `<p class="fg-muted">Žádné hrany nad prahem ${st.fgMinWeight} žáků.</p>`;
    }
    return `
      <ul class="fg-peer-list">
        ${rows
          .slice(0, 6)
          .map((row) => {
            const peer = schoolById.get(row.id);
            const label = peer ? formatSchoolLabel(peer, 30) : row.id;
            return `<li>
              <button type="button" class="fg-peer-btn" data-fg-jump="${esc(row.id)}">
                <span class="fg-peer-name">${esc(label)}</span>
                <span class="fg-peer-meta">${dir} <strong>${fmtNum(row.w, 0)}</strong>${row.jpz ? ` · ${fmtNum(row.jpz, 1)} b.` : ""}</span>
              </button>
            </li>`;
          })
          .join("")}
      </ul>
    `;
  };

  box.innerHTML = `
    <div class="fg-inspector-card">
      <div class="fg-inspector-head">
        <div>
          <span class="archetype-badge" style="--arch-color:${ARCHETYPE_COLORS[school.arch] ?? "#64748B"}">${esc(school.arch)}</span>
          <h4>${esc(formatSchoolLabel(school))}</h4>
          <div class="fg-sub">${esc(school.kn)} · ${esc(school.z)} · Komunita ${school.comm >= 0 ? `#${school.comm}` : "mimo klastr"}</div>
        </div>
        <button type="button" class="fg-clear-btn" id="fg-clear-focus" title="Zrušit výběr">✕</button>
      </div>

      <div class="fg-kpi-mini">
        <div><span>Přijatí 2026</span><strong>${fmtNum(school.prij, 0)}</strong></div>
        <div><span>Závislost P2+</span><strong>${fmtNum(school.dep, 1, " %")}</strong></div>
        <div><span>NSI</span><strong class="${school.nsi >= 0 ? "text-teal" : "text-coral"}">${fmtSigned(school.nsi, 2)}</strong></div>
        <div><span>JPZ přijatých</span><strong>${renderJpzBadge(school.jpz_i, school.cj_i, school.ma_i, 1)}</strong></div>
        <div><span>Dopad 2035</span><strong class="${(school.da35 ?? 0) < -10 ? "text-coral" : ""}">${fmtSigned(school.da35, 1, " %")}</strong></div>
        <div><span>P2+ 2035</span><strong class="text-coral">${fmtSigned(school.p2_35, 1, " %")}</strong></div>
      </div>

      <div class="fg-actions-row">
        <button type="button" class="btn-primary btn-sm" id="fg-open-explorer">Otevřít v Průzkumníkovi</button>
        <button type="button" class="btn-secondary btn-sm" id="fg-add-compare">+ Porovnat</button>
      </div>

      <div class="fg-flows-block">
        <h5>Přítok (${incoming.length} škol)</h5>
        ${renderPeerRows(incoming, "←")}
      </div>
      <div class="fg-flows-block">
        <h5>Odtok (${outgoing.length} škol)</h5>
        ${renderPeerRows(outgoing, "→")}
      </div>
    </div>
  `;

  box.querySelector("#fg-clear-focus")?.addEventListener("click", () => {
    host.updateState({ fgFocus: "" }, true);
    renderFullGraph(host);
  });
  box.querySelector("#fg-open-explorer")?.addEventListener("click", () => {
    host.openInExplorer(school.id);
  });
  box.querySelector("#fg-add-compare")?.addEventListener("click", () => {
    host.addToCompare(school.id);
  });
  box.querySelectorAll<HTMLButtonElement>("[data-fg-jump]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.fgJump;
      if (targetId) {
        host.updateState({ fgFocus: targetId }, true);
        renderFullGraph(host, true);
      }
    });
  });
}

function renderSearchDropdown(query: string, host: FullGraphHost): void {
  const resultsEl = document.getElementById("fg-search-results");
  const appData = host.getAppData();
  if (!resultsEl || !appData) return;
  const norm = stripDiacritics(query.trim());
  if (norm.length < 2) {
    resultsEl.hidden = true;
    resultsEl.innerHTML = "";
    return;
  }

  const matches = appData.schools
    .filter((s) => {
      const hay = stripDiacritics(`${s.n} ${s.ob} ${s.orp} ${s.id}`);
      return hay.includes(norm);
    })
    .slice(0, 10);

  if (matches.length === 0) {
    resultsEl.innerHTML = `<div class="search-option"><span class="search-option-meta">Žádná odpovídající škola</span></div>`;
    resultsEl.hidden = false;
    return;
  }

  resultsEl.innerHTML = matches
    .map(
      (s) => `
      <button type="button" class="search-option" data-fg-pick="${esc(s.id)}">
        <span class="search-option-name">${esc(s.n)}</span>
        <span class="search-option-meta">${esc(s.ob)} · ${esc(s.kn)}</span>
      </button>
    `
    )
    .join("");
  resultsEl.hidden = false;

  resultsEl.querySelectorAll<HTMLButtonElement>("[data-fg-pick]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.fgPick;
      resultsEl.hidden = true;
      if (id) {
        host.updateState({ fgFocus: id }, true);
        renderFullGraph(host, true);
      }
    });
  });
}

export function populateFullGraphFilters(appData: AppData): void {
  const regionSel = document.getElementById("fg-region") as HTMLSelectElement | null;
  if (regionSel && regionSel.options.length <= 1) {
    const krajCodes = Array.from(new Set(appData.schools.map((s) => s.kk))).sort();
    for (const kk of krajCodes) {
      const opt = document.createElement("option");
      opt.value = kk;
      opt.textContent = KRAJ_NAMES[kk] ?? kk;
      regionSel.appendChild(opt);
    }
  }

  const commSel = document.getElementById("fg-comm") as HTMLSelectElement | null;
  if (commSel && commSel.options.length <= 1) {
    const counts = new Map<number, number>();
    for (const s of appData.schools) {
      counts.set(s.comm, (counts.get(s.comm) ?? 0) + 1);
    }
    const ordered = getCommIndexMap(appData);
    for (const cid of ordered) {
      const opt = document.createElement("option");
      opt.value = String(cid);
      opt.textContent = `Komunita #${cid} (${counts.get(cid) ?? 0} škol)`;
      commSel.appendChild(opt);
    }
    if (counts.has(-1)) {
      const opt = document.createElement("option");
      opt.value = "-1";
      opt.textContent = `Mimo klastr (${counts.get(-1) ?? 0} škol)`;
      commSel.appendChild(opt);
    }
  }

  const sectorSel = document.getElementById("fg-sector") as HTMLSelectElement | null;
  if (sectorSel && sectorSel.options.length <= 1 && appData.kkov_catalog) {
    const sectors = Array.from(new Set(appData.kkov_catalog.map((k) => k.m))).sort();
    for (const sec of sectors) {
      const opt = document.createElement("option");
      opt.value = sec;
      opt.textContent = sec;
      sectorSel.appendChild(opt);
    }
  }
}

export function syncFullGraphControls(state: FullGraphControlState): void {
  const setVal = (id: string, val: string) => {
    const el = document.getElementById(id) as HTMLSelectElement | HTMLInputElement | null;
    if (el) el.value = val;
  };
  setVal("fg-layout", state.fgLayout);
  setVal("fg-color", state.fgColor);
  setVal("fg-layer", state.fgLayer);
  setVal("fg-year", state.fgYear);
  setVal("fg-round", state.fgRound);
  setVal("fg-min-weight", String(state.fgMinWeight));
  setVal("fg-region", state.fgRegion);
  setVal("fg-comm", state.fgComm);
  setVal("fg-founder", state.fgFounder);
  setVal("fg-sector", state.fgSector);

  const badge = document.getElementById("fg-min-weight-val");
  if (badge) badge.textContent = `≥ ${state.fgMinWeight}`;
}

export function wireFullGraphControls(host: FullGraphHost): void {
  hostRef = host;
  if (controlsWired) return;
  controlsWired = true;

  const bindSelect = (id: string, key: keyof FullGraphControlState) => {
    const el = document.getElementById(id) as HTMLSelectElement | null;
    el?.addEventListener("change", () => {
      host.updateState({ [key]: el.value } as Partial<FullGraphControlState>, true);
      renderFullGraph(host);
    });
  };

  bindSelect("fg-layout", "fgLayout");
  bindSelect("fg-color", "fgColor");
  bindSelect("fg-layer", "fgLayer");
  bindSelect("fg-year", "fgYear");
  bindSelect("fg-round", "fgRound");
  bindSelect("fg-region", "fgRegion");
  bindSelect("fg-comm", "fgComm");
  bindSelect("fg-founder", "fgFounder");
  bindSelect("fg-sector", "fgSector");

  const minSlider = document.getElementById("fg-min-weight") as HTMLInputElement | null;
  const minVal = document.getElementById("fg-min-weight-val");
  minSlider?.addEventListener("input", () => {
    const v = Number(minSlider.value);
    if (minVal) minVal.textContent = `≥ ${v}`;
    host.updateState({ fgMinWeight: v }, false);
    if (minWeightTimer !== null) window.clearTimeout(minWeightTimer);
    minWeightTimer = window.setTimeout(() => {
      minWeightTimer = null;
      void renderFullGraph(host);
    }, 100);
  });
  minSlider?.addEventListener("change", () => {
    if (minWeightTimer !== null) {
      window.clearTimeout(minWeightTimer);
      minWeightTimer = null;
    }
    host.updateState({ fgMinWeight: Number(minSlider.value) }, true);
    void renderFullGraph(host);
  });

  const searchInput = document.getElementById("fg-search-input") as HTMLInputElement | null;
  searchInput?.addEventListener("input", () => {
    renderSearchDropdown(searchInput.value, host);
  });
  document.addEventListener("click", (evt) => {
    const resultsEl = document.getElementById("fg-search-results");
    if (
      resultsEl &&
      evt.target instanceof Node &&
      !resultsEl.contains(evt.target) &&
      evt.target !== searchInput
    ) {
      resultsEl.hidden = true;
    }
  });

  document.getElementById("fg-reset-filters")?.addEventListener("click", () => {
    host.updateState(
      {
        fgRegion: "ALL",
        fgComm: "ALL",
        fgFounder: "ALL",
        fgSector: "ALL",
        fgMinWeight: 3,
        fgFocus: "",
      },
      true
    );
    if (searchInput) searchInput.value = "";
    syncFullGraphControls(host.getState());
    renderFullGraph(host);
  });

  document.getElementById("fg-zoom-in")?.addEventListener("click", () => {
    fgSigma?.getCamera().animatedZoom({ duration: 250 });
  });
  document.getElementById("fg-zoom-out")?.addEventListener("click", () => {
    fgSigma?.getCamera().animatedUnzoom({ duration: 250 });
  });
  document.getElementById("fg-zoom-reset")?.addEventListener("click", () => {
    fgSigma?.getCamera().animatedReset({ duration: 300 });
  });

  document.getElementById("fg-export-png")?.addEventListener("click", () => {
    const appData = host.getAppData();
    if (!appData) return;
    const st = host.getState();
    const layoutLabels: Record<FullGraphLayout, string> = {
      fa2: "Komunitní rozvržení (FA2)",
      gps: "Geografická mapa ČR (GPS)",
      hier: "Trofická hierarchie × region",
    };
    const parts = [
      layoutLabels[st.fgLayout],
      LAYER_LABELS[st.fgLayer],
      formatPeriodLabel(st.fgYear, st.fgRound),
      `hrany ≥ ${st.fgMinWeight} žáků`,
    ];
    if (st.fgRegion !== "ALL") parts.push(KRAJ_NAMES[st.fgRegion] ?? st.fgRegion);
    if (st.fgFounder !== "ALL") parts.push(st.fgFounder);
    if (st.fgComm !== "ALL") parts.push(`Komunita ${st.fgComm}`);

    exportSigmaPng(fgSigma, {
      filename: `kompletni-graf-${st.fgLayout}-${st.fgYear}.png`,
      title: "Celostátní síť přelivů středních škol ČR",
      subtitle: parts.join(" · "),
      legendItems: getLegendItems(st.fgColor, appData),
    });
  });
}

export async function renderFullGraph(host: FullGraphHost, zoomToFocus = false): Promise<void> {
  hostRef = host;
  const appData = host.getAppData();
  const stage = document.getElementById("fg-sigma-container");
  const statusEl = document.getElementById("fg-stats-badge");
  if (!appData || !stage) return;

  populateFullGraphFilters(appData);
  const st = host.getState();
  syncFullGraphControls(st);
  renderLegend(st.fgColor, appData);

  const layoutData = await ensureFullGraphLayout();
  if (!layoutData) {
    if (statusEl) {
      statusEl.textContent = layoutFailed
        ? "Nepodařilo se načíst rozvržení grafu."
        : "Načítání rozvržení grafu…";
    }
    return;
  }

  let ext = host.getExtendedEdges();
  if ((st.fgYear !== "2026" || st.fgRound !== "1") && !ext) {
    if (statusEl) statusEl.textContent = "Načítání dat období…";
    ext = await host.ensureExtendedEdges();
  }

  const coordsMap = layoutData[st.fgLayout];
  const schoolById = host.getSchoolById();
  const rawEdges = getEdgesForPeriod(appData, ext, st.fgYear, st.fgRound, st.fgLayer);
  const structuralKey = `${st.fgYear}|${st.fgRound}|${st.fgLayer}|${st.fgMinWeight}|${st.fgRegion}|${st.fgComm}|${st.fgFounder}|${st.fgSector}`;

  if (fgSigma && fgGraph && lastGraphKey === structuralKey) {
    let layoutChanged = false;
    if (lastLayoutRendered !== st.fgLayout) {
      layoutChanged = true;
      fgGraph.forEachNode((id) => {
        const xy = coordsMap[id] ?? [0, 0];
        fgGraph!.setNodeAttribute(id, "x", xy[0]);
        fgGraph!.setNodeAttribute(id, "y", xy[1]);
      });
      lastLayoutRendered = st.fgLayout;
    }
    if (lastColorRendered !== st.fgColor) {
      fgGraph.forEachNode((id) => {
        const s = schoolById.get(id);
        if (!s) return;
        const c = getNodeColor(s, st.fgColor, appData);
        fgGraph!.setNodeAttribute(id, "color", c);
        fgGraph!.setNodeAttribute(id, "origColor", c);
      });
      lastColorRendered = st.fgColor;
    }
    recomputeActiveNeighborhood();
    fgSigma.setSetting("zIndex", Boolean(activeTargetNode));
    fgSigma.refresh({ skipIndexation: !layoutChanged });

    if (layoutChanged) {
      fgSigma.getCamera().animatedReset({ duration: 250 });
    } else if (zoomToFocus && st.fgFocus && fgGraph.hasNode(st.fgFocus)) {
      const attrs = fgSigma.getNodeDisplayData(st.fgFocus);
      if (attrs) {
        fgSigma.getCamera().animate({ x: attrs.x, y: attrs.y, ratio: 0.28 }, { duration: 420 });
      }
    }
    renderInspector(rawEdges, schoolById, host);
    return;
  }

  const matchingSchools = appData.schools.filter((s) => {
    if (st.fgRegion !== "ALL" && s.kk !== st.fgRegion) return false;
    if (st.fgComm !== "ALL" && String(s.comm) !== st.fgComm) return false;
    if (st.fgFounder !== "ALL" && s.z !== st.fgFounder) return false;
    if (st.fgSector !== "ALL" && !host.viewMatchesSector(s, st.fgYear, st.fgSector)) return false;
    return true;
  });

  const allowedIds = new Set(matchingSchools.map((s) => s.id));

  const graph = new Graph({ multi: false, type: "directed" });

  for (const s of matchingSchools) {
    const xy = coordsMap[s.id] ?? [0, 0];
    const size = Math.max(3.2, Math.min(13.5, 2.4 + Math.sqrt(Math.max(s.prij, 10)) * 0.48));
    const col = getNodeColor(s, st.fgColor, appData);
    graph.addNode(s.id, {
      x: xy[0],
      y: xy[1],
      size,
      color: col,
      label: shortLabel(s.n, 28),
      origColor: col,
      origSize: size,
    });
  }

  const candidateEdges: Array<[string, string, number, number]> = [];
  for (const e of rawEdges) {
    const [src, dst, w] = e;
    if (w < st.fgMinWeight || src === dst) continue;
    if (!allowedIds.has(src) || !allowedIds.has(dst)) continue;
    if (graph.hasNode(src) && graph.hasNode(dst)) {
      candidateEdges.push([src, dst, w, Math.max(0.6, Math.min(4.2, 0.4 + Math.log1p(w) * 0.72))]);
    }
  }
  const denseEdges = candidateEdges.length > 1200;
  let keptEdges = 0;
  for (const [src, dst, w, size] of candidateEdges) {
    const key = `${src}->${dst}`;
    if (!graph.hasEdge(src, dst)) {
      graph.addDirectedEdgeWithKey(key, src, dst, {
        weight: w,
        size,
        type: denseEdges ? "line" : "arrow",
        color: "rgba(148, 163, 184, 0.28)",
      });
      keptEdges += 1;
    }
  }

  if (statusEl) {
    statusEl.textContent = `${fmtNum(matchingSchools.length, 0)} / ${fmtNum(appData.schools.length, 0)} škol · ${fmtNum(keptEdges, 0)} hran (≥ ${st.fgMinWeight} žáků)`;
  }

  lastGraphKey = structuralKey;
  lastColorRendered = st.fgColor;
  fgGraph = graph;
  recomputeActiveNeighborhood();

  if (!fgSigma) {
    fgSigma = new Sigma(graph, stage, {
      renderEdgeLabels: false,
      enableEdgeEvents: false,
      defaultNodeType: "circle",
      defaultEdgeType: denseEdges ? "line" : "arrow",
      labelDensity: 0.08,
      labelGridCellSize: 90,
      labelRenderedSizeThreshold: 9,
      zIndex: Boolean(activeTargetNode),
      nodeReducer: (node, data) => {
        if (!activeTargetNode) return data;
        const res = { ...data };
        if (node === activeTargetNode) {
          res.highlighted = true;
          res.size = (Number(data.origSize) || 6) * 1.45;
          res.zIndex = 3;
        } else if (activeNeighborNodes.has(node)) {
          res.zIndex = 2;
          res.size = (Number(data.origSize) || 5) * 1.15;
        } else {
          res.color = "#E2E8F0";
          res.label = "";
          res.zIndex = 0;
        }
        return res;
      },
      edgeReducer: (edge, data) => {
        if (!activeTargetNode) return data;
        const res = { ...data };
        if (activeIncidentEdges.has(edge)) {
          const [src] = fgGraph ? fgGraph.extremities(edge) : ["", ""];
          res.color = src === activeTargetNode ? "#E11D48" : "#0F766E";
          res.size = Math.max(1.8, Number(data.size) * 1.4);
          res.type = "arrow";
          res.zIndex = 2;
        } else {
          res.hidden = true;
        }
        return res;
      },
    });

    fgSigma.on("enterNode", ({ node }) => {
      fgHoverNode = node;
      stage.style.cursor = "pointer";
      scheduleHoverRefresh();
    });

    fgSigma.on("leaveNode", () => {
      fgHoverNode = null;
      stage.style.cursor = "default";
      scheduleHoverRefresh();
    });

    fgSigma.on("clickNode", ({ node }) => {
      if (!hostRef) return;
      hostRef.updateState({ fgFocus: node }, true);
      recomputeActiveNeighborhood();
      fgSigma?.setSetting("zIndex", Boolean(activeTargetNode));
      fgSigma?.refresh({ skipIndexation: true });
      const curSt = hostRef.getState();
      const curApp = hostRef.getAppData();
      if (curApp) {
        const curEdges = getEdgesForPeriod(
          curApp,
          hostRef.getExtendedEdges(),
          curSt.fgYear,
          curSt.fgRound,
          curSt.fgLayer
        );
        renderInspector(curEdges, hostRef.getSchoolById(), hostRef);
      }
    });

    fgSigma.on("clickStage", () => {
      if (!hostRef) return;
      if (hostRef.getState().fgFocus) {
        hostRef.updateState({ fgFocus: "" }, true);
        recomputeActiveNeighborhood();
        fgSigma?.setSetting("zIndex", Boolean(activeTargetNode));
        fgSigma?.refresh({ skipIndexation: true });
        const curSt = hostRef.getState();
        const curApp = hostRef.getAppData();
        if (curApp) {
          const curEdges = getEdgesForPeriod(
            curApp,
            hostRef.getExtendedEdges(),
            curSt.fgYear,
            curSt.fgRound,
            curSt.fgLayer
          );
          renderInspector(curEdges, hostRef.getSchoolById(), hostRef);
        }
      }
    });
  } else {
    fgSigma.setSetting("defaultEdgeType", denseEdges ? "line" : "arrow");
    fgSigma.setSetting("zIndex", Boolean(activeTargetNode));
    fgSigma.setGraph(graph);
  }

  if (lastLayoutRendered !== st.fgLayout) {
    lastLayoutRendered = st.fgLayout;
    fgSigma.getCamera().animatedReset({ duration: 250 });
  } else if (zoomToFocus && st.fgFocus && graph.hasNode(st.fgFocus)) {
    const attrs = fgSigma.getNodeDisplayData(st.fgFocus);
    if (attrs) {
      fgSigma.getCamera().animate({ x: attrs.x, y: attrs.y, ratio: 0.28 }, { duration: 420 });
    }
  }

  renderInspector(rawEdges, schoolById, host);
}

export function resizeFullGraph(): void {
  fgSigma?.resize();
  fgSigma?.refresh();
}
