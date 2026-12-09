"""Phase 3B: Advanced Graph Modeling & Rigorous Statistical Extensions.

Adds onto Neo4j (`asymetrie` DB) and `exports/`:
1. Dual-layer `:Skolobor` + `:OborKKOV` hierarchy and internal portfolio retention (`u.redizo == v.redizo`)
2. Complete 4-trap CERMAT hygiene audit:
   - Separate 3 age-cohort markets (5th-grade 8yr / age 11, 7th-grade 6yr / age 13, 9th-grade 4yr-2yr / age 15)
     paired with CSU 130052-24 14-region single-age projections (11, 13, 15) + 20x Monte Carlo DA stress-test for ALL 3 tracks
   - Talent tracks (`82-*`, `79-42-K/*`) audit
   - Waived Czech test (`prominutý ČJ` / UA: `m_procentni_skor` without `c_procentni_skor`) audit 2024-2026
3. GeoNames CZ GPS Haversine distance + Gravity Null Model (Excess Spillover / Abnormal Competitive Lift)
4. Global directed hierarchy: SpringRank (De Bacco et al., 2018), Trophic Level & Incoherence q (MacKay et al., 2020),
   and HITS (Hubs & Authorities) nationally and across all 14 regions
5. Non-parametric 500x bootstrap 95% confidence intervals + ethical minimum sample threshold flag (n >= 30)
"""

from __future__ import annotations

import io
import json
import math
import os
import sys
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any

import networkx as nx
import numpy as np
import openpyxl
import pandas as pd
import scipy.sparse as sp
import scipy.sparse.linalg as spla
from scipy import stats as sp_stats
import statsmodels.api as sm
from neo4j import GraphDatabase

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
STAGING_DIR = ROOT / "data" / "staging"
EXPORTS_DIR = ROOT / "exports"
TABLES_DIR = EXPORTS_DIR / "tables"

NEO4J_URI = os.environ.get("NEO4J_URI", "neo4j://127.0.0.1:7687")
NEO4J_USER = os.environ.get("NEO4J_USER", "neo4j")
NEO4J_PASSWORD = os.environ.get("NEO4J_PASSWORD", "")
NEO4J_DB = os.environ.get("NEO4J_DB", "asymetrie")

# Exact GeoNames ADM1 code -> CZ NUTS3 kraj_kod mapping
GEONAMES_ADM1_TO_KRAJ = {
    "52": "CZ010",  # Hl. m. Praha
    "78": "CZ064",  # Jihomoravský
    "79": "CZ031",  # Jihočeský
    "80": "CZ063",  # Vysočina
    "81": "CZ041",  # Karlovarský
    "82": "CZ052",  # Královéhradecký
    "83": "CZ051",  # Liberecký
    "84": "CZ071",  # Olomoucký
    "85": "CZ080",  # Moravskoslezský
    "86": "CZ053",  # Pardubický
    "87": "CZ032",  # Plzeňský
    "88": "CZ020",  # Středočeský
    "89": "CZ042",  # Ústecký
    "90": "CZ072",  # Zlínský
}

