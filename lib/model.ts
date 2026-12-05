// Radar-5 value model for token-radar-01.
//
// Implements work/model_spec.json exactly: a power-law value-if-launched
// fitted on the 128 token protocols with a market cap, times a two-year
// launch probability fitted on age and category, times a kinship term for
// protocols whose slug shares a first token with sibling protocols, times
// a category token-share term, times a same-name term (v8 #1: a protocol
// whose same-name sibling already records a token launches more often).
// Everything is derived from the snapshot itself; no protocol name is
// special-cased. The 18 off-list rows are the rankable protocols above
// the floor that the watchlist leaves out (identified by cross-checking
// the live DefiLlama registry on 2026-12-01, because the snapshot
// carries no parent field); they carry a stated x0.5 parent discount.
//
//   value_if_launched = 1570.073 * TVL^0.50
//   p_launch = clamp(p2y(age) * adj[category] * exp(0.3355 * kinship) * exp(0.2627 * cat_share + 4.25 * same_name), 0.05, 0.90)
//   kinship = log(1 + N), N = other snapshot protocols sharing the slug's first token
//   cat_share = log((tok+1)/(n+2)), tok/n = token-having / total aged protocols in the category
//   same_name = 1 iff at least one qualifying same-name sibling records a token
//     as of the snapshot date 2026-11-14: sibling = same first word of `name`
//     (lowercased), not a versioned/wrapped name, sharing the focal's category
//     or at least one chain. The snapshot carries no token issue dates, so
//     this is an as-of reading: it says the sibling records a token on
//     2026-11-14, not that it did so when the focal protocol listed.
//   p2y(a) = (F(a+730) - F(a)) / (1 - F(a)), F(a) = 0.85 * (1 - exp(-a/730))
//   implied = max(1, round(value_if_launched * p_launch))  (off-list rows x0.5 after)
//
// v8 refit (frozen odds spec, seed 20261201): with the same-name term in,
// cat_share refits to 0.2627 (was 0.1842) and delta to 4.25 (LOO Brier
// minimizer on a 0.25 grid; the LOO curve is flat at 0.1887 for delta
// 4.25-6.00, so delta is identified only up to "at least ~4.1").
// Odds Brier LOO 0.2054 -> 0.1887, walk-forward 0.2285 -> 0.2081;
// log-loss LOO 0.6206 -> 0.5843, walk-forward 0.6742 -> 0.6376.
//
// The scale 1570.073 is exp(a) of the log-log fit with the slope fixed
// at 0.50 (a = 7.3589, n = 128; the OLS slope 0.5223 was refit at 0.50
// in v3 because the fixed slope wins walk-forward on both MALE
// 1.1512 -> 1.1147 and mean, while leave-one-out MALE loses 0.0159
// and mean wins significantly -- the split decision is disclosed on
// the board; leave-one-out median absolute log error 1.2402, about
// x3.46; walk-forward 1.1147, about x3.05). Age comes only from the
// snapshot's as_of date (2026-11-14); age unknown uses p2y at the median
// age, 677 days. Categories missing from the adjustment table use 1.0.
// Row interval: low = implied x 0.289, high = implied x 3.46 (exp(+/- LOO
// error); the 80% range is x0.087-x11.57 on the LOO error distribution,
// and the walk-forward 80% coverage is 0.791, disclosed in the method).
// Confidence: high when the listing date is known and the category has at
// least 15 dated protocols in the snapshot; low when the date is unknown
// and the category has fewer than 5 dated protocols; medium otherwise.
// Rank range: 200 bootstrap resamples of the 128 fit protocols
// (fixed-seed LCG, refit the size curve each time), [10th, 90th]
// percentile of the 200 ranks, stored per row as rank_lo / rank_hi.

import { farmPlan } from './farm.ts';

