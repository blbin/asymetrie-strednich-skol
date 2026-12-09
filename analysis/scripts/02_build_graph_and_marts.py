"""Phase 3: Staging ETL, 3-Layer Multiplex Graph in Neo4j + GDS 2026.10.2 + Demographic Stress-Test.

Strict data-engineering separation:
  data/raw/      -> immutable primary CERMAT (2017-2026) & CSU DataStat downloads
  data/staging/  -> cleaned Parquet/CSV staging tables
  Neo4j (`asymetrie` DB, `NEO4J_DB`) -> full national 3-layer multiplex directed graph + GDS
  exports/tables/ & exports/summary_metrics.json -> verified analytical marts
"""

from __future__ import annotations

import csv
import io
import json
import math
import os
import re
import sys
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any

import networkx as nx
import numpy as np
import openpyxl
import pandas as pd
try:
    from neo4j import GraphDatabase
except ImportError:  # Allow offline --refresh-jpz-only when Neo4j driver is absent
    GraphDatabase = None  # type: ignore[assignment]
try:
    from scipy.stats import spearmanr
    from sklearn.metrics import adjusted_rand_score, normalized_mutual_info_score
except ImportError:
    spearmanr = None  # type: ignore[assignment]
    adjusted_rand_score = None  # type: ignore[assignment]
    normalized_mutual_info_score = None  # type: ignore[assignment]

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
STAGING_DIR = ROOT / "data" / "staging"
TABLES_DIR = ROOT / "exports" / "tables"
EXPORTS_DIR = ROOT / "exports"
for d in (STAGING_DIR, TABLES_DIR, EXPORTS_DIR):
    d.mkdir(parents=True, exist_ok=True)

NEO4J_URI = os.environ.get("NEO4J_URI", "neo4j://127.0.0.1:7687")
NEO4J_USER = os.environ.get("NEO4J_USER", "neo4j")
NEO4J_PASSWORD = os.environ.get("NEO4J_PASSWORD", "")
NEO4J_AUTH = (NEO4J_USER, NEO4J_PASSWORD)
NEO4J_DB = os.environ.get("NEO4J_DB", "asymetrie")

ZRIZOVATEL_MAP = {
    "1": "Stát (MŠMT)",
    "2": "Obec",
    "3": "Stát (jiný)",
    "5": "Soukromý",
    "6": "Církevní",
    "7": "Kraj",
}

ZRIZOVATEL_GROUP = {
    "1": "Veřejný",
    "2": "Veřejný",
    "3": "Veřejný",
    "7": "Veřejný",
    "5": "Soukromý",
    "6": "Církevní",
}

KRAJ_NAME_NORM = {
    "Hlavní město Praha": "CZ010",
    "Praha": "CZ010",
    "Středočeský kraj": "CZ020",
    "Středočeský": "CZ020",
    "Jihočeský kraj": "CZ031",
    "Jihočeský": "CZ031",
    "Plzeňský kraj": "CZ032",
    "Plzeňský": "CZ032",
    "Karlovarský kraj": "CZ041",
    "Karlovarský": "CZ041",
    "Ústecký kraj": "CZ042",
    "Ústecký": "CZ042",
    "Liberecký kraj": "CZ051",
    "Liberecký": "CZ051",
    "Královéhradecký kraj": "CZ052",
    "Královéhradecký": "CZ052",
    "Pardubický kraj": "CZ053",
    "Pardubický": "CZ053",
    "Kraj Vysočina": "CZ063",
    "Vysočina": "CZ063",
    "Jihomoravský kraj": "CZ064",
    "Jihomoravský": "CZ064",
    "Olomoucký kraj": "CZ071",
    "Olomoucký": "CZ071",
    "Zlínský kraj": "CZ072",
    "Zlínský": "CZ072",
    "Moravskoslezský kraj": "CZ080",
    "Moravskoslezský": "CZ080",
}

KRAJ_CANONICAL_NAME = {
    "CZ010": "Hl. m. Praha",
    "CZ020": "Středočeský",
    "CZ031": "Jihočeský",
    "CZ032": "Plzeňský",
    "CZ041": "Karlovarský",
    "CZ042": "Ústecký",
    "CZ051": "Liberecký",
    "CZ052": "Královéhradecký",
    "CZ053": "Pardubický",
    "CZ063": "Vysočina",
    "CZ064": "Jihomoravský",
    "CZ071": "Olomoucký",
    "CZ072": "Zlínský",
    "CZ080": "Moravskoslezský",
}


def clean_str(val: Any) -> str | None:
    if val is None:
        return None
    s = str(val).strip()
    if not s or s.upper() == "NULL" or s.lower() == "nan":
        return None
    return s


def clean_redizo(val: Any) -> str | None:
    s = clean_str(val)
    if s is None:
        return None
    if s.endswith(".0"):
        s = s[:-2]
    return s


def clean_float(val: Any) -> float | None:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        if math.isnan(val):
            return None
        return float(val)
    s = str(val).strip().replace(",", ".")
    if not s or s.upper() == "NULL":
        return None
    try:
        return float(s)
    except ValueError:
        return None


def to_jpz_points(val: Any) -> float | None:
    """Convert CERMAT raw percentage score (0-200 summed or 0-100 single test) to 0-100 / 0-50 points."""
    v = clean_float(val)
    return (v / 2.0) if v is not None else None


def classify_track(kkov: str | None) -> str:
    """Deterministic classification from KKOV code (handles 40-col files without rocnik)."""
    if not kkov:
        return "ostatni"
    k = kkov.strip().upper()
    if k.startswith("79-41-K/8") or k.startswith("79-43-K/8"):
        return "vicelete_8"
    if k.startswith("79-41-K/6") or k.startswith("79-42-K/6") or k.startswith("79-43-K/6"):
        return "vicelete_6"
    if "/4" in k and ("-K/" in k):
        return "gymnazium_4"
    if "-M/" in k:
        return "sos_maturitni"
    if "-L/0" in k:
        return "so_maturitni_L0"
    if "-L/5" in k:
        return "nastavba_L5"
    if "-H/" in k or "-E/" in k:
        return "ucebni_HE"
    if "-K/" in k:
        return "gymnazium_jine"
    return "ostatni"


def kkov_macro_group(kkov: str | None) -> str:
    """Readable Czech analytical macro-sector for KKOV codes."""
    if not kkov:
        return "Ostatní"
    k = kkov.strip().upper()
    pref = k[:2]
    if k.startswith("79-41-K/8") or k.startswith("79-41-K/6") or k.startswith("79-42-K/6"):
        return "Víceletá gymnázia"
    if pref == "79":
        return "Gymnázia (4letá)"
    if pref == "78":
        return "Lycea (78-42-M)"
    if pref == "18":
        return "Informatika a IT (18)"
    if pref == "63":
        return "Ekonomika a administrativa (63)"
    if pref == "26":
        return "Elektrotechnika (26)"
    if pref in ("23", "21", "24", "28", "31", "33", "34", "37", "39"):
        if "-H/" in k or "-E/" in k:
            return "Učební obory technické (H/E)"
        return "Strojírenství a technika"
    if pref == "36":
        if "-H/" in k or "-E/" in k:
            return "Učební obory technické (H/E)"
        return "Stavebnictví a geodézie (36)"
    if pref == "53":
        return "Zdravotnictví (53)"
    if pref == "68":
        return "Právo a veřejná správa (68)"
    if pref == "75":
        return "Pedagogika a sociální (75)"
    if pref == "65" or pref == "66" or pref == "64":
        if "-H/" in k or "-E/" in k:
            return "Učební obory služby (H/E)"
        return "Gastronomie, obchod a služby"
    if pref == "82":
        return "Umění a design (82)"
    if pref == "41" or pref == "43":
        if "-H/" in k or "-E/" in k:
            return "Učební obory zemědělství/lesn."
        return "Zemědělství a veterina (41/43)"
    if "-H/" in k or "-E/" in k:
        return "Učební obory ostatní (H/E)"
    if "-L/5" in k:
        return "Nástavbové studium (L/5)"
    return "Ostatní obory"


def strip_house_no(ulice: str) -> str:
    """Strip trailing house/orientational number for compact, unambiguous school labels."""
    s = re.sub(r"\s+(?:č\.?\s*[pe]\.?\s*)?\d+[a-zA-Z]?(?:/\d+[a-zA-Z]?)?$", "", ulice.strip()).strip(" ,")
    return s if s else ulice.strip()


def disambiguate_school_names(df_meta: pd.DataFrame) -> pd.DataFrame:
    """Resolve duplicate CERMAT school names deterministically using ULICE/OBEC without mutating nazev_skoly_raw."""
    out = df_meta.copy()
    out["nazev_skoly_raw"] = out["nazev_skoly"].astype(str).str.strip()
    out["ulice"] = out["ulice"].fillna("").astype(str).str.strip()
    out["obec"] = out["obec"].fillna("").astype(str).str.strip()
    ulice_short = out["ulice"].map(strip_house_no)

    dup_no = out.duplicated(subset=["nazev_skoly_raw", "obec"], keep=False)
    dup_n = out.duplicated(subset=["nazev_skoly_raw"], keep=False)

    display_names = []
    for raw_name, obec, us, is_dno, is_dn in zip(out["nazev_skoly_raw"], out["obec"], ulice_short, dup_no, dup_n):
        if is_dno and us:
            display_names.append(f"{raw_name}, {us}")
        elif is_dn:
            if obec and obec.lower() in raw_name.lower() and us:
                display_names.append(f"{raw_name}, {us}")
            elif obec:
                display_names.append(f"{raw_name}, {obec}")
            elif us:
                display_names.append(f"{raw_name}, {us}")
            else:
                display_names.append(raw_name)
        else:
            display_names.append(raw_name)

    out["nazev_skoly"] = display_names
    return out


def load_skolobory_master() -> tuple[pd.DataFrame, pd.DataFrame]:
    """Load and unify CERMAT skolobory_vysledky (2024-2026) and skolobory_kapacity into staging."""
    records = []
    for yr in (2024, 2025, 2026):
        fn = RAW_DIR / f"PZ{yr}_kolo1_skolobory_vysledky.xlsx"
        wb = openpyxl.load_workbook(fn, read_only=True, data_only=True)
        ws = wb[wb.sheetnames[0]]
        it = ws.iter_rows(values_only=True)
        hdr = [clean_str(x) or "" for x in next(it)]
        idx = {c: i for i, c in enumerate(hdr)}

        def get(row: tuple, *names: str) -> Any:
            for nm in names:
                if nm in idx and idx[nm] < len(row):
                    return row[idx[nm]]
            return None

        for row in it:
            redizo = clean_redizo(get(row, "REDIZO"))
            if not redizo:
                continue
            kkov = clean_str(get(row, "KKOV")) or ""
            kraj_kod = clean_str(get(row, "KRAJ")) or ""
            kraj_naz = KRAJ_CANONICAL_NAME.get(kraj_kod, clean_str(get(row, "KRAJ - NÁZEV")) or "")
            zriz_kod = clean_str(get(row, "ZŘIZOVATEL")) or ""
            if zriz_kod.endswith(".0"):
                zriz_kod = zriz_kod[:-2]
            records.append(
                {
                    "rok": yr,
                    "redizo": redizo,
                    "izo": clean_str(get(row, "IZO")) or "",
                    "nazev_skoly": clean_str(get(row, "NÁZEV ŠKOLY")) or "",
                    "ulice": clean_str(get(row, "ULICE")) or "",
                    "obec": clean_str(get(row, "OBEC")) or "",
                    "okres_kod": clean_str(get(row, "OKRES")) or "",
                    "okres_nazev": clean_str(get(row, "OKRES - NÁZEV")) or "",
                    "orp_nazev": clean_str(get(row, "ORP-NÁZEV", "ORP - NÁZEV")) or "",
                    "kraj_kod": kraj_kod,
                    "kraj_nazev": kraj_naz,
                    "zrizovatel_kod": zriz_kod,
                    "zrizovatel_nazev": ZRIZOVATEL_MAP.get(zriz_kod, clean_str(get(row, "ZŘIZOVATEL - NÁZEV")) or ""),
                    "zrizovatel_skupina": ZRIZOVATEL_GROUP.get(zriz_kod, "Ostatní"),
                    "rocnik": int(clean_float(get(row, "ROČNÍK")) or 9),
                    "maturitni": clean_str(get(row, "MATURITNÍ STATUS")) or "",
                    "typ_skoly": clean_str(get(row, "TYP ŠKOLY - NÁZEV")) or "",
                    "skupina_16": clean_str(get(row, "SKUPINA OBORŮ (16)")) or "",
                    "kkov": kkov,
                    "kkov_macro": kkov_macro_group(kkov),
                    "obor_nazev": clean_str(get(row, "OBOR - NÁZEV")) or "",
                    "forma": clean_str(get(row, "FORMA VZDĚLÁVÁNÍ")) or "",
                    "delka": clean_float(get(row, "DÉLKA STUDIA")) or 4.0,
                    "kapacita": int(clean_float(get(row, "KAPACITA")) or 0),
                    "prihlasky_celkem": int(clean_float(get(row, "PŘIHLÁŠKY CELKEM")) or 0),
                    "prijati": int(clean_float(get(row, "PŘIJATÍ")) or 0),
                    "prihl_p1": int(clean_float(get(row, "PŘIHLÁŠKY - PRIORITA 1")) or 0),
                    "prihl_p2": int(clean_float(get(row, "PŘIHLÁŠKY - PRIORITA 2")) or 0),
                    "prihl_p3": int(clean_float(get(row, "PŘIHLÁŠKY - PRIORITA 3")) or 0),
                    "prijati_p1": int(clean_float(get(row, "PŘIJATÍ - PRIORITA 1")) or 0),
                    "prijati_p2": int(clean_float(get(row, "PŘIJATÍ - PRIORITA 2")) or 0),
                    "prijati_p3": int(clean_float(get(row, "PŘIJATÍ - PRIORITA 3")) or 0),
                    "prijati_p4": int(clean_float(get(row, "PŘIJATÍ - PRIORITA 4")) or 0),
                    "prijati_p5": int(clean_float(get(row, "PŘIJATÍ - PRIORITA 5")) or 0),
                    "jpz_prumer_prijati": to_jpz_points(get(row, "ČJ+MA - % SKÓR - PRŮMĚR (PŘIJATI)")),
                    "jpz_min_prijati": to_jpz_points(get(row, "ČJ+MA - % SKÓR - MIN (PŘIJATI)")),
                    "jpz_cj_prijati": to_jpz_points(get(row, "ČJ - % SKÓR - PRŮMĚR (PŘIJATI)")),
                    "jpz_ma_prijati": to_jpz_points(get(row, "MA - % SKÓR - PRŮMĚR (PŘIJATI)")),
                    "neprijati_kapacita": int(clean_float(get(row, "NEPŘIJATI - NEDOSTATEČNÁ KAPACITA")) or 0),
                    "neprijati_vyssi_prio": int(clean_float(get(row, "NEPŘIJATI - PŘIJAT NA VYŠŠÍ PRIORITU")) or 0),
                    "neprijati_podminky": int(clean_float(get(row, "NEPŘIJATI - NESPLNĚNÍ PODMÍNEK")) or 0),
                }
            )
        wb.close()

    df_so = pd.DataFrame(records)

    # Also collect any school metadata appearing only in round 2 kapacity
    extra_schools: dict[str, dict[str, Any]] = {}
    for yr in (2026, 2025, 2024):
        for kolo in (1, 2):
            fn = RAW_DIR / f"PZ{yr}_kolo{kolo}_skolobory_kapacity.xlsx"
            if not fn.exists():
                continue
            wb = openpyxl.load_workbook(fn, read_only=True, data_only=True)
            ws = wb[wb.sheetnames[0]]
            it = ws.iter_rows(values_only=True)
            hdr = [clean_str(x) or "" for x in next(it)]
            idx = {c: i for i, c in enumerate(hdr)}
            for row in it:
                r_id = clean_redizo(row[idx["REDIZO"]]) if "REDIZO" in idx else None
                if not r_id or r_id in extra_schools:
                    continue
                kk = clean_str(row[idx["KRAJ"]]) if "KRAJ" in idx else ""
                zk = clean_str(row[idx["ZŘIZOVATEL"]]) if "ZŘIZOVATEL" in idx else ""
                if zk and zk.endswith(".0"):
                    zk = zk[:-2]
                extra_schools[r_id] = {
                    "redizo": r_id,
                    "nazev_skoly": clean_str(row[idx["NÁZEV ŠKOLY"]]) or "",
                    "ulice": clean_str(row[idx["ULICE"]]) or "" if "ULICE" in idx else "",
                    "obec": clean_str(row[idx["OBEC"]]) or "",
                    "okres_nazev": clean_str(row[idx["OKRES - NÁZEV"]]) or "",
                    "orp_nazev": clean_str(row[idx.get("ORP-NÁZEV", idx.get("ORP - NÁZEV", -1))]) if ("ORP-NÁZEV" in idx or "ORP - NÁZEV" in idx) else "",
                    "kraj_kod": kk or "",
                    "kraj_nazev": KRAJ_CANONICAL_NAME.get(kk or "", clean_str(row[idx["KRAJ - NÁZEV"]]) or ""),
                    "zrizovatel_kod": zk or "",
                    "zrizovatel_nazev": ZRIZOVATEL_MAP.get(zk or "", ""),
                    "zrizovatel_skupina": ZRIZOVATEL_GROUP.get(zk or "", "Ostatní"),
                }
            wb.close()

    # Build school-level master per year (focusing on 2026 for primary metadata, supplemented by 2025/2024)
    df_meta = pd.DataFrame(list(extra_schools.values()))
    # Resolve multi-campus REDIZOs (e.g. PORG 600006018 spanning Praha/Brno/Ostrava) to primary majority-admitted campus
    loc_rank = (
        df_so.groupby(["rok", "redizo", "kraj_kod", "kraj_nazev", "obec", "okres_nazev", "orp_nazev", "ulice"], as_index=False)[
            ["prijati", "kapacita"]
        ]
        .sum()
        .sort_values(["redizo", "rok", "prijati", "kapacita"], ascending=[True, False, False, False])
        .drop_duplicates("redizo")
    )
    loc_map = loc_rank.set_index("redizo")[["kraj_kod", "kraj_nazev", "obec", "okres_nazev", "orp_nazev", "ulice"]]
    for col in ["kraj_kod", "kraj_nazev", "obec", "okres_nazev", "orp_nazev", "ulice"]:
        mapped = df_meta["redizo"].map(loc_map[col])
        df_meta[col] = mapped.where(mapped.notna() & (mapped != ""), df_meta[col])
    df_meta = disambiguate_school_names(df_meta)

    name_map = df_meta.set_index("redizo")["nazev_skoly"]
    raw_name_map = df_meta.set_index("redizo")["nazev_skoly_raw"]
    df_so["nazev_skoly_raw"] = df_so["redizo"].map(raw_name_map).fillna(df_so["nazev_skoly"])
    df_so["nazev_skoly"] = df_so["redizo"].map(name_map).fillna(df_so["nazev_skoly"])
    df_so.to_parquet(STAGING_DIR / "staging_skolobory_2024_2026.parquet", index=False)
    # Dominant school type & macro sector from 2026 (fallback 2025/2024) by capacity
    dom = (
        df_so.sort_values("rok", ascending=False)
        .groupby(["redizo", "typ_skoly", "kkov_macro"], as_index=False)["kapacita"]
        .sum()
        .sort_values(["redizo", "kapacita"], ascending=[True, False])
        .drop_duplicates("redizo")
        .rename(columns={"typ_skoly": "dominantni_typ", "kkov_macro": "dominantni_obor"})[["redizo", "dominantni_typ", "dominantni_obor"]]
    )
    df_meta = df_meta.merge(dom, on="redizo", how="left")
    df_meta["dominantni_typ"] = df_meta["dominantni_typ"].fillna("Ostatní")
    df_meta["dominantni_obor"] = df_meta["dominantni_obor"].fillna("Ostatní")

    # School yearly aggregates (all + 9th-grade only)
    for yr in (2024, 2025, 2026):
        sub = df_so[df_so["rok"] == yr]
        agg = sub.groupby("redizo", as_index=False).agg(
            kapacita=("kapacita", "sum"),
            prihlasky=("prihlasky_celkem", "sum"),
            prihl_p1=("prihl_p1", "sum"),
            prijati=("prijati", "sum"),
            prijati_p1=("prijati_p1", "sum"),
            neprijati_kap=("neprijati_kapacita", "sum"),
            neprijati_vyssi=("neprijati_vyssi_prio", "sum"),
        )
        # Weighted avg JPZ of admitted
        sub_jpz = sub.dropna(subset=["jpz_prumer_prijati"])
        sub_jpz = sub_jpz[sub_jpz["prijati"] > 0]
        if not sub_jpz.empty:
            jpz_agg = sub_jpz.groupby("redizo").apply(
                lambda g: float(np.average(g["jpz_prumer_prijati"], weights=g["prijati"])),
                include_groups=False,
            ).rename(f"jpz_prijati_{yr}")
            agg = agg.merge(jpz_agg, on="redizo", how="left")
        else:
            agg[f"jpz_prijati_{yr}"] = np.nan
        agg = agg.rename(
            columns={
                "kapacita": f"kap_{yr}",
                "prihlasky": f"prihl_{yr}",
                "prihl_p1": f"prihl_p1_{yr}",
                "prijati": f"prijati_{yr}",
                "prijati_p1": f"prijati_p1_{yr}",
                "neprijati_kap": f"neprij_kap_{yr}",
                "neprijati_vyssi": f"neprij_vyssi_{yr}",
            }
        )
        df_meta = df_meta.merge(agg, on="redizo", how="left")

    df_meta.to_parquet(STAGING_DIR / "staging_skoly_master.parquet", index=False)
    print(f"[STAGING] Skolobory rows (2024-2026): {len(df_so):,} | Unique schools: {len(df_meta):,}")
    return df_so, df_meta


