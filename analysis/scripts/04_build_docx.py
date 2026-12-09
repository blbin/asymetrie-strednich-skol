"""Build the publication-ready Czech Word document (`docs/4IT550_Trejtnar_Konkurencni_asymetrie_SS_CERMAT_CSU_ZS2026.docx`)
directly from the official VSE FIS LS26 thesis/report template
(`../Word BP a DP_verze_od_LS26.docx`), preserving ALL template styles, 5 sections,
Arabic main-body pagination, Roman Appendix pagination (I, II...), dynamic TOC,
native Word OMML display equations (MTDisplayEquation), numbered code listings
(Textprogramovhokdu), Styl1 tables, two-line Titulek captions above / notes below,
mandatory LS26 AI Declaration + Appendix A, and 1:1 native-width (15.50 cm) figures.
"""

from __future__ import annotations

import json
import re
from copy import deepcopy
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

import pandas as pd
from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]
TEMPLATE_PATH = ROOT.parent / "Word BP a DP_verze_od_LS26.docx"
MD_PATH = ROOT / "docs" / "report_ci_cermat_csu.md"
OUT_DOCX = ROOT / "docs" / "4IT550_Trejtnar_Konkurencni_asymetrie_SS_CERMAT_CSU_ZS2026.docx"
FIG_DIR = ROOT / "exports" / "figures"
TABLES_DIR = ROOT / "exports" / "tables"
SUMMARY_PATH = ROOT / "exports" / "summary_metrics.json"

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
M_NS = "http://schemas.openxmlformats.org/officeDocument/2006/math"
XML_NS = "http://www.w3.org/XML/1998/namespace"

# Exact printable text width of template: 21.0 - 2.5 - 2.5 - 0.5 gutter = 15.50 cm
PRINT_WIDTH_CM = 15.50


def fmt_cz(val: float | int | None, dec: int = 1, suffix: str = "", signed: bool = False) -> str:
    if val is None or (isinstance(val, float) and pd.isna(val)):
        return "—"
    q_exp = Decimal("1") if dec == 0 else Decimal(f"1e-{dec}")
    d = Decimal(str(val)).quantize(q_exp, rounding=ROUND_HALF_UP)
    if d == 0:
        d = Decimal("0").quantize(q_exp)
    prefix = "+" if signed and d > 0 else ""
    if dec == 0:
        s = f"{int(d):,}".replace(",", "\u00a0")
    else:
        s = f"{d:,.{dec}f}".replace(",", "\u00a0").replace(".", ",")
    return f"{prefix}{s}{suffix}".replace("-", "−")


def enable_update_fields_on_open(doc: Document) -> None:
    """Ensure Word refreshes TOC, STYLEREF, and SEQ fields automatically on open."""
    settings_el = doc.settings.element
    existing = settings_el.find(qn("w:updateFields"))
    if existing is None:
        uf = OxmlElement("w:updateFields")
        uf.set(qn("w:val"), "true")
        settings_el.append(uf)
    else:
        existing.set(qn("w:val"), "true")


def set_paragraph_style(p_el: Any, style_id: str) -> None:
    pPr = p_el.find(qn("w:pPr"))
    if pPr is None:
        pPr = OxmlElement("w:pPr")
        p_el.insert(0, pPr)
    pStyle = pPr.find(qn("w:pStyle"))
    if pStyle is None:
        pStyle = OxmlElement("w:pStyle")
        pPr.insert(0, pStyle)
    pStyle.set(qn("w:val"), style_id)


def make_p(style_id: str = "Normln") -> Any:
    p = OxmlElement("w:p")
    if style_id != "Normln":
        set_paragraph_style(p, style_id)
    return p


def add_run_xml(
    p_el: Any,
    text: str,
    *,
    bold: bool = False,
    italic: bool = False,
    font_name: str | None = None,
    size_pt: float | None = None,
    color_hex: str | None = None,
    vert_align: str | None = None,
) -> Any:
    r = OxmlElement("w:r")
    rPr = OxmlElement("w:rPr")
    has_rpr = False
    if font_name:
        rFonts = OxmlElement("w:rFonts")
        rFonts.set(qn("w:ascii"), font_name)
        rFonts.set(qn("w:hAnsi"), font_name)
        rFonts.set(qn("w:cs"), font_name)
        rPr.append(rFonts)
        has_rpr = True
    if bold:
        rPr.append(OxmlElement("w:b"))
        rPr.append(OxmlElement("w:bCs"))
        has_rpr = True
    if italic:
        rPr.append(OxmlElement("w:i"))
        rPr.append(OxmlElement("w:iCs"))
        has_rpr = True
    if size_pt is not None:
        sz = OxmlElement("w:sz")
        sz.set(qn("w:val"), str(int(round(size_pt * 2))))
        szCs = OxmlElement("w:szCs")
        szCs.set(qn("w:val"), str(int(round(size_pt * 2))))
        rPr.append(sz)
        rPr.append(szCs)
        has_rpr = True
    if color_hex:
        col = OxmlElement("w:color")
        col.set(qn("w:val"), color_hex)
        rPr.append(col)
        has_rpr = True
    if vert_align in ("subscript", "superscript"):
        va = OxmlElement("w:vertAlign")
        va.set(qn("w:val"), vert_align)
        rPr.append(va)
        has_rpr = True
    if has_rpr:
        r.append(rPr)
    t = OxmlElement("w:t")
    if text.startswith(" ") or text.endswith(" ") or "  " in text:
        t.set(f"{{{XML_NS}}}space", "preserve")
    t.text = text
    r.append(t)
    p_el.append(r)
    return r


def _emit_styled_math_text(
    p_el: Any,
    text: str,
    *,
    bold: bool = False,
    size_pt: float | None = None,
    vert_align: str | None = None,
    is_script: bool = False,
) -> None:
    """Emit math run(s) italicizing single-letter Latin variables and subscript indices (uv/vu/i/u/v)."""
    if not text:
        return
    parts = re.findall(r"[A-Za-z]+|[^A-Za-z]+", text)
    for part in parts:
        is_var = part.isascii() and part.isalpha() and (
            len(part) == 1 or (is_script and part in {"uv", "vu"})
        )
        add_run_xml(
            p_el,
            part,
            bold=bold,
            italic=is_var,
            size_pt=size_pt,
            vert_align=vert_align,
        )


def _emit_omml_hat_mu_uv(p_el: Any, sz_half_pt: int = 20) -> None:
    """Emit native inline OMML math for hat(mu)_{uv} so Cambria Math renders circumflex cleanly."""
    mu_acc = f"<m:acc><m:accPr><m:chr m:val=\"&#x0302;\"/></m:accPr><m:e>{mr('μ', sz_half_pt=sz_half_pt)}</m:e></m:acc>"
    omath = parse_xml(
        f'<m:oMath {nsdecls("m", "w")}>{msub(mu_acc, mr("uv", sz_half_pt=sz_half_pt))}</m:oMath>'
    )
    p_el.append(omath)


def _emit_math_runs(p_el: Any, expr: str, base_bold: bool = False, size_pt: float | None = None) -> None:
    """Render inline LaTeX-like tokens cleanly using Unicode + native Word sub/superscript runs."""
    raw = expr.strip()
    if r"\hat{\mu}_{uv}" in raw:
        parts = raw.split(r"\hat{\mu}_{uv}")
        sz_hp = int(round((size_pt or 10.0) * 2))
        for idx, chunk in enumerate(parts):
            if chunk:
                _emit_math_runs(p_el, chunk, base_bold=base_bold, size_pt=size_pt)
            if idx < len(parts) - 1:
                _emit_omml_hat_mu_uv(p_el, sz_half_pt=sz_hp)
        return

    s = re.sub(r"\\(?:text|mathrm)\{([^}]+)\}", r"\1", raw)
    repl = [
        (r"\mathbb{E}", "E"),
        (r"\hat{w}", "ŵ"),
        (r"\hat{\mu}", "μ̂"),
        (r"\mu", "μ"),
        (r"\Delta", "Δ"),
        (r"\neq", "≠"),
        (r"\times", "×"),
        (r"\ge", "≥"),
        (r"\le", "≤"),
        (r"\to", "→"),
        (r"\rho", "ρ"),
        (r"\beta", "β"),
        (r"\varepsilon", "ε"),
        (r"\ln", "ln"),
        (r"{,}", ","),
        (r"\,", "\u00a0"),
        (r"\ ", "\u00a0"),
        (r"\%", "%"),
    ]
    for k, v in repl:
        s = s.replace(k, v)
    # Normalize minus inside math to typographic minus
    s = re.sub(r"(?<!\w)-(?=\s*[\d\wβ])", "−", s)

    # Parse chunks of base, _{sub}, ^{sup}, _x, ^x
    token_re = re.compile(r"(_\{[^}]+\}|\^\{[^}]+\}|_[A-Za-z0-9]+|\^[A-Za-z0-9\-−]+)")
    pos = 0
    for m in token_re.finditer(s):
        if m.start() > pos:
            chunk = s[pos : m.start()].replace("{", "").replace("}", "")
            _emit_styled_math_text(p_el, chunk, bold=base_bold, size_pt=size_pt)
        tok = m.group(0)
        is_sub = tok.startswith("_")
        inner = tok[2:-1] if tok[1] == "{" else tok[1:]
        _emit_styled_math_text(
            p_el,
            inner,
            bold=base_bold,
            size_pt=size_pt,
            vert_align="subscript" if is_sub else "superscript",
            is_script=True,
        )
        pos = m.end()
    if pos < len(s):
        tail = s[pos:].replace("{", "").replace("}", "")
        _emit_styled_math_text(p_el, tail, bold=base_bold, size_pt=size_pt)


_BOOKMARK_COUNTER = 100


def _next_bookmark_id() -> str:
    global _BOOKMARK_COUNTER
    _BOOKMARK_COUNTER += 1
    return str(_BOOKMARK_COUNTER)


def append_bookmark_runs(p_el: Any, bookmark_name: str, runs: list[Any]) -> None:
    bm_id = _next_bookmark_id()
    bm_start = OxmlElement("w:bookmarkStart")
    bm_start.set(qn("w:id"), bm_id)
    bm_start.set(qn("w:name"), bookmark_name)
    p_el.append(bm_start)
    for r in runs:
        p_el.append(r)
    bm_end = OxmlElement("w:bookmarkEnd")
    bm_end.set(qn("w:id"), bm_id)
    p_el.append(bm_end)


REF_BOOKMARKS = {
    "Tabulka 1.1": "ref_tab_1_1",
    "Výpis 2.1": "ref_vypis_2_1",
    "Obrázek 3.1": "ref_obr_3_1",
    "Obrázek 3.2": "ref_obr_3_2",
    "Obrázek 3.3": "ref_obr_3_3",
    "Obrázek 3.4": "ref_obr_3_4",
    "Obrázek 3.5": "ref_obr_3_5",
    "Obrázek 3.6": "ref_obr_3_6",
    "Obrázek 3.7": "ref_obr_3_7",
    "Obrázek 3.8": "ref_obr_3_8",
    "Obrázek 3.9": "ref_obr_3_9",
    "Tabulka 3.1": "ref_tab_3_1",
    "Tabulka B.1": "ref_tab_B_1",
    "Tabulka B.2": "ref_tab_B_2",
    "Tabulka B.3": "ref_tab_B_3",
    "Tabulka B.4": "ref_tab_B_4",
    "Tabulka B.5": "ref_tab_B_5",
    "Obrázek B.1": "ref_obr_B_1",
}
REF_PATTERN = re.compile(
    r"\b(Tabulka\s+(?:1\.1|3\.1|B\.[1-5])|Obrázek\s+(?:3\.[1-9]|B\.1)|Výpis\s+2\.1)\b"
)


