export type LayerKey = "PRELIV_REALIZOVANY" | "PRELIV_PREFERENCE" | "PRELIV_VYSAVANI";
export type YearKey = "2024" | "2025" | "2026" | "ALL";
export type RoundKey = "1" | "2";

export interface KrajBalanceRow {
  k: string;
  exp: number;
  imp: number;
  bal: number;
}

/** [kap, prij, dep_pct, nsi, jpz_in, ro_ri_tot, arch_idx, cj_in, ma_in, ri_in] */
export type SchoolPeriodStatsTuple = [
  number | null,
  number | null,
  number | null,
  number | null,
  number | null,
  number,
  number | null,
  (number | null)?,
  (number | null)?,
  (number | null)?,
];

export interface ExtendedEdgesData {
  "1"?: Partial<Record<YearKey, Record<LayerKey, EdgeTuple[]>>>;
  "2"?: Partial<Record<YearKey, Record<LayerKey, EdgeTuple[]>>>;
  school_stats?: Record<RoundKey, Partial<Record<YearKey, Record<string, SchoolPeriodStatsTuple>>>>;
  school_fields?: Partial<Record<YearKey, Record<string, SchoolFieldTuple[]>>>;
  median_jpz_by_year?: Partial<Record<YearKey, number>>;
  kkov_names_extra?: Record<string, string>;
  kkov_meta_extra?: Record<string, [string, string]>;
}

export interface KkovCatalogItem {
  k: string;
  n: string;
  m: string;
  c: number;
}

/**
 * [kkov_code, forma, delka_let, kapacita, prijati, jpz_prumer_prijati, cj_prumer, ma_prumer,
 *  jpz_min_prijati, prihlasky_celkem, prihlasky_p1, neprijati_kapacita, da35_pct]
 */
export type SchoolFieldTuple = [
  string,
  string,
  number,
  number,
  number,
  number | null,
  (number | null)?,
  (number | null)?,
  (number | null)?,
  number?,
  number?,
  number?,
  (number | null)?,
];

export interface FieldYearMetrics {
  skol: number;
  trid: number;
  kap: number;
  prihl: number;
  p1: number;
  prij: number;
  prij_p1: number;
  prij_p2: number;
  volna: number;
  neprij_kap: number;
  plne: number;
  jpz_avg: number | null;
  jpz_min_med: number | null;
  jpz_min_lo: number | null;
  jpz_min_hi: number | null;
}

export interface FieldTrendRow {
  id: string;
  n: string;
  m: string;
  mat: "M" | "N" | "X";
  da35: number | null;
  y: Record<"2024" | "2025" | "2026", FieldYearMetrics>;
}

export interface FieldsTrendsBundle {
  total: Record<"2024" | "2025" | "2026", FieldYearMetrics>;
  macros: FieldTrendRow[];
  kkovs: FieldTrendRow[];
}

export interface SchoolRecord {
  id: string;
  n: string;
  u?: string;
  ob: string;
  orp: string;
  kk: string;
  kn: string;
  z: string;
  typ: string;
  sec: string;
  arch: string;
  kap: number;
  prij: number;
  dep: number;
  ro: number;
  ri: number;
  po: number;
  pi: number;
  nsi: number;
  jpz_a: number | null;
  jpz_i: number | null;
  jpz_o: number | null;
  cj_i?: number | null;
  ma_i?: number | null;
  pr_p: number;
  pr_s: number;
  btw: number;
  comm: number;
  da30: number | null;
  da35: number | null;
  p2_35: number | null;
  kdemo: number | null;
  n9?: number;
  da40?: number | null;
  p2_40?: number | null;
  kdemo40?: number | null;
  sr: number | null;
  tl: number | null;
  iret: number;
  iprel: number;
  n30: boolean;
  lat: number | null;
  lon: number | null;
  curve: Record<string, number>;
  sim: [string, number][];
  f?: SchoolFieldTuple[];
}

export interface ExcessLiftRow {
  src_redizo: string;
  src_nazev: string;
  src_kraj: string;
  dst_redizo: string;
  dst_nazev: string;
  dst_kraj: string;
  weight: number;
  expected_w: number;
  excess_lift: number;
  dist_km: number;
  avg_jpz: number | null;
  branch_note?: string;
}

