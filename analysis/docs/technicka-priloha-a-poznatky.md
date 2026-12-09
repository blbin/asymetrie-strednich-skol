# Technická příloha a analytický archiv poznatků

Tento dokument slouží jako podrobná technická příloha a archiv empirických zjištění k hlavnímu reportu *Modelování konkurenční asymetrie na trhu středního vzdělávání: Síťová analýza přelivu uchazečů nad otevřenými daty Cermatu a ČSÚ v praxi CI*. Zachycuje všechny detailní výsledky, regionální a oborové matice, případové studie škol, primární audit otevřených dat a reprodukovatelné dotazy v Neo4j Cypher/GDS, které přesahují předepsaný rozsah 8–12 normostran hlavního textu.

---

## 1. Katalog nálezů primárního auditu otevřených dat (KIQ-1)

Během automatizovaného stahování (`scripts/01_fetch_open_data.py`) a čištění (`scripts/02_build_graph_and_marts.py`) nad 27 soubory CERMAT (2017–2026) a 7 datovými sadami ČSÚ bylo identifikováno šest konkrétních schématových a infrastrukturních anomálií, které bez ošetření zkreslují jakoukoliv CI analýzu:

1. **Rozšíření schématu mezi 1. a 2. kolem 2026 (40 vs. 41 sloupců):** Soubory `PZ2024_kolo1`, `PZ2024_kolo2`, `PZ2025_kolo1`, `PZ2025_kolo2` a `PZ2026_kolo1` mají 40 sloupců a neobsahují sloupec `rocnik`. Až `PZ2026_kolo2_uchazeci_prihlasky_vysledky.xlsx` přidává sloupec `rocnik` (celkem 41 sloupců: 12 252 žáků 9. ročníku, 503 z 5. ročníku, 283 ze 7. ročníku). Pro sjednocené rozlišení vzdělávacího proudu napříč lety 2024–2026 je nutné odvozovat délku studia ze struktury kódu KKOV (`79-41-K/81` = osmileté, `79-41-K/61` a `79-42-K/61` = šestileté, `-H/` a `-E/` = učební, `-L/5` = nástavbové).
2. **Zpětvzetí 1. priority při zachování vyšších slotů (`ss1_redizo` prázdné):** V každém kole existuje skupina platných záznamů, kde uchazeč vzal zpět přihlášku na 1. prioritě, takže sloupce `ss1_*` jsou prázdné, zatímco `ss2_*` až `ss5_*` zůstávají vyplněny (255 záznamů v 2024 K1, 251 v 2025 K1, 279 v 2026 K1; v 2. kolech 110, 98 a 117 záznamů). Naivní extrakce párů `(ss1, ss2)` tyto uchazeče ztrácí; korektní ETL normalizuje aktivní sloty podle vzestupného pořadí neprazdných priorit.
3. **Literálové řetězce `'NULL'` v datech roku 2025:** Pouze ročník 2025 obsahuje doslovný textový řetězec `"NULL"` v poli `duvod_neprijeti` (81 výskytů v 1. kole, 4 ve 2. kole) a v `prijat` (5 výskytů v 1. kole). Standardní typové konverze bez explicitní sanitizace `"NULL"` selhávají.
4. **Vícekampusová anomálie `REDIZO` (`PORG 600006018`):** V roce 2026 existuje v celé ČR přesně jeden subjekt, který pod jediným `REDIZO` (a dokonce pod jediným `IZO` `izo_000550591`) provozuje obory ve třech různých krajích: `PORG - gymnázium, ZŠ a MŠ, o.p.s.` (Praha: 104 přijatých, Brno: 35 přijatých, Ostrava: 18 přijatých). Při naivním napojení prvního výskytu z tabulky kapacit získá `PORG` příznak Jihomoravského kraje, což vytvoří fantomový mezikrajský koridor `Jihomoravský → Hl. m. Praha` o objemu 71 uchazečů (průměrné JPZ 75 b.). Teprve přiřazení primárního kampusu podle většinového počtu přijatých (`argmax(prijati)`) odstraňuje tento artefakt, vyčistí bilanci Jihomoravského kraje z −131 na skutečných −66 a zvýší shodu komunit Leiden s kraji z NMI 0,8072 na 0,8355. Do budoucna by CERMAT měl v anonymizovaných mikrodatech publikovat identifikátor místa poskytování vzdělávání – vedle *PORG* totiž analýza odchylek gravitačního modelu (Oddíl 8B) odhalila i skrytá odloučená pracoviště pod jedním `REDIZO` s jedinou evidovanou obcí (např. `610450671` Akademie Kolín s výukou v Brně či `651014271` Bezpečnostně právní akademie Malé Svatoňovice s výukou v Praze 9).
5. **Rozpad starých LKOD XML odkazů MŠMT:** Historické koncové body Rejstříku škol na `lkod.msmt.cz` vracejí HTTP 404 v důsledku migrace resortního portálu na `isv.gov.cz`. V praxi CI proto jako nejkompletnější, 100% sladěný číselník škol (vč. ORP, okresu, kraje a zřizovatele) slouží 91sloupcové soubory CERMAT `PZ{rok}_kolo1_skolobory_vysledky.xlsx`.
6. **Limity synchronního API ČSÚ DataStat pro krajské projekce:** Tabulka `OBY02PROJ2A` (244 188 řádků) přesahuje limit synchronního rozhraní ČSÚ DataStat (HTTP 400) a předdefinovaný výběr `OBY02PROJ2AKT01` vrací pouze 16 řádků pro Hl. m. Prahu. Plnou jednoletou věkovou strukturu 15letých pro všech 14 krajů (2024–2080) je nutné extrahovat z oficiálního datového archivu ČSÚ `13005224_data.zip` (publikace *Projekce obyvatelstva v krajích ČR do roku 2080*, kód 130052-24).