def _emit_plain_with_refs(
    p_el: Any,
    chunk: str,
    *,
    bold: bool = False,
    italic: bool = False,
    size_pt: float | None = None,
    color_hex: str | None = None,
    enable_refs: bool = True,
) -> None:
    if not enable_refs or not REF_PATTERN.search(chunk):
        add_run_xml(
            p_el, chunk, bold=bold, italic=italic, size_pt=size_pt, color_hex=color_hex
        )
        return
    pos = 0
    for m in REF_PATTERN.finditer(chunk):
        if m.start() > pos:
            add_run_xml(
                p_el, chunk[pos : m.start()], bold=bold, italic=italic, size_pt=size_pt, color_hex=color_hex
            )
        label = re.sub(r"\s+", " ", m.group(1))
        bm = REF_BOOKMARKS.get(label)
        if bm:
            for r in make_fld_run("ref", f" REF {bm} \\h \\* CHARFORMAT ", label, bold=bold, italic=italic, size_pt=size_pt):
                p_el.append(r)
        else:
            add_run_xml(p_el, m.group(1), bold=bold, italic=italic, size_pt=size_pt, color_hex=color_hex)
        pos = m.end()
    if pos < len(chunk):
        add_run_xml(
            p_el, chunk[pos:], bold=bold, italic=italic, size_pt=size_pt, color_hex=color_hex
        )


def append_rich_inline(
    p_el: Any,
    text: str,
    *,
    base_bold: bool = False,
    base_italic: bool = False,
    size_pt: float | None = None,
    color_hex: str | None = None,
    enable_refs: bool = True,
) -> None:
    """Recursively render **bold**, *italic*, `code`, $math$, and dynamic REF fields without leaking raw markup."""
    # Match bold (**...**), italic (*...*), inline code (`...`), or inline math ($...$)
    pat = re.compile(r"(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`|\$[^$]+\$)")
    pos = 0
    for m in pat.finditer(text):
        if m.start() > pos:
            _emit_plain_with_refs(
                p_el,
                text[pos : m.start()],
                bold=base_bold,
                italic=base_italic,
                size_pt=size_pt,
                color_hex=color_hex,
                enable_refs=enable_refs,
            )
        tok = m.group(0)
        if tok.startswith("**") and tok.endswith("**"):
            append_rich_inline(
                p_el, tok[2:-2], base_bold=True, base_italic=base_italic, size_pt=size_pt, color_hex=color_hex, enable_refs=enable_refs
            )
        elif tok.startswith("*") and tok.endswith("*"):
            append_rich_inline(
                p_el, tok[1:-1], base_bold=base_bold, base_italic=True, size_pt=size_pt, color_hex=color_hex, enable_refs=enable_refs
            )
        elif tok.startswith("`") and tok.endswith("`"):
            add_run_xml(
                p_el,
                tok[1:-1],
                bold=base_bold,
                italic=base_italic,
                font_name="Consolas",
                size_pt=(size_pt - 0.5) if size_pt else 9.5,
                color_hex=color_hex,
            )
        elif tok.startswith("$") and tok.endswith("$"):
            _emit_math_runs(p_el, tok[1:-1], base_bold=base_bold, size_pt=size_pt)
        pos = m.end()
    if pos < len(text):
        _emit_plain_with_refs(
            p_el,
            text[pos:],
            bold=base_bold,
            italic=base_italic,
            size_pt=size_pt,
            color_hex=color_hex,
            enable_refs=enable_refs,
        )


def make_fld_run(
    fld_type: str,
    instr: str | None = None,
    cached: str | None = None,
    bold: bool = True,
    italic: bool = False,
    size_pt: float | None = None,
) -> list[Any]:
    """Create native Word complex field runs (begin -> instrText -> separate -> cached -> end)."""
    runs = []
    def _mk_rpr():
        rPr = OxmlElement("w:rPr")
        if bold:
            rPr.append(OxmlElement("w:b"))
            rPr.append(OxmlElement("w:bCs"))
        if italic:
            rPr.append(OxmlElement("w:i"))
            rPr.append(OxmlElement("w:iCs"))
        if size_pt is not None:
            sz = OxmlElement("w:sz")
            sz.set(qn("w:val"), str(int(round(size_pt * 2))))
            szCs = OxmlElement("w:szCs")
            szCs.set(qn("w:val"), str(int(round(size_pt * 2))))
            rPr.append(sz)
            rPr.append(szCs)
        if fld_type != "ref":
            rPr.append(OxmlElement("w:noProof"))
        return rPr

    r_beg = OxmlElement("w:r")
    r_beg.append(_mk_rpr())
    fc1 = OxmlElement("w:fldChar")
    fc1.set(qn("w:fldCharType"), "begin")
    r_beg.append(fc1)
    runs.append(r_beg)

    r_ins = OxmlElement("w:r")
    r_ins.append(_mk_rpr())
    it = OxmlElement("w:instrText")
    it.set(f"{{{XML_NS}}}space", "preserve")
    it.text = instr or ""
    r_ins.append(it)
    runs.append(r_ins)

    r_sep = OxmlElement("w:r")
    r_sep.append(_mk_rpr())
    fc2 = OxmlElement("w:fldChar")
    fc2.set(qn("w:fldCharType"), "separate")
    r_sep.append(fc2)
    runs.append(r_sep)

    r_val = OxmlElement("w:r")
    r_val.append(_mk_rpr())
    t = OxmlElement("w:t")
    t.text = cached or "1"
    r_val.append(t)
    runs.append(r_val)

    r_end = OxmlElement("w:r")
    r_end.append(_mk_rpr())
    fc3 = OxmlElement("w:fldChar")
    fc3.set(qn("w:fldCharType"), "end")
    r_end.append(fc3)
    runs.append(r_end)
    return runs


def make_template_caption_pair(
    label: str,
    seq_name: str,
    chap_cached: str,
    num_cached: str,
    title: str,
    *,
    bookmark_name: str | None = None,
    page_break_before: bool = False,
) -> tuple[Any, Any]:
    r"""Create the exact 2-line VSE FIS template caption pair (style 'Titulek'):
    Line 1 (bold):   Obrázek {STYLEREF 1 \s}.{SEQ Obr. \* ARABIC \s 1}
    Line 2 (italic): Title text (both keepNext so caption never orphans from object).
    """
    p1 = make_p("Titulek")
    pPr1 = p1.find(qn("w:pPr"))
    if page_break_before:
        pPr1.append(OxmlElement("w:pageBreakBefore"))
    pPr1.append(OxmlElement("w:keepNext"))
    sp1 = OxmlElement("w:spacing")
    sp1.set(qn("w:before"), "160")
    sp1.set(qn("w:after"), "20")
    pPr1.append(sp1)
    jc1 = OxmlElement("w:jc")
    jc1.set(qn("w:val"), "left")
    pPr1.append(jc1)

    bm_runs: list[Any] = []
    r_lbl = OxmlElement("w:r")
    rPr_lbl = OxmlElement("w:rPr")
    rPr_lbl.append(OxmlElement("w:b"))
    rPr_lbl.append(OxmlElement("w:bCs"))
    r_lbl.append(rPr_lbl)
    t_lbl = OxmlElement("w:t")
    t_lbl.set(f"{{{XML_NS}}}space", "preserve")
    t_lbl.text = f"{label} "
    r_lbl.append(t_lbl)
    bm_runs.append(r_lbl)

    if "." in chap_cached and chap_cached.startswith("B"):
        # Explicit Appendix letter label (since Nadpis2plohy is not Heading 1)
        r_b = OxmlElement("w:r")
        rPr_b = OxmlElement("w:rPr")
        rPr_b.append(OxmlElement("w:b"))
        rPr_b.append(OxmlElement("w:bCs"))
        r_b.append(rPr_b)
        t_b = OxmlElement("w:t")
        t_b.text = f"B.{num_cached}"
        r_b.append(t_b)
        bm_runs.append(r_b)
    else:
        bm_runs.extend(make_fld_run("styleref", " STYLEREF 1 \\s ", chap_cached, bold=True))
        r_dot = OxmlElement("w:r")
        rPr_dot = OxmlElement("w:rPr")
        rPr_dot.append(OxmlElement("w:b"))
        rPr_dot.append(OxmlElement("w:bCs"))
        r_dot.append(rPr_dot)
        t_dot = OxmlElement("w:t")
        t_dot.text = "."
        r_dot.append(t_dot)
        bm_runs.append(r_dot)
        bm_runs.extend(make_fld_run("seq", f" SEQ {seq_name} \\* ARABIC \\s 1 ", num_cached, bold=True))

    if bookmark_name:
        append_bookmark_runs(p1, bookmark_name, bm_runs)
    else:
        for r in bm_runs:
            p1.append(r)

    p2 = make_p("Titulek")
    pPr2 = p2.find(qn("w:pPr"))
    pPr2.append(OxmlElement("w:keepNext"))
    sp2 = OxmlElement("w:spacing")
    sp2.set(qn("w:before"), "0")
    sp2.set(qn("w:after"), "100")
    pPr2.append(sp2)
    append_rich_inline(p2, title, base_italic=True, enable_refs=False)
    return p1, p2


def make_note_below(note_text: str) -> Any:
    """Create the template-compliant note/source paragraph directly below figure/table/code.
    Left-aligned so soft line break before 'Zdroj:' never triggers justified word-stretching.
    """
    p = make_p("Normln")
    pPr = p.find(qn("w:pPr"))
    if pPr is None:
        pPr = OxmlElement("w:pPr")
        p.insert(0, pPr)
    sp = OxmlElement("w:spacing")
    sp.set(qn("w:before"), "40")
    sp.set(qn("w:after"), "150")
    pPr.append(sp)
    jc = OxmlElement("w:jc")
    jc.set(qn("w:val"), "left")
    pPr.append(jc)
    # Split cleanly when both Poznámka: and Zdroj: exist
    parts = re.split(r"\s+(?=Zdroj:)", note_text.strip(), maxsplit=1)
    for idx, part in enumerate(parts):
        if idx > 0:
            r_br = OxmlElement("w:r")
            r_br.append(OxmlElement("w:br"))
            p.append(r_br)
        styled = re.sub(r"\b(Poznámka:|Zdroj:)", r"**\1**", part)
        append_rich_inline(p, styled, size_pt=9.0, color_hex="2D3748")
    return p


def make_omml_display_equation(omml_inner: str, eq_number: str) -> Any:
    """Create a genuine VSE template MTDisplayEquation paragraph with native Word OMML
    centered via tab 1 and right-aligned equation number via tab 2.
    """
    p_xml = f"""
    <w:p {nsdecls("w", "m")}>
      <w:pPr>
        <w:pStyle w:val="MTDisplayEquation"/>
        <w:spacing w:before="100" w:after="100"/>
        <w:tabs>
          <w:tab w:val="center" w:pos="4393"/>
          <w:tab w:val="right" w:pos="8786"/>
        </w:tabs>
      </w:pPr>
      <w:r><w:tab/></w:r>
      <m:oMath>{omml_inner}</m:oMath>
      <w:r><w:tab/></w:r>
      <w:r><w:t>({eq_number})</w:t></w:r>
    </w:p>
    """
    return parse_xml(p_xml)