export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-5';
export const VALUE_SCALE = 1570.073;
export const VALUE_EXPONENT = 0.5;
export const MEDIAN_AGE_DAYS = 677;
export const INTERVAL_LOW = 0.2893;
export const INTERVAL_HIGH = 3.4565;
export const INTERVAL80_LOW = 0.0865;
export const INTERVAL80_HIGH = 11.5664;
export const LOO_MALE = 1.2402;
export const WF_MALE = 1.1147;
export const KINSHIP_BETA = 0.3355;
export const CAT_SHARE_BETA = 0.2627;
export const SAME_NAME_DELTA = 4.25;
export const OFF_LIST_DISCOUNT = 0.5;
export const LIVE_ROWS = 24;

/** Validation numbers the dashboard's evidence tables show (work/model_spec.json). */
export const EVIDENCE = {
  coverage_50_loo: 0.508,
  coverage_80_loo: 0.797,
  coverage_50_wf: 0.512,
  coverage_80_wf: 0.791,
  brier_loo: 0.1887,
  brier_wf: 0.2081,
  brier_base_loo: 0.2139,
  brier_base_wf: 0.2497,
};

/**
 * The 18 off-list parent-linked rows: rankable protocols above the floor
 * that the watchlist leaves out. Each was verified on 2026-12-01 against
 * the live DefiLlama registry to have a parent protocol and to record no
 * token; the sealed snapshot carries no parent field, so the set is data
 * from that check, stated in the methodology. Two further above-floor
 * protocols are set aside, not ranked: circle-gateway (a bridged product
 * of Circle, whose token USDC already trades) and usdcx (a wrapped
 * product of the same token). They are named in the ledger, not the board.
 */
export const OFF_LIST = new Set([
  'sentora-curator',
  'figure-markets-prime',
  'defi-saver-asset-management',
  'bitfi-basis',
  'cian-yield-layer',
  'mellow-core',
  'theo-network-thusd',
  'figure-markets-exchange',
  'loopscale-lending',
  'stellar-defi-hub',
  'extended-perps',
  'nado-spot',
  'arcus-perps',
  'avant-avusd',
  'polymarket-international',
  'azverse-perps',
  'solv-strategies',
  'ipor-fusion',
]);
export const OFF_LIST_SET_ASIDE = ['circle-gateway', 'usdcx'];

/** Launch-probability adjustment by category (fitted, shrunk, clamped). */
const CATEGORY_ADJ: Record<string, number> = {
  Lending: 1.217,
  Dexs: 1.154,
  'Cross Chain Bridge': 1.138,
  'Basis Trading': 1.08,
  'Liquid Restaking': 1.083,
  'Token Locker': 1.187,
  Restaking: 1.067,
  'Leveraged Farming': 1.035,
  'Liquidity Manager': 1.03,
  RWA: 1.006,
  Yield: 1.006,
  CDP: 0.976,
  'Liquid Staking': 0.975,
  'Canonical Bridge': 0.967,
  Bridge: 0.96,
  Chain: 0.959,
  Farm: 0.959,
  Derivatives: 0.947,
  'Staking Pool': 0.941,
  'Yield Aggregator': 0.906,
  'Onchain Capital Allocator': 0.83,
  CEX: 0.79,
  'Risk Curators': 0.69,
};

const EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAMES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

const DAY_MS = 86_400_000;

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