7. **Čtyři specifické datové pasti CERMAT (2024–2026, 1. kolo):**
   - *Prominutý český jazyk (uchazeči z ciziny / UA):* Uchazeči s vyplněným `m_procentni_skor`, ale prázdným `c_procentni_skor` tvoří 3 003 osob v 1. kole 2024 (62,7 % přijato, M průměr 19,4 z 50 b. / 38,7 %), 2 896 v roce 2025 (63,6 %, M 15,4 b. / 30,8 %) a 980 v roce 2026 (64,0 %, M 18,3 b. / 36,6 %) — pokles o dvě třetiny v roce 2026. Naivní součet `ČJ + M` by u této kohorty chybně vyřadil validní přihlášky nebo zkreslil průměrné skóre. Všechny ostatní výsledky JPZ v tomto dokumentu i exportech jsou převedeny ze součtového pole CERMAT `c_m_procentni_skor` (0–200 %) dělením dvěma na standardní bodovou škálu 0–100 bodů (50 b. ČJ + 50 b. MA = 100 b.).
   - *Talentové obory (`82-*`, `79-42-K/*`, sloty 4–5):* 9 110 uchazečů v 1. kole 2024 (8 119 přijato, 23,9 % z P2+), 9 087 v roce 2025 (7 819 přijato, 32,4 % z P2+) a 8 511 v roce 2026 (7 534 přijato, 30,8 % z P2+).
   - *Oddělení tří věkových kohort (5., 7. a 9. ročník):* Věkové trhy 11letých (8letá gymnázia), 13letých (6letá gymnázia) a 15letých (4leté, 3leté a 2leté obory) mají zásadně odlišnou demografickou dynamiku (viz oddíl 8).
   - *Nepropojenost anonymních ID mezi 1. a 2. kolem:* CERMAT generuje anonymizované identifikátory samostatně pro každé kolo, takže přeshraniční i opakované přihlášky mezi 1. a 2. kolem nelze individuálně spojit.
8. **Duplicitní zkrácené názvy škol (`NÁZEV ŠKOLY` bez ulice):** Řada škol má v Rejstříku škol MŠMT i v datech CERMAT totožný krátký název (např. 97 škol s názvem `Gymnázium`, z toho 19 v Praze a 5 v Brně; celkem 44 škol v 11 dvojicích či skupinách sdílí stejnou kombinaci `NÁZEV ŠKOLY` + `OBEC`, a 375 škol sdílí název napříč obcemi; 34 škol v malých obcích bez uliční sítě má v CERMAT pole `ULICE` prázdné). Veškeré výpočty v ETL a Neo4j používají striktně unikátní `REDIZO` (nedochází tedy k žádnému slučování škol), a pro jednoznačnost výstupů byl zobrazovací název deterministicky rozlišen doplněním ulice (`ULICE`) či obce (`OBEC`) na 1 361 unikátních názvů.

### Souhrn objemu individuálních mikrodat DiPSy (2024–2026)

| Ročník a kolo | Uchazeči celkem | Přijatí celkem | Přijatí na P1 | Přijatí na P2+ | Realizovaný kapacitní přeliv | Nepřijatí celkem | Vnitroškolní přeliv (V2 smyčky) | Zpětvzetí SŠ1 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2024 – 1. kolo | 157 000 | 126 444 | 97 447 | 28 997 | 25 279 | 30 556 | — | 255 |
| 2024 – 2. kolo | 12 364 | 9 401 | 7 283 | 2 118 | 1 607 | 2 963 | — | 110 |
| 2025 – 1. kolo | 159 172 | 127 966 | 96 999 | 30 967 | 25 167 | 31 206 | 5 066 | 251 |
| 2025 – 2. kolo | 13 773 | 10 378 | 7 945 | 2 433 | 1 736 | 3 395 | 365 | 98 |
| 2026 – 1. kolo | 156 210 | 128 463 | 97 808 | 30 655 | 25 150 | 27 747 | 4 747 | 279 |
| 2026 – 2. kolo | 13 038 | 10 353 | 8 202 | 2 151 | 1 400 | 2 685 | 299 | 117 |
| **Celkem (6 kol)** | **511 557** | **413 005** | **315 684** | **97 321** | **80 339** | **98 552** | — | **1 110** |

*Zdroj: Vlastní výpočet z `data/staging/data_audit_report.json` a `exports/summary_metrics.json`. V 1. kole 2026 tvoří vnitroškolní kapacitní přelivy mezi obory téže školy 4 747 případů; meziškolní hrany Vrstvy 2 (`PRELIV_REALIZOVANY`) nesou zbývajících 20 403 uchazečů.*

### Rozklad 1. kola 2026 podle vzdělávacího proudu (tracku)

V 1. kole 2026 tvořily maturitní obory SOŠ (`-M/`) 58 993 uchazečů, učební obory (`-H/`, `-E/`) 31 880, osmiletá gymnázia 19 055, čtyřletá gymnázia 18 900, nástavbové studium (`-L/5`) 10 313, obory s výučním listem i maturitou (`-L/0`) 8 056, šestiletá gymnázia 6 841, ostatní obory 2 149 a jiná gymnázia 23 uchazečů. Ve 2. kole 2026 dominují učební obory (4 885) a maturitní SOŠ (4 616); podíl soukromých škol na přihláškách prudce roste z 13,0 % v 1. kole (54 964 ze 424 353 podaných přihlášek) na 32,2 % ve 2. kole (10 024 z 31 125 podaných přihlášek), což dokládá výraznou záchrannou roli soukromého sektoru po vyčerpání kapacit veřejných škol.

---

## 2. Kompletní srovnávací matice všech 14 krajů ČR (2026 a projekce 2035 / 2040)

