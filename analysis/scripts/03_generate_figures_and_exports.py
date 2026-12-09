"""Phase 4: Generate dual publication-grade figure sets (9 clean academic figures in
exports/figures/ sized 1:1 to VSE FIS Word template 6.10 in = 15.50 cm @ 300 DPI +
9 standalone editorial figures with headline/subtitle/source in exports/figures_web/
for web/magazine publishing), plus Gephi Lite .gexf, 9 Datawrapper CSVs, and app_data.json.
"""

from __future__ import annotations

import json
import shutil
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Patch
from matplotlib.ticker import FuncFormatter
import networkx as nx
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
STAGING_DIR = ROOT / "data" / "staging"
EXPORTS_DIR = ROOT / "exports"
TABLES_DIR = EXPORTS_DIR / "tables"
FIG_DIR = EXPORTS_DIR / "figures"
FIG_WEB_DIR = EXPORTS_DIR / "figures_web"
GEPHI_DIR = EXPORTS_DIR / "gephi_lite"
DW_DIR = EXPORTS_DIR / "datawrapper_csv"
WEBAPP_PUBLIC = ROOT / "webapp" / "public"

for d in (FIG_DIR, FIG_WEB_DIR, GEPHI_DIR, DW_DIR):
    d.mkdir(parents=True, exist_ok=True)

# Exact printable text width of VSE FIS template (`Word BP a DP_verze_od_LS26.docx`):
# A4 21.0 cm - 2.5 cm left - 2.5 cm right - 0.5 cm gutter = 15.50 cm = 6.102 inches.
PRINT_W = 6.10

PALETTE = {
    "ink": "#141B24",
    "muted": "#4A5568",
    "grid": "#E2E8F0",
    "teal": "#0F4C5C",
    "teal_light": "#2B7A78",
    "terracotta": "#C85A32",
    "amber": "#D98E2B",
    "slate": "#64748B",
    "crimson": "#9E2A2B",
    "sage": "#3D7A5A",
    "bg_panel": "#FAF9F6",
}

ARCHETYPE_COLORS = {
    "Gravitační tahoun": "#0F4C5C",
    "Elitní sběrač přelivu": "#2B7A78",
    "Smíšený / přestupní uzel": "#D98E2B",
    "Stabilní lokální jádro": "#64748B",
    "Záchranná síť": "#C85A32",
}


def setup_mpl() -> None:
    plt.rcParams.update(
        {
            "font.family": "DejaVu Sans",
            "font.size": 8.8,
            "axes.titlesize": 9.8,
            "axes.titleweight": "bold",
            "axes.labelsize": 8.8,
            "xtick.labelsize": 8.2,
            "ytick.labelsize": 8.5,
            "axes.edgecolor": "#CBD2D9",
            "axes.linewidth": 0.75,
            "axes.facecolor": "#FFFFFF",
            "figure.facecolor": "#FFFFFF",
            "text.color": PALETTE["ink"],
            "axes.labelcolor": PALETTE["ink"],
            "xtick.color": PALETTE["muted"],
            "ytick.color": PALETTE["ink"],
            "grid.color": PALETTE["grid"],
            "grid.linewidth": 0.65,
            "legend.frameon": True,
            "legend.facecolor": "#FFFFFF",
            "legend.edgecolor": "#E2E8F0",
            "legend.fontsize": 7.8,
            "svg.fonttype": "none",
        }
    )


