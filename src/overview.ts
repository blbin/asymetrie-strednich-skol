import type { AppData, SchoolRecord } from "./types";
import { esc, fmtNum, fmtSigned, formatSchoolLabel } from "./shared";
import type { AppUrlState, TabId } from "./urlState";

export interface OverviewActions {
  openTab: (tab: TabId, patch?: Partial<AppUrlState>) => void;
  openSchool: (schoolId: string, tab?: TabId) => void;
  openCompare: (schoolIds: string[]) => void;
}

interface CaseStudySpec {
  id: string;
  tag: string;
  headline: string;
  insight: string;
}

const CASE_STUDIES: CaseStudySpec[] = [
  {
    id: "600005542",
    tag: "Mezileiérový most · Btw #1",
    headline: "Smíchovská SPŠ, gymnázium a hotelová škola",
    insight:
      "Nejvyšší zprostředkovatelská centralita (Betweenness) v ČR: propojuje gymnaziální a IT klastry napříč Prahou i Středočeským krajem.",
  },
  {
    id: "600005691",
    tag: "Elitní tahoun · NSI > 0",
    headline: "Gymnázium Jana Keplera",
    insight:
      "Extrémně vysoký průměr JPZ přijatých a čistý přítok z 1. priority. Demografický pokles snižuje přetlak spíše než reálnou naplněnost.",
  },
  {
    id: "600013626",
    tag: "Moravský spádový uzel",
    headline: "Gymnázium Matyáše Lercha, Brno",
    insight:
      "Hlavní gravitační jádro brněnské sítě v komunitě Jihomoravského kraje s minimálním odchodem uchazečů na náhradní školy.",
  },
  {
    id: "600004775",
    tag: "Citlivost na přeliv P2+",
    headline: "Obchodní akademie Vinohradská",
    insight:
      "Ukázkový přestupní uzel v centru Prahy: stabilní příliv uchazečů z 2.+ priorit neúspěšných u výběrových gymnázií a lyceí.",
  },
  {
    id: "600005267",
    tag: "Záchranná síť / P2+ expozice",
    headline: "Klasické gymnázium Modřany a ZŠ",
    insight:
      "Výrazný podíl uchazečů přijatých ze sekundárních priorit znamená nadprůměrnou citlivost na slábnutí ročníků po roce 2030.",
  },
  {
    id: "600009301",
    tag: "Demograficky exponovaný region",
    headline: "Střední škola logistická Dalovice",
    insight:
      "Karlovarský kraj vykazuje hlubší úbytek 15leté kohorty a nižší hustotu přeshraničních přelivů než metropolitní oblasti.",
  },
];

let overviewRendered = false;

