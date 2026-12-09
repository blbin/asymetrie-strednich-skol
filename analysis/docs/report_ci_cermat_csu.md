# Modelování konkurenční asymetrie na trhu středního vzdělávání: Síťová analýza přelivu uchazečů nad otevřenými daty Cermatu a ČSÚ v praxi CI

**Autor:** Patrik Trejtnar (`trep01@vse.cz`)  
**Pracoviště:** Fakulta informatiky a statistiky, VŠE v Praze (4IT550 – Competitive Intelligence, ZS 2026/2027)  
**Typ výstupu:** Report o vybraném informačním zdroji (oblast č. 12 – Otevřená data a statistiky)

## Abstrakt

Zavedení elektronického systému DiPSy s algoritmem odloženého přijetí od roku 2024 zpřístupnilo v České republice anonymizovaná mikrodata o prioritách a alokaci uchazečů na střední školy. Report hodnotí otevřený datový ekosystém CERMAT (2017–2026), ČSÚ DataStat a Rejstříku škol MŠMT v praxi Competitive Intelligence a převádí 511 557 záznamů ze šesti kol (2024–2026) do třívrstvého orientovaného multiplexního grafu v Neo4j Graph Data Science nad všemi 1 361 školami, 5 734 školobory a 14 kraji ČR. Realizovaný kapacitní přeliv tvoří silně jednosměrnou hierarchickou kaskádu (průměrná asymetrie 0,8651; 95% CI 0,8529–0,8765; trofická koherence 0,653 vs. 0,149 u deklarovaných preferencí), v níž 18,87 % případů zůstává uvnitř portfolia téže školy a soukromé školy přijímají z nižších priorit o 7,31 p. b. více žáků než veřejné. Plnomaticový PPML gravitační nulový model nad PSČ souřadnicemi (1,04 mil. párů) vysvětluje 16,4 % variability toků (pseudo-$R^2 = 0{,}1639$, resp. $0{,}2602$ s fixními efekty škol) a izoluje několikanásobně zesílené specializované konkurenční kanály. Algoritmus Leiden odhaluje 13 funkčních komunit ($Q = 0{,}7625$, NMI s kraji 0,8355). Kontrafaktuální re-simulace odloženého přijetí na úrovni školoborů (validace 2026 $r = 0{,}9989$ pro školy a $r = 0{,}9962$ pro školobory; out-of-sample backtest 2025→2026 $r = 0{,}9842$ a $r = 0{,}9544$) nad projekcemi ČSÚ odděleně pro věky 11, 13 a 15 let do let 2035 a 2040 prokazuje nelineární vysychání přelivu: při poklesu 15letých o 6,36 % do roku 2035 klesají příjmy z P2+ v Ústeckém kraji o 40,46 % (v roce 2040 celostátně −26,72 % a P2+ −75,89 %) a záchranné sítě ztrácejí 6,15× více žáků (−7,56 %) než gravitační tahouni (−1,23 %). Závěr formuluje indikátory včasného varování, interaktivní webový nástroj distribuce CI, etický práh $n \ge 30$ a doporučení pro školy, kraje a MŠMT.

**Klíčová slova:** Competitive Intelligence, otevřená data, CERMAT, DiPSy, ČSÚ, Neo4j GDS, multiplexní sítě, konkurenční asymetrie, gravitační model, trofická koherence, odložené přijetí, demografický stres-test.

## Abstract

Since 2024, the electronic DiPSy admission system using deferred acceptance has published anonymized applicant-level priority and allocation microdata for Czech secondary schools. This report evaluates the open data ecosystem of CERMAT (2017–2026), CZSO DataStat, and the Ministry of Education registry in Competitive Intelligence practice, modeling 511,557 applicant records across six rounds (2024–2026) as a three-layer directed multiplex graph in Neo4j Graph Data Science covering all 1,361 schools, 5,734 school-field units, and 14 regions. Realized capacity spillover forms a strongly unidirectional cascade (mean asymmetry 0.8651; 95% CI 0.8529–0.8765; trophic coherence 0.653 vs. 0.149 for declared preferences), with 18.87% internal portfolio retention and private schools admitting 7.31 percentage points more lower-priority applicants than public schools. A full-matrix PPML gravity null model geocoded by 5-digit postal codes (1.04M pairs) explains 16.4% of flow variance (pseudo-$R^2 = 0.1639$; $0.2602$ with school fixed effects), isolating highly concentrated specialized corridors. Leiden detection uncovers 13 functional catchment markets ($Q = 0.7625$, NMI 0.8355). Counterfactual program-level deferred acceptance stress-tests (2026 calibration $r = 0.9989$ across schools and $r = 0.9962$ across school-fields; out-of-sample 2025→2026 backtest $r = 0.9842$ and $r = 0.9544$) paired with CZSO projections for ages 11, 13, and 15 through 2035 and 2040 show nonlinear spillover drying: lower-priority admissions drop by 40.46% in Ústecký kraj by 2035 (−26.72% total and −75.89% lower-priority nationally by 2040), and safety-net schools lose 6.15× more students (−7.56%) than gravitational leaders (−1.23%). The report concludes with early-warning indicators, an interactive web dissemination tool, an ethical sample threshold ($n \ge 30$), and policy recommendations.

**Keywords:** Competitive Intelligence, open data, CERMAT, DiPSy, CZSO, Neo4j GDS, multiplex networks, competitive asymmetry, gravity model, trophic coherence, deferred acceptance, demographic stress-test.

---

## Úvod

Řízení nabídky středního vzdělávání v České republice (ČR) se u středních škol (SŠ) opírá o izolované ukazatele prvního řádu – počet přihlášek, převis poptávky a bodovou hranici v Jednotné přijímací zkoušce (JPZ). Tyto agregace zakrývají relační strukturu trhu: od kterých škol instituce přijímá kapacitně odmítnuté uchazeče, komu žáky ztrácí a jak tento přeliv vyschne při poklesu ročníků. V praxi Competitive Intelligence (CI) jde o mezeru mezi dostupnými veřejnými daty a rozhodovací potřebou škol i krajských zřizovatelů.