| Kraj | Škol | Kapacita 2026 | Přijatí 2026 | Podíl P2+ (%) | Přeshr. V1 (%) | V2 bilance | ČSÚ 2035 (%) | DA celk. 2035 (%) | DA P2+ 2035 (%) | ČSÚ 2040 (%) | DA celk. 2040 (%) | DA P2+ 2040 (%) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Středočeský | 153 | 16 160 | 12 806 | 27,03 | 25,25 | +442 | −1,69 | −2,06 | −15,18 | −25,62 | −22,25 | −72,56 |
| Ústecký | 99 | 13 418 | 9 702 | 17,34 | 8,56 | +199 | −13,04 | −11,09 | −40,46 | −36,47 | −34,36 | −87,31 |
| Vysočina | 66 | 9 038 | 6 382 | 15,36 | 14,48 | +136 | +0,44 | −0,13 | −4,42 | −26,41 | −24,99 | −81,02 |
| Olomoucký | 92 | 10 246 | 7 731 | 22,95 | 11,75 | +78 | −7,21 | −5,71 | −22,68 | −30,88 | −28,20 | −79,37 |
| Moravskoslezský | 140 | 17 407 | 13 317 | 21,24 | 5,14 | +74 | −8,41 | −6,71 | −27,19 | −35,30 | −32,38 | −85,29 |
| Karlovarský | 30 | 3 572 | 3 012 | 25,63 | 11,02 | +38 | −13,93 | −10,14 | −32,61 | −42,03 | −37,77 | −83,89 |
| Královéhradecký | 76 | 8 488 | 6 467 | 20,01 | 20,27 | +36 | −10,32 | −8,01 | −27,93 | −33,64 | −30,40 | −82,60 |
| Jihočeský | 92 | 11 591 | 8 187 | 19,07 | 8,75 | +23 | −6,29 | −4,93 | −20,67 | −31,62 | −28,65 | −80,15 |
| Pardubický | 76 | 8 618 | 6 364 | 19,67 | 23,18 | −8 | −3,63 | −2,93 | −16,29 | −30,90 | −27,13 | −83,62 |
| Liberecký | 48 | 5 897 | 5 075 | 25,18 | 14,39 | −17 | −11,91 | −7,71 | −30,89 | −38,68 | −32,60 | −83,29 |
| Plzeňský | 57 | 9 217 | 7 225 | 24,60 | 7,75 | −19 | −6,06 | −4,70 | −16,62 | −27,99 | −23,88 | −68,15 |
| Jihomoravský | 136 | 17 776 | 13 765 | 25,26 | 7,25 | −66 | −0,97 | −0,83 | −4,44 | −28,31 | −23,70 | −71,88 |
| Zlínský | 74 | 9 338 | 6 956 | 19,85 | 17,10 | −179 | −7,51 | −5,11 | −25,38 | −31,14 | −26,66 | −86,46 |
| Hl. m. Praha | 222 | 23 979 | 19 596 | 30,96 | 10,40 | −737 | −8,64 | −4,64 | −18,78 | −28,12 | −19,39 | −61,89 |

*Zdroj: `exports/tables/kraje_14_souhrn_2026_2035.csv` (po vyřešení více-kampusového REDIZO `600006018` PORG ve prospěch Hl. m. Prahy). Celkem mezikrajský přeliv Vrstvy 2 činí 3 160 z 25 150 (12,56 %) a na Vrstvě 1 tvoří 51 176 ze 409 183 (12,51 %).*

### Nejsilnější mezikrajské koridory realizovaného přelivu (Top 15, 2026, 1. kolo)

| Pořadí | Zdrojový kraj (P1/vyšší) | Cílový kraj (přijetí níže) | Přelití uchazeči | Průměrné JPZ (b.) | Medián JPZ (b.) |
| ---: | :--- | :--- | ---: | ---: | ---: |
| 1 | Hl. m. Praha | Středočeský | 734 | 56,0 | 55,0 |
| 2 | Středočeský | Hl. m. Praha | 206 | 47,6 | 49,0 |
| 3 | Královéhradecký | Pardubický | 113 | 47,0 | 47,0 |
| 4 | Pardubický | Královéhradecký | 100 | 42,7 | 41,0 |
| 5 | Zlínský | Olomoucký | 96 | 45,5 | 47,0 |
| 6 | Zlínský | Moravskoslezský | 94 | 42,2 | 43,0 |
| 7 | Zlínský | Jihomoravský | 89 | 46,1 | 47,5 |
| 8 | Jihomoravský | Vysočina | 70 | 44,0 | 41,0 |
| 9 | Hl. m. Praha | Ústecký | 64 | 45,1 | 47,0 |
| 10 | Středočeský | Ústecký | 62 | 40,6 | 38,5 |
| 11 | Středočeský | Liberecký | 61 | 42,7 | 43,0 |
| 12 | Liberecký | Ústecký | 59 | 33,8 | 33,0 |
| 13 | Středočeský | Královéhradecký | 50 | 40,6 | 39,0 |
| 14 | Jihomoravský | Zlínský | 47 | 44,7 | 43,5 |
| 15 | Plzeňský | Karlovarský | 46 | 38,2 | 41,0 |

*Pozoruhodný nález:* Zlínský kraj vykazuje trojstranný odtok realizovaného přelivu do všech tří sousedních moravských krajů (Olomoucký 96, Moravskoslezský 94, Jihomoravský 89), přičemž čistá bilance činí −179 (druhý největší čistý exportér hned po Praze). Koridor Praha → Středočeský (734 uchazečů, JPZ 56,0 b.) je 3,56× silnější než zpětný tok Středočeský → Praha (206 uchazečů, JPZ 47,6 b.) a přenáší o 8,4 bodu kvalitnější uchazeče.

---

## 3. Funkční tržní komunity Neo4j GDS Leiden vs. 14 správních krajů

Algoritmus Leiden nad Vrstvou 1 (`PRELIV_PREFERENCE`, 2026, 1. kolo) rozčlenil 1 299 síťově aktivních škol do 13 funkčních komunit s vysokou modularitou $Q = 0{,}7625$ (Louvain: 14 komunit, $Q = 0{,}7630$). Normalizovaná vzájemná informace (NMI) vůči správním krajům činí 0,8355 (ARI = 0,7052), zatímco vůči dominantnímu oboru KKOV pouhých 0,0594 – trh středního školství je tedy primárně organizován geograficky, avšak s klíčovými přesahy hranic krajů a jedinou oborovou separací v Praze:

