# Konkurenční asymetrie na trhu středního vzdělávání ČR (2024–2040)

Otevřený reprodukovatelný datový, grafový a webový projekt zaměřený na modelování konkurenční asymetrie na trhu středního vzdělávání v České republice (2024–2040). Analýza zpracovává 511 557 individuálních záznamů uchazečů z otevřených dat CERMAT DiPSy (2024–2026, 6 kol), historickou řadu JPZ (2017–2023) a krajské demografické projekce ČSÚ (130052-24, 2024–2080 pro věky 11, 13 a 15 let) v grafové databázi Neo4j (`asymetrie`) s Graph Data Science 2026.10.2.

## Struktura projektu

- `data/raw/` – neměnná primární data (27 souborů CERMAT, 7 datových sad ČSÚ, gazeteery GeoNames `geonames_CZ.zip` a `geonames_CZ_postal.zip`) a manifest kontrolních součtů `sha256_manifest.json`
- `data/staging/` – vyčištěné mezitabulky v Parquet/CSV a primární audit `data_audit_report.json`
- `scripts/01_fetch_open_data.py` – deterministické stažení otevřených zdrojů CERMAT a ČSÚ a výpočet SHA-256
- `scripts/02_build_graph_and_marts.py` – ETL do stagingu, naplnění třívrstvého multiplexního grafu v Neo4j (`asymetrie`), spuštění GDS algoritmů (PageRank, Leiden, Louvain, Betweenness, WCC, Node Similarity), 100× Monte Carlo kontrafaktuální simulace algoritmu odloženého přijetí (DA) pro 9. ročník na úrovni jednotlivých školoborů (`REDIZO|KKOV`, `rocnik == 9`) se semenným náhodným rozlomením shod pro roky 2026–2040, kalibrace 2026 ($r = 0{,}9989$) a out-of-sample backtest `2025 → 2026` ($r = 0{,}9842$, MAE 8,55)
- `scripts/02b_advanced_multiplex_and_skolobor.py` – rozšíření o dvouvrstvou hierarchii `:Skolobor` / `:OborKKOV` a interní retenci portfolia, audit datových pastí CERMAT (prominutý ČJ, talentové obory, oddělené věky 11/13/15 + 100× DA stres-test pro 8letá a 6letá gymnázia do let 2035 a 2040), 5místné PSČ geokódování (99,78 %), plnomaticový PPML gravitační nulový model (*Santos Silva & Tenreyro, 2006*; 1 039 486 párů) včetně robustnosti s pevnými efekty zdroje a cíle a OLS kontroly, detekce skrytých odloučených pracovišť, SpringRank, trofické koherence $1 - F_0$, HITS a 500× neparametrického bootstrapu (95% CI) s etickým prahem $n \ge 30$ (i sub-kohort $n_9 \ge 30$)
- `scripts/03_generate_figures_and_exports.py` – generování dvou sad 9 samostatných grafů (`exports/figures/` čistá akademická verze 15,50 cm pro Word + `exports/figures_web/` časopisová/webová verze; obojí 300 DPI PNG + SVG) + náhledu webu (`figB_1_webapp_preview.png`), `.gexf` sítě pro Gephi Lite, 10 CSV pro Datawrapper/Flourish a datového balíku `exports/app_data.json` (vč. synchronizace do `webapp/public/`)
- `scripts/04_build_docx.py` – sazba odevzdávacího dokumentu `docs/4IT550_Trejtnar_Konkurencni_asymetrie_SS_CERMAT_CSU_ZS2026.docx` a export PDF přímo z oficiální akademické šablony (`../Word BP a DP_verze_od_LS26.docx`) se zachováním stylů, 5 oddílů, Seznamu zkratek, dynamických polí `REF`/`SEQ`, OMML rovnic, číslovaného výpisu kódu, prohlášení o AI a příloh A–B (vč. tabulek `B.1–B.5`, QR kódu a 8 modulů webu)
- `docs/report_ci_cermat_csu.md`, `docs/4IT550_Trejtnar_Konkurencni_asymetrie_SS_CERMAT_CSU_ZS2026.docx` a `.pdf` – hlavní report (11,72 NS čistého hlavního textu; 27 ověřených zdrojů APA 7; 32 stran PDF)
- `docs/technicka-priloha-a-poznatky.md` – technická příloha, kompletní matice 14 krajů, 13 komunit Leiden, 20 skupin KKOV, gravitační odchylky PPML, případové studie a Cypher dotazy
- `docs/methodology_prisma_audit.md` – audit literární rešerše a provenance korpusu (27 ověřených zdrojů v Terminus + Zotero kolekci `ci-cermat-preliv`)
- `exports/figures/` – 9 čistých akademických vizualizací pro tiskovou šablonu Word v PNG (300 DPI, 15,5 cm) a SVG (+ `figB_1_webapp_preview.png` pro Přílohu B)
- `exports/figures_web/` – 9 samostatných webových/časopisových vizualizací se záhlavím, podtitulkem a patičkou `Zdroj:` přímo v obrázku (PNG 300 DPI + SVG)
- `exports/gephi_lite/skoly_preliv_2026.gexf` – orientovaná síť realizovaného přelivu pro Gephi Lite (1 042 škol, 3 666 hran)
- `exports/datawrapper_csv/` – 10 připravených CSV tabulek (UTF-8-BOM) pro Datawrapper a Flourish
- `webapp/` – statická interaktivní webová aplikace (Vite + TypeScript + Sigma.js + Apache ECharts) nad `exports/app_data.json` (nasazeno na `https://patriktrejtnar.cz/asymetrie-strednich-skol`, repozitář `https://github.com/blbin/asymetrie-strednich-skol`)

## Požadavky a reprodukce

1. **Proměnné prostředí pro Neo4j:** zkopírujte `.env.example` a nastavte `NEO4J_URI`, `NEO4J_USER`, `NEO4J_PASSWORD`, `NEO4J_DB=asymetrie` (přihlašovací údaje nejsou součástí repozitáře). Databáze `asymetrie` vyžaduje Neo4j Enterprise s pluginy APOC Core a Graph Data Science.
2. **Spuštění datového a analytického řetězce (Python 3.12+ / `uv`):**

```powershell
uv run --with requests --with openpyxl --with pandas python scripts/01_fetch_open_data.py

$env:NEO4J_PASSWORD="<heslo>"
$env:NEO4J_DB="asymetrie"
uv run --with openpyxl --with pandas --with pyarrow --with numpy --with scipy --with scikit-learn --with neo4j --with networkx python scripts/02_build_graph_and_marts.py
uv run --with openpyxl --with pandas --with pyarrow --with numpy --with scipy --with statsmodels --with neo4j --with networkx python scripts/02b_advanced_multiplex_and_skolobor.py

uv run --with matplotlib --with pandas --with pyarrow --with numpy --with networkx python scripts/03_generate_figures_and_exports.py
uv run --with python-docx --with pandas --with pyarrow python scripts/04_build_docx.py
```

3. **Spuštění nebo build interaktivní webové aplikace (`Node.js 22+`):**

```powershell
cd webapp
npm install
npm run build
npm run preview
```

Statický výstup `webapp/dist/` nevyžaduje backend a je nasazen na `https://patriktrejtnar.cz/asymetrie-strednich-skol` (zdrojové kódy webové části viz `https://github.com/blbin/asymetrie-strednich-skol`).