Cílem práce je posoudit informační hodnotu otevřených dat Centra pro zjišťování výsledků vzdělávání (CERMAT), Českého statistického úřadu (ČSÚ) a Ministerstva školství, mládeže a tělovýchovy (MŠMT) v praxi CI a nad nimi navrhnout, ověřit a formou webové aplikace zpřístupnit reprodukovatelný síťový model konkurenční asymetrie. Z klíčového zpravodajského tématu (Key Intelligence Topic, KIT) *řízení kapacitního rizika školy v demografické kontrakci* plyne pět zpravodajských otázek (Key Intelligence Questions, KIQ): **(KIQ-1)** Jakou kvalitu, pasti a právní limity mají data CERMAT (2017–2026), ČSÚ a MŠMT? **(KIQ-2)** Jakou směrovou, interní a vlastnickou asymetrii vykazuje třívrstvá síť přelivu? **(KIQ-3)** Jaké funkční trhy, gravitační odchylky a hierarchii odhalí analýza napříč 14 kraji? **(KIQ-4)** Jakou zranitelnost ukáže stres-test do let 2035 a 2040 pro věky 11, 13 a 15 let? **(KIQ-5)** Jaké indikátory včasného varování (Indications and Warnings, I&W) a opatření plynou pro školy, kraje a MŠMT?

Kapitola 1 ukotvuje problém v teorii CI a audituje zdroje; kapitola 2 definuje metodiku modelu; kapitola 3 předkládá výsledky a stres-test; kapitola 4 a závěr formulují systém I&W, webovou aplikaci, limity a doporučení.

---

## 1. Teoretická východiska CI a audit otevřených informačních zdrojů

### 1.1 Teoretický rámec Competitive Intelligence a mechanismus odloženého přijetí

Systematická CI vyžaduje naplnění všech fází zpravodajského cyklu – řízení, sběru, analýzy a distribuce – završeného podporou strategie (Dishman & Calof, 2008; Střelka, 2011, s. 138–141), resp. v šestifázovém pojetí *Planning → Collection → Processing → Analysis → Dissemination → Decision & Action*. Zakotvením v rutinách se CI stává opakovatelnou schopností organizace (Reinmoeller & Ansari, 2016). Metodika Key Intelligence Topics (KIT) člení potřeby vedení do tří kategorií: strategická rozhodnutí, včasné varování a profilování klíčových aktérů (Herring, 1999; Muller, 2004). Průzkum 1 025 manažerů však ukázal, že praxe bývá silná ve sběru dat, ale slabá v analýze (Dishman & Calof, 2008), zatímco menší organizace – jimž odpovídají i jednotlivé školy – selhávají zejména v definici potřeb a distribuci výstupů (Střelka, 2011, s. 141).

Informační zlom na českém trhu přinesla novela školského zákona č. 421/2023 Sb. (zákon č. 561/2004 Sb., § 60j) a vyhláška č. 422/2023 Sb. (CERMAT, 2024; Právní prostor, 2025). Dřívější systém zápisových lístků přirovnávala ekonomie mechanismů k národní loterii (Protivínský, 2023). Od roku 2024 jej nahradil Digitální přihlašovací systém (DiPSy) se student-optimálním algoritmem odloženého přijetí (Deferred Acceptance, DA), který odstraňuje opodstatněnou závist a činí pravdivé řazení dominantní strategií (Abdulkadiroğlu & Sönmez, 2003; Roth, 2008). Uchazeč volí tři netalentové a dvě talentové priority a CERMAT publikuje anonymizovaná mikrodata s prioritami, resortním identifikátorem `REDIZO`, kódem Klasifikace kmenových oborů vzdělání (`KKOV`) a důvodem nepřijetí (CERMAT, 2026). Spojením s projekcemi ČSÚ vzniká základna pokrývající všechny tři kategorie KIT (Herring, 1999): profilování rivalů, včasné varování a plánování kapacit.

### 1.2 Empirický CI audit otevřených zdrojů CERMAT, ČSÚ a MŠMT

Automatizovaný sběr (ETL extrakce, transformace a nahrání se SHA-256 kontrolou) shromáždil 27 tabulkových souborů (XLSX/CSV) CERMAT (2017–2026) a sedm sad ČSÚ. Šest sad DiPSy (2024–2026) pokrývá 511 557 uchazečů (156–159 tis. v 1. kolech, 12–14 tis. ve 2. kolech; Tabulka B.1), v souladu s výroční zprávou MŠMT (159,2 tis. v 1. kole 2025; MŠMT, 2026) i zprávou CERMAT (85 % uchazečů podává tři a více přihlášek; CERMAT, 2025). Oproti sekundárním resortním portálům *Vzdělávání v datech* (MŠMT, 2023) a *InspIS DATA* České školní inspekce (ČŠI, 2024), které podávají pouze popisné agregace, umožňují primární mikrodata DiPSy plnou síťovou i kontrafaktuální analýzu. Audit (Tabulka 1.1) odhalil čtyři omezení:

1. **Schémata a otevřenost (Berners-Lee):** Do 1. kola 2026 mají soubory 40 sloupců bez `rocnik`, chybí aplikační rozhraní (API) i changelog a mění se názvy listů XLSX (`Sheet 1`, `List1`, `pz2026_kolo1`). Technicky dosahují 2★ (XLSX), ale **právně pouze 0★** – postrádají jakoukoli otevřenou licenci (např. CC BY 4.0), na rozdíl od dat ČSÚ v režimu volného užití. Navíc 251–279 uchazečů v 1. kole má prázdné `ss1_redizo`, rok 2025 obsahuje textové `"NULL"` (81×) a ID nelze propojit mezi koly.
2. **Analytické pasti CERMAT:** Uchazeči s prominutým testem z českého jazyka (ČJ) a vyplněnou matematikou (MA) klesli z 3 003 (2024) na 980 v 1. kole 2026 (přijato 64,0 %, MA 18,3 z 50 b.); naivní filtr `ČJ + MA` by je vyřadil. Talentové obory (8 511 uchazečů) užívají sloty 4–5 a ročníky 5, 7 a 9 jsou oddělené. Zásadní pastí je vícekampusové `REDIZO` `600006018` (*PORG*: Praha 104, Brno 35, Ostrava 18) i odloučená pracoviště pod jedním `REDIZO` (`610450671` Kolín/Brno, `651014271` Malé Svatoňovice/Praha 9): naivní napojení prvního řádku kapacit přiřadí *PORG* Brnu, vytvoří fantomový tok 71 osob do Prahy a zkreslí bilanci Jihomoravského kraje z −66 na −131 (přemapování zvýší normalizovanou vzájemnou informaci, NMI, z 0,8072 na 0,8355).
3. **Infrastruktura MŠMT a ČSÚ:** Staré XML odkazy Rejstříku škol vracejí HTTP 404 (přesun na `isv.gov.cz`), a Sync API ČSÚ DataStat odmítá `OBY02PROJ2A` (HTTP 400; výchozí výběr pokrývá jen Prahu; Český statistický úřad, 2026); krajská data po obcích s rozšířenou působností (ORP) poskytuje až publikace `130052-24` (Český statistický úřad, 2024).
4. **Neveřejné proměnné, re-identifikace a právo:** Chybí bydliště, ZŠ a školní část (váha až 40 %, sportovní gymnázia 60 %); PAQ Research doložil neefektivní řazení u 38 % z 80 177 deváťáků (PAQ Research, 2026). Kombinace pěti priorit a přesných bodových vektorů JPZ v malých kohortách ($n < 30$) navíc působí jako quasi-identifikátor s rizikem re-identifikace žáků dle Obecného nařízení o ochraně osobních údajů (GDPR). Vázanost ředitele výstupem DiPSy (§ 59 odst. 2) ve světle rozsudku Soudního dvora EU (SDEU) C-634/21 k čl. 22 GDPR proto vyžaduje explicitní zakotvení algoritmu v předpisu (Právní prostor, 2025; Wirtz et al., 2019).