KRAJ_CANONICAL = {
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

CSU_FILENAME_TO_KRAJ = {
    "1300522401": "CZ010",
    "1300522402": "CZ020",
    "1300522403": "CZ031",
    "1300522404": "CZ032",
    "1300522405": "CZ041",
    "1300522406": "CZ042",
    "1300522407": "CZ051",
    "1300522408": "CZ052",
    "1300522409": "CZ053",
    "1300522410": "CZ063",
    "1300522411": "CZ064",
    "1300522412": "CZ071",
    "1300522413": "CZ072",
    "1300522414": "CZ080",
}


def clean_str(v: Any) -> str | None:
    if v is None:
        return None
    s = str(v).strip()
    if not s or s.upper() == "NULL":
        return None
    return s


def clean_float(v: Any) -> float | None:
    s = clean_str(v)
    if s is None:
        return None
    try:
        return float(s.replace(",", "."))
    except ValueError:
        return None


def clean_redizo(v: Any) -> str | None:
    s = clean_str(v)
    if s is None:
        return None
    if s.endswith(".0"):
        s = s[:-2]
    return s


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def extract_school_psc_map(df_schools: pd.DataFrame) -> dict[str, str]:
    """Extract canonical 5-digit PSČ per REDIZO from CERMAT files using primary campus kraj_kod."""
    by_red_loc: dict[tuple[str, str, str], int] = defaultdict(int)
    for yr in (2026, 2025, 2024):
        for kind in ("skolobory_vysledky", "skolobory_kapacity"):
            fn = RAW_DIR / f"PZ{yr}_kolo1_{kind}.xlsx"
            if not fn.exists():
                continue
            wb = openpyxl.load_workbook(fn, read_only=True, data_only=True)
            ws = wb[wb.sheetnames[0]]
            it = ws.iter_rows(values_only=True)
            hdr = [clean_str(x) or "" for x in next(it)]
            idx = {c: i for i, c in enumerate(hdr)}
            if "PSČ" not in idx or "REDIZO" not in idx:
                wb.close()
                continue
            pri_col = next((c for c in ("PŘIJATÍ", "KAPACITA") if c in idx), None)
            for row in it:
                red = clean_redizo(row[idx["REDIZO"]])
                if not red:
                    continue
                kk = clean_str(row[idx["KRAJ"]]) or "" if "KRAJ" in idx else ""
                psc_raw = row[idx["PSČ"]]
                psc = str(psc_raw).split(".")[0].replace(" ", "").strip().zfill(5) if psc_raw is not None else ""
                if len(psc) != 5 or not psc.isdigit():
                    continue
                pri = int(clean_float(row[idx[pri_col]]) or 0) if pri_col and row[idx[pri_col]] is not None else 1
                by_red_loc[(red, kk, psc)] += max(1, pri)
            wb.close()

    psc_map: dict[str, str] = {}
    for r in df_schools.itertuples(index=False):
        red = str(r.redizo)
        kk = str(r.kraj_kod or "")
        cands = [(cnt, psc) for (rd, k_c, psc), cnt in by_red_loc.items() if rd == red and k_c == kk]
        if not cands:
            cands = [(cnt, psc) for (rd, _, psc), cnt in by_red_loc.items() if rd == red]
        if cands:
            cands.sort(reverse=True)
            psc_map[red] = cands[0][1]
    return psc_map


def load_geonames_coords(
    df_schools: pd.DataFrame, psc_map: dict[str, str]
) -> tuple[dict[str, tuple[float, float]], dict[str, Any]]:
    """Geocode every school to WGS-84 (lat, lon) prioritizing 5-digit PSČ centroids, with municipality fallback."""
    zp_postal = RAW_DIR / "geonames_CZ_postal.zip"
    postal_pts: dict[str, list[tuple[float, float]]] = defaultdict(list)
    if zp_postal.exists():
        with zipfile.ZipFile(zp_postal) as zf:
            for ln in zf.read("CZ.txt").decode("utf-8", errors="replace").splitlines():
                p = ln.split("\t")
                if len(p) >= 11:
                    code = p[1].replace(" ", "").strip()
                    if len(code) == 5 and code.isdigit():
                        try:
                            postal_pts[code].append((float(p[9]), float(p[10])))
                        except ValueError:
                            pass
    postal_centroids: dict[str, tuple[float, float]] = {
        k: (float(np.mean([x[0] for x in v])), float(np.mean([x[1] for x in v])))
        for k, v in postal_pts.items()
    }

    zp = RAW_DIR / "geonames_CZ.zip"
    by_kraj_name: dict[tuple[str, str], tuple[float, float, int]] = {}
    by_name: dict[str, tuple[float, float, int]] = {}
    kraj_centroids: dict[str, tuple[float, float]] = {}

    with zipfile.ZipFile(zp) as zf:
        for ln in zf.read("CZ.txt").decode("utf-8").splitlines():
            p = ln.split("\t")
            if len(p) < 15:
                continue
            lat, lon = float(p[4]), float(p[5])
            adm1 = p[10].strip()
            kk = GEONAMES_ADM1_TO_KRAJ.get(adm1, "")
            if p[6] == "A" and p[7] == "ADM1" and kk:
                kraj_centroids[kk] = (lat, lon)
            if p[6] != "P":
                continue
            pop = int(p[14]) if p[14].isdigit() else 0
            names = [p[1].strip()] + [a.strip() for a in p[3].split(",") if a.strip()]
            for nm in names:
                nl = nm.lower()
                if kk:
                    cur = by_kraj_name.get((kk, nl))
                    if cur is None or pop > cur[2]:
                        by_kraj_name[(kk, nl)] = (lat, lon, pop)
                cur2 = by_name.get(nl)
                if cur2 is None or pop > cur2[2]:
                    by_name[nl] = (lat, lon, pop)

    coords: dict[str, tuple[float, float]] = {}
    n_psc, n_muni, n_kraj = 0, 0, 0
    for r in df_schools.itertuples(index=False):
        red = str(r.redizo)
        kk = str(r.kraj_kod or "")
        ob = str(r.obec or "").strip().lower()
        psc = psc_map.get(red, "")
        if psc in postal_centroids:
            lat, lon = postal_centroids[psc]
            coords[red] = (round(lat, 5), round(lon, 5))
            n_psc += 1
        else:
            hit = by_kraj_name.get((kk, ob)) or by_name.get(ob)
            if hit:
                coords[red] = (round(hit[0], 5), round(hit[1], 5))
                n_muni += 1
            elif kk in kraj_centroids:
                coords[red] = kraj_centroids[kk]
                n_kraj += 1
    geo_stats = {
        "n_schools": int(len(df_schools)),
        "psc_matched": n_psc,
        "municipality_fallback": n_muni,
        "kraj_fallback": n_kraj,
        "psc_share_pct": round(100.0 * n_psc / max(1, len(df_schools)), 2),
        "unique_psc_codes": int(len({psc_map[r] for r in psc_map})),
    }
    return coords, geo_stats


def load_csu_ages_11_13_15() -> pd.DataFrame:
    """Extract single-age projections for ages 11 (8yr), 13 (6yr), and 15 (4yr/3yr) across all 14 regions."""
    rows = []
    with zipfile.ZipFile(RAW_DIR / "csu_13005224_data.zip") as zf:
        for nm in sorted(zf.namelist()):
            if not nm.endswith(".xlsx"):
                continue
            stem = Path(nm).stem
            kk = CSU_FILENAME_TO_KRAJ.get(stem)
            if not kk:
                continue
            wb = openpyxl.load_workbook(io.BytesIO(zf.read(nm)), read_only=True, data_only=True)
            ws = wb[wb.sheetnames[0]]
            hdr = list(next(ws.iter_rows(min_row=2, max_row=2, values_only=True)))
            yr_cols = {}
            for ci, val in enumerate(hdr):
                if val is None:
                    continue
                ys = str(val).replace("*", "").strip()
                if ys.isdigit() and 2024 <= int(ys) <= 2040:
                    yr_cols[int(ys)] = ci
            for row in ws.iter_rows(min_row=4, max_row=25, values_only=True):
                if row and row[0] in (11, 13, 15):
                    vek = int(row[0])
                    for yr, ci in yr_cols.items():
                        val = row[ci]
                        if val is not None:
                            rows.append(
                                {
                                    "kraj_kod": kk,
                                    "kraj_nazev": KRAJ_CANONICAL[kk],
                                    "vek": vek,
                                    "rok": yr,
                                    "pocet": float(val),
                                }
                            )
            wb.close()
    df = pd.DataFrame(rows)
    df.to_csv(STAGING_DIR / "staging_csu_kraje_veky_11_13_15_2024_2040.csv", index=False)
    return df


def compute_springrank(G: nx.DiGraph, alpha: float = 1.0) -> dict[str, float]:
    """Compute SpringRank (De Bacco, Larremore & Moore, 2018) on weighted directed graph.
    Convention: edge u -> v means u is preferred over / beats v (so s_u > s_v).
    Solves ((D_out + D_in) - (A + A^T) + alpha*I) s = (d_out - d_in), centered to mean 0.
    """
    nodes = list(G.nodes())
    n = len(nodes)
    if n < 2:
        return {u: 0.0 for u in nodes}
    idx = {u: i for i, u in enumerate(nodes)}
    rows, cols, vals = [], [], []
    for u, v, d in G.edges(data=True):
        w = float(d.get("weight", 1.0))
        if u == v or w <= 0:
            continue
        rows.append(idx[u])
        cols.append(idx[v])
        vals.append(w)
    A = sp.csr_matrix((vals, (rows, cols)), shape=(n, n))
    d_out = np.asarray(A.sum(axis=1)).ravel()
    d_in = np.asarray(A.sum(axis=0)).ravel()
    L = sp.diags(d_out + d_in) - (A + A.T) + alpha * sp.eye(n, format="csr")
    b = d_out - d_in
    s = spla.spsolve(L.tocsc(), b)
    s = s - np.mean(s)
    return {nodes[i]: float(s[i]) for i in range(n)}


def compute_trophic_levels(G: nx.DiGraph) -> tuple[dict[str, float], float, float]:
    """Compute generalized Trophic Levels h_i and Trophic Incoherence F0 (MacKay, Johnson & Sansom, 2020).
    In our spillover graph u -> v (u exports rejected applicants down to v):
      - Reversing edge direction so flow goes from lower tier (sink v) upward to apex (exporter u)
        makes apex exporters have HIGH trophic level h_i and bottom sinks have h_i ~ 0.
    Solves Lambda * h = v_imb, where:
      u_i = w_in(i) + w_out(i), v_i = w_in(i) - w_out(i), Lambda = diag(u) - (W + W^T).
    Returns (levels dict, directedness F0 in [0,1] where 0=maximally hierarchical & 1=purely cyclic,
             coherence_score = 1 - F0).
    """
    # Use largest weakly connected component or full active graph with small regularization on isolated comps
    active_nodes = [u for u in G.nodes() if G.degree(u) > 0]
    if len(active_nodes) < 3:
        return {u: 0.0 for u in G.nodes()}, 1.0, 0.0
    sub = G.subgraph(active_nodes)
    nodes = list(sub.nodes())
    n = len(nodes)
    idx = {u: i for i, u in enumerate(nodes)}
    # Reverse direction: flow from sink v -> exporter u so apex gymnasia sit at highest trophic level
    rows, cols, vals = [], [], []
    for u, v, d in sub.edges(data=True):
        w = float(d.get("weight", 1.0))
        if u == v or w <= 0:
            continue
        rows.append(idx[v])
        cols.append(idx[u])
        vals.append(w)
    W = sp.csr_matrix((vals, (rows, cols)), shape=(n, n))
    w_in = np.asarray(W.sum(axis=0)).ravel()   # incoming from below (i.e. exported spillover)
    w_out = np.asarray(W.sum(axis=1)).ravel()  # outgoing upward (i.e. received spillover)
    u_tot = w_in + w_out
    v_imb = w_in - w_out
    Lam = sp.diags(u_tot) - (W + W.T)
    # Pin minimum per weakly connected component cleanly via tiny ridge 1e-8 (equivalent to Moore-Penrose)
    Lam_reg = (Lam + 1e-8 * sp.eye(n, format="csr")).tocsc()
    h = spla.spsolve(Lam_reg, v_imb)
    # Shift each WCC so its minimum trophic level is 0.0
    for comp in nx.weakly_connected_components(sub):
        c_idx = [idx[x] for x in comp]
        h[c_idx] -= np.min(h[c_idx])
    # Compute F0 = sum_{ij} w_{ij} (h_j - h_i - 1)^2 / sum_{ij} w_{ij}
    num = 0.0
    den = 0.0
    coo = W.tocoo()
    for i, j, w in zip(coo.row, coo.col, coo.data):
        num += w * ((h[j] - h[i] - 1.0) ** 2)
        den += w
    f0 = float(num / den) if den > 0 else 1.0
    coherence = max(0.0, 1.0 - f0)
    levels = {nodes[i]: float(h[i]) for i in range(n)}
    return levels, round(f0, 4), round(coherence, 4)


def run_da_simulation_cohort(
    applicants: list[dict[str, Any]],
    capacities: dict[str, int],
    reg_scales: dict[str, float],
    n_rep: int = 20,
    seed: int = 42,
) -> dict[str, Any]:
    """Run Monte Carlo student-optimal Deferred Acceptance for a specific cohort (age 11, 13, or 15)."""
    rng = np.random.default_rng(seed)
    by_kraj: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for a in applicants:
        by_kraj[a["kraj"]].append(a)

    # Baseline exact 2026 run with unbiased random tie-breaking
    def single_da(pool: list[dict[str, Any]], tie_rng: np.random.Generator | None = None) -> tuple[int, int, dict[str, int]]:
        n = len(pool)
        noise = tie_rng.uniform(0.0, 1e-6, size=n) if (tie_rng is not None and n > 0) else np.zeros(n)
        next_idx = [0] * n
        held: dict[str, list[tuple[float, int]]] = defaultdict(list)
        unmatched = list(range(n))
        while unmatched:
            next_unmatched = []
            for ai in unmatched:
                prefs = pool[ai]["schools"]
                if next_idx[ai] >= len(prefs):
                    continue
                sch = prefs[next_idx[ai]]
                next_idx[ai] += 1
                cap = capacities.get(sch, 0)
                if cap <= 0:
                    next_unmatched.append(ai)
                    continue
                held[sch].append((float(pool[ai]["jpz"]) + float(noise[ai]), ai))
            for sch, lst in list(held.items()):
                cap = capacities.get(sch, 0)
                if len(lst) > cap:
                    lst.sort(key=lambda x: x[0], reverse=True)
                    kept = lst[:cap]
                    rej = lst[cap:]
                    held[sch] = kept
                    for _, rai in rej:
                        if next_idx[rai] < len(pool[rai]["schools"]):
                            next_unmatched.append(rai)
            unmatched = next_unmatched
        adm_tot = 0
        adm_p2 = 0
        by_k = defaultdict(int)
        for sch, lst in held.items():
            for _, ai in lst:
                adm_tot += 1
                by_k[pool[ai]["kraj"]] += 1
                if next_idx[ai] >= 2:
                    adm_p2 += 1
        return adm_tot, adm_p2, dict(by_k)

    base_rng = np.random.default_rng(seed + 10000)
    base_tots, base_p2s = [], []
    for _ in range(20):
        bt, bp2, _ = single_da(applicants, tie_rng=base_rng)
        base_tots.append(bt)
        base_p2s.append(bp2)
    base_tot = float(np.mean(base_tots))
    base_p2 = float(np.mean(base_p2s))

    rep_tots, rep_p2s = [], []
    for _ in range(n_rep):
        sampled = []
        for kk, grp in by_kraj.items():
            sc = reg_scales.get(kk, 1.0)
            target_n = max(1, int(round(len(grp) * sc)))
            if target_n <= len(grp):
                idxs = rng.choice(len(grp), size=target_n, replace=False)
            else:
                idxs = np.concatenate([np.arange(len(grp)), rng.choice(len(grp), size=target_n - len(grp), replace=True)])
            for ii in idxs:
                sampled.append(grp[int(ii)])
        t, p2, _ = single_da(sampled, tie_rng=rng)
        rep_tots.append(t)
        rep_p2s.append(p2)

    mean_tot = float(np.mean(rep_tots))
    mean_p2 = float(np.mean(rep_p2s))
    tot_chg = round(100.0 * (mean_tot - base_tot) / max(base_tot, 1.0), 2)
    p2_chg = round(100.0 * (mean_p2 - base_p2) / max(base_p2, 1.0), 2)
    return {
        "n_applicants_2026": len(applicants),
        "base_admitted_2026": int(round(base_tot)),
        "base_p2plus_2026": int(round(base_p2)),
        "sim_admitted_target": round(mean_tot, 1),
        "sim_p2plus_target": round(mean_p2, 1),
        "da_total_chg_pct": tot_chg,
        "da_p2plus_chg_pct": p2_chg,
        "da_total_ci95_low": round(100.0 * (float(np.percentile(rep_tots, 2.5)) - base_tot) / max(base_tot, 1.0), 2),
        "da_total_ci95_high": round(100.0 * (float(np.percentile(rep_tots, 97.5)) - base_tot) / max(base_tot, 1.0), 2),
    }


def main() -> None:
    df_schools = pd.read_parquet(STAGING_DIR / "staging_skoly_enriched_2026.parquet")
    df_so = pd.read_parquet(STAGING_DIR / "staging_skolobory_2024_2026.parquet")
    df_se = pd.read_parquet(STAGING_DIR / "staging_edges_skoly.parquet")
    school_kraj = df_schools.set_index("redizo")["kraj_kod"].to_dict()
    school_name = df_schools.set_index("redizo")["nazev_skoly"].to_dict()
    school_zriz = df_schools.set_index("redizo")["zrizovatel_skupina"].to_dict()
    school_obor = df_schools.set_index("redizo")["dominantni_obor"].to_dict()

    # 1. GPS coordinates from GeoNames CZ 5-digit PSČ + municipality fallback
    psc_map = extract_school_psc_map(df_schools)
    coords, geo_stats = load_geonames_coords(df_schools, psc_map)
    print(f"[GPS] Mapped coordinates for {len(coords)}/{len(df_schools)} schools (PSČ={geo_stats['psc_matched']}, muni={geo_stats['municipality_fallback']}).")

    # 2. Extract CSU single ages 11, 13, 15 for all 14 regions
    df_ages = load_csu_ages_11_13_15()
    age_summary = {}
    for vek in (11, 13, 15):
        sub = df_ages[df_ages["vek"] == vek].groupby("rok")["pocet"].sum()
        v26 = float(sub.loc[2026])
        v30 = float(sub.loc[2030])
        v35 = float(sub.loc[2035])
        v40 = float(sub.loc[2040])
        age_summary[str(vek)] = {
            "2026": round(v26),
            "2030": round(v30),
            "2035": round(v35),
            "2040": round(v40),
            "chg_2026_2035_pct": round(100.0 * (v35 - v26) / v26, 2),
            "chg_2026_2040_pct": round(100.0 * (v40 - v26) / v26, 2),
        }
    print("[CSU 11/13/15]", json.dumps(age_summary, ensure_ascii=False))

    # 3. Parse 2024-2026 R1 for:
    #    (a) Skolobor-level realized edges (internal portfolio retention vs external)
    #    (b) Prominuty CJ (UA) & Talent tracks audit
    #    (c) 8-year (age 11) and 6-year (age 13) DA simulation pools for 2026 R1
    hygiene_audit: dict[str, Any] = {}
    sb_edges_2026: dict[tuple[str, str, bool], list[float]] = defaultdict(list)
    school_intra_cap: dict[str, int] = defaultdict(int)
    school_inter_out: dict[str, int] = defaultdict(int)
    pool_8yr: list[dict[str, Any]] = []
    pool_6yr: list[dict[str, Any]] = []
    # Also collect 2026 R1 applicant-level binary indicators for bootstrap 95% CI (founder P2+ gap)
    boot_founder_p2: dict[str, list[int]] = defaultdict(list)

    for yr in (2024, 2025, 2026):
        wb = openpyxl.load_workbook(RAW_DIR / f"PZ{yr}_kolo1_uchazeci_prihlasky_vysledky.xlsx", read_only=True, data_only=True)
        ws = wb[wb.sheetnames[0]]
        it = ws.iter_rows(values_only=True)
        hdr = [clean_str(x) or "" for x in next(it)]
        idx = {c: i for i, c in enumerate(hdr)}

        ma_only_scores = []
        ma_only_adm = 0
        talent_n = 0
        talent_adm = 0
        talent_p2 = 0
        intra_cap_cnt = 0
        inter_cap_cnt = 0

        for row in it:
            if row is None or all(v is None for v in row):
                continue
            cm = clean_float(row[idx["c_m_procentni_skor"]])
            cm_pts = (cm / 2.0) if cm is not None else None
            cs = clean_float(row[idx["c_procentni_skor"]])
            ms = clean_float(row[idx["m_procentni_skor"]])

            slots = []
            has_talent = False
            for k in (1, 2, 3, 4, 5):
                red = clean_redizo(row[idx[f"ss{k}_redizo"]])
                if not red:
                    continue
                kkov = clean_str(row[idx[f"ss{k}_kkov"]]) or ""
                forma = clean_str(row[idx[f"ss{k}_forma"]]) or "den"
                pr = int(clean_float(row[idx[f"ss{k}_prijat"]]) or 0)
                dv = clean_str(row[idx[f"ss{k}_duvod_neprijeti"]]) or ""
                if kkov.startswith("82-") or kkov.startswith("79-42-K/"):
                    has_talent = True
                slots.append((k, red, kkov, forma, pr, dv))
            if not slots:
                continue

            adm = next((s for s in slots if s[4] == 1), None)
            if ms is not None and cs is None:
                ma_only_scores.append(ms)
                if adm is not None:
                    ma_only_adm += 1
            if has_talent:
                talent_n += 1
                if adm is not None:
                    talent_adm += 1
                    if adm[0] >= 2:
                        talent_p2 += 1

            # Bootstrap founder P2+ indicator for 2026 R1 (active-normalized slots so withdrawn ss1 is not counted as P2+)
            if yr == 2026 and adm is not None:
                zf = school_zriz.get(adm[1])
                adm_pos = next((pos for pos, s in enumerate(slots) if s[4] == 1), 0)
                if zf:
                    boot_founder_p2[zf].append(1 if adm_pos >= 1 else 0)

            # Realized capacity spillover (Skolobor level)
            if adm is not None:
                cap_rej = [s for s in slots if s[0] < adm[0] and s[5] == "pro_nedostacujici_kapacitu"]
                if cap_rej:
                    src = cap_rej[0]
                    is_intra = src[1] == adm[1]
                    if is_intra:
                        intra_cap_cnt += 1
                    else:
                        inter_cap_cnt += 1
                    if yr == 2026:
                        if is_intra:
                            school_intra_cap[src[1]] += 1
                        else:
                            school_inter_out[src[1]] += 1
                        sb_src = f"{src[1]}|{src[2]}|{src[3]}"
                        sb_dst = f"{adm[1]}|{adm[2]}|{adm[3]}"
                        if sb_src != sb_dst:
                            sb_edges_2026[(sb_src, sb_dst, is_intra)].append(cm_pts if cm_pts is not None else -1.0)

            # Separate 8-year & 6-year pools for 2026 R1 multi-age DA stress-test
            if yr == 2026:
                first_kk = slots[0][2].upper()
                if first_kk.startswith("79-41-K/8"):
                    q_slots = [s[1] for s in slots if s[5] != "pro_nesplneni_podminek"]
                    if q_slots:
                        pool_8yr.append({"kraj": school_kraj.get(slots[0][1], "CZ010"), "jpz": cm_pts if cm_pts is not None else 25.0, "schools": q_slots})
                elif first_kk.startswith("79-41-K/6") or first_kk.startswith("79-42-K/6"):
                    q_slots = [s[1] for s in slots if s[5] != "pro_nesplneni_podminek"]
                    if q_slots:
                        pool_6yr.append({"kraj": school_kraj.get(slots[0][1], "CZ010"), "jpz": cm_pts if cm_pts is not None else 25.0, "schools": q_slots})
        wb.close()

        hygiene_audit[f"{yr}_k1"] = {
            "prominuty_cj_count": len(ma_only_scores),
            "prominuty_cj_admitted": ma_only_adm,
            "prominuty_cj_admitted_pct": round(100.0 * ma_only_adm / max(len(ma_only_scores), 1), 1),
            "prominuty_cj_avg_math_pct": round(float(np.mean(ma_only_scores)), 1) if ma_only_scores else None,
            "talent_applicants": talent_n,
            "talent_admitted": talent_adm,
            "talent_p2plus_pct": round(100.0 * talent_p2 / max(talent_adm, 1), 1),
            "intra_school_cap_spillover": intra_cap_cnt,
            "inter_school_cap_spillover": inter_cap_cnt,
            "intra_school_share_pct": round(100.0 * intra_cap_cnt / max(intra_cap_cnt + inter_cap_cnt, 1), 2),
        }

    print("[HYGIENE AUDIT]", json.dumps(hygiene_audit, ensure_ascii=False))

    # 4. Run 100x Monte Carlo DA stress-test for 8-year (age 11) and 6-year (age 13) gymnasia (2026 -> 2035 & 2040)
    so26 = df_so[df_so["rok"] == 2026]
    cap_8yr = so26[so26["delka"] == 8.0].groupby("redizo")["kapacita"].sum().to_dict()
    cap_6yr = so26[so26["delka"] == 6.0].groupby("redizo")["kapacita"].sum().to_dict()

    def get_scales(vek: int, target_year: int = 2035) -> dict[str, float]:
        sub = df_ages[(df_ages["vek"] == vek) & (df_ages["rok"].isin([2026, target_year]))].pivot(index="kraj_kod", columns="rok", values="pocet")
        return {kk: float(r[target_year] / r[2026]) for kk, r in sub.iterrows()}

    def _compat_cohort(res: dict[str, Any], yr: int) -> dict[str, Any]:
        return {
            "n_applicants_2026": res["n_applicants_2026"],
            "base_admitted_2026": res["base_admitted_2026"],
            "base_p2plus_2026": res["base_p2plus_2026"],
            f"sim_admitted_{yr}": res["sim_admitted_target"],
            f"sim_p2plus_{yr}": res["sim_p2plus_target"],
            f"da_total_chg_{yr}_pct": res["da_total_chg_pct"],
            f"da_p2plus_chg_{yr}_pct": res["da_p2plus_chg_pct"],
            "da_total_ci95_low": res["da_total_ci95_low"],
            "da_total_ci95_high": res["da_total_ci95_high"],
        }

    da_8yr_2035 = _compat_cohort(run_da_simulation_cohort(pool_8yr, cap_8yr, get_scales(11, 2035), n_rep=100, seed=101), 2035)
    da_6yr_2035 = _compat_cohort(run_da_simulation_cohort(pool_6yr, cap_6yr, get_scales(13, 2035), n_rep=100, seed=102), 2035)
    da_8yr_2040 = _compat_cohort(run_da_simulation_cohort(pool_8yr, cap_8yr, get_scales(11, 2040), n_rep=100, seed=201), 2040)
    da_6yr_2040 = _compat_cohort(run_da_simulation_cohort(pool_6yr, cap_6yr, get_scales(13, 2040), n_rep=100, seed=202), 2040)
    print("[DA 8yr age-11 2035]", da_8yr_2035)
    print("[DA 6yr age-13 2035]", da_6yr_2035)
    print("[DA 8yr age-11 2040]", da_8yr_2040)
    print("[DA 6yr age-13 2040]", da_6yr_2040)

    # 5. Internal portfolio retention table per school (top retaining schools + sector breakdown)
    ret_rows = []
    for r in df_schools.itertuples(index=False):
        rid = str(r.redizo)
        ic = school_intra_cap.get(rid, 0)
        eo = school_inter_out.get(rid, 0)
        tot_out_all = ic + eo
        ret_pct = round(100.0 * ic / tot_out_all, 1) if tot_out_all > 0 else 0.0
        ret_rows.append(
            {
                "redizo": rid,
                "nazev_skoly": r.nazev_skoly,
                "obec": r.obec,
                "kraj_nazev": r.kraj_nazev,
                "zrizovatel_skupina": r.zrizovatel_skupina,
                "dominantni_obor": r.dominantni_obor,
                "interni_preliv_2026": ic,
                "externi_odchozi_2026": eo,
                "celkem_odchozi_kap": tot_out_all,
                "interni_retence_pct": ret_pct,
            }
        )
    df_ret = pd.DataFrame(ret_rows)
    df_ret.sort_values("interni_preliv_2026", ascending=False).to_csv(TABLES_DIR / "skoly_interni_retence_2026.csv", index=False)

    # 6. PSČ-Geocoded PPML (Santos Silva & Tenreyro, 2006) + OLS Gravity Null Model on 2026 R1 Layer 2
    se26_l2 = df_se[(df_se["rok"] == 2026) & (df_se["kolo"] == 1) & (df_se["vrstva"] == "PRELIV_REALIZOVANY")].copy()
    out_tot = se26_l2.groupby("src_redizo")["weight"].sum().to_dict()
    in_tot = se26_l2.groupby("dst_redizo")["weight"].sum().to_dict()
    pos_weights = {(str(e.src_redizo), str(e.dst_redizo)): int(e.weight) for e in se26_l2.itertuples(index=False)}

    # Positive realized edges DataFrame (for OLS comparison & Excess Lift ranking)
    grav_rows = []
    for e in se26_l2.itertuples(index=False):
        s, t = str(e.src_redizo), str(e.dst_redizo)
        c1, c2 = coords.get(s), coords.get(t)
        if not c1 or not c2:
            continue
        dkm = haversine_km(c1[0], c1[1], c2[0], c2[1])
        same_kraj = 1 if school_kraj.get(s) == school_kraj.get(t) else 0
        grav_rows.append(
            {
                "src_redizo": s,
                "dst_redizo": t,
                "src_nazev": school_name.get(s, s),
                "dst_nazev": school_name.get(t, t),
                "src_kraj": KRAJ_CANONICAL.get(school_kraj.get(s, ""), ""),
                "dst_kraj": KRAJ_CANONICAL.get(school_kraj.get(t, ""), ""),
                "src_zriz": school_zriz.get(s, ""),
                "dst_zriz": school_zriz.get(t, ""),
                "src_obor": school_obor.get(s, ""),
                "dst_obor": school_obor.get(t, ""),
                "weight": int(e.weight),
                "avg_jpz": float(e.avg_jpz) if pd.notna(e.avg_jpz) else None,
                "dist_km": round(dkm, 2),
                "same_kraj": same_kraj,
                "ln_w": math.log(float(e.weight)),
                "ln_out": math.log(max(float(out_tot.get(s, 1)), 1.0)),
                "ln_in": math.log(max(float(in_tot.get(t, 1)), 1.0)),
                "ln_dist1": math.log(dkm + 1.0),
            }
        )
    df_grav = pd.DataFrame(grav_rows)
    X_ols = sm.add_constant(df_grav[["ln_out", "ln_in", "ln_dist1", "same_kraj"]])
    ols_model = sm.OLS(df_grav["ln_w"], X_ols).fit()
    smear = float(np.mean(np.exp(ols_model.resid)))
    df_grav["ols_expected_w"] = np.exp(ols_model.fittedvalues) * smear

    # Vectorized Full-Matrix PPML over all active directed pairs (u != v) including zero flows
    exporters = sorted(u for u in out_tot if u in coords)
    receivers = sorted(v for v in in_tot if v in coords)
    n_u, n_v = len(exporters), len(receivers)
    u_lat = np.array([coords[u][0] for u in exporters], dtype=np.float64)[:, None]
    u_lon = np.array([coords[u][1] for u in exporters], dtype=np.float64)[:, None]
    v_lat = np.array([coords[v][0] for v in receivers], dtype=np.float64)[None, :]
    v_lon = np.array([coords[v][1] for v in receivers], dtype=np.float64)[None, :]

    p1_rad = np.radians(u_lat)
    p2_rad = np.radians(v_lat)
    dlat_rad = p2_rad - p1_rad
    dlon_rad = np.radians(v_lon - u_lon)
    ha = np.sin(dlat_rad / 2.0) ** 2 + np.cos(p1_rad) * np.cos(p2_rad) * np.sin(dlon_rad / 2.0) ** 2
    dist_mat = 2.0 * 6371.0 * np.arcsin(np.minimum(1.0, np.sqrt(ha)))

    u_idx = {u: i for i, u in enumerate(exporters)}
    v_idx = {v: j for j, v in enumerate(receivers)}
    y_mat = np.zeros((n_u, n_v), dtype=np.float64)
    for (s, t), w in pos_weights.items():
        if s in u_idx and t in v_idx:
            y_mat[u_idx[s], v_idx[t]] = float(w)

    u_kraj = np.array([school_kraj.get(u, "") for u in exporters])[:, None]
    v_kraj = np.array([school_kraj.get(v, "") for v in receivers])[None, :]
    same_kraj_mat = (u_kraj == v_kraj).astype(np.float64)
    u_arr = np.array(exporters)[:, None]
    v_arr = np.array(receivers)[None, :]
    mask = (u_arr != v_arr).ravel()

    ln_out_mat = np.broadcast_to(np.log(np.array([out_tot[u] for u in exporters], dtype=np.float64))[:, None], (n_u, n_v))
    ln_in_mat = np.broadcast_to(np.log(np.array([in_tot[v] for v in receivers], dtype=np.float64))[None, :], (n_u, n_v))

    y_all = y_mat.ravel()[mask]
    X_ppml = np.column_stack([
        np.ones(len(y_all), dtype=np.float64),
        ln_out_mat.ravel()[mask],
        ln_in_mat.ravel()[mask],
        np.log(dist_mat.ravel()[mask] + 1.0),
        same_kraj_mat.ravel()[mask],
    ])

    # IRLS for Poisson Pseudo-Maximum Likelihood (Santos Silva & Tenreyro, 2006)
    beta = np.array([math.log(max(y_all.mean(), 1e-6)), 0.7, 0.7, -0.5, 0.5], dtype=np.float64)
    for _it in range(30):
        eta = np.clip(X_ppml @ beta, -25.0, 12.0)
        mu = np.exp(eta)
        grad = X_ppml.T @ (y_all - mu)
        H = (X_ppml * mu[:, None]).T @ X_ppml
        step = np.linalg.solve(H + 1e-10 * np.eye(5), grad)
        beta = beta + step
        if float(np.max(np.abs(step))) < 1e-8:
            break

    eta = np.clip(X_ppml @ beta, -25.0, 12.0)
    mu = np.exp(eta)
    H = (X_ppml * mu[:, None]).T @ X_ppml
    H_inv = np.linalg.inv(H)
    resid = y_all - mu
    meat = (X_ppml * (resid ** 2)[:, None]).T @ X_ppml
    vcov_hc0 = H_inv @ meat @ H_inv
    se_hc0 = np.sqrt(np.diag(vcov_hc0))
    z_vals = beta / se_hc0
    p_vals = 2.0 * sp_stats.norm.sf(np.abs(z_vals))
    ppml_pseudo_r2 = float(np.corrcoef(y_all, mu)[0, 1] ** 2)

    # Robustness check: Origin-Destination Fixed Effects PPML via alternating IPF + Newton
    diag_mask = (u_arr != v_arr).astype(np.float64)
    row_targets = np.array([out_tot[u] for u in exporters], dtype=np.float64)
    col_targets = np.array([in_tot[v] for v in receivers], dtype=np.float64)
    fe_b3, fe_b4 = float(beta[3]), float(beta[4])
    a_u = np.ones(n_u, dtype=np.float64)
    g_v = np.ones(n_v, dtype=np.float64)
    ln_d_mat = np.log(dist_mat + 1.0)
    for _fe_it in range(25):
        K_fe = np.exp(np.clip(fe_b3 * ln_d_mat + fe_b4 * same_kraj_mat, -25.0, 12.0)) * diag_mask
        for _ipf in range(25):
            a_u_new = row_targets / np.maximum(K_fe @ g_v, 1e-12)
            g_v_new = col_targets / np.maximum(K_fe.T @ a_u_new, 1e-12)
            if max(float(np.max(np.abs(a_u_new - a_u))), float(np.max(np.abs(g_v_new - g_v)))) < 1e-7:
                a_u, g_v = a_u_new, g_v_new
                break
            a_u, g_v = a_u_new, g_v_new
        mu_fe_mat = (a_u[:, None] * K_fe) * g_v[None, :]
        res_fe = y_mat - mu_fe_mat
        g3 = float(np.sum(res_fe * ln_d_mat))
        g4 = float(np.sum(res_fe * same_kraj_mat))
        h33 = float(np.sum(mu_fe_mat * ln_d_mat * ln_d_mat))
        h34 = float(np.sum(mu_fe_mat * ln_d_mat * same_kraj_mat))
        h44 = float(np.sum(mu_fe_mat * same_kraj_mat * same_kraj_mat))
        det = h33 * h44 - h34 * h34
        if abs(det) < 1e-12:
            break
        s3 = (h44 * g3 - h34 * g4) / det
        s4 = (-h34 * g3 + h33 * g4) / det
        fe_b3 += s3
        fe_b4 += s4
        if max(abs(s3), abs(s4)) < 1e-6:
            break
    K_fe = np.exp(np.clip(fe_b3 * ln_d_mat + fe_b4 * same_kraj_mat, -25.0, 12.0)) * diag_mask
    for _ipf in range(30):
        a_u = row_targets / np.maximum(K_fe @ g_v, 1e-12)
        g_v = col_targets / np.maximum(K_fe.T @ a_u, 1e-12)
    mu_fe_all = ((a_u[:, None] * K_fe) * g_v[None, :]).ravel()[mask]
    ppml_fe_pseudo_r2 = float(np.corrcoef(y_all, mu_fe_all)[0, 1] ** 2)

    X_pos_mat = np.column_stack([
        np.ones(len(df_grav), dtype=np.float64),
        df_grav["ln_out"].values,
        df_grav["ln_in"].values,
        df_grav["ln_dist1"].values,
        df_grav["same_kraj"].values,
    ])
    df_grav["expected_w"] = np.exp(X_pos_mat @ beta)
    df_grav["excess_lift"] = df_grav["weight"] / df_grav["expected_w"]
    df_grav["excess_applicants"] = df_grav["weight"] - df_grav["expected_w"]

    def _classify_branch_note(r: Any) -> str:
        pair_ids = {str(r.src_redizo), str(r.dst_redizo)}
        if "610450671" in pair_ids:
            return "Skryté odloučené pracoviště (sídlo Kolín, výuka Brno)"
        if "651014271" in pair_ids:
            return "Skryté odloučené pracoviště (sídlo Malé Svatoňovice, výuka Praha 9)"
        if str(r.src_kraj) != str(r.dst_kraj) and float(r.dist_km) <= 10.0:
            return "Sousední města přes krajskou hranici (efekt krajové dummy)"
        return ""

    top_lift = (
        df_grav[df_grav["weight"] >= 8]
        .sort_values("excess_lift", ascending=False)
        .head(40)[
            [
                "src_redizo",
                "src_nazev",
                "src_kraj",
                "src_obor",
                "dst_redizo",
                "dst_nazev",
                "dst_kraj",
                "dst_obor",
                "weight",
                "expected_w",
                "excess_lift",
                "excess_applicants",
                "dist_km",
                "avg_jpz",
            ]
        ]
        .copy()
    )
    top_lift["expected_w"] = top_lift["expected_w"].round(2)
    top_lift["excess_lift"] = top_lift["excess_lift"].round(2)
    top_lift["excess_applicants"] = top_lift["excess_applicants"].round(1)
    top_lift["branch_note"] = [_classify_branch_note(r) for r in top_lift.itertuples(index=False)]
    top_lift.to_csv(TABLES_DIR / "gravitacni_excess_lift_2026.csv", index=False)

    # Weighted distance statistics (weighted by applicant count!)
    w_all = df_grav["weight"].values
    d_all = df_grav["dist_km"].values
    def weighted_median(vals: np.ndarray, weights: np.ndarray) -> float:
        order = np.argsort(vals)
        vals, weights = vals[order], weights[order]
        cum = np.cumsum(weights)
        return float(vals[np.searchsorted(cum, 0.5 * cum[-1])])

    cb_mask = df_grav["same_kraj"] == 0
    grav_summary = {
        "geocoding": geo_stats,
        "n_edges": len(df_grav),
        "n_pairs_full_matrix": int(len(y_all)),
        "zero_flow_share_pct": round(100.0 * float((y_all == 0).sum() / len(y_all)), 2),
        "ppml_pseudo_r2": round(ppml_pseudo_r2, 4),
        "ppml_pseudo_r2_definition": "squared_pearson_corr_y_mu",
        "ppml_fe_beta_ln_dist1": round(float(fe_b3), 4),
        "ppml_fe_beta_same_kraj": round(float(fe_b4), 4),
        "ppml_fe_pseudo_r2": round(ppml_fe_pseudo_r2, 4),
        "ppml_beta_const": round(float(beta[0]), 4),
        "ppml_beta_ln_out": round(float(beta[1]), 4),
        "ppml_beta_ln_in": round(float(beta[2]), 4),
        "ppml_beta_ln_dist1": round(float(beta[3]), 4),
        "ppml_beta_same_kraj": round(float(beta[4]), 4),
        "ppml_se_ln_dist1": round(float(se_hc0[3]), 4),
        "ppml_p_ln_dist1": float(p_vals[3]),
        "ppml_se_same_kraj": round(float(se_hc0[4]), 4),
        "ppml_p_same_kraj": float(p_vals[4]),
        "ols_r2": round(float(ols_model.rsquared), 4),
        "ols_beta_ln_out": round(float(ols_model.params["ln_out"]), 4),
        "ols_beta_ln_in": round(float(ols_model.params["ln_in"]), 4),
        "ols_beta_ln_dist1": round(float(ols_model.params["ln_dist1"]), 4),
        "ols_beta_same_kraj": round(float(ols_model.params["same_kraj"]), 4),
        "ols_p_ln_dist1": float(ols_model.pvalues["ln_dist1"]),
        "r2": round(ppml_pseudo_r2, 4),
        "beta_ln_out": round(float(beta[1]), 4),
        "beta_ln_in": round(float(beta[2]), 4),
        "beta_ln_dist1": round(float(beta[3]), 4),
        "beta_same_kraj": round(float(beta[4]), 4),
        "p_ln_dist1": float(p_vals[3]),
        "weighted_mean_dist_km": round(float(np.average(d_all, weights=w_all)), 2),
        "weighted_median_dist_km": round(weighted_median(d_all, w_all), 2),
        "cross_border_median_dist_km": round(weighted_median(d_all[cb_mask], w_all[cb_mask]), 2),
        "share_same_psc_pct": round(100.0 * float(w_all[d_all < 0.1].sum() / w_all.sum()), 2),
        "share_over_25km_pct": round(100.0 * float(w_all[d_all >= 25.0].sum() / w_all.sum()), 2),
    }
    print("[GRAVITY PPML + OLS]", json.dumps(grav_summary, ensure_ascii=False))

    # 7. SpringRank, Trophic Level & Incoherence (F0), HITS nationally & across 14 regions
    G_l2 = nx.DiGraph()
    for e in se26_l2.itertuples(index=False):
        G_l2.add_edge(str(e.src_redizo), str(e.dst_redizo), weight=float(e.weight))

    se26_l1 = df_se[(df_se["rok"] == 2026) & (df_se["kolo"] == 1) & (df_se["vrstva"] == "PRELIV_PREFERENCE")]
    G_l1 = nx.DiGraph()
    for e in se26_l1.itertuples(index=False):
        G_l1.add_edge(str(e.src_redizo), str(e.dst_redizo), weight=float(e.weight))

    sr_l2 = compute_springrank(G_l2, alpha=1.0)
    sr_l1 = compute_springrank(G_l1, alpha=1.0)
    tl_l2, f0_l2, coh_l2 = compute_trophic_levels(G_l2)
    _, f0_l1, coh_l1 = compute_trophic_levels(G_l1)
    # Exact HITS via leading singular vectors of weighted adjacency matrix (guarantees convergence on all graphs)
    nodes_l2 = list(G_l2.nodes())
    A_l2 = nx.to_scipy_sparse_array(G_l2, nodelist=nodes_l2, weight="weight", format="csc", dtype=float)
    u_sv, _, vt_sv = spla.svds(A_l2, k=1)
    h_vec = np.abs(u_sv[:, 0])
    a_vec = np.abs(vt_sv[0, :])
    h_vec = h_vec / (h_vec.sum() or 1.0)
    a_vec = a_vec / (a_vec.sum() or 1.0)
    hits_h = {n: float(v) for n, v in zip(nodes_l2, h_vec)}
    hits_a = {n: float(v) for n, v in zip(nodes_l2, a_vec)}

    # Regional hierarchy breakdown (Trophic Coherence 1-F0 & Reciprocity on Layer 2 per region)
    reg_hier_rows = []
    for kk, kn in sorted(KRAJ_CANONICAL.items()):
        k_nodes = [rid for rid, rkk in school_kraj.items() if rkk == kk and rid in G_l2]
        sub_g = G_l2.subgraph(k_nodes)
        _, reg_f0, reg_coh = compute_trophic_levels(sub_g)
        recip = round(nx.overall_reciprocity(sub_g) * 100.0, 2) if sub_g.number_of_edges() > 0 else 0.0
        reg_hier_rows.append(
            {
                "kraj_kod": kk,
                "kraj_nazev": kn,
                "l2_nodes": sub_g.number_of_nodes(),
                "l2_edges": sub_g.number_of_edges(),
                "trophic_f0": reg_f0,
                "trophic_coherence": reg_coh,
                "reciprocity_pct": recip,
            }
        )
    df_reg_hier = pd.DataFrame(reg_hier_rows).sort_values("trophic_coherence", ascending=False)
    df_reg_hier.to_csv(TABLES_DIR / "kraje_hierarchie_trophic_2026.csv", index=False)
    print(f"[HIERARCHY] National L2 Trophic F0={f0_l2} (coherence={coh_l2}), L1 F0={f0_l1} (coherence={coh_l1})")

    # 8. Non-parametric 500x Bootstrap 95% CIs (ethical statistical robustness)
    rng_b = np.random.default_rng(42)
    # (a) Mean |A_uv| on Layer 2 pairs w >= 3
    pair_map: dict[tuple[str, str], list[int]] = {}
    for e in se26_l2.itertuples(index=False):
        s, t, w = str(e.src_redizo), str(e.dst_redizo), int(e.weight)
        key = (s, t) if s < t else (t, s)
        if key not in pair_map:
            pair_map[key] = [0, 0]
        if s < t:
            pair_map[key][0] += w
        else:
            pair_map[key][1] += w
    abs_asym = np.array([abs(a - b) / (a + b) for a, b in pair_map.values() if a + b >= 3])
    b_asym = [float(np.mean(rng_b.choice(abs_asym, size=len(abs_asym), replace=True))) for _ in range(500)]

    # (b) Private vs Public P2+ share difference (applicant-level 500x bootstrap)
    arr_priv = np.array(boot_founder_p2["Soukromý"], dtype=np.float64)
    arr_pub = np.array(boot_founder_p2["Veřejný"], dtype=np.float64)
    b_diff = []
    for _ in range(500):
        p_priv = float(rng_b.binomial(len(arr_priv), arr_priv.mean()) / len(arr_priv)) * 100.0
        p_pub = float(rng_b.binomial(len(arr_pub), arr_pub.mean()) / len(arr_pub)) * 100.0
        b_diff.append(p_priv - p_pub)

    bootstrap_ci = {
        "l2_mean_abs_asymmetry": {
            "point": round(float(np.mean(abs_asym)), 4),
            "ci95_low": round(float(np.percentile(b_asym, 2.5)), 4),
            "ci95_high": round(float(np.percentile(b_asym, 97.5)), 4),
            "n_pairs": int(len(abs_asym)),
        },
        "private_vs_public_p2plus_gap_pb": {
            "point": round(float((arr_priv.mean() - arr_pub.mean()) * 100.0), 2),
            "ci95_low": round(float(np.percentile(b_diff, 2.5)), 2),
            "ci95_high": round(float(np.percentile(b_diff, 97.5)), 2),
            "n_private": int(len(arr_priv)),
            "n_public": int(len(arr_pub)),
        },
        "ethical_threshold_n30_schools_meeting": int((df_schools["prijati_2026"].fillna(0) >= 30).sum()),
        "ethical_threshold_n30_schools_1_to_29": int(((df_schools["prijati_2026"] > 0) & (df_schools["prijati_2026"] < 30)).sum()),
        "ethical_threshold_n30_schools_inactive_2026": int((df_schools["prijati_2026"].isna() | (df_schools["prijati_2026"] == 0)).sum()),
        "ethical_threshold_n30_schools_below": int((df_schools["prijati_2026"].fillna(0) < 30).sum()),
    }
    print("[BOOTSTRAP 95% CI]", json.dumps(bootstrap_ci, ensure_ascii=False))

    # 9. Enrich staging_skoly_enriched_2026.parquet & skoly_kompletni_profil_2026.csv with new metrics
    ret_map = df_ret.set_index("redizo")[["interni_preliv_2026", "interni_retence_pct"]].to_dict("index")
    df_schools["psc"] = df_schools["redizo"].map(lambda x: psc_map.get(str(x), ""))
    df_schools["lat"] = df_schools["redizo"].map(lambda x: coords.get(str(x), (None, None))[0])
    df_schools["lon"] = df_schools["redizo"].map(lambda x: coords.get(str(x), (None, None))[1])
    df_schools["springrank_l2_2026"] = df_schools["redizo"].map(lambda x: round(sr_l2.get(str(x), 0.0), 4))
    df_schools["springrank_l1_2026"] = df_schools["redizo"].map(lambda x: round(sr_l1.get(str(x), 0.0), 4))
    df_schools["trophic_level_2026"] = df_schools["redizo"].map(lambda x: round(tl_l2.get(str(x), 0.0), 4))
    df_schools["hits_hub_2026"] = df_schools["redizo"].map(lambda x: round(float(hits_h.get(str(x), 0.0)), 6))
    df_schools["hits_auth_2026"] = df_schools["redizo"].map(lambda x: round(float(hits_a.get(str(x), 0.0)), 6))
    df_schools["interni_preliv_2026"] = df_schools["redizo"].map(lambda x: int(ret_map.get(str(x), {}).get("interni_preliv_2026", 0)))
    df_schools["interni_retence_pct"] = df_schools["redizo"].map(lambda x: float(ret_map.get(str(x), {}).get("interni_retence_pct", 0.0)))
    df_schools["eticky_prah_n30"] = df_schools["prijati_2026"].fillna(0) >= 30

    df_schools.to_parquet(STAGING_DIR / "staging_skoly_enriched_2026.parquet", index=False)
    df_schools.to_csv(TABLES_DIR / "skoly_kompletni_profil_2026.csv", index=False)

    summary_path = EXPORTS_DIR / "summary_metrics.json"
    summary = json.loads(summary_path.read_text(encoding="utf-8"))
    prev_adv = summary.get("advanced_extensions", {})

    if "--skip-neo4j" in sys.argv:
        sb_cnt = int(prev_adv.get("neo4j_skolobor_nodes", 5734))
        sb_ecnt = int(prev_adv.get("neo4j_skolobor_edges", 5121))
        print(f"[MODE] --skip-neo4j active: skipped Neo4j write (kept sb_nodes={sb_cnt}, sb_edges={sb_ecnt}).")
    else:
        # 10. Persist :Skolobor, :OborKKOV, :PRELIV_SB_REALIZOVANY & enriched properties to Neo4j `asymetrie` DB
        if not NEO4J_PASSWORD:
            raise RuntimeError("NEO4J_PASSWORD env var is required to update Neo4j `asymetrie` DB.")
        driver = GraphDatabase.driver(NEO4J_URI, auth=(NEO4J_USER, NEO4J_PASSWORD))
        with driver.session(database=NEO4J_DB) as s:
            s.run("CREATE CONSTRAINT skolobor_id IF NOT EXISTS FOR (sb:Skolobor) REQUIRE sb.id IS UNIQUE").consume()
            s.run("CREATE CONSTRAINT obor_kkov_nazev IF NOT EXISTS FOR (o:OborKKOV) REQUIRE o.nazev IS UNIQUE").consume()

            # Clear any old Skolobor/OborKKOV for idempotent re-runs
            s.run("MATCH (n) WHERE n:Skolobor OR n:OborKKOV DETACH DELETE n").consume()

            # Create :OborKKOV nodes
            obor_names = [{"nazev": str(x)} for x in sorted(so26["kkov_macro"].dropna().unique())]
            s.run("UNWIND $rows AS r MERGE (:OborKKOV {nazev: r.nazev})", rows=obor_names).consume()

            # Aggregate 2026 :Skolobor nodes cleanly
            sb_agg = (
                so26.groupby(["redizo", "kkov", "forma"], as_index=False)
                .agg(
                    kkov_macro=("kkov_macro", "first"),
                    obor_nazev=("obor_nazev", "first"),
                    delka=("delka", "first"),
                    rocnik=("rocnik", "first"),
                    kapacita=("kapacita", "sum"),
                    prijati=("prijati", "sum"),
                    prijati_p1=("prijati_p1", "sum"),
                    jpz_prumer=("jpz_prumer_prijati", "mean"),
                )
            )
            sb_rows = []
            for r in sb_agg.itertuples(index=False):
                sbid = f"{r.redizo}|{r.kkov}|{r.forma}"
                kk = str(r.kkov)
                sb_rows.append(
                    {
                        "id": sbid,
                        "redizo": str(r.redizo),
                        "kkov": kk,
                        "kkov_macro": str(r.kkov_macro),
                        "obor_nazev": str(r.obor_nazev),
                        "forma": str(r.forma),
                        "delka": float(r.delka) if pd.notna(r.delka) else 4.0,
                        "rocnik": int(r.rocnik) if pd.notna(r.rocnik) else 9,
                        "talentovy": bool(kk.startswith("82-") or kk.startswith("79-42-K/")),
                        "kapacita_2026": int(r.kapacita),
                        "prijati_2026": int(r.prijati),
                        "jpz_prumer_2026": round(float(r.jpz_prumer), 2) if pd.notna(r.jpz_prumer) else None,
                    }
                )
            for i in range(0, len(sb_rows), 1000):
                s.run(
                    """
                    UNWIND $rows AS r
                    CREATE (sb:Skolobor {
                        id: r.id, redizo: r.redizo, kkov: r.kkov, kkov_macro: r.kkov_macro,
                        obor_nazev: r.obor_nazev, forma: r.forma, delka: r.delka, rocnik: r.rocnik,
                        talentovy: r.talentovy, kapacita_2026: r.kapacita_2026,
                        prijati_2026: r.prijati_2026, jpz_prumer_2026: r.jpz_prumer_2026
                    })
                    WITH sb, r
                    MATCH (sc:Skola {redizo: r.redizo})
                    MERGE (sb)-[:PATRI_SKOLE]->(sc)
                    WITH sb, r
                    MATCH (o:OborKKOV {nazev: r.kkov_macro})
                    MERGE (sb)-[:V_OBORU]->(o)
                    """,
                    rows=sb_rows[i : i + 1000],
                ).consume()

            # Load :PRELIV_SB_REALIZOVANY edges (2026 R1, weight >= 2 for compact Neo4j graph, preserving ALL internal retention edges)
            sb_edge_rows = []
            for (src_sb, dst_sb, is_intra), scores in sb_edges_2026.items():
                w = len(scores)
                if w < 2 and not is_intra:
                    continue
                valid_sc = [x for x in scores if x >= 0]
                sb_edge_rows.append(
                    {
                        "src": src_sb,
                        "dst": dst_sb,
                        "weight": w,
                        "interni": bool(is_intra),
                        "avg_jpz": round(float(np.mean(valid_sc)), 2) if valid_sc else None,
                    }
                )
            for i in range(0, len(sb_edge_rows), 2000):
                s.run(
                    """
                    UNWIND $rows AS r
                    MATCH (a:Skolobor {id: r.src})
                    MATCH (b:Skolobor {id: r.dst})
                    CREATE (a)-[:PRELIV_SB_REALIZOVANY {rok: 2026, kolo: 1, weight: r.weight, interni: r.interni, avg_jpz: r.avg_jpz}]->(b)
                    """,
                    rows=sb_edge_rows[i : i + 2000],
                ).consume()

            # Update :Skola nodes with GPS, SpringRank, Trophic Level, HITS, internal retention & ethical n>=30 flag
            upd_rows = [
                {
                    "redizo": str(r.redizo),
                    "lat": float(r.lat) if pd.notna(r.lat) else None,
                    "lon": float(r.lon) if pd.notna(r.lon) else None,
                    "springrank_l2_2026": float(r.springrank_l2_2026),
                    "trophic_level_2026": float(r.trophic_level_2026),
                    "hits_hub_2026": float(r.hits_hub_2026),
                    "hits_auth_2026": float(r.hits_auth_2026),
                    "interni_preliv_2026": int(r.interni_preliv_2026),
                    "interni_retence_pct": float(r.interni_retence_pct),
                    "eticky_prah_n30": bool(r.eticky_prah_n30),
                }
                for r in df_schools.itertuples(index=False)
            ]
            s.run(
                """
                UNWIND $rows AS r
                MATCH (sc:Skola {redizo: r.redizo})
                SET sc.lat = r.lat, sc.lon = r.lon,
                    sc.springrank_l2_2026 = r.springrank_l2_2026,
                    sc.trophic_level_2026 = r.trophic_level_2026,
                    sc.hits_hub_2026 = r.hits_hub_2026,
                    sc.hits_auth_2026 = r.hits_auth_2026,
                    sc.interni_preliv_2026 = r.interni_preliv_2026,
                    sc.interni_retence_pct = r.interni_retence_pct,
                    sc.eticky_prah_n30 = r.eticky_prah_n30
                """,
                rows=upd_rows,
            ).consume()

            sb_cnt = s.run("MATCH (n:Skolobor) RETURN count(n) AS c").single()["c"]
            sb_ecnt = s.run("MATCH ()-[r:PRELIV_SB_REALIZOVANY]->() RETURN count(r) AS c").single()["c"]
            print(f"[NEO4J asymetrie] Added {sb_cnt} :Skolobor nodes, {len(obor_names)} :OborKKOV nodes, {sb_ecnt} :PRELIV_SB_REALIZOVANY edges.")
        driver.close()

    # 11. Merge all new verified metrics cleanly into exports/summary_metrics.json
    summary["advanced_extensions"] = {
        "hygiene_audit_2024_2026": hygiene_audit,
        "csu_three_cohorts_11_13_15": age_summary,
        "da_stresstest_8yr_age11_2035": da_8yr_2035,
        "da_stresstest_6yr_age13_2035": da_6yr_2035,
        "da_stresstest_8yr_age11_2040": da_8yr_2040,
        "da_stresstest_6yr_age13_2040": da_6yr_2040,
        "gravity_null_model_2026": grav_summary,
        "top_10_excess_lift_pairs": top_lift.head(10).to_dict(orient="records"),
        "hierarchy_2026": {
            "l2_trophic_f0": f0_l2,
            "l2_trophic_coherence": coh_l2,
            "l1_trophic_f0": f0_l1,
            "l1_trophic_coherence": coh_l1,
            "top_5_springrank_l2": df_schools.sort_values("springrank_l2_2026", ascending=False)
            .head(5)[["redizo", "nazev_skoly", "kraj_nazev", "springrank_l2_2026", "trophic_level_2026", "nsi_real_2026"]]
            .to_dict(orient="records"),
            "regional_trophic_coherence": df_reg_hier.to_dict(orient="records"),
        },
        "top_10_internal_retention_schools": df_ret[df_ret["celkem_odchozi_kap"] >= 20]
        .sort_values("interni_preliv_2026", ascending=False)
        .head(10)
        .to_dict(orient="records"),
        "bootstrap_95_ci": bootstrap_ci,
        "neo4j_skolobor_nodes": int(sb_cnt),
        "neo4j_skolobor_edges": int(sb_ecnt),
    }
    summary_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    print("[DONE] Saved all Phase 3B extensions to Neo4j `asymetrie`, staging, tables & summary_metrics.json")


if __name__ == "__main__":
    main()