function parseDay(s: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m === null) throw new SnapshotError(`bad date ${s}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/** Whole days from listed_at to the snapshot's as_of; null when unlisted. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null || listedAt === undefined) return null;
  const days = Math.round((parseDay(asOf) - parseDay(listedAt)) / DAY_MS);
  return days < 0 ? 0 : days;
}

/** Share of protocols that have a token by age a (days), fitted. */
function launchCdf(a: number): number {
  return 0.85 * (1 - Math.exp(-a / 730));
}

/** P(launch within 2 years | no token at age a). */
function p2y(a: number): number {
  return (launchCdf(a + 730) - launchCdf(a)) / (1 - launchCdf(a));
}

export function launchProbability(age: number | null, category: string | null, kinship: number, catShare: number, sameName: number): number {
  const base = age === null || age === undefined ? p2y(MEDIAN_AGE_DAYS) : p2y(age);
  const adj = category !== null && category !== undefined ? (CATEGORY_ADJ[category] ?? 1.0) : 1.0;
  const p = base * adj * Math.exp(KINSHIP_BETA * kinship) * Math.exp(CAT_SHARE_BETA * catShare + SAME_NAME_DELTA * sameName);
  return p < 0.05 ? 0.05 : p > 0.9 ? 0.9 : p;
}

/**
 * Same-name indicator per protocol (v8 #1): 1 iff at least one qualifying
 * same-name sibling records a token as of the snapshot date. A sibling
 * shares the first whitespace token of `name` (lowercased); a sibling
 * never counts if its name carries a version token (V1..V12, incl. V2.1)
 * or 'wrapped' -- those are same-entity variants, not siblings. A
 * sibling counts only if it shares the focal protocol's category or at
 * least one chain. Token status is read from the snapshot itself
 * (mcap / gecko_id / symbol present); the snapshot carries no token
 * issue dates, so this is strictly an as-of reading.
 */
const VERSION_TOKEN = /\bV\d+(\.\d+)?\b/;
function isSameEntityName(name: string): boolean {
  return VERSION_TOKEN.test(name) || name.toLowerCase().includes('wrapped');
}
export function sameNameMap(protocols: SnapshotProtocol[]): Map<string, number> {
  const stem = (p: SnapshotProtocol): string => p.name.split(/\s+/)[0]!.toLowerCase();
  const groups = new Map<string, SnapshotProtocol[]>();
  for (const p of protocols) {
    const s = stem(p);
    const g = groups.get(s) ?? [];
    g.push(p);
    groups.set(s, g);
  }
  const out = new Map<string, number>();
  for (const p of protocols) {
    let hit = 0;
    for (const q of groups.get(stem(p)) ?? []) {
      if (q === p || isSameEntityName(q.name)) continue;
      if (q.category !== p.category && !q.chains.some((c) => p.chains.includes(c))) continue;
      if (!isPreToken(q)) { hit = 1; break; }
    }
    out.set(p.slug, hit);
  }
  return out;
}

/**
 * Category token share per protocol: log((tok+1)/(n+2)), where tok/n are
 * the token-having / total protocols WITH A LISTING DATE in the category,
 * counted from the snapshot only. The category adjustment (adj) is the
 * same underlying rate shrunk toward 1.0 and clamped to [0.6, 1.6]; the
 * log share restores the unshrunk category signal that the clamp and the
 * pseudo-count suppress. Categories with no dated protocol default to
 * log(0.5). v3 C2: beta +0.1842, the only odds term that survived the
 * frozen keep rules then (LOO Brier 0.2064 -> 0.2054, WF 0.2495 -> 0.2285,
 * 200-resample sign-hold 1.000); v8 refits it to +0.2627 alongside the
 * same-name term (see the header).
 */
export function catShareMap(protocols: SnapshotProtocol[]): Map<string, number> {
  const stats = new Map<string, { tok: number; n: number }>();
  for (const p of protocols) {
    if (p.listed_at === null || p.listed_at === undefined) continue;
    const key = p.category ?? '';
    const s = stats.get(key) ?? { tok: 0, n: 0 };
    s.n += 1;
    if (!isPreToken(p)) s.tok += 1;
    stats.set(key, s);
  }
  const out = new Map<string, number>();
  for (const p of protocols) {
    const key = p.category ?? '';
    const s = stats.get(key);
    out.set(p.slug, s === undefined ? Math.log(0.5) : Math.log((s.tok + 1) / (s.n + 2)));
  }
  return out;
}

/**
 * Kinship per protocol: log(1 + N), N the number of OTHER protocols in
 * the snapshot whose slug shares the same first hyphen-separated token.
 * A product family (one brand, several protocols) launches more often;
 * the feature is computed from the snapshot's slug structure only.
 */
export function kinshipMap(protocols: SnapshotProtocol[]): Map<string, number> {
  const firstToken = new Map<string, number>();
  for (const p of protocols) {
    const head = p.slug.split('-')[0]!;
    firstToken.set(head, (firstToken.get(head) ?? 0) + 1);
  }
  const out = new Map<string, number>();
  for (const p of protocols) {
    const head = p.slug.split('-')[0]!;
    out.set(p.slug, Math.log(1 + (firstToken.get(head) ?? 1) - 1));
  }
  return out;
}

/** The sibling count N behind the kinship feature, per slug. */
export function kinshipSiblingsMap(protocols: SnapshotProtocol[]): Map<string, number> {
  const firstToken = new Map<string, number>();
  for (const p of protocols) {
    const head = p.slug.split('-')[0]!;
    firstToken.set(head, (firstToken.get(head) ?? 0) + 1);
  }
  const out = new Map<string, number>();
  for (const p of protocols) {
    const head = p.slug.split('-')[0]!;
    out.set(p.slug, (firstToken.get(head) ?? 1) - 1);
  }
  return out;
}

export function valueIfLaunched(tvl: number): number {
  return Math.max(1, Math.round(VALUE_SCALE * Math.pow(tvl, VALUE_EXPONENT)));
}

export function impliedValue(p: SnapshotProtocol, asOf: string, kinship: number, catShare: number, sameName: number): {
  implied: number;
  valueIfLaunched: number;
  launchProbability: number;
  age: number | null;
} {
  const age = ageDays(asOf, p.listed_at);
  const prob = launchProbability(age, p.category, kinship, catShare, sameName);
  const vLaunch = valueIfLaunched(p.tvl_usd);
  const implied = Math.max(1, Math.round(vLaunch * prob));
  return { implied, valueIfLaunched: vLaunch, launchProbability: prob, age };
}

/** A protocol records no token: mcap, gecko id and symbol are all null. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** The watchlist's exclusion filters, applied to a pre-token protocol. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSIONED_NAME.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  for (const ex of EXCHANGE_NAMES) if (p.name.startsWith(ex)) return false;
  return true;
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  value_low_usd: number;
  value_high_usd: number;
  value_if_launched_usd: number;
  launch_probability: number;
  confidence: 'high' | 'medium' | 'low';
  on_watchlist: boolean;
  off_list: boolean;
  rank_lo: number;
  rank_hi: number;
  kinship_siblings: number;
  farm_steps: string[];
  farm_fees_usd: number;
  farm_opportunity_cost_usd: number;
  farm_expected_drop_usd: number;
  farm_net_usd: number;
  farm_hours: number;
  farm_net_per_hour_usd: number;
  farm_break_even_deposit_usd: number | null;
  farm_verdict: 'FARM' | 'MARGINAL' | 'SKIP';
  cat_share: number;
  same_name: number;
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
}

export interface RadarData {
  version: string;
  as_of: string;
  model: {
    value_scale: number;
    value_exponent: number;
    loo_male: number;
    wf_male: number;
    interval_low: number;
    interval_high: number;
    interval80_low: number;
    interval80_high: number;
    median_multiple: number;
    coverage_50_loo: number;
    coverage_80_loo: number;
    coverage_50_wf: number;
    coverage_80_wf: number;
    brier_loo: number;
    brier_wf: number;
    brier_base_loo: number;
    brier_base_wf: number;
    off_list_discount: number;
  };
  kpi: {
    watchlist: number;
    rows: number;
    protocols: number;
    top_implied_usd: number;
    median_multiple: number;
    median_age_days: number;
    off_list_rows: number;
    worth_farming: number;
  };
  ledger: {
    total: number;
    ranked: number;
    live_mcap: number;
    recorded_no_mcap: number;
    dead_mcap: number;
    filter_excluded: number;
    off_list_set_aside: number;
    filter_breakdown: { reason: string; count: number }[];
    off_list_set_aside_slugs: string[];
  };
  rows: unknown[][];
  live: unknown[][];
  priced: unknown[][];
}

/** Deterministic LCG (seed 20261201): the only randomness in the build, fully seeded, so two runs agree byte for byte. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** OLS log(mcap) ~ a + b*log(TVL) over the given fit rows. */
function olsFit(rows: { tvl_usd: number; mcap_usd: number }[]): { a: number; b: number } {
  const n = rows.length;
  let sx = 0;
  let sy = 0;
  for (const r of rows) {
    sx += Math.log(r.tvl_usd);
    sy += Math.log(r.mcap_usd);
  }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let sxy = 0;
  for (const r of rows) {
    const dx = Math.log(r.tvl_usd) - mx;
    sxx += dx * dx;
    sxy += dx * (Math.log(r.mcap_usd) - my);
  }
  const b = sxx === 0 ? 0 : sxy / sxx;
  return { a: my - b * mx, b };
}

/** First failing exclusion filter for a pre-token protocol, in fixed order. */
export function exclusionReason(p: SnapshotProtocol): string | null {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return `category ${p.category}`;
  if (VERSIONED_NAME.test(p.name)) return 'versioned name';
  if (WRAPPED_WORD.test(p.name)) return 'wrapped / staked word in name';
  for (const ex of EXCHANGE_NAMES) if (p.name.startsWith(ex)) return 'exchange name';
  return null;
}

/**
 * Build the board: the watchlist plus every rankable protocol below the
 * floor plus the 18 off-list parent-linked rows, scored and sorted by
 * implied value descending, slug ascending on ties. A row's interval and
 * confidence come from the validation report; off-list rows carry the
 * stated x0.5 parent discount and are flagged. Rank ranges come from
 * 200 bootstrap resamples of the 128 fit protocols (fixed-seed LCG),
 * refitting the size curve each time.
 */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const floor = snapshot.floor_usd;
  const kinship = kinshipMap(snapshot.protocols);
  const catShare = catShareMap(snapshot.protocols);
  const sameName = sameNameMap(snapshot.protocols);
  const siblings = kinshipSiblingsMap(snapshot.protocols);
  const agedByCategory = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (p.listed_at !== null && p.listed_at !== undefined && p.category !== null) {
      agedByCategory.set(p.category, (agedByCategory.get(p.category) ?? 0) + 1);
    }
  }
  const picked = snapshot.protocols.filter(
    (p) => isRankable(p) && (watch.has(p.slug) || p.tvl_usd < floor || OFF_LIST.has(p.slug)),
  );
  const scored = picked.map((p) => {
    const v = impliedValue(p, snapshot.as_of, kinship.get(p.slug) ?? 0, catShare.get(p.slug) ?? Math.log(0.5), sameName.get(p.slug) ?? 0);
    const offList = OFF_LIST.has(p.slug);
    const implied = offList ? Math.max(1, Math.round(v.implied * OFF_LIST_DISCOUNT)) : v.implied;
    const aged = p.category === null ? 0 : (agedByCategory.get(p.category) ?? 0);
    const confidence: 'high' | 'medium' | 'low' =
      v.age !== null && aged >= 15 ? 'high' : v.age === null && aged < 5 ? 'low' : 'medium';
    return { p, v, implied, offList, confidence };
  });
  scored.sort((a, b) => {
    if (b.implied !== a.implied) return b.implied - a.implied;
    return a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0;
  });

  // Bootstrap rank ranges: 200 resamples of the fit protocols with
  // replacement (fixed-seed LCG, so two runs agree byte for byte).
  // Refit the size curve on each resample, recompute every board row's
  // implied value and rank; rank_range = [10th, 90th] percentile of
  // the 200 ranks.
  const fitRows = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
  const ranksBySlug = new Map<string, number[]>();
  const rand = lcg(20261201);
  for (let rep = 0; rep < 200; rep++) {
    const train = [];
    for (let i = 0; i < fitRows.length; i++) train.push(fitRows[Math.floor(rand() * fitRows.length)]!);
    const { a, b } = olsFit(train);
    const re = scored
      .map((s) => {
        const vLaunch = Math.max(1, Math.round(Math.exp(a) * Math.pow(s.p.tvl_usd, b)));
        const imp = Math.max(1, Math.round(vLaunch * s.v.launchProbability));
        return { slug: s.p.slug, implied: s.offList ? Math.max(1, Math.round(imp * OFF_LIST_DISCOUNT)) : imp };
      })
      .sort((x, y) => y.implied - x.implied || (x.slug < y.slug ? -1 : 1));
    re.forEach((r, i) => {
      const arr = ranksBySlug.get(r.slug) ?? [];
      arr.push(i + 1);
      ranksBySlug.set(r.slug, arr);
    });
  }
  const rangeOf = (slug: string): [number, number] => {
    const arr = [...(ranksBySlug.get(slug) ?? [])].sort((a, b) => a - b);
    if (arr.length === 0) return [0, 0];
    const lo = arr[Math.floor(0.1 * (arr.length - 1))]!;
    const hi = arr[Math.floor(0.9 * (arr.length - 1))]!;
    return [lo, hi];
  };

  return scored.map((s, i) => {
    const plan = farmPlan({
      name: s.p.name,
      category: s.p.category ?? '',
      chain: s.p.chains.length > 0 ? s.p.chains[0]! : 'Ethereum',
      tvl: s.p.tvl_usd,
      ageDays: s.v.age,
      implied: s.implied,
    });
    const [rankLo, rankHi] = rangeOf(s.p.slug);
    return {
      slug: s.p.slug,
      name: s.p.name,
      rank: i + 1,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      age_days: s.v.age,
      implied_value_usd: s.implied,
      value_low_usd: Math.max(1, Math.round(s.implied * INTERVAL_LOW)),
      value_high_usd: Math.max(1, Math.round(s.implied * INTERVAL_HIGH)),
      value_if_launched_usd: s.v.valueIfLaunched,
      launch_probability: Math.round(s.v.launchProbability * 10000) / 10000,
      confidence: s.confidence,
      on_watchlist: watch.has(s.p.slug),
      off_list: s.offList,
      rank_lo: rankLo,
      rank_hi: rankHi,
      kinship_siblings: siblings.get(s.p.slug) ?? 0,
      farm_steps: plan.steps,
      farm_fees_usd: Math.round(plan.fees * 100) / 100,
      farm_opportunity_cost_usd: Math.round(plan.opportunityCost * 100) / 100,
      farm_expected_drop_usd: Math.round(plan.expected * 100) / 100,
      farm_net_usd: Math.round(plan.net * 100) / 100,
      farm_hours: Math.round(plan.hours * 100) / 100,
      farm_net_per_hour_usd: Math.round(plan.netPerHour * 100) / 100,
      farm_break_even_deposit_usd: plan.breakEvenDeposit === null ? null : Math.round(plan.breakEvenDeposit * 100) / 100,
      farm_verdict: plan.verdict,
      cat_share: catShare.get(s.p.slug) ?? Math.log(0.5),
      same_name: sameName.get(s.p.slug) ?? 0,
    };
  });
}

/** The live-token lane: the highest-market-cap protocols with a real token. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  const withToken = snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1));
  return withToken.slice(0, LIVE_ROWS).map((p) => ({
    slug: p.slug,
    name: p.name,
    category: p.category,
    tvl_usd: p.tvl_usd,
    mcap_usd: p.mcap_usd ?? 0,
    multiple: Math.round((p.mcap_usd! / p.tvl_usd) * 1000) / 1000,
  }));
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const n = s.length;
  if (n === 0) return 0;
  return n % 2 === 1 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2;
}

export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const fitted = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0);
  const multiples = fitted.map((p) => p.mcap_usd! / p.tvl_usd);
  const medianMultiple = Math.round(median(multiples) * 1000) / 1000;
  const ages = snapshot.protocols
    .map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((a): a is number => a !== null);

  // The ledger: every one of the 758 snapshot protocols in exactly one
  // group. Pre-token protocols split into ranked, filter-excluded (by
  // first failing filter, in fixed order) and the two off-list set
  // asides; token protocols split into live market cap, recorded token
  // with no market cap, and dead or erroneous market cap.
  const boardSlugs = new Set(board.map((r) => r.slug));
  const filterCounts = new Map<string, number>();
  let filterExcluded = 0;
  let recordedNoMcap = 0;
  let deadMcap = 0;
  let liveMcap = 0;
  for (const p of snapshot.protocols) {
    if (boardSlugs.has(p.slug)) continue;
    if (isPreToken(p)) {
      const reason = exclusionReason(p);
      if (reason !== null) {
        filterExcluded++;
        filterCounts.set(reason, (filterCounts.get(reason) ?? 0) + 1);
      }
    } else if (p.mcap_usd !== null && p.mcap_usd > 0) {
      liveMcap++;
    } else if (p.mcap_usd === null) {
      recordedNoMcap++;
    } else {
      deadMcap++;
    }
  }
  const filterBreakdown = [...filterCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || (a.reason < b.reason ? -1 : 1));

  const rows: unknown[][] = board.map((r) => [
    r.slug,
    r.name,
    r.category,
    r.chains,
    r.tvl_usd,
    r.change_7d,
    r.age_days,
    r.implied_value_usd,
    r.value_low_usd,
    r.value_high_usd,
    r.launch_probability,
    r.confidence,
    r.on_watchlist ? 1 : 0,
    r.value_if_launched_usd,
    r.rank_lo,
    r.rank_hi,
    r.off_list ? 1 : 0,
    r.farm_verdict,
    r.farm_net_per_hour_usd,
    r.kinship_siblings,
    r.cat_share,
    r.same_name,
  ]);
  const liveRowsCompact: unknown[][] = live.map((l) => [l.slug, l.name, l.category, l.tvl_usd, l.mcap_usd, l.multiple]);
  // Every priced protocol, for the scatter plot and the nearest-peers
  // table: [slug, name, category, tvl, mcap, multiple].
  const priced: unknown[][] = fitted
    .map((p) => [p.slug, p.name, p.category, p.tvl_usd, p.mcap_usd, Math.round((p.mcap_usd! / p.tvl_usd) * 1000) / 1000])
    .sort((a, b) => (b[4] as number) - (a[4] as number) || (String(a[0]) < String(b[0]) ? -1 : 1));
  const radar: RadarData = {
    version: MODEL_VERSION,
    as_of: snapshot.as_of,
    model: {
      value_scale: VALUE_SCALE,
      value_exponent: VALUE_EXPONENT,
      loo_male: LOO_MALE,
      wf_male: WF_MALE,
      interval_low: INTERVAL_LOW,
      interval_high: INTERVAL_HIGH,
      interval80_low: INTERVAL80_LOW,
      interval80_high: INTERVAL80_HIGH,
      median_multiple: medianMultiple,
      coverage_50_loo: EVIDENCE.coverage_50_loo,
      coverage_80_loo: EVIDENCE.coverage_80_loo,
      coverage_50_wf: EVIDENCE.coverage_50_wf,
      coverage_80_wf: EVIDENCE.coverage_80_wf,
      brier_loo: EVIDENCE.brier_loo,
      brier_wf: EVIDENCE.brier_wf,
      brier_base_loo: EVIDENCE.brier_base_loo,
      brier_base_wf: EVIDENCE.brier_base_wf,
      off_list_discount: OFF_LIST_DISCOUNT,
    },
    kpi: {
      watchlist: snapshot.watchlist.length,
      rows: board.length,
      protocols: snapshot.protocols.length,
      top_implied_usd: board.length > 0 ? board[0]!.implied_value_usd : 0,
      median_multiple: medianMultiple,
      median_age_days: Math.round(median(ages)),
      off_list_rows: board.filter((r) => r.off_list).length,
      worth_farming: board.filter((r) => r.farm_verdict === 'FARM').length,
    },
    ledger: {
      total: snapshot.protocols.length,
      ranked: board.length,
      live_mcap: liveMcap,
      recorded_no_mcap: recordedNoMcap,
      dead_mcap: deadMcap,
      filter_excluded: filterExcluded,
      off_list_set_aside: OFF_LIST_SET_ASIDE.length,
      filter_breakdown: filterBreakdown,
      off_list_set_aside_slugs: [...OFF_LIST_SET_ASIDE],
    },
    rows,
    live: liveRowsCompact,
    priced,
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot is not JSON');
  }
  if (typeof raw !== 'object' || raw === null) throw new SnapshotError('snapshot is not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !Array.isArray(o.protocols) || !Array.isArray(o.watchlist)) {
    throw new SnapshotError('snapshot lacks as_of, protocols or watchlist');
  }
  const protocols = o.protocols as SnapshotProtocol[];
  for (const p of protocols) {
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Array.isArray(p.chains)) {
      throw new SnapshotError(`protocol ${String((p as { slug?: unknown }).slug ?? '?')} lacks slug, name, tvl or chains`);
    }
  }
  return {
    as_of: o.as_of as string,
    source: typeof o.source === 'string' ? o.source : '',
    floor_usd: typeof o.floor_usd === 'number' ? o.floor_usd : 50_000_000,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** The gate's own checks on a board, before it is written. Null means pass. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `board holds ${board.length} rows, outside 100-4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  let prev = Number.POSITIVE_INFINITY;
  let allSame = board.length > 1;
  let first = -1;
  for (const row of board) {
    if (!slugs.has(row.slug)) return `row ${row.slug} is not a snapshot protocol`;
    if (seen.has(row.slug)) return `row ${row.slug} appears twice`;
    seen.add(row.slug);
    if (!Number.isInteger(row.rank) || row.rank < 1) return `row ${row.slug} has rank ${row.rank}`;
    if (!Number.isInteger(row.implied_value_usd) || row.implied_value_usd < 1 || row.implied_value_usd > 100_000_000_000_000) {
      return `row ${row.slug} has implied value ${row.implied_value_usd}`;
    }
    if (row.implied_value_usd > prev) return `implied value rises at rank ${row.rank}`;
    if (first < 0) first = row.implied_value_usd;
    else if (row.implied_value_usd !== first) allSame = false;
    prev = row.implied_value_usd;
    if (row.farm_steps.length < 3 || row.farm_steps.length > 12) return `row ${row.slug} has ${row.farm_steps.length} farm steps`;
    for (const s of row.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `row ${row.slug} has a farm step of ${t.length} characters`;
    }
  }
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `ranks are not exactly 1..${board.length}`;
  for (const w of snapshot.watchlist) if (!seen.has(w)) return `watchlist ${w} is missing from the board`;
  if (allSame) return 'every row has the same implied value';
  return null;
}

/**
 * The dashboard's data file: window.RADAR. Rows are compact arrays; the
 * index map is in the comment above the assignment and in app.js.
 */
export function dataScript(radar: RadarData): string {
  return (
    '// RADAR rows: [slug, name, category, chains, tvl, change7d, ageDays, implied, low, high, pLaunch, confidence, watchlist, valueIfLaunched, rankLo, rankHi, offList, farmVerdict, farmNetPerHour, kinshipSiblings, catShare, sameName]\n' +
    '// RADAR live: [slug, name, category, tvl, mcap, multiple]\n' +
    '// RADAR priced: [slug, name, category, tvl, mcap, multiple] (all 128 priced protocols, mcap desc)\n' +
    `window.RADAR = ${JSON.stringify(radar)};\n`
  );
}