| ID komunity (Leiden 2026) | Počet škol | Krajské složení (hlavní podíly) | Ekonomicko-geografická interpretace |
| ---: | ---: | :--- | :--- |
| 20 | 199 | Praha (162), Středočeský (33), Jihomoravský (1) | Metropolitní odborný a lycejní klastr Praha + vnitřní prstenec |
| 8 | 157 | Olomoucký (85), Zlínský (69), Jihomoravský (2) | Sloučený střední a východní moravský trh |
| 4 | 139 | Moravskoslezský (138), Olomoucký (1) | Téměř uzavřený ostravsko-beskydský trh (99,3 % shoda s krajem) |
| 3 | 138 | Pardubický (69), Královéhradecký (68), Liberecký (1) | Symetrický východočeský bipolární klastr (Hradec–Pardubice) |
| 15 | 131 | Jihomoravský (127), Vysočina (3), Středočeský (1) | Brněnský spádový okruh (96,9 % shoda s krajem) |
| 17 | 98 | Ústecký (88), Liberecký (9), Plzeňský (1) | Severočeský průmyslový pás (vč. Českolipska) |
| 21 | 89 | Středočeský (50), Liberecký (37), Pardubický (1) | Severní středočesko-liberecký koridor (Mladoboleslavsko–Liberecko) |
| 2 | 86 | Plzeňský (56), Karlovarský (30) | Kompletní fúze Západočeského regionu (100 % škol KV kraje) |
| 16 | 85 | Jihočeský (82), Středočeský (1), Pardubický (1) | Uzavřený jihočeský klastr (96,5 % shoda) |
| 11 | 65 | Vysočina (59), Jihočeský (4), Jihomoravský (1) | Klastr Vysočina s mírným přesahem na jih |
| 25 | 60 | Praha (50), Středočeský (10) | **Unikátní selektivní gymnaziální sub-trh** (33 víceletých + 25 čtyřletých gymnázií = 96,7 %) |
| 28 | 50 | Středočeský (49), Vysočina (1) | Jižní a východní okraj Středočeského kraje (Benešovsko, Příbramsko, Kutnohorsko) |
| 1 | 2 | Jihočeský (2) | Izolovaná dvoučlenná lokální dvojice |

*Význam pro CI:* Pouze v pražské aglomeraci dosahuje hustota poptávky po gymnáziích kritického prahu, při němž se selektivní gymnaziální segment (`Comm 25`, 58 z 60 škol jsou gymnázia) topologicky oddělí od zbývající metropolitní sítě středních škol (`Comm 20`). V ostatních regionech ČR soutěží gymnázia, lycea a SOŠ v rámci společných spádových klastrů.

---

## 4. Oborová kaskáda KKOV a matice zřizovatelů (2026, 1. kolo)

### Mezioborová bilance všech 20 skupin KKOV

| Oborová skupina KKOV | Odchozí meziobor. | Příchozí meziobor. | Čistá bilance | NSI meziobor. | Prům. JPZ odchozí (b.) | Prům. JPZ příchozí (b.) | DA 2035 (%) | DA 2040 (%) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Gymnázia (4letá) | 2 750 | 451 | −2 299 | +0,718 | 60,9 | 63,5 | −2,63 | −19,06 |
| Právo a veřejná správa (68) | 1 055 | 575 | −480 | +0,295 | 40,4 | 47,2 | −2,07 | −16,10 |
| Zemědělství a veterina (41/43) | 450 | 250 | −200 | +0,286 | 38,3 | 41,2 | −4,24 | −25,25 |
| Elektrotechnika (26) | 1 063 | 924 | −139 | +0,070 | 36,6 | 36,9 | −4,15 | −24,27 |
| Stavebnictví a geodézie (36) | 441 | 303 | −138 | +0,186 | 46,1 | 50,5 | −3,27 | −22,85 |
| Lycea (78-42-M) | 1 566 | 1 442 | −124 | +0,041 | 49,1 | 54,8 | −4,88 | −27,00 |
| Pedagogika a sociální (75) | 621 | 501 | −120 | +0,107 | 37,0 | 40,1 | −4,44 | −26,15 |
| Umění a design (82) | 261 | 190 | −71 | +0,157 | 40,6 | 42,1 | −5,71 | −27,58 |
| Víceletá gymnázia | 121 | 51 | −70 | +0,407 | 58,3 | 58,0 | −3,36 | −21,16 |
| Ekonomika a administrativa (63) | 1 509 | 1 494 | −15 | +0,005 | 44,0 | 49,7 | −3,64 | −25,42 |
| Nástavbové studium (L/5) | 12 | 13 | +1 | −0,040 | 30,0 | 29,8 | — | — |
| Informatika a IT (18) | 417 | 457 | +40 | −0,046 | 48,9 | 50,6 | −6,16 | −29,71 |
| Zdravotnictví (53) | 799 | 863 | +64 | −0,039 | 34,7 | 41,7 | −2,43 | −19,88 |
| Ostatní obory | 444 | 542 | +98 | −0,099 | 31,6 | 42,0 | −6,03 | −29,93 |
| Učební obory ostatní (H/E) | 755 | 871 | +116 | −0,071 | 20,1 | 24,7 | −4,52 | −27,56 |
| Učební obory zemědělství/lesn. | 163 | 390 | +227 | −0,411 | 20,9 | 24,5 | −6,24 | −32,90 |
| Strojírenství a technika | 844 | 1 345 | +501 | −0,229 | 36,0 | 43,7 | −5,57 | −29,05 |
| Gastronomie, obchod a služby | 610 | 1 117 | +507 | −0,294 | 29,3 | 37,2 | −6,39 | −31,62 |
| Učební obory technické (H/E) | 520 | 1 468 | +948 | −0,477 | 21,0 | 25,3 | −6,10 | −30,39 |
| Učební obory služby (H/E) | 123 | 1 277 | +1 154 | −0,824 | 20,8 | 22,3 | −8,40 | −33,03 |

*Zdroj: `exports/tables/kkov_souhrn_2026_2035.csv`. Pozn.: u skupiny Víceletá gymnázia reflektuje `DA 2035 / 2040` pouze deváťácké obory škol, u nichž je víceleté gymnázium dominantním oborem (nikoli 5. a 7. ročník).*

### Matice přelivu mezi typy zřizovatelů (Vrstva 2, 2026, 1. kolo)