| Informační zdroj | Pokrytí a granularita | Formát, otevřenost a latence | Klíčové nálezy CI auditu | Hodnocení pro CI |
| :--- | :--- | :--- | :--- | :--- |
| CERMAT DiPSy (2024–2026) | 511 557 uchazečů (6 kol), ČR | XLSX (2★, právně 0★ – bez licence); dny po kole | 40→41 sloupců, SŠ1, `"NULL"`, prominutý ČJ, `PORG`, nepropojená kola | Velmi vysoké (po ETL) |
| CERMAT školobory a JPZ | 1 361 škol, 5 734 školoborů (2017–2026) | XLSX (2★, právně 0★ – bez licence); ročně | Nahrazuje nefunkční LKOD MŠMT; historická časová kotva | Velmi vysoké |
| ČSÚ DataStat & 130052-24 | ČR 3 varianty + 14 krajů (věky 11, 13, 15) | REST JSON (3★) / XLSX (2★, volné užití) | Sync API odmítá `OBY02PROJ2A` (400); nutný krajský archiv | Vysoké (podmíněné) |
| MŠMT (*InspIS DATA*, *Vzdělávání v datech*) & ČŠI | Roční zprávy a mapové portály | Web / PDF (1–2★); se zpožděním | Staré LKOD 404; popisné agregace bez meziškolní sítě | Doplňkové |

*Tabulka 1.1: Souhrnný CI audit otevřených datových zdrojů. Zdroj: Vlastní audit otevřených zdrojů CERMAT (2026), ČSÚ (Český statistický úřad, 2024, 2026), MŠMT (2023, 2026) a ČŠI (Česká školní inspekce, 2024).*

---

## 2. Metodika: multiplexní graf, gravitační model a stres-test DA

Přes staging ve formátu Parquet byla data nahrána do databáze `asymetrie` v Neo4j Enterprise 2026.10.2 s Graph Data Science (GDS). Vícevrstvý model (Boccaletti et al., 2014) propojuje uzly škol (`:Skola`), krajů (`:Kraj`), školoborů (`:Skolobor`) a skupin oborů (`:OborKKOV`). U smíšených gymnázií sdružuje uzel `:Skola` toky 5., 7. a 9. ročníku, kdežto pohled KKOV a simulace DA tyto věkové trhy oddělují. Nad školami vznikají tři orientované vrstvy a pro interní retenci vrstva `:PRELIV_SB_REALIZOVANY`:

- **Vrstva 1 (`:PRELIV_PREFERENCE`, $u \to v$):** Páry priorit $(i < j)$ z preferovanější školy $u$ k záložní $v$ (vnímaná konkurence).
- **Vrstva 2 (`:PRELIV_REALIZOVANY`, $u \to v$):** Kapacitní odmítnutí na vyšší prioritě $u$ spojené s přijetím níže na $v$.
- **Vrstva 3 (`:PRELIV_VYSAVANI`, $u \to v$):** Přijetí na preferovanější školu $u$, které vytěsnilo nástup na $v$, kam by uchazeč bodově dosáhl.

Hrany nesou váhu $w_{uv}$ a skóre JPZ dělené z `0–200 %` na `0–100 b.` (`50 b. ČJ + 50 b. MA`); podíly přijatých z 2.–5. priority (P2+) oproti 1. prioritě (P1) se počítají nad aktivním pořadím bez zpětvzetí SŠ1. Párovou asymetrii ($w_{uv}+w_{vu} \ge 3$) a čistý index směrového přelivu (Net Spillover Index, NSI) definují rovnice (2.1) a (2.2):

$$A_{uv} = \frac{w_{uv} - w_{vu}}{w_{uv} + w_{vu}} \qquad (2.1)$$

kde $w_{uv}$ je přeliv z $u$ do $v$ a $w_{vu}$ opačný tok; $|A_{uv}| = 1$ značí čistě jednosměrný tok.

$$\text{NSI}_i = \frac{w_i^{\text{out}} - w_i^{\text{in}}}{w_i^{\text{out}} + w_i^{\text{in}}} \qquad (2.2)$$

kde $w_i^{\text{out}}$ značí odchozí a $w_i^{\text{in}}$ příchozí přeliv školy $i$; $\text{NSI}_i > 0$ značí exportéra ($w_i^{\text{out}} > w_i^{\text{in}}$), kdežto krajská bilance v kapitole 3 vyjadřuje saldo příjemce ($w^{\text{in}} - w^{\text{out}}$).

Všechny školy jsou geokódovány přes 5místná poštovní směrovací čísla (PSČ) v GeoNames CZ (s fallbackem na obecní centroid). Pro korektní odhad nad řídkou plnou maticí ($u \neq v$) při heteroskedasticitě slouží Poissonova pseudo-maximální věrohodnost (PPML) s Eickerovými–Huberovými–Whiteovými směrodatnými chybami (Santos Silva & Tenreyro, 2006) podle (2.3), doplněná o model s fixními efekty škol ($\beta_3^{\text{FE}}$) a kontrolní regresi metodou nejmenších čtverců (OLS) nad nenulovými hranami:

$$\mathbb{E}[w_{uv}] = \exp\left(\beta_0 + \beta_1 \ln W_u^{\text{out}} + \beta_2 \ln W_v^{\text{in}} + \beta_3 \ln(d_{uv} + 1) + \beta_4 I(\text{kraj}_u = \text{kraj}_v)\right) \qquad (2.3)$$