def fmt_cz(val: float, decimals: int = 1, suffix: str = "") -> str:
    d = Decimal(str(float(val)))
    if decimals == 0:
        q = int(d.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
        s = f"{q:,}".replace(",", "\u00a0")
    else:
        q = d.quantize(Decimal(f"1e-{decimals}"), rounding=ROUND_HALF_UP)
        s = f"{q:,.{decimals}f}".replace(",", "\u00a0").replace(".", ",")
    return f"{s}{suffix}".replace("-", "−")


def save_fig_dual(
    fig: plt.Figure,
    stem: str,
    *,
    web_title: str,
    web_subtitle: str,
    web_source: str,
) -> None:
    """Save clean academic figure (Word/VSE FIS template) to exports/figures/, then
    expand canvas in exact physical inches to emit editorial web/magazine version
    with top accent bar, headline, subtitle, and source footer to exports/figures_web/.
    """
    # 1. Clean academic print version (6.10 in native width, zero duplicated caption/source)
    fig.savefig(FIG_DIR / f"{stem}.png", dpi=300, facecolor="#FFFFFF")
    fig.savefig(FIG_DIR / f"{stem}.svg", facecolor="#FFFFFF")

    # 2. Editorial web/magazine version preserving exact physical axis heights
    w_web = 6.70
    pad_top = 0.86
    pad_bot = 0.42
    h_old = fig.get_figheight()
    h_new = h_old + pad_top + pad_bot

    orig_positions = [ax.get_position().bounds for ax in fig.axes]
    fig.set_size_inches(w_web, h_new)
    for ax, (x0, y0, w, h) in zip(fig.axes, orig_positions):
        new_y0 = (pad_bot + y0 * h_old) / h_new
        new_h = (h * h_old) / h_new
        ax.set_position([x0, new_y0, w, new_h])

    # Top editorial accent stripe + bold headline + muted subtitle
    y_bar = 1.0 - (0.09 / h_new)
    fig.add_artist(
        plt.Line2D(
            [0.025, 0.975],
            [y_bar, y_bar],
            transform=fig.transFigure,
            color=PALETTE["teal"],
            linewidth=2.2,
        )
    )
    fig.text(
        0.025,
        1.0 - (0.22 / h_new),
        web_title,
        ha="left",
        va="top",
        fontsize=10.6,
        fontweight="bold",
        color="#102A43",
    )
    fig.text(
        0.025,
        1.0 - (0.50 / h_new),
        web_subtitle,
        ha="left",
        va="top",
        fontsize=8.3,
        color=PALETTE["muted"],
    )

    # Bottom subtle divider rule + italic source attribution
    y_rule_bot = 0.30 / h_new
    fig.add_artist(
        plt.Line2D(
            [0.025, 0.975],
            [y_rule_bot, y_rule_bot],
            transform=fig.transFigure,
            color="#E2E8F0",
            linewidth=0.75,
        )
    )
    fig.text(
        0.025,
        0.10 / h_new,
        web_source,
        ha="left",
        va="bottom",
        fontsize=7.3,
        color=PALETTE["muted"],
        style="italic",
    )

    fig.savefig(FIG_WEB_DIR / f"{stem}.png", dpi=300, facecolor="#FFFFFF")
    fig.savefig(FIG_WEB_DIR / f"{stem}.svg", facecolor="#FFFFFF")
    plt.close(fig)
    print(f"[FIG] Saved {stem} -> figures/ (6.10 in clean) + figures_web/ (6.70 in editorial)")


def make_fig3_1_kkov_bilance(df_kkov: pd.DataFrame) -> None:
    """Fig 3.1: Net cross-sector realized spillover balance (top exporters & importers)."""
    fig, ax = plt.subplots(figsize=(PRINT_W, 3.15))
    fig.subplots_adjust(left=0.315, right=0.975, top=0.955, bottom=0.155)

    sub_all = df_kkov[df_kkov["obor_skupina"] != "Nástavbové studium (L/5)"].copy()
    exporters = sub_all[sub_all["cista_bilance_meziobor"] < 0].nsmallest(7, "cista_bilance_meziobor")
    importers = sub_all[sub_all["cista_bilance_meziobor"] > 0].nlargest(6, "cista_bilance_meziobor")
    sub = pd.concat([exporters, importers]).sort_values("cista_bilance_meziobor", ascending=True)

    short_kkov = {
        "Gymnázia (4letá)": "Gymnázia (4letá)",
        "Právo a veřejná správa (68)": "Právo a veř. správa (68)",
        "Zemědělství a veterina (41/43)": "Zemědělství/veterina",
        "Elektrotechnika (26)": "Elektrotechnika (26)",
        "Stavebnictví a geodézie (36)": "Stavebnictví (36)",
        "Lycea (78-42-M)": "Lycea (78-42-M)",
        "Pedagogika a sociální (75)": "Pedagogika/sociální (75)",
        "Učební obory ostatní (H/E)": "Učební ost. (H/E)",
        "Učební obory zemědělství/lesn.": "Učební zeměděl. (H/E)",
        "Strojírenství a technika": "Strojírenství/technika",
        "Gastronomie, obchod a služby": "Gastro, obchod, služby",
        "Učební obory technické (H/E)": "Učební technické (H/E)",
        "Učební obory služby (H/E)": "Učební služby (H/E)",
    }

    y = np.arange(len(sub))
    colors = [PALETTE["teal"] if v < 0 else PALETTE["terracotta"] for v in sub["cista_bilance_meziobor"]]
    ax.barh(y, sub["cista_bilance_meziobor"], color=colors, height=0.70, edgecolor="none")
    ax.axvline(0, color=PALETTE["ink"], linewidth=0.9)
    ax.set_yticks(y)
    ax.set_yticklabels([short_kkov.get(s, s) for s in sub["obor_skupina"]], fontsize=8.3)
    ax.set_xlabel("Čistá mezioborová bilance (příchozí − odchozí přeliv, osoby)")
    ax.xaxis.set_major_formatter(FuncFormatter(lambda x, _: fmt_cz(x, 0)))
    ax.grid(axis="x", linestyle="--", alpha=0.8)
    ax.set_axisbelow(True)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.set_xlim(-4400, 3150)

    for idx_b, (_, row) in enumerate(sub.iterrows()):
        v = float(row["cista_bilance_meziobor"])
        jpz_lbl = row["avg_jpz_out"] if v < 0 else row["avg_jpz_in"]
        txt = f"{'+' if v > 0 else ''}{fmt_cz(v, 0)}"
        if pd.notna(jpz_lbl):
            txt += f" ({fmt_cz(jpz_lbl, 1)}\u00a0b.)"
        if v < 0:
            ax.text(v - 60, idx_b, txt, va="center", ha="right", fontsize=7.8, color=PALETTE["ink"], fontweight="bold" if abs(v) > 450 else "normal")
        else:
            ax.text(v + 60, idx_b, txt, va="center", ha="left", fontsize=7.8, color=PALETTE["ink"], fontweight="bold" if abs(v) > 450 else "normal")

    save_fig_dual(
        fig,
        "fig3_1_kkov_bilance",
        web_title="Čtyřletá gymnázia exportují přetlak, učební obory jej nasávají",
        web_subtitle="Čistá mezioborová bilance realizovaného přelivu (1. kolo 2026; v závorce průměrné JPZ v bodech ze 100)",
        web_source="Zdroj: Vlastní výpočet nad otevřenými daty CERMAT (2026; 1. kolo DiPSy, N = 25 150).",
    )


def make_fig3_2_kkov_toky(df_top_flows: pd.DataFrame) -> None:
    """Fig 3.2: Top 10 cross-sector directed flows colored by avg JPZ score."""
    fig, ax = plt.subplots(figsize=(PRINT_W, 3.85))
    fig.subplots_adjust(left=0.32, right=0.975, top=0.955, bottom=0.315)

    top10 = df_top_flows.head(10).iloc[::-1].copy()
    short_map = {
        "Gymnázia (4letá)": "Gymnázia 4l.",
        "Lycea (78-42-M)": "Lycea",
        "Ekonomika a administrativa (63)": "Ekonomika",
        "Učební obory ostatní (H/E)": "Učební ost.",
        "Učební obory služby (H/E)": "Učební sl.",
        "Elektrotechnika (26)": "Elektro (26)",
        "Učební obory technické (H/E)": "Učební tech.",
        "Strojírenství a technika": "Strojírenství",
        "Zdravotnictví (53)": "Zdravotnictví",
        "Gastronomie, obchod a služby": "Gastro/obch.",
    }
    labels = [f"{short_map.get(r.src_obor, r.src_obor)} → {short_map.get(r.dst_obor, r.dst_obor)}" for r in top10.itertuples()]
    y = np.arange(len(top10))
    cmap = plt.cm.RdYlBu
    norm = plt.Normalize(17.5, 65)
    bar_cols = [cmap(norm(v)) for v in top10["avg_jpz"]]
    ax.barh(y, top10["weight"], color=bar_cols, height=0.68, edgecolor="#FFFFFF", linewidth=0.5)
    ax.set_yticks(y)
    ax.set_yticklabels(labels, fontsize=8.3)
    ax.set_xlabel("Počet přelitých uchazečů (nepřijat kapacitně → přijat níže)")
    ax.grid(axis="x", linestyle="--", alpha=0.8)
    ax.set_axisbelow(True)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.set_xlim(0, 1360)

    for i, r in enumerate(top10.itertuples()):
        ax.text(
            r.weight + 18,
            i,
            f"{fmt_cz(r.weight, 0)}  |  JPZ {fmt_cz(r.avg_jpz, 1)}\u00a0b.",
            va="center",
            ha="left",
            fontsize=7.9,
            color=PALETTE["ink"],
            fontweight="bold" if r.avg_jpz >= 55 else "normal",
        )

    sm = plt.cm.ScalarMappable(cmap=cmap, norm=norm)
    sm.set_array([])
    cax = fig.add_axes([0.32, 0.140, 0.64, 0.030])
    cbar = fig.colorbar(sm, cax=cax, orientation="horizontal")
    cbar.set_label("Průměrný bodový výsledek JPZ (ČJ + MA, 0–100 b.)", fontsize=8.0)
    cbar.ax.tick_params(labelsize=7.8)

    save_fig_dual(
        fig,
        "fig3_2_kkov_top10_toky",
        web_title="Nejsilnější oborové přelivy se ostře dělí podle výsledků JPZ",
        web_subtitle="Deset nejsilnějších mezioborových koridorů realizovaného přelivu (1. kolo 2026)",
        web_source="Zdroj: Vlastní výpočet nad otevřenými daty CERMAT (2026; 1. kolo, Vrstva 2 realizovaný přeliv).",
    )


def make_fig3_3_zrizovatele(df_founder: pd.DataFrame, summary: dict[str, Any]) -> None:
    """Fig 3.3: Structural asymmetry by founder type (split share vs negative DA impact) + stability."""
    fig, (ax_l, ax_r) = plt.subplots(
        1,
        2,
        figsize=(PRINT_W, 3.05),
        gridspec_kw={"width_ratios": [1.0, 1.32], "wspace": 0.28},
    )
    fig.subplots_adjust(left=0.095, right=0.985, top=0.895, bottom=0.275)

    x = np.arange(len(df_founder))
    xlabels = [
        f"{r.zrizovatel_skupina}\n(n = {r.pocet_skol})\nNSI {'+' if r.nsi_agregat > 0 else ''}{fmt_cz(r.nsi_agregat, 2)}"
        for r in df_founder.itertuples()
    ]

    # Left panel: 2026 P2+ share (%)
    b1 = ax_l.bar(x, df_founder["podil_p2plus_2026_pct"], width=0.52, color=PALETTE["teal"])
    for bar in b1:
        h = bar.get_height()
        ax_l.text(
            bar.get_x() + bar.get_width() / 2,
            h + 0.8,
            f"{fmt_cz(h, 1)}\u00a0%",
            ha="center",
            va="bottom",
            fontsize=7.8,
            fontweight="bold",
            color=PALETTE["ink"],
        )
    ax_l.set_title("Podíl přijatých z P2+ (2026)", fontsize=8.8, fontweight="bold", pad=8)
    ax_l.set_xticks(x)
    ax_l.set_xticklabels(xlabels, fontsize=7.2)
    ax_l.set_ylim(0, 38)
    ax_l.set_ylabel("Podíl (%)", fontsize=8.2)
    ax_l.grid(axis="y", linestyle="--", alpha=0.7)
    ax_l.set_axisbelow(True)
    ax_l.spines["top"].set_visible(False)
    ax_l.spines["right"].set_visible(False)

    # Right panel: negative DA 2026 -> 2035 impact downward from 0
    w = 0.34
    b2 = ax_r.bar(
        x - w / 2 - 0.015,
        df_founder["da_zmena_p2plus_2035_pct"],
        width=w,
        color=PALETTE["terracotta"],
        label="Pokles příjmu z P2+ (2035)",
    )
    b3 = ax_r.bar(
        x + w / 2 + 0.015,
        df_founder["da_zmena_2035_pct"],
        width=w,
        color=PALETTE["amber"],
        label="Celkový pokles přijatých (2035)",
    )
    for bars_g in (b2, b3):
        for bar in bars_g:
            v = bar.get_height()
            ax_r.text(
                bar.get_x() + bar.get_width() / 2,
                v - 0.8,
                f"{fmt_cz(v, 1)}\u00a0%",
                ha="center",
                va="top",
                fontsize=7.4,
                color=PALETTE["ink"],
            )
    ax_r.axhline(0, color=PALETTE["ink"], linewidth=0.9)
    ax_r.set_title("Projekce DA 2026 → 2035", fontsize=8.8, fontweight="bold", pad=8)
    ax_r.set_xticks(x)
    ax_r.set_xticklabels([r.zrizovatel_skupina for r in df_founder.itertuples()], fontsize=8.0)
    ax_r.set_ylim(-36.5, 2.2)
    ax_r.yaxis.set_major_formatter(FuncFormatter(lambda y_v, _: fmt_cz(y_v, 0)))
    ax_r.set_ylabel("Změna (%)", fontsize=8.2)
    ax_r.grid(axis="y", linestyle="--", alpha=0.7)
    ax_r.set_axisbelow(True)
    ax_r.spines["top"].set_visible(False)
    ax_r.spines["right"].set_visible(False)
    fig.legend(
        handles=[b2, b3],
        labels=["Pokles příjmu z P2+ (2035)", "Celkový pokles přijatých (2035)"],
        loc="lower center",
        bbox_to_anchor=(0.55, 0.015),
        ncol=2,
        fontsize=7.4,
        framealpha=0.95,
    )

    stab = summary["temporal_stability_2024_2026"]
    ax_r.text(
        0.98,
        0.025,
        f"Stabilita 2024–2026:\n• Prestiž V1 (ρ): {fmt_cz(stab['pr_pref']['rho_2024_2026'], 3)}\n• Pull V2 (ρ): {fmt_cz(stab['pr_pull']['rho_2024_2026'], 3)}\n• Jaccard V2 (w≥5): {fmt_cz(stab['edge_jaccard_w5_PRELIV_REALIZOVANY']['2024_2026'], 3)}",
        transform=ax_r.transAxes,
        va="bottom",
        ha="right",
        fontsize=6.7,
        bbox=dict(boxstyle="round,pad=0.22", fc=PALETTE["bg_panel"], ec="#CBD2D9", lw=0.65),
    )

    save_fig_dual(
        fig,
        "fig3_3_zrizovatele_stabilita",
        web_title="Soukromé školy tlumí přetlak nejvíc – a do roku 2035 ztratí nejvíce",
        web_subtitle="Podíl přijatých z P2+ (2026), projekce DA do roku 2035 a stabilita sítě 2024–2026",
        web_source="Zdroj: Vlastní výpočet nad daty CERMAT (2024–2026) a ČSÚ (130052-24; 100× Monte Carlo DA).",
    )


def make_fig3_4_kraje_bilance(df_kraje: pd.DataFrame) -> None:
    """Fig 3.4: All 14 Czech regions net inter-regional spillover balance (2026 R1)."""
    fig, ax = plt.subplots(figsize=(PRINT_W, 3.20))
    fig.subplots_adjust(left=0.265, right=0.975, top=0.955, bottom=0.145)

    sub = df_kraje.sort_values("l2_cista_bilance", ascending=True).copy()
    y = np.arange(len(sub))
    cols = [PALETTE["teal"] if v < 0 else PALETTE["terracotta"] for v in sub["l2_cista_bilance"]]
    ax.barh(y, sub["l2_cista_bilance"], color=cols, height=0.70)
    ax.axvline(0, color=PALETTE["ink"], linewidth=0.9)
    ax.set_yticks(y)
    ax.set_yticklabels(sub["kraj_nazev"], fontsize=8.4)
    ax.set_xlabel("Čistá mezikrajská bilance přelivu (import − export, osoby)")
    ax.xaxis.set_major_formatter(FuncFormatter(lambda x, _: fmt_cz(x, 0)))
    ax.grid(axis="x", linestyle="--", alpha=0.8)
    ax.set_axisbelow(True)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.set_xlim(-1580, 1140)

    for i, r in enumerate(sub.itertuples()):
        v = r.l2_cista_bilance
        lbl = f"{'+' if v > 0 else ''}{fmt_cz(v, 0)} (V1: {fmt_cz(r.l1_podil_mezikraj_pct, 1)}\u00a0%)"
        if v < 0:
            ax.text(v - 22, i, lbl, va="center", ha="right", fontsize=7.7, color=PALETTE["ink"])
        else:
            ax.text(v + 22, i, lbl, va="center", ha="left", fontsize=7.7, color=PALETTE["ink"])

    save_fig_dual(
        fig,
        "fig3_4_kraje_bilance",
        web_title="Praha a Zlínský kraj přeliv exportují, Středočeský jej přijímá",
        web_subtitle="Čistá mezikrajská bilance realizovaného přelivu 14 krajů ČR (1. kolo 2026; mezikrajsky 12,6 %)",
        web_source="Zdroj: Vlastní výpočet v Neo4j nad otevřenými daty CERMAT (2026; 1. kolo DiPSy).",
    )


def make_fig3_5_kraje_koridory(df_corridors: pd.DataFrame) -> None:
    """Fig 3.5: Top 10 inter-regional corridors colored by JPZ quality."""
    fig, ax = plt.subplots(figsize=(PRINT_W, 3.15))
    fig.subplots_adjust(left=0.31, right=0.975, top=0.95, bottom=0.160)

    topc = df_corridors.head(10).iloc[::-1].copy()
    short_kraj = {
        "Hl. m. Praha": "Praha",
        "Středočeský": "Středočeský",
        "Královéhradecký": "Královéhrad.",
        "Pardubický": "Pardubický",
        "Zlínský": "Zlínský",
        "Olomoucký": "Olomoucký",
        "Moravskoslezský": "Moravskosl.",
        "Jihomoravský": "Jihomorav.",
        "Vysočina": "Vysočina",
        "Ústecký": "Ústecký",
        "Liberecký": "Liberecký",
        "Plzeňský": "Plzeňský",
        "Karlovarský": "Karlovarský",
        "Jihočeský": "Jihočeský",
    }
    y = np.arange(len(topc))
    clabels = [f"{short_kraj.get(r.src_nazev, r.src_nazev)} → {short_kraj.get(r.dst_nazev, r.dst_nazev)}" for r in topc.itertuples()]
    cols = [PALETTE["crimson"] if r.avg_jpz >= 55 else (PALETTE["teal"] if r.avg_jpz >= 46.5 else PALETTE["slate"]) for r in topc.itertuples()]
    ax.barh(y, topc["weight"], color=cols, height=0.68)
    ax.set_yticks(y)
    ax.set_yticklabels(clabels, fontsize=8.3)
    ax.set_xlabel("Počet přelitých uchazečů (Vrstva 2)")
    ax.grid(axis="x", linestyle="--", alpha=0.8)
    ax.set_axisbelow(True)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.set_xlim(0, 1080)

    for i, r in enumerate(topc.itertuples()):
        ax.text(
            r.weight + 14,
            i,
            f"{fmt_cz(r.weight, 0)}  (JPZ {fmt_cz(r.avg_jpz, 1)}\u00a0b.)",
            va="center",
            ha="left",
            fontsize=7.9,
            color=PALETTE["ink"],
            fontweight="bold" if r.weight >= 200 or r.avg_jpz >= 55 else "normal",
        )

    save_fig_dual(
        fig,
        "fig3_5_kraje_koridory",
        web_title="Koridor Praha → Středočeský převyšuje opačný směr 3,6násobně",
        web_subtitle="Deset nejsilnějších mezikrajských koridorů a jejich průměrný výsledek JPZ v bodech (1. kolo 2026)",
        web_source="Zdroj: Vlastní výpočet v Neo4j nad otevřenými daty CERMAT (2026; Vrstva 2 realizovaný přeliv).",
    )


def make_fig3_6_quadrants(df_schools: pd.DataFrame, med_jpz: float) -> int:
    """Fig 3.6: Quadrant scatter of Czech schools (NSI vs Incoming JPZ). Returns plotted n."""
    sub = df_schools[(df_schools["real_in"] + df_schools["real_out"] >= 5) & (df_schools["real_in_jpz"].notna())].copy()
    fig, ax = plt.subplots(figsize=(PRINT_W, 4.05))
    fig.subplots_adjust(left=0.115, right=0.975, top=0.955, bottom=0.275)

    ax.axvspan(0.25, 1.08, ymin=0, ymax=1, color="#0F4C5C", alpha=0.04)
    ax.axvspan(-1.08, -0.25, ymin=(med_jpz - 5) / 95, ymax=1, color="#2B7A78", alpha=0.06)
    ax.axvspan(-1.08, -0.25, ymin=0, ymax=(med_jpz - 5) / 95, color="#C85A32", alpha=0.05)

    for arch, col in ARCHETYPE_COLORS.items():
        grp = sub[sub["archetyp_2026"] == arch]
        if grp.empty:
            continue
        sizes = np.clip(grp["kap_2026"].fillna(30) * 0.28, 12, 165)
        ax.scatter(
            grp["nsi_real_2026"],
            grp["real_in_jpz"],
            s=sizes,
            c=col,
            alpha=0.72,
            edgecolors="#FFFFFF",
            linewidth=0.45,
            label=f"{arch} (n = {len(grp)})",
            zorder=3,
        )

    ax.axvline(0.25, color=PALETTE["teal"], linestyle="--", linewidth=0.85, alpha=0.7)
    ax.axvline(-0.25, color=PALETTE["terracotta"], linestyle="--", linewidth=0.85, alpha=0.7)
    ax.axhline(med_jpz, color=PALETTE["muted"], linestyle=":", linewidth=0.95, alpha=0.85)

    ax.text(1.03, 97.5, "GRAVITAČNÍ TAHOUNI", ha="right", va="top", fontsize=7.8, fontweight="bold", color=PALETTE["teal"])
    ax.text(-1.03, 97.5, "ELITNÍ SBĚRAČI PŘELIVU", ha="left", va="top", fontsize=7.8, fontweight="bold", color=PALETTE["teal_light"])
    ax.text(-1.03, 7.5, "ZÁCHRANNÉ SÍTĚ", ha="left", va="bottom", fontsize=7.8, fontweight="bold", color=PALETTE["terracotta"])
    ax.text(
        1.05,
        med_jpz,
        f"Medián\n{fmt_cz(med_jpz, 1)}\u00a0b.",
        ha="right",
        va="center",
        fontsize=7.2,
        fontweight="bold",
        color=PALETTE["ink"],
        bbox=dict(boxstyle="round,pad=0.20", fc="#FFFFFF", ec="#CBD2D9", lw=0.6, alpha=0.96),
        zorder=6,
    )

    callout_specs = [
        ("600005691", lambda r: f"G. Jana Keplera\n(NSI +{fmt_cz(r['nsi_real_2026'], 2)})", (-102, -10)),
        ("600013626", lambda r: "G. M. Lercha\n(Brno, pull #1)", (-116, 30)),
        ("600005542", lambda r: "Smíchovská SPŠ\n(most #1)", (-108, -36)),
        ("600004775", lambda r: f"OA Vinohradská\n({fmt_cz(r['spillover_dep_2026'] * 100, 0)}\u00a0% z P2+)", (16, 22)),
        ("600005267", lambda r: f"Klasické g. Modřany\n(JPZ {fmt_cz(r['real_in_jpz'], 1)}\u00a0b.)", (20, 26)),
        ("600009301", lambda r: f"SŠ log. Dalovice\n(2035: {fmt_cz(r['da_zmena_2035_pct'], 1)}\u00a0%)", (24, -18)),
    ]
    for red, lbl_fn, (dx, dy) in callout_specs:
        match = sub[sub["redizo"] == red]
        if match.empty:
            continue
        r = match.iloc[0]
        lbl = lbl_fn(r).replace("-", "−")
        ax.annotate(
            lbl,
            xy=(r["nsi_real_2026"], r["real_in_jpz"]),
            xytext=(dx, dy),
            textcoords="offset points",
            fontsize=7.5,
            color=PALETTE["ink"],
            bbox=dict(boxstyle="round,pad=0.22", fc="#FFFFFF", ec="#CBD2D9", alpha=0.94, lw=0.65),
            arrowprops=dict(arrowstyle="-", color=PALETTE["muted"], lw=0.75),
            zorder=5,
        )

    ax.set_xlim(-1.08, 1.08)
    ax.set_ylim(5, 100)
    ax.set_xlabel("Index čistého realizovaného přelivu NSI = (odchozí − příchozí) / (odchozí + příchozí)")
    ax.set_ylabel("Průměrné JPZ příchozího přelivu (body ze 100)")
    ax.grid(True, linestyle="--", alpha=0.7)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.legend(loc="upper center", bbox_to_anchor=(0.48, -0.140), ncol=2, fontsize=7.8, markerscale=0.75, frameon=True)

    save_fig_dual(
        fig,
        "fig3_6_kvadranty_skol",
        web_title="Pět konkurenčních archetypů středních škol v České republice",
        web_subtitle=f"Rozdělení podle směrové asymetrie (NSI) a kvality příchozího přelivu JPZ (n = {len(sub)} škol, 2026)",
        web_source=f"Zdroj: Vlastní výpočet v Neo4j GDS nad daty CERMAT (2026; zobrazeno n = {len(sub)} z N = {len(df_schools)} škol; plocha = kapacita).",
    )
    return len(sub)


def make_fig3_7_demografie(df_hist: pd.DataFrame, df_nat_proj: pd.DataFrame, df_age3: pd.DataFrame) -> None:
    """Fig 3.7: Single-axis Historical JPZ 2017-2023 + CSU 15-yr (OBY02PROJ1A & 130052-24) + CSU 11-yr early cliff."""
    fig, ax1 = plt.subplots(figsize=(PRINT_W, 3.25))
    fig.subplots_adjust(left=0.115, right=0.975, top=0.945, bottom=0.285)

    h4 = df_hist[df_hist["obor_skupina"] == "4LETÉ OBORY"].sort_values("rok")

    piv = df_nat_proj.pivot(index="rok", columns="varianta", values="pocet") / 1000.0
    yrs = piv.index.values
    ax1.bar(h4["rok"], h4["prihlaseni_cj"] / 1000.0, width=0.58, color=PALETTE["amber"], alpha=0.58, label="CERMAT JPZ 4l. 2017–2023 (tis.)", zorder=2)
    ax1.fill_between(yrs, piv["Nízká varianta"], piv["Vysoká varianta"], color=PALETTE["teal"], alpha=0.14, label="ČSÚ 15letí OBY02PROJ1A (nízká–vysoká)", zorder=2)
    ax1.plot(yrs, piv["Střední varianta"], color=PALETTE["teal"], linewidth=2.1, label="ČSÚ 15letí – OBY02PROJ1A střední (tis.)", zorder=4)

    age15 = df_age3[df_age3["vek"] == 15].groupby("rok", as_index=False)["pocet"].sum().sort_values("rok")
    age15 = age15[age15["rok"].between(2024, 2040)]
    ax1.plot(age15["rok"], age15["pocet"] / 1000.0, color="#1D4ED8", linestyle=":", linewidth=2.0, label="ČSÚ 15letí (krajský součet 130052-24)", zorder=4)

    age11 = df_age3[df_age3["vek"] == 11].groupby("rok", as_index=False)["pocet"].sum().sort_values("rok")
    age11 = age11[age11["rok"].between(2024, 2040)]
    ax1.plot(age11["rok"], age11["pocet"] / 1000.0, color=PALETTE["crimson"], linestyle="--", linewidth=1.9, label="ČSÚ 11letí (8letá gymnázia, 130052-24)", zorder=4)

    v15_40_nat = float(piv.loc[2040, "Střední varianta"])
    v15_40_reg = float(age15[age15["rok"] == 2040]["pocet"].iloc[0]) / 1000.0
    v11_35 = float(age11[age11["rok"] == 2035]["pocet"].iloc[0]) / 1000.0
    ax1.scatter([2026, 2035, 2040], [piv.loc[2026, "Střední varianta"], piv.loc[2035, "Střední varianta"], v15_40_nat], color=PALETTE["teal"], s=26, zorder=5)
    ax1.scatter([2040], [v15_40_reg], color="#1D4ED8", s=28, zorder=5)
    ax1.scatter([2035], [v11_35], color=PALETTE["crimson"], s=30, zorder=5)

    ax1.annotate("15letí 2026:\n123,0 tis.", xy=(2026, piv.loc[2026, "Střední varianta"]), xytext=(8, 6), textcoords="offset points", fontsize=7.2, fontweight="bold", color=PALETTE["teal"])
    ax1.annotate("15letí 2035:\n115,2 tis. (−6,4 %)", xy=(2035, piv.loc[2035, "Střední varianta"]), xytext=(-12, 16), textcoords="offset points", ha="right", fontsize=7.2, color=PALETTE["teal"], bbox=dict(boxstyle="round,pad=0.12", fc="#FFFFFF", ec="none", alpha=0.92), arrowprops=dict(arrowstyle="-", color=PALETTE["teal"], lw=0.7), zorder=6)
    ax1.annotate("2040 OBY:\n94,6 tis. (−23,1 %)", xy=(2040, v15_40_nat), xytext=(2040.2, 124.5), textcoords="data", ha="right", fontsize=7.0, color=PALETTE["teal"], bbox=dict(boxstyle="round,pad=0.14", fc="#FFFFFF", ec="none", alpha=0.94), arrowprops=dict(arrowstyle="-", color=PALETTE["teal"], lw=0.7), zorder=6)
    ax1.annotate("2040 (130052-24):\n85,2 tis. (−30,9 %)", xy=(2040, v15_40_reg), xytext=(-4, -26), textcoords="offset points", ha="right", fontsize=7.0, fontweight="bold", color="#1D4ED8", bbox=dict(boxstyle="round,pad=0.12", fc="#FFFFFF", ec="none", alpha=0.92), arrowprops=dict(arrowstyle="-", color="#1D4ED8", lw=0.7), zorder=6)
    ax1.annotate("11letí 2035:\n92,7 tis. (−20,3 %)", xy=(2035, v11_35), xytext=(-26, -24), textcoords="offset points", ha="right", fontsize=7.2, fontweight="bold", color=PALETTE["crimson"], bbox=dict(boxstyle="round,pad=0.14", fc="#FFFFFF", ec="none", alpha=0.92), arrowprops=dict(arrowstyle="-", color=PALETTE["crimson"], lw=0.7), zorder=6)

    ax1.axvspan(2023.6, 2026.4, color=PALETTE["terracotta"], alpha=0.09, zorder=1)
    ax1.text(2025.0, 138.0, "DiPSy\n2024–26", ha="center", va="top", fontsize=7.2, color=PALETTE["terracotta"], fontweight="bold")

    ax1.set_xlim(2016.2, 2041.2)
    ax1.set_ylim(55, 142)
    ax1.set_xlabel("Rok")
    ax1.set_ylabel("Počet osob / uchazečů (tis.)", color=PALETTE["ink"])
    ax1.grid(axis="y", linestyle="--", alpha=0.7)
    ax1.spines["top"].set_visible(False)
    ax1.spines["right"].set_visible(False)
    ax1.legend(loc="upper center", bbox_to_anchor=(0.49, -0.185), ncol=2, fontsize=6.9, framealpha=0.95)

    save_fig_dual(
        fig,
        "fig3_7_demografie_2017_2040",
        web_title="Demografický zlom zasáhne 8letá gymnázia o čtyři roky dříve",
        web_subtitle="Historičtí uchazeči JPZ (2017–2023) a projekce kohort 15letých a 11letých ČSÚ do roku 2040",
        web_source="Zdroj: CERMAT (JPZ 2017–2023, DiPSy 2024–2026) a ČSÚ (DataStat OBY02PROJ1A; krajská projekce 130052-24).",
    )


def make_fig3_8_strestest_kraje(df_kraje: pd.DataFrame) -> None:
    """Fig 3.8: Nonlinear spillover drying across all 14 Czech regions (2026 -> 2035)."""
    fig, ax = plt.subplots(figsize=(PRINT_W, 3.65))
    fig.subplots_adjust(left=0.27, right=0.975, top=0.835, bottom=0.135)

    sub = df_kraje.sort_values("da_zmena_p2plus_2035_pct", ascending=True).copy()
    y = np.arange(len(sub))
    h = 0.27
    ax.barh(y - h, sub["csu_zmena_2026_2035_pct"], height=h, color=PALETTE["slate"], label="Lineární změna kohorty 15letých (ČSÚ)")
    ax.barh(y, sub["da_zmena_prijatych_2035_pct"], height=h, color=PALETTE["teal"], label="Simulace DA: změna všech přijatých")
    ax.barh(y + h, sub["da_zmena_p2plus_2035_pct"], height=h, color=PALETTE["terracotta"], label="Simulace DA: propad přelivu z P2+")
    ax.axvline(0, color=PALETTE["ink"], linewidth=0.9)
    ax.set_yticks(y)
    ax.set_yticklabels(sub["kraj_nazev"], fontsize=8.4)
    ax.set_xlabel("Procentní změna 2026 → 2035 (%)")
    ax.set_xlim(-56, 4.5)
    ax.grid(axis="x", linestyle="--", alpha=0.8)
    ax.set_axisbelow(True)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    ax.legend(loc="upper center", bbox_to_anchor=(0.42, 1.16), ncol=2, fontsize=7.4, frameon=True, framealpha=0.95)

    for i, r in enumerate(sub.itertuples()):
        ax.text(r.da_zmena_p2plus_2035_pct - 0.8, i + h, f"{fmt_cz(r.da_zmena_p2plus_2035_pct, 1)}\u00a0%", va="center", ha="right", fontsize=7.7, color=PALETTE["crimson"], fontweight="bold")

    save_fig_dual(
        fig,
        "fig3_8_strestest_kraje_2035",
        web_title="Přeliv z P2+ vysychá třikrát až pětkrát rychleji než populační ročník",
        web_subtitle="Kontrafaktuální DA simulace poklesu přijatých a příjmu z P2+ napříč 14 kraji (2026 → 2035)",
        web_source="Zdroj: Vlastní 100× Monte Carlo DA simulace nad daty CERMAT (2026) a ČSÚ (Projekce krajů 130052-24).",
    )


def make_fig3_9_strestest_archetypy(df_arch: pd.DataFrame) -> None:
    """Fig 3.9: Nonlinear 2026 -> 2035 impact across 5 school archetypes."""
    fig, ax = plt.subplots(figsize=(PRINT_W, 3.15))
    fig.subplots_adjust(left=0.31, right=0.975, top=0.925, bottom=0.235)

    a_sub = df_arch.sort_values("da_zmena_2035_pct", ascending=True).copy()
    y = np.arange(len(a_sub))
    h = 0.35
    ax.barh(y - h / 2, a_sub["da_zmena_2035_pct"], height=h, color=[ARCHETYPE_COLORS[a] for a in a_sub["archetyp"]])
    ax.barh(y + h / 2, a_sub["da_zmena_p2plus_2035_pct"], height=h, color="#FBEAE5", hatch="///", edgecolor=PALETTE["crimson"], linewidth=0.75)
    ax.axvline(0, color=PALETTE["ink"], linewidth=0.9)
    ax.axvline(-6.36, color=PALETTE["muted"], linestyle="--", linewidth=0.85)
    ax.text(-6.9, len(a_sub) - 0.32, "ČR průměr ČSÚ (−6,4 %)", ha="right", va="bottom", fontsize=7.6, color=PALETTE["muted"], bbox=dict(boxstyle="round,pad=0.14", fc="#FFFFFF", ec="none", alpha=0.9))
    ax.set_yticks(y)
    ax.set_yticklabels([f"{r.archetyp}\n(n = {r.pocet_skol})" for r in a_sub.itertuples()], fontsize=8.2)
    ax.set_xlabel("Simulovaná změna 2026 → 2035 (%)")
    ax.set_xlim(-35, 2.5)
    ax.set_ylim(-0.6, len(a_sub) - 0.05)
    ax.grid(axis="x", linestyle="--", alpha=0.8)
    ax.set_axisbelow(True)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    legend_handles = [
        Patch(facecolor="#334155", edgecolor="none", label="Změna všech přijatých (barva dle archetypu)"),
        Patch(facecolor="#FBEAE5", edgecolor=PALETTE["crimson"], hatch="///", linewidth=0.75, label="Změna přijatých z P2+ (přeliv)"),
    ]
    ax.legend(handles=legend_handles, loc="upper center", bbox_to_anchor=(0.45, -0.225), ncol=2, fontsize=7.3, framealpha=0.95)

    for i, r in enumerate(a_sub.itertuples()):
        ax.text(r.da_zmena_2035_pct - 0.5, i - h / 2, f"{fmt_cz(r.da_zmena_2035_pct, 1)}\u00a0%", va="center", ha="right", fontsize=7.9, fontweight="bold", color=PALETTE["ink"], bbox=dict(boxstyle="round,pad=0.08", fc="#FFFFFF", ec="none", alpha=0.88))
        ax.text(r.da_zmena_p2plus_2035_pct - 0.5, i + h / 2, f"{fmt_cz(r.da_zmena_p2plus_2035_pct, 1)}\u00a0%", va="center", ha="right", fontsize=7.8, color=PALETTE["crimson"])

    save_fig_dual(
        fig,
        "fig3_9_strestest_archetypy_2035",
        web_title="Záchranné sítě ztratí do roku 2035 šestkrát víc žáků než tahouni",
        web_subtitle="Nelineární dopad demografického poklesu na pět archetypů škol (DA simulace, fixní kapacity 2026)",
        web_source="Zdroj: Vlastní 100× Monte Carlo DA simulace nad daty CERMAT (2026) a ČSÚ (Projekce krajů 130052-24).",
    )


def export_gephi_and_datawrapper(
    df_schools: pd.DataFrame,
    df_se: pd.DataFrame,
    df_kraje: pd.DataFrame,
    df_kkov: pd.DataFrame,
    df_founder: pd.DataFrame,
    df_arch: pd.DataFrame,
    df_nat_proj: pd.DataFrame,
    df_corridors: pd.DataFrame,
    df_top_flows: pd.DataFrame,
    df_reg_hier: pd.DataFrame,
    df_grav: pd.DataFrame,
    df_age3: pd.DataFrame,
) -> None:
    """Export Variant C open files: valid GEXF 1.3 for Gephi Lite + 9 UTF-8-BOM CSVs."""
    G = nx.DiGraph()
    se26_l2 = df_se[(df_se["rok"] == 2026) & (df_se["kolo"] == 1) & (df_se["vrstva"] == "PRELIV_REALIZOVANY") & (df_se["weight"] >= 2)]
    active_ids = set(se26_l2["src_redizo"]) | set(se26_l2["dst_redizo"])
    for r in df_schools[df_schools["redizo"].isin(active_ids)].itertuples(index=False):
        G.add_node(
            str(r.redizo),
            label=str(r.nazev_skoly or r.redizo),
            ulice=str(getattr(r, "ulice", "") or ""),
            kraj=str(r.kraj_nazev or ""),
            obec=str(r.obec or ""),
            zrizovatel=str(r.zrizovatel_skupina or ""),
            obor=str(r.dominantni_obor or ""),
            archetyp=str(r.archetyp_2026 or ""),
            kapacita_2026=int(r.kap_2026) if pd.notna(r.kap_2026) else 0,
            real_out=int(r.real_out),
            real_in=int(r.real_in),
            nsi_real=float(r.nsi_real_2026),
            spillover_dep=float(r.spillover_dep_2026),
            pr_pull=float(r.pr_pull_2026) if pd.notna(r.pr_pull_2026) else 0.0,
            pr_sink=float(r.pr_sink_2026) if pd.notna(r.pr_sink_2026) else 0.0,
            springrank=float(getattr(r, "springrank_l2_2026", 0.0) or 0.0),
            trophic_level=float(getattr(r, "trophic_level_2026", 1.0) or 1.0),
            interni_retence_pct=float(getattr(r, "interni_retence_pct", 0.0) or 0.0),
            leiden_comm=int(r.leiden_comm_2026) if pd.notna(r.leiden_comm_2026) else -1,
            da_zmena_2035_pct=float(r.da_zmena_2035_pct) if pd.notna(r.da_zmena_2035_pct) else 0.0,
            eticky_prah_n30=bool(getattr(r, "eticky_prah_n30", False)),
            lat=float(getattr(r, "lat", 0.0) or 0.0),
            lon=float(getattr(r, "lon", 0.0) or 0.0),
        )
    for e in se26_l2.itertuples(index=False):
        if str(e.src_redizo) in G and str(e.dst_redizo) in G:
            G.add_edge(
                str(e.src_redizo),
                str(e.dst_redizo),
                weight=float(e.weight),
                avg_jpz=float(e.avg_jpz) if pd.notna(e.avg_jpz) else 0.0,
            )
    nx.write_gexf(G, GEPHI_DIR / "skoly_preliv_2026.gexf")

    Gk = nx.DiGraph()
    for r in df_kraje.itertuples(index=False):
        Gk.add_node(
            str(r.kraj_kod),
            label=str(r.kraj_nazev),
            cista_bilance=int(r.l2_cista_bilance),
            csu_zmena_2035_pct=float(r.csu_zmena_2026_2035_pct),
            da_zmena_p2plus_2035_pct=float(r.da_zmena_p2plus_2035_pct),
        )
    for r in df_corridors.itertuples(index=False):
        Gk.add_edge(str(r.src_kraj), str(r.dst_kraj), weight=float(r.weight), avg_jpz=float(r.avg_jpz) if pd.notna(r.avg_jpz) else 0.0)
    nx.write_gexf(Gk, GEPHI_DIR / "kraje_koridory_2026.gexf")

    df_kraje.to_csv(DW_DIR / "dw_kraje_14_bilance_a_strestest.csv", index=False, encoding="utf-8-sig")
    df_top_flows.to_csv(DW_DIR / "dw_kkov_sankey_preliv_2026.csv", index=False, encoding="utf-8-sig")
    df_founder.to_csv(DW_DIR / "dw_zrizovatele_asymetrie_2026_2035.csv", index=False, encoding="utf-8-sig")
    df_arch.to_csv(DW_DIR / "dw_archetypy_strestest_2026_2035.csv", index=False, encoding="utf-8-sig")
    df_nat_proj.pivot(index="rok", columns="varianta", values="pocet").reset_index().to_csv(
        DW_DIR / "dw_csu_demografie_cr_2024_2040.csv", index=False, encoding="utf-8-sig"
    )
    df_corridors.to_csv(DW_DIR / "dw_top_koridory_kraje_2026.csv", index=False, encoding="utf-8-sig")
    df_reg_hier.to_csv(DW_DIR / "dw_kraje_hierarchie_trophic_2026.csv", index=False, encoding="utf-8-sig")
    df_grav.to_csv(DW_DIR / "dw_gravitacni_excess_lift_2026.csv", index=False, encoding="utf-8-sig")
    df_age3.groupby(["rok", "vek"], as_index=False)["pocet"].sum().pivot(
        index="rok", columns="vek", values="pocet"
    ).reset_index().rename(columns={11: "vek_11_8lete", 13: "vek_13_6lete", 15: "vek_15_4lete"}).to_csv(
        DW_DIR / "dw_csu_kohorty_11_13_15_2024_2040.csv", index=False, encoding="utf-8-sig"
    )
    n_dw = len(list(DW_DIR.glob("dw_*.csv")))
    print(f"[EXPORTS] GEXF + {n_dw} Datawrapper CSVs refreshed.")


def build_webapp_bundle(
    df_schools: pd.DataFrame,
    df_so: pd.DataFrame,
    df_se: pd.DataFrame,
    df_ke: pd.DataFrame,
    df_oe: pd.DataFrame,
    df_sim: pd.DataFrame,
    df_kraje: pd.DataFrame,
    df_kkov: pd.DataFrame,
    df_founder: pd.DataFrame,
    df_arch: pd.DataFrame,
    df_reg_15: pd.DataFrame,
    df_nat_proj: pd.DataFrame,
    df_reg_hier: pd.DataFrame,
    df_grav: pd.DataFrame,
    df_age3: pd.DataFrame,
    summary: dict[str, Any],
) -> None:
    """Build compact Single-Source-of-Truth app_data.json (< 4.5 MB, strict RFC-8259)."""
    sim_piv = df_sim[df_sim["rok"].isin([2026, 2028, 2030, 2032, 2035, 2037, 2040])].pivot(index="redizo", columns="rok", values="pct_vs_2026")
    sim_p2_piv = df_sim[df_sim["rok"].isin([2026, 2030, 2035, 2040])].pivot(index="redizo", columns="rok", values="sim_p2plus")

    sim_path = TABLES_DIR / "gds_node_similarity_2026.csv"
    sim_neighbors: dict[str, list[list[Any]]] = {}
    if sim_path.exists():
        df_ns = pd.read_csv(sim_path, dtype={"src_redizo": str, "dst_redizo": str})
        for r in df_ns.itertuples(index=False):
            sim_neighbors.setdefault(r.src_redizo, []).append([r.dst_redizo, round(float(r.jaccard_sim), 3)])

    # Helper to aggregate 1st-round school-field offerings & per-school totals cleanly
    valid_school_ids = set(df_schools["redizo"].astype(str))
    df_so_clean = df_so.copy()
    df_so_clean["redizo"] = df_so_clean["redizo"].astype(str)
    df_so_clean = df_so_clean[df_so_clean["redizo"].isin(valid_school_ids)]

    # Load per-:Skolobor 2035 DA stress-test lookup if available
    da_sb_2035_map: dict[tuple[str, str], float] = {}
    sb_st_path = STAGING_DIR / "staging_da_stresstest_skolobor_2026_2035.parquet"
    if sb_st_path.exists():
        df_sim_sb = pd.read_parquet(sb_st_path)
        df_sim_sb_35 = df_sim_sb[df_sim_sb["rok"] == 2035]
        for sr in df_sim_sb_35.itertuples(index=False):
            da_sb_2035_map[(str(sr.redizo), str(sr.kkov).strip())] = round(float(sr.pct_vs_2026), 1)

    def _aggregate_fields(
        df_so_sub: pd.DataFrame,
        include_da35: bool = False,
    ) -> tuple[
        dict[str, list[list[Any]]],
        dict[str, tuple[int, int, float]],
        dict[str, tuple[str, str]],
        dict[str, set[str]],
    ]:
        field_groups: dict[tuple[str, str, str], dict[str, Any]] = {}
        school_acc: dict[str, list[int]] = {}  # [kap, prij, prij_p1]
        for row in df_so_sub.itertuples(index=False):
            rid = str(row.redizo)
            kap_v = int(row.kapacita) if pd.notna(row.kapacita) else 0
            prij_v = int(row.prijati) if pd.notna(row.prijati) else 0
            p1_v = int(row.prijati_p1) if pd.notna(row.prijati_p1) else 0
            sa = school_acc.get(rid)
            if sa is None:
                school_acc[rid] = [kap_v, prij_v, p1_v]
            else:
                sa[0] += kap_v
                sa[1] += prij_v
                sa[2] += p1_v

            key = (rid, str(row.kkov), str(row.forma))
            g = field_groups.get(key)
            if g is None:
                g = {
                    "macro": str(row.kkov_macro),
                    "nazev": str(row.obor_nazev),
                    "delka": int(round(float(row.delka))) if pd.notna(row.delka) else 4,
                    "kap": 0,
                    "prij": 0,
                    "prihl": 0,
                    "p1": 0,
                    "neprij_kap": 0,
                    "jpz_w_sum": 0.0,
                    "jpz_w": 0,
                    "jpz_vals": [],
                    "jpz_min_vals": [],
                    "cj_w_sum": 0.0,
                    "cj_w": 0,
                    "cj_vals": [],
                    "ma_w_sum": 0.0,
                    "ma_w": 0,
                    "ma_vals": [],
                }
                field_groups[key] = g
            g["kap"] += kap_v
            g["prij"] += prij_v
            g["prihl"] += int(row.prihlasky_celkem) if hasattr(row, "prihlasky_celkem") and pd.notna(row.prihlasky_celkem) else 0
            g["p1"] += int(row.prihl_p1) if hasattr(row, "prihl_p1") and pd.notna(row.prihl_p1) else 0
            g["neprij_kap"] += int(row.neprijati_kapacita) if hasattr(row, "neprijati_kapacita") and pd.notna(row.neprijati_kapacita) else 0
            if pd.notna(row.jpz_prumer_prijati):
                jv = float(row.jpz_prumer_prijati)
                g["jpz_vals"].append(jv)
                if prij_v > 0:
                    g["jpz_w_sum"] += jv * prij_v
                    g["jpz_w"] += prij_v
            if hasattr(row, "jpz_min_prijati") and pd.notna(row.jpz_min_prijati):
                g["jpz_min_vals"].append(float(row.jpz_min_prijati))
            if hasattr(row, "jpz_cj_prijati") and pd.notna(row.jpz_cj_prijati):
                cv = float(row.jpz_cj_prijati)
                g["cj_vals"].append(cv)
                if prij_v > 0:
                    g["cj_w_sum"] += cv * prij_v
                    g["cj_w"] += prij_v
            if hasattr(row, "jpz_ma_prijati") and pd.notna(row.jpz_ma_prijati):
                mv = float(row.jpz_ma_prijati)
                g["ma_vals"].append(mv)
                if prij_v > 0:
                    g["ma_w_sum"] += mv * prij_v
                    g["ma_w"] += prij_v

        out_fields: dict[str, list[list[Any]]] = {}
        out_meta: dict[str, tuple[str, str]] = {}
        out_kkov_schools: dict[str, set[str]] = {}
        for (rid, kkov, forma), g in field_groups.items():
            if g["jpz_w"] > 0:
                jpz_avg: float | None = round(g["jpz_w_sum"] / g["jpz_w"], 1)
            elif g["jpz_vals"]:
                jpz_avg = round(float(np.mean(g["jpz_vals"])), 1)
            else:
                jpz_avg = None
            if g["cj_w"] > 0:
                cj_avg: float | None = round(g["cj_w_sum"] / g["cj_w"], 1)
            elif g["cj_vals"]:
                cj_avg = round(float(np.mean(g["cj_vals"])), 1)
            else:
                cj_avg = None
            if g["ma_w"] > 0:
                ma_avg: float | None = round(g["ma_w_sum"] / g["ma_w"], 1)
            elif g["ma_vals"]:
                ma_avg = round(float(np.mean(g["ma_vals"])), 1)
            else:
                ma_avg = None
            jpz_min: float | None = round(float(min(g["jpz_min_vals"])), 1) if g["jpz_min_vals"] else None
            row_list: list[Any] = [
                kkov,
                forma,
                g["delka"],
                g["kap"],
                g["prij"],
                jpz_avg,
                cj_avg,
                ma_avg,
                jpz_min,
                g["prihl"],
                g["p1"],
                g["neprij_kap"],
            ]
            if include_da35:
                k_up = kkov.strip().upper()
                is_multi = (
                    k_up.startswith("79-41-K/8")
                    or k_up.startswith("79-43-K/8")
                    or k_up.startswith("79-41-K/6")
                    or k_up.startswith("79-42-K/6")
                    or k_up.startswith("79-43-K/6")
                )
                da35_f = None if is_multi else da_sb_2035_map.get((rid, kkov.strip()))
                row_list.append(da35_f)
            out_fields.setdefault(rid, []).append(row_list)
            out_meta[kkov] = (g["nazev"], g["macro"])
            out_kkov_schools.setdefault(kkov, set()).add(rid)

        for flist in out_fields.values():
            flist.sort(key=lambda t: (-t[3], -t[4], t[0], t[1]))

        out_totals = {
            rid: (
                vals[0],
                vals[1],
                round((1.0 - vals[2] / vals[1]) * 100.0, 1) if vals[1] > 0 else 0.0,
            )
            for rid, vals in school_acc.items()
        }
        return out_fields, out_totals, out_meta, out_kkov_schools

    school_fields, _, kkov_meta, kkov_schools = _aggregate_fields(
        df_so_clean[df_so_clean["rok"] == 2026], include_da35=True
    )
    fields_24, totals_24, meta_24, _ = _aggregate_fields(df_so_clean[df_so_clean["rok"] == 2024])
    fields_25, totals_25, meta_25, _ = _aggregate_fields(df_so_clean[df_so_clean["rok"] == 2025])
    fields_all, totals_all, _, _ = _aggregate_fields(df_so_clean)

    kkov_names_extra: dict[str, str] = {}
    kkov_meta_extra: dict[str, list[str]] = {}
    for meta_prev in (meta_24, meta_25):
        for kkov, (nazev, macro) in meta_prev.items():
            if kkov not in kkov_meta:
                kkov_names_extra[kkov] = nazev
                kkov_meta_extra[kkov] = [nazev, macro]

    kkov_catalog = sorted(
        [
            {"k": k, "n": n, "m": m, "c": len(kkov_schools[k])}
            for k, (n, m) in kkov_meta.items()
        ],
        key=lambda x: (x["m"], x["n"], x["k"]),
    )

    # Multi-year field demand, capacities, unfilled seats & last-admitted JPZ trends (2024-2026)
    def _agg_field_year_metrics(sub: pd.DataFrame) -> dict[str, Any]:
        if sub.empty:
            return {
                "skol": 0, "trid": 0, "kap": 0, "prihl": 0, "p1": 0,
                "prij": 0, "prij_p1": 0, "prij_p2": 0, "volna": 0,
                "neprij_kap": 0, "plne": 0,
                "jpz_avg": None, "jpz_min_med": None, "jpz_min_lo": None, "jpz_min_hi": None,
            }
        kap = int(sub["kapacita"].fillna(0).sum())
        prihl = int(sub["prihlasky_celkem"].fillna(0).sum())
        p1 = int(sub["prihl_p1"].fillna(0).sum())
        prij = int(sub["prijati"].fillna(0).sum())
        prij_p1 = int(sub["prijati_p1"].fillna(0).sum())
        prij_p2 = max(0, prij - prij_p1)
        volna = int((sub["kapacita"].fillna(0) - sub["prijati"].fillna(0)).clip(lower=0).sum())
        neprij_kap = int(sub["neprijati_kapacita"].fillna(0).sum())
        plne = int((sub["neprijati_kapacita"].fillna(0) > 0).sum())
        w_jpz = sub[sub["jpz_prumer_prijati"].notna() & (sub["prijati"].fillna(0) > 0)]
        jpz_avg = (
            round(float((w_jpz["jpz_prumer_prijati"] * w_jpz["prijati"]).sum() / w_jpz["prijati"].sum()), 1)
            if not w_jpz.empty
            else (round(float(sub["jpz_prumer_prijati"].dropna().mean()), 1) if sub["jpz_prumer_prijati"].notna().any() else None)
        )
        # Prefer capacity-bound rows (neprijati_kapacita > 0) for median cut-off; fallback to all JPZ rows
        min_cap = sub[(sub["jpz_min_prijati"].notna()) & (sub["neprijati_kapacita"].fillna(0) > 0)]["jpz_min_prijati"]
        min_all = sub["jpz_min_prijati"].dropna()
        min_src = min_cap if not min_cap.empty else min_all
        jpz_min_med = round(float(min_src.median()), 1) if not min_src.empty else None
        jpz_min_lo = round(float(min_all.min()), 1) if not min_all.empty else None
        jpz_min_hi = round(float(min_all.max()), 1) if not min_all.empty else None
        return {
            "skol": int(sub["redizo"].nunique()),
            "trid": int(len(sub)),
            "kap": kap,
            "prihl": prihl,
            "p1": p1,
            "prij": prij,
            "prij_p1": prij_p1,
            "prij_p2": prij_p2,
            "volna": volna,
            "neprij_kap": neprij_kap,
            "plne": plne,
            "jpz_avg": jpz_avg,
            "jpz_min_med": jpz_min_med,
            "jpz_min_lo": jpz_min_lo,
            "jpz_min_hi": jpz_min_hi,
        }

    def _mat_code(series: pd.Series) -> str:
        vals = set(series.dropna().astype(str).str.lower())
        has_m = any("maturit" in v and "nemat" not in v for v in vals)
        has_n = any("nemat" in v for v in vals)
        if has_m and not has_n:
            return "M"
        if has_n and not has_m:
            return "N"
        return "X"

    da35_by_macro = {
        str(r.obor_skupina): (round(float(r.da_zmena_2035_pct), 2) if pd.notna(r.da_zmena_2035_pct) else None)
        for r in df_kkov.itertuples(index=False)
    }
    fields_trends_total = {
        str(yr): _agg_field_year_metrics(df_so_clean[df_so_clean["rok"] == yr])
        for yr in (2024, 2025, 2026)
    }
    fields_trends_macros: list[dict[str, Any]] = []
    macro_csv_rows: list[dict[str, Any]] = []
    for macro_name, grp in df_so_clean.groupby("kkov_macro", sort=True):
        m_str = str(macro_name)
        y_dict = {str(yr): _agg_field_year_metrics(grp[grp["rok"] == yr]) for yr in (2024, 2025, 2026)}
        fields_trends_macros.append(
            {
                "id": m_str,
                "n": m_str,
                "m": m_str,
                "mat": _mat_code(grp["maturitni"]),
                "da35": da35_by_macro.get(m_str),
                "y": y_dict,
            }
        )
        for yr_s, ym in y_dict.items():
            macro_csv_rows.append(
                {
                    "skupina_oboru_kkov": m_str,
                    "rok": int(yr_s),
                    "skol": ym["skol"],
                    "otevrena_mista_kapacita": ym["kap"],
                    "prihlasky_celkem": ym["prihl"],
                    "prihlasky_p1": ym["p1"],
                    "previs_p1_na_kapacitu": round(ym["p1"] / ym["kap"], 2) if ym["kap"] > 0 else None,
                    "prijati_celkem": ym["prij"],
                    "prijati_p1": ym["prij_p1"],
                    "prijati_p2plus": ym["prij_p2"],
                    "neobsazena_mista": ym["volna"],
                    "naplnenost_pct": round(ym["prij"] / ym["kap"] * 100.0, 1) if ym["kap"] > 0 else None,
                    "odmitnuti_kapacita": ym["neprij_kap"],
                    "jpz_prumer_prijati_b": ym["jpz_avg"],
                    "jpz_min_median_posledni_b": ym["jpz_min_med"],
                    "da_strestest_2035_pct": da35_by_macro.get(m_str),
                }
            )
    fields_trends_macros.sort(key=lambda r: -r["y"]["2026"]["kap"])
    pd.DataFrame(macro_csv_rows).to_csv(
        DW_DIR / "dw_obory_zajem_v_case_2024_2026.csv", index=False, encoding="utf-8-sig"
    )

    fields_trends_kkovs: list[dict[str, Any]] = []
    for kkov_code, grp in df_so_clean.groupby("kkov", sort=True):
        k_str = str(kkov_code)
        latest = grp.sort_values("rok").iloc[-1]
        n_str = kkov_meta[k_str][0] if k_str in kkov_meta else str(latest["obor_nazev"])
        m_str = kkov_meta[k_str][1] if k_str in kkov_meta else str(latest["kkov_macro"])
        y_dict = {str(yr): _agg_field_year_metrics(grp[grp["rok"] == yr]) for yr in (2024, 2025, 2026)}
        fields_trends_kkovs.append(
            {
                "id": k_str,
                "n": n_str,
                "m": m_str,
                "mat": _mat_code(grp["maturitni"]),
                "da35": da35_by_macro.get(m_str),
                "y": y_dict,
            }
        )
    fields_trends_kkovs.sort(key=lambda r: (-r["y"]["2026"]["kap"], r["id"]))
    fields_trends_bundle = {
        "total": fields_trends_total,
        "macros": fields_trends_macros,
        "kkovs": fields_trends_kkovs,
    }

    schools_list = []
    valid_ids = set()
    for r in df_schools.itertuples(index=False):
        rid = str(r.redizo)
        valid_ids.add(rid)
        curve = {}
        if rid in sim_piv.index:
            for yv in (2026, 2028, 2030, 2032, 2035, 2037, 2040):
                v = sim_piv.loc[rid, yv] if yv in sim_piv.columns else np.nan
                curve[str(yv)] = round(float(v), 1) if pd.notna(v) else 0.0
        p2_drop_35 = None
        p2_drop_40 = None
        if rid in sim_p2_piv.index:
            v26 = sim_p2_piv.loc[rid, 2026] if 2026 in sim_p2_piv.columns else 0
            v35 = sim_p2_piv.loc[rid, 2035] if 2035 in sim_p2_piv.columns else 0
            v40 = sim_p2_piv.loc[rid, 2040] if 2040 in sim_p2_piv.columns else 0
            if pd.notna(v26) and v26 > 0 and pd.notna(v35):
                p2_drop_35 = round((float(v35) / float(v26) - 1.0) * 100.0, 1)
            if pd.notna(v26) and v26 > 0 and pd.notna(v40):
                p2_drop_40 = round((float(v40) / float(v26) - 1.0) * 100.0, 1)

        sr_val = getattr(r, "springrank_l2_2026", np.nan)
        tl_val = getattr(r, "trophic_level_2026", np.nan)
        iret_val = getattr(r, "interni_retence_pct", 0.0)
        iprel_val = getattr(r, "interni_preliv_2026", 0)
        lat_val = getattr(r, "lat", np.nan)
        lon_val = getattr(r, "lon", np.nan)
        n30_val = bool(getattr(r, "eticky_prah_n30", (int(r.prijati_2026) if pd.notna(r.prijati_2026) else 0) >= 30))

        schools_list.append(
            {
                "id": rid,
                "n": str(r.nazev_skoly or rid),
                "u": str(getattr(r, "ulice", "") or ""),
                "ob": str(r.obec or ""),
                "orp": str(r.orp_nazev or ""),
                "kk": str(r.kraj_kod or ""),
                "kn": str(r.kraj_nazev or ""),
                "z": str(r.zrizovatel_skupina or ""),
                "typ": str(r.dominantni_typ or ""),
                "sec": str(r.dominantni_obor or ""),
                "arch": str(r.archetyp_2026 or ""),
                "kap": int(r.kap_2026) if pd.notna(r.kap_2026) else 0,
                "prij": int(r.prijati_2026) if pd.notna(r.prijati_2026) else 0,
                "dep": round(float(r.spillover_dep_2026) * 100.0, 1),
                "ro": int(r.real_out),
                "ri": int(r.real_in),
                "po": int(r.pref_out),
                "pi": int(r.pref_in),
                "nsi": round(float(r.nsi_real_2026), 3),
                "jpz_a": round(float(r.jpz_prijati_2026), 1) if pd.notna(r.jpz_prijati_2026) else None,
                "jpz_i": round(float(r.real_in_jpz), 1) if pd.notna(r.real_in_jpz) else None,
                "jpz_o": round(float(r.real_out_jpz), 1) if pd.notna(r.real_out_jpz) else None,
                "cj_i": round(float(r.real_in_cj), 1) if hasattr(r, "real_in_cj") and pd.notna(r.real_in_cj) else None,
                "ma_i": round(float(r.real_in_ma), 1) if hasattr(r, "real_in_ma") and pd.notna(r.real_in_ma) else None,
                "pr_p": round(float(r.pr_pull_2026), 3) if pd.notna(r.pr_pull_2026) else 0.0,
                "pr_s": round(float(r.pr_sink_2026), 3) if pd.notna(r.pr_sink_2026) else 0.0,
                "btw": round(float(r.betweenness_real_2026), 1) if pd.notna(r.betweenness_real_2026) else 0.0,
                "comm": int(r.leiden_comm_2026) if pd.notna(r.leiden_comm_2026) else -1,
                "da30": round(float(r.da_zmena_2030_pct), 1) if pd.notna(r.da_zmena_2030_pct) else None,
                "da35": round(float(r.da_zmena_2035_pct), 1) if pd.notna(r.da_zmena_2035_pct) else None,
                "da40": round(float(r.da_zmena_2040_pct), 1) if hasattr(r, "da_zmena_2040_pct") and pd.notna(r.da_zmena_2040_pct) else None,
                "p2_35": p2_drop_35,
                "p2_40": p2_drop_40,
                "n9": int(round(float(r.da_prijati_2026_sim))) if hasattr(r, "da_prijati_2026_sim") and pd.notna(r.da_prijati_2026_sim) else 0,
                "kdemo": round(float(r.kraj_demo_2035_pct), 1) if pd.notna(r.kraj_demo_2035_pct) else None,
                "kdemo40": round(float(r.kraj_demo_2040_pct), 1) if hasattr(r, "kraj_demo_2040_pct") and pd.notna(r.kraj_demo_2040_pct) else None,
                "sr": round(float(sr_val), 3) if pd.notna(sr_val) else None,
                "tl": round(float(tl_val), 2) if pd.notna(tl_val) else None,
                "iret": round(float(iret_val), 1) if pd.notna(iret_val) else 0.0,
                "iprel": int(iprel_val) if pd.notna(iprel_val) else 0,
                "n30": n30_val,
                "lat": round(float(lat_val), 4) if pd.notna(lat_val) else None,
                "lon": round(float(lon_val), 4) if pd.notna(lon_val) else None,
                "curve": curve,
                "sim": sim_neighbors.get(rid, [])[:3],
                "f": school_fields.get(rid, []),
            }
        )

    def _pool_weighted(df_sub: pd.DataFrame, group_cols: list[str]) -> pd.DataFrame:
        if df_sub.empty:
            return pd.DataFrame(columns=[*group_cols, "weight", "avg_jpz", "avg_cj", "avg_ma"])
        tmp = df_sub.copy()
        tmp["_jw"] = np.where(tmp["avg_jpz"].notna(), tmp["avg_jpz"] * tmp["weight"], 0.0)
        tmp["_hj"] = np.where(tmp["avg_jpz"].notna(), tmp["weight"], 0)
        has_cm = "avg_cj" in tmp.columns and "avg_ma" in tmp.columns
        if has_cm:
            tmp["_cw"] = np.where(tmp["avg_cj"].notna(), tmp["avg_cj"] * tmp["weight"], 0.0)
            tmp["_mw"] = np.where(tmp["avg_ma"].notna(), tmp["avg_ma"] * tmp["weight"], 0.0)
            tmp["_hc"] = np.where(tmp["avg_cj"].notna(), tmp["weight"], 0)
            g = tmp.groupby(group_cols, as_index=False).agg(
                weight=("weight", "sum"),
                _jw=("_jw", "sum"),
                _hj=("_hj", "sum"),
                _cw=("_cw", "sum"),
                _mw=("_mw", "sum"),
                _hc=("_hc", "sum"),
            )
            g["avg_cj"] = np.where(g["_hc"] > 0, g["_cw"] / g["_hc"], np.nan)
            g["avg_ma"] = np.where(g["_hc"] > 0, g["_mw"] / g["_hc"], np.nan)
            g = g.drop(columns=["_cw", "_mw", "_hc"])
        else:
            g = tmp.groupby(group_cols, as_index=False).agg(
                weight=("weight", "sum"),
                _jw=("_jw", "sum"),
                _hj=("_hj", "sum"),
            )
            g["avg_cj"] = np.nan
            g["avg_ma"] = np.nan
        g["avg_jpz"] = np.where(g["_hj"] > 0, g["_jw"] / g["_hj"], np.nan)
        return g.drop(columns=["_jw", "_hj"])

    def _serialize_school_edges(df_l: pd.DataFrame) -> list[list[Any]]:
        has_cm = "avg_cj" in df_l.columns and "avg_ma" in df_l.columns
        if not has_cm:
            return [
                [
                    str(e.src_redizo),
                    str(e.dst_redizo),
                    int(e.weight),
                    round(float(e.avg_jpz), 1) if pd.notna(e.avg_jpz) else None,
                    None,
                    None,
                ]
                for e in df_l.itertuples(index=False)
            ]
        return [
            [
                str(e.src_redizo),
                str(e.dst_redizo),
                int(e.weight),
                round(float(e.avg_jpz), 1) if pd.notna(e.avg_jpz) else None,
                round(float(e.avg_cj), 1) if pd.notna(e.avg_cj) else None,
                round(float(e.avg_ma), 1) if pd.notna(e.avg_ma) else None,
            ]
            for e in df_l.itertuples(index=False)
        ]

    se_valid = df_se[
        df_se["src_redizo"].astype(str).isin(valid_ids)
        & df_se["dst_redizo"].astype(str).isin(valid_ids)
    ].copy()

    edges_compact: dict[str, dict[str, list[list[Any]]]] = {}
    thresholds_r1 = {"PRELIV_PREFERENCE": 5, "PRELIV_REALIZOVANY": 2, "PRELIV_VYSAVANI": 4}
    se_r1 = se_valid[se_valid["kolo"] == 1]
    for yr in (2024, 2025, 2026):
        yr_key = str(yr)
        edges_compact[yr_key] = {}
        sub_y = se_r1[se_r1["rok"] == yr]
        for layer, min_w in thresholds_r1.items():
            sub_l = sub_y[(sub_y["vrstva"] == layer) & (sub_y["weight"] >= min_w)]
            edges_compact[yr_key][layer] = _serialize_school_edges(sub_l)

    edges_extended: dict[str, dict[str, dict[str, list[list[Any]]]]] = {"1": {}, "2": {}}
    thresholds_r1_all = {"PRELIV_PREFERENCE": 10, "PRELIV_REALIZOVANY": 3, "PRELIV_VYSAVANI": 8}
    se_r1_all = _pool_weighted(se_r1, ["vrstva", "src_redizo", "dst_redizo"])
    edges_extended["1"]["ALL"] = {
        layer: _serialize_school_edges(se_r1_all[(se_r1_all["vrstva"] == layer) & (se_r1_all["weight"] >= min_w)])
        for layer, min_w in thresholds_r1_all.items()
    }

    se_r2 = se_valid[se_valid["kolo"] == 2]
    thresholds_r2 = {"PRELIV_PREFERENCE": 3, "PRELIV_REALIZOVANY": 1, "PRELIV_VYSAVANI": 2}
    for yr in (2024, 2025, 2026):
        yr_key = str(yr)
        sub_y = se_r2[se_r2["rok"] == yr]
        edges_extended["2"][yr_key] = {
            layer: _serialize_school_edges(sub_y[(sub_y["vrstva"] == layer) & (sub_y["weight"] >= min_w)])
            for layer, min_w in thresholds_r2.items()
        }
    thresholds_r2_all = {"PRELIV_PREFERENCE": 4, "PRELIV_REALIZOVANY": 2, "PRELIV_VYSAVANI": 3}
    se_r2_all = _pool_weighted(se_r2, ["vrstva", "src_redizo", "dst_redizo"])
    edges_extended["2"]["ALL"] = {
        layer: _serialize_school_edges(se_r2_all[(se_r2_all["vrstva"] == layer) & (se_r2_all["weight"] >= min_w)])
        for layer, min_w in thresholds_r2_all.items()
    }

    def _compute_school_period_stats(
        v2_sub: pd.DataFrame,
        totals_map: dict[str, tuple[int, int, float]] | None,
        is_round2: bool,
    ) -> tuple[dict[str, list[Any]], float | None]:
        ro_map: dict[str, int] = {}
        ri_map: dict[str, int] = {}
        jpz_wsum: dict[str, float] = {}
        jpz_wden: dict[str, int] = {}
        cj_wsum: dict[str, float] = {}
        ma_wsum: dict[str, float] = {}
        cm_wden: dict[str, int] = {}
        has_cm = "avg_cj" in v2_sub.columns and "avg_ma" in v2_sub.columns
        for e in v2_sub.itertuples(index=False):
            src = str(e.src_redizo)
            dst = str(e.dst_redizo)
            w = int(e.weight)
            ro_map[src] = ro_map.get(src, 0) + w
            ri_map[dst] = ri_map.get(dst, 0) + w
            if pd.notna(e.avg_jpz) and w > 0:
                jpz_wsum[dst] = jpz_wsum.get(dst, 0.0) + float(e.avg_jpz) * w
                jpz_wden[dst] = jpz_wden.get(dst, 0) + w
            if has_cm and pd.notna(e.avg_cj) and pd.notna(e.avg_ma) and w > 0:
                cj_wsum[dst] = cj_wsum.get(dst, 0.0) + float(e.avg_cj) * w
                ma_wsum[dst] = ma_wsum.get(dst, 0.0) + float(e.avg_ma) * w
                cm_wden[dst] = cm_wden.get(dst, 0) + w

        jpz_raw_map: dict[str, float | None] = {}
        cj_raw_map: dict[str, float | None] = {}
        ma_raw_map: dict[str, float | None] = {}
        for rid in valid_ids:
            den = jpz_wden.get(rid, 0)
            jpz_raw_map[rid] = (jpz_wsum[rid] / den) if den > 0 else None
            cden = cm_wden.get(rid, 0)
            cj_raw_map[rid] = round(cj_wsum[rid] / cden, 1) if cden > 0 else None
            ma_raw_map[rid] = round(ma_wsum[rid] / cden, 1) if cden > 0 else None

        med_jpz_val: float | None = None
        if not is_round2:
            med_samples = [
                jpz_raw_map[rid]
                for rid in valid_ids
                if ri_map.get(rid, 0) >= 5 and jpz_raw_map[rid] is not None
            ]
            if med_samples:
                med_jpz_val = float(np.median(med_samples))

        out: dict[str, list[Any]] = {}
        for rid in valid_ids:
            ro = ro_map.get(rid, 0)
            ri = ri_map.get(rid, 0)
            ro_ri = ro + ri
            jpz_raw = jpz_raw_map[rid]
            jpz_in = round(jpz_raw, 1) if jpz_raw is not None else None
            cj_in = cj_raw_map[rid]
            ma_in = ma_raw_map[rid]
            if is_round2:
                if ro_ri == 0 and jpz_in is None:
                    continue
                nsi: float | None = round((ro - ri) / ro_ri, 3) if ro_ri > 0 else None
                out[rid] = [None, None, None, nsi, jpz_in, ro_ri, None, cj_in, ma_in]
            else:
                tot = totals_map.get(rid) if totals_map else None
                kap_v = tot[0] if tot else 0
                prij_v = tot[1] if tot else 0
                dep_v = tot[2] if tot else 0.0
                nsi_v = round((ro - ri) / ro_ri, 3) if ro_ri > 0 else 0.0
                # Exact archetype classification matching ARCH_ORDER:
                # 0: Gravitační tahoun, 1: Elitní sběrač přelivu, 2: Smíšený / přestupní uzel,
                # 3: Stabilní lokální jádro, 4: Záchranná síť
                nsi_raw = (ro - ri) / ro_ri if ro_ri > 0 else 0.0
                if ro_ri < 5 and dep_v < 25.0:
                    arch_idx = 3
                elif nsi_raw >= 0.25:
                    arch_idx = 0
                elif nsi_raw <= -0.25:
                    arch_idx = 1 if (jpz_raw is not None and med_jpz_val is not None and jpz_raw >= med_jpz_val) else 4
                else:
                    arch_idx = 2
                out[rid] = [kap_v, prij_v, dep_v, nsi_v, jpz_in, ro_ri, arch_idx, cj_in, ma_in, ri]
        return out, (round(med_jpz_val, 2) if med_jpz_val is not None else None)

    v2_raw = df_se[df_se["vrstva"] == "PRELIV_REALIZOVANY"]
    v2_r1_raw = v2_raw[v2_raw["kolo"] == 1]
    v2_r2_raw = v2_raw[v2_raw["kolo"] == 2]

    st_1_24, med_24 = _compute_school_period_stats(v2_r1_raw[v2_r1_raw["rok"] == 2024], totals_24, False)
    st_1_25, med_25 = _compute_school_period_stats(v2_r1_raw[v2_r1_raw["rok"] == 2025], totals_25, False)
    st_1_all, med_all = _compute_school_period_stats(
        _pool_weighted(v2_r1_raw, ["src_redizo", "dst_redizo"]), totals_all, False
    )

    st_2_24, _ = _compute_school_period_stats(v2_r2_raw[v2_r2_raw["rok"] == 2024], None, True)
    st_2_25, _ = _compute_school_period_stats(v2_r2_raw[v2_r2_raw["rok"] == 2025], None, True)
    st_2_26, _ = _compute_school_period_stats(v2_r2_raw[v2_r2_raw["rok"] == 2026], None, True)
    st_2_all, _ = _compute_school_period_stats(
        _pool_weighted(v2_r2_raw, ["src_redizo", "dst_redizo"]), None, True
    )

    school_stats_ext: dict[str, dict[str, dict[str, list[Any]]]] = {
        "1": {"2024": st_1_24, "2025": st_1_25, "ALL": st_1_all},
        "2": {"2024": st_2_24, "2025": st_2_25, "2026": st_2_26, "ALL": st_2_all},
    }

    edges_extended_bundle: dict[str, Any] = {
        "1": edges_extended["1"],
        "2": edges_extended["2"],
        "school_stats": school_stats_ext,
        "school_fields": {
            "2024": fields_24,
            "2025": fields_25,
            "ALL": fields_all,
        },
        "median_jpz_by_year": {
            "2024": med_24,
            "2025": med_25,
            "2026": round(float(summary["median_real_in_jpz_threshold"]), 2),
            "ALL": med_all,
        },
        "kkov_names_extra": kkov_names_extra,
        "kkov_meta_extra": kkov_meta_extra,
    }

    reg_curves = {}
    reg_da = df_sim.groupby(["kraj_kod", "rok"], as_index=False).agg(prijati=("sim_prijati", "sum"), p2plus=("sim_p2plus", "sum"))
    for kk in sorted(df_kraje["kraj_kod"].unique()):
        c_sub = df_reg_15[(df_reg_15["kraj_kod"] == kk) & (df_reg_15["rok"].between(2026, 2040))].sort_values("rok")
        d_sub = reg_da[(reg_da["kraj_kod"] == kk) & (reg_da["rok"].between(2026, 2040))].sort_values("rok")
        b_tot = float(d_sub[d_sub["rok"] == 2026]["prijati"].iloc[0]) if not d_sub.empty else 1.0
        b_p2 = float(d_sub[d_sub["rok"] == 2026]["p2plus"].iloc[0]) if not d_sub.empty else 1.0
        reg_curves[kk] = {
            "years": [int(y) for y in c_sub["rok"]],
            "csu_pct": [round((float(ix) - 1.0) * 100.0, 2) for ix in c_sub["index_2026"]],
            "da_tot_pct": [round((float(v) / b_tot - 1.0) * 100.0, 2) for v in d_sub["prijati"]],
            "da_p2_pct": [round((float(v) / b_p2 - 1.0) * 100.0, 2) for v in d_sub["p2plus"]],
        }

    age3_piv = (
        df_age3[df_age3["rok"].between(2024, 2040)]
        .groupby(["rok", "vek"], as_index=False)["pocet"]
        .sum()
        .pivot(index="rok", columns="vek", values="pocet")
        .sort_index()
    )
    nat_piv = df_nat_proj.pivot(index="rok", columns="varianta", values="pocet").sort_index()
    nat_curves = {
        "years": [int(y) for y in nat_piv.index],
        "stredni": [round(float(v), 0) for v in nat_piv["Střední varianta"]],
        "nizka": [round(float(v), 0) for v in nat_piv["Nízká varianta"]],
        "vysoka": [round(float(v), 0) for v in nat_piv["Vysoká varianta"]],
        "cohorts_11_13_15_series": {
            "years": [int(y) for y in age3_piv.index],
            "age11": [round(float(v), 0) for v in age3_piv[11]],
            "age13": [round(float(v), 0) for v in age3_piv[13]],
            "age15": [round(float(v), 0) for v in age3_piv[15]],
        },
    }

    kraj_codes_all = sorted(df_kraje["kraj_kod"].unique())
    kraj_flows_yr: dict[str, list[dict[str, Any]]] = {}
    kkov_flows_yr: dict[str, list[dict[str, Any]]] = {}
    kraj_flows_ext: dict[str, dict[str, list[dict[str, Any]]]] = {}
    kkov_flows_ext: dict[str, dict[str, list[dict[str, Any]]]] = {}
    kraj_balance_ext: dict[str, dict[str, list[dict[str, Any]]]] = {}

    for k_num in (1, 2):
        rk = str(k_num)
        kraj_flows_ext[rk] = {}
        kkov_flows_ext[rk] = {}
        kraj_balance_ext[rk] = {}

        ke_base = df_ke[
            (df_ke["kolo"] == k_num)
            & (df_ke["vrstva"] == "PRELIV_REALIZOVANY")
            & (df_ke["src_kraj"] != df_ke["dst_kraj"])
        ]
        oe_base = df_oe[
            (df_oe["kolo"] == k_num)
            & (df_oe["vrstva"] == "PRELIV_REALIZOVANY")
            & (df_oe["src_obor"] != df_oe["dst_obor"])
        ]

        for yk in ("2024", "2025", "2026", "ALL"):
            if yk == "ALL":
                ksub = _pool_weighted(ke_base, ["src_kraj", "dst_kraj"])
                osub = _pool_weighted(oe_base, ["src_obor", "dst_obor"])
            else:
                yr_int = int(yk)
                ksub = ke_base[ke_base["rok"] == yr_int]
                osub = oe_base[oe_base["rok"] == yr_int]

            kraj_flows_ext[rk][yk] = [
                {
                    "s": r.src_kraj,
                    "t": r.dst_kraj,
                    "w": int(r.weight),
                    "j": round(float(r.avg_jpz), 1) if pd.notna(r.avg_jpz) else None,
                    "c": round(float(r.avg_cj), 1) if hasattr(r, "avg_cj") and pd.notna(r.avg_cj) else None,
                    "m": round(float(r.avg_ma), 1) if hasattr(r, "avg_ma") and pd.notna(r.avg_ma) else None,
                }
                for r in ksub.sort_values("weight", ascending=False).head(60).itertuples(index=False)
            ]
            kkov_flows_ext[rk][yk] = [
                {
                    "s": r.src_obor,
                    "t": r.dst_obor,
                    "w": int(r.weight),
                    "j": round(float(r.avg_jpz), 1) if pd.notna(r.avg_jpz) else None,
                    "c": round(float(r.avg_cj), 1) if hasattr(r, "avg_cj") and pd.notna(r.avg_cj) else None,
                    "m": round(float(r.avg_ma), 1) if hasattr(r, "avg_ma") and pd.notna(r.avg_ma) else None,
                }
                for r in osub.sort_values("weight", ascending=False).head(35).itertuples(index=False)
            ]

            exp_map = ksub.groupby("src_kraj")["weight"].sum().to_dict() if not ksub.empty else {}
            imp_map = ksub.groupby("dst_kraj")["weight"].sum().to_dict() if not ksub.empty else {}
            kraj_balance_ext[rk][yk] = [
                {
                    "k": kk,
                    "exp": int(exp_map.get(kk, 0)),
                    "imp": int(imp_map.get(kk, 0)),
                    "bal": int(imp_map.get(kk, 0)) - int(exp_map.get(kk, 0)),
                }
                for kk in kraj_codes_all
            ]

            if k_num == 1 and yk in ("2024", "2025", "2026"):
                kraj_flows_yr[yk] = kraj_flows_ext[rk][yk]
                kkov_flows_yr[yk] = kkov_flows_ext[rk][yk]

    sim_26_tot = float(df_sim[df_sim["rok"] == 2026]["sim_prijati"].sum())
    sim_35_tot = float(df_sim[df_sim["rok"] == 2035]["sim_prijati"].sum())
    sim_40_tot = float(df_sim[df_sim["rok"] == 2040]["sim_prijati"].sum())
    sim_26_p2 = float(df_sim[df_sim["rok"] == 2026]["sim_p2plus"].sum())
    sim_35_p2 = float(df_sim[df_sim["rok"] == 2035]["sim_p2plus"].sum())
    sim_40_p2 = float(df_sim[df_sim["rok"] == 2040]["sim_p2plus"].sum())
    da_9yr_2035 = {
        "base_admitted_2026": round(sim_26_tot, 1),
        "sim_admitted_2035": round(sim_35_tot, 1),
        "da_total_chg_2035_pct": round((sim_35_tot / max(sim_26_tot, 1.0) - 1.0) * 100.0, 2),
        "da_p2plus_chg_2035_pct": round((sim_35_p2 / max(sim_26_p2, 1.0) - 1.0) * 100.0, 2),
    }
    da_9yr_2040 = {
        "base_admitted_2026": round(sim_26_tot, 1),
        "sim_admitted_2040": round(sim_40_tot, 1),
        "da_total_chg_2040_pct": round((sim_40_tot / max(sim_26_tot, 1.0) - 1.0) * 100.0, 2),
        "da_p2plus_chg_2040_pct": round((sim_40_p2 / max(sim_26_p2, 1.0) - 1.0) * 100.0, 2),
    }

    adv = summary.get("advanced_extensions", {})
    bundle = {
        "meta": {
            "generated_at": "2026-12-09",
            "total_applicants_2024_2026": sum(v["applicants"] for v in summary["round_stats"].values()),
            "schools_count": len(schools_list),
            "median_real_in_jpz": summary["median_real_in_jpz_threshold"],
            "gds": summary["gds_summary"],
            "asymmetry": summary["pairwise_asymmetry_2026_r1"],
            "community_alignment": summary["community_alignment_2026"],
            "stability": summary["temporal_stability_2024_2026"],
            "cross_border": summary["cross_border_2026_r1"],
            "rounds": summary["round_stats"],
        },
        "advanced": {
            "hygiene_audit": adv.get("hygiene_audit_2024_2026", {}),
            "csu_cohorts_11_13_15": adv.get("csu_three_cohorts_11_13_15", {}),
            "da_multi_cohort_2035": {
                "8lete_age11": adv.get("da_stresstest_8yr_age11_2035", {}),
                "6lete_age13": adv.get("da_stresstest_6yr_age13_2035", {}),
                "9lete_age15": da_9yr_2035,
            },
            "da_multi_cohort_2040": {
                "8lete_age11": adv.get("da_stresstest_8yr_age11_2040", {}),
                "6lete_age13": adv.get("da_stresstest_6yr_age13_2040", {}),
                "9lete_age15": da_9yr_2040,
            },
            "da_validation_2026": summary.get("da_validation_2026", {}),
            "gravity_null_model": adv.get("gravity_null_model_2026", {}),
            "top_15_excess_lift": df_grav.head(15).to_dict(orient="records"),
            "hierarchy": {
                "l2_trophic_f0": adv.get("hierarchy_2026", {}).get("l2_trophic_f0"),
                "l2_trophic_coherence": adv.get("hierarchy_2026", {}).get("l2_trophic_coherence"),
                "l1_trophic_coherence": adv.get("hierarchy_2026", {}).get("l1_trophic_coherence"),
                "regional_trophic": df_reg_hier.to_dict(orient="records"),
            },
            "bootstrap_95_ci": adv.get("bootstrap_95_ci", {}),
        },
        "kraje": df_kraje.to_dict(orient="records"),
        "kkov": df_kkov.to_dict(orient="records"),
        "kkov_catalog": kkov_catalog,
        "fields_trends": fields_trends_bundle,
        "founders": df_founder.to_dict(orient="records"),
        "archetypes": df_arch.to_dict(orient="records"),
        "reg_curves": reg_curves,
        "nat_curves": nat_curves,
        "kraj_flows": kraj_flows_yr,
        "kkov_flows": kkov_flows_yr,
        "kraj_flows_ext": kraj_flows_ext,
        "kkov_flows_ext": kkov_flows_ext,
        "kraj_balance_ext": kraj_balance_ext,
        "schools": schools_list,
        "edges": edges_compact,
    }

    def _clean_json(obj: Any) -> Any:
        if isinstance(obj, float):
            return None if (np.isnan(obj) or np.isinf(obj)) else obj
        if isinstance(obj, (np.floating,)):
            v = float(obj)
            return None if (np.isnan(v) or np.isinf(v)) else v
        if isinstance(obj, (np.integer,)):
            return int(obj)
        if isinstance(obj, dict):
            return {k: _clean_json(v) for k, v in obj.items()}
        if isinstance(obj, list):
            return [_clean_json(v) for v in obj]
        return obj

    out_path = EXPORTS_DIR / "app_data.json"
    out_path.write_text(
        json.dumps(_clean_json(bundle), ensure_ascii=False, separators=(",", ":"), allow_nan=False),
        encoding="utf-8",
    )
    print(f"[APP-DATA] Saved exports/app_data.json ({out_path.stat().st_size / 1e6:.2f} MB)")

    ext_path = EXPORTS_DIR / "edges_extended.json"
    ext_path.write_text(
        json.dumps(_clean_json(edges_extended_bundle), ensure_ascii=False, separators=(",", ":"), allow_nan=False),
        encoding="utf-8",
    )
    print(f"[APP-DATA] Saved exports/edges_extended.json ({ext_path.stat().st_size / 1e6:.2f} MB)")

    fe_path = STAGING_DIR / "staging_edges_by_field.parquet"
    ie_path = STAGING_DIR / "staging_intra_field_edges.parquet"
    field_layer_files = {
        "PRELIV_REALIZOVANY": ("edges_by_field_v2.json", 14, {(1, "2024"): 1, (1, "2025"): 1, (1, "2026"): 1, (1, "ALL"): 1, (2, "2024"): 1, (2, "2025"): 1, (2, "2026"): 1, (2, "ALL"): 1}),
        "PRELIV_PREFERENCE": ("edges_by_field_v1.json", 10, {(1, "2024"): 5, (1, "2025"): 5, (1, "2026"): 5, (1, "ALL"): 10, (2, "2024"): 2, (2, "2025"): 2, (2, "2026"): 2, (2, "ALL"): 4}),
        "PRELIV_VYSAVANI": ("edges_by_field_v3.json", 10, {(1, "2024"): 3, (1, "2025"): 3, (1, "2026"): 3, (1, "ALL"): 6, (2, "2024"): 2, (2, "2025"): 2, (2, "2026"): 2, (2, "ALL"): 3}),
    }
    generated_field_paths: list[tuple[str, Path]] = []
    if fe_path.exists():
        df_fe_all = pd.read_parquet(fe_path)
        df_ie_all = pd.read_parquet(ie_path) if ie_path.exists() else pd.DataFrame()

        def _compact_ftuple(peer: str, w: int, jv: Any, cv: Any, mv: Any) -> list[Any]:
            j_r = round(float(jv), 1) if pd.notna(jv) else None
            c_r = round(float(cv), 1) if pd.notna(cv) else None
            m_r = round(float(mv), 1) if pd.notna(mv) else None
            if c_r is not None and m_r is not None:
                return [peer, w, j_r, c_r, m_r]
            if j_r is not None:
                return [peer, w, j_r]
            return [peer, w]

        for layer_name, (fname, cap_edges, th_map) in field_layer_files.items():
            layer_bundle: dict[str, Any] = {}
            sub_l = df_fe_all[df_fe_all["vrstva"] == layer_name]

            for k_num in (1, 2):
                rk = str(k_num)
                layer_bundle[rk] = {}
                sub_r = sub_l[sub_l["kolo"] == k_num]
                intra_r = (
                    df_ie_all[df_ie_all["kolo"] == k_num]
                    if (layer_name == "PRELIV_REALIZOVANY" and not df_ie_all.empty)
                    else pd.DataFrame()
                )

                for yk in ("2024", "2025", "2026", "ALL"):
                    if yk == "ALL":
                        sub_y = _pool_weighted(sub_r, ["redizo", "kkov", "dir", "peer"])
                        intra_y = (
                            _pool_weighted(intra_r, ["redizo", "src_kkov", "dst_kkov"])
                            if not intra_r.empty
                            else pd.DataFrame()
                        )
                    else:
                        yr_i = int(yk)
                        sub_y = sub_r[sub_r["rok"] == yr_i]
                        intra_y = intra_r[intra_r["rok"] == yr_i] if not intra_r.empty else pd.DataFrame()

                    th_val = th_map[(k_num, yk)]
                    stats_agg = sub_y.groupby(["redizo", "kkov", "dir"], sort=False)["weight"].agg(["count", "sum"])
                    sub_filt = (
                        sub_y[sub_y["weight"] >= th_val]
                        .sort_values("weight", ascending=False)
                        .groupby(["redizo", "kkov", "dir"], sort=False)
                        .head(cap_edges)
                    )
                    yr_out: dict[str, dict[str, dict[str, Any]]] = {}
                    for row in sub_filt.itertuples(index=False):
                        ld = yr_out.setdefault(str(row.redizo), {}).setdefault(str(row.kkov), {})
                        dkey = "i" if row.dir == "in" else "o"
                        ld.setdefault(dkey, []).append(
                            _compact_ftuple(str(row.peer), int(row.weight), row.avg_jpz, row.avg_cj, row.avg_ma)
                        )

                    if not intra_y.empty:
                        for row in intra_y.sort_values("weight", ascending=False).itertuples(index=False):
                            red = str(row.redizo)
                            sk = str(row.src_kkov)
                            dk = str(row.dst_kkov)
                            b_src = yr_out.setdefault(red, {}).setdefault(sk, {})
                            io_list = b_src.setdefault("io", [])
                            if len(io_list) < 10:
                                io_list.append(_compact_ftuple(dk, int(row.weight), row.avg_jpz, row.avg_cj, row.avg_ma))
                            b_dst = yr_out.setdefault(red, {}).setdefault(dk, {})
                            ii_list = b_dst.setdefault("ii", [])
                            if len(ii_list) < 10:
                                ii_list.append(_compact_ftuple(sk, int(row.weight), row.avg_jpz, row.avg_cj, row.avg_ma))

                    for red, kmap in yr_out.items():
                        for kkov, ld in kmap.items():
                            in_key = (red, kkov, "in")
                            out_key = (red, kkov, "out")
                            ic, isum = (
                                (int(stats_agg.loc[in_key, "count"]), int(stats_agg.loc[in_key, "sum"]))
                                if in_key in stats_agg.index
                                else (0, 0)
                            )
                            oc, osum = (
                                (int(stats_agg.loc[out_key, "count"]), int(stats_agg.loc[out_key, "sum"]))
                                if out_key in stats_agg.index
                                else (0, 0)
                            )
                            if ic != len(ld.get("i", [])) or oc != len(ld.get("o", [])):
                                ld["s"] = [ic, isum, oc, osum]

                    layer_bundle[rk][yk] = yr_out

            fpath = EXPORTS_DIR / fname
            fpath.write_text(
                json.dumps(_clean_json(layer_bundle), ensure_ascii=False, separators=(",", ":"), allow_nan=False),
                encoding="utf-8",
            )
            generated_field_paths.append((fname, fpath))
            print(f"[APP-DATA] Saved exports/{fname} ({fpath.stat().st_size / 1e6:.2f} MB)")

    # City-to-city geographic spillover bundle (329 municipalities, exact Layer 2 w>=1)
    s_city_df = pd.DataFrame(schools_list)[["id", "ob", "kk", "lat", "lon"]]
    s_city_df = s_city_df[s_city_df["lat"].notna() & s_city_df["lon"].notna()].copy()
    cities_df = (
        s_city_df.groupby(["ob", "kk"], as_index=False)
        .agg(lat=("lat", "mean"), lon=("lon", "mean"), n=("id", "count"))
        .sort_values("ob", kind="mergesort")
        .reset_index(drop=True)
    )
    city_idx_map = {str(r.ob): idx for idx, r in enumerate(cities_df.itertuples(index=False))}
    school_to_city = {str(r.id): city_idx_map[str(r.ob)] for r in s_city_df.itertuples(index=False)}
    se_city = df_se.copy()
    se_city["sc"] = se_city["src_redizo"].astype(str).map(school_to_city)
    se_city["dc"] = se_city["dst_redizo"].astype(str).map(school_to_city)
    se_city = se_city.dropna(subset=["sc", "dc"]).copy()
    se_city["sc"] = se_city["sc"].astype(int)
    se_city["dc"] = se_city["dc"].astype(int)

    def _compact_city_edge(sc_i: int, dc_i: int, w_i: int, jv: Any, cv: Any, mv: Any) -> list[Any]:
        j_r = round(float(jv), 1) if pd.notna(jv) else None
        c_r = round(float(cv), 1) if pd.notna(cv) else None
        m_r = round(float(mv), 1) if pd.notna(mv) else None
        if c_r is not None and m_r is not None:
            return [sc_i, dc_i, w_i, j_r, c_r, m_r]
        if j_r is not None:
            return [sc_i, dc_i, w_i, j_r]
        return [sc_i, dc_i, w_i]

    city_flows_bundle: dict[str, Any] = {
        "cities": [
            [str(r.ob), str(r.kk), round(float(r.lat), 4), round(float(r.lon), 4), int(r.n)]
            for r in cities_df.itertuples(index=False)
        ],
        "flows": {},
    }
    for k_num in (1, 2):
        rk = str(k_num)
        city_flows_bundle["flows"][rk] = {}
        sub_r = se_city[se_city["kolo"] == k_num]
        for yk in ("2024", "2025", "2026", "ALL"):
            sub_y = sub_r if yk == "ALL" else sub_r[sub_r["rok"] == int(yk)]
            city_flows_bundle["flows"][rk][yk] = {}
            for lyr, min_w in [
                ("PRELIV_REALIZOVANY", 1),
                ("PRELIV_PREFERENCE", 2 if k_num == 2 else (4 if yk == "ALL" else 2)),
                ("PRELIV_VYSAVANI", 2 if k_num == 2 else (3 if yk == "ALL" else 2)),
            ]:
                sl = sub_y[sub_y["vrstva"] == lyr]
                intra_s = sl[sl["sc"] == sl["dc"]].groupby("sc")["weight"].sum()
                inter_df = _pool_weighted(sl[sl["sc"] != sl["dc"]], ["sc", "dc"])
                inter_df = inter_df[inter_df["weight"] >= min_w].sort_values("weight", ascending=False)
                city_flows_bundle["flows"][rk][yk][lyr] = {
                    "e": [
                        _compact_city_edge(int(r.sc), int(r.dc), int(r.weight), r.avg_jpz, r.avg_cj, r.avg_ma)
                        for r in inter_df.itertuples(index=False)
                    ],
                    "intra": {str(int(k)): int(v) for k, v in intra_s.items() if int(v) > 0},
                }

    city_path = EXPORTS_DIR / "city_flows.json"
    city_path.write_text(
        json.dumps(_clean_json(city_flows_bundle), ensure_ascii=False, separators=(",", ":"), allow_nan=False),
        encoding="utf-8",
    )
    print(f"[APP-DATA] Saved exports/city_flows.json ({city_path.stat().st_size / 1e6:.2f} MB)")

    if WEBAPP_PUBLIC.exists():
        (WEBAPP_PUBLIC / "data").mkdir(parents=True, exist_ok=True)
        (WEBAPP_PUBLIC / "exports").mkdir(parents=True, exist_ok=True)
        shutil.copy2(out_path, WEBAPP_PUBLIC / "data" / "app_data.json")
        shutil.copy2(ext_path, WEBAPP_PUBLIC / "data" / "edges_extended.json")
        shutil.copy2(city_path, WEBAPP_PUBLIC / "data" / "city_flows.json")
        cz_geo = EXPORTS_DIR / "cz_kraje.geojson"
        if cz_geo.exists():
            shutil.copy2(cz_geo, WEBAPP_PUBLIC / "data" / "cz_kraje.geojson")
        for fname, fpath in generated_field_paths:
            shutil.copy2(fpath, WEBAPP_PUBLIC / "data" / fname)
        shutil.copy2(GEPHI_DIR / "skoly_preliv_2026.gexf", WEBAPP_PUBLIC / "exports" / "skoly_preliv_2026.gexf")
        n_dw_sync = 0
        for csv_f in DW_DIR.glob("dw_*.csv"):
            shutil.copy2(csv_f, WEBAPP_PUBLIC / "exports" / csv_f.name)
            n_dw_sync += 1
        print(f"[WEBAPP-SYNC] Mirrored app_data.json, .gexf and {n_dw_sync} DW CSVs into webapp/public/")


def main() -> None:
    setup_mpl()
    # Remove superseded combined double-panel figures so exports/figures/ stays 100% clean
    for old_stem in (
        "fig1_mezioborovy_preliv_jpz",
        "fig2_kraje_koridory_2026",
        "fig3_kvadranty_asymetrie_skol",
        "fig4_stabilita_a_zrizovatele",
        "fig5_demograficky_strestest_2035",
    ):
        for ext in (".png", ".svg"):
            p = FIG_DIR / f"{old_stem}{ext}"
            if p.exists():
                p.unlink()

    summary = json.loads((EXPORTS_DIR / "summary_metrics.json").read_text(encoding="utf-8"))
    df_schools = pd.read_parquet(STAGING_DIR / "staging_skoly_enriched_2026.parquet")
    df_so = pd.read_parquet(STAGING_DIR / "staging_skolobory_2024_2026.parquet")
    df_se = pd.read_parquet(STAGING_DIR / "staging_edges_skoly.parquet")
    df_sim = pd.read_parquet(STAGING_DIR / "staging_da_stresstest_2026_2035.parquet")
    df_ke = pd.read_csv(TABLES_DIR / "kraje_hrany_multiplex_2024_2026.csv")
    df_oe = pd.read_csv(TABLES_DIR / "kkov_hrany_multiplex_2024_2026.csv")
    df_kraje = pd.read_csv(TABLES_DIR / "kraje_14_souhrn_2026_2035.csv")
    df_kkov = pd.read_csv(TABLES_DIR / "kkov_souhrn_2026_2035.csv")
    df_founder = pd.read_csv(TABLES_DIR / "zrizovatele_souhrn_2026_2035.csv")
    df_arch = pd.read_csv(TABLES_DIR / "archetypy_strestest_2026_2035.csv")
    df_corridors = pd.read_csv(TABLES_DIR / "top_mezikrajske_koridory_2026.csv")
    df_top_flows = pd.read_csv(TABLES_DIR / "top_mezioborove_prelivy_2026.csv")
    df_hist = pd.read_csv(STAGING_DIR / "staging_cermat_hist_2017_2023.csv")
    df_reg_15 = pd.read_csv(STAGING_DIR / "staging_csu_kraje_vek15_2025_2040.csv")
    df_nat_proj = pd.read_csv(STAGING_DIR / "staging_csu_cr_vek15_varianty_2024_2040.csv")
    df_age3 = pd.read_csv(STAGING_DIR / "staging_csu_kraje_veky_11_13_15_2024_2040.csv")
    df_reg_hier = pd.read_csv(TABLES_DIR / "kraje_hierarchie_trophic_2026.csv")
    df_grav = pd.read_csv(
        TABLES_DIR / "gravitacni_excess_lift_2026.csv",
        dtype={"src_redizo": str, "dst_redizo": str},
    )

    make_fig3_1_kkov_bilance(df_kkov)
    make_fig3_2_kkov_toky(df_top_flows)
    make_fig3_3_zrizovatele(df_founder, summary)
    make_fig3_4_kraje_bilance(df_kraje)
    make_fig3_5_kraje_koridory(df_corridors)
    n_scatter = make_fig3_6_quadrants(df_schools, float(summary["median_real_in_jpz_threshold"]))
    make_fig3_7_demografie(df_hist, df_nat_proj, df_age3)
    make_fig3_8_strestest_kraje(df_kraje)
    make_fig3_9_strestest_archetypy(df_arch)
    print(f"[SCATTER] Exact plotted schools in fig3_6_kvadranty_skol: n = {n_scatter} / N = {len(df_schools)}")

    export_gephi_and_datawrapper(
        df_schools, df_se, df_kraje, df_kkov, df_founder, df_arch, df_nat_proj,
        df_corridors, df_top_flows, df_reg_hier, df_grav, df_age3,
    )
    build_webapp_bundle(
        df_schools, df_so, df_se, df_ke, df_oe, df_sim, df_kraje, df_kkov, df_founder,
        df_arch, df_reg_15, df_nat_proj, df_reg_hier, df_grav, df_age3, summary,
    )


if __name__ == "__main__":
    main()