- **Veřejný → Veřejný:** 18 484 uchazečů (průměrné JPZ 46,8 b.; ČJ 26,2 b. + MA 20,6 b.)
- **Veřejný → Soukromý:** **3 190 uchazečů** (průměrné JPZ **47,7 b.**; ČJ 26,8 b. + MA 20,9 b.) – 2,22× více a o 8,2 bodu silnější kohorta než opačný směr!
- **Soukromý → Veřejný:** **1 436 uchazečů** (průměrné JPZ **39,5 b.**; ČJ 22,7 b. + MA 16,8 b.)
- **Soukromý → Soukromý:** 1 104 uchazečů (průměrné JPZ 41,0 b.; ČJ 23,5 b. + MA 17,5 b.)
- **Veřejný → Církevní:** 381 (JPZ 52,0 b.) vs. **Církevní → Veřejný:** 370 (JPZ 53,2 b.) – téměř symetrický tok špičkových uchazečů.
- **Církevní → Soukromý:** 100 (JPZ 52,0 b.) vs. **Soukromý → Církevní:** 33 (JPZ 45,4 b.).

---

## 5. Případové studie vybraných škol a skrytí konkurenti (Neo4j GDS Node Similarity)

### A) Nejvýznamnější školy podle síťových rolí (2026, 1. kolo)

- **Top 5 gravitačních tahounů (Reverse PageRank `pr_pull` na Vrstvě 2):**
  1. Gymnázium Matyáše Lercha, Brno (`600013626`, `pr_pull` = 61,51, NSI +0,73, odchozí 120 / příchozí 19, JPZ přijatých 83,1 b., DA 2035: 0,0 %)
  2. Gymnázium Jana Keplera, Praha (`600005691`, `pr_pull` = 43,50, NSI +0,93, odchozí 117 / příchozí 4, JPZ přijatých 91,3 b., DA 2035: 0,0 %)
  3. Gymnázium, Slovanské náměstí, Brno (`600013472`, `pr_pull` = 41,10, NSI +0,88, odchozí 113 / příchozí 7, JPZ 81,6 b., DA 2035: 0,0 %)
  4. Gymnázium, Křenová, Brno (`600013464`, `pr_pull` = 40,75, NSI +0,85, odchozí 89 / příchozí 7, JPZ 84,9 b., DA 2035: 0,0 %)
  5. Gymnázium, Na Zatlance, Praha (`600005496`, `pr_pull` = 30,25, NSI +0,93, odchozí 137 / příchozí 5, JPZ 88,2 b., DA 2035: 0,0 %)
- **Top 5 mostních škol (Betweenness Centrality na Vrstvě 2):**
  1. Smíchovská SPŠ, gymnázium a hotelová škola, Praha (`600005542`, betweenness 108 808, odchozí 261 / příchozí 39)
  2. SPŠ, SOŠ a G, Praha 2, Podskalská 10 (`600004856`, betweenness 62 857, odchozí 79 / příchozí 59)
  3. SOŠ Jarov, Praha (`600006280`, betweenness 61 439, odchozí 94 / příchozí 103)
  4. SZdŠ a VOŠ zdravotnická Ostrava (`600020070`, betweenness 60 532, odchozí 122 / příchozí 19)
  5. SŠ služeb, obchodu a gastronomie, Hradec Králové (`600011712`, betweenness 54 451, odchozí 50 / příchozí 72)
- **Top 5 elitních sběračů přelivu (vysoký příjem + JPZ nad mediánem 44,73 b.):**
  1. SOŠ – COP a Gymnázium, Praha (`600170063`, příchozí 160, JPZ 46,1 b., závislost P2+ 46,1 %, DA 2035: −6,25 %)
  2. SPŠ dopravní, a.s., Praha (`600005658`, soukromá, příchozí 117, JPZ 46,3 b., P2+ 37,5 %, DA 2035: −3,75 %)
  3. Obchodní akademie Vinohradská, Praha (`600004775`, příchozí 97, JPZ 58,0 b., P2+ 67,8 %, DA 2035: 0,0 %)
  4. SŠ informatiky, poštovnictví a finančnictví, Brno (`600013782`, příchozí 86, JPZ 50,8 b., P2+ 39,1 %, DA 2035: −2,03 %)
  5. Klasické gymnázium Modřany a ZŠ, Praha (`600005267`, soukromá, příchozí 70, JPZ 60,7 b., P2+ 70,2 %, DA 2035: −21,93 %)
- **Nejzranitelnější velké školy (9. ročník $n_9 \ge 80$ simulovaných přijatých v 2026) v demografickém stres-testu 2035 / 2040:**
  1. Hotelová škola Mariánské Lázně (`600009033`, Karlovarský, Veřejný, Záchranná síť, $n_9 = 106{,}5$): **−20,18 %** v 2035 / **−51,54 %** v 2040 (síťové zesílení −6,25 p. b. nad ČSÚ −13,93 %)
  2. OA a SOŠ zemědělská a ekologická, Žatec (`600011011`, Ústecký, Veřejný, Záchranná síť, $n_9 = 85{,}4$): **−19,03 %** v 2035 / **−43,84 %** v 2040 (zesílení −5,99 p. b.)
  3. SOŠ stavební Karlovy Vary (`600009319`, Karlovarský, Veřejný, Záchranná síť, $n_9 = 142{,}1$): **−18,81 %** v 2035 / **−51,94 %** v 2040 (zesílení −4,88 p. b.)
  4. Gymnázium, Ústí nad Labem (`600011321`, Ústecký, Veřejný, Smíšený uzel, $n_9 = 120{,}0$): **−18,37 %** v 2035 / **−44,90 %** v 2040 (zesílení −5,33 p. b.)
  5. Střední odborná škola Olomouc s.r.o. (`600017141`, Olomoucký, Soukromý, Elitní sběrač přelivu, $n_9 = 86{,}6$): **−17,91 %** v 2035 / **−51,25 %** v 2040 (zesílení −10,70 p. b. nad ČSÚ −7,21 %)
  6. SPŠ a Gymnázium Na Třebešíně, Praha (`600006565`, Hl. m. Praha, Veřejný, Záchranná síť, $n_9 = 140{,}9$): **−16,86 %** v 2035 / **−49,23 %** v 2040 (zesílení −8,22 p. b. nad ČSÚ −8,64 %)

### B) Odhalení skrytých konkurentů pomocí Neo4j GDS Node Similarity

Standardní benchmarky srovnávají školy v rámci téhož oboru KKOV a téhož zřizovatele. Algoritmus `gds.nodeSimilarity` nad Vrstvou 1 odhaluje strukturní konkurenty napříč zřizovateli i obory (3 703 podobnostních párů v roce 2026):

