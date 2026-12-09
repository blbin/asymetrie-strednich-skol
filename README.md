# Konkurenční asymetrie na trhu středního vzdělávání ČR (2024–2040)

Interaktivní webová aplikace, analytický řetězec a kompletní výzkumný report ke studii **Modelování konkurenční asymetrie na trhu středního vzdělávání: Síťová analýza přelivu uchazečů nad otevřenými daty Cermatu a ČSÚ v praxi CI** (2026).

- **Živá webová aplikace:** <https://patriktrejtnar.cz/asymetrie-strednich-skol>
- **Plný text reportu (PDF):** [public/4IT550_Trejtnar_Konkurencni_asymetrie_SS_CERMAT_CSU_ZS2026.pdf](./public/4IT550_Trejtnar_Konkurencni_asymetrie_SS_CERMAT_CSU_ZS2026.pdf)

## Struktura repozitáře

- `src/` – zdrojové kódy webové aplikace (TypeScript, Vite, Sigma.js, Apache ECharts)
- `public/data/` – předpočítaná agregovaná data (`app_data.json`, `edges_extended.json`, `city_flows.json`) pro bezserverové nasazení
- `public/exports/` – exporty pro Gephi Lite (`skoly_preliv_2026.gexf`) a Datawrapper/Flourish (`dw_*.csv`, UTF-8-BOM)
- `public/4IT550_Trejtnar_Konkurencni_asymetrie_SS_CERMAT_CSU_ZS2026.pdf` – finální odevzdávací PDF reportu
- `analysis/scripts/` – reprodukovatelná Python/Neo4j pipeline (`01_fetch_open_data.py` až `04_build_docx.py`)
- `analysis/docs/` – text reportu (`report_ci_cermat_csu.md`), technická příloha (`technicka-priloha-a-poznatky.md`) a PRISMA audit zdrojů (`methodology_prisma_audit.md`)

## Lokální spuštění webové aplikace (`Node.js 22+`)

```bash
npm ci
npm run build
npm run preview
```

## Reprodukce datového a grafového řetězce

Podrobný postup stažení surových dat CERMAT/ČSÚ/GeoNames, naplnění grafové databáze Neo4j Enterprise (`asymetrie`) s Graph Data Science, spuštění 100× Monte Carlo simulace odloženého přijetí (DA), PPML gravitačního modelu a sestavení DOCX/PDF výstupu je uveden v [analysis/README.md](./analysis/README.md).

## Zdroje dat

- **CERMAT DiPSy & JPZ (2017–2026):** anonymizovaná mikrodata přijímacího řízení (511 557 uchazečů v 6 kolech 2024–2026) a historická řada školoborů
- **ČSÚ (DataStat & 130052-24):** krajské demografické projekce pro kohorty 11, 13 a 15 let do roku 2040
- **GeoNames:** souřadnice obcí a PSČ ČR pro gravitační model (CC BY 4.0)

## Licence

Tento repozitář používá duální licencování (podrobnosti v souboru [LICENSE](./LICENSE)):

- **Zdrojový kód** (`src/`, `analysis/scripts/`): [PolyForm Noncommercial License 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0/) (pouze nekomerční užití)
- **Report, dokumentace, exportované grafy (PNG) a datové exporty** (`analysis/docs/`, `public/4IT550_Trejtnar_Konkurencni_asymetrie_SS_CERMAT_CSU_ZS2026.pdf`, `public/exports/`): [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) — volně použitelné včetně médií a datové žurnalistiky při uvedení autora (*Patrik Trejtnar*) a odkazu na <https://patriktrejtnar.cz/asymetrie-strednich-skol>