def mr(txt: str, normal: bool = False, sz_half_pt: int | None = None) -> str:
    sty = '<m:rPr><m:sty m:val="p"/></m:rPr>' if normal else ""
    sz = f'<w:sz w:val="{sz_half_pt}"/><w:szCs w:val="{sz_half_pt}"/>' if sz_half_pt else ""
    return f'<m:r>{sty}<w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/>{sz}</w:rPr><m:t xml:space="preserve">{txt}</m:t></m:r>'


def msub(base_xml: str, sub_xml: str) -> str:
    return f"<m:sSub><m:e>{base_xml}</m:e><m:sub>{sub_xml}</m:sub></m:sSub>"


def msubsup(base_xml: str, sub_xml: str, sup_xml: str) -> str:
    return f"<m:sSubSup><m:e>{base_xml}</m:e><m:sub>{sub_xml}</m:sub><m:sup>{sup_xml}</m:sup></m:sSubSup>"


def mfrac(num_xml: str, den_xml: str) -> str:
    return f"<m:f><m:num>{num_xml}</m:num><m:den>{den_xml}</m:den></m:f>"


def build_eq_2_1() -> Any:
    # A_{uv} = (w_{uv} - w_{vu}) / (w_{uv} + w_{vu})
    num = msub(mr("w"), mr("uv")) + mr(" − ") + msub(mr("w"), mr("vu"))
    den = msub(mr("w"), mr("uv")) + mr(" + ") + msub(mr("w"), mr("vu"))
    inner = msub(mr("A"), mr("uv")) + mr(" = ") + mfrac(num, den)
    return make_omml_display_equation(inner, "2.1")


def build_eq_2_2() -> Any:
    # NSI_i = (w_i^{out} - w_i^{in}) / (w_i^{out} + w_i^{in})
    w_out = msubsup(mr("w"), mr("i"), mr("out", normal=True))
    w_in = msubsup(mr("w"), mr("i"), mr("in", normal=True))
    inner = msub(mr("NSI", normal=True), mr("i")) + mr(" = ") + mfrac(w_out + mr(" − ") + w_in, w_out + mr(" + ") + w_in)
    return make_omml_display_equation(inner, "2.2")


def build_eq_2_3() -> Any:
    # E[w_{uv}] = exp(\beta_0 + \beta_1 ln W_u^{out} + \beta_2 ln W_v^{in} + \beta_3 ln(d_{uv}+1) + \beta_4 I(kraj_u = kraj_v))
    sz = 18  # 9.0 pt Cambria Math for crisp breathing room before right-aligned (2.3)
    lhs = mr("E[", normal=True, sz_half_pt=sz) + msub(mr("w", sz_half_pt=sz), mr("uv", sz_half_pt=sz)) + mr("]", normal=True, sz_half_pt=sz)
    rhs_exp = (
        msub(mr("β", sz_half_pt=sz), mr("0", normal=True, sz_half_pt=sz))
        + mr(" + ", sz_half_pt=sz)
        + msub(mr("β", sz_half_pt=sz), mr("1", normal=True, sz_half_pt=sz))
        + mr(" ln ", normal=True, sz_half_pt=sz)
        + msubsup(mr("W", sz_half_pt=sz), mr("u", sz_half_pt=sz), mr("out", normal=True, sz_half_pt=sz))
        + mr(" + ", sz_half_pt=sz)
        + msub(mr("β", sz_half_pt=sz), mr("2", normal=True, sz_half_pt=sz))
        + mr(" ln ", normal=True, sz_half_pt=sz)
        + msubsup(mr("W", sz_half_pt=sz), mr("v", sz_half_pt=sz), mr("in", normal=True, sz_half_pt=sz))
        + mr(" + ", sz_half_pt=sz)
        + msub(mr("β", sz_half_pt=sz), mr("3", normal=True, sz_half_pt=sz))
        + mr(" ln(", normal=True, sz_half_pt=sz)
        + msub(mr("d", sz_half_pt=sz), mr("uv", sz_half_pt=sz))
        + mr("+1)", normal=True, sz_half_pt=sz)
        + mr(" + ", sz_half_pt=sz)
        + msub(mr("β", sz_half_pt=sz), mr("4", normal=True, sz_half_pt=sz))
        + mr("I", normal=False, sz_half_pt=sz)
        + mr("(", normal=True, sz_half_pt=sz)
        + msub(mr("kraj", normal=True, sz_half_pt=sz), mr("u", sz_half_pt=sz))
        + mr("=", sz_half_pt=sz)
        + msub(mr("kraj", normal=True, sz_half_pt=sz), mr("v", sz_half_pt=sz))
        + mr(")", normal=True, sz_half_pt=sz)
    )
    rhs = mr("exp(", normal=True, sz_half_pt=sz) + rhs_exp + mr(")", normal=True, sz_half_pt=sz)
    return make_omml_display_equation(lhs + mr(" = ", sz_half_pt=sz) + rhs, "2.3")


def make_code_listing_p(lines: list[str]) -> Any:
    """Create template-native 'Textprogramovhokdu' single shaded paragraph with line numbers."""
    p = make_p("Textprogramovhokdu")
    pPr = p.find(qn("w:pPr"))
    pPr.append(OxmlElement("w:keepLines"))
    sp = OxmlElement("w:spacing")
    sp.set(qn("w:before"), "40")
    sp.set(qn("w:after"), "60")
    sp.set(qn("w:line"), "240")
    sp.set(qn("w:lineRule"), "auto")
    pPr.append(sp)
    for idx, line in enumerate(lines, start=1):
        add_run_xml(p, f"{idx:<2d}  ", font_name="Consolas", size_pt=8.5, color_hex="64748B")
        add_run_xml(p, line, font_name="Consolas", size_pt=8.5, color_hex="141B24")
        if idx < len(lines):
            r_br = OxmlElement("w:r")
            r_br.append(OxmlElement("w:br"))
            p.append(r_br)
    return p


def make_list_p(text: str, num_id: str, ilvl: str = "0") -> Any:
    """Create a native template list paragraph (Odstavecseseznamem + numId)."""
    p = make_p("Odstavecseseznamem")
    pPr = p.find(qn("w:pPr"))
    numPr = OxmlElement("w:numPr")
    il = OxmlElement("w:ilvl")
    il.set(qn("w:val"), ilvl)
    ni = OxmlElement("w:numId")
    ni.set(qn("w:val"), num_id)
    numPr.append(il)
    numPr.append(ni)
    pPr.append(numPr)
    sp = OxmlElement("w:spacing")
    sp.set(qn("w:before"), "20")
    sp.set(qn("w:after"), "60")
    pPr.append(sp)
    append_rich_inline(p, text)
    return p


def build_styl1_table(
    doc: Document,
    headers: list[str],
    rows: list[list[str]],
    col_widths_cm: list[float],
    right_align_cols: set[int] | None = None,
    font_size_pt: float = 8.5,
) -> Any:
    """Create a clean VSE template table using style 'Styl1' + 'Textvtabulce'
    (horizontal rules only, zero vertical borders, repeat header row, cantSplit).
    Returns the detached <w:tbl> element ready for insertion at any anchor.
    """
    right_align_cols = right_align_cols or set()
    tbl = doc.add_table(rows=1 + len(rows), cols=len(headers))
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False

    tblPr = tbl._tbl.tblPr
    tblStyle = tblPr.find(qn("w:tblStyle"))
    if tblStyle is None:
        tblStyle = OxmlElement("w:tblStyle")
        tblPr.insert(0, tblStyle)
    tblStyle.set(qn("w:val"), "Styl1")

    # Explicit width = sum(col_widths_cm)
    total_dxa = int(round(sum(col_widths_cm) / 2.54 * 1440))
    tblW = tblPr.find(qn("w:tblW"))
    if tblW is None:
        tblW = OxmlElement("w:tblW")
        tblPr.append(tblW)
    tblW.set(qn("w:w"), str(total_dxa))
    tblW.set(qn("w:type"), "dxa")

    # Clean academic horizontal-only borders (top 1.5pt, header bottom 1pt, innerH 0.5pt light, bottom 1.5pt, NO verticals)
    borders_xml = parse_xml(
        f"""
        <w:tblBorders {nsdecls("w")}>
          <w:top w:val="single" w:sz="12" w:space="0" w:color="141B24"/>
          <w:bottom w:val="single" w:sz="12" w:space="0" w:color="141B24"/>
          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="CBD2D9"/>
          <w:left w:val="none"/>
          <w:right w:val="none"/>
          <w:insideV w:val="none"/>
        </w:tblBorders>
        """
    )
    old_b = tblPr.find(qn("w:tblBorders"))
    if old_b is not None:
        tblPr.remove(old_b)
    tblPr.append(borders_xml)

    # Compact cell margins
    cell_mar = parse_xml(
        f"""
        <w:tblCellMar {nsdecls("w")}>
          <w:top w:w="55" w:type="dxa"/>
          <w:bottom w:w="55" w:type="dxa"/>
          <w:left w:w="75" w:type="dxa"/>
          <w:right w:w="75" w:type="dxa"/>
        </w:tblCellMar>
        """
    )
    tblPr.append(cell_mar)

    all_rows = [headers] + rows
    for r_idx, row_vals in enumerate(all_rows):
        tr = tbl.rows[r_idx]._tr
        trPr = tr.find(qn("w:trPr"))
        if trPr is None:
            trPr = OxmlElement("w:trPr")
            tr.insert(0, trPr)
        trPr.append(OxmlElement("w:cantSplit"))
        if r_idx == 0:
            trPr.append(OxmlElement("w:tblHeader"))

        for c_idx, val in enumerate(row_vals):
            cell = tbl.rows[r_idx].cells[c_idx]
            tc = cell._tc
            tcPr = tc.get_or_add_tcPr()
            w_dxa = int(round(col_widths_cm[c_idx] / 2.54 * 1440))
            tcW = tcPr.find(qn("w:tcW"))
            if tcW is None:
                tcW = OxmlElement("w:tcW")
                tcPr.append(tcW)
            tcW.set(qn("w:w"), str(w_dxa))
            tcW.set(qn("w:type"), "dxa")

            if r_idx == 0:
                shd = parse_xml(f'<w:shd {nsdecls("w")} w:val="clear" w:color="auto" w:fill="F1F5F9"/>')
                tcPr.append(shd)
                bdr = parse_xml(
                    f'<w:tcBorders {nsdecls("w")}><w:bottom w:val="single" w:sz="8" w:space="0" w:color="141B24"/></w:tcBorders>'
                )
                tcPr.append(bdr)

            p = cell.paragraphs[0]._p
            # Clear any existing runs
            for child in list(p):
                p.remove(child)
            set_paragraph_style(p, "Textvtabulce")
            pPr = p.find(qn("w:pPr"))
            jc = OxmlElement("w:jc")
            jc.set(qn("w:val"), "right" if c_idx in right_align_cols else "left")
            pPr.append(jc)
            sp = OxmlElement("w:spacing")
            sp.set(qn("w:before"), "20")
            sp.set(qn("w:after"), "20")
            pPr.append(sp)
            append_rich_inline(p, val, base_bold=(r_idx == 0), size_pt=font_size_pt)

    # Detach from end of body so caller inserts at exact anchor
    tbl_el = tbl._tbl
    tbl_el.getparent().remove(tbl_el)
    return tbl_el


