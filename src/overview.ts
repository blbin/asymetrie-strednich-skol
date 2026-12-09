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
    tag: "Mezioborový most · Btw #1",
    headline: "Smíchovská SPŠ, gymnázium a hotelová škola",
    insight:
      "Nejvyšší zprostředkovatelská centralita (Betweenness) v ČR: jako Gravitační tahoun (NSI +0,74) propojuje gymnaziální a IT klastry napříč Prahou i Středočeským krajem.",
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
    tag: "Elitní sběrač · P2+ expozice",
    headline: "Klasické gymnázium Modřany a ZŠ",
    insight:
      "Výrazný podíl uchazečů přijatých ze sekundárních priorit (70,2 %) při nadmediánovém JPZ (60,7 b.) znamená nadprůměrnou citlivost na slábnutí ročníků po roce 2030.",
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
        : -4.92;

  const totalP2Founders = foundersList.reduce(
    (acc, f) => acc + f.prijati_2026 * (f.podil_p2plus_2026_pct / 100),
    0
  );
  const totalP2Arch = appData.archetypes.reduce(
    (acc, a) => acc + a.prijati_2026_sim * (a.prum_zavislost_p2plus_pct / 100),
    0
  );

  const daP2Pct =
    foundersList.length > 0 && totalP2Founders > 0
      ? foundersList.reduce(
          (acc, f) =>
            acc + f.prijati_2026 * (f.podil_p2plus_2026_pct / 100) * f.da_zmena_p2plus_2035_pct,
          0
        ) / totalP2Founders
      : appData.archetypes.length > 0 && totalP2Arch > 0
        ? appData.archetypes.reduce(
            (acc, a) =>
              acc +
              a.prijati_2026_sim * (a.prum_zavislost_p2plus_pct / 100) * a.da_zmena_p2plus_2035_pct,
            0
          ) / totalP2Arch
        : -20.04;

  const publicP2 =
    foundersList.find((f) => f.zrizovatel_skupina === "Veřejný")?.podil_p2plus_2026_pct ?? 22.75;
  const privateP2 =
    foundersList.find((f) => f.zrizovatel_skupina === "Soukromý")?.podil_p2plus_2026_pct ?? 30.07;

  const csu15Pct = appData.advanced?.csu_cohorts_11_13_15?.["15"]?.chg_2026_2035_pct ?? -6.36;
  const da9P2 = appData.advanced?.da_multi_cohort_2035?.["9lete_age15"]?.da_p2plus_chg_2035_pct;
  const daP2Final = typeof da9P2 === "number" ? da9P2 : daP2Pct;
  const da9Tot40 = appData.advanced?.da_multi_cohort_2040?.["9lete_age15"]?.da_total_chg_2040_pct ?? -26.72;
  const da9P240 = appData.advanced?.da_multi_cohort_2040?.["9lete_age15"]?.da_p2plus_chg_2040_pct ?? -75.89;
  const oosR = appData.advanced?.da_validation_2026?.oos_2025_to_2026?.school_pearson_r ?? 0.984;
  const archDa = (name: string): number | null =>
    appData.archetypes.find((a) => a.archetyp === name)?.da_zmena_2035_pct ?? null;
  const archLeaderDa = archDa("Gravitační tahoun");
  const archEliteDa = archDa("Elitní sběrač přelivu");
  const archNetDa = archDa("Záchranná síť");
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
        </div>
      </article>
    `;
  }).join("");

  root.innerHTML = `
    <section class="ov-hero">
      <div class="ov-hero-copy">
        <span class="ov-eyebrow">Výzkumný přehled · Síťová analýza středního školství ČR (2024–2040)</span>
        <h2>Asymetrie přelivů středních škol: kdo přetahuje poptávku a koho zasáhne demografický zlom</h2>
        <p>
          Interaktivní analýza ${fmtNum(appData.meta.schools_count, 0)} středních škol v ČR na datech
          CERMAT DiPSy (2024–2026) a populační projekce ČSÚ (2026–2040; out-of-sample validace DA 2025→2026 r = ${fmtNum(oosR, 3)}). Sleduje trojvrstvý graf přelivu
          uchazečů: preferenční spád (V1), realizovaný přeliv neúspěšných (V2) a konkurenční vysávání z nižších priorit (V3).
        </p>
        <div class="ov-hero-cta">
          <button type="button" class="btn-primary" id="ov-go-explorer">Otevřít Průzkumník školy</button>
          <button type="button" class="btn-secondary" id="ov-go-compare">Porovnávač &amp; JPZ</button>
          <a class="btn-secondary" href="./4IT550_Trejtnar_Konkurencni_asymetrie_SS_CERMAT_CSU_ZS2026.pdf" target="_blank" rel="noopener noreferrer">Stáhnout report (PDF)</a>
          <a class="btn-secondary" href="https://github.com/blbin/asymetrie-strednich-skol" target="_blank" rel="noopener noreferrer">Kód &amp; repozitář (GitHub)</a>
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
          <span class="ov-kpi-label">Eroze P2+ přelivu (2035 / 2040)</span>
          <strong class="ov-kpi-val text-coral">${fmtSigned(daP2Final, 1, " %")} / ${fmtSigned(da9P240, 1, " %")}</strong>
          <span class="ov-kpi-sub">ČSÚ 15letí ${fmtSigned(csu15Pct, 1, " %")} · DA celkem ${fmtSigned(da35Pct, 1, " %")} (${fmtSigned(da9Tot40, 1, " %")} v 2040)</span>
        </div>
      </div>
    </section>

    <section class="ov-section">
      <div class="ov-section-head">
        <h3>5 hlavních empirických zjištění studie</h3>
        <span>Kliknutím přejdete přímo do příslušné analytické záložky</span>
      </div>
      <div class="ov-findings-grid">
        <button type="button" class="ov-finding-card" data-ov-tab="geomap">
          <span class="ov-num">01</span>
          <strong>Jednosměrný koridor místo oboustranné soutěže</strong>
          <p>${fmtNum(oneWayPct, 1, " %")} všech párů škol v realizovaném přelivu (V2) je striktně jednosměrných. Uchazeči proudí z převisových gymnázií směrem ke smíšeným a záchranným školám, nikoliv naopak.</p>
        </button>
        <button type="button" class="ov-finding-card" data-ov-tab="stresstest">
          <span class="ov-num">02</span>
          <strong>Nelineární propad náhradní poptávky P2+ (${fmtSigned(daP2Final, 1, " %")} → ${fmtSigned(da9P240, 1, " %")})</strong>
          <p>Ačkoliv 15letá kohorta do roku 2035 klesne o ${fmtNum(Math.abs(csu15Pct), 1, " %")}, nejžádanější školy si naplní 1. prioritu — přeliv z 2.+ priorit vysychá čtyřikrát rychleji a v roce 2040 klesá celkově o ${fmtSigned(da9Tot40, 1, " %")}.</p>
        </button>
        <button type="button" class="ov-finding-card" data-ov-tab="geomap">
          <span class="ov-num">03</span>
          <strong>Přetok přes hranice krajů (Praha ↔ Středočeský kraj)</strong>
          <p>Silné metropolitní spádové toky přetěžují pražská a brněnská centra; Praha vykazuje masivní přeshraniční import preferencí i zpětný export neúspěšných do sousedních okresů.</p>
        </button>
        <button type="button" class="ov-finding-card" data-ov-tab="map" data-ov-arch="Záchranná síť">
          <span class="ov-num">04</span>
          <strong>Strukturální rozdělení do 5 empirických archetypů</strong>
          <p>Gravitační tahouni čelí nejnižšímu poklesu (${fmtSigned(archLeaderDa, 1, " %")}), zatímco Elitní sběrači přelivu (${fmtSigned(archEliteDa, 1, " %")}) i Záchranné sítě (${fmtSigned(archNetDa, 1, " %")}) nesou hlavní tíhu úbytku po roce 2030.</p>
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
  `;

  root.querySelector("#ov-go-explorer")?.addEventListener("click", () => {
    actions.openTab("explorer");
  });
  root.querySelector("#ov-go-compare")?.addEventListener("click", () => {
    actions.openCompare(["600005542", "600005691", "600005267"]);
  });

  root.querySelectorAll<HTMLButtonElement>("[data-ov-school]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const sid = btn.dataset.ovSchool;
      if (sid) actions.openSchool(sid, "explorer");
    });
  });

  root.querySelectorAll<HTMLButtonElement>("[data-ov-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.ovTab as TabId | undefined;
      if (!tab) return;
      const patch: Partial<AppUrlState> = {};
      if (btn.dataset.ovArch) {
        patch.mapArch = btn.dataset.ovArch;
      }
      actions.openTab(tab, patch);
    });
  });

  overviewRendered = true;
}
