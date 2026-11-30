// Radar-2 value model for token-radar-01.
//
// Implements work/model_spec.json exactly: a power-law value-if-launched
// fitted on the 128 token protocols with a market cap, times a two-year
// launch probability fitted on age and category. Everything is derived from
// the snapshot itself; no protocol name is special-cased.
//
//   value_if_launched = 1058.456 * TVL^0.5223
//   p_launch = clamp(p2y(age) * adj[category], 0.05, 0.90)
//   p2y(a) = (F(a+730) - F(a)) / (1 - F(a)), F(a) = 0.85 * (1 - exp(-a/730))
//   implied = max(1, round(value_if_launched * p_launch))
//
// The scale 1058.456 is exp(a) of the log-log fit (a = 6.9646, b = 0.5223,
// n = 128, R^2 = 0.194, leave-one-out median absolute log error 1.2243,
// about x3.4). Age comes only from the snapshot's as_of date (2026-11-14);
// age unknown uses p2y at the median age, 677 days. Categories missing
// from the adjustment table use 1.0. Row interval: low = implied x 0.294,
// high = implied x 3.40 (exp(+/- LOO error); the 80% range is x0.09-x11.08).
// Confidence: high when the listing date is known and the category has at
// least 15 dated protocols in the snapshot; low when the date is unknown
// and the category has fewer than 5 dated protocols; medium otherwise.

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

export const MODEL_VERSION = 'radar-2';
export const VALUE_SCALE = 1058.456;
export const VALUE_EXPONENT = 0.5223;
export const MEDIAN_AGE_DAYS = 677;
export const INTERVAL_LOW = 0.294;
export const INTERVAL_HIGH = 3.4;
export const LOO_MALE = 1.2243;
export const LIVE_ROWS = 24;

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

export function launchProbability(age: number | null, category: string | null): number {
  const base = age === null || age === undefined ? p2y(MEDIAN_AGE_DAYS) : p2y(age);
  const adj = category !== null && category !== undefined ? (CATEGORY_ADJ[category] ?? 1.0) : 1.0;
  const p = base * adj;
  return p < 0.05 ? 0.05 : p > 0.9 ? 0.9 : p;
}

export function valueIfLaunched(tvl: number): number {
  return Math.max(1, Math.round(VALUE_SCALE * Math.pow(tvl, VALUE_EXPONENT)));
}

export function impliedValue(p: SnapshotProtocol, asOf: string): {
  implied: number;
  valueIfLaunched: number;
  launchProbability: number;
  age: number | null;
} {
  const age = ageDays(asOf, p.listed_at);
  const prob = launchProbability(age, p.category);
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
  farm_steps: string[];
  farm_cost_usd: number;
  farm_hours: number;
  farm_expected_usd: number;
  farm_net_per_hour_usd: number;
  farm_verdict: string;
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
    interval_low: number;
    interval_high: number;
    median_multiple: number;
  };
  kpi: {
    watchlist: number;
    rows: number;
    protocols: number;
    top_implied_usd: number;
    median_multiple: number;
    median_age_days: number;
  };
  rows: unknown[][];
  live: unknown[][];
}

/**
 * Build the board: the watchlist plus every rankable protocol below the
 * floor, scored and sorted by implied value descending, slug ascending on
 * ties. A row's interval and confidence come from the validation report.
 */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const floor = snapshot.floor_usd;
  const agedByCategory = new Map<string, number>();
  for (const p of snapshot.protocols) {
    if (p.listed_at !== null && p.listed_at !== undefined && p.category !== null) {
      agedByCategory.set(p.category, (agedByCategory.get(p.category) ?? 0) + 1);
    }
  }
  const picked = snapshot.protocols.filter(
    (p) => isRankable(p) && (watch.has(p.slug) || p.tvl_usd < floor),
  );
  const scored = picked.map((p) => {
    const v = impliedValue(p, snapshot.as_of);
    const aged = p.category === null ? 0 : (agedByCategory.get(p.category) ?? 0);
    const confidence: 'high' | 'medium' | 'low' =
      v.age !== null && aged >= 15 ? 'high' : v.age === null && aged < 5 ? 'low' : 'medium';
    return { p, v, confidence };
  });
  scored.sort((a, b) => {
    if (b.v.implied !== a.v.implied) return b.v.implied - a.v.implied;
    return a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0;
  });
  return scored.map((s, i) => {
    const plan = farmPlan({
      name: s.p.name,
      category: s.p.category ?? '',
      chain: s.p.chains.length > 0 ? s.p.chains[0]! : 'Ethereum',
      tvl: s.p.tvl_usd,
      ageDays: s.v.age,
      implied: s.v.implied,
    });
    return {
      slug: s.p.slug,
      name: s.p.name,
      rank: i + 1,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      age_days: s.v.age,
      implied_value_usd: s.v.implied,
      value_low_usd: Math.max(1, Math.round(s.v.implied * INTERVAL_LOW)),
      value_high_usd: Math.max(1, Math.round(s.v.implied * INTERVAL_HIGH)),
      value_if_launched_usd: s.v.valueIfLaunched,
      launch_probability: Math.round(s.v.launchProbability * 10000) / 10000,
      confidence: s.confidence,
      on_watchlist: watch.has(s.p.slug),
      farm_steps: plan.steps,
      farm_cost_usd: Math.round(plan.totalCost * 100) / 100,
      farm_hours: Math.round(plan.hours * 100) / 100,
      farm_expected_usd: Math.round(plan.expected * 100) / 100,
      farm_net_per_hour_usd: Math.round(plan.netPerHour * 100) / 100,
      farm_verdict: plan.verdict,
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
  ]);
  const liveRowsCompact: unknown[][] = live.map((l) => [l.slug, l.name, l.category, l.tvl_usd, l.mcap_usd, l.multiple]);
  const radar: RadarData = {
    version: MODEL_VERSION,
    as_of: snapshot.as_of,
    model: {
      value_scale: VALUE_SCALE,
      value_exponent: VALUE_EXPONENT,
      loo_male: LOO_MALE,
      interval_low: INTERVAL_LOW,
      interval_high: INTERVAL_HIGH,
      median_multiple: medianMultiple,
    },
    kpi: {
      watchlist: snapshot.watchlist.length,
      rows: board.length,
      protocols: snapshot.protocols.length,
      top_implied_usd: board.length > 0 ? board[0]!.implied_value_usd : 0,
      median_multiple: medianMultiple,
      median_age_days: Math.round(median(ages)),
    },
    rows,
    live: liveRowsCompact,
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
    '// RADAR rows: [slug, name, category, chains, tvl, change7d, ageDays, implied, low, high, pLaunch, confidence, watchlist, valueIfLaunched]\n' +
    '// RADAR live: [slug, name, category, tvl, mcap, multiple]\n' +
    `window.RADAR = ${JSON.stringify(radar)};\n`
  );
}