def make_image_p(doc: Document, img_path: Path, width_cm: float = PRINT_WIDTH_CM) -> Any:
    """Create a centered image paragraph at exact native width and detach it for anchor insertion."""
    p = doc.add_paragraph()
    p.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p.paragraph_format.space_before = Pt(3)
    p.paragraph_format.space_after = Pt(3)
    p.paragraph_format.keep_with_next = True
    run = p.add_run()
    run.add_picture(str(img_path), width=Cm(width_cm))
    p_el = p._p
    p_el.getparent().remove(p_el)
    return p_el


def update_cover_page(cover_sdt: Any) -> None:
    """Populate the VSE FIS Cover Page SDT cleanly while preserving all template cover styles."""
    rules: list[tuple[str, str, int | None]] = [
        ("[Název práce]", "Modelování konkurenční asymetrie na trhu středního vzdělávání: Síťová analýza přelivu uchazečů nad otevřenými daty Cermatu a ČSÚ v praxi CI", 30),
        ("PRÁCE", "INDIVIDUÁLNÍ SEMESTRÁLNÍ PRÁCE", None),
        ("Studijní program:", "Předmět: 4IT550 – Competitive Intelligence (ZS 2026/2027)", None),
        ("Specializace:", "Forma výstupu: Otevřená data a statistiky (Report o informačním zdroji)", None),
        ("Autor:", "Autor: Patrik Trejtnar (trep01@vse.cz)", None),
        ("Praha,", "Praha, prosinec 2026", None),
    ]
    to_remove = []
    for p in cover_sdt.iter(qn("w:p")):
        raw_txt = "".join(p.itertext())
        norm_txt = re.sub(r"\s+", " ", raw_txt).strip()
        if not norm_txt:
            continue
        if norm_txt.startswith("Vedoucí ") or norm_txt.startswith("Konzultant "):
            to_remove.append(p)
            continue
        for needle, new_s, sz_half in rules:
            if needle in norm_txt:
                runs = list(p.findall(qn("w:r")))
                first_rPr = deepcopy(runs[0].find(qn("w:rPr"))) if runs and runs[0].find(qn("w:rPr")) is not None else None
                for ch in list(p):
                    if ch.tag != qn("w:pPr"):
                        p.remove(ch)
                r = OxmlElement("w:r")
                rPr = first_rPr if first_rPr is not None else OxmlElement("w:rPr")
                if sz_half is not None:
                    for sz_tag in ("w:sz", "w:szCs"):
                        sz_el = rPr.find(qn(sz_tag))
                        if sz_el is None:
                            sz_el = OxmlElement(sz_tag)
                            rPr.append(sz_el)
                        sz_el.set(qn("w:val"), str(sz_half))
                if len(rPr):
                    r.append(rPr)
                t = OxmlElement("w:t")
                t.text = new_s
                r.append(t)
                p.append(r)
                break
    for p in to_remove:
        p.getparent().remove(p)


def set_rich_text_preserve_style(p_el: Any, text: str) -> None:
    """Replace paragraph text with rich inline rendering (**bold**, *italic*, $math$, `code`) preserving pPr."""
    for ch in list(p_el):
        if ch.tag != qn("w:pPr"):
            p_el.remove(ch)
    append_rich_inline(p_el, text)


def set_simple_text_preserve_style(p_el: Any, text: str) -> None:
    """Replace text inside an existing template paragraph while preserving pPr and first run rPr."""
    runs = p_el.findall(f"{{{W_NS}}}r")
    first_rPr = deepcopy(runs[0].find(f"{{{W_NS}}}rPr")) if runs and runs[0].find(f"{{{W_NS}}}rPr") is not None else None
    for ch in list(p_el):
        if ch.tag != qn("w:pPr"):
            p_el.remove(ch)
    r = OxmlElement("w:r")
    if first_rPr is not None:
        # Strip red/blue template highlight colors if present
        col = first_rPr.find(qn("w:color"))
        if col is not None:
            first_rPr.remove(col)
        r.append(first_rPr)
    t = OxmlElement("w:t")
    t.text = text
    r.append(t)
    p_el.append(r)


def parse_report_sections(md_text: str) -> dict[str, Any]:
    """Parse Abstrakt, Abstract, Keywords, core sections, and References from docs/report_ci_cermat_csu.md."""
    def _extract(start_hdr: str, end_hdr: str) -> str:
        s = md_text.split(start_hdr, 1)[1]
        return s.split(end_hdr, 1)[0].strip()

    cz_abs_blk = _extract("## Abstrakt", "## Abstract")
    cz_abs, cz_kw = cz_abs_blk.split("**Klíčová slova:**", 1)
    en_abs_blk = _extract("## Abstract", "---\n\n## Úvod")
    en_abs, en_kw = en_abs_blk.split("**Keywords:**", 1)

    refs_blk = md_text.split("## Použitá literatura", 1)[1].strip()
    refs = [r.strip() for r in refs_blk.split("\n\n") if r.strip()]

    return {
        "cz_abs": cz_abs.strip(),
        "cz_kw": cz_kw.strip(),
        "en_abs": en_abs.strip(),
        "en_kw": en_kw.strip(),
        "refs": refs,
    }


def extract_md_block(md_text: str, heading: str, next_heading: str | None) -> str:
    part = md_text.split(heading, 1)[1]
    if next_heading:
        part = part.split(next_heading, 1)[0]
    return part.strip().strip("-").strip()