kde $d_{uv}$ je Haversinova vzdálenost PSČ v km, $I(\text{kraj}_u = \text{kraj}_v)$ shoda kraje, $\text{pseudo-}R^2 = \mathrm{corr}(w_{uv}, \hat{\mu}_{uv})^2$ a $w_{uv}/\mathbb{E}[w_{uv}]$ abnormální tah (*Excess Lift*). V GDS se počítají PageRank přímý (`pr_sink`) i reverzní (`pr_pull`), *Betweenness*, slabě souvislé komponenty (WCC), *Node Similarity* ($J$) a komunity Louvain (Blondel et al., 2008) a Leiden (Traag et al., 2019; Výpis 2.1). Hierarchii měří SpringRank (De Bacco et al., 2018) a trofická koherence $1 - F_0$ (MacKay et al., 2020).

```cypher
MATCH (s:Skola)-[r:PRELIV_PREFERENCE {rok: 2026, kolo: 1}]->(t:Skola)
WITH gds.graph.project('g_pref_2026', s, t, {relationshipProperties: {weight: r.weight}}) AS g
CALL gds.leiden.stream('g_pref_2026', {relationshipWeightProperty: 'weight', randomSeed: 42})
YIELD nodeId, communityId RETURN communityId, count(*) AS skoly ORDER BY skoly DESC;
```

*Výpis 2.1: Detekce funkčních komunit algoritmem Leiden v Neo4j GDS 2026.10.2. Zdroj: Vlastní zpracování v Neo4j GDS (databáze asymetrie).*

Pro KIQ-4 běží re-simulace student-optimálního DA (Abdulkadiroğlu & Sönmez, 2003; Bó & Hakimov, 2022) na úrovni školoborů (`REDIZO × KKOV`, fixní kapacity 2026, semenné náhodné rozlomení shod JPZ; 20 replikací pro bázi 2026, 100 Monte Carlo běhů pro roky 2026–2040) odděleně pro věky 15, 11 a 13 let podle krajské projekce ČSÚ `130052-24`. Simulátor ověřuje kalibrace 2026 (průměrná a mediánová absolutní chyba MAE, MedAE) i *out-of-sample* backtest `2025→2026` (50 replikací). Robustnost zajišťuje 500× bootstrap (95% CI) a etický práh $n \ge 30$ (včetně sub-kohort $n_9 \ge 30$).

---

## 3. Empirické výsledky 2024–2026 a demografická projekce 2026–2040

### 3.1 Směrová, oborová a vlastnická asymetrie (KIQ-2)

Multiplexní databáze pokrývá 1 361 škol (včetně 252 smíšených gymnázií), 5 734 školoborů a 359 203 orientovaných hran napříč šesti koly; v 1. kole 2026 činí Vrstva 1 celkem 63 893 meziškolních hran (330 331 párů a 78 852 vnitroškolních vazeb), Vrstva 2 celkem 25 150 realizovaných přelivů (20 403 na 10 270 meziškolních hranách a 4 747 na 5 121 hranách školoborů) a Vrstva 3 celkem 40 705 hran (váha 140 184). Ze 156 210 uchazečů bylo přijato 128 463 (97 808 na P1, 30 655 na P2+, 27 747 neumístěno). Zatímco Vrstva 1 a 3 mají střední asymetrii ($|A_{uv}| = 0{,}5004$, resp. $0{,}4897$; jednosměrných 20,58 %, resp. 20,97 % párů), **realizovaný přeliv (Vrstva 2) je ostře jednosměrný**: průměr $|A_{uv}| = 0{,}8651$ (95% CI `0,8529–0,8765`, $n = 2\,038$), medián 1,0000 a 76,55 % párů je čistě jednosměrných. Kapacitní filtr DiPSy zvyšuje trofickou koherenci $1 - F_0$ (MacKay et al., 2020) z 0,1488 na Vrstvě 1 na **0,6531** ($F_0 = 0{,}3469$) na Vrstvě 2 – tedy 4,4×.

Rozklad `:Skolobor` odhaluje silnou interní retenci portfolia: téměř pětina přelivů zůstává uvnitř téže školy přes záložní obor (18,62 % v 2024; 20,13 % v 2025; **18,87 %** neboli 4 747 případů v 2026). Velké polytechnické školy tak udrží 40–84 % přetlaku (SŠ polytechnická Kyjov 84,2 %, ISŠ Cheb 81,4 %). V oborech KKOV exportují čtyřletá gymnázia (−2 299, NSI +0,718, JPZ 60,9 b.) a právo (−480), kdežto učební obory služeb (+1 154, JPZ 22,3 b.) a technické učební obory (+948, JPZ 25,3 b.) přijímají přebytek (Obrázek 3.1).

![Čistá mezioborová bilance realizovaného přelivu (2026, 1. kolo)](../exports/figures/fig3_1_kkov_bilance.png)

*Obrázek 3.1: Čistá mezioborová bilance realizovaného přelivu (exportéři vs. příjemci) v 1. kole 2026. Poznámka: Vrstva 2 ($N = 25\,150$ realizovaných přelivů); v závorkách je průměrné JPZ ze 100 b. odchozího (modrá), resp. příchozího (červená) toku. Zdroj: Vlastní výpočet nad otevřenými daty CERMAT (2026).*

Koridory KKOV (Obrázek 3.2) dokládají silnou stratifikaci: nejsilnější a nejkvalitnější toky míří ze čtyřletých gymnázií do lyceí (881 osob, JPZ 60,9 b.) a ekonomiky (586, JPZ 57,2 b.), kdežto toky do učebních oborů (např. z elektrotechniky do technických učebních oborů, 483 osob) nesou průměrné JPZ jen 19,5–26,8 bodů.

![Deset nejsilnějších mezioborových toků realizovaného přelivu podle JPZ (2026, 1. kolo)](../exports/figures/fig3_2_kkov_top10_toky.png)

*Obrázek 3.2: Deset nejsilnějších mezioborových toků realizovaného přelivu a jejich průměrné JPZ v 1. kole 2026. Poznámka: Škála zachycuje průměrný bodový výsledek JPZ (0–100 b.) odmítnutých na vyšší prioritě a přijatých níže. Zdroj: Vlastní výpočet nad otevřenými daty CERMAT (2026).*