- **Gymnázium Matyáše Lercha (Brno, veřejné):** V top 3 strukturních konkurentech má soukromé *Moravské gymnázium Brno s.r.o.* ($J = 0{,}585$) i církevní *Biskupské gymnázium* ($J = 0{,}527$) – veřejná, soukromá a církevní sféra sdílejí totožný výběrový bazén uchazečů.
- **SPŠ a Gymnázium Na Třebešíně (Praha, IT):** Vedle *SPŠ strojnické* ($J = 0{,}514$) a *SPŠ elektrotechnické* ($J = 0{,}480$) vystupuje jako druhý nejbližší konkurent všeobecné *Gymnázium, U libeňského zámku* (`600005933`, $J = 0{,}489$).
- **Smíchovská SPŠ, gymnázium a hotelová škola (Praha, IT):** Nejvyšší strukturální překryv sdílí s *SPŠ, SOŠ a G Podskalská* ($J = 0{,}542$), *Českoslovanskou AO Dr. E. Beneše* ($J = 0{,}518$) a překvapivě též se zdravotnickou *VOŠ zdravotnickou a SZŠ, 5. května* (`600019462`, $J = 0{,}517$) v důsledku širokého multioborového portfolia školy.

---

## 6. Datový model a reprodukovatelná kuchařka Neo4j Cypher & GDS (databáze `asymetrie`)

Projektový graf je izolován ve vlastní databázi **`asymetrie`** v rámci Neo4j Enterprise 2026.10.2 s pluginy APOC Core 2026.10.2 a Graph Data Science 2026.10.2 (1 361 uzlů `:Skola`, 14 uzlů `:Kraj`, 359 203 orientovaných hran ve vrstvách `:PRELIV_PREFERENCE`, `:PRELIV_REALIZOVANY`, `:PRELIV_VYSAVANI` a vazbě `:V_KRAJI`).

```cypher
// 1. Projekce Vrstvy 2 (realizovaný kapacitní přeliv 2026, 1. kolo) v GDS 2026.10.2
MATCH (s:Skola)-[r:PRELIV_REALIZOVANY {rok: 2026, kolo: 1}]->(t:Skola)
WITH gds.graph.project('g_real_2026', s, t, {
  relationshipProperties: { weight: r.weight }
}) AS g
RETURN g.graphName, g.nodeCount, g.relationshipCount;

// 2. Reverse PageRank (gravitační přitažlivost exportérů přelivu)
MATCH (s:Skola)-[r:PRELIV_REALIZOVANY {rok: 2026, kolo: 1}]->(t:Skola)
WITH gds.graph.project('g_pull_2026', t, s, {
  relationshipProperties: { weight: r.weight }
}) AS g
CALL gds.pageRank.stream('g_pull_2026', { relationshipWeightProperty: 'weight' })
YIELD nodeId, score
RETURN gds.util.asNode(nodeId).nazev AS skola,
       gds.util.asNode(nodeId).kraj_nazev AS kraj,
       round(score, 2) AS pr_pull
ORDER BY pr_pull DESC LIMIT 10;

// 3. Detekce funkčních spádových trhů algoritmem Leiden na Vrstvě 1
MATCH (s:Skola)-[r:PRELIV_PREFERENCE {rok: 2026, kolo: 1}]->(t:Skola)
WITH gds.graph.project('g_pref_2026_undir', s, t, {
  relationshipProperties: { weight: r.weight }
}) AS g
CALL gds.leiden.stream('g_pref_2026_undir', {
  relationshipWeightProperty: 'weight', randomSeed: 42
}) YIELD nodeId, communityId
RETURN communityId, count(*) AS pocet_skol,
       collect(DISTINCT gds.util.asNode(nodeId).kraj_nazev)[0..3] AS kraje
ORDER BY pocet_skol DESC;

// 4. Top 10 mezikrajských koridorů s kvalitativním vážením JPZ
MATCH (a:Skola)-[r:PRELIV_REALIZOVANY {rok: 2026, kolo: 1}]->(b:Skola)
WHERE a.kraj_kod <> b.kraj_kod
RETURN a.kraj_nazev AS odkud, b.kraj_nazev AS kam,
       sum(r.weight) AS uchazeci,
       round(sum(r.avg_jpz * r.n_jpz) / sum(r.n_jpz), 1) AS prumerny_jpz
ORDER BY uchazeci DESC LIMIT 10;
```

---

## 7. Přehled otevřených exportů a interaktivní webové aplikace

Všechny tabulky, grafy, soubory pro datovou žurnalistiku a interaktivní webová aplikace vycházejí z jednotného datového zdroje (`scripts/02_build_graph_and_marts.py` → `scripts/03_generate_figures_and_exports.py`):

- **Gephi Lite (`.gexf`):** `exports/gephi_lite/skoly_preliv_2026.gexf` (1 042 škol, 3 666 hran Vrstvy 2 s váhou $w \ge 2$ včetně metrik `pr_pull`, `pr_sink`, `nsi_real`, `leiden_comm`, `da_zmena_2035_pct`) – lze okamžitě otevřít na `gephi.org/gephi-lite/`.
- **Datawrapper / Flourish (`.csv`, UTF-8-BOM):** 10 připravených datových sad v `exports/datawrapper_csv/` (`dw_kraje_14_bilance_a_strestest.csv`, `dw_top_koridory_kraje_2026.csv`, `dw_kkov_sankey_preliv_2026.csv`, `dw_archetypy_strestest_2026_2035.csv`, `dw_zrizovatele_asymetrie_2026_2035.csv`, `dw_csu_demografie_cr_2024_2040.csv`, `dw_csu_kohorty_11_13_15_2024_2040.csv`, `dw_gravitacni_excess_lift_2026.csv`, `dw_kraje_hierarchie_trophic_2026.csv`, `dw_obory_zajem_v_case_2024_2026.csv`).
- **Veřejná interaktivní webová aplikace (`https://patriktrejtnar.cz/asymetrie-strednich-skol`, zdrojový repozitář `https://github.com/blbin/asymetrie-strednich-skol`):** Vite + TypeScript + Sigma.js + Apache ECharts nad `exports/app_data.json` (5,38 MB), nabízející 8 modulů včetně průzkumníku 1 361 škol, rozpadu DA 2035/2040 po jednotlivých oborech, přepínače 3 vrstev přelivu a ročníků 2024–2026, porovnávače rivalů z Neo4j GDS, mapy ČR, přepínače tří věkových kohort ČSÚ (11, 13, 15 let), interaktivního What-if simulátoru (2035/2040, s oddělením proudů u smíšených gymnázií), krajského CSV exportu registru I&W, přímého stažení PDF studie, komplexního vícestránkového PDF/tiskového profilu školy a živého třísignálového semaforu I&W s ochranou změny portfolia (`|Δkapacita| ≥ 25 %`), malého vzorku (`wIn < 10`) a etickým prahem $n \ge 30$ (včetně sub-kohort $n_9 \ge 30$).