export interface RegionalTrophicRow {
  kraj_kod: string;
  kraj_nazev: string;
  l2_nodes: number;
  l2_edges: number;
  trophic_f0: number;
  trophic_coherence: number;
  reciprocity_pct: number;
}

export interface AdvancedBundle {
  csu_cohorts_11_13_15: Record<
    string,
    {
      "2026": number;
      "2030": number;
      "2035": number;
      "2040": number;
      chg_2026_2035_pct: number;
      chg_2026_2040_pct: number;
    }
  >;
  da_multi_cohort_2035: Record<
    string,
    {
      n_applicants_2026: number;
      base_admitted_2026: number;
      da_total_chg_2035_pct: number;
      da_p2plus_chg_2035_pct: number;
      da_total_ci95_low?: number;
      da_total_ci95_high?: number;
    }
  >;
  da_multi_cohort_2040?: Record<
    string,
    {
      n_applicants_2026: number;
      base_admitted_2026: number;
      da_total_chg_2040_pct: number;
      da_p2plus_chg_2040_pct: number;
      da_total_ci95_low?: number;
      da_total_ci95_high?: number;
    }
  >;
  da_validation_2026?: {
    obs_total_admitted: number;
    sim_total_admitted: number;
    total_diff_pct: number;
    n_schools: number;
    school_pearson_r: number;
    school_mae: number;
    school_median_ae: number;
    n_skolobory: number;
    skolobor_pearson_r: number;
    skolobor_mae: number;
    skolobor_median_ae: number;
    mc_reps?: number;
    oos_2025_to_2026?: {
      n_applicants_2025: number;
      obs_total_2026: number;
      sim_total_2026: number;
      total_rel_err_pct: number;
      school_n: number;
      school_pearson_r: number;
      school_mae: number;
      school_medae: number;
      skolobor_n: number;
      skolobor_pearson_r: number;
      skolobor_mae: number;
      skolobor_medae: number;
      mc_reps?: number;
    };
  };
  gravity_null_model: {
    n_edges: number;
    n_pairs_full_matrix?: number;
    zero_flow_share_pct?: number;
    r2: number;
    ppml_pseudo_r2?: number;
    ppml_pseudo_r2_definition?: string;
    ppml_fe_beta_ln_dist1?: number;
    ppml_fe_beta_same_kraj?: number;
    ppml_fe_pseudo_r2?: number;
    ols_r2?: number;
    beta_ln_dist1: number;
    p_ln_dist1?: number;
    weighted_mean_dist_km: number;
    weighted_median_dist_km: number;
    cross_border_median_dist_km: number;
    share_same_psc_pct?: number;
    share_same_municipality_pct?: number;
    share_over_25km_pct: number;
  };
  top_15_excess_lift: ExcessLiftRow[];
  hierarchy: {
    l2_trophic_f0: number;
    l2_trophic_coherence: number;
    l1_trophic_coherence: number;
    regional_trophic: RegionalTrophicRow[];
  };
  bootstrap_95_ci: {
    l2_mean_abs_asymmetry: { point: number; ci95_low: number; ci95_high: number; n_pairs: number };
    private_vs_public_p2plus_gap_pb: { point: number; ci95_low: number; ci95_high: number };
    ethical_threshold_n30_schools_meeting: number;
    ethical_threshold_n30_schools_1_to_29?: number;
    ethical_threshold_n30_schools_inactive_2026?: number;
    ethical_threshold_n30_schools_below: number;
  };
}

export interface KrajSummary {
  kraj_kod: string;
  kraj_nazev: string;
  pocet_skol: number;
  kapacita_2026: number;
  prijati_2026: number;
  podil_prijatych_p2plus_pct: number;
  l1_mezikrajsky_export: number;
  l1_mezikrajsky_import: number;
  l1_podil_mezikraj_pct: number;
  l2_mezikrajsky_export: number;
  l2_mezikrajsky_import: number;
  l2_cista_bilance: number;
  l2_vnitrokrajsky: number;
  csu_vek15_2026: number;
  csu_vek15_2030: number;
  csu_vek15_2035: number;
  csu_vek15_2040?: number;
  csu_zmena_2026_2035_pct: number;
  csu_zmena_2026_2040_pct?: number;
  da_zmena_prijatych_2035_pct: number;
  da_zmena_p2plus_2035_pct: number;
  da_zmena_prijatych_2040_pct?: number;
  da_zmena_p2plus_2040_pct?: number;
}