Asymetrie dělí i zřizovatele (Obrázek 3.3). Veřejné školy ($n = 979$, P2+ 22,75 %, NSI +0,053, JPZ 54,1 b.) a církevní ($n = 48$, P2+ 21,54 %, JPZ 58,0 b.) jsou mírnými exportéry, kdežto **soukromé školy ($n = 334$) přeliv absorbují**: z P2+ přijímají 30,07 % žáků (NSI −0,287; rozdíl oproti veřejným +7,31 p. b., 95% CI `+6,61 až +7,92` p. b.). Tok Veřejný → Soukromý (3 190 žáků, JPZ 47,7 b.) je 2,22× silnější a o 8,2 bodu kvalitnější než zpětný (1 436, JPZ 39,5 b.) a ve 2. kole 2026 roste podíl soukromých škol na přihláškách z 13,0 % na 32,2 %. Srovnání let 2024–2026 potvrzuje stabilní hierarchii prestiže ($\rho = 0{,}9301$ u `pr_pref`, 0,7950 u `pr_pull`), ale proměnlivost konkrétních hran (Jaccard $w \ge 5$ činí 0,3260 na V2), což odpovídá meziročním posunům prahů o 10,5 percentilového bodu (PAQ Research, 2026).

![Strukturální asymetrie podle typu zřizovatele a stabilita sítě 2024–2026](../exports/figures/fig3_3_zrizovatele_stabilita.png)

*Obrázek 3.3: Strukturální asymetrie podle zřizovatele (2026 a projekce DA 2035) a meziroční stabilita sítě 2024–2026. Poznámka: Levý panel uvádí podíl P2+ v 1. kole 2026, pravý panel simulovaný dopad do roku 2035 (100 replikací DA); rámeček shrnuje Spearmanovo $\rho$ a Jaccardův index. Zdroj: Vlastní výpočet nad daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024).*

### 3.2 Funkční komunity, gravitační odchylky a hierarchie 14 krajů (KIQ-3)

Přes hranice krajů prochází 12,56 % realizovaných přelivů (3 160 z 25 150) a 12,51 % párů V1 (Obrázek 3.4). Nejotevřenější jsou Středočeský (25,25 % V1) a Pardubický (23,18 %), nejuzavřenější Moravskoslezský (5,14 %); čistými exportéry jsou Praha (−737) a Zlínský kraj (−179), hlavními příjemci Středočeský (+442) a Ústecký (+199; viz Tabulka B.2).

![Čistá mezikrajská bilance realizovaného přelivu všech 14 krajů ČR (2026, 1. kolo)](../exports/figures/fig3_4_kraje_bilance.png)

*Obrázek 3.4: Čistá mezikrajská bilance realizovaného přelivu všech 14 krajů ČR v 1. kole 2026. Poznámka: Mezikrajský přeliv tvoří 12,56 % Vrstvy 2; v závorkách je podíl mezikrajských párů na Vrstvě 1. Zdroj: Vlastní výpočet v Neo4j nad otevřenými daty CERMAT (2026).*

Koridor Praha → Středočeský (734 osob, JPZ 56,0 b.) převyšuje opačný směr (206, JPZ 47,6 b.) 3,56× (Obrázek 3.5); silný odtok vykazuje také Zlínský kraj do Olomouckého (96), Moravskoslezského (94) a Jihomoravského (89). Leiden rozdělil 1 299 škol (zbývajících 62 tvoří izolované uzly bez meziškolní hrany na Vrstvě 1) do 13 souvislých komunit ($Q = 0{,}7625$, NMI s kraji 0,8355 vs. s oborem 0,0594) se čtyřmi přeshraničními fúzemi a jedinou oborovou separací: pražsko-středočeským klastrem 60 škol (96,7 % gymnázií) mimo odbornou síť (199 škol).

![Deset nejsilnějších mezikrajských koridorů a kvalita přelivu JPZ (2026, 1. kolo)](../exports/figures/fig3_5_kraje_koridory.png)

*Obrázek 3.5: Deset nejsilnějších mezikrajských koridorů a jejich průměrné JPZ v 1. kole 2026. Poznámka: Červeně vyznačen nadprůměrně selektivní přeliv (JPZ ≥ 55 b.), modrozeleně silný střed (≥ 46,5 b.). Zdroj: Vlastní výpočet v Neo4j nad otevřenými daty CERMAT (2026).*

Vážená průměrná GPS vzdálenost přelivu činí 18,09 km (99,78 % škol geokódováno na 438 PSČ; medián 9,16 km; ve stejném PSČ 20,07 %, nad 25 km pak 23,30 %; mezikrajský medián 42,14 km). Nad 1 039 486 aktivními páry (99,01 % nul) vzdálenost toky tlumí (PPML $\beta_3 = -0{,}5867$, směrodatná chyba $SE = 0{,}0128$, $p < 0{,}001$; $\beta_4 = +2{,}2613$), avšak model (2.3) vysvětluje jen **16,4 % variability** (pseudo-$R^2 = 0{,}1639$, s fixními efekty škol $0{,}2602$ při $\beta_3^{\text{FE}} = -0{,}8007$; OLS $R^2 = 0{,}1641$, $\beta_3 = -0{,}1112$). Nejvyšší *Excess Lift* izoluje skrytá pracoviště (Akademie Kolín/Brno 797×, BPA Malé Svatoňovice/Praha 9 614×–629×), sousední pohraniční páry (711×) i nadregionální odborné kanály: policejní akademii Holešov → Ostrava (586×), letecké (Ruzyně → SŠLVT 210,10×) a rybářské školy (187,96×; Tabulka B.4).

Ve SpringRanku (De Bacco et al., 2018) vede G. Jana Keplera Praha (1,960; trofická úroveň 4,64) před G. Na Vítězné pláni (1,826) a brněnskými gymnázii Křenová (1,659) a Matyáše Lercha (1,629). Nejstrmější krajskou trofickou koherenci mají Karlovarský (0,728) a Praha (0,691; reciprocita 10,16 %), nejplošší Vysočina (0,553). NSI a příchozí JPZ (medián 44,73 b.) vymezují pět archetypů (Obrázek 3.6): *Gravitační tahouni* ($n = 278$, např. G. J. Keplera NSI +0,93 či nejvýznamnější síťový most v ČR Smíchovská SPŠ s `betweenness` 108 808 a NSI +0,74), *Elitní sběrači přelivu* ($n = 190$, JPZ 55,1 b., P2+ 35,55 %), *Smíšené uzly* ($n = 268$, např. SPŠ, SOŠ a G Podskalská s `betweenness` 62 857 či SOŠ Jarov 61 439), *Stabilní jádra* ($n = 257$) a *Záchranné sítě* ($n = 368$, JPZ 34,6 b.). `Node Similarity` (3 703 párů) odhaluje skryté rivaly napříč zřizovateli (u G. M. Lercha soukromé Moravské $J = 0{,}585$ i církevní Biskupské gymnázium $J = 0{,}527$).