---

## 8. Rozšířené síťové a statistické analýzy (Fáze 3B)

### A) Dvouvrstvá hierarchie `:Skolobor` a interní retence portfolia (`u.redizo == v.redizo`)

V databázi Neo4j `asymetrie` bylo nad 1 361 školami vybudováno 5 734 uzlů `:Skolobor`, 20 uzlů `:OborKKOV` a 5 121 orientovaných hran `:PRELIV_SB_REALIZOVANY` (s příznakem `interni: true/false`). Napříč třemi prvními koly zůstává téměř pětina všech realizovaných kapacitních přelivů uvnitř téže školy mezi jejím preferovaným a záložním oborem: **4 706 z 25 279 (18,62 %)** v roce 2024, **5 066 z 25 167 (20,13 %)** v roce 2025 a **4 747 z 25 150 (18,87 %)** v roce 2026. U velkých polytechnických a odborných komplexů dosahuje interní retence 40–84 % (např. SŠ polytechnická Kyjov 84,2 %, ISŠ Cheb 81,4 %, SZdrŠ a SOŠ Česká Lípa 69,9 %, Střední škola, Charbulova, Brno `600013766` 47,8 % / 76 žáků, SOŠ Jarov Praha 38,6 % / 59 žáků, ŠKODA AUTO a.s., SOU strojírenské Mladá Boleslav 20,9 % / 43 žáků).

```cypher
// 5. Interní retence portfolia na úrovni :Skolobor v databázi asymetrie
MATCH (sb1:Skolobor)-[r:PRELIV_SB_REALIZOVANY {rok: 2026, kolo: 1, interni: true}]->(sb2:Skolobor)
MATCH (sb1)-[:PATRI_SKOLE]->(s:Skola)
RETURN s.nazev AS skola, s.obec AS obec, sum(r.weight) AS interni_preliv
ORDER BY interni_preliv DESC LIMIT 10;
```

### B) PSČ geokódování, PPML gravitační nulový model a OLS kontrola robustnosti

Všech 1 361 škol bylo geokódováno podle 5místného PSČ přes GeoNames CZ (`1 358` přímých shod přes 438 unikátních PSČ = **99,78 %**, 3 fallbacky na obecní centroid). Vážená průměrná PSČ vzdálenost realizovaného přelivu (Vrstva 2, $N = 10\,270$ meziškolních hran) činí **18,09 km**, vážený medián **9,16 km** (**20,07 %** realizovaných přelivů probíhá v tomtéž PSČ), podíl toků nad 25 km dosahuje **23,30 %** a medián mezikrajského přelivu **42,14 km**. Plnomaticový PPML model (*Santos Silva & Tenreyro, 2006*) nad všemi $N = 1\,039\,486$ aktivními páry (99,01 % nul) dosahuje $\text{pseudo-}R^2 = \mathrm{corr}(w_{uv}, \hat{\mu}_{uv})^2 = 0{,}1639$ ($\beta_0 = -7{,}0497$, $\beta_1 = +0{,}7371$, $\beta_2 = +0{,}7268$, $\beta_3 = -0{,}5867$, $HC0\ SE = 0{,}0128$, $p < 0{,}001$, $\beta_4 = +2{,}2613$). Robustnostní PPML specifikace s fixními efekty zdrojové a cílové školy (Origin–Destination FE) potvrzuje ještě výraznější útlum vzdáleností ($\beta_3^{\text{FE}} = -0{,}8007$, $\beta_4^{\text{FE}} = +2{,}5325$, $\text{pseudo-}R^2 = 0{,}2602$); srovnávací log-lineární OLS nad nenulovými hranami dává $R^2 = 0{,}1641$ ($\beta_3 = -0{,}1112$, $p = 9{,}14 \times 10^{-101}$).

| Poř. | Zdrojová škola → cílová škola | Kraje (Z → C) | Skutečný tok | Oček. PPML | Excess Lift | PSČ (km) | Prům. JPZ (b.) |
| ---: | :--- | :--- | ---: | ---: | ---: | ---: | ---: |
| 1 | Cyrilometodějské gymnázium, SPedŠ a MŠ Brno → Akademie ped., soc. a hot. - SOŠ (Kolín/Brno)* | Jihomoravský → Středočeský | 10 | 0,01 | 797,47× | 137,1 | 48,6 |
| 2 | Krkonošské gymnázium a SOŠ (Vrchlabí) → Gymn., SOŠ a SZdŠ (Jilemnice)† | Královéhradecký → Liberecký | 8 | 0,01 | 710,63× | 6,6 | 37,3 |
| 3 | VPŠ a SPŠ MV, Praha → Bezpečnostně právní akademie (M. Svatoňovice/Praha 9)* | Hl. m. Praha → Královéhradecký | 12 | 0,02 | 628,63× | 120,8 | 53,7 |
| 4 | Bezpečnostně právní akademie (M. Svatoňovice/Praha 9) → TRIVIS-SŠ veřejnoprávní a VOŠ* | Královéhradecký → Hl. m. Praha | 8 | 0,01 | 613,85× | 121,7 | 41,0 |
| 5 | VPŠ a SPŠ MV, Holešov → SOŠ ochrany osob a majetku | Zlínský → Moravskoslezský | 11 | 0,02 | 586,17× | 89,6 | 50,0 |
| 6 | SOŠ civilního letectví, Praha - Ruzyně → SŠ letecké a výpočetní techniky | Hl. m. Praha → Středočeský | 12 | 0,06 | 210,10× | 16,8 | 53,3 |
| 7 | Střední rybářská škola a VOŠ → SŠ rybářská a vodohospodářská | Jihočeský → Jihočeský | 8 | 0,04 | 187,96× | 47,9 | 27,0 |
| 8 | Gymnázium, Benešov → Gymnázium, Vlašim | Středočeský → Středočeský | 9 | 0,06 | 156,61× | 15,8 | 59,4 |
| 9 | SKOLAEUPRAHA → Obchodní akademie, Lysá nad Labem | Hl. m. Praha → Středočeský | 11 | 0,08 | 141,25× | 19,9 | 61,2 |
| 10 | SOŠ Josefa Sousedíka Vsetín → SOU Valašské Klobouky | Zlínský → Zlínský | 8 | 0,07 | 110,12× | 19,4 | 26,5 |