export interface ArchetypeSummary {
  archetyp: string;
  pocet_skol: number;
  prijati_2026_sim: number;
  prum_zavislost_p2plus_pct: number;
  prum_real_in_jpz: number;
  da_zmena_2030_pct: number;
  da_zmena_2035_pct: number;
  da_zmena_p2plus_2035_pct: number;
  da_zmena_2040_pct?: number;
  da_zmena_p2plus_2040_pct?: number;
}

export interface FounderSummary {
  zrizovatel_skupina: string;
  pocet_skol: number;
  kapacita_2026: number;
  prijati_2026: number;
  podil_p2plus_2026_pct: number;
  real_out_2026: number;
  real_in_2026: number;
  nsi_agregat: number;
  prumerny_jpz_prijati: number;
  da_zmena_2030_pct: number;
  da_zmena_2035_pct: number;
  da_zmena_p2plus_2035_pct: number;
  da_zmena_2040_pct?: number;
  da_zmena_p2plus_2040_pct?: number;
}

export interface RegCurve {
  years: number[];
  csu_pct: number[];
  da_tot_pct: number[];
  da_p2_pct: number[];
}

export interface FlowItem {
  s: string;
  t: string;
  w: number;
  j: number | null;
  c?: number | null;
  m?: number | null;
}

export type EdgeTuple = [string, string, number, number | null, (number | null)?, (number | null)?];

/** [peerRedizo_or_otherKkov, weight, (avg_jpz)?, (avg_cj)?, (avg_ma)?] */
export type FieldEdgeTuple = [string, number, (number | null)?, (number | null)?, (number | null)?];

export interface FieldFlowBucket {
  i?: FieldEdgeTuple[];
  o?: FieldEdgeTuple[];
  /** [in_edges_total, in_weight_total, out_edges_total, out_weight_total] */
  s?: [number, number, number, number];
  /** Intra-school transfers into this KKOV from other KKOVs of the same school (Layer 2) */
  ii?: FieldEdgeTuple[];
  /** Intra-school transfers from this KKOV into other KKOVs of the same school (Layer 2) */
  io?: FieldEdgeTuple[];
}

export type FieldLayerData = Partial<Record<RoundKey, Partial<Record<YearKey, Record<string, Record<string, FieldFlowBucket>>>>>>;

/** [city_name, kraj_kod, lat, lon, n_schools] */
export type CityMetaTuple = [string, string, number, number, number];

/** [src_city_idx, dst_city_idx, weight, (avg_jpz)?, (avg_cj)?, (avg_ma)?] */
export type CityEdgeTuple = [
  number,
  number,
  number,
  (number | null)?,
  (number | null)?,
  (number | null)?,
];

export interface CityFlowsBucket {
  e: CityEdgeTuple[];
  intra: Record<string, number>;
}

export interface CityFlowsData {
  cities: CityMetaTuple[];
  flows: Partial<Record<RoundKey, Partial<Record<YearKey, Partial<Record<LayerKey, CityFlowsBucket>>>>>>;
}

export interface AppData {
  meta: {
    generated_at: string;
    total_applicants_2024_2026: number;
    schools_count: number;
    median_real_in_jpz: number;
  };
  advanced?: AdvancedBundle;
  kraje: KrajSummary[];
  founders?: FounderSummary[];
  kkov_catalog?: KkovCatalogItem[];
  fields_trends?: FieldsTrendsBundle;
  archetypes: ArchetypeSummary[];
  reg_curves: Record<string, RegCurve>;
  nat_curves: {
    years: number[];
    stredni: number[];
    nizka: number[];
    vysoka: number[];
    cohorts_11_13_15_series?: {
      years: number[];
      age11: number[];
      age13: number[];
      age15: number[];
    };
  };
  kraj_flows: Partial<Record<YearKey, FlowItem[]>>;
  kkov_flows: Partial<Record<YearKey, FlowItem[]>>;
  kraj_flows_ext?: Record<RoundKey, Record<YearKey, FlowItem[]>>;
  kkov_flows_ext?: Record<RoundKey, Record<YearKey, FlowItem[]>>;
  kraj_balance_ext?: Record<RoundKey, Record<YearKey, KrajBalanceRow[]>>;
  schools: SchoolRecord[];
  edges: Partial<Record<YearKey, Record<LayerKey, EdgeTuple[]>>>;
}