![Empirická typologie středních škol ČR podle směrové asymetrie NSI a kvality přelivu JPZ](../exports/figures/fig3_6_kvadranty_skol.png)

*Obrázek 3.6: Empirická typologie středních škol ČR podle NSI a kvality příchozího přelivu JPZ (1. kolo 2026). Poznámka: Zobrazeno $n = 1\,030$ škol s alespoň 5 přelivy a platným JPZ (253 tahounů, 178 sběračů, 261 smíšených uzlů, 338 záchranných sítí z $N = 1\,361$ škol); velikost bodu značí kapacitu. Zdroj: Vlastní výpočet v Neo4j GDS nad daty CERMAT (2026).*

### 3.3 Nelineární demografický stres-test tří věkových kohort do let 2035 a 2040 (KIQ-4)

Po růstu přihlášených k JPZ ze 62 829 (2017) na 86 680 (2023) klesá kohorta 15letých do roku 2035 o 6,36 % (123,0 → 115,2 tis.) a do roku 2040 o 23,14 % dle `OBY02PROJ1A` (−16,42 % až −26,98 %), resp. o 30,85 % dle `130052-24` v důsledku novější nižší plodnosti v krajské projekci (Obrázek 3.7). **Kohortu 11letých (8letá gymnázia) zasáhne propad o čtyři roky dříve** – do roku 2035 klesne o **20,28 %** (116 263 → 92 688). Silný převis (17 432 uchazečů na 9 027 míst) tlumí celkový úbytek na **−2,55 %** (95% CI `−2,82 až −2,33 %`; v 2040 **−4,67 %**), avšak přeliv P2+ klesá o **−15,96 %** (−23,80 % v 2040). Šestiletá gymnázia (13 let) do 2035 stagnují (+0,78 %; DA +0,08 %), než do roku 2040 spadnou o −5,86 % (P2+ −25,22 %; Tabulka B.3).

![Demografický oblouk 2017–2040: kohorta 15letých vs. dřívější zlom 11letých](../exports/figures/fig3_7_demografie_2017_2040.png)

*Obrázek 3.7: Demografický oblouk 2017–2040 – historičtí uchazeči JPZ, třívariantní projekce 15letých a dřívější pokles 11letých. Poznámka: Křivky srovnávají přihlášené do 4letých oborů (2017–2023), projekci `OBY02PROJ1A` a krajský součet `130052-24`. Zdroj: Vlastní výpočet nad daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024, 2026).*

U deváťáků je kalibrace 1. kola 2026 vysoce přesná (`117 006` simulovaných vs. `117 014` skutečných přijatých, `−0,01 %`; školní $r = 0{,}9989$, MAE = 1,84, MedAE = 0,55; školoborové $r = 0{,}9962$, MAE = 0,69) a externí validitu potvrzuje *out-of-sample* backtest 2025→2026 (`115 314` predikovaných, `−1,45 %`; školní $r = 0{,}9842$, MAE = 8,55, MedAE = 4,08; školobory $r = 0{,}9544$). Efekt uvolněné fronty vyvolává v roce 2035 **4,07× rychlejší vysychání P2+ (−20,04 % vs. −4,92 % celkem)** a **3,15× hlubší propad**, než čeká ČSÚ (Obrázek 3.8); do roku **2040** klesají přijatí o **−26,72 %** a **přeliv P2+ o −75,89 %**. V Ústeckém (−40,46 % P2+; −34,36 % celkem a −87,31 % P2+ v 2040), Karlovarském (−32,61 %; −37,77 % celkem v 2040) a Libereckém kraji (−30,89 %) vysychají dvě pětiny přelivu již k roku 2035; ve Středočeském kraji (−2,06 % celkem, −15,18 % P2+ vs. domácí ČSÚ −1,69 %) prohlubuje ztrátu pokles Prahy (−8,64 %).

![Nelineární vysychání přelivu napříč 14 kraji ČR (2026 → 2035)](../exports/figures/fig3_8_strestest_kraje_2035.png)

*Obrázek 3.8: Nelineární vysychání přelivu z P2+ napříč 14 kraji ČR v roce 2035 oproti 2026. Poznámka: Re-simulace DA (100 replikací, fixní kapacity 2026, škálování 15letých dle ČSÚ `130052-24`). Zdroj: Vlastní výpočet nad daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024).*

**Záchranné sítě ztrácejí v roce 2035 průměrně 7,56 % žáků – 6,15× více než Gravitační tahouni (−1,23 %; Obrázek 3.9 a Tabulka 3.1)**, a do roku 2040 čelí poklesu o 35,19 % (vs. −11,56 %). Mezi velkými školami ($n_9 \ge 80$) ztrácejí nejvíce *Hotelová škola Mariánské Lázně* (`600009033`; −20,18 % v 2035 / −51,54 % v 2040), *OA a SOŠ zemědělská a ekologická Žatec* (`600011011`; −19,03 % / −43,84 %), *SOŠ stavební Karlovy Vary* (`600009319`; −18,81 % / −51,94 %), soukromá *SOŠ Olomouc s.r.o.* (`600017141`; −17,91 % / −51,25 %) a pražská *SPŠ a Gymnázium Na Třebešíně* (`600006565`; −16,86 % / −49,23 %). Soukromé školy klesají hlouběji (−6,18 % v 2035; −30,50 % v 2040) než veřejné (−4,71 % / −26,08 %) a církevní (−4,03 % / −25,60 %); nejvíce učební obory služeb (−8,40 % / −33,03 %).

![Simulovaný dopad demografie 2026 → 2035 na pět archetypů škol](../exports/figures/fig3_9_strestest_archetypy_2035.png)

*Obrázek 3.9: Simulovaný dopad demografického poklesu 2026 → 2035 na pět archetypů škol (celkem vs. přeliv z P2+). Poznámka: Přerušovaná čára udává pokles kohorty 15letých v ČR (−6,36 %); 100 replikací DA. Zdroj: Vlastní výpočet nad daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024).*

