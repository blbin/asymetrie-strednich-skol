"""Phase 2: Fetch and SHA-256 audit primary CERMAT (2017-2026) and CSU open datasets.

Strictly separates raw immutable downloads (data/raw/) from staging outputs (data/staging/).
"""

from __future__ import annotations

import hashlib
import json
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx
import openpyxl

ROOT = Path(__file__).resolve().parents[1]
RAW_DIR = ROOT / "data" / "raw"
STAGING_DIR = ROOT / "data" / "staging"
RAW_DIR.mkdir(parents=True, exist_ok=True)
STAGING_DIR.mkdir(parents=True, exist_ok=True)

CERMAT_BASE = "https://data.cermat.cz"

CERMAT_FILES: list[tuple[str, str]] = [
    # Individual applicant microdata (2024-2026, Round 1 & Round 2)
    ("PZ2024_kolo1_uchazeci_prihlasky_vysledky.xlsx", "/files/JPZ-polozkova-data/2024/Uchazeci/PZ2024_kolo1_uchazeci_prihlasky_vysledky.xlsx"),
    ("PZ2024_kolo2_uchazeci_prihlasky_vysledky.xlsx", "/files/JPZ-polozkova-data/2024/Uchazeci/PZ2024_kolo2_uchazeci_prihlasky_vysledky.xlsx"),
    ("PZ2025_kolo1_uchazeci_prihlasky_vysledky.xlsx", "/files/JPZ-polozkova-data/2025/Uchazeci/PZ2025_kolo1_uchazeci_prihlasky_vysledky.xlsx"),
    ("PZ2025_kolo2_uchazeci_prihlasky_vysledky.xlsx", "/files/JPZ-polozkova-data/2025/Uchazeci/PZ2025_kolo2_uchazeci_prihlasky_vysledky.xlsx"),
    ("PZ2026_kolo1_uchazeci_prihlasky_vysledky.xlsx", "/files/JPZ-polozkova-data/2026/Uchazeci/PZ2026_kolo1_uchazeci_prihlasky_vysledky.xlsx"),
    ("PZ2026_kolo2_uchazeci_prihlasky_vysledky.xlsx", "/files/JPZ-polozkova-data/2026/Uchazeci/PZ2026_kolo2_uchazeci_prihlasky_vysledky.xlsx"),
    # School-program capacities, applications & results (2024-2026, Round 1 & 2)
    ("PZ2024_kolo1_skolobory_kapacity.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2024_kolo1_skolobory_kapacity.xlsx"),
    ("PZ2024_kolo2_skolobory_kapacity.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2024_kolo2_skolobory_kapacity.xlsx"),
    ("PZ2025_kolo1_skolobory_kapacity.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2025_kolo1_skolobory_kapacity.xlsx"),
    ("PZ2025_kolo2_skolobory_kapacity.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2025_kolo2_skolobory_kapacity.xlsx"),
    ("PZ2026_kolo1_skolobory_kapacity.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2026_kolo1_skolobory_kapacity.xlsx"),
    ("PZ2026_kolo2_skolobory_kapacity.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2026_kolo2_skolobory_kapacity.xlsx"),
    ("PZ2024_kolo1_skolobory_prihlasky.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2024_kolo1_skolobory_prihlasky.xlsx"),
    ("PZ2025_kolo1_skolobory_prihlasky.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2025_kolo1_skolobory_prihlasky.xlsx"),
    ("PZ2026_kolo1_skolobory_prihlasky.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2026_kolo1_skolobory_prihlasky.xlsx"),
    ("PZ2024_kolo1_skolobory_vysledky.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2024_kolo1_skolobory_vysledky.xlsx"),
    ("PZ2025_kolo1_skolobory_vysledky.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2025_kolo1_skolobory_vysledky.xlsx"),
    ("PZ2026_kolo1_skolobory_vysledky.xlsx", "/files/files/JPZ/agregovana_data_skoly/PZ2026_kolo1_skolobory_vysledky.xlsx"),
    # Official regional/school-type aggregations 2024-2026
    ("PZ2024-2026_agregace_typskoly_region_kapacity.xlsx", "/files/files/JPZ/regionalni_oborove_agregace/PZ2024-2026_agregace_typskoly_region_kapacity.xlsx"),
    ("PZ2024-2026_agregace_typskoly_region_prihlasky.xlsx", "/files/files/JPZ/regionalni_oborove_agregace/PZ2024-2026_agregace_typskoly_region_prihlasky.xlsx"),
    # Historical school-program results (2017-2023)
    ("JPZ2017_skoly-skolobory_vysledky.xlsx", "/files/files/JPZ/agregovana_data_skoly/JPZ2017_skoly-skolobory_vysledky.xlsx"),
    ("JPZ2018_skoly-skolobory_vysledky.xlsx", "/files/files/JPZ/agregovana_data_skoly/JPZ2018_skoly-skolobory_vysledky.xlsx"),
    ("JPZ2019_skoly-skolobory_vysledky.xlsx", "/files/files/JPZ/agregovana_data_skoly/JPZ2019_skoly-skolobory_vysledky.xlsx"),
    ("JPZ2020_skoly-skolobory_vysledky.xlsx", "/files/files/JPZ/agregovana_data_skoly/JPZ2020_skoly-skolobory_vysledky.xlsx"),
    ("JPZ2021_skoly-skolobory_vysledky.xlsx", "/files/files/JPZ/agregovana_data_skoly/JPZ2021_skoly-skolobory_vysledky.xlsx"),
    ("JPZ2022_skoly-skolobory_vysledky.xlsx", "/files/files/JPZ/agregovana_data_skoly/JPZ2022_skoly-skolobory_vysledky.xlsx"),
    ("JPZ2023_skoly-skolobory_vysledky.xlsx", "/files/files/JPZ/agregovana_data_skoly/JPZ2023_skoly-skolobory_vysledky.xlsx"),
]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def download_file(client: httpx.Client, url: str, dest: Path) -> dict[str, Any]:
    if dest.exists() and dest.stat().st_size > 0:
        return {
            "file": dest.name,
            "url": url,
            "bytes": dest.stat().st_size,
            "sha256": sha256_file(dest),
            "status": "cached",
            "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        }
    resp = client.get(url, follow_redirects=True)
    resp.raise_for_status()
    dest.write_bytes(resp.content)
    return {
        "file": dest.name,
        "url": url,
        "bytes": len(resp.content),
        "sha256": sha256_file(dest),
        "last_modified": resp.headers.get("Last-Modified"),
        "status": "downloaded",
        "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
    }


def fetch_csu_async_or_sync(client: httpx.Client, kod: str, fmt: str = "CSV") -> dict[str, Any]:
    """Fetch a CSU DataStat dataset via sync endpoint or official async polling API."""
    ext = "csv" if fmt == "CSV" else "json"
    dest = RAW_DIR / f"csu_{kod}.{ext}"
    base_url = f"https://data.csu.gov.cz/api/dotaz/v1/data/sady/{kod}"
    if dest.exists() and dest.stat().st_size > 0:
        return {
            "file": dest.name,
            "url": f"{base_url}?format={fmt}",
            "bytes": dest.stat().st_size,
            "sha256": sha256_file(dest),
            "status": "cached",
            "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        }

    # Try synchronous first
    r = client.get(base_url, params={"format": fmt})
    if r.status_code == 200 and len(r.content) > 100:
        dest.write_bytes(r.content)
        return {
            "file": dest.name,
            "url": str(r.url),
            "bytes": len(r.content),
            "sha256": sha256_file(dest),
            "status": "downloaded_sync",
            "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
        }

    # Official CSU DataStat async API (POST /api/dotaz/v1/data/sady/{kod}/asynchronne or GET ?asynchronne)
    meta_r = client.get(f"https://data.csu.gov.cz/api/katalog/v1/sady/{kod}")
    err_detail = r.text[:300]
    # Try official CSU async endpoints documented in OpenAPI
    for async_url in [
        f"https://data.csu.gov.cz/api/dotaz/v1/data/sady/{kod}/asynchronne",
        f"https://data.csu.gov.cz/api/dotaz/v1/asynchronne/sady/{kod}",
    ]:
        ar = client.get(async_url, params={"format": fmt})
        if ar.status_code in (200, 201, 202):
            body = ar.json()
            req_id = body.get("id") or body.get("requestId") or body.get("kod")
            if req_id:
                for _ in range(40):
                    time.sleep(1.5)
                    sr = client.get(f"https://data.csu.gov.cz/api/dotaz/v1/asynchronne/{req_id}")
                    if sr.status_code == 200 and "text/csv" in sr.headers.get("content-type", ""):
                        dest.write_bytes(sr.content)
                        return {
                            "file": dest.name,
                            "url": async_url,
                            "bytes": len(sr.content),
                            "sha256": sha256_file(dest),
                            "status": "downloaded_async",
                            "retrieved_at_utc": datetime.now(timezone.utc).isoformat(),
                        }
    return {
        "file": dest.name,
        "url": f"{base_url}?format={fmt}",
        "status": f"error_{r.status_code}",
        "error": err_detail,
        "catalog_meta_status": meta_r.status_code,
    }


def fetch_csu_openapi_and_regional(client: httpx.Client) -> list[dict[str, Any]]:
    """Fetch CSU national + regional demographic projections & education datasets."""
    results: list[dict[str, Any]] = []
    # National projection (single age, 3 variants, 2024-2101)
    results.append(fetch_csu_async_or_sync(client, "OBY02PROJ1A", "JSON_STAT"))
    results.append(fetch_csu_async_or_sync(client, "OBY02PROJ1A", "CSV"))
    # Regional projection summary & single-age regional projection
    results.append(fetch_csu_async_or_sync(client, "OBY02PROJ2", "CSV"))
    results.append(fetch_csu_async_or_sync(client, "OBY02PROJ2A", "CSV"))
    # Education macro stats (secondary schools)
    results.append(fetch_csu_async_or_sync(client, "VZD07", "CSV"))
    results.append(fetch_csu_async_or_sync(client, "VZD01", "CSV"))
    # Regional age structure & commuting
    results.append(fetch_csu_async_or_sync(client, "OBY02E", "CSV"))
    results.append(fetch_csu_async_or_sync(client, "OBY02F", "CSV"))
    return results


def audit_msmt_lkod(client: httpx.Client) -> dict[str, Any]:
    """Audit availability of official MSMT school register endpoints for KIQ-1."""
    checks = {}
    for label, url in [
        ("msmt_isv_rssz", "https://isv.gov.cz/rssz/prehled"),
        ("msmt_legacy_xml", "https://rejstriky.msmt.cz/opendata/vrejcelk.xml"),
        ("cermat_portal", "https://data.cermat.cz/data-a-analyticke-vystupy-jednotna-prijimaci-zkouska/datove-soubory.html"),
        ("dipsy_portal", "https://dipsy.gov.cz/"),
    ]:
        try:
            r = client.get(url, follow_redirects=True, timeout=10.0)
            checks[label] = {
                "url": url,
                "final_url": str(r.url),
                "status_code": r.status_code,
                "content_type": r.headers.get("Content-Type", ""),
                "bytes": len(r.content),
            }
        except Exception as exc:
            checks[label] = {"url": url, "error": str(exc)[:200]}
    return checks


def audit_cermat_microdata() -> dict[str, Any]:
    """Run strict primary audit on all 6 CERMAT 2024-2026 applicant files."""
    summary: dict[str, Any] = {}
    for yr in (2024, 2025, 2026):
        for kolo in (1, 2):
            fname = f"PZ{yr}_kolo{kolo}_uchazeci_prihlasky_vysledky.xlsx"
            path = RAW_DIR / fname
            if not path.exists():
                continue
            wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
            ws = wb[wb.sheetnames[0]]
            rows_iter = ws.iter_rows(values_only=True)
            header = list(next(rows_iter))
            idx = {col: i for i, col in enumerate(header)}
            n_rows = 0
            rocnik_cnt: dict[str, int] = {}
            missing_ss1_with_higher = 0
            duvod_counts: dict[str, int] = {}
            prijat_counts: dict[str, int] = {}
            zriz_counts: dict[str, int] = {}
            has_jpz = 0
            for row in rows_iter:
                if row is None or all(v is None for v in row):
                    continue
                n_rows += 1
                roc = str(row[idx["rocnik"]]) if "rocnik" in idx else "?"
                rocnik_cnt[roc] = rocnik_cnt.get(roc, 0) + 1
                if "c_m_procentni_skor" in idx and row[idx["c_m_procentni_skor"]] is not None:
                    has_jpz += 1
                ss1 = row[idx.get("ss1_redizo", -1)] if "ss1_redizo" in idx else None
                higher_any = any(
                    row[idx[f"ss{k}_redizo"]] is not None
                    for k in (2, 3, 4, 5)
                    if f"ss{k}_redizo" in idx
                )
                if ss1 is None and higher_any:
                    missing_ss1_with_higher += 1
                for k in (1, 2, 3, 4, 5):
                    dk = f"ss{k}_duvod_neprijeti"
                    if dk in idx and row[idx[dk]] is not None:
                        val = str(row[idx[dk]]).strip()
                        duvod_counts[val] = duvod_counts.get(val, 0) + 1
                    pk = f"ss{k}_prijat"
                    if pk in idx and row[idx[pk]] is not None:
                        val = str(row[idx[pk]]).strip()
                        prijat_counts[val] = prijat_counts.get(val, 0) + 1
                    zk = f"ss{k}_zrizovatel"
                    if zk in idx and row[idx[zk]] is not None:
                        val = str(row[idx[zk]]).strip()
                        zriz_counts[val] = zriz_counts.get(val, 0) + 1
            legenda_lines = []
            if "legenda" in wb.sheetnames:
                for lrow in wb["legenda"].iter_rows(values_only=True):
                    if any(lrow):
                        legenda_lines.append([str(x) for x in lrow if x is not None])
            wb.close()
            summary[f"{yr}_k{kolo}"] = {
                "file": fname,
                "columns_count": len(header),
                "columns": header,
                "rows": n_rows,
                "has_jpz_score": has_jpz,
                "rocnik_counts": rocnik_cnt,
                "missing_ss1_with_higher": missing_ss1_with_higher,
                "prijat_counts": prijat_counts,
                "duvod_neprijeti_counts": duvod_counts,
                "zrizovatel_counts": zriz_counts,
                "legenda_notes": legenda_lines[:8],
            }
            print(f"[AUDIT] {fname}: rows={n_rows:,} | cols={len(header)} | missing_ss1={missing_ss1_with_higher} | duvod={duvod_counts}")
    return summary


def main() -> None:
    manifest: dict[str, Any] = {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "cermat": [],
        "csu": [],
        "endpoint_audit": {},
    }
    with httpx.Client(
        timeout=httpx.Timeout(60.0),
        headers={"User-Agent": "Mozilla/5.0 (4IT550-CI-Research/1.0)"},
        follow_redirects=True,
    ) as client:
        for fname, rel_path in CERMAT_FILES:
            url = CERMAT_BASE + rel_path
            try:
                rec = download_file(client, url, RAW_DIR / fname)
                manifest["cermat"].append(rec)
                print(f"[CERMAT] {rec['status']:10s} {rec['bytes']/1e6:6.2f} MB  {fname}")
            except Exception as exc:
                manifest["cermat"].append({"file": fname, "url": url, "status": "error", "error": str(exc)[:200]})
                print(f"[CERMAT] ERROR      {fname}: {exc}")

        csu_recs = fetch_csu_openapi_and_regional(client)
        manifest["csu"] = csu_recs
        for rec in csu_recs:
            sz = rec.get("bytes", 0) / 1e6
            print(f"[CSU]    {rec['status']:15s} {sz:6.2f} MB  {rec['file']} {rec.get('error','')[:80]}")

        manifest["geonames"] = [
            download_file(client, "https://download.geonames.org/export/dump/CZ.zip", RAW_DIR / "geonames_CZ.zip"),
            download_file(client, "https://download.geonames.org/export/zip/CZ.zip", RAW_DIR / "geonames_CZ_postal.zip"),
        ]
        manifest["endpoint_audit"] = audit_msmt_lkod(client)

    (RAW_DIR / "sha256_manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    audit = audit_cermat_microdata()
    (STAGING_DIR / "data_audit_report.json").write_text(
        json.dumps(audit, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("\nSaved sha256_manifest.json and data_audit_report.json successfully.")


if __name__ == "__main__":
    main()
