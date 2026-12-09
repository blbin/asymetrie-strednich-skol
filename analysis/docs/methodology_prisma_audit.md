# Metodický audit a provenance rešerše (Terminus `ci-cermat-preliv`)

- **Kolekce:** `ci-cermat-preliv` (Terminus MCP + synchronizace se Zotero 10+ Local Write API v3, klíč kolekce `4D2LG2IY`)
- **Datum registrace protokolu:** 6. 12. 2026
- **Časové vymezení literatury:** 1962–2026 (empirická mikrodata DiPSy 2024–2026, historická řada CERMAT 2017–2023, demografické projekce ČSÚ 2024–2040/2080 pro věkové kohorty 11, 13 a 15 let)

## Klíčové zpravodajské otázky (KIQ)

1. **KIQ-1:** Jakou strukturu, pokrytí, datovou kvalitu, srovnání s resortními portály (ČŠI / *Vzdělávání v datech*) a metodická či právní omezení mají otevřená data CERMAT (2017–2026), ČSÚ DataStat a Rejstříku škol MŠMT pro účely CI?
2. **KIQ-2:** Jaká je celorepubliková topologie třívrstvé sítě přelivu uchazečů (deklarovaná hierarchie, realizovaný kapacitní přeliv včetně interní retence `:Skolobor`, konkurenční vysávání) a jak se liší objemová, gravitační a kvalitativní (JPZ) asymetrie mezi školami, obory KKOV a zřizovateli?
3. **KIQ-3:** Jaké skutečné konkurenční klastry, směrovou hierarchii (SpringRank, trofická koherence $1 - F_0$, HITS) a mezikrajské koridory odhalí Neo4j GDS a síťová analýza napříč všemi 14 kraji ČR a jak stabilní jsou v letech 2024–2026?
4. **KIQ-4:** Jakou nelineární strukturální zranitelnost jednotlivých typů škol, tří věkových kohort (11, 13 a 15 let), oborů a krajů odhalí propojení síťové závislosti na přelivu s krajskou demografickou projekcí ČSÚ (2026–2035/2040)?
5. **KIQ-5:** Jaké konkrétní indikátory včasného varování (I&W), etické prahy ($n \ge 30$) a strategická rozhodnutí ve čtyřfázovém CI cyklu (doplněném o akční podporu a I&W) z modelu plynou pro vedení středních škol, krajské zřizovatele a MŠMT?

## PRISMA přehled identifikace a screeningu zdrojů

| Fáze | Počet záznamů | Poznámka |
| :--- | ---: | :--- |
| Hrubé záznamy z vědeckých databází (`BASE`, `CORE v3`, `OpenAlex`, `ERIC`, `Semantic Scholar`, `Europe PMC`, `NUŠL/CZ grey`) | 674 | Vícezdrojová rešerše přes Terminus (vč. rozšíření o hierarchii orientovaných sítí a českou školu CI) |
| Deduplikované záznamy z databází | 601 | Odstraněno 73 duplicit |
| Unikátní vrácené vědecké záznamy k posouzení | 126 | Automaticky vyřazeno 0 retrahovaných prací (Retraction Watch 65 149 DOI) |
| Další zdroje (český web, úřední metodiky, ČŠI, MŠMT, ČSÚ, VŠE sborníky) | 64 | SearXNG `cs-CZ`, ČSÚ DataStat a publikace 130052-24, portál *Vzdělávání v datech* |
| Plné texty vyžádány k archivaci | 35 | Vč. OA PDF, arXiv preprintů, JATS XML a časově razítkovaných webových snapshotů |
| Plné texty nedostupné / blokované (paywall nebo CAPTCHA) | 11 | Vč. 2 vyřazených vadných zachycení (CAPTCHA na JISIB, binární PDF v Wayback HTML) |
| **Čisté ověřené zdroje v korpusu a Zoteru (`ci-cermat-preliv`)** | **27** | 100 % synchronizováno do Zotera (kolekce `4D2LG2IY`) s hashovanou integritou SHA-256 (vč. `herring1999kits`, `dishmanCompetitiveIntelligenceMultiphasic2008`, `silvaLogGravity2006`, `debacco2018springrank`, `mackay2020trophic`, `csi2024vzdelavanivdatech`, `msmt2023vzdelavanivdatech`, `vse2011systemovepristupy`) |

## Kontrola verzí a citační integrity

- **Verze rukopisů (`version_type`):** U preprintových záznamů (`submittedVersion`: `debacco2018springrank`, `roth2008deferred`, `blondel2008louvain`, `boccaletti2014multilayer`) nejsou v textu uváděna čísla stran preprintu jako stránkování časopisu. Bibliografická metadata položek `IS6VDJPG` (`Bartáková, Chvál, & Martinková, 2018`, *Pedagogika* *68*(1)), `BAXH52RD` (`Muller, 2004`), `ZF7PHRM6` (`Reinmoeller & Ansari, 2016`, *British Journal of Management* *27*(1)) a `LWTF2859` (`Santos Silva & Tenreyro, 2006`, *The Review of Economics and Statistics* *88*(4)) byla ověřena proti Crossrefu a titulním stranám PDF přímo v Zoteru.
- **Embedding model:** `Xenova/bge-m3` (`onnx/model_fp16.onnx`, max 768 tokenů)
- **Multilingvní reranker:** `onnx-community/bge-reranker-v2-m3-ONNX` (`onnx/model_fp16.onnx`, max 1024 tokenů)
- **Chunking:** cílově 340 tokenů (max 440, překryv 50 tokenů)
- **Kontrola retrakcí:** lokální Retraction Watch SQLite (65 149 DOI, aktualizováno 1. 12. 2026)