| Archetyp školy (2026) | Škol | Přijatí 2026 | Závislost P2+ (%) | JPZ (b.) | DA 2035 (%) | P2+ 2035 (%) | DA 2040 (%) | P2+ 2040 (%) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Gravitační tahoun | 278 | 25 329 | 13,33 | 58,7 | −1,23 | −14,05 | −11,56 | −65,27 |
| Smíšený / přestupní uzel | 268 | 32 863 | 24,94 | 48,6 | −3,73 | −18,57 | −24,27 | −74,41 |
| Stabilní lokální jádro | 257 | 4 678 | 5,05 | 42,2 | −6,91 | −27,06 | −32,00 | −83,38 |
| Elitní sběrač přelivu | 190 | 13 297 | 35,55 | 55,1 | −6,07 | −18,99 | −33,75 | −75,41 |
| Záchranná síť | 368 | 40 839 | 27,72 | 34,6 | −7,56 | −24,22 | −35,19 | −81,81 |

*Tabulka 3.1: Nelineární dopad demografie 2026–2040 na pět archetypů škol (9. ročník). Zdroj: Vlastní 100× Monte Carlo DA simulace nad daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024).*

---

## 4. Indikátory včasného varování, distribuce CI a doporučení

Pipeline naplňuje všech šest fází cyklu CI (*Planning* → *Collection* → *Processing* → *Analysis* → *Dissemination* → *Decision & Action*; Střelka, 2011, s. 139–141). Pro odstranění nákladové bariéry CI vznikla veřejná webová aplikace (`https://patriktrejtnar.cz/asymetrie-strednich-skol`) a repozitář (`https://github.com/blbin/asymetrie-strednich-skol`). Nástroj sdružuje osm pohledů: ego-síťového průzkumníka, porovnávač, mapu ČR, simulátor *What-if* do let 2035 a 2040 s oddělením proudů u smíšených gymnázií, krajský CSV export I&W, vícestránkový PDF profil školy i soubory GEXF/CSV (Tabulka B.5 a Obrázek B.1). Etický práh $n \ge 30$ splňuje 1 050 škol; u 311 škol i sub-kohort $n_9 < 30$ zobrazuje varování. Pilotní test s odbornou školou (*Decision & Action*) prokázal okamžitou využitelnost matice rivalů a simulátoru při plánování tříd.

Semafor I&W v profilu školy hlídá tři prahy: (1) strukturální expozici (`P2+ > 35 %` při `NSI < −0,25` či poklesu kraje nad 8 % – propad 15–20 % do 2035 a 44–52 % do 2040); (2) pokles příchozího JPZ nad 2,5 b. oproti mediánu při kontrole změny kapacity $|Δ| \ge 25\ \%$ a $w^{\text{in}} \ge 10$; (3) koncentraci přítoku podle Herfindahlova–Hirschmanova indexu ($HHI > 0{,}40$) či přeshraniční podíl nad 20 %. Doporučení míří ke třem aktérům:

- **Ředitelé škol:** Záchranné sítě a 334 soukromých škol nesmějí plánovat rozpočty podle přetlaku let 2024–2026; nutné je sledovat rivaly (`Node Similarity`), posilovat interní retenci (18,9 %) a 1. priority.
- **14 krajských zřizovatelů:** Plánování musí respektovat komunity Leiden, připravit konsolidaci učebních oborů v Ústeckém, Karlovarském a Libereckém kraji před rokem 2037 a u osmiletých gymnázií úbytek 11letých.
- **MŠMT a CERMAT:** Publikovat data s licencí CC BY 4.0 a REST API, stabilizovat `isv.gov.cz`, doplnit místo výuky a propojitelný pseudonym mezi koly. Otevřené šance omezí neefektivní řazení (PAQ Research, 2026) a zakotvení algoritmu posílí právní jistotu (Právní prostor, 2025).

**Limity:** DA fixuje kapacity 2026 bez školní části (zástupně `25,0` b. bez JPZ) a bez behaviorální endogenity – po uvolnění fronty na elitních školách po roce 2030 mohou uchazeči strategicky měnit pořadí priorit (Abdulkadiroğlu & Sönmez, 2003). Část ztrát mohou tlumit 2. kola; testy také vysvětlují jen část studijního úspěchu (Bartáková et al., 2018). Centroidy PSČ nepostihují dojezdnost dle Registru územní identifikace, adres a nemovitostí (RÚIAN) a krajské projekce ČSÚ neoddělují přesuny mezi ORP.

---

## Závěr

Práce posoudila otevřená data CERMAT, ČSÚ a MŠMT (KIQ-1) a doložila, že po ošetření schématových pastí, 0★ licence a vícekampusového `REDIZO` umožňují vystavět celostátní model tržní dynamiky. Třívrstvý graf odhalil jednosměrný realizovaný přeliv (76,55 % jednosměrných vazeb, 4,4× vyšší trofická koherence, 18,87% interní retence a +7,31 p. b. vyšší podíl P2+ u soukromých škol; KIQ-2). PPML model vysvětlil 16,4 % variability (26,0 % s fixními efekty škol) a Leiden vymezil 13 přeshraničních trhů (KIQ-3). Stres-test DA prokázal 4,07× rychlejší vysychání P2+ do roku 2035 (−20,04 % vs. −4,92 %) a −75,89 % v roce 2040, dřívější pokles osmiletých gymnázií a 6,15× vyšší ztrátu záchranných sítí oproti tahounům (KIQ-4).

Teoretickým přínosem je propojení metodiky KIT (Herring, 1999) a vícevrstvých sítí s modelem DA; praktickým přínosem je webová aplikace s registrem I&W a *What-if* simulátorem (KIQ-5). AI deklaraci uvádí Příloha A, podrobné tabulky Příloha B. Návazný výzkum by měl síť propojit s daty ČŠI, dojezdností RÚIAN a endogenitou priorit po roce 2027.

---

## Použitá literatura

Abdulkadiroğlu, A., & Sönmez, T. (2003). School choice: A mechanism design approach. *American Economic Review*, *93*(3), 729–747. https://doi.org/10.1257/000282803322157061

Bartáková, I., Chvál, M., & Martinková, P. (2018). Predikční validita zkoušek zakončujících středoškolské vzdělávání a přijímacích testů na vysoké školy. *Pedagogika*, *68*(1), 66–85. https://doi.org/10.14712/23362189.2017.1016

Blondel, V. D., Guillaume, J.-L., Lambiotte, R., & Lefebvre, E. (2008). Fast unfolding of communities in large networks. *Journal of Statistical Mechanics: Theory and Experiment*, *2008*(10), Článek P10008. https://doi.org/10.1088/1742-5468/2008/10/p10008