export function renderOverviewView(
  appData: AppData,
  schoolById: Map<string, SchoolRecord>,
  actions: OverviewActions
): void {
  const root = document.getElementById("overview-root");
  if (!root || overviewRendered) return;

  const metaAny = appData.meta as AppData["meta"] & {
    gds?: {
      leiden_pref_2026_count?: number;
      leiden_pref_2026_modularity?: number;
      wcc_real_2026_largest?: number;
    };
    asymmetry?: {
      PRELIV_REALIZOVANY?: {
        mean_abs_asymmetry?: number;
        share_strictly_one_way_pct?: number;
      };
    };
  };

  const asym = metaAny.asymmetry?.PRELIV_REALIZOVANY;
  const gds = metaAny.gds;

  const foundersList = appData.founders ?? [];
  const totalAdmitted =
    foundersList.reduce((acc, f) => acc + f.prijati_2026, 0) ||
    appData.archetypes.reduce((acc, a) => acc + a.prijati_2026_sim, 0);

  const da35Pct =
    foundersList.length > 0 && totalAdmitted > 0
      ? foundersList.reduce((acc, f) => acc + f.prijati_2026 * f.da_zmena_2035_pct, 0) /
        totalAdmitted
      : appData.archetypes.length > 0 && totalAdmitted > 0
        ? appData.archetypes.reduce((acc, a) => acc + a.prijati_2026_sim * a.da_zmena_2035_pct, 0) /
          totalAdmitted
        : -5.66;

  const daP2Pct =
    foundersList.length > 0 && totalAdmitted > 0
      ? foundersList.reduce((acc, f) => acc + f.prijati_2026 * f.da_zmena_p2plus_2035_pct, 0) /
        totalAdmitted
      : appData.archetypes.length > 0 && totalAdmitted > 0
        ? appData.archetypes.reduce(
            (acc, a) => acc + a.prijati_2026_sim * a.da_zmena_p2plus_2035_pct,
            0
          ) / totalAdmitted
        : -23.9;

  const publicP2 =
    foundersList.find((f) => f.zrizovatel_skupina === "Veřejný")?.podil_p2plus_2026_pct ?? 22.4;
  const privateP2 =
    foundersList.find((f) => f.zrizovatel_skupina === "Soukromý")?.podil_p2plus_2026_pct ?? 29.46;

  const csu15Pct = appData.advanced?.csu_cohorts_11_13_15?.["15"]?.chg_2026_2035_pct ?? -10.0;
  const oneWayPct = asym?.share_strictly_one_way_pct ?? 76.55;
  const meanAsym = asym?.mean_abs_asymmetry ?? 0.865;
  const leidenCount = gds?.leiden_pref_2026_count ?? 13;
  const modularity = gds?.leiden_pref_2026_modularity ?? 0.763;
  const wccLargest = gds?.wcc_real_2026_largest ?? 1193;

  const studyCardsHtml = CASE_STUDIES.map((cs) => {
    const s = schoolById.get(cs.id);
    const metaLine = s
      ? `${esc(s.kn)} · ${esc(s.z)} · P2+ ${fmtNum(s.dep, 1, " %")} · JPZ ${fmtNum(s.jpz_i, 1, " b.")}`
      : "";
    return `
      <article class="ov-case-card">
        <div class="ov-case-top">
          <span class="ov-case-tag">${esc(cs.tag)}</span>
          ${s ? `<span class="ov-case-arch">${esc(s.arch)}</span>` : ""}
        </div>
        <h3>${esc(s ? formatSchoolLabel(s) : cs.headline)}</h3>
        ${metaLine ? `<div class="ov-case-meta">${metaLine}</div>` : ""}
        <p>${esc(cs.insight)}</p>
        <div class="ov-case-actions">
          <button type="button" class="ov-link-btn" data-ov-school="${esc(cs.id)}">Otevřít v Průzkumníkovi →</button>
          <button type="button" class="ov-link-btn secondary" data-ov-fullgraph="${esc(cs.id)}">Zobrazit v síti ČR</button>
        </div>
      </article>
    `;
  }).join("");

  root.innerHTML = `
    <section class="ov-hero">
      <div class="ov-hero-copy">
        <span class="ov-eyebrow">Výzkumný přehled · Konkurenční inteligence SŠ (2024–2035)</span>
        <h2>Asymetrie přelivů středních škol: kdo přetahuje poptávku a koho zasáhne demografický zlom</h2>
        <p>
          Interaktivní analýza ${fmtNum(appData.meta.schools_count, 0)} středních škol v ČR na datech
          CERMAT DiPSy (2024–2026) a populační projekce ČSÚ (2026–2035). Sleduje trojvrstvý graf přelivu
          uchazečů: preferenční spád (V1), realizovaný přeliv neúspěšných (V2) a kanonické vysávání z nižších priorit (V3).
        </p>
        <div class="ov-hero-cta">
          <button type="button" class="btn-primary" id="ov-go-explorer">Otevřít Průzkumník školy</button>
          <button type="button" class="btn-secondary" id="ov-go-fullgraph">Kompletní graf (${fmtNum(appData.meta.schools_count, 0)} škol)</button>
          <button type="button" class="btn-secondary" id="ov-go-compare">Porovnávač &amp; JPZ</button>
        </div>
      </div>
      <div class="ov-kpi-grid">
        <div class="ov-kpi">
          <span class="ov-kpi-label">Analyzované školy</span>
          <strong class="ov-kpi-val">${fmtNum(appData.meta.schools_count, 0)}</strong>
          <span class="ov-kpi-sub">${fmtNum(appData.meta.total_applicants_2024_2026, 0)} uchazečů (2024–2026)</span>
        </div>
        <div class="ov-kpi">
          <span class="ov-kpi-label">Jednosměrné hrany (V2)</span>
          <strong class="ov-kpi-val">${fmtNum(oneWayPct, 1, " %")}</strong>
          <span class="ov-kpi-sub">Průměrná asymetrie |A| = ${fmtNum(meanAsym, 3)}</span>
        </div>
        <div class="ov-kpi">
          <span class="ov-kpi-label">Leiden komunity (V1)</span>
          <strong class="ov-kpi-val">${fmtNum(leidenCount, 0)} klastrů</strong>
          <span class="ov-kpi-sub">Modularita Q = ${fmtNum(modularity, 3)} · hlavní graf ${fmtNum(wccLargest, 0)} škol</span>
        </div>
        <div class="ov-kpi">
          <span class="ov-kpi-label">Eroze P2+ přelivu (2035)</span>
          <strong class="ov-kpi-val text-coral">${fmtSigned(daP2Pct, 1, " %")}</strong>
          <span class="ov-kpi-sub">ČSÚ 15letí ${fmtSigned(csu15Pct, 1, " %")} · DA celkem ${fmtSigned(da35Pct, 1, " %")}</span>
        </div>
      </div>
    </section>

    <section class="ov-section">
      <div class="ov-section-head">
        <h3>5 hlavních empirických zjištění studie</h3>
        <span>Kliknutím přejdete přímo do příslušné analytické záložky</span>
      </div>
      <div class="ov-findings-grid">
        <button type="button" class="ov-finding-card" data-ov-tab="fullgraph" data-ov-layout="gps" data-ov-color="leiden">
          <span class="ov-num">01</span>
          <strong>Jednosměrný koridor místo oboustranné soutěže</strong>
          <p>${fmtNum(oneWayPct, 1, " %")} všech párů škol v realizovaném přelivu (V2) je striktně jednosměrných. Uchazeči proudí z převisových gymnázií směrem ke smíšeným a záchranným školám, nikoliv naopak.</p>
        </button>
        <button type="button" class="ov-finding-card" data-ov-tab="stresstest">
          <span class="ov-num">02</span>
          <strong>Nelineární propad náhradní poptávky P2+ (${fmtSigned(daP2Pct, 1, " %")})</strong>
          <p>Ačkoliv 15letá kohorta do roku 2035 klesne zhruba o ${fmtNum(Math.abs(csu15Pct), 1, " %")}, nejžádanější školy si naplní 1. prioritu — přeliv z 2.+ priorit proto vysychá více než dvojnásobně.</p>
        </button>
        <button type="button" class="ov-finding-card" data-ov-tab="geomap">
          <span class="ov-num">03</span>
          <strong>Přetok přes hranice krajů (Praha ↔ Středočeský kraj)</strong>
          <p>Silné metropolitní spádové toky přetěžují pražská a brněnská centra; Praha vykazuje masivní přeshraniční import preferencí i zpětný export neúspěšných do sousedních okresů.</p>
        </button>
        <button type="button" class="ov-finding-card" data-ov-tab="map" data-ov-arch="Záchranná síť">
          <span class="ov-num">04</span>
          <strong>Strukturální rozdělení do 4 aktivních archetypů</strong>
          <p>Gravitační tahouni a elitní sběrači přelivu čelí minimálnímu riziku neobsazených tříd, zatímco Záchranná síť nese většinu rizika po roce 2030.</p>
        </button>
        <button type="button" class="ov-finding-card" data-ov-tab="stresstest">
          <span class="ov-num">05</span>
          <strong>Veřejný vs. soukromý zřizovatel pod tlakem</strong>
          <p>Soukromé školy mají v průměru vyšší podíl přijatých z 2.+ priorit (P2+ ${fmtNum(privateP2, 1, " %")} vs. ${fmtNum(publicP2, 1, " %")} u veřejných) a nižší vstupní JPZ, což zvyšuje citlivost na demografický pokles.</p>
        </button>
      </div>
    </section>

    <section class="ov-section">
      <div class="ov-section-head">
        <h3>Typické příklady škol ze studie</h3>
        <span>Rychlé vstupy pro detailní inspekci přelivů a demografických křivek</span>
      </div>
      <div class="ov-cases-grid">
        ${studyCardsHtml}
      </div>
    </section>

    <section class="ov-section">
      <div class="ov-section-head">
        <h3>Mapa nástrojů aplikace</h3>
        <span>Každý pohled má vlastní sdílenou URL adresu i export grafů do PNG</span>
      </div>
      <div class="ov-tools-grid">
        <button type="button" class="ov-tool-pill" data-ov-tab="explorer"><strong>Průzkumník školy</strong><span>Ego-síť jedné školy, JPZ, P2+, obory a individuální křivka 2026–2035</span></button>
        <button type="button" class="ov-tool-pill" data-ov-tab="fullgraph"><strong>Kompletní graf</strong><span>Celostátní WebGL síť všech ${fmtNum(appData.meta.schools_count, 0)} škol, komunity a geografický pohled</span></button>
        <button type="button" class="ov-tool-pill" data-ov-tab="compare"><strong>Porovnávač &amp; JPZ</strong><span>Souběžné srovnání 2–3 škol bez žebříčků a orientátor podle bodů ČJ + MA</span></button>
        <button type="button" class="ov-tool-pill" data-ov-tab="regions"><strong>Kraje a obory</strong><span>Sankey mezikrajských přelivů, KKOV segmentace a regionální bilance</span></button>
        <button type="button" class="ov-tool-pill" data-ov-tab="geomap"><strong>Mapa ČR</strong><span>Mapa ČR s prouděním uchazečů mezi městy a okresy</span></button>
        <button type="button" class="ov-tool-pill" data-ov-tab="map"><strong>Mapa pozic (NSI×JPZ)</strong><span>2D matice NSI vs. P2+ s časovou stopou a filtry oborů</span></button>
        <button type="button" class="ov-tool-pill" data-ov-tab="stresstest"><strong>Stres-test 2026–2035 &amp; Data</strong><span>Simulace kohort 2026–2035, kraje a srovnání zřizovatelů</span></button>
        <button type="button" class="ov-tool-pill" data-ov-tab="guide"><strong>Průvodce &amp; slovník</strong><span>Metodika vrstev V1/V2/V3, indexů NSI/P2+/Jaccard a průvodce</span></button>
      </div>
    </section>
  `;

  root.querySelector("#ov-go-explorer")?.addEventListener("click", () => {
    actions.openTab("explorer");
  });
  root.querySelector("#ov-go-fullgraph")?.addEventListener("click", () => {
    actions.openTab("fullgraph");
  });
  root.querySelector("#ov-go-compare")?.addEventListener("click", () => {
    actions.openCompare(["600005542", "600005691", "600004775"]);
  });

  root.querySelectorAll<HTMLButtonElement>("[data-ov-school]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sid = btn.dataset.ovSchool;
      if (sid) actions.openSchool(sid, "explorer");
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-ov-fullgraph]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sid = btn.dataset.ovFullgraph;
      if (sid) actions.openSchool(sid, "fullgraph");
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-ov-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.ovTab as TabId | undefined;
      if (!tab) return;
      const patch: Partial<AppUrlState> = {};
      if (btn.dataset.ovLayout === "gps" || btn.dataset.ovLayout === "fa2" || btn.dataset.ovLayout === "hier") {
        patch.fgLayout = btn.dataset.ovLayout;
      }
      if (btn.dataset.ovColor === "leiden" || btn.dataset.ovColor === "arch" || btn.dataset.ovColor === "kraj") {
        patch.fgColor = btn.dataset.ovColor;
      }
      if (btn.dataset.ovArch) {
        patch.mapArch = btn.dataset.ovArch;
      }
      actions.openTab(tab, patch);
    });
  });

  overviewRendered = true;
}