def load_csu_demographics() -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame]:
    """Parse CSU 14-region single-age projection (csu_13005224_data.zip), national 3-variant (OBY02PROJ1A), and CERMAT 2017-2023."""
    # 1. Full 14-region projection 2024-2040 for ages 11, 13, 15 from official CSU ZIP 130052-24
    reg_rows = []
    zp = RAW_DIR / "csu_13005224_data.zip"
    with zipfile.ZipFile(zp) as z:
        for entry in sorted(z.namelist()):
            if not entry.lower().endswith(".xlsx"):
                continue
            wb = openpyxl.load_workbook(io.BytesIO(z.read(entry)), read_only=True, data_only=True)
            sheet_name = wb.sheetnames[0]  # e.g. 'Tab. 1_CZ010'
            kraj_kod = sheet_name.split("_")[-1].strip()
            if kraj_kod not in KRAJ_CANONICAL_NAME:
                wb.close()
                continue
            ws = wb[sheet_name]
            it = ws.iter_rows(values_only=True)
            next(it)  # title row
            hdr = list(next(it))
            year_cols: dict[int, int] = {}
            for ci, h in enumerate(hdr):
                if h is None:
                    continue
                hs = str(h).replace("*", "").strip()
                if hs.isdigit():
                    yv = int(hs)
                    if 2024 <= yv <= 2040:
                        year_cols[yv] = ci
            for row in it:
                age_raw = row[0] if row else None
                if age_raw is None:
                    continue
                age_s = str(age_raw).strip()
                if age_s in ("11", "13", "15"):
                    age_int = int(age_s)
                    for yv, ci in year_cols.items():
                        val = clean_float(row[ci]) if ci < len(row) else None
                        if val is not None:
                            reg_rows.append(
                                {
                                    "kraj_kod": kraj_kod,
                                    "kraj_nazev": KRAJ_CANONICAL_NAME[kraj_kod],
                                    "rok": yv,
                                    "vek": age_int,
                                    "pocet": float(val),
                                }
                            )
            wb.close()
    df_reg_proj = pd.DataFrame(reg_rows)
    df_reg_15 = df_reg_proj[df_reg_proj["vek"] == 15].copy()
    base_2026 = df_reg_15[df_reg_15["rok"] == 2026].set_index("kraj_kod")["pocet"].to_dict()
    assert len(base_2026) == 14, f"Expected 14 regions in CSU projection, got {len(base_2026)}"
    df_reg_15["index_2026"] = df_reg_15.apply(lambda r: r["pocet"] / base_2026[r["kraj_kod"]], axis=1)
    df_reg_15.to_csv(STAGING_DIR / "staging_csu_kraje_vek15_2025_2040.csv", index=False, encoding="utf-8-sig")
    df_reg_proj.to_csv(STAGING_DIR / "staging_csu_kraje_veky_11_13_15_2024_2040.csv", index=False, encoding="utf-8-sig")

    # 2. National 3-variant projection (OBY02PROJ1A.json) for age 15 (2024-2040)
    jdata = json.loads((RAW_DIR / "csu_OBY02PROJ1A.json").read_text(encoding="utf-8"))
    dims = jdata["id"]
    sizes = jdata["size"]
    vals = jdata["value"]
    dim_meta = {d: jdata["dimension"][d]["category"] for d in dims}

    # Build index lookups
    nat_rows = []
    strides = []
    prod = 1
    for sz in reversed(sizes):
        strides.append(prod)
        prod *= sz
    strides.reverse()

    var_map = dim_meta["VARPROJ"]["index"]
    var_lbl = dim_meta["VARPROJ"]["label"]
    pohl_idx = dim_meta["POHL2"]["index"]["C"] if "C" in dim_meta["POHL2"]["index"] else list(dim_meta["POHL2"]["index"].values())[0]
    # Find 'Celkem' key in POHL2
    for k, lbl in dim_meta["POHL2"]["label"].items():
        if lbl == "Celkem":
            pohl_idx = dim_meta["POHL2"]["index"][k]
            break
    # Find '15' key in VEK1C
    vek15_idx = None
    for k, lbl in dim_meta["VEK1C"]["label"].items():
        if str(lbl).strip() == "15":
            vek15_idx = dim_meta["VEK1C"]["index"][k]
            break
    year_map = {str(lbl).strip(): dim_meta["CasRproj"]["index"][k] for k, lbl in dim_meta["CasRproj"]["label"].items()}

    for vk, vi in var_map.items():
        vlbl = var_lbl[vk]
        for yr in range(2024, 2041):
            yi = year_map.get(str(yr))
            if yi is None or vek15_idx is None:
                continue
            coords = {"VARPROJ": vi, "POHL2": pohl_idx, "VEK1C": vek15_idx, "IndicatorType": 0, "CasRproj": yi, "Uz0": 0}
            flat_idx = sum(coords[d] * strides[i] for i, d in enumerate(dims))
            val = vals[flat_idx] if isinstance(vals, list) else vals.get(str(flat_idx))
            if val is not None:
                nat_rows.append({"varianta": vlbl, "rok": yr, "vek": 15, "pocet": float(val)})
    df_nat_proj = pd.DataFrame(nat_rows)
    df_nat_proj.to_csv(STAGING_DIR / "staging_csu_cr_vek15_varianty_2024_2040.csv", index=False, encoding="utf-8-sig")

    # 3. Historical CERMAT JPZ 2017-2023 totals from JPZ2017..2023_skoly-skolobory_vysledky.xlsx
    hist_rows = []
    for yr in range(2017, 2024):
        fn = RAW_DIR / f"JPZ{yr}_skoly-skolobory_vysledky.xlsx"
        if not fn.exists():
            continue
        wb = openpyxl.load_workbook(fn, read_only=True, data_only=True)
        ws = wb[wb.sheetnames[0]]
        it = ws.iter_rows(values_only=True)
        next(it)  # title banner
        hdr = [clean_str(x) or "" for x in next(it)]
        # Find aggregate rows (GY8 CELKEM, GY6 CELKEM, GY4 CELKEM, SOŠ/MATURITNÍ CELKEM etc.)
        for row in it:
            c0 = clean_str(row[0]) or ""
            c1 = clean_str(row[1]) or ""
            if "CELKEM" in c0.upper():
                # Prihlaseni CJ is typically col 8
                prihl_cj = clean_float(row[8]) if len(row) > 8 else None
                konali_cj = clean_float(row[9]) if len(row) > 9 else None
                hist_rows.append(
                    {
                        "rok": yr,
                        "kategorie": c0,
                        "obor_skupina": c1,
                        "rocnik": clean_float(row[2]) if len(row) > 2 else None,
                        "prihlaseni_cj": int(prihl_cj) if prihl_cj else 0,
                        "konali_cj": int(konali_cj) if konali_cj else 0,
                    }
                )
        wb.close()
    df_hist = pd.DataFrame(hist_rows)
    df_hist.to_csv(STAGING_DIR / "staging_cermat_hist_2017_2023.csv", index=False, encoding="utf-8-sig")
    print(
        f"[CSU/HIST] Reg age-15 rows: {len(df_reg_15)} | Nat 3-var rows: {len(df_nat_proj)} | Hist 2017-2023 rows: {len(df_hist)}"
    )
    return df_reg_15, df_nat_proj, df_hist


def parse_all_applicants_and_edges(
    df_meta: pd.DataFrame,
) -> tuple[dict[str, Any], pd.DataFrame, pd.DataFrame, pd.DataFrame, list[dict[str, Any]]]:
    """Stream all 511,557 applicant records (2024-2026, Round 1 & 2) into 3-layer multiplex edges."""
    school_kraj = df_meta.set_index("redizo")["kraj_kod"].to_dict()
    school_zriz = df_meta.set_index("redizo")["zrizovatel_skupina"].to_dict()
    school_typ = df_meta.set_index("redizo")["dominantni_typ"].to_dict()

    # Edge accumulators keyed by (rok, kolo, layer, src, dst)
    # value: [count, sum_jpz, n_jpz, jpz_list_sample, sum_cj, sum_ma]
    school_edges: dict[tuple[int, int, str, str, str], list[Any]] = {}
    kraj_edges: dict[tuple[int, int, str, str, str], list[Any]] = {}
    kkov_edges: dict[tuple[int, int, str, str, str], list[Any]] = {}
    zriz_edges: dict[tuple[int, int, str, str, str], list[Any]] = {}
    school_internal_switch: dict[tuple[int, int, str], int] = defaultdict(int)

    # For 2026 Round 1 9th-grade exact DA counterfactual simulation: keep compact applicant tuples
    sim_2026_applicants: list[dict[str, Any]] = []

    round_stats: dict[str, dict[str, Any]] = {}

    def acc(store: dict, key: tuple, jpz: float | None, cj: float | None, ma: float | None) -> None:
        rec = store.get(key)
        if rec is None:
            rec = [0, 0.0, 0, [], 0.0, 0.0]
            store[key] = rec
        rec[0] += 1
        if jpz is not None:
            rec[1] += jpz
            rec[2] += 1
            if len(rec[3]) < 500:  # reservoir cap for fast median
                rec[3].append(jpz)
            if cj is not None and ma is not None:
                rec[4] += cj
                rec[5] += ma

    for yr in (2024, 2025, 2026):
        for kolo in (1, 2):
            fn = RAW_DIR / f"PZ{yr}_kolo{kolo}_uchazeci_prihlasky_vysledky.xlsx"
            wb = openpyxl.load_workbook(fn, read_only=True, data_only=True)
            ws = wb[wb.sheetnames[0]]
            it = ws.iter_rows(values_only=True)
            hdr = [clean_str(x) or "" for x in next(it)]
            idx = {c: i for i, c in enumerate(hdr)}

            n_app = 0
            n_admitted = 0
            n_adm_p1 = 0
            n_adm_p2plus = 0
            n_adm_cap_spill = 0
            n_unplaced = 0
            n_unplaced_cap = 0
            n_track = defaultdict(int)
            n_withdrawn_ss1 = 0
            n_self_loops_l1 = 0
            n_self_loops_l2 = 0

            for row in it:
                if row is None or all(v is None for v in row):
                    continue
                n_app += 1
                jpz = to_jpz_points(row[idx["c_m_procentni_skor"]]) if "c_m_procentni_skor" in idx else None
                jpz_cj = to_jpz_points(row[idx["c_procentni_skor"]]) if "c_procentni_skor" in idx else None
                jpz_ma = to_jpz_points(row[idx["m_procentni_skor"]]) if "m_procentni_skor" in idx else None
                slots = []
                for k in (1, 2, 3, 4, 5):
                    r_col = f"ss{k}_redizo"
                    if r_col not in idx:
                        continue
                    red = clean_redizo(row[idx[r_col]])
                    if not red:
                        continue
                    kkov = clean_str(row[idx[f"ss{k}_kkov"]]) or ""
                    zr_raw = clean_str(row[idx[f"ss{k}_zrizovatel"]]) or ""
                    if zr_raw.endswith(".0"):
                        zr_raw = zr_raw[:-2]
                    zr_grp = ZRIZOVATEL_GROUP.get(zr_raw, school_zriz.get(red, "Ostatní"))
                    prijat_raw = clean_float(row[idx[f"ss{k}_prijat"]])
                    prijat = int(prijat_raw) if prijat_raw is not None else 0
                    duvod = clean_str(row[idx[f"ss{k}_duvod_neprijeti"]]) or ""
                    kr = school_kraj.get(red, "UNK")
                    km = kkov_macro_group(kkov)
                    slots.append((k, red, kkov, km, kr, zr_grp, prijat, duvod))

                if not slots:
                    continue
                if slots[0][0] > 1:
                    n_withdrawn_ss1 += 1

                # Classify applicant track by highest valid priority
                trk = classify_track(slots[0][2])
                n_track[trk] += 1

                # Check admission status
                admitted_slot = next((s for s in slots if s[6] == 1), None)
                if admitted_slot is not None:
                    n_admitted += 1
                    if admitted_slot[0] == 1:
                        n_adm_p1 += 1
                    else:
                        n_adm_p2plus += 1
                else:
                    n_unplaced += 1
                    if any(s[7] == "pro_nedostacujici_kapacitu" for s in slots):
                        n_unplaced_cap += 1

                # Layer 1: Ex-ante Demand Hierarchy (all ordered priority pairs i < j)
                for a_i in range(len(slots)):
                    u = slots[a_i]
                    for b_i in range(a_i + 1, len(slots)):
                        v = slots[b_i]
                        if u[1] == v[1]:
                            n_self_loops_l1 += 1
                            school_internal_switch[(yr, kolo, u[1])] += 1
                        else:
                            acc(school_edges, (yr, kolo, "PRELIV_PREFERENCE", u[1], v[1]), jpz, jpz_cj, jpz_ma)
                        if u[4] != "UNK" and v[4] != "UNK":
                            acc(kraj_edges, (yr, kolo, "PRELIV_PREFERENCE", u[4], v[4]), jpz, jpz_cj, jpz_ma)
                        acc(kkov_edges, (yr, kolo, "PRELIV_PREFERENCE", u[3], v[3]), jpz, jpz_cj, jpz_ma)
                        acc(zriz_edges, (yr, kolo, "PRELIV_PREFERENCE", u[5], v[5]), jpz, jpz_cj, jpz_ma)

                # Layer 2: Ex-post Realized Capacity Spillover
                # Highest-priority slot rejected strictly for capacity -> admitted lower-priority slot
                if admitted_slot is not None:
                    cap_rej_higher = [
                        s for s in slots if s[0] < admitted_slot[0] and s[7] == "pro_nedostacujici_kapacitu"
                    ]
                    if cap_rej_higher:
                        n_adm_cap_spill += 1
                        u = cap_rej_higher[0]  # highest-priority capacity-blocked choice (conservation = 1 per student)
                        v = admitted_slot
                        if u[1] == v[1]:
                            n_self_loops_l2 += 1
                        else:
                            acc(school_edges, (yr, kolo, "PRELIV_REALIZOVANY", u[1], v[1]), jpz, jpz_cj, jpz_ma)
                        if u[4] != "UNK" and v[4] != "UNK":
                            acc(kraj_edges, (yr, kolo, "PRELIV_REALIZOVANY", u[4], v[4]), jpz, jpz_cj, jpz_ma)
                        acc(kkov_edges, (yr, kolo, "PRELIV_REALIZOVANY", u[3], v[3]), jpz, jpz_cj, jpz_ma)
                        acc(zriz_edges, (yr, kolo, "PRELIV_REALIZOVANY", u[5], v[5]), jpz, jpz_cj, jpz_ma)

                # Layer 3: Crowding-out / Talent Capture
                # Admitted higher-priority slot u -> lower-priority slot v dropped due to 'prijat_na_vyssi_prioritu'
                if admitted_slot is not None:
                    u = admitted_slot
                    for v in slots:
                        if v[0] > u[0] and v[7] == "prijat_na_vyssi_prioritu":
                            if u[1] != v[1]:
                                acc(school_edges, (yr, kolo, "PRELIV_VYSAVANI", u[1], v[1]), jpz, jpz_cj, jpz_ma)
                            if u[4] != "UNK" and v[4] != "UNK":
                                acc(kraj_edges, (yr, kolo, "PRELIV_VYSAVANI", u[4], v[4]), jpz, jpz_cj, jpz_ma)
                            acc(kkov_edges, (yr, kolo, "PRELIV_VYSAVANI", u[3], v[3]), jpz, jpz_cj, jpz_ma)
                            acc(zriz_edges, (yr, kolo, "PRELIV_VYSAVANI", u[5], v[5]), jpz, jpz_cj, jpz_ma)

                # Store 2026 Round 1 9th-grade applicants for exact :Skolobor-level DA counterfactual stress-test
                if yr == 2026 and kolo == 1 and trk not in ("vicelete_8", "vicelete_6"):
                    # Keep only 9th-grade slots where student did NOT fail academic threshold (pro_nesplneni_podminek)
                    qual_sb_slots = [
                        f"{s[1]}|{s[2].strip()}"
                        for s in slots
                        if s[7] != "pro_nesplneni_podminek" and classify_track(s[2]) not in ("vicelete_8", "vicelete_6")
                    ]
                    if qual_sb_slots:
                        home_kraj = slots[0][4]
                        adm_sb = (
                            f"{admitted_slot[1]}|{admitted_slot[2].strip()}"
                            if admitted_slot and classify_track(admitted_slot[2]) not in ("vicelete_8", "vicelete_6")
                            else None
                        )
                        sim_2026_applicants.append(
                            {
                                "kraj": home_kraj,
                                "jpz": jpz if jpz is not None else 25.0,
                                "skolobory": qual_sb_slots,
                                "admitted_skolobor": adm_sb,
                                "admitted_school": admitted_slot[1] if adm_sb else None,
                                "admitted_prio": admitted_slot[0] if admitted_slot else 0,
                                "cap_spill": bool(
                                    admitted_slot
                                    and any(
                                        s[0] < admitted_slot[0] and s[7] == "pro_nedostacujici_kapacitu"
                                        for s in slots
                                    )
                                ),
                            }
                        )

            wb.close()
            key_r = f"{yr}_k{kolo}"
            round_stats[key_r] = {
                "rok": yr,
                "kolo": kolo,
                "applicants": n_app,
                "admitted": n_admitted,
                "admitted_p1": n_adm_p1,
                "admitted_p2plus": n_adm_p2plus,
                "admitted_capacity_spillover": n_adm_cap_spill,
                "unplaced": n_unplaced,
                "unplaced_due_to_capacity": n_unplaced_cap,
                "withdrawn_ss1": n_withdrawn_ss1,
                "self_loops_l1": n_self_loops_l1,
                "self_loops_l2": n_self_loops_l2,
                "tracks": dict(n_track),
            }
            print(
                f"[MICRO] {key_r}: n={n_app:,} | adm={n_admitted:,} (P1={n_adm_p1:,}, P2+={n_adm_p2plus:,}, cap_spill={n_adm_cap_spill:,}) | unplaced={n_unplaced:,}"
            )

    def to_edge_df(store: dict, src_col: str, dst_col: str) -> pd.DataFrame:
        rows = []
        for (yr, kolo, layer, src, dst), (cnt, sum_j, n_j, sample_j, sum_cj, sum_ma) in store.items():
            rows.append(
                {
                    "rok": yr,
                    "kolo": kolo,
                    "vrstva": layer,
                    src_col: src,
                    dst_col: dst,
                    "weight": cnt,
                    "n_jpz": n_j,
                    "avg_jpz": round(sum_j / n_j, 2) if n_j > 0 else np.nan,
                    "median_jpz": round(float(np.median(sample_j)), 2) if sample_j else np.nan,
                    "avg_cj": round(sum_cj / n_j, 2) if n_j > 0 else np.nan,
                    "avg_ma": round(sum_ma / n_j, 2) if n_j > 0 else np.nan,
                }
            )
        return pd.DataFrame(rows)

    df_se = to_edge_df(school_edges, "src_redizo", "dst_redizo")
    df_ke = to_edge_df(kraj_edges, "src_kraj", "dst_kraj")
    df_oe = to_edge_df(kkov_edges, "src_obor", "dst_obor")
    df_ze = to_edge_df(zriz_edges, "src_zriz", "dst_zriz")

    df_se.to_parquet(STAGING_DIR / "staging_edges_skoly.parquet", index=False)
    df_ke.to_csv(TABLES_DIR / "kraje_hrany_multiplex_2024_2026.csv", index=False, encoding="utf-8-sig")
    df_oe.to_csv(TABLES_DIR / "kkov_hrany_multiplex_2024_2026.csv", index=False, encoding="utf-8-sig")
    df_ze.to_csv(TABLES_DIR / "zrizovatele_hrany_multiplex_2024_2026.csv", index=False, encoding="utf-8-sig")
    (STAGING_DIR / "staging_round_stats.json").write_text(json.dumps(round_stats, ensure_ascii=False, indent=2), encoding="utf-8")
    (STAGING_DIR / "staging_sim_2026_applicants.json").write_text(json.dumps(sim_2026_applicants, ensure_ascii=False), encoding="utf-8")
    print(f"[EDGES] School edges: {len(df_se):,} | Kraj edges: {len(df_ke):,} | KKOV edges: {len(df_oe):,} | Zriz edges: {len(df_ze):,}")
    return round_stats, df_se, df_ke, df_oe, sim_2026_applicants