Bó, I., & Hakimov, R. (2022). The iterative deferred acceptance mechanism. *Games and Economic Behavior*, *135*, 411–433. https://doi.org/10.1016/j.geb.2022.07.001

Boccaletti, S., Bianconi, G., Criado, R., del Genio, C. I., Gómez-Gardeñes, J., Romance, M., Sendiña-Nadal, I., Wang, Z., & Zanin, M. (2014). The structure and dynamics of multilayer networks. *Physics Reports*, *544*(1), 1–122. https://doi.org/10.1016/j.physrep.2014.07.001

CERMAT. (2024). *Metodický materiál k přijímacímu řízení do středního vzdělávání a vzdělávání v konzervatoři od 1. ledna 2024*. https://cermat.gov.cz/files/files/Metodika_p%C5%99ij%C3%ADmac%C3%AD_%C5%99%C3%ADzen%C3%AD_od_1.1.2024.pdf

CERMAT. (2025). *Přijímací zkoušky – přihlášky 2025, 1. kolo (analýza pro tiskovou konferenci)*. https://data.cermat.cz/files/files/JPZ/PZ2025_prihlasky_analyza_TK.pdf

CERMAT. (2026). *Datové soubory | Data a analýzy jednotné přijímací zkoušky (2017–2026)*. Získáno 9. prosince 2026 z https://data.cermat.cz/data-a-analyticke-vystupy-jednotna-prijimaci-zkouska/datove-soubory.html

Česká školní inspekce. (2024). *Sekundární analýza: Vybraná zjištění z hodnocení přihlášek žáků na střední školy ve šk. r. 2023/2024 (Vzdělávání v datech)*. https://www.csicr.cz/cz/Aktuality/Sekundarni-analyza-Vybrana-zjisteni-z-hodnoceni-pr

Český statistický úřad. (2024). *Projekce obyvatelstva v krajích České republiky do roku 2080 (kód 130052-24)*. https://csu.gov.cz/docs/107508/6ea0d7b8-1061-765d-df1b-edb9901b0af7/13005224u.pdf?version=1.0

Český statistický úřad. (2026). *DataStat – Projekce obyvatelstva České republiky (OBY02PROJ1A, OBY02PROJ2A) a školství (VZD01, VZD07)*. Získáno 9. prosince 2026 z https://data.csu.gov.cz/produkty/OBY02PROJ2A

De Bacco, C., Larremore, D. B., & Moore, C. (2018). A physical model for efficient ranking in networks. *Science Advances*, *4*(7), Článek eaar8260. https://doi.org/10.1126/sciadv.aar8260

Dishman, P. L., & Calof, J. L. (2008). Competitive intelligence: A multiphasic precedent to marketing strategy. *European Journal of Marketing*, *42*(7/8), 766–785. https://doi.org/10.1108/03090560810877141

Herring, J. P. (1999). Key intelligence topics: A process to identify and define intelligence needs. *Competitive Intelligence Review*, *10*(2), 4–14. https://doi.org/10.1002/(SICI)1520-6386(199932)10:2<4::AID-CIR3>3.0.CO;2-C

MacKay, R. S., Johnson, S., & Sansom, B. (2020). How directed is a directed network? *Royal Society Open Science*, *7*(9), Článek 201138. https://doi.org/10.1098/rsos.201138

Muller, M.-L. (2004). Key intelligence needs: Roadmap of your competitive intelligence capability and activities. *SA Journal of Information Management*, *6*(1). https://doi.org/10.4102/sajim.v6i1.289

MŠMT. (2023). *Platforma Vzdělávání v datech nabízí přehledné vizualizace, MŠMT ČR*. Získáno 9. prosince 2026 z https://archiv.msmt.gov.cz/platforma-vzdelavani-v-datech-nabizi-prehledne-vizualizace

MŠMT. (2026). *Výroční zpráva o stavu a rozvoji vzdělávání v České republice v roce 2025*. https://msmt.gov.cz/media/wp-content/uploads/2026/08/VyrocniZprava_2025_MSMT.pdf

PAQ Research. (2026). *Každý třetí uchazeč o maturitní obory řadil přihlášky neefektivně. Informace o školách zůstávají těžko dostupné*. Získáno 9. prosince 2026 z https://www.paqresearch.cz/post/jpz-neefektivni-razeni/

Právní prostor. (2025). *Černá skříňka českého školství: Alokační algoritmus DiPSY ve světle GDPR a judikatury SDEU*. https://www.pravniprostor.cz/clanky/spravni-pravo/cerna-skrinka-ceskeho-skolstvi-alokacni-algoritmus-dipsy-ve-svetle-gdpr-a-judikatury-sdeu

Protivínský, T. (2023). *Přijímačky na střední školy: Promyšlený mechanismus nebo velká národní loterie?* (Studie 14/2023). IDEA při CERGE-EI. https://idea.cerge-ei.cz/files/IDEA_Studie_14_2023_Prijimacky_1016.pdf

Reinmoeller, P., & Ansari, S. (2016). The persistence of a stigmatized practice: A study of competitive intelligence. *British Journal of Management*, *27*(1), 116–142. https://doi.org/10.1111/1467-8551.12106

Roth, A. E. (2008). Deferred acceptance algorithms: History, theory, practice, and open questions. *International Journal of Game Theory*, *36*(3–4), 537–569. https://doi.org/10.1007/s00182-008-0117-6

Santos Silva, J. M. C., & Tenreyro, S. (2006). The log of gravity. *The Review of Economics and Statistics*, *88*(4), 641–658. https://doi.org/10.1162/rest.88.4.641

Střelka, J. (2011). Competitive Intelligence – systém pro práci s informacemi z externího okolí organizace. In A. Exnarová & A. Pavlíček (Ed.), *Systémové přístupy ’11: Systémové myšlení jako změna paradigmatu* (s. 138–144). Vysoká škola ekonomická v Praze, Nakladatelství Oeconomica. https://systemsapproaches.vse.cz/old/wp-content/uploads/2017/07/SP11_sbornik_2.pdf

Traag, V. A., Waltman, L., & van Eck, N. J. (2019). From Louvain to Leiden: Guaranteeing well-connected communities. *Scientific Reports*, *9*(1), Článek 5233. https://doi.org/10.1038/s41598-019-41695-z

Wirtz, B. W., Weyerer, J. C., & Geyer, C. (2019). Artificial intelligence and the public sector—Applications and challenges. *International Journal of Public Administration*, *42*(7), 596–615. https://doi.org/10.1080/01900692.2018.1498103