*Zdroj: `exports/tables/gravitacni_excess_lift_2026.csv`. Poznámka: `*` skryté odloučené pracoviště pod jedním `REDIZO` (výuka v jiném kraji než sídlo v rejstříku); `†` sousední města přes krajskou hranici (efekt krajové dummy $\beta_4$).*

### C) Globální směrová hierarchie: SpringRank a trofická koherence 14 krajů (`1 − F₀`)

Na celostátní úrovni vykazuje Vrstva 2 (realizovaný přeliv) trofickou inkoherenci $F_0 = 0{,}3469$ (koherence **$1 - F_0 = 0{,}6531$**) oproti Vrstvě 1 (deklarované preference: $F_0 = 0{,}8512$, koherence **$0{,}1488$**) — kapacitní filtr DiPSy tedy zvyšuje hierarchickou směrovost sítě **4,4×**. V žebříčku SpringRank na Vrstvě 2 vedou Gymnázium Jana Keplera Praha (`1,960`, trofická úroveň `4,64`), Gymnázium, Na Vítězné pláni, Praha (`600005143`; `1,826`, `4,51`), Církevní gymnázium německého řádu Olomouc (`1,660`, `4,25`), Gymnázium, Křenová, Brno (`600013464`; `1,659`, `4,30`) a Gymnázium Matyáše Lercha Brno (`1,629`, `4,28`). Nejvyšší trofickou koherenci napříč kraji mají Karlovarský (`0,728`), Královéhradecký (`0,696`), Hl. m. Praha (`0,691`, nejnižší reciprocita v ČR `10,16 %`) a Jihomoravský (`0,686`), nejnižší naopak Vysočina (`0,553`, reciprocita `25,49 %`), Liberecký (`0,585`) a Plzeňský (`0,588`; kompletní tabulka v `exports/tables/kraje_hierarchie_trophic_2026.csv`).

### D) Srovnání tří oddělených věkových kohort ČSÚ (11, 13 a 15 let), 2040 horizont, OOS backtest a 500× bootstrap 95% CI

| Vzdělávací proud (kohorta ČSÚ 130052-24) | ČSÚ 2026 | ČSÚ 2035 | ČSÚ 26→35 | ČSÚ 26→40 | DA celk. 2035 (95% CI) | DA P2+ 2035 | DA celk. 2040 (95% CI) | DA P2+ 2040 |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 8letá gymnázia (5. ročník, věk 11 let) | 116 263 | 92 688 | −20,28 % | −27,55 % | −2,55 % [−2,82; −2,33] | −15,96 % | −4,67 % [−5,03; −4,28] | −23,80 % |
| 6letá gymnázia (7. ročník, věk 13 let) | 115 525 | 116 431 | +0,78 % | −27,06 % | +0,08 % [−0,10; +0,24] | −0,19 % | −5,86 % [−6,42; −5,29] | −25,22 % |
| 4leté, 3leté a 2leté (9. ročník, věk 15 let) | 123 176 | 115 341 | −6,36 % | −30,85 % | −4,92 % | −20,04 % | −26,72 % | −75,89 % |

*Pozn.: 100× Monte Carlo DA simulace nad konkrétními školobory (`REDIZO × KKOV`, `rocnik == 9`) se semenným náhodným rozlomením shod JPZ (20 replikací na bázi 2026). Kalibrace 1. kola 2026 vykazuje `117 006` simulovaných oproti `117 014` skutečně přijatým (`−0,01 %`), s Pearsonovou korelací `r = 0,9989` (`MAE = 1,84`, `MedAE = 0,55`, $n = 1\,279$) na úrovni škol a `r = 0,9962` (`MAE = 0,69`, `MedAE = 0,00`, $n = 5\,168$) na úrovni školoborů. Přísný out-of-sample backtest `2025 → 2026` (50 replikací z dat 128 545 uchazečů 2025) predikuje `115 314` přijatých oproti `117 014` reálně přijatým v roce 2026 (`−1,45 %`) se školní korelací `r = 0,9842` (`MAE = 8,55`, `MedAE = 4,08`, $n = 1\,299$) a školoborovou `r = 0,9544` (`MAE = 3,57`, `MedAE = 1,90`, $n = 5\,350$). Součet 14 krajů z projekce ČSÚ 130052-24 (2024) predikuje v roce 2040 hlubší pokles 15letých (−30,85 % na 85 177 osob) než tabulka DataStat `OBY02PROJ1A` (−23,14 % na 94 561 osob) v důsledku nižší aktualizované vstupní plodnosti. 500× neparametrický bootstrap potvrzuje úzké 95% intervaly spolehlivosti: průměrná asymetrie Vrstvy 2 $|A_{uv}| = 0{,}8651$ (`95% CI: 0,8529–0,8765`, $n = 2\,038$ párů) a rozdíl aktivně normalizovaného podílu P2+ mezi soukromými (30,07 % z 18 320) a veřejnými (22,75 % ze 107 599) školami $+7{,}31$ p. b. (`95% CI: +6,61 až +7,92` p. b. napříč všemi 125 919 přijatými). Etický práh vzorku ($n \ge 30$) splňuje 1 050 škol; 311 škol pod prahem (280 s 1–29 přijatými a 31 bez přijatých v 1. kole 2026) i sub-kohorty devátého ročníku $n_9 < 30$ jsou ve webové aplikaci explicitně označeny upozorněním.*