def run_neo4j_load_and_gds(
    df_meta: pd.DataFrame,
    df_se: pd.DataFrame,
    df_reg_15: pd.DataFrame,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Populate Neo4j (`asymetrie` / `NEO4J_DB`) database and run native GDS 2026.10.2 algorithms."""
    driver = GraphDatabase.driver(NEO4J_URI, auth=NEO4J_AUTH)
    gds_summary: dict[str, Any] = {}

    with driver.session(database=NEO4J_DB) as s:
        # Drop any leftover GDS projections
        existing_projs = [r["graphName"] for r in s.run("CALL gds.graph.list() YIELD graphName RETURN graphName")]
        for gp in existing_projs:
            s.run("CALL gds.graph.drop($g, false)", g=gp)

        # Clean target DB ONLY
        s.run("MATCH (n) DETACH DELETE n")

        # Constraints
        s.run("CREATE CONSTRAINT kraj_kod_uq IF NOT EXISTS FOR (k:Kraj) REQUIRE k.kod IS UNIQUE")
        s.run("CREATE CONSTRAINT skola_redizo_uq IF NOT EXISTS FOR (sc:Skola) REQUIRE sc.redizo IS UNIQUE")

        # Load :Kraj nodes with CSU 2026, 2030, 2035 age-15 cohorts
        kraj_piv = df_reg_15.pivot(index="kraj_kod", columns="rok", values="pocet")
        kraj_payload = []
        for kk, kn in KRAJ_CANONICAL_NAME.items():
            p26 = float(kraj_piv.loc[kk, 2026]) if kk in kraj_piv.index and 2026 in kraj_piv.columns else 0.0
            p30 = float(kraj_piv.loc[kk, 2030]) if kk in kraj_piv.index and 2030 in kraj_piv.columns else 0.0
            p35 = float(kraj_piv.loc[kk, 2035]) if kk in kraj_piv.index and 2035 in kraj_piv.columns else 0.0
            kraj_payload.append(
                {
                    "kod": kk,
                    "nazev": kn,
                    "pop15_2026": round(p26, 1),
                    "pop15_2030": round(p30, 1),
                    "pop15_2035": round(p35, 1),
                    "zmena_2026_2035_pct": round((p35 / p26 - 1.0) * 100.0, 2) if p26 > 0 else 0.0,
                }
            )
        s.run(
            """
            UNWIND $rows AS r
            MERGE (k:Kraj {kod: r.kod})
            SET k.nazev = r.nazev,
                k.pop15_2026 = r.pop15_2026,
                k.pop15_2030 = r.pop15_2030,
                k.pop15_2035 = r.pop15_2035,
                k.zmena_2026_2035_pct = r.zmena_2026_2035_pct
            """,
            rows=kraj_payload,
        )

        # Load :Skola nodes
        skola_rows = []
        for r in df_meta.itertuples(index=False):
            skola_rows.append(
                {
                    "redizo": str(r.redizo),
                    "nazev": str(r.nazev_skoly or ""),
                    "nazev_raw": str(getattr(r, "nazev_skoly_raw", r.nazev_skoly) or ""),
                    "ulice": str(getattr(r, "ulice", "") or ""),
                    "obec": str(r.obec or ""),
                    "okres": str(r.okres_nazev or ""),
                    "orp": str(r.orp_nazev or ""),
                    "kraj_kod": str(r.kraj_kod or ""),
                    "kraj_nazev": str(r.kraj_nazev or ""),
                    "zrizovatel": str(r.zrizovatel_nazev or ""),
                    "zrizovatel_skupina": str(r.zrizovatel_skupina or ""),
                    "dominantni_typ": str(r.dominantni_typ or ""),
                    "dominantni_obor": str(r.dominantni_obor or ""),
                    "kap_2026": int(r.kap_2026) if pd.notna(r.kap_2026) else 0,
                    "prihl_2026": int(r.prihl_2026) if pd.notna(r.prihl_2026) else 0,
                    "prihl_p1_2026": int(r.prihl_p1_2026) if pd.notna(r.prihl_p1_2026) else 0,
                    "prijati_2026": int(r.prijati_2026) if pd.notna(r.prijati_2026) else 0,
                    "prijati_p1_2026": int(r.prijati_p1_2026) if pd.notna(r.prijati_p1_2026) else 0,
                    "jpz_prijati_2026": round(float(r.jpz_prijati_2026), 2) if pd.notna(r.jpz_prijati_2026) else None,
                }
            )
        s.run(
            """
            UNWIND $rows AS r
            MERGE (sc:Skola {redizo: r.redizo})
            SET sc += r
            WITH sc, r
            MATCH (k:Kraj {kod: r.kraj_kod})
            MERGE (sc)-[:V_KRAJI]->(k)
            """,
            rows=skola_rows,
        )

        # Batch-load 3 multiplex edge layers for Round 1 (2024, 2025, 2026) + Round 2 (2026)
        se_load = df_se[(df_se["kolo"] == 1) | ((df_se["rok"] == 2026) & (df_se["kolo"] == 2))]
        for layer_name in ("PRELIV_PREFERENCE", "PRELIV_REALIZOVANY", "PRELIV_VYSAVANI"):
            sub = se_load[se_load["vrstva"] == layer_name]
            payload = [
                {
                    "src": str(x.src_redizo),
                    "dst": str(x.dst_redizo),
                    "rok": int(x.rok),
                    "kolo": int(x.kolo),
                    "weight": float(x.weight),
                    "avg_jpz": float(x.avg_jpz) if pd.notna(x.avg_jpz) else None,
                    "median_jpz": float(x.median_jpz) if pd.notna(x.median_jpz) else None,
                }
                for x in sub.itertuples(index=False)
            ]
            batch_sz = 5000
            for i in range(0, len(payload), batch_sz):
                batch = payload[i : i + batch_sz]
                s.run(
                    f"""
                    UNWIND $rows AS r
                    MATCH (u:Skola {{redizo: r.src}}), (v:Skola {{redizo: r.dst}})
                    CREATE (u)-[e:{layer_name} {{
                        rok: r.rok,
                        kolo: r.kolo,
                        weight: r.weight,
                        avg_jpz: r.avg_jpz,
                        median_jpz: r.median_jpz
                    }}]->(v)
                    """,
                    rows=batch,
                )
            print(f"[NEO4J] Loaded {len(payload):,} edges of :{layer_name}")

        # Run Native GDS 2026.10.2 Algorithms on 2026 Round 1 (plus 2024 & 2025 for stability!)
        gds_records: dict[str, dict[str, Any]] = defaultdict(dict)

        for yr in (2024, 2025, 2026):
            # 1. Layer 2 Realized Spillover (Directed NATURAL = Sink Gravity, REVERSE = Source Pull)
            g_real = f"real_{yr}"
            s.run(
                """
                MATCH (u:Skola)-[e:PRELIV_REALIZOVANY {rok: $yr, kolo: 1}]->(v:Skola)
                WITH gds.graph.project($gname, u, v, {
                    relationshipProperties: {weight: e.weight}
                }) AS g
                RETURN g.nodeCount AS nc, g.relationshipCount AS rc
                """,
                yr=yr,
                gname=g_real,
            ).single()

            # PageRank forward (Spillover Sink)
            for rec in s.run(
                """
                CALL gds.pageRank.stream($g, {relationshipWeightProperty: 'weight', maxIterations: 40, dampingFactor: 0.85})
                YIELD nodeId, score
                RETURN gds.util.asNode(nodeId).redizo AS redizo, score
                """,
                g=g_real,
            ):
                gds_records[rec["redizo"]][f"pr_sink_{yr}"] = round(float(rec["score"]), 5)

            # Betweenness on Layer 2 (2026 only for speed)
            if yr == 2026:
                for rec in s.run(
                    """
                    CALL gds.betweenness.stream($g)
                    YIELD nodeId, score
                    RETURN gds.util.asNode(nodeId).redizo AS redizo, score
                    """,
                    g=g_real,
                ):
                    gds_records[rec["redizo"]]["betweenness_real_2026"] = round(float(rec["score"]), 2)

                # WCC on Layer 2
                wcc_rows = list(
                    s.run(
                        """
                        CALL gds.wcc.stream($g)
                        YIELD nodeId, componentId
                        RETURN componentId, count(*) AS sz ORDER BY sz DESC
                        """,
                        g=g_real,
                    )
                )
                gds_summary["wcc_real_2026_components"] = len(wcc_rows)
                gds_summary["wcc_real_2026_largest"] = int(wcc_rows[0]["sz"]) if wcc_rows else 0

            s.run("CALL gds.graph.drop($g, false)", g=g_real)

            # 2. Layer 2 Reversed (Source Pull Prestige: how strongly rejections from u propagate)
            g_real_rev = f"real_rev_{yr}"
            s.run(
                """
                MATCH (u:Skola)-[e:PRELIV_REALIZOVANY {rok: $yr, kolo: 1}]->(v:Skola)
                WITH gds.graph.project($gname, v, u, {
                    relationshipProperties: {weight: e.weight}
                }) AS g
                RETURN g.nodeCount AS nc, g.relationshipCount AS rc
                """,
                yr=yr,
                gname=g_real_rev,
            ).single()
            for rec in s.run(
                """
                CALL gds.pageRank.stream($g, {relationshipWeightProperty: 'weight', maxIterations: 40, dampingFactor: 0.85})
                YIELD nodeId, score
                RETURN gds.util.asNode(nodeId).redizo AS redizo, score
                """,
                g=g_real_rev,
            ):
                gds_records[rec["redizo"]][f"pr_pull_{yr}"] = round(float(rec["score"]), 5)
            s.run("CALL gds.graph.drop($g, false)", g=g_real_rev)

            # 3. Layer 1 Preference Reversed (Perceived Demand Prestige) + Undirected Community Detection (Louvain & Leiden)
            g_pref_rev = f"pref_rev_{yr}"
            s.run(
                """
                MATCH (u:Skola)-[e:PRELIV_PREFERENCE {rok: $yr, kolo: 1}]->(v:Skola)
                WITH gds.graph.project($gname, v, u, {
                    relationshipProperties: {weight: e.weight}
                }) AS g
                RETURN g.nodeCount AS nc, g.relationshipCount AS rc
                """,
                yr=yr,
                gname=g_pref_rev,
            ).single()
            for rec in s.run(
                """
                CALL gds.pageRank.stream($g, {relationshipWeightProperty: 'weight', maxIterations: 40, dampingFactor: 0.85})
                YIELD nodeId, score
                RETURN gds.util.asNode(nodeId).redizo AS redizo, score
                """,
                g=g_pref_rev,
            ):
                gds_records[rec["redizo"]][f"pr_pref_{yr}"] = round(float(rec["score"]), 5)
            s.run("CALL gds.graph.drop($g, false)", g=g_pref_rev)

            # Undirected symmetrized preference graph for Louvain & Leiden
            g_comm = f"comm_pref_{yr}"
            s.run(
                """
                MATCH (u:Skola)-[e:PRELIV_PREFERENCE {rok: $yr, kolo: 1}]-(v:Skola)
                WHERE elementId(u) < elementId(v)
                WITH u, v, sum(e.weight) AS total_w
                WITH gds.graph.project($gname, u, v, {
                    relationshipProperties: {weight: total_w}
                }, {undirectedRelationshipTypes: ['*']}) AS g
                RETURN g.nodeCount AS nc, g.relationshipCount AS rc
                """,
                yr=yr,
                gname=g_comm,
            ).single()

            louv_stats = s.run(
                """
                CALL gds.louvain.stats($g, {relationshipWeightProperty: 'weight'})
                YIELD communityCount, modularity
                RETURN communityCount, modularity
                """,
                g=g_comm,
            ).single()
            gds_summary[f"louvain_pref_{yr}_count"] = int(louv_stats["communityCount"])
            gds_summary[f"louvain_pref_{yr}_modularity"] = round(float(louv_stats["modularity"]), 4)

            leid_stats = s.run(
                """
                CALL gds.leiden.stats($g, {relationshipWeightProperty: 'weight', randomSeed: 42})
                YIELD communityCount, modularity
                RETURN communityCount, modularity
                """,
                g=g_comm,
            ).single()
            gds_summary[f"leiden_pref_{yr}_count"] = int(leid_stats["communityCount"])
            gds_summary[f"leiden_pref_{yr}_modularity"] = round(float(leid_stats["modularity"]), 4)

            if yr == 2026:
                for rec in s.run(
                    """
                    CALL gds.louvain.stream($g, {relationshipWeightProperty: 'weight'})
                    YIELD nodeId, communityId
                    RETURN gds.util.asNode(nodeId).redizo AS redizo, communityId
                    """,
                    g=g_comm,
                ):
                    gds_records[rec["redizo"]]["louvain_comm_2026"] = int(rec["communityId"])

                for rec in s.run(
                    """
                    CALL gds.leiden.stream($g, {relationshipWeightProperty: 'weight', randomSeed: 42})
                    YIELD nodeId, communityId
                    RETURN gds.util.asNode(nodeId).redizo AS redizo, communityId
                    """,
                    g=g_comm,
                ):
                    gds_records[rec["redizo"]]["leiden_comm_2026"] = int(rec["communityId"])

                # Node Similarity on 2026 preference neighborhood (top 3 most similar competitors per school)
                sim_rows = list(
                    s.run(
                        """
                        CALL gds.nodeSimilarity.stream($g, {topK: 3, similarityCutoff: 0.15})
                        YIELD node1, node2, similarity
                        RETURN gds.util.asNode(node1).redizo AS src, gds.util.asNode(node2).redizo AS dst, similarity
                        """,
                        g=g_comm,
                    )
                )
                pd.DataFrame(
                    [{"src_redizo": r["src"], "dst_redizo": r["dst"], "jaccard_sim": round(float(r["similarity"]), 4)} for r in sim_rows]
                ).to_csv(TABLES_DIR / "gds_node_similarity_2026.csv", index=False, encoding="utf-8-sig")
                gds_summary["node_similarity_2026_pairs"] = len(sim_rows)

            s.run("CALL gds.graph.drop($g, false)", g=g_comm)

        # Persist 2026 GDS scores onto :Skola nodes in Neo4j
        persist_rows = [{"redizo": k, **v} for k, v in gds_records.items()]
        s.run(
            """
            UNWIND $rows AS r
            MATCH (sc:Skola {redizo: r.redizo})
            SET sc.pr_sink_2026 = r.pr_sink_2026,
                sc.pr_pull_2026 = r.pr_pull_2026,
                sc.pr_pref_2026 = r.pr_pref_2026,
                sc.betweenness_real_2026 = r.betweenness_real_2026,
                sc.louvain_comm_2026 = r.louvain_comm_2026,
                sc.leiden_comm_2026 = r.leiden_comm_2026
            """,
            rows=persist_rows,
        )

        # Record final Neo4j counts
        gds_summary["neo4j_skola_nodes"] = s.run("MATCH (n:Skola) RETURN count(n) AS c").single()["c"]
        gds_summary["neo4j_kraj_nodes"] = s.run("MATCH (n:Kraj) RETURN count(n) AS c").single()["c"]
        gds_summary["neo4j_total_edges"] = s.run("MATCH ()-[r]->() RETURN count(r) AS c").single()["c"]

    driver.close()
    df_gds = pd.DataFrame([{"redizo": k, **v} for k, v in gds_records.items()])
    print("[GDS] Summary:", json.dumps(gds_summary, ensure_ascii=False))
    return df_gds, gds_summary


def run_da_demographic_stresstest(
    sim_applicants: list[dict[str, Any]],
    df_so: pd.DataFrame,
    df_meta: pd.DataFrame,
    df_reg_15: pd.DataFrame,
    n_replications: int = 100,
) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Run Monte Carlo counterfactual Deferred Acceptance (Gale-Shapley) stress-test for 2026-2035.

    Executes exact student-proposing Deferred Acceptance at the :Skolobor (REDIZO|KKOV) level
    against strictly 9th-grade 2026 capacities (rocnik == 9, excluding 6- and 8-year gymnasia)
    and aggregates results back to :Skola (REDIZO) while also exporting per-skolobor projections.
    """
    obs_adm_sb: dict[str, int] = defaultdict(int)
    obs_adm_school: dict[str, int] = defaultdict(int)
    for app in sim_applicants:
        sb = app.get("admitted_skolobor")
        sc = app.get("admitted_school")
        if sb:
            obs_adm_sb[sb] += 1
        if sc:
            obs_adm_school[sc] += 1

    so26_9 = df_so[(df_so["rok"] == 2026) & (df_so["rocnik"] == 9)].copy()
    so26_9["sb_key"] = so26_9["redizo"].astype(str) + "|" + so26_9["kkov"].astype(str).str.strip()
    kap_sb_map = so26_9.groupby("sb_key")["kapacita"].sum().to_dict()

    eff_cap: dict[str, int] = {}
    for sb_key, obs_a in obs_adm_sb.items():
        k_val = int(kap_sb_map.get(sb_key, obs_a))
        eff_cap[sb_key] = max(k_val, obs_a, 1)
    for sb_key, k_val in kap_sb_map.items():
        if sb_key not in eff_cap and k_val > 0:
            eff_cap[sb_key] = int(k_val)

    # Group applicants by region
    by_kraj: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for app in sim_applicants:
        by_kraj[app["kraj"]].append(app)

    kraj_index = df_reg_15.set_index(["kraj_kod", "rok"])["index_2026"].to_dict()

    def run_single_da(
        pool: list[dict[str, Any]],
        tie_rng: np.random.Generator | None = None,
    ) -> dict[str, tuple[int, int, int]]:
        """Exact student-proposing Deferred Acceptance at :Skolobor level using JPZ score priority + random tie-breaking."""
        n = len(pool)
        scores = np.array([a["jpz"] for a in pool], dtype=np.float64)
        if tie_rng is not None and n > 0:
            scores = scores + tie_rng.uniform(0.0, 1e-6, size=n)
        next_ptr = [0] * n
        held: dict[str, list[tuple[float, int]]] = defaultdict(list)
        free = list(range(n))

        while free:
            new_free = []
            touched = set()
            for si in free:
                prefs = pool[si]["skolobory"]
                p = next_ptr[si]
                if p >= len(prefs):
                    continue
                sb = prefs[p]
                next_ptr[si] = p + 1
                held[sb].append((float(scores[si]), si))
                touched.add(sb)
            for sb in touched:
                cap = eff_cap.get(sb, 10)
                lst = held[sb]
                if len(lst) > cap:
                    lst.sort(key=lambda x: x[0], reverse=True)
                    rejected = lst[cap:]
                    held[sb] = lst[:cap]
                    for _, rej_si in rejected:
                        if next_ptr[rej_si] < len(pool[rej_si]["skolobory"]):
                            new_free.append(rej_si)
            free = new_free

        # Summarize per :Skolobor: (total_admitted, adm_from_p1, adm_from_p2plus)
        out: dict[str, tuple[int, int, int]] = {}
        for sb, lst in held.items():
            tot = len(lst)
            p1 = sum(1 for _, si in lst if next_ptr[si] == 1)
            out[sb] = (tot, p1, tot - p1)
        return out

    # Baseline 2026 DA run (gamma = 1.0, averaged over 20 seeded random tie-break runs for unbiased baseline)
    base_rng = np.random.default_rng(20260001)
    n_base_reps = 20
    base_accum_tot: dict[str, float] = defaultdict(float)
    base_accum_p1: dict[str, float] = defaultdict(float)
    base_accum_p2: dict[str, float] = defaultdict(float)
    for _ in range(n_base_reps):
        res_b = run_single_da(sim_applicants, tie_rng=base_rng)
        for sb, (tot, p1, p2) in res_b.items():
            base_accum_tot[sb] += tot / n_base_reps
            base_accum_p1[sb] += p1 / n_base_reps
            base_accum_p2[sb] += p2 / n_base_reps
    base_res_sb: dict[str, tuple[float, float, float]] = {
        sb: (base_accum_tot[sb], base_accum_p1[sb], base_accum_p2[sb])
        for sb in set(base_accum_tot.keys()) | set(eff_cap.keys())
        if base_accum_tot[sb] > 0
    }

    # In-sample 2026 calibration check against observed Round 1 9th-grade admissions
    all_sb_keys = sorted(set(obs_adm_sb.keys()) | set(base_res_sb.keys()))
    obs_sb_arr = np.array([obs_adm_sb.get(k, 0) for k in all_sb_keys], dtype=np.float64)
    sim_sb_arr = np.array([base_res_sb.get(k, (0.0, 0.0, 0.0))[0] for k in all_sb_keys], dtype=np.float64)

    sim_adm_school_2026: dict[str, float] = defaultdict(float)
    for sb, (tot, _, _) in base_res_sb.items():
        red = sb.split("|", 1)[0]
        sim_adm_school_2026[red] += tot
    all_schools = sorted(set(obs_adm_school.keys()) | set(sim_adm_school_2026.keys()))
    obs_sc_arr = np.array([obs_adm_school.get(s, 0) for s in all_schools], dtype=np.float64)
    sim_sc_arr = np.array([sim_adm_school_2026.get(s, 0.0) for s in all_schools], dtype=np.float64)

    obs_tot_adm = int(sum(obs_adm_school.values()))
    sim_tot_adm = int(round(sum(sim_adm_school_2026.values())))
    da_validation: dict[str, Any] = {
        "obs_total_admitted": obs_tot_adm,
        "sim_total_admitted": sim_tot_adm,
        "total_diff_pct": round((sum(sim_adm_school_2026.values()) / max(obs_tot_adm, 1) - 1.0) * 100.0, 2),
        "n_schools": len(all_schools),
        "school_pearson_r": round(float(np.corrcoef(obs_sc_arr, sim_sc_arr)[0, 1]), 4),
        "school_mae": round(float(np.mean(np.abs(sim_sc_arr - obs_sc_arr))), 2),
        "school_median_ae": round(float(np.median(np.abs(sim_sc_arr - obs_sc_arr))), 2),
        "n_skolobory": len(all_sb_keys),
        "skolobor_pearson_r": round(float(np.corrcoef(obs_sb_arr, sim_sb_arr)[0, 1]), 4),
        "skolobor_mae": round(float(np.mean(np.abs(sim_sb_arr - obs_sb_arr))), 2),
        "skolobor_median_ae": round(float(np.median(np.abs(sim_sb_arr - obs_sb_arr))), 2),
    }

    # Out-of-sample backtest: 2025 Round 1 9th-grade applicants scaled by 2025->2026 CSU cohort -> predict 2026
    fn25 = RAW_DIR / "PZ2025_kolo1_uchazeci_prihlasky_vysledky.xlsx"
    if fn25.exists():
        school_kraj_map = df_meta.set_index("redizo")["kraj_kod"].to_dict()
        pool_2025: list[dict[str, Any]] = []
        wb25 = openpyxl.load_workbook(fn25, read_only=True, data_only=True)
        ws25 = wb25[wb25.sheetnames[0]]
        it25 = ws25.iter_rows(values_only=True)
        hdr25 = [clean_str(x) or "" for x in next(it25)]
        idx25 = {c: i for i, c in enumerate(hdr25)}
        for row25 in it25:
            if row25 is None or all(v is None for v in row25):
                continue
            jpz25 = to_jpz_points(row25[idx25["c_m_procentni_skor"]]) if "c_m_procentni_skor" in idx25 else None
            slots25 = []
            for k in (1, 2, 3, 4, 5):
                red25 = clean_redizo(row25[idx25[f"ss{k}_redizo"]]) if f"ss{k}_redizo" in idx25 else None
                if not red25:
                    continue
                kkov25 = clean_str(row25[idx25[f"ss{k}_kkov"]]) or ""
                duv25 = clean_str(row25[idx25[f"ss{k}_duvod_neprijeti"]]) or ""
                slots25.append((k, red25, kkov25, school_kraj_map.get(red25, "UNK"), duv25))
            if not slots25:
                continue
            if classify_track(slots25[0][2]) in ("vicelete_8", "vicelete_6"):
                continue
            qual25 = [
                f"{s[1]}|{s[2].strip()}"
                for s in slots25
                if s[4] != "pro_nesplneni_podminek" and classify_track(s[2]) not in ("vicelete_8", "vicelete_6")
            ]
            if qual25:
                pool_2025.append(
                    {
                        "kraj": slots25[0][3],
                        "jpz": jpz25 if jpz25 is not None else 25.0,
                        "skolobory": qual25,
                    }
                )
        wb25.close()

        by_kraj_25: dict[str, list[dict[str, Any]]] = defaultdict(list)
        for app25 in pool_2025:
            by_kraj_25[app25["kraj"]].append(app25)
        reg_25_map = df_reg_15[df_reg_15["rok"] == 2025].set_index("kraj_kod")["pocet"].to_dict()
        reg_26_map = df_reg_15[df_reg_15["rok"] == 2026].set_index("kraj_kod")["pocet"].to_dict()
        oos_rng = np.random.default_rng(20252026)
        n_oos_reps = 50
        oos_sb_acc: dict[str, float] = defaultdict(float)
        for _ in range(n_oos_reps):
            sampled25: list[dict[str, Any]] = []
            for kr, apps in by_kraj_25.items():
                sc25_26 = float(reg_26_map.get(kr, 1.0) / max(reg_25_map.get(kr, 1.0), 1.0)) if kr in reg_25_map and kr in reg_26_map else 1.0
                target_n = max(1, int(round(len(apps) * sc25_26)))
                if target_n <= len(apps):
                    idxs = oos_rng.choice(len(apps), size=target_n, replace=False)
                else:
                    extra = oos_rng.choice(len(apps), size=target_n - len(apps), replace=True)
                    idxs = np.concatenate([np.arange(len(apps)), extra])
                for ii in idxs:
                    sampled25.append(apps[int(ii)])
            res_oos = run_single_da(sampled25, tie_rng=oos_rng)
            for sb, (tot, _, _) in res_oos.items():
                oos_sb_acc[sb] += tot / n_oos_reps

        oos_school_acc: dict[str, float] = defaultdict(float)
        for sb, val in oos_sb_acc.items():
            oos_school_acc[sb.split("|", 1)[0]] += val
        oos_all_sb = sorted(set(obs_adm_sb.keys()) | set(oos_sb_acc.keys()))
        oos_obs_sb_arr = np.array([obs_adm_sb.get(k, 0) for k in oos_all_sb], dtype=np.float64)
        oos_sim_sb_arr = np.array([oos_sb_acc.get(k, 0.0) for k in oos_all_sb], dtype=np.float64)
        oos_all_sc = sorted(set(obs_adm_school.keys()) | set(oos_school_acc.keys()))
        oos_obs_sc_arr = np.array([obs_adm_school.get(s, 0) for s in oos_all_sc], dtype=np.float64)
        oos_sim_sc_arr = np.array([oos_school_acc.get(s, 0.0) for s in oos_all_sc], dtype=np.float64)
        oos_tot = float(sum(oos_school_acc.values()))
        da_validation["oos_2025_to_2026"] = {
            "n_applicants_2025": len(pool_2025),
            "n_replications": n_oos_reps,
            "obs_total_admitted": obs_tot_adm,
            "sim_total_admitted": int(round(oos_tot)),
            "total_diff_pct": round((oos_tot / max(obs_tot_adm, 1) - 1.0) * 100.0, 2),
            "n_schools": len(oos_all_sc),
            "school_pearson_r": round(float(np.corrcoef(oos_obs_sc_arr, oos_sim_sc_arr)[0, 1]), 4),
            "school_mae": round(float(np.mean(np.abs(oos_sim_sc_arr - oos_obs_sc_arr))), 2),
            "school_median_ae": round(float(np.median(np.abs(oos_sim_sc_arr - oos_obs_sc_arr))), 2),
            "n_skolobory": len(oos_all_sb),
            "skolobor_pearson_r": round(float(np.corrcoef(oos_obs_sb_arr, oos_sim_sb_arr)[0, 1]), 4),
            "skolobor_mae": round(float(np.mean(np.abs(oos_sim_sb_arr - oos_obs_sb_arr))), 2),
            "skolobor_median_ae": round(float(np.median(np.abs(oos_sim_sb_arr - oos_obs_sb_arr))), 2),
        }

    (STAGING_DIR / "da_validation_2026.json").write_text(
        json.dumps(da_validation, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print(f"[STRESSTEST VALIDATION 2026] {json.dumps(da_validation, ensure_ascii=False)}")

    rng = np.random.default_rng(20260550)
    sb_year_rows = []
    horizon_years = list(range(2026, 2041))

    for yr in horizon_years:
        if yr == 2026:
            for sb, (tot, p1, p2) in base_res_sb.items():
                red, kkov = sb.split("|", 1)
                sb_year_rows.append(
                    {"sb_key": sb, "redizo": red, "kkov": kkov, "rok": yr, "sim_prijati": round(float(tot), 2), "sim_p1": round(float(p1), 2), "sim_p2plus": round(float(p2), 2)}
                )
            continue

        accum_tot: dict[str, float] = defaultdict(float)
        accum_p1: dict[str, float] = defaultdict(float)
        accum_p2: dict[str, float] = defaultdict(float)
        for _ in range(n_replications):
            sampled_pool: list[dict[str, Any]] = []
            for kr, apps in by_kraj.items():
                g = kraj_index.get((kr, yr), 1.0)
                target_n = max(1, int(round(len(apps) * g)))
                if target_n <= len(apps):
                    idxs = rng.choice(len(apps), size=target_n, replace=False)
                else:
                    # Region growing (e.g. Stredocesky in early years): keep all + sample extra
                    extra = rng.choice(len(apps), size=target_n - len(apps), replace=True)
                    idxs = np.concatenate([np.arange(len(apps)), extra])
                for ii in idxs:
                    sampled_pool.append(apps[int(ii)])
            res = run_single_da(sampled_pool, tie_rng=rng)
            for sb, (tot, p1, p2) in res.items():
                accum_tot[sb] += tot / n_replications
                accum_p1[sb] += p1 / n_replications
                accum_p2[sb] += p2 / n_replications

        for sb in base_res_sb:
            red, kkov = sb.split("|", 1)
            sb_year_rows.append(
                {
                    "sb_key": sb,
                    "redizo": red,
                    "kkov": kkov,
                    "rok": yr,
                    "sim_prijati": round(accum_tot[sb], 2),
                    "sim_p1": round(accum_p1[sb], 2),
                    "sim_p2plus": round(accum_p2[sb], 2),
                }
            )
        print(f"[STRESSTEST] :Skolobor DA Monte Carlo year {yr} done ({n_replications} runs)")

    df_sim_sb = pd.DataFrame(sb_year_rows)
    base_sb_map = df_sim_sb[df_sim_sb["rok"] == 2026].set_index("sb_key")["sim_prijati"].to_dict()
    df_sim_sb["pct_vs_2026"] = df_sim_sb.apply(
        lambda r: round((r["sim_prijati"] / base_sb_map[r["sb_key"]] - 1.0) * 100.0, 2) if base_sb_map.get(r["sb_key"], 0) > 0 else 0.0,
        axis=1,
    )
    df_sim_sb[df_sim_sb["rok"].isin([2026, 2030, 2035, 2040])][
        ["sb_key", "redizo", "kkov", "rok", "sim_prijati", "sim_p1", "sim_p2plus", "pct_vs_2026"]
    ].to_parquet(STAGING_DIR / "staging_da_stresstest_skolobor_2026_2035.parquet", index=False)

    # Aggregate back to :Skola (redizo)
    df_sim = (
        df_sim_sb.groupby(["redizo", "rok"], as_index=False)
        .agg(sim_prijati=("sim_prijati", "sum"), sim_p1=("sim_p1", "sum"), sim_p2plus=("sim_p2plus", "sum"))
    )
    df_sim["sim_prijati"] = df_sim["sim_prijati"].round(2)
    df_sim["sim_p1"] = df_sim["sim_p1"].round(2)
    df_sim["sim_p2plus"] = df_sim["sim_p2plus"].round(2)
    base_map = df_sim[df_sim["rok"] == 2026].set_index("redizo")["sim_prijati"].to_dict()
    df_sim["pct_vs_2026"] = df_sim.apply(
        lambda r: round((r["sim_prijati"] / base_map[r["redizo"]] - 1.0) * 100.0, 2) if base_map.get(r["redizo"], 0) > 0 else 0.0,
        axis=1,
    )
    df_sim = df_sim.merge(
        df_meta[["redizo", "kraj_kod", "kraj_nazev", "zrizovatel_skupina", "dominantni_typ", "dominantni_obor"]],
        on="redizo",
        how="left",
    )
    df_sim.to_parquet(STAGING_DIR / "staging_da_stresstest_2026_2035.parquet", index=False)

    # Regional comparison: Linear CSU decline vs DA Network-Amplified decline in 2030, 2035 & 2040
    reg_st = (
        df_sim[df_sim["rok"].isin([2026, 2030, 2035, 2040])]
        .groupby(["kraj_kod", "kraj_nazev", "rok"], as_index=False)
        .agg(sim_prijati=("sim_prijati", "sum"), sim_p1=("sim_p1", "sum"), sim_p2plus=("sim_p2plus", "sum"))
    )
    reg_st.to_csv(TABLES_DIR / "strestest_kraje_2026_2035.csv", index=False, encoding="utf-8-sig")
    return df_sim, reg_st


def compute_all_analytical_marts(
    df_so: pd.DataFrame,
    df_meta: pd.DataFrame,
    df_se: pd.DataFrame,
    df_ke: pd.DataFrame,
    df_oe: pd.DataFrame,
    df_gds: pd.DataFrame,
    df_sim: pd.DataFrame,
    df_reg_15: pd.DataFrame,
    df_nat_proj: pd.DataFrame,
    round_stats: dict[str, Any],
    gds_summary: dict[str, Any],
) -> None:
    """Compute final verified empirical tables, asymmetry indices, temporal stability, and JSON summary."""
    # 1. School-level 2026 Round 1 flow metrics across all 3 layers
    se26_r1 = df_se[(df_se["rok"] == 2026) & (df_se["kolo"] == 1)]

    def _weighted_edge_mean(g: pd.DataFrame, col: str) -> float:
        if col not in g.columns:
            return np.nan
        valid = g[g[col].notna()]
        if valid.empty or valid["weight"].sum() == 0:
            return np.nan
        return float(np.average(valid[col], weights=valid["weight"]))

    def node_flow_stats(sub: pd.DataFrame, prefix: str) -> pd.DataFrame:
        out_df = (
            sub.groupby("src_redizo")
            .apply(
                lambda g: pd.Series(
                    {
                        f"{prefix}_out": int(g["weight"].sum()),
                        f"{prefix}_out_deg": int(len(g)),
                        f"{prefix}_out_jpz": _weighted_edge_mean(g, "avg_jpz"),
                        **(
                            {
                                f"{prefix}_out_cj": _weighted_edge_mean(g, "avg_cj"),
                                f"{prefix}_out_ma": _weighted_edge_mean(g, "avg_ma"),
                            }
                            if prefix == "real"
                            else {}
                        ),
                    }
                ),
                include_groups=False,
            )
            .reset_index()
            .rename(columns={"src_redizo": "redizo"})
        )
        in_df = (
            sub.groupby("dst_redizo")
            .apply(
                lambda g: pd.Series(
                    {
                        f"{prefix}_in": int(g["weight"].sum()),
                        f"{prefix}_in_deg": int(len(g)),
                        f"{prefix}_in_jpz": _weighted_edge_mean(g, "avg_jpz"),
                        **(
                            {
                                f"{prefix}_in_cj": _weighted_edge_mean(g, "avg_cj"),
                                f"{prefix}_in_ma": _weighted_edge_mean(g, "avg_ma"),
                            }
                            if prefix == "real"
                            else {}
                        ),
                    }
                ),
                include_groups=False,
            )
            .reset_index()
            .rename(columns={"dst_redizo": "redizo"})
        )
        return out_df.merge(in_df, on="redizo", how="outer")

    f_pref = node_flow_stats(se26_r1[se26_r1["vrstva"] == "PRELIV_PREFERENCE"], "pref")
    f_real = node_flow_stats(se26_r1[se26_r1["vrstva"] == "PRELIV_REALIZOVANY"], "real")
    f_vys = node_flow_stats(se26_r1[se26_r1["vrstva"] == "PRELIV_VYSAVANI"], "vys")

    df_schools = df_meta.merge(f_pref, on="redizo", how="left").merge(f_real, on="redizo", how="left").merge(f_vys, on="redizo", how="left").merge(df_gds, on="redizo", how="left")

    for col in ("pref_out", "pref_in", "real_out", "real_in", "vys_out", "vys_in", "pref_out_deg", "pref_in_deg", "real_out_deg", "real_in_deg"):
        if col in df_schools.columns:
            df_schools[col] = df_schools[col].fillna(0).astype(int)

    # Net Spillover Index (NSI) on Layer 2 Realized Spillover: +1 = pure gravitational exporter, -1 = pure safety-net sink
    df_schools["nsi_real_2026"] = np.where(
        (df_schools["real_out"] + df_schools["real_in"]) > 0,
        (df_schools["real_out"] - df_schools["real_in"]) / (df_schools["real_out"] + df_schools["real_in"]),
        0.0,
    ).round(4)

    # Net Preference Hierarchy Index on Layer 1
    df_schools["nsi_pref_2026"] = np.where(
        (df_schools["pref_out"] + df_schools["pref_in"]) > 0,
        (df_schools["pref_out"] - df_schools["pref_in"]) / (df_schools["pref_out"] + df_schools["pref_in"]),
        0.0,
    ).round(4)

    # Spillover Dependency Ratio: % of admitted students coming from priority >= 2
    df_schools["spillover_dep_2026"] = np.where(
        df_schools["prijati_2026"].fillna(0) > 0,
        (df_schools["prijati_2026"] - df_schools["prijati_p1_2026"].fillna(0)) / df_schools["prijati_2026"],
        0.0,
    ).round(4)

    # Realized Capacity Spillover Inflow Share
    df_schools["real_in_share_2026"] = np.where(
        df_schools["prijati_2026"].fillna(0) > 0,
        df_schools["real_in"] / df_schools["prijati_2026"],
        0.0,
    ).round(4)

    # Attach 2026 9th-grade simulated base & 2030/2035/2040 DA Stress-Test deltas
    sim26 = df_sim[df_sim["rok"] == 2026][["redizo", "sim_prijati"]].rename(
        columns={"sim_prijati": "da_prijati_2026_sim"}
    )
    sim30 = df_sim[df_sim["rok"] == 2030][["redizo", "pct_vs_2026"]].rename(columns={"pct_vs_2026": "da_zmena_2030_pct"})
    sim35 = df_sim[df_sim["rok"] == 2035][["redizo", "sim_prijati", "sim_p1", "sim_p2plus", "pct_vs_2026"]].rename(
        columns={"sim_prijati": "sim_prijati_2035", "sim_p2plus": "sim_p2plus_2035", "pct_vs_2026": "da_zmena_2035_pct"}
    )
    sim40 = df_sim[df_sim["rok"] == 2040][["redizo", "sim_prijati", "sim_p2plus", "pct_vs_2026"]].rename(
        columns={"sim_prijati": "sim_prijati_2040", "sim_p2plus": "sim_p2plus_2040", "pct_vs_2026": "da_zmena_2040_pct"}
    )
    df_schools = (
        df_schools.merge(sim26, on="redizo", how="left")
        .merge(sim30, on="redizo", how="left")
        .merge(sim35, on="redizo", how="left")
        .merge(sim40, on="redizo", how="left")
    )

    # Regional linear demographic change 2026->2035 & 2026->2040
    reg_chg = df_reg_15[df_reg_15["rok"] == 2035].set_index("kraj_kod")["index_2026"].apply(lambda x: round((x - 1.0) * 100.0, 2)).to_dict()
    reg_chg_40 = df_reg_15[df_reg_15["rok"] == 2040].set_index("kraj_kod")["index_2026"].apply(lambda x: round((x - 1.0) * 100.0, 2)).to_dict()
    df_schools["kraj_demo_2035_pct"] = df_schools["kraj_kod"].map(reg_chg)
    df_schools["kraj_demo_2040_pct"] = df_schools["kraj_kod"].map(reg_chg_40)
    # Excess Network Amplification (how many percentage points WORSE than regional linear decline)
    df_schools["sitove_zesileni_2035_pb"] = (df_schools["da_zmena_2035_pct"] - df_schools["kraj_demo_2035_pct"]).round(2)

    # Empirical 4-quadrant school taxonomy (using median JPZ of realized spillover ~ 105-115; compute exact empirical median!)
    jpz_med_real = float(df_schools.loc[df_schools["real_in"] >= 5, "real_in_jpz"].median())
    def assign_archetype(r: pd.Series) -> str:
        tot_r = r["real_out"] + r["real_in"]
        if tot_r < 5 and r["spillover_dep_2026"] < 0.25:
            return "Stabilní lokální jádro"
        if r["nsi_real_2026"] >= 0.25:
            return "Gravitační tahoun"
        if r["nsi_real_2026"] <= -0.25:
            if pd.notna(r["real_in_jpz"]) and r["real_in_jpz"] >= jpz_med_real:
                return "Elitní sběrač přelivu"
            return "Záchranná síť"
        return "Smíšený / přestupní uzel"

    df_schools["archetyp_2026"] = df_schools.apply(assign_archetype, axis=1)
    df_schools.to_csv(TABLES_DIR / "skoly_kompletni_profil_2026.csv", index=False, encoding="utf-8-sig")
    df_schools.to_parquet(STAGING_DIR / "staging_skoly_enriched_2026.parquet", index=False)

    # 2. Pairwise Competitive Asymmetry Distribution across all 3 layers (2026 R1)
    asym_summary = {}
    for layer in ("PRELIV_PREFERENCE", "PRELIV_REALIZOVANY", "PRELIV_VYSAVANI"):
        sub = se26_r1[se26_r1["vrstva"] == layer]
        w_map = {(r.src_redizo, r.dst_redizo): int(r.weight) for r in sub.itertuples(index=False)}
        seen = set()
        abs_a = []
        one_way = 0
        tot_pairs = 0
        for (u, v), w_uv in w_map.items():
            pair = (u, v) if u < v else (v, u)
            if pair in seen:
                continue
            seen.add(pair)
            w_vu = w_map.get((v, u), 0)
            tot_w = w_uv + w_vu
            if tot_w < 3:  # filter single-applicant noise for pairwise asymmetry stats
                continue
            tot_pairs += 1
            a = abs(w_uv - w_vu) / tot_w
            abs_a.append(a)
            if w_vu == 0 or w_uv == 0:
                one_way += 1
        asym_summary[layer] = {
            "directed_edges_all": int(len(sub)),
            "total_flow_weight": int(sub["weight"].sum()),
            "pairs_weight_ge3": tot_pairs,
            "mean_abs_asymmetry": round(float(np.mean(abs_a)), 4) if abs_a else 0.0,
            "median_abs_asymmetry": round(float(np.median(abs_a)), 4) if abs_a else 0.0,
            "share_strictly_one_way_pct": round(100.0 * one_way / tot_pairs, 2) if tot_pairs else 0.0,
        }

    # 3. GDS Community Alignment vs Administrative Borders (Kraj) & Sector (Obor)
    valid_comm = df_schools.dropna(subset=["leiden_comm_2026", "louvain_comm_2026", "kraj_kod"])
    valid_comm = valid_comm[valid_comm["kraj_kod"] != ""]
    comm_alignment = {
        "n_schools_clustered": int(len(valid_comm)),
        "leiden_vs_kraj_nmi": round(float(normalized_mutual_info_score(valid_comm["kraj_kod"], valid_comm["leiden_comm_2026"])), 4),
        "leiden_vs_kraj_ari": round(float(adjusted_rand_score(valid_comm["kraj_kod"], valid_comm["leiden_comm_2026"])), 4),
        "louvain_vs_kraj_nmi": round(float(normalized_mutual_info_score(valid_comm["kraj_kod"], valid_comm["louvain_comm_2026"])), 4),
        "louvain_vs_kraj_ari": round(float(adjusted_rand_score(valid_comm["kraj_kod"], valid_comm["louvain_comm_2026"])), 4),
        "leiden_vs_obor_nmi": round(float(normalized_mutual_info_score(valid_comm["dominantni_obor"], valid_comm["leiden_comm_2026"])), 4),
    }

    # 4. Temporal Stability 2024 -> 2025 -> 2026 (Spearman rank correlations & edge Jaccard)
    stab = {}
    for metric in ("pr_pull", "pr_sink", "pr_pref"):
        c24_25 = df_schools[[f"{metric}_2024", f"{metric}_2025"]].dropna()
        c25_26 = df_schools[[f"{metric}_2025", f"{metric}_2026"]].dropna()
        c24_26 = df_schools[[f"{metric}_2024", f"{metric}_2026"]].dropna()
        stab[metric] = {
            "rho_2024_2025": round(float(spearmanr(c24_25.iloc[:, 0], c24_25.iloc[:, 1]).statistic), 4) if len(c24_25) > 5 else None,
            "rho_2025_2026": round(float(spearmanr(c25_26.iloc[:, 0], c25_26.iloc[:, 1]).statistic), 4) if len(c25_26) > 5 else None,
            "rho_2024_2026": round(float(spearmanr(c24_26.iloc[:, 0], c24_26.iloc[:, 1]).statistic), 4) if len(c24_26) > 5 else None,
        }
    # Edge Jaccard for significant edges (weight >= 5) on Layer 1 & Layer 2
    for layer in ("PRELIV_PREFERENCE", "PRELIV_REALIZOVANY"):
        sets = {}
        for yr in (2024, 2025, 2026):
            sub = df_se[(df_se["rok"] == yr) & (df_se["kolo"] == 1) & (df_se["vrstva"] == layer) & (df_se["weight"] >= 5)]
            sets[yr] = set(zip(sub["src_redizo"], sub["dst_redizo"]))
        j24_26 = len(sets[2024] & sets[2026]) / max(1, len(sets[2024] | sets[2026]))
        j25_26 = len(sets[2025] & sets[2026]) / max(1, len(sets[2025] | sets[2026]))
        stab[f"edge_jaccard_w5_{layer}"] = {"2024_2026": round(j24_26, 4), "2025_2026": round(j25_26, 4), "n_edges_2026": len(sets[2026])}

    # 5. Full 14-Region Summary Table (2026 R1 + inter-regional balance + CSU 2035 + DA 2035)
    ke26_l2 = df_ke[(df_ke["rok"] == 2026) & (df_ke["kolo"] == 1) & (df_ke["vrstva"] == "PRELIV_REALIZOVANY")]
    ke26_l1 = df_ke[(df_ke["rok"] == 2026) & (df_ke["kolo"] == 1) & (df_ke["vrstva"] == "PRELIV_PREFERENCE")]
    kraj_rows = []
    for kk, kn in KRAJ_CANONICAL_NAME.items():
        sc_k = df_schools[df_schools["kraj_kod"] == kk]
        # Cross-border Layer 2 spillover (src != dst)
        out_cb_l2 = int(ke26_l2[(ke26_l2["src_kraj"] == kk) & (ke26_l2["dst_kraj"] != kk)]["weight"].sum())
        in_cb_l2 = int(ke26_l2[(ke26_l2["dst_kraj"] == kk) & (ke26_l2["src_kraj"] != kk)]["weight"].sum())
        intra_l2 = int(ke26_l2[(ke26_l2["src_kraj"] == kk) & (ke26_l2["dst_kraj"] == kk)]["weight"].sum())
        out_cb_l1 = int(ke26_l1[(ke26_l1["src_kraj"] == kk) & (ke26_l1["dst_kraj"] != kk)]["weight"].sum())
        in_cb_l1 = int(ke26_l1[(ke26_l1["dst_kraj"] == kk) & (ke26_l1["src_kraj"] != kk)]["weight"].sum())
        intra_l1 = int(ke26_l1[(ke26_l1["src_kraj"] == kk) & (ke26_l1["dst_kraj"] == kk)]["weight"].sum())
        p26 = float(df_reg_15[(df_reg_15["kraj_kod"] == kk) & (df_reg_15["rok"] == 2026)]["pocet"].iloc[0])
        p30 = float(df_reg_15[(df_reg_15["kraj_kod"] == kk) & (df_reg_15["rok"] == 2030)]["pocet"].iloc[0])
        p35 = float(df_reg_15[(df_reg_15["kraj_kod"] == kk) & (df_reg_15["rok"] == 2035)]["pocet"].iloc[0])
        p40 = float(df_reg_15[(df_reg_15["kraj_kod"] == kk) & (df_reg_15["rok"] == 2040)]["pocet"].iloc[0])
        s26 = float(df_sim[(df_sim["kraj_kod"] == kk) & (df_sim["rok"] == 2026)]["sim_prijati"].sum())
        s35 = float(df_sim[(df_sim["kraj_kod"] == kk) & (df_sim["rok"] == 2035)]["sim_prijati"].sum())
        s40 = float(df_sim[(df_sim["kraj_kod"] == kk) & (df_sim["rok"] == 2040)]["sim_prijati"].sum())
        s26_p2 = float(df_sim[(df_sim["kraj_kod"] == kk) & (df_sim["rok"] == 2026)]["sim_p2plus"].sum())
        s35_p2 = float(df_sim[(df_sim["kraj_kod"] == kk) & (df_sim["rok"] == 2035)]["sim_p2plus"].sum())
        s40_p2 = float(df_sim[(df_sim["kraj_kod"] == kk) & (df_sim["rok"] == 2040)]["sim_p2plus"].sum())
        kraj_rows.append(
            {
                "kraj_kod": kk,
                "kraj_nazev": kn,
                "pocet_skol": int(len(sc_k)),
                "kapacita_2026": int(sc_k["kap_2026"].sum()),
                "prijati_2026": int(sc_k["prijati_2026"].sum()),
                "podil_prijatych_p2plus_pct": round(
                    100.0 * (sc_k["prijati_2026"].sum() - sc_k["prijati_p1_2026"].sum()) / max(1, sc_k["prijati_2026"].sum()), 2
                ),
                "l1_mezikrajsky_export": out_cb_l1,
                "l1_mezikrajsky_import": in_cb_l1,
                "l1_podil_mezikraj_pct": round(100.0 * (out_cb_l1 + in_cb_l1) / max(1, out_cb_l1 + in_cb_l1 + 2 * intra_l1), 2),
                "l2_mezikrajsky_export": out_cb_l2,
                "l2_mezikrajsky_import": in_cb_l2,
                "l2_cista_bilance": in_cb_l2 - out_cb_l2,
                "l2_vnitrokrajsky": intra_l2,
                "csu_vek15_2026": round(p26, 0),
                "csu_vek15_2030": round(p30, 0),
                "csu_vek15_2035": round(p35, 0),
                "csu_vek15_2040": round(p40, 0),
                "csu_zmena_2026_2035_pct": round((p35 / p26 - 1.0) * 100.0, 2),
                "csu_zmena_2026_2040_pct": round((p40 / p26 - 1.0) * 100.0, 2),
                "da_zmena_prijatych_2035_pct": round((s35 / s26 - 1.0) * 100.0, 2) if s26 > 0 else 0.0,
                "da_zmena_p2plus_2035_pct": round((s35_p2 / s26_p2 - 1.0) * 100.0, 2) if s26_p2 > 0 else 0.0,
                "da_zmena_prijatych_2040_pct": round((s40 / s26 - 1.0) * 100.0, 2) if s26 > 0 else 0.0,
                "da_zmena_p2plus_2040_pct": round((s40_p2 / s26_p2 - 1.0) * 100.0, 2) if s26_p2 > 0 else 0.0,
            }
        )
    df_kraje_summary = pd.DataFrame(kraj_rows).sort_values("l2_cista_bilance", ascending=False)
    df_kraje_summary.to_csv(TABLES_DIR / "kraje_14_souhrn_2026_2035.csv", index=False, encoding="utf-8-sig")

    # Compute exact active-normalized founder P2+ shares from 2026 R1 applicant microdata
    founder_micro_counts: dict[str, list[int]] = {"Veřejný": [0, 0], "Soukromý": [0, 0], "Církevní": [0, 0]}
    fn26_u = RAW_DIR / "PZ2026_kolo1_uchazeci_prihlasky_vysledky.xlsx"
    if fn26_u.exists():
        school_zg_map = df_meta.set_index("redizo")["zrizovatel_skupina"].to_dict()
        wb_u = openpyxl.load_workbook(fn26_u, read_only=True, data_only=True)
        ws_u = wb_u[wb_u.sheetnames[0]]
        it_u = ws_u.iter_rows(values_only=True)
        hdr_u = [clean_str(x) or "" for x in next(it_u)]
        idx_u = {c: i for i, c in enumerate(hdr_u)}
        for row_u in it_u:
            if row_u is None or all(v is None for v in row_u):
                continue
            active_slots = []
            for k in (1, 2, 3, 4, 5):
                rk = clean_redizo(row_u[idx_u[f"ss{k}_redizo"]])
                if not rk:
                    continue
                pr = int(clean_float(row_u[idx_u[f"ss{k}_prijat"]]) or 0)
                active_slots.append((rk, pr))
            adm_idx = next((i for i, (_, pr) in enumerate(active_slots) if pr == 1), None)
            if adm_idx is not None:
                zg_u = school_zg_map.get(active_slots[adm_idx][0], "Ostatní")
                if zg_u in founder_micro_counts:
                    founder_micro_counts[zg_u][0] += 1
                    if adm_idx >= 1:
                        founder_micro_counts[zg_u][1] += 1
        wb_u.close()

    # 6. Founder-type (Veřejný vs Soukromý vs Církevní) & Archetype stress-test comparison
    founder_st = (
        df_sim[df_sim["rok"].isin([2026, 2030, 2035, 2040])]
        .groupby(["zrizovatel_skupina", "rok"], as_index=False)
        .agg(sim_prijati=("sim_prijati", "sum"), sim_p1=("sim_p1", "sum"), sim_p2plus=("sim_p2plus", "sum"))
    )
    founder_piv = founder_st.pivot(index="zrizovatel_skupina", columns="rok", values=["sim_prijati", "sim_p2plus"])
    founder_rows = []
    for zg in ("Veřejný", "Soukromý", "Církevní"):
        sc_z = df_schools[df_schools["zrizovatel_skupina"] == zg]
        p26 = float(founder_piv.loc[zg, ("sim_prijati", 2026)]) if zg in founder_piv.index else 0
        p30 = float(founder_piv.loc[zg, ("sim_prijati", 2030)]) if zg in founder_piv.index else 0
        p35 = float(founder_piv.loc[zg, ("sim_prijati", 2035)]) if zg in founder_piv.index else 0
        p40 = float(founder_piv.loc[zg, ("sim_prijati", 2040)]) if zg in founder_piv.index else 0
        sp26 = float(founder_piv.loc[zg, ("sim_p2plus", 2026)]) if zg in founder_piv.index else 0
        sp35 = float(founder_piv.loc[zg, ("sim_p2plus", 2035)]) if zg in founder_piv.index else 0
        sp40 = float(founder_piv.loc[zg, ("sim_p2plus", 2040)]) if zg in founder_piv.index else 0
        mc_tot, mc_p2 = founder_micro_counts.get(zg, [0, 0])
        pri_val = mc_tot if mc_tot > 0 else int(sc_z["prijati_2026"].sum())
        p2_pct_val = (
            round(100.0 * mc_p2 / mc_tot, 2)
            if mc_tot > 0
            else round(100.0 * (sc_z["prijati_2026"].sum() - sc_z["prijati_p1_2026"].sum()) / max(1, sc_z["prijati_2026"].sum()), 2)
        )
        founder_rows.append(
            {
                "zrizovatel_skupina": zg,
                "pocet_skol": int(len(sc_z)),
                "kapacita_2026": int(sc_z["kap_2026"].sum()),
                "prijati_2026": pri_val,
                "podil_p2plus_2026_pct": p2_pct_val,
                "real_out_2026": int(sc_z["real_out"].sum()),
                "real_in_2026": int(sc_z["real_in"].sum()),
                "nsi_agregat": round(
                    (sc_z["real_out"].sum() - sc_z["real_in"].sum()) / max(1, sc_z["real_out"].sum() + sc_z["real_in"].sum()), 4
                ),
                "prumerny_jpz_prijati": round(float(sc_z["jpz_prijati_2026"].mean()), 2),
                "da_zmena_2030_pct": round((p30 / p26 - 1.0) * 100.0, 2) if p26 > 0 else 0.0,
                "da_zmena_2035_pct": round((p35 / p26 - 1.0) * 100.0, 2) if p26 > 0 else 0.0,
                "da_zmena_p2plus_2035_pct": round((sp35 / sp26 - 1.0) * 100.0, 2) if sp26 > 0 else 0.0,
                "da_zmena_2040_pct": round((p40 / p26 - 1.0) * 100.0, 2) if p26 > 0 else 0.0,
                "da_zmena_p2plus_2040_pct": round((sp40 / sp26 - 1.0) * 100.0, 2) if sp26 > 0 else 0.0,
            }
        )
    df_founder = pd.DataFrame(founder_rows)
    df_founder.to_csv(TABLES_DIR / "zrizovatele_souhrn_2026_2035.csv", index=False, encoding="utf-8-sig")

    # 7. Archetype Stress-Test Summary (PROVES the nonlinear spillover collapse!)
    arch_sim = df_sim.merge(df_schools[["redizo", "archetyp_2026", "spillover_dep_2026"]], on="redizo", how="left")
    arch_agg = (
        arch_sim[arch_sim["rok"].isin([2026, 2030, 2035, 2040])]
        .groupby(["archetyp_2026", "rok"], as_index=False)
        .agg(sim_prijati=("sim_prijati", "sum"), sim_p1=("sim_p1", "sum"), sim_p2plus=("sim_p2plus", "sum"))
    )
    arch_piv = arch_agg.pivot(index="archetyp_2026", columns="rok", values=["sim_prijati", "sim_p2plus"])
    arch_rows = []
    for arch in df_schools["archetyp_2026"].unique():
        sc_a = df_schools[df_schools["archetyp_2026"] == arch]
        p26 = float(arch_piv.loc[arch, ("sim_prijati", 2026)]) if arch in arch_piv.index else 0
        p30 = float(arch_piv.loc[arch, ("sim_prijati", 2030)]) if arch in arch_piv.index else 0
        p35 = float(arch_piv.loc[arch, ("sim_prijati", 2035)]) if arch in arch_piv.index else 0
        p40 = float(arch_piv.loc[arch, ("sim_prijati", 2040)]) if arch in arch_piv.index else 0
        sp26 = float(arch_piv.loc[arch, ("sim_p2plus", 2026)]) if arch in arch_piv.index else 0
        sp35 = float(arch_piv.loc[arch, ("sim_p2plus", 2035)]) if arch in arch_piv.index else 0
        sp40 = float(arch_piv.loc[arch, ("sim_p2plus", 2040)]) if arch in arch_piv.index else 0
        arch_rows.append(
            {
                "archetyp": arch,
                "pocet_skol": int(len(sc_a)),
                "prijati_2026_sim": round(p26, 1),
                "prum_zavislost_p2plus_pct": round(float(sc_a["spillover_dep_2026"].mean()) * 100.0, 2),
                "prum_real_in_jpz": round(float(sc_a["real_in_jpz"].mean()), 2) if sc_a["real_in_jpz"].notna().any() else None,
                "da_zmena_2030_pct": round((p30 / p26 - 1.0) * 100.0, 2) if p26 > 0 else 0.0,
                "da_zmena_2035_pct": round((p35 / p26 - 1.0) * 100.0, 2) if p26 > 0 else 0.0,
                "da_zmena_p2plus_2035_pct": round((sp35 / sp26 - 1.0) * 100.0, 2) if sp26 > 0 else 0.0,
                "da_zmena_2040_pct": round((p40 / p26 - 1.0) * 100.0, 2) if p26 > 0 else 0.0,
                "da_zmena_p2plus_2040_pct": round((sp40 / sp26 - 1.0) * 100.0, 2) if sp26 > 0 else 0.0,
            }
        )
    df_arch = pd.DataFrame(arch_rows).sort_values("da_zmena_2035_pct")
    df_arch.to_csv(TABLES_DIR / "archetypy_strestest_2026_2035.csv", index=False, encoding="utf-8-sig")

    # 8. KKOV Macro-Sector Summary Table (2026 + DA 2035 & 2040)
    oe26_l2 = df_oe[(df_oe["rok"] == 2026) & (df_oe["kolo"] == 1) & (df_oe["vrstva"] == "PRELIV_REALIZOVANY")]
    kkov_sim = df_sim[df_sim["rok"].isin([2026, 2035, 2040])].groupby(["dominantni_obor", "rok"], as_index=False)["sim_prijati"].sum().pivot(index="dominantni_obor", columns="rok", values="sim_prijati")
    kkov_rows = []
    for ob in sorted(set(oe26_l2["src_obor"]) | set(oe26_l2["dst_obor"])):
        out_all = int(oe26_l2[oe26_l2["src_obor"] == ob]["weight"].sum())
        in_all = int(oe26_l2[oe26_l2["dst_obor"] == ob]["weight"].sum())
        intra = int(oe26_l2[(oe26_l2["src_obor"] == ob) & (oe26_l2["dst_obor"] == ob)]["weight"].sum())
        out_cross = out_all - intra
        in_cross = in_all - intra
        in_sub = oe26_l2[(oe26_l2["dst_obor"] == ob) & (oe26_l2["avg_jpz"].notna())]
        avg_in_jpz = float(np.average(in_sub["avg_jpz"], weights=in_sub["weight"])) if not in_sub.empty else np.nan
        out_sub = oe26_l2[(oe26_l2["src_obor"] == ob) & (oe26_l2["avg_jpz"].notna())]
        avg_out_jpz = float(np.average(out_sub["avg_jpz"], weights=out_sub["weight"])) if not out_sub.empty else np.nan
        da35 = round((kkov_sim.loc[ob, 2035] / kkov_sim.loc[ob, 2026] - 1.0) * 100.0, 2) if (ob in kkov_sim.index and kkov_sim.loc[ob, 2026] > 0) else np.nan
        da40 = round((kkov_sim.loc[ob, 2040] / kkov_sim.loc[ob, 2026] - 1.0) * 100.0, 2) if (ob in kkov_sim.index and kkov_sim.loc[ob, 2026] > 0) else np.nan
        kkov_rows.append(
            {
                "obor_skupina": ob,
                "real_out_celkem": out_all,
                "real_in_celkem": in_all,
                "real_vnitroobor": intra,
                "real_out_meziobor": out_cross,
                "real_in_meziobor": in_cross,
                "cista_bilance_meziobor": in_cross - out_cross,
                "nsi_meziobor": round((out_cross - in_cross) / max(1, out_cross + in_cross), 4),
                "avg_jpz_out": round(avg_out_jpz, 2) if pd.notna(avg_out_jpz) else None,
                "avg_jpz_in": round(avg_in_jpz, 2) if pd.notna(avg_in_jpz) else None,
                "da_zmena_2035_pct": da35 if pd.notna(da35) else None,
                "da_zmena_2040_pct": da40 if pd.notna(da40) else None,
            }
        )
    df_kkov_summary = pd.DataFrame(kkov_rows).sort_values("cista_bilance_meziobor")
    df_kkov_summary.to_csv(TABLES_DIR / "kkov_souhrn_2026_2035.csv", index=False, encoding="utf-8-sig")

    # 9. Top cross-regional corridors & top cross-sector flows & top archetype schools
    top_corridors = (
        ke26_l2[ke26_l2["src_kraj"] != ke26_l2["dst_kraj"]]
        .sort_values("weight", ascending=False)
        .head(20)
        .assign(
            src_nazev=lambda d: d["src_kraj"].map(KRAJ_CANONICAL_NAME),
            dst_nazev=lambda d: d["dst_kraj"].map(KRAJ_CANONICAL_NAME),
        )
    )
    top_corridors.to_csv(TABLES_DIR / "top_mezikrajske_koridory_2026.csv", index=False, encoding="utf-8-sig")

    top_kkov_flows = oe26_l2[oe26_l2["src_obor"] != oe26_l2["dst_obor"]].sort_values("weight", ascending=False).head(25)
    top_kkov_flows.to_csv(TABLES_DIR / "top_mezioborove_prelivy_2026.csv", index=False, encoding="utf-8-sig")

    # National CSU 3-variant comparison 2026 vs 2035
    nat_piv = df_nat_proj[df_nat_proj["rok"].isin([2024, 2025, 2026, 2030, 2035, 2040])].pivot(index="varianta", columns="rok", values="pocet")
    nat_summary = {}
    for var in nat_piv.index:
        p26 = float(nat_piv.loc[var, 2026])
        p30 = float(nat_piv.loc[var, 2030])
        p35 = float(nat_piv.loc[var, 2035])
        p40 = float(nat_piv.loc[var, 2040])
        nat_summary[var] = {
            "2024": round(float(nat_piv.loc[var, 2024]), 0),
            "2026": round(p26, 0),
            "2030": round(p30, 0),
            "2035": round(p35, 0),
            "2040": round(p40, 0),
            "chg_2026_2035_pct": round((p35 / p26 - 1.0) * 100.0, 2),
            "chg_2026_2040_pct": round((p40 / p26 - 1.0) * 100.0, 2),
        }

    # National total cross-border share (2026 R1)
    l2_tot = int(ke26_l2["weight"].sum())
    l2_cross = int(ke26_l2[ke26_l2["src_kraj"] != ke26_l2["dst_kraj"]]["weight"].sum())
    l1_tot = int(ke26_l1["weight"].sum())
    l1_cross = int(ke26_l1[ke26_l1["src_kraj"] != ke26_l1["dst_kraj"]]["weight"].sum())

    # Assemble master verified JSON summary
    summary = {
        "round_stats": round_stats,
        "gds_summary": gds_summary,
        "pairwise_asymmetry_2026_r1": asym_summary,
        "community_alignment_2026": comm_alignment,
        "temporal_stability_2024_2026": stab,
        "cross_border_2026_r1": {
            "l1_total": l1_tot,
            "l1_cross_border": l1_cross,
            "l1_cross_border_pct": round(100.0 * l1_cross / max(1, l1_tot), 2),
            "l2_total": l2_tot,
            "l2_cross_border": l2_cross,
            "l2_cross_border_pct": round(100.0 * l2_cross / max(1, l2_tot), 2),
        },
        "median_real_in_jpz_threshold": round(jpz_med_real, 2),
        "csu_national_age15_variants": nat_summary,
        "founder_summary_2026_2035": founder_rows,
        "archetype_stresstest_2026_2035": arch_rows,
        "top_10_gravitational_pull_schools": df_schools.sort_values("pr_pull_2026", ascending=False)
        .head(10)[["redizo", "nazev_skoly", "kraj_nazev", "zrizovatel_skupina", "dominantni_obor", "real_out", "real_in", "nsi_real_2026", "pr_pull_2026", "jpz_prijati_2026", "da_zmena_2035_pct"]]
        .to_dict(orient="records"),
        "top_10_spillover_sink_schools": df_schools.sort_values("pr_sink_2026", ascending=False)
        .head(10)[["redizo", "nazev_skoly", "kraj_nazev", "zrizovatel_skupina", "dominantni_obor", "real_out", "real_in", "real_in_jpz", "spillover_dep_2026", "pr_sink_2026", "da_zmena_2035_pct"]]
        .to_dict(orient="records"),
        "top_10_bridge_schools": df_schools.sort_values("betweenness_real_2026", ascending=False)
        .head(10)[["redizo", "nazev_skoly", "kraj_nazev", "zrizovatel_skupina", "dominantni_obor", "betweenness_real_2026", "real_out", "real_in", "archetyp_2026"]]
        .to_dict(orient="records"),
        "top_10_elite_collectors": df_schools[df_schools["archetyp_2026"] == "Elitní sběrač přelivu"]
        .sort_values("real_in", ascending=False)
        .head(10)[["redizo", "nazev_skoly", "kraj_nazev", "zrizovatel_skupina", "dominantni_obor", "real_in", "real_in_jpz", "spillover_dep_2026", "da_zmena_2035_pct"]]
        .to_dict(orient="records"),
        "top_10_corridors_2026": top_corridors.head(10)[["src_nazev", "dst_nazev", "weight", "avg_jpz", "median_jpz"]].to_dict(orient="records"),
        "top_10_kkov_flows_2026": top_kkov_flows.head(10)[["src_obor", "dst_obor", "weight", "avg_jpz", "median_jpz"]].to_dict(orient="records"),
    }

    if (STAGING_DIR / "da_validation_2026.json").exists():
        summary["da_validation_2026"] = json.loads((STAGING_DIR / "da_validation_2026.json").read_text(encoding="utf-8"))
    if (EXPORTS_DIR / "summary_metrics.json").exists():
        _prev_sm = json.loads((EXPORTS_DIR / "summary_metrics.json").read_text(encoding="utf-8"))
        if "advanced_extensions" in _prev_sm:
            summary["advanced_extensions"] = _prev_sm["advanced_extensions"]
    (EXPORTS_DIR / "summary_metrics.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2, default=str), encoding="utf-8"
    )
    print("\n=== ANALYTICAL MARTS COMPLETE ===")
    print("Cross-border 2026 R1:", summary["cross_border_2026_r1"])
    print("Pairwise Asymmetry 2026 R1:", summary["pairwise_asymmetry_2026_r1"])
    print("Community Alignment:", summary["community_alignment_2026"])
    print("Temporal Stability:", summary["temporal_stability_2024_2026"])
    print("\nArchetype Stress-Test 2026 -> 2035:")
    print(df_arch.to_string(index=False))
    print("\nFounder Stress-Test 2026 -> 2035:")
    print(df_founder.to_string(index=False))
    print("\n14 Regions Summary:")
    print(df_kraje_summary[["kraj_nazev", "l2_cista_bilance", "csu_zmena_2026_2035_pct", "da_zmena_prijatych_2035_pct", "da_zmena_p2plus_2035_pct"]].to_string(index=False))


def update_neo4j_kraje_and_read_gds(df_reg_15: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Fast path when Neo4j graph + GDS are already loaded: update :Kraj CSU metrics & read GDS scores."""
    driver = GraphDatabase.driver(NEO4J_URI, auth=NEO4J_AUTH)
    kraj_piv = df_reg_15.pivot(index="kraj_kod", columns="rok", values="pocet")
    kraj_payload = []
    for kk, kn in KRAJ_CANONICAL_NAME.items():
        p26 = float(kraj_piv.loc[kk, 2026])
        p30 = float(kraj_piv.loc[kk, 2030])
        p35 = float(kraj_piv.loc[kk, 2035])
        kraj_payload.append(
            {
                "kod": kk,
                "nazev": kn,
                "pop15_2026": round(p26, 1),
                "pop15_2030": round(p30, 1),
                "pop15_2035": round(p35, 1),
                "zmena_2026_2035_pct": round((p35 / p26 - 1.0) * 100.0, 2),
            }
        )
    gds_records: dict[str, dict[str, Any]] = defaultdict(dict)
    gds_summary: dict[str, Any] = {}
    with driver.session(database=NEO4J_DB) as s:
        s.run(
            """
            UNWIND $rows AS r
            MERGE (k:Kraj {kod: r.kod})
            SET k.nazev = r.nazev,
                k.pop15_2026 = r.pop15_2026,
                k.pop15_2030 = r.pop15_2030,
                k.pop15_2035 = r.pop15_2035,
                k.zmena_2026_2035_pct = r.zmena_2026_2035_pct
            """,
            rows=kraj_payload,
        )
        # Re-read persisted 2026 GDS node properties + run quick 2024/2025/2026 PageRank/Leiden stats
        for yr in (2024, 2025, 2026):
            for gname, cyph_proj, prop_key in [
                (
                    f"real_{yr}",
                    "MATCH (u:Skola)-[e:PRELIV_REALIZOVANY {rok: $yr, kolo: 1}]->(v:Skola) WITH gds.graph.project($gname, u, v, {relationshipProperties: {weight: e.weight}}) AS g RETURN g.nodeCount",
                    f"pr_sink_{yr}",
                ),
                (
                    f"real_rev_{yr}",
                    "MATCH (u:Skola)-[e:PRELIV_REALIZOVANY {rok: $yr, kolo: 1}]->(v:Skola) WITH gds.graph.project($gname, v, u, {relationshipProperties: {weight: e.weight}}) AS g RETURN g.nodeCount",
                    f"pr_pull_{yr}",
                ),
                (
                    f"pref_rev_{yr}",
                    "MATCH (u:Skola)-[e:PRELIV_PREFERENCE {rok: $yr, kolo: 1}]->(v:Skola) WITH gds.graph.project($gname, v, u, {relationshipProperties: {weight: e.weight}}) AS g RETURN g.nodeCount",
                    f"pr_pref_{yr}",
                ),
            ]:
                s.run("CALL gds.graph.drop($g, false)", g=gname)
                s.run(cyph_proj, yr=yr, gname=gname).single()
                for rec in s.run(
                    "CALL gds.pageRank.stream($g, {relationshipWeightProperty: 'weight', maxIterations: 40, dampingFactor: 0.85}) YIELD nodeId, score RETURN gds.util.asNode(nodeId).redizo AS redizo, score",
                    g=gname,
                ):
                    gds_records[rec["redizo"]][prop_key] = round(float(rec["score"]), 5)
                if gname == "real_2026":
                    wcc_rows = list(s.run("CALL gds.wcc.stream($g) YIELD nodeId, componentId RETURN componentId, count(*) AS sz ORDER BY sz DESC", g=gname))
                    gds_summary["wcc_real_2026_components"] = len(wcc_rows)
                    gds_summary["wcc_real_2026_largest"] = int(wcc_rows[0]["sz"]) if wcc_rows else 0
                s.run("CALL gds.graph.drop($g, false)", g=gname)

            g_comm = f"comm_pref_{yr}"
            s.run("CALL gds.graph.drop($g, false)", g=g_comm)
            s.run(
                """
                MATCH (u:Skola)-[e:PRELIV_PREFERENCE {rok: $yr, kolo: 1}]-(v:Skola)
                WHERE elementId(u) < elementId(v)
                WITH u, v, sum(e.weight) AS total_w
                WITH gds.graph.project($gname, u, v, {relationshipProperties: {weight: total_w}}, {undirectedRelationshipTypes: ['*']}) AS g
                RETURN g.nodeCount
                """,
                yr=yr,
                gname=g_comm,
            ).single()
            ls = s.run("CALL gds.louvain.stats($g, {relationshipWeightProperty: 'weight'}) YIELD communityCount, modularity RETURN communityCount, modularity", g=g_comm).single()
            gds_summary[f"louvain_pref_{yr}_count"] = int(ls["communityCount"])
            gds_summary[f"louvain_pref_{yr}_modularity"] = round(float(ls["modularity"]), 4)
            le = s.run("CALL gds.leiden.stats($g, {relationshipWeightProperty: 'weight', randomSeed: 42}) YIELD communityCount, modularity RETURN communityCount, modularity", g=g_comm).single()
            gds_summary[f"leiden_pref_{yr}_count"] = int(le["communityCount"])
            gds_summary[f"leiden_pref_{yr}_modularity"] = round(float(le["modularity"]), 4)
            s.run("CALL gds.graph.drop($g, false)", g=g_comm)

        for rec in s.run(
            "MATCH (sc:Skola) RETURN sc.redizo AS redizo, sc.betweenness_real_2026 AS btw, sc.louvain_comm_2026 AS louv, sc.leiden_comm_2026 AS leid"
        ):
            r_id = rec["redizo"]
            if rec["btw"] is not None:
                gds_records[r_id]["betweenness_real_2026"] = float(rec["btw"])
            if rec["louv"] is not None:
                gds_records[r_id]["louvain_comm_2026"] = int(rec["louv"])
            if rec["leid"] is not None:
                gds_records[r_id]["leiden_comm_2026"] = int(rec["leid"])

        gds_summary["neo4j_skola_nodes"] = s.run("MATCH (n:Skola) RETURN count(n) AS c").single()["c"]
        gds_summary["neo4j_kraj_nodes"] = s.run("MATCH (n:Kraj) RETURN count(n) AS c").single()["c"]
        gds_summary["neo4j_total_edges"] = s.run("MATCH ()-[r]->() RETURN count(r) AS c").single()["c"]
        sim_csv = TABLES_DIR / "gds_node_similarity_2026.csv"
        if sim_csv.exists():
            gds_summary["node_similarity_2026_pairs"] = sum(1 for _ in sim_csv.open(encoding="utf-8-sig")) - 1

    driver.close()
    return pd.DataFrame([{"redizo": k, **v} for k, v in gds_records.items()]), gds_summary


def refresh_jpz_only() -> None:
    """Idempotently refresh all JPZ scores to 0-100 points and extract ČJ/MA breakdowns from raw CERMAT."""
    print("[MODE] Refreshing JPZ to 0-100 points + extracting ČJ/MA splits from data/raw/ ...")
    _, df_meta = load_skolobory_master()
    _, df_se, df_ke, df_oe, _ = parse_all_applicants_and_edges(df_meta)

    df_schools = pd.read_parquet(STAGING_DIR / "staging_skoly_enriched_2026.parquet")
    df_schools["redizo"] = df_schools["redizo"].astype(str)
    df_meta_idx = df_meta.copy()
    df_meta_idx["redizo"] = df_meta_idx["redizo"].astype(str)
    df_meta_idx = df_meta_idx.set_index("redizo")
    for yr in (2024, 2025, 2026):
        col = f"jpz_prijati_{yr}"
        if col in df_meta_idx.columns:
            df_schools[col] = df_schools["redizo"].map(df_meta_idx[col])

    se26_r1 = df_se[(df_se["rok"] == 2026) & (df_se["kolo"] == 1)]

    def _wmean(df_sub: pd.DataFrame, group_col: str, val_col: str) -> dict[str, float]:
        valid = df_sub[df_sub[val_col].notna() & (df_sub["weight"] > 0)].copy()
        if valid.empty:
            return {}
        valid["_num"] = valid[val_col] * valid["weight"]
        grp = valid.groupby(group_col)[["_num", "weight"]].sum()
        return (grp["_num"] / grp["weight"]).to_dict()

    for layer, prefix in (
        ("PRELIV_PREFERENCE", "pref"),
        ("PRELIV_REALIZOVANY", "real"),
        ("PRELIV_VYSAVANI", "vys"),
    ):
        sub = se26_r1[se26_r1["vrstva"] == layer]
        df_schools[f"{prefix}_out_jpz"] = df_schools["redizo"].map(_wmean(sub, "src_redizo", "avg_jpz"))
        df_schools[f"{prefix}_in_jpz"] = df_schools["redizo"].map(_wmean(sub, "dst_redizo", "avg_jpz"))
        if prefix == "real":
            df_schools["real_out_cj"] = df_schools["redizo"].map(_wmean(sub, "src_redizo", "avg_cj"))
            df_schools["real_out_ma"] = df_schools["redizo"].map(_wmean(sub, "src_redizo", "avg_ma"))
            df_schools["real_in_cj"] = df_schools["redizo"].map(_wmean(sub, "dst_redizo", "avg_cj"))
            df_schools["real_in_ma"] = df_schools["redizo"].map(_wmean(sub, "dst_redizo", "avg_ma"))

    jpz_med_real = float(df_schools.loc[df_schools["real_in"] >= 5, "real_in_jpz"].median())
    expected_arch = {
        "Gravitační tahoun": 278,
        "Elitní sběrač přelivu": 190,
        "Smíšený / přestupní uzel": 268,
        "Stabilní lokální jádro": 257,
        "Záchranná síť": 368,
    }
    actual_arch = df_schools["archetyp_2026"].value_counts().to_dict()
    assert actual_arch == expected_arch, f"Archetype count mismatch: {actual_arch} vs {expected_arch}"
    # Re-verify archetype assignment against new threshold
    reassigned = df_schools.apply(
        lambda r: (
            "Stabilní lokální jádro"
            if (r["real_out"] + r["real_in"] < 5 and r["spillover_dep_2026"] < 0.25)
            else "Gravitační tahoun"
            if r["nsi_real_2026"] >= 0.25
            else (
                ("Elitní sběrač přelivu" if pd.notna(r["real_in_jpz"]) and r["real_in_jpz"] >= jpz_med_real else "Záchranná síť")
                if r["nsi_real_2026"] <= -0.25
                else "Smíšený / přestupní uzel"
            )
        ),
        axis=1,
    )
    assert (reassigned == df_schools["archetyp_2026"]).all(), "Archetype reassignment drifted!"

    df_schools.to_csv(TABLES_DIR / "skoly_kompletni_profil_2026.csv", index=False, encoding="utf-8-sig")
    df_schools.to_parquet(STAGING_DIR / "staging_skoly_enriched_2026.parquet", index=False)

    # Refresh derived CSV tables strictly from fresh DataFrames
    df_arch = pd.read_csv(TABLES_DIR / "archetypy_strestest_2026_2035.csv")
    arch_jpz = {
        arch: (round(float(grp["real_in_jpz"].mean()), 2) if grp["real_in_jpz"].notna().any() else None)
        for arch, grp in df_schools.groupby("archetyp_2026")
    }
    df_arch["prum_real_in_jpz"] = df_arch["archetyp"].map(arch_jpz)
    df_arch.to_csv(TABLES_DIR / "archetypy_strestest_2026_2035.csv", index=False, encoding="utf-8-sig")

    df_founder = pd.read_csv(TABLES_DIR / "zrizovatele_souhrn_2026_2035.csv")
    fnd_jpz = {
        zg: round(float(grp["jpz_prijati_2026"].mean()), 2)
        for zg, grp in df_schools.groupby("zrizovatel_skupina")
    }
    df_founder["prumerny_jpz_prijati"] = df_founder["zrizovatel_skupina"].map(fnd_jpz)
    df_founder.to_csv(TABLES_DIR / "zrizovatele_souhrn_2026_2035.csv", index=False, encoding="utf-8-sig")

    oe26_l2 = df_oe[(df_oe["rok"] == 2026) & (df_oe["kolo"] == 1) & (df_oe["vrstva"] == "PRELIV_REALIZOVANY")]
    kkov_out_map = _wmean(oe26_l2, "src_obor", "avg_jpz")
    kkov_in_map = _wmean(oe26_l2, "dst_obor", "avg_jpz")
    df_kkov_s = pd.read_csv(TABLES_DIR / "kkov_souhrn_2026_2035.csv")
    df_kkov_s["avg_jpz_out"] = df_kkov_s["obor_skupina"].map(lambda ob: round(kkov_out_map[ob], 2) if ob in kkov_out_map else np.nan)
    df_kkov_s["avg_jpz_in"] = df_kkov_s["obor_skupina"].map(lambda ob: round(kkov_in_map[ob], 2) if ob in kkov_in_map else np.nan)
    df_kkov_s.to_csv(TABLES_DIR / "kkov_souhrn_2026_2035.csv", index=False, encoding="utf-8-sig")

    ke26_l2 = df_ke[(df_ke["rok"] == 2026) & (df_ke["kolo"] == 1) & (df_ke["vrstva"] == "PRELIV_REALIZOVANY")]
    top_corridors = (
        ke26_l2[ke26_l2["src_kraj"] != ke26_l2["dst_kraj"]]
        .sort_values("weight", ascending=False)
        .head(20)
        .assign(
            src_nazev=lambda d: d["src_kraj"].map(KRAJ_CANONICAL_NAME),
            dst_nazev=lambda d: d["dst_kraj"].map(KRAJ_CANONICAL_NAME),
        )
    )
    top_corridors.to_csv(TABLES_DIR / "top_mezikrajske_koridory_2026.csv", index=False, encoding="utf-8-sig")

    top_kkov_flows = oe26_l2[oe26_l2["src_obor"] != oe26_l2["dst_obor"]].sort_values("weight", ascending=False).head(25)
    top_kkov_flows.to_csv(TABLES_DIR / "top_mezioborove_prelivy_2026.csv", index=False, encoding="utf-8-sig")

    df_grav = pd.read_csv(TABLES_DIR / "gravitacni_excess_lift_2026.csv", dtype={"src_redizo": str, "dst_redizo": str})
    se_v2_26 = se26_r1[se26_r1["vrstva"] == "PRELIV_REALIZOVANY"][["src_redizo", "dst_redizo", "avg_jpz", "avg_cj", "avg_ma"]].copy()
    se_v2_26["src_redizo"] = se_v2_26["src_redizo"].astype(str)
    se_v2_26["dst_redizo"] = se_v2_26["dst_redizo"].astype(str)
    df_grav = df_grav.drop(columns=[c for c in ("avg_jpz", "avg_cj", "avg_ma") if c in df_grav.columns]).merge(
        se_v2_26, on=["src_redizo", "dst_redizo"], how="left"
    )
    df_grav.to_csv(TABLES_DIR / "gravitacni_excess_lift_2026.csv", index=False, encoding="utf-8-sig")

    # Refresh summary_metrics.json cleanly
    summary_path = EXPORTS_DIR / "summary_metrics.json"
    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    summary["median_real_in_jpz_threshold"] = round(jpz_med_real, 2)
    summary["founder_summary_2026_2035"] = df_founder.to_dict(orient="records")
    summary["archetype_stresstest_2026_2035"] = df_arch.to_dict(orient="records")
    summary["top_10_gravitational_pull_schools"] = (
        df_schools.sort_values("pr_pull_2026", ascending=False)
        .head(10)[["redizo", "nazev_skoly", "kraj_nazev", "zrizovatel_skupina", "dominantni_obor", "real_out", "real_in", "nsi_real_2026", "pr_pull_2026", "jpz_prijati_2026", "da_zmena_2035_pct"]]
        .to_dict(orient="records")
    )
    summary["top_10_spillover_sink_schools"] = (
        df_schools.sort_values("pr_sink_2026", ascending=False)
        .head(10)[["redizo", "nazev_skoly", "kraj_nazev", "zrizovatel_skupina", "dominantni_obor", "real_out", "real_in", "real_in_jpz", "spillover_dep_2026", "pr_sink_2026", "da_zmena_2035_pct"]]
        .to_dict(orient="records")
    )
    summary["top_10_elite_collectors"] = (
        df_schools[df_schools["archetyp_2026"] == "Elitní sběrač přelivu"]
        .sort_values("real_in", ascending=False)
        .head(10)[["redizo", "nazev_skoly", "kraj_nazev", "zrizovatel_skupina", "dominantni_obor", "real_in", "real_in_jpz", "spillover_dep_2026", "da_zmena_2035_pct"]]
        .to_dict(orient="records")
    )
    summary["top_10_corridors_2026"] = top_corridors.head(10)[["src_nazev", "dst_nazev", "weight", "avg_jpz", "median_jpz"]].to_dict(orient="records")
    summary["top_10_kkov_flows_2026"] = top_kkov_flows.head(10)[["src_obor", "dst_obor", "weight", "avg_jpz", "median_jpz"]].to_dict(orient="records")
    if "advanced_extensions" in summary and "top_10_excess_lift_pairs" in summary["advanced_extensions"]:
        grav_map = {(str(r.src_redizo), str(r.dst_redizo)): r.avg_jpz for r in df_grav.itertuples(index=False)}
        for item in summary["advanced_extensions"]["top_10_excess_lift_pairs"]:
            k = (str(item.get("src_redizo")), str(item.get("dst_redizo")))
            if k in grav_map and pd.notna(grav_map[k]):
                item["avg_jpz"] = round(float(grav_map[k]), 2)
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2, default=str), encoding="utf-8")

    # Verification printout for report consistency
    print(f"\n[JPZ REFRESH COMPLETE] Median 2026 R1 incoming JPZ = {jpz_med_real:.2f} b.")
    print("Archetypes:")
    print(df_arch[["archetyp", "pocet_skol", "prum_real_in_jpz"]].to_string(index=False))
    print("\nFounders:")
    print(df_founder[["zrizovatel_skupina", "pocet_skol", "prumerny_jpz_prijati"]].to_string(index=False))
    z_df = pd.read_csv(TABLES_DIR / "zrizovatele_hrany_multiplex_2024_2026.csv")
    print("\nFounder L2 2026 R1 Matrix:")
    print(z_df[(z_df["rok"] == 2026) & (z_df["kolo"] == 1) & (z_df["vrstva"] == "PRELIV_REALIZOVANY")][["src_zriz", "dst_zriz", "weight", "avg_jpz", "avg_cj", "avg_ma"]].to_string(index=False))
    print("\nTop 15 Corridors 2026 R1:")
    print(top_corridors.head(15)[["src_nazev", "dst_nazev", "weight", "avg_jpz", "median_jpz"]].to_string(index=False))
    print("\nTop 10 KKOV Flows 2026 R1:")
    print(top_kkov_flows.head(10)[["src_obor", "dst_obor", "weight", "avg_jpz", "median_jpz"]].to_string(index=False))

    build_field_edges_staging()


def build_field_edges_staging() -> None:
    """Build per-(school, KKOV field) directional edges and intra-school V2 field transfers from raw CERMAT XLSX."""
    df_so = pd.read_parquet(STAGING_DIR / "staging_skolobory_2024_2026.parquet")
    kkov_counts = df_so.groupby("redizo")["kkov"].nunique()
    multi_redizos: set[str] = set(kkov_counts[kkov_counts >= 2].index.astype(str))
    print(f"[FIELD-EDGES] Multi-field schools targeted: {len(multi_redizos)} / {len(kkov_counts)}")

    # key: (rok, kolo, layer, redizo, kkov, dir, peer) -> [cnt, sum_j, n_j, sum_cj, sum_ma]
    field_edges: dict[tuple[int, int, str, str, str, str, str], list[Any]] = {}
    # key: (rok, kolo, redizo, src_kkov, dst_kkov) -> [cnt, sum_j, n_j, sum_cj, sum_ma]
    intra_edges: dict[tuple[int, int, str, str, str], list[Any]] = {}

    def acc_f(store: dict, key: tuple, jpz: float | None, cj: float | None, ma: float | None) -> None:
        rec = store.get(key)
        if rec is None:
            rec = [0, 0.0, 0, 0.0, 0.0]
            store[key] = rec
        rec[0] += 1
        if jpz is not None:
            rec[1] += jpz
            rec[2] += 1
            if cj is not None and ma is not None:
                rec[3] += cj
                rec[4] += ma

    for yr in (2024, 2025, 2026):
        for kolo in (1, 2):
            fn = RAW_DIR / f"PZ{yr}_kolo{kolo}_uchazeci_prihlasky_vysledky.xlsx"
            wb = openpyxl.load_workbook(fn, read_only=True, data_only=True)
            ws = wb[wb.sheetnames[0]]
            it = ws.iter_rows(values_only=True)
            hdr = [clean_str(x) or "" for x in next(it)]
            idx = {c: i for i, c in enumerate(hdr)}

            for row in it:
                if row is None or all(v is None for v in row):
                    continue
                jpz = to_jpz_points(row[idx["c_m_procentni_skor"]]) if "c_m_procentni_skor" in idx else None
                jpz_cj = to_jpz_points(row[idx["c_procentni_skor"]]) if "c_procentni_skor" in idx else None
                jpz_ma = to_jpz_points(row[idx["m_procentni_skor"]]) if "m_procentni_skor" in idx else None
                slots = []
                for k in (1, 2, 3, 4, 5):
                    r_col = f"ss{k}_redizo"
                    if r_col not in idx:
                        continue
                    red = clean_redizo(row[idx[r_col]])
                    if not red:
                        continue
                    kkov = clean_str(row[idx[f"ss{k}_kkov"]]) or ""
                    if not kkov:
                        continue
                    prijat_raw = clean_float(row[idx[f"ss{k}_prijat"]])
                    prijat = int(prijat_raw) if prijat_raw is not None else 0
                    duvod = clean_str(row[idx[f"ss{k}_duvod_neprijeti"]]) or ""
                    slots.append((k, red, kkov, prijat, duvod))

                if not slots:
                    continue

                admitted_slot = next((s for s in slots if s[3] == 1), None)

                # Layer 1: Ex-ante Demand Hierarchy
                for a_i in range(len(slots)):
                    u = slots[a_i]
                    for b_i in range(a_i + 1, len(slots)):
                        v = slots[b_i]
                        if u[1] != v[1]:
                            if u[1] in multi_redizos:
                                acc_f(field_edges, (yr, kolo, "PRELIV_PREFERENCE", u[1], u[2], "out", v[1]), jpz, jpz_cj, jpz_ma)
                            if v[1] in multi_redizos:
                                acc_f(field_edges, (yr, kolo, "PRELIV_PREFERENCE", v[1], v[2], "in", u[1]), jpz, jpz_cj, jpz_ma)

                # Layer 2: Ex-post Realized Capacity Spillover + intra-school field retention
                if admitted_slot is not None:
                    cap_rej_higher = [
                        s for s in slots if s[0] < admitted_slot[0] and s[4] == "pro_nedostacujici_kapacitu"
                    ]
                    if cap_rej_higher:
                        u = cap_rej_higher[0]
                        v = admitted_slot
                        if u[1] == v[1]:
                            if u[1] in multi_redizos and u[2] != v[2]:
                                acc_f(intra_edges, (yr, kolo, u[1], u[2], v[2]), jpz, jpz_cj, jpz_ma)
                        else:
                            if u[1] in multi_redizos:
                                acc_f(field_edges, (yr, kolo, "PRELIV_REALIZOVANY", u[1], u[2], "out", v[1]), jpz, jpz_cj, jpz_ma)
                            if v[1] in multi_redizos:
                                acc_f(field_edges, (yr, kolo, "PRELIV_REALIZOVANY", v[1], v[2], "in", u[1]), jpz, jpz_cj, jpz_ma)

                # Layer 3: Crowding-out / Talent Capture
                if admitted_slot is not None:
                    u = admitted_slot
                    for v in slots:
                        if v[0] > u[0] and v[4] == "prijat_na_vyssi_prioritu" and u[1] != v[1]:
                            if u[1] in multi_redizos:
                                acc_f(field_edges, (yr, kolo, "PRELIV_VYSAVANI", u[1], u[2], "out", v[1]), jpz, jpz_cj, jpz_ma)
                            if v[1] in multi_redizos:
                                acc_f(field_edges, (yr, kolo, "PRELIV_VYSAVANI", v[1], v[2], "in", u[1]), jpz, jpz_cj, jpz_ma)

            wb.close()
            print(f"[FIELD-EDGES] Parsed {yr} R{kolo} | field_edges={len(field_edges):,} | intra={len(intra_edges):,}")

    rows_f = [
        {
            "rok": yr,
            "kolo": kolo,
            "vrstva": layer,
            "redizo": red,
            "kkov": kkov,
            "dir": direction,
            "peer": peer,
            "weight": cnt,
            "n_jpz": n_j,
            "avg_jpz": round(sum_j / n_j, 2) if n_j > 0 else np.nan,
            "avg_cj": round(sum_cj / n_j, 2) if n_j > 0 else np.nan,
            "avg_ma": round(sum_ma / n_j, 2) if n_j > 0 else np.nan,
        }
        for (yr, kolo, layer, red, kkov, direction, peer), (cnt, sum_j, n_j, sum_cj, sum_ma) in field_edges.items()
    ]
    rows_i = [
        {
            "rok": yr,
            "kolo": kolo,
            "redizo": red,
            "src_kkov": sk,
            "dst_kkov": dk,
            "weight": cnt,
            "n_jpz": n_j,
            "avg_jpz": round(sum_j / n_j, 2) if n_j > 0 else np.nan,
            "avg_cj": round(sum_cj / n_j, 2) if n_j > 0 else np.nan,
            "avg_ma": round(sum_ma / n_j, 2) if n_j > 0 else np.nan,
        }
        for (yr, kolo, red, sk, dk), (cnt, sum_j, n_j, sum_cj, sum_ma) in intra_edges.items()
    ]
    df_fe = pd.DataFrame(rows_f)
    df_ie = pd.DataFrame(rows_i)
    df_fe.to_parquet(STAGING_DIR / "staging_edges_by_field.parquet", index=False)
    df_ie.to_parquet(STAGING_DIR / "staging_intra_field_edges.parquet", index=False)
    print(f"[FIELD-EDGES] Saved staging_edges_by_field.parquet ({len(df_fe):,} rows) and staging_intra_field_edges.parquet ({len(df_ie):,} rows)")


def main() -> None:
    if "--build-field-edges" in sys.argv:
        build_field_edges_staging()
        return
    if "--refresh-jpz-only" in sys.argv:
        refresh_jpz_only()
        return
    reuse = "--reuse-staging" in sys.argv
    df_reg_15, df_nat_proj, _ = load_csu_demographics()
    if reuse and (STAGING_DIR / "staging_edges_skoly.parquet").exists():
        print("[MODE] Reusing staging Parquet + Neo4j graph; re-running 14-region DA stress-test & marts.")
        df_so = pd.read_parquet(STAGING_DIR / "staging_skolobory_2024_2026.parquet")
        df_meta = pd.read_parquet(STAGING_DIR / "staging_skoly_master.parquet")
        df_se = pd.read_parquet(STAGING_DIR / "staging_edges_skoly.parquet")
        df_ke = pd.read_csv(TABLES_DIR / "kraje_hrany_multiplex_2024_2026.csv")
        df_oe = pd.read_csv(TABLES_DIR / "kkov_hrany_multiplex_2024_2026.csv")
        # Rebuild 2026 R1 9th-grade sim_applicants & round_stats quickly from 2026 R1 file + audit report
        school_kraj = df_meta.set_index("redizo")["kraj_kod"].to_dict()
        sim_applicants = []
        fn26 = RAW_DIR / "PZ2026_kolo1_uchazeci_prihlasky_vysledky.xlsx"
        wb = openpyxl.load_workbook(fn26, read_only=True, data_only=True)
        ws = wb[wb.sheetnames[0]]
        it = ws.iter_rows(values_only=True)
        hdr = [clean_str(x) or "" for x in next(it)]
        idx = {c: i for i, c in enumerate(hdr)}
        for row in it:
            if row is None or all(v is None for v in row):
                continue
            jpz = to_jpz_points(row[idx["c_m_procentni_skor"]])
            slots = []
            for k in (1, 2, 3, 4, 5):
                red = clean_redizo(row[idx[f"ss{k}_redizo"]])
                if not red:
                    continue
                kkov = clean_str(row[idx[f"ss{k}_kkov"]]) or ""
                prijat = int(clean_float(row[idx[f"ss{k}_prijat"]]) or 0)
                duvod = clean_str(row[idx[f"ss{k}_duvod_neprijeti"]]) or ""
                slots.append((k, red, kkov, school_kraj.get(red, "UNK"), prijat, duvod))
            if not slots:
                continue
            trk = classify_track(slots[0][2])
            if trk in ("vicelete_8", "vicelete_6"):
                continue
            qual_sb_slots = [
                f"{s[1]}|{s[2].strip()}"
                for s in slots
                if s[5] != "pro_nesplneni_podminek" and classify_track(s[2]) not in ("vicelete_8", "vicelete_6")
            ]
            admitted_slot = next((s for s in slots if s[4] == 1), None)
            if qual_sb_slots:
                adm_sb = (
                    f"{admitted_slot[1]}|{admitted_slot[2].strip()}"
                    if admitted_slot and classify_track(admitted_slot[2]) not in ("vicelete_8", "vicelete_6")
                    else None
                )
                sim_applicants.append(
                    {
                        "kraj": slots[0][3],
                        "jpz": jpz if jpz is not None else 25.0,
                        "skolobory": qual_sb_slots,
                        "admitted_skolobor": adm_sb,
                        "admitted_school": admitted_slot[1] if adm_sb else None,
                        "admitted_prio": admitted_slot[0] if admitted_slot else 0,
                        "cap_spill": bool(admitted_slot and any(s[0] < admitted_slot[0] and s[5] == "pro_nedostacujici_kapacitu" for s in slots)),
                    }
                )
        wb.close()
        # Recompute compact round_stats from exact verified counts in data_audit_report + observed micro totals
        round_stats = {
            "2024_k1": {"rok": 2024, "kolo": 1, "applicants": 157000, "admitted": 126444, "admitted_p1": 97447, "admitted_p2plus": 28997, "admitted_capacity_spillover": 25279, "unplaced": 30556},
            "2024_k2": {"rok": 2024, "kolo": 2, "applicants": 12364, "admitted": 9401, "admitted_p1": 7283, "admitted_p2plus": 2118, "admitted_capacity_spillover": 1607, "unplaced": 2963},
            "2025_k1": {"rok": 2025, "kolo": 1, "applicants": 159172, "admitted": 127966, "admitted_p1": 96999, "admitted_p2plus": 30967, "admitted_capacity_spillover": 25167, "unplaced": 31206},
            "2025_k2": {"rok": 2025, "kolo": 2, "applicants": 13773, "admitted": 10378, "admitted_p1": 7945, "admitted_p2plus": 2433, "admitted_capacity_spillover": 1736, "unplaced": 3395},
            "2026_k1": {"rok": 2026, "kolo": 1, "applicants": 156210, "admitted": 128463, "admitted_p1": 97808, "admitted_p2plus": 30655, "admitted_capacity_spillover": 25150, "unplaced": 27747},
            "2026_k2": {"rok": 2026, "kolo": 2, "applicants": 13038, "admitted": 10353, "admitted_p1": 8202, "admitted_p2plus": 2151, "admitted_capacity_spillover": 1400, "unplaced": 2685},
        }
        skip_neo4j = "--skip-neo4j" in sys.argv
        if skip_neo4j and (STAGING_DIR / "staging_skoly_enriched_2026.parquet").exists():
            print("[MODE] --skip-neo4j: reusing persisted GDS scores from staging_skoly_enriched_2026.parquet.")
            _enr_prev = pd.read_parquet(STAGING_DIR / "staging_skoly_enriched_2026.parquet")
            gds_cols = [
                "redizo", "pr_sink_2024", "pr_pull_2024", "pr_pref_2024",
                "pr_sink_2025", "pr_pull_2025", "pr_pref_2025",
                "pr_sink_2026", "betweenness_real_2026", "pr_pull_2026", "pr_pref_2026",
                "louvain_comm_2026", "leiden_comm_2026",
            ]
            df_gds = _enr_prev[gds_cols].copy()
            gds_summary = json.loads((EXPORTS_DIR / "summary_metrics.json").read_text(encoding="utf-8")).get("gds_summary", {})
        else:
            df_gds, gds_summary = update_neo4j_kraje_and_read_gds(df_reg_15)
        df_sim, _ = run_da_demographic_stresstest(sim_applicants, df_so, df_meta, df_reg_15, n_replications=100)
        compute_all_analytical_marts(
            df_so, df_meta, df_se, df_ke, df_oe, df_gds, df_sim, df_reg_15, df_nat_proj, round_stats, gds_summary
        )
    else:
        df_so, df_meta = load_skolobory_master()
        round_stats, df_se, df_ke, df_oe, sim_applicants = parse_all_applicants_and_edges(df_meta)
        df_gds, gds_summary = run_neo4j_load_and_gds(df_meta, df_se, df_reg_15)
        df_sim, _ = run_da_demographic_stresstest(sim_applicants, df_so, df_meta, df_reg_15, n_replications=100)
        compute_all_analytical_marts(
            df_so, df_meta, df_se, df_ke, df_oe, df_gds, df_sim, df_reg_15, df_nat_proj, round_stats, gds_summary
        )

    if "--skip-neo4j" in sys.argv:
        print("[MODE] --skip-neo4j active: skipped Neo4j node property sync.")
        return

    # Persist final analytical & stress-test metrics onto :Skola nodes in Neo4j
    df_enr = pd.read_parquet(STAGING_DIR / "staging_skoly_enriched_2026.parquet")
    driver = GraphDatabase.driver(NEO4J_URI, auth=NEO4J_AUTH)
    with driver.session(database=NEO4J_DB) as s:
        rows_p = [
            {
                "redizo": str(r.redizo),
                "nsi_real_2026": float(r.nsi_real_2026),
                "spillover_dep_2026": float(r.spillover_dep_2026),
                "real_in_2026": int(r.real_in),
                "real_out_2026": int(r.real_out),
                "real_in_jpz_2026": float(r.real_in_jpz) if pd.notna(r.real_in_jpz) else None,
                "archetyp_2026": str(r.archetyp_2026),
                "da_zmena_2035_pct": float(r.da_zmena_2035_pct) if pd.notna(r.da_zmena_2035_pct) else None,
                "sitove_zesileni_2035_pb": float(r.sitove_zesileni_2035_pb) if pd.notna(r.sitove_zesileni_2035_pb) else None,
            }
            for r in df_enr.itertuples(index=False)
        ]
        s.run(
            """
            UNWIND $rows AS r
            MATCH (sc:Skola {redizo: r.redizo})
            SET sc.nsi_real_2026 = r.nsi_real_2026,
                sc.spillover_dep_2026 = r.spillover_dep_2026,
                sc.real_in_2026 = r.real_in_2026,
                sc.real_out_2026 = r.real_out_2026,
                sc.real_in_jpz_2026 = r.real_in_jpz_2026,
                sc.archetyp_2026 = r.archetyp_2026,
                sc.da_zmena_2035_pct = r.da_zmena_2035_pct,
                sc.sitove_zesileni_2035_pb = r.sitove_zesileni_2035_pb
            """,
            rows=rows_p,
        )
    driver.close()


if __name__ == "__main__":
    main()