def main() -> None:
    if not TEMPLATE_PATH.exists():
        raise FileNotFoundError(f"Official VSE template not found: {TEMPLATE_PATH}")

    md_text = MD_PATH.read_text(encoding="utf-8")
    parsed = parse_report_sections(md_text)
    summary = json.loads(SUMMARY_PATH.read_text(encoding="utf-8"))
    df_kraje = pd.read_csv(TABLES_DIR / "kraje_14_souhrn_2026_2035.csv")
    df_troph = pd.read_csv(TABLES_DIR / "kraje_hierarchie_trophic_2026.csv")
    df_grav = pd.read_csv(TABLES_DIR / "gravitacni_excess_lift_2026.csv", dtype={"src_redizo": str, "dst_redizo": str})

    doc = Document(str(TEMPLATE_PATH))
    enable_update_fields_on_open(doc)

    body = doc.element.body
    children = list(body)

    # 1. SECTION 0: Cover page SDT (B000)
    update_cover_page(children[0])

    # 2. SECTION 1: Official LS26 AI Declaration (B002..B023)
    # Remove instruction (B003), option 1 (B004), unused AI bullets (B010, B011, B012), empty bullet (B017), and Poděkování Lorem ipsum (B019..B022)
    set_simple_text_preserve_style(
        children[5],
        "Potvrzuji, že při přípravě předložené práce byly použity nástroje umělé inteligence. Konkrétně byly použity těmito způsoby:",
    )
    set_simple_text_preserve_style(children[9], "generování části zdrojových kódů.")
    set_simple_text_preserve_style(
        children[18],
        "přijímám plnou odpovědnost za celý obsah předložené práce.",
    )
    for idx in (3, 4, 10, 11, 12, 17, 19, 20, 21, 22):
        body.remove(children[idx])

    # 3. SECTION 2: Abstrakt + Klíčová slova + Abstract + Keywords + Obsah (TOC)
    set_rich_text_preserve_style(children[25], parsed["cz_abs"])
    for idx in (26, 27):
        body.remove(children[idx])
    set_simple_text_preserve_style(children[29], parsed["cz_kw"])
    set_rich_text_preserve_style(children[32], parsed["en_abs"])
    for idx in (33, 34):
        body.remove(children[idx])
    set_simple_text_preserve_style(children[36], parsed["en_kw"])

    # Insert Seznam zkratek (on a fresh Roman page inside Section 2 right after Obsah)
    sect2_break = children[39]
    p_zkr_h = make_p("Nadpis1neslovan")
    p_zkr_pr = p_zkr_h.find(qn("w:pPr"))
    if p_zkr_pr is None:
        p_zkr_pr = OxmlElement("w:pPr")
        p_zkr_h.insert(0, p_zkr_pr)
    p_zkr_pr.append(OxmlElement("w:pageBreakBefore"))
    add_run_xml(p_zkr_h, "Seznam zkratek")
    sect2_break.addprevious(p_zkr_h)

    abbr_headers = ["Zkratka", "Význam"]
    abbr_rows = [
        ["API", "Aplikační programové rozhraní (Application Programming Interface)"],
        ["CERMAT", "Centrum pro zjišťování výsledků vzdělávání"],
        ["CI", "Competitive Intelligence (konkurenční zpravodajství)"],
        ["CSV", "Textový formát tabulkových dat (Comma-Separated Values)"],
        ["ČJ", "Český jazyk a literatura (dílčí test JPZ, max. 50 b.)"],
        ["ČR", "Česká republika"],
        ["ČSÚ", "Český statistický úřad"],
        ["ČŠI", "Česká školní inspekce"],
        ["DA", "Algoritmus odloženého přijetí (Deferred Acceptance)"],
        ["DiPSy", "Digitální přihlašovací systém na střední školy"],
        ["ETL", "Extrakce, transformace a nahrání dat (Extract, Transform, Load)"],
        ["FE", "Fixní efekty zdrojové a cílové školy (Fixed Effects)"],
        ["GDPR", "Obecné nařízení o ochraně osobních údajů (EU 2016/679)"],
        ["GDS", "Neo4j Graph Data Science"],
        ["GEXF", "Otevřený grafový formát (Graph Exchange XML Format)"],
        ["HHI", "Herfindahlův–Hirschmanův index koncentrace zdrojů"],
        ["I&W", "Indikátory včasného varování (Indications and Warnings)"],
        ["JPZ", "Jednotná přijímací zkouška (ČJ + MA, škála 0–100 b.)"],
        ["KIQ", "Klíčová zpravodajská otázka (Key Intelligence Question)"],
        ["KIT", "Klíčové zpravodajské téma (Key Intelligence Topic)"],
        ["KKOV", "Klasifikace kmenových oborů vzdělání"],
        ["LKOD", "Lokální katalog otevřených dat"],
        ["MA", "Matematika a její aplikace (dílčí test JPZ, max. 50 b.)"],
        ["MAE", "Průměrná absolutní chyba (Mean Absolute Error)"],
        ["MedAE", "Mediánová absolutní chyba (Median Absolute Error)"],
        ["MŠMT", "Ministerstvo školství, mládeže a tělovýchovy"],
        ["NMI", "Normalizovaná vzájemná informace (Normalized Mutual Information)"],
        ["NSI", "Index čistého směrového přelivu (Net Spillover Index)"],
        ["NUTS", "Nomenklatura územních statistických jednotek (NUTS 3 = kraj)"],
        ["OLS", "Metoda nejmenších čtverců (Ordinary Least Squares)"],
        ["ORP", "Obec s rozšířenou působností"],
        ["P1 / P2+", "První priorita / souhrn druhé až páté priority na přihlášce"],
        ["PPML", "Poissonova pseudo-maximální věrohodnost (Poisson Pseudo-Maximum Likelihood)"],
        ["PSČ", "Poštovní směrovací číslo"],
        ["REDIZO", "Resortní identifikátor právnické osoby v Rejstříku škol MŠMT"],
        ["RÚIAN", "Registr územní identifikace, adres a nemovitostí"],
        ["SDEU", "Soudní dvůr Evropské unie"],
        ["SŠ", "Střední škola"],
        ["WCC", "Slabě souvislá komponenta grafu (Weakly Connected Component)"],
        ["XLSX", "Tabulkový formát OpenXML (Microsoft Excel)"],
    ]
    sect2_break.addprevious(
        build_styl1_table(doc, abbr_headers, abbr_rows, [2.7, 12.8], font_size_pt=8.2)
    )

    # 4. SECTION 3: Delete all template instructions / dummy body (B040..B190), KEEP B191 section break!
    sect3_break = children[191]
    for idx in range(40, 191):
        body.remove(children[idx])

    # Helper to insert element right before sect3_break (inside Section 3, Arabic page numbers)
    def add_s3(el: Any) -> None:
        sect3_break.addprevious(el)

    def add_h(style_id: str, title: str) -> None:
        p = make_p(style_id)
        add_run_xml(p, title)
        add_s3(p)

    def add_body_p(text: str, *, keep_next: bool = False) -> None:
        p = make_p("Normln")
        if keep_next:
            pPr = p.find(qn("w:pPr"))
            if pPr is None:
                pPr = OxmlElement("w:pPr")
                p.insert(0, pPr)
            pPr.append(OxmlElement("w:keepNext"))
        append_rich_inline(p, text)
        add_s3(p)

    # --- ÚVOD (Nadpis1neslovan) ---
    add_h("Nadpis1neslovan", "Úvod")
    uvod_md = extract_md_block(md_text, "## Úvod", "## 1. Teoretická")
    for para in [x.strip() for x in uvod_md.split("\n\n") if x.strip()]:
        add_body_p(para)

    # --- KAPITOLA 1 (Nadpis1 — auto-numbered '1') ---
    add_h("Nadpis1", "Teoretická východiska CI a audit otevřených informačních zdrojů")
    kap1_md = extract_md_block(
        md_text,
        "## 1. Teoretická východiska CI a audit otevřených informačních zdrojů",
        "## 2. Metodika",
    )
    for block in [x.strip() for x in kap1_md.split("\n\n") if x.strip()]:
        if block.startswith("|") or block.startswith("*Tabulka"):
            continue
        if block.startswith("### "):
            sub_title = re.sub(r"^###\s+\d+\.\d+\s+", "", block)
            add_h("Nadpis2", sub_title)
        elif re.match(r"^\d+\.\s+", block):
            for line in block.splitlines():
                line = re.sub(r"^\d+\.\s+", "", line.strip())
                if line:
                    add_s3(make_list_p(line, num_id="6"))
        else:
            add_body_p(block)

    # Tabulka 1.1 (Caption ABOVE, Styl1 table, Zdroj BELOW)
    c1, c2 = make_template_caption_pair(
        "Tabulka", "Tab.", "1", "1", "Souhrnný CI audit otevřených datových zdrojů", bookmark_name="ref_tab_1_1"
    )
    add_s3(c1)
    add_s3(c2)
    t1_headers = ["Informační zdroj", "Pokrytí a granularita", "Formát, otevřenost a latence", "Klíčové nálezy CI auditu", "Hodnocení pro CI"]
    t1_rows = [
        ["CERMAT DiPSy (2024–2026)", "511 557 uchazečů (6 kol), ČR", "XLSX (2★, právně 0★ – bez licence); dny po kole", "40→41 sloupců, SŠ1, \"NULL\", prominutý ČJ, PORG, nepropojená kola", "Velmi vysoké (po ETL)"],
        ["CERMAT školobory a JPZ", "1 361 škol, 5 734 školoborů (2017–2026)", "XLSX (2★, právně 0★ – bez licence); ročně", "Nahrazuje nefunkční LKOD MŠMT; historická časová kotva", "Velmi vysoké"],
        ["ČSÚ DataStat & 130052-24", "ČR 3 varianty + 14 krajů (věky 11, 13, 15)", "REST JSON (3★) / XLSX (2★, volné užití)", "Sync API odmítá OBY02PROJ2A (400); nutný krajský archiv", "Vysoké (podmíněné)"],
        ["MŠMT (InspIS DATA, Vzdělávání v datech) & ČŠI", "Roční zprávy a mapové portály", "Web / PDF (1–2★); se zpožděním", "Staré LKOD 404; popisné agregace bez meziškolní sítě", "Doplňkové"],
    ]
    add_s3(build_styl1_table(doc, t1_headers, t1_rows, [3.0, 2.9, 2.7, 4.5, 2.4], font_size_pt=8.1))
    add_s3(make_note_below("Poznámka: LKOD = Lokální katalog otevřených dat MŠMT; 0★–3★ = stupně technické a právní otevřenosti dat dle Berners-Leeho. Zdroj: Vlastní audit otevřených zdrojů CERMAT (2026), ČSÚ (Český statistický úřad, 2024, 2026), MŠMT (2023, 2026) a ČŠI (Česká školní inspekce, 2024)."))

    # --- KAPITOLA 2 (Nadpis1 — synced 1:1 from docs/report_ci_cermat_csu.md) ---
    add_h("Nadpis1", "Metodika: multiplexní graf, gravitační model a stres-test DA")
    kap2_md = extract_md_block(
        md_text,
        "## 2. Metodika: multiplexní graf, gravitační model a stres-test DA",
        "## 3. Empirické výsledky",
    )
    kap2_blocks = [x.strip() for x in kap2_md.split("\n\n") if x.strip()]
    for b_idx, block in enumerate(kap2_blocks):
        next_blk = kap2_blocks[b_idx + 1] if b_idx + 1 < len(kap2_blocks) else ""
        if block.startswith("$$"):
            if "(2.1)" in block:
                add_s3(build_eq_2_1())
            elif "(2.2)" in block:
                add_s3(build_eq_2_2())
            elif "(2.3)" in block:
                add_s3(build_eq_2_3())
        elif block.startswith("```"):
            vc1, vc2 = make_template_caption_pair(
                "Výpis", "Výpis", "2", "1", "Detekce funkčních komunit algoritmem Leiden v Neo4j GDS 2026.10.2", bookmark_name="ref_vypis_2_1"
            )
            add_s3(vc1)
            add_s3(vc2)
            add_s3(
                make_code_listing_p(
                    [
                        "MATCH (s:Skola)-[r:PRELIV_PREFERENCE {rok: 2026, kolo: 1}]->(t:Skola)",
                        "WITH gds.graph.project('g_pref_2026', s, t,",
                        "  {relationshipProperties: {weight: r.weight}}) AS g",
                        "CALL gds.leiden.stream('g_pref_2026',",
                        "  {relationshipWeightProperty: 'weight', randomSeed: 42})",
                        "YIELD nodeId, communityId",
                        "RETURN communityId, count(*) AS skoly ORDER BY skoly DESC;",
                    ]
                )
            )
            add_s3(make_note_below("Zdroj: Vlastní zpracování v Neo4j GDS (databáze asymetrie)."))
        elif block.startswith("*Výpis"):
            continue
        elif block.startswith("- "):
            for line in block.splitlines():
                line = re.sub(r"^-\s+", "", line.strip())
                if line:
                    add_s3(make_list_p(line, num_id="8"))
        else:
            add_body_p(block, keep_next=next_blk.startswith("$$"))

    # --- KAPITOLA 3 (Nadpis1 — auto-numbered '3') ---
    add_h("Nadpis1", "Empirické výsledky 2024–2026 a demografická projekce 2026–2040")

    def add_figure_block(fig_num: str, title: str, img_name: str, note: str) -> None:
        fc1, fc2 = make_template_caption_pair(
            "Obrázek", "Obr.", "3", fig_num, title, bookmark_name=f"ref_obr_3_{fig_num}"
        )
        add_s3(fc1)
        add_s3(fc2)
        add_s3(make_image_p(doc, FIG_DIR / img_name, width_cm=PRINT_WIDTH_CM))
        add_s3(make_note_below(note))

    # 3.1 (Nadpis2)
    add_h("Nadpis2", "Směrová, oborová a vlastnická asymetrie (KIQ-2)")
    s31_md = extract_md_block(md_text, "### 3.1 Směrová, oborová a vlastnická asymetrie (KIQ-2)", "### 3.2 Funkční komunity")
    for block in [x.strip() for x in s31_md.split("\n\n") if x.strip()]:
        if "fig3_1_kkov_bilance.png" in block:
            add_figure_block(
                "1",
                "Čistá mezioborová bilance realizovaného přelivu (exportéři vs. příjemci) v 1. kole 2026",
                "fig3_1_kkov_bilance.png",
                "Poznámka: Vrstva 2 (N = 25 150 realizovaných přelivů); v závorkách je průměrné JPZ ze 100 b. odchozího (modrá), resp. příchozího (červená) toku. Zdroj: Vlastní výpočet nad otevřenými daty CERMAT (2026).",
            )
        elif "fig3_2_kkov_top10_toky.png" in block:
            add_figure_block(
                "2",
                "Deset nejsilnějších mezioborových toků realizovaného přelivu a jejich průměrné JPZ v 1. kole 2026",
                "fig3_2_kkov_top10_toky.png",
                "Poznámka: Barevná škála zachycuje průměrný bodový výsledek JPZ (ČJ + MA, 0–100 b.) uchazečů odmítnutých kapacitně na vyšší prioritě a přijatých níže. Zdroj: Vlastní výpočet nad otevřenými daty CERMAT (2026).",
            )
        elif "fig3_3_zrizovatele_stabilita.png" in block:
            add_figure_block(
                "3",
                "Strukturální asymetrie podle typu zřizovatele (2026 a projekce DA 2035) a meziroční stabilita sítě 2024–2026",
                "fig3_3_zrizovatele_stabilita.png",
                "Poznámka: Levý panel uvádí podíl P2+ v 1. kole 2026, pravý panel simulovaný dopad do roku 2035 (100 replikací DA); rámeček shrnuje Spearmanovo ρ a Jaccardův index. Zdroj: Vlastní výpočet nad otevřenými daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024).",
            )
        elif block.startswith("*Obrázek"):
            continue
        else:
            add_body_p(block)

    # 3.2 (Nadpis2)
    add_h("Nadpis2", "Funkční komunity, gravitační odchylky a hierarchie 14 krajů (KIQ-3)")
    s32_md = extract_md_block(md_text, "### 3.2 Funkční komunity, gravitační odchylky a hierarchie 14 krajů (KIQ-3)", "### 3.3 Nelineární demografický")
    for block in [x.strip() for x in s32_md.split("\n\n") if x.strip()]:
        if "fig3_4_kraje_bilance.png" in block:
            add_figure_block(
                "4",
                "Čistá mezikrajská bilance realizovaného přelivu všech 14 krajů ČR v 1. kole 2026",
                "fig3_4_kraje_bilance.png",
                "Poznámka: Mezikrajský přeliv tvoří 12,56 % (3 160 z 25 150) Vrstvy 2; v závorkách je podíl mezikrajských párů na Vrstvě 1. Zdroj: Vlastní výpočet v Neo4j nad otevřenými daty CERMAT (2026).",
            )
        elif "fig3_5_kraje_koridory.png" in block:
            add_figure_block(
                "5",
                "Deset nejsilnějších mezikrajských koridorů realizovaného přelivu a jejich průměrné JPZ v 1. kole 2026",
                "fig3_5_kraje_koridory.png",
                "Poznámka: Červeně vyznačen nadprůměrně selektivní přeliv (JPZ ≥ 55 b.), modrozeleně silný střed (≥ 46,5 b.). Zdroj: Vlastní výpočet v Neo4j nad otevřenými daty CERMAT (2026).",
            )
        elif "fig3_6_kvadranty_skol.png" in block:
            add_figure_block(
                "6",
                "Empirická typologie středních škol ČR podle směrové asymetrie (NSI) a kvality příchozího přelivu (JPZ) v 1. kole 2026",
                "fig3_6_kvadranty_skol.png",
                "Poznámka: Zobrazeno n = 1 030 škol s alespoň 5 přelivy a platným JPZ (253 tahounů, 178 sběračů, 261 smíšených uzlů, 338 záchranných sítí z N = 1 361 škol); velikost bodu značí kapacitu. Zdroj: Vlastní výpočet v Neo4j GDS nad otevřenými daty CERMAT (2026).",
            )
        elif block.startswith("*Obrázek"):
            continue
        else:
            add_body_p(block)

    # 3.3 (Nadpis2)
    add_h("Nadpis2", "Nelineární demografický stres-test tří věkových kohort do let 2035 a 2040 (KIQ-4)")
    s33_md = extract_md_block(md_text, "### 3.3 Nelineární demografický stres-test tří věkových kohort do let 2035 a 2040 (KIQ-4)", "## 4. Indikátory")
    for block in [x.strip() for x in s33_md.split("\n\n") if x.strip()]:
        if "fig3_7_demografie_2017_2040.png" in block:
            add_figure_block(
                "7",
                "Demografický oblouk 2017–2040 – historičtí uchazeči JPZ, třívariantní projekce 15letých a dřívější pokles 11letých",
                "fig3_7_demografie_2017_2040.png",
                "Poznámka: Křivky srovnávají přihlášené do 4letých oborů (2017–2023), třívariantní projekci OBY02PROJ1A (15letí) a krajský součet 130052-24 (11letí a 15letí). Zdroj: Vlastní výpočet nad otevřenými daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024, 2026).",
            )
        elif "fig3_8_strestest_kraje_2035.png" in block:
            add_figure_block(
                "8",
                "Nelineární vysychání přelivu z P2+ napříč 14 kraji ČR v roce 2035 oproti 2026",
                "fig3_8_strestest_kraje_2035.png",
                "Poznámka: Kontrafaktuální re-simulace algoritmu odloženého přijetí (100 Monte Carlo replikací, fixní kapacity 2026, škálování krajských kohort 15letých dle ČSÚ 130052-24). Zdroj: Vlastní výpočet nad otevřenými daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024).",
            )
        elif "fig3_9_strestest_archetypy_2035.png" in block:
            add_figure_block(
                "9",
                "Simulovaný dopad demografického poklesu 2026 → 2035 na pět archetypů škol (celkový počet přijatých vs. přeliv z P2+)",
                "fig3_9_strestest_archetypy_2035.png",
                "Poznámka: Přerušovaná čára označuje průměrný pokles kohorty 15letých v ČR (−6,36 %); simulace DA (100 Monte Carlo replikací, fixní kapacity 2026). Zdroj: Vlastní výpočet nad otevřenými daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024).",
            )
        elif block.startswith("|") or block.startswith("*Obrázek") or block.startswith("*Tabulka"):
            continue
        else:
            add_body_p(block)

    # Tabulka 3.1 (Caption ABOVE, Styl1 table, Zdroj BELOW)
    tc1, tc2 = make_template_caption_pair(
        "Tabulka", "Tab.", "3", "1", "Nelineární dopad demografie 2026–2040 na pět archetypů škol (9. ročník)", bookmark_name="ref_tab_3_1"
    )
    add_s3(tc1)
    add_s3(tc2)
    t3_headers = ["Archetyp školy (2026)", "Škol", "Přijatí 2026", "P2+ (%)", "JPZ (b.)", "DA 2035 (%)", "P2+ 2035 (%)", "DA 2040 (%)", "P2+ 2040 (%)"]
    arch_order = [
        "Gravitační tahoun",
        "Smíšený / přestupní uzel",
        "Stabilní lokální jádro",
        "Elitní sběrač přelivu",
        "Záchranná síť",
    ]
    arch_map = {row["archetyp"]: row for row in summary["archetype_stresstest_2026_2035"]}
    t3_rows = []
    for name in arch_order:
        r = arch_map[name]
        t3_rows.append([
            name,
            fmt_cz(r["pocet_skol"], 0),
            fmt_cz(r["prijati_2026_sim"], 0),
            fmt_cz(r["prum_zavislost_p2plus_pct"], 2),
            fmt_cz(r["prum_real_in_jpz"], 1),
            fmt_cz(r["da_zmena_2035_pct"], 2, signed=True),
            fmt_cz(r["da_zmena_p2plus_2035_pct"], 2, signed=True),
            fmt_cz(r.get("da_zmena_2040_pct"), 2, signed=True),
            fmt_cz(r.get("da_zmena_p2plus_2040_pct"), 2, signed=True),
        ])
    add_s3(build_styl1_table(doc, t3_headers, t3_rows, [3.7, 1.0, 1.6, 1.4, 1.3, 1.6, 1.7, 1.6, 1.6], right_align_cols={1, 2, 3, 4, 5, 6, 7, 8}, font_size_pt=7.9))
    add_s3(make_note_below("Poznámka: P2+ = podíl přijatých z 2.–5. priority; JPZ = průměr příchozího přelivu; DA 2035/2040 = simulovaná změna přijatých oproti bázi 2026. Zdroj: Vlastní 100× Monte Carlo DA simulace nad daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024)."))

    # --- KAPITOLA 4 (Nadpis1 — auto-numbered '4') ---
    add_h("Nadpis1", "Indikátory včasného varování, distribuce CI a doporučení")
    kap4_md = extract_md_block(md_text, "## 4. Indikátory včasného varování, distribuce CI a doporučení", "## Závěr")
    for block in [x.strip() for x in kap4_md.split("\n\n") if x.strip()]:
        if block.startswith("- "):
            for line in block.splitlines():
                line = re.sub(r"^-\s+", "", line.strip())
                if line:
                    add_s3(make_list_p(line, num_id="8"))
        else:
            add_body_p(block)

    # --- ZÁVĚR (Nadpis1neslovan) ---
    add_h("Nadpis1neslovan", "Závěr")
    zaver_md = extract_md_block(md_text, "## Závěr", "## Použitá literatura")
    for para in [x.strip() for x in zaver_md.split("\n\n") if x.strip()]:
        add_body_p(para)

    # --- POUŽITÁ LITERATURA (Nadpis1neslovan) ---
    add_h("Nadpis1neslovan", "Použitá literatura")
    for ref in parsed["refs"]:
        p_ref = make_p("Normln")
        pPr = OxmlElement("w:pPr")
        ind = OxmlElement("w:ind")
        ind.set(qn("w:left"), "720")     # 0.5 in APA 7 hanging indent
        ind.set(qn("w:hanging"), "720")
        pPr.append(ind)
        sp = OxmlElement("w:spacing")
        sp.set(qn("w:before"), "0")
        sp.set(qn("w:after"), "80")
        sp.set(qn("w:line"), "260")
        sp.set(qn("w:lineRule"), "auto")
        pPr.append(sp)
        jc = OxmlElement("w:jc")
        jc.set(qn("w:val"), "left")
        pPr.append(jc)
        p_ref.append(pPr)
        append_rich_inline(p_ref, ref, size_pt=10.0)
        add_s3(p_ref)

    # 5. SECTION 4: APPENDICES (Roman page numbers I, II... — KEEP B191 break + B192 Přílohy + B202 body sectPr!)
    # Remove template placeholder appendices B193..B201
    for idx in range(193, 202):
        body.remove(children[idx])
    body_sectPr = children[202]

    def add_s4(el: Any) -> None:
        body_sectPr.addprevious(el)

    def add_s4_p(text: str) -> None:
        p = make_p("Normln")
        append_rich_inline(p, text)
        add_s4(p)

    def add_s4_subh(text: str) -> None:
        p = make_p("Normln")
        pPr = p.find(qn("w:pPr"))
        if pPr is None:
            pPr = OxmlElement("w:pPr")
            p.insert(0, pPr)
        pPr.append(OxmlElement("w:keepNext"))
        sp = OxmlElement("w:spacing")
        sp.set(qn("w:before"), "160")
        sp.set(qn("w:after"), "60")
        pPr.append(sp)
        append_rich_inline(p, text)
        add_s4(p)

    # --- PŘÍLOHA A (Nadpis2plohy -> Word auto-numbers 'Příloha A:') ---
    pa_h = make_p("Nadpis2plohy")
    add_run_xml(pa_h, "Dokumentace využití nástrojů umělé inteligence")
    add_s4(pa_h)
    add_s4_p(
        "V souladu s prohlášením o využití nástrojů umělé inteligence a metodickým pokynem Fakulty informatiky a statistiky VŠE v Praze "
        "shrnuje následující přehled konkrétní využití generativní AI v jednotlivých fázích přípravy práce a jasně vymezuje vlastní odborný přínos a ověření autora."
    )

    ai_headers = ["Fáze a část práce", "Použitý nástroj AI", "Způsob využití AI", "Vlastní přínos a ověření autora"]
    ai_rows = [
        [
            "Rešerše literatury a správa zdrojů (Úvod, kap. 1–4)",
            "Antigravity / Gemini napojené na lokální MCP Terminus a Zotero",
            "Vícezdrojové dotazování OA databází (OpenAlex, CORE, ERIC, BASE, NUŠL), extrakce anotací a kontrola retrakcí",
            "Výběr výzkumných otázek (KIQ 1–5), ruční schválení 27 primárních zdrojů, kontrola plných textů a citací v Zoteru (kolekce ci-cermat-preliv)",
        ],
        [
            "Datové inženýrství, grafová databáze a simulace (kap. 1–3)",
            "Antigravity / Gemini (asistence při psaní kódu Python/Cypher)",
            "Návrh a refaktoring ETL skriptů, Neo4j GDS dotazů, PSČ geokódování, PPML gravitačního modelu, SpringRanku, trofické koherence, 100× DA stres-testu do let 2035/2040 a out-of-sample backtestu 2025→2026",
            "Definice výzkumného designu, audit čtyř kategorií datových pastí (vč. vícekampusového PORG 600006018 a skrytých odloučených pracovišť 610450671 a 651014271), nezávislé spuštění a křížová verifikace všech čísel proti primárním souborům CERMAT a ČSÚ",
        ],
        [
            "Jazyková redakce, textové úpravy a sazba (celý report)",
            "Antigravity / Gemini",
            "Stylistická komprese do rozsahu 8–12 NS, jazyková korektura, překlad abstraktu a generování skriptu pro sazbu do šablony VŠE",
            "Odborná interpretace zjištění, formulace I&W indikátorů a doporučení pro školy, kraje a MŠMT, kontrola citací APA 7 a vizuální revize výsledného dokumentu",
        ],
        [
            "Interaktivní webová aplikace a otevřené exporty (Příloha B)",
            "Antigravity / Gemini (TypeScript, Vite, Sigma.js, ECharts)",
            "Generování rozhraní pro průzkum 1 361 škol, semaforu I&W a grafických komponent nad statickým JSON datovým modelem",
            "Návrh analytické architektury, definice etického prahu n ≥ 30 (1 050 nad / 311 pod prahem) i sub-kohort n₉ ≥ 30, funkční kontrola zobrazení a kontrola shody zobrazovaných dat s reportem",
        ],
    ]
    add_s4(build_styl1_table(doc, ai_headers, ai_rows, [3.0, 2.8, 4.5, 5.2], font_size_pt=8.0))
    add_s4(make_note_below("Poznámka: Žádná empirická data, statistiky ani grafy nebyly generovány umělou inteligencí; veškeré hodnoty pocházejí z deterministických výpočtů nad staženými primárními daty CERMAT (2017–2026) a ČSÚ (2024–2080)."))

    # --- PŘÍLOHA B (Nadpis2plohy -> Word auto-numbers 'Příloha B:', starts cleanly on page II) ---
    pb_h = make_p("Nadpis2plohy")
    pb_h.find(qn("w:pPr")).append(OxmlElement("w:pageBreakBefore"))
    add_run_xml(pb_h, "Rozšířené empirické výsledky, regionální profily a doprovodné výstupy")
    add_s4(pb_h)

    # B.1: Complete 6-round DiPSy microdata overview (referenced as Tabulka B.1)
    tb1_c1, tb1_c2 = make_template_caption_pair(
        "Tabulka", "Tab.", "B.", "1",
        "Přehled objemu individuálních mikrodat DiPSy napříč 6 koly (2024–2026)",
        bookmark_name="ref_tab_B_1",
    )
    add_s4(tb1_c1)
    add_s4(tb1_c2)
    rs = summary["round_stats"]
    ss1_missing = {"2024_k1": 255, "2024_k2": 110, "2025_k1": 251, "2025_k2": 98, "2026_k1": 279, "2026_k2": 117}
    r_labels = [
        ("2024_k1", "2024 – 1. kolo"),
        ("2024_k2", "2024 – 2. kolo"),
        ("2025_k1", "2025 – 1. kolo"),
        ("2025_k2", "2025 – 2. kolo"),
        ("2026_k1", "2026 – 1. kolo"),
        ("2026_k2", "2026 – 2. kolo"),
    ]
    r_headers = ["Ročník a kolo", "Uchazeči", "Přijatí celkem", "Na P1", "Na P2+", "Real. přeliv (V2)", "Neumístění", "Zpětvzetí SŠ1"]
    r_rows = []
    tot_r = [0] * 7
    for key, lbl in r_labels:
        d = rs[key]
        vals = [
            d["applicants"], d["admitted"], d["admitted_p1"], d["admitted_p2plus"],
            d["admitted_capacity_spillover"], d["unplaced"], ss1_missing[key],
        ]
        for idx_v, v in enumerate(vals):
            tot_r[idx_v] += int(v)
        r_rows.append([lbl] + [fmt_cz(v, 0) for v in vals])
    r_rows.append(["Celkem (6 kol)"] + [fmt_cz(v, 0) for v in tot_r])
    add_s4(build_styl1_table(doc, r_headers, r_rows, [2.6, 1.7, 1.9, 1.6, 1.6, 2.0, 2.1, 2.0], right_align_cols={1, 2, 3, 4, 5, 6, 7}, font_size_pt=7.8))
    add_s4(make_note_below("Poznámka: P1 = 1. priorita; P2+ = 2.–5. priorita; V2 = realizovaný přeliv; SŠ1 = zpětvzatá 1. priorita (`ss1_redizo` prázdné); v 1. kole 2026 tvoří vnitroškolní přelivy 4 747 a meziškolní hrany 20 403 případů. Zdroj: Vlastní zpracování mikrodat CERMAT DiPSy (2024–2026)."))

    # B.2: Complete 14-region table with Trophic Coherence & 100x DA 2035 & 2040
    tb2_c1, tb2_c2 = make_template_caption_pair(
        "Tabulka", "Tab.", "B.", "2",
        "Kompletní profil všech 14 krajů ČR (2026, trofická koherence a stres-test 2035 / 2040)",
        bookmark_name="ref_tab_B_2",
    )
    add_s4(tb2_c1)
    add_s4(tb2_c2)
    df_km = df_kraje.merge(df_troph[["kraj_kod", "trophic_coherence", "reciprocity_pct"]], on="kraj_kod", how="left")
    df_km = df_km.sort_values("da_zmena_p2plus_2035_pct", ascending=True)
    k_headers = ["Kraj", "Škol", "V2 bil.", "Přeshr. V1", "1−F₀", "Recip.", "ČSÚ 35", "DA 35", "P2+ 35", "DA 40", "P2+ 40"]
    k_rows = []
    for r in df_km.itertuples(index=False):
        k_rows.append([
            str(r.kraj_nazev),
            fmt_cz(r.pocet_skol, 0),
            fmt_cz(r.l2_cista_bilance, 0, signed=True),
            fmt_cz(r.l1_podil_mezikraj_pct, 1, " %"),
            fmt_cz(r.trophic_coherence, 3),
            fmt_cz(r.reciprocity_pct, 1, " %"),
            fmt_cz(r.csu_zmena_2026_2035_pct, 1, " %", signed=True),
            fmt_cz(r.da_zmena_prijatych_2035_pct, 1, " %", signed=True),
            fmt_cz(r.da_zmena_p2plus_2035_pct, 1, " %", signed=True),
            fmt_cz(getattr(r, "da_zmena_prijatych_2040_pct", None), 1, " %", signed=True),
            fmt_cz(getattr(r, "da_zmena_p2plus_2040_pct", None), 1, " %", signed=True),
        ])
    add_s4(build_styl1_table(doc, k_headers, k_rows, [2.35, 1.00, 1.15, 1.40, 1.10, 1.25, 1.45, 1.40, 1.50, 1.40, 1.50], right_align_cols={1, 2, 3, 4, 5, 6, 7, 8, 9, 10}, font_size_pt=7.4))
    add_s4(make_note_below("Poznámka: V2 bil. = čistá mezikrajská bilance import − export (Vrstva 2); 1−F₀ = trofická koherence; Recip. = reciprocita hran; DA 35/40 a P2+ 35/40 = změna přijatých celkem a z 2.–5. priority v letech 2035 a 2040 oproti 2026. Zdroj: Vlastní výpočet v Neo4j GDS a 100× Monte Carlo DA simulace nad daty CERMAT (2026) a ČSÚ (Český statistický úřad, 2024)."))

    # B.3: 3 Age Cohorts ČSÚ + 100x DA 2035 & 2040
    tb3_c1, tb3_c2 = make_template_caption_pair(
        "Tabulka", "Tab.", "B.", "3",
        "Srovnání tří oddělených věkových kohort ČSÚ (11, 13 a 15 let) a simulace DA 2035 / 2040",
        bookmark_name="ref_tab_B_3",
    )
    add_s4(tb3_c1)
    add_s4(tb3_c2)
    adv = summary["advanced_extensions"]
    c3 = adv["csu_three_cohorts_11_13_15"]
    d8 = adv["da_stresstest_8yr_age11_2035"]
    d6 = adv["da_stresstest_6yr_age13_2035"]
    d8_40 = adv["da_stresstest_8yr_age11_2040"]
    d6_40 = adv["da_stresstest_6yr_age13_2040"]
    df_da_nat = pd.read_parquet(ROOT / "data" / "staging" / "staging_da_stresstest_2026_2035.parquet")
    da_yr = df_da_nat.groupby("rok")[["sim_prijati", "sim_p2plus"]].sum()
    da9_tot_35 = (da_yr.loc[2035, "sim_prijati"] / da_yr.loc[2026, "sim_prijati"] - 1.0) * 100.0
    da9_p2_35 = (da_yr.loc[2035, "sim_p2plus"] / da_yr.loc[2026, "sim_p2plus"] - 1.0) * 100.0
    da9_tot_40 = (da_yr.loc[2040, "sim_prijati"] / da_yr.loc[2026, "sim_prijati"] - 1.0) * 100.0
    da9_p2_40 = (da_yr.loc[2040, "sim_p2plus"] / da_yr.loc[2026, "sim_p2plus"] - 1.0) * 100.0
    c_headers = ["Vzdělávací proud (kohorta)", "ČSÚ 2026", "ČSÚ 2035", "ČSÚ 26→35", "ČSÚ 26→40", "DA 35", "P2+ 35", "DA 40", "P2+ 40"]
    c_rows = [
        ["8letá gymnázia (věk 11 let)", fmt_cz(c3["11"]["2026"], 0), fmt_cz(c3["11"]["2035"], 0), fmt_cz(c3["11"]["chg_2026_2035_pct"], 2, " %", signed=True), fmt_cz(c3["11"]["chg_2026_2040_pct"], 2, " %", signed=True), fmt_cz(d8["da_total_chg_2035_pct"], 2, " %", signed=True), fmt_cz(d8["da_p2plus_chg_2035_pct"], 2, " %", signed=True), fmt_cz(d8_40["da_total_chg_2040_pct"], 2, " %", signed=True), fmt_cz(d8_40["da_p2plus_chg_2040_pct"], 2, " %", signed=True)],
        ["6letá gymnázia (věk 13 let)", fmt_cz(c3["13"]["2026"], 0), fmt_cz(c3["13"]["2035"], 0), fmt_cz(c3["13"]["chg_2026_2035_pct"], 2, " %", signed=True), fmt_cz(c3["13"]["chg_2026_2040_pct"], 2, " %", signed=True), fmt_cz(d6["da_total_chg_2035_pct"], 2, " %", signed=True), fmt_cz(d6["da_p2plus_chg_2035_pct"], 2, " %", signed=True), fmt_cz(d6_40["da_total_chg_2040_pct"], 2, " %", signed=True), fmt_cz(d6_40["da_p2plus_chg_2040_pct"], 2, " %", signed=True)],
        ["4leté, 3leté a 2leté (věk 15 let)", fmt_cz(c3["15"]["2026"], 0), fmt_cz(c3["15"]["2035"], 0), fmt_cz(c3["15"]["chg_2026_2035_pct"], 2, " %", signed=True), fmt_cz(c3["15"]["chg_2026_2040_pct"], 2, " %", signed=True), fmt_cz(da9_tot_35, 2, " %", signed=True), fmt_cz(da9_p2_35, 2, " %", signed=True), fmt_cz(da9_tot_40, 2, " %", signed=True), fmt_cz(da9_p2_40, 2, " %", signed=True)],
    ]
    add_s4(build_styl1_table(doc, c_headers, c_rows, [3.7, 1.35, 1.35, 1.5, 1.5, 1.45, 1.5, 1.5, 1.65], right_align_cols={1, 2, 3, 4, 5, 6, 7, 8}, font_size_pt=7.5))
    add_s4(make_note_below("Poznámka: Kalibrace 2026 (20 replikací) dává r = 0,9989 (školy, MAE 1,84) a r = 0,9962 (školobory, MAE 0,69); out-of-sample backtest 2025→2026 (50 replikací) r = 0,9842 (MAE 8,55) a r = 0,9544 (MAE 3,57). Zdroj: ČSÚ 130052-24 (Český statistický úřad, 2024) a vlastní Monte Carlo DA simulace."))

    # B.4: Top 10 PPML Gravity Excess Lift pairs
    tb4_c1, tb4_c2 = make_template_caption_pair(
        "Tabulka", "Tab.", "B.", "4",
        "Top 10 abnormálních konkurenčních párů nad PSČ PPML gravitačním modelem (Excess Lift)",
        bookmark_name="ref_tab_B_4",
    )
    add_s4(tb4_c1)
    add_s4(tb4_c2)
    KRAJ_SHORT = {
        "Hl. m. Praha": "PHA", "Středočeský": "STC", "Jihočeský": "JHC", "Plzeňský": "PLK",
        "Karlovarský": "KVK", "Ústecký": "ULK", "Liberecký": "LBK", "Královéhradecký": "HKK",
        "Pardubický": "PAK", "Vysočina": "VYS", "Jihomoravský": "JHM", "Olomoucký": "OLK",
        "Zlínský": "ZLK", "Moravskoslezský": "MSK",
    }
    def clean_grav_name(name: str, redizo: str) -> str:
        s = str(name).strip()
        s = s.replace("Vyšší polic.škola a Střed.polic.škola MV", "VPŠ a SPŠ MV")
        s = s.replace("Bezpečnostně právní akademie, stř. škola", "Bezpečnostně právní akademie")
        s = s.replace("Cyrilometodějské gymnázium, SPedŠ a MŠ", "Cyrilometodějské gymn. a SPedŠ")
        s = s.replace("Krkonošské gymnázium a Střední odborná škola", "Krkonošské gymn. a SOŠ (Vrchlabí)")
        s = s.replace("Gymn., SOŠ a Střední zdravot. škola", "Gymn., SOŠ a SZŠ (Jilemnice)")
        s = s.replace("Akademie ped., soc. a hot. - SOŠ, s.r.o.", "Akademie ped., soc. a hot. (Kolín/Brno)")
        s = s.replace("Střední škola rybářská a vodohospodářská", "SŠ rybářská a vodohospodářská")
        s = s.replace("Střední odborné učiliště, Valašské Klobouky", "SOU Valašské Klobouky")
        if redizo == "651014271":
            s = "Bezpečnostně právní akad. (Svatoň./P9)"
        return s if len(s) <= 42 else s[:41] + "…"

    g_headers = ["Zdrojová škola → cílová škola", "Kraje (Z→C)", "Skut.", "Oček.", "Lift", "km", "JPZ (b.)"]
    g_rows = []
    for r in df_grav.head(10).itertuples(index=False):
        s_short = clean_grav_name(r.src_nazev, r.src_redizo)
        d_short = clean_grav_name(r.dst_nazev, r.dst_redizo)
        bn = str(getattr(r, "branch_note", "") or "")
        marker = "*" if bn.startswith("Skryté") else ("†" if bn.startswith("Sousední") else "")
        kraj_pair = f"{KRAJ_SHORT.get(str(r.src_kraj), str(r.src_kraj))}→{KRAJ_SHORT.get(str(r.dst_kraj), str(r.dst_kraj))}"
        g_rows.append([
            f"{s_short} → {d_short}{marker}",
            kraj_pair,
            fmt_cz(r.weight, 0),
            fmt_cz(r.expected_w, 2),
            f"{fmt_cz(r.excess_lift, 1)}×",
            fmt_cz(r.dist_km, 1),
            fmt_cz(r.avg_jpz, 1),
        ])
    add_s4(build_styl1_table(doc, g_headers, g_rows, [7.3, 2.0, 1.0, 1.2, 1.4, 1.1, 1.5], right_align_cols={2, 3, 4, 5, 6}, font_size_pt=7.5))
    add_s4(make_note_below("Poznámka: * skryté odloučené pracoviště pod jedním REDIZO (výuka v jiném kraji než sídlo); † sousední města přes krajskou hranici; Skut. = skutečný tok; Oček. = očekávaný tok PPML; Lift = poměr skutečný/očekávaný. Robustnostní kontrola s fixními efekty škol potvrzuje vzdálenostní bariéru ($\\beta_3^{\\text{FE}} = -0{,}8007$; $\\text{pseudo-}R^2 = 0{,}2602$). Zdroj: Vlastní plnomaticový PPML model nad 1 039 486 aktivními páry (1 358/1 361 škol geokódováno podle 5místného PSČ)."))

    # B.5: Webapp 8 modules, QR callout & live screenshot (starts on its own page so never splits)
    tb5_c1, tb5_c2 = make_template_caption_pair(
        "Tabulka", "Tab.", "B.", "5",
        "Interaktivní webová aplikace, otevřené exporty a reprodukovatelnost",
        bookmark_name="ref_tab_B_5",
        page_break_before=True,
    )
    add_s4(tb5_c1)
    add_s4(tb5_c2)
    m_headers = ["Modul webové aplikace", "Hlavní analytická funkce a přínos pro CI praxi"]
    m_rows = [
        ["1. Průzkumník školy", "Ego-síť tří vrstev (2024–2026, 1. i 2. kolo), filtr KKOV, skrytí rivalové, rozpad oborů včetně DA 2035/2040, živý třísignálový semafor I&W a vícestránkový PDF/tiskový profil školy"],
        ["2. Porovnávač & JPZ", "Přímé srovnání 2–3 vybraných škol a orientace šancí přijetí podle bodového výsledku uchazeče z JPZ (ČJ + MA)"],
        ["3. Kraje a obory", "Čisté saldo, přeshraniční koridory 14 krajů, mezioborová kaskáda 20 skupin KKOV (262 oborů 2024–2026) a matice zřizovatelů"],
        ["4. Mapa ČR", "Prostorová síť mezikrajských a meziměstských toků s jednotnou znaménkovou bilancí a filtrem minimální váhy"],
        ["5. Mapa pozic (NSI × JPZ)", "Rozložení škol v kvadrantech 5 archetypů s meziroční trajektorií pozic (2024→2026) a odlišením velikosti kapacit"],
        ["6. Stres-test & Data", "Interaktivní What-if simulátor do let 2035 a 2040 s oddělením proudů u smíšených gymnázií, krajský CSV export registru I&W, kohorty 11/13/15 let a 11 otevřených exportů (1 GEXF, 10 CSV)"],
        ["7. Studie & shrnutí", "Interaktivní syntéza 5 hlavních empirických zjištění, typické případové studie a přímé stažení plného PDF reportu (tlačítko Studie PDF v záhlaví)"],
        ["8. Průvodce & slovník", "Metodické definice ukazatelů (NSI, trofická koherence, PPML, I&W prahy), směrovost V1–V3 (A → B), etický práh n ≥ 30 i sub-kohort n₉ ≥ 30"],
    ]
    add_s4(build_styl1_table(doc, m_headers, m_rows, [4.2, 11.3], font_size_pt=7.8))
    add_s4(make_note_below("Poznámka: Aplikace nevyžaduje backend, ukládá stav v URL pro sdílení a exportuje grafy v PNG s licencí CC BY 4.0."))

    # Borderless 2-column QR + URL/Exports callout table
    qr_tbl = doc.add_table(rows=1, cols=2)
    qr_tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    qr_tbl.autofit = False
    qr_tblPr = qr_tbl._tbl.tblPr
    qr_W = OxmlElement("w:tblW")
    qr_W.set(qn("w:w"), str(int(round(PRINT_WIDTH_CM / 2.54 * 1440))))
    qr_W.set(qn("w:type"), "dxa")
    qr_tblPr.append(qr_W)
    qr_borders = parse_xml(
        f"""
        <w:tblBorders {nsdecls("w")}>
          <w:top w:val="single" w:sz="6" w:space="0" w:color="CBD2D9"/>
          <w:bottom w:val="single" w:sz="6" w:space="0" w:color="CBD2D9"/>
          <w:left w:val="none"/><w:right w:val="none"/>
          <w:insideH w:val="none"/><w:insideV w:val="none"/>
        </w:tblBorders>
        """
    )
    old_qr_b = qr_tblPr.find(qn("w:tblBorders"))
    if old_qr_b is not None:
        qr_tblPr.remove(old_qr_b)
    qr_tblPr.append(qr_borders)
    qr_row = qr_tbl.rows[0]
    qr_trPr = qr_row._tr.get_or_add_trPr()
    qr_trPr.append(OxmlElement("w:cantSplit"))
    c_left, c_right = qr_row.cells[0], qr_row.cells[1]
    for cel, w_cm in ((c_left, 3.0), (c_right, 12.5)):
        tcPr = cel._tc.get_or_add_tcPr()
        tcW = OxmlElement("w:tcW")
        tcW.set(qn("w:w"), str(int(round(w_cm / 2.54 * 1440))))
        tcW.set(qn("w:type"), "dxa")
        tcPr.append(tcW)
        va = OxmlElement("w:vAlign")
        va.set(qn("w:val"), "center")
        tcPr.append(va)
    p_qr_img = c_left.paragraphs[0]
    p_qr_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_qr_img.paragraph_format.space_before = Pt(2)
    p_qr_img.paragraph_format.space_after = Pt(2)
    p_qr_img.add_run().add_picture(str(FIG_DIR / "figB_qr_webapp.png"), width=Cm(2.45))

    qr_lines = [
        "**Živá webová aplikace:** `https://patriktrejtnar.cz/asymetrie-strednich-skol`",
        "**Otevřený repozitář:** `https://github.com/blbin/asymetrie-strednich-skol` (webová aplikace, analytické skripty Python/Cypher, technická příloha, PRISMA audit 27 zdrojů a stažitelné PDF reportu)",
        "**Exporty pro datovou žurnalistiku:** Síťový graf Gephi Lite `.gexf` (1 042 škol, 3 666 hran V2) a 10 čistých UTF-8-BOM CSV sad pro Datawrapper / Flourish (náhled viz Obrázek B.1).",
    ]
    for idx_ql, qline in enumerate(qr_lines):
        p_q = c_right.paragraphs[0] if idx_ql == 0 else c_right.add_paragraph()
        p_q.paragraph_format.space_before = Pt(1)
        p_q.paragraph_format.space_after = Pt(2)
        append_rich_inline(p_q._p, qline, size_pt=8.4)
    add_s4(qr_tbl._tbl)

    # Obrázek B.1 (Explicit B.1 Titulek caption with bookmark so STYLEREF 1 never resolves to Chapter 4)
    fb1, fb2 = make_template_caption_pair(
        "Obrázek", "Obr.", "B.", "1",
        "Náhled živé webové aplikace – ego-síť školy a integrovaný semafor I&W",
        bookmark_name="ref_obr_B_1",
    )

    add_s4(fb1)
    add_s4(fb2)
    add_s4(make_image_p(doc, FIG_DIR / "figB_1_webapp_preview.png", width_cm=PRINT_WIDTH_CM))
    add_s4(make_note_below("Zdroj: Vlastní implementace na https://patriktrejtnar.cz/asymetrie-strednich-skol (ukázka pro Smíchovskou SPŠ, REDIZO 600005542, 1. kolo 2026)."))

    doc.save(str(OUT_DOCX))
    print(f"[DOCX] Built official VSE FIS template document: {OUT_DOCX} ({OUT_DOCX.stat().st_size / 1e6:.2f} MB)")


if __name__ == "__main__":
    main()
