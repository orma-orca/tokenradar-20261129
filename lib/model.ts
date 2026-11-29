// The radar's value model: one snapshot in, one ranked board out.
//
// A protocol is PRE-TOKEN when the snapshot records no token for it at all: no market cap, no CoinGecko id and
// no symbol. Protocols whose token already trades are kept apart (the "live" set) and shown with the market's own
// number, never mixed into the ranked board.
//
// Implied value is the fully diluted value the protocol's token would carry if its record stayed as it is, and it
// follows from the snapshot's own figures only:
//
//   sector   = shrunk median of (market cap / TVL) over the live tokens of the same category   (the market's own multiple)
//   dilution = FDV_PER_MCAP                                                                  (a new token floats a minority)
//   growth   = 1 + GROWTH_WEIGHT x clamp(change_7d, -50, +100) / 100                         (money still arriving)
//   runway   = RUNWAY_FLOOR + RUNWAY_RANGE x min(age_days, RUNWAY_DAYS) / RUNWAY_DAYS       (a long untokened record)
//   implied  = TVL x sector x dilution x growth x runway
//
// The airdrop pool is POOL_SHARE of the implied value and the illustrative reward is the pool spread over TVL, halved
// for the sybil filters and vesting a real programme applies. No protocol is ever named: one function scores every row.

import { buildPlan, familyOf, FAMILY_LABEL, stepText } from './plans.ts';
import type { Family, PlanStep } from './plans.ts';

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

export const MODEL_VERSION = 'sector-fdv-2';

export const CONSTANTS = {
  fdv_per_mcap: 2.2,
  shrink_k: 4,
  multiple_floor: 0.08,
  multiple_cap: 2.5,
  growth_weight: 0.6,
  growth_min: -50,
  growth_max: 100,
  runway_floor: 0.75,
  runway_range: 0.5,
  runway_days: 900,
  unknown_age_days: 365,
  pool_share: 0.08,
  payout_haircut: 0.5,
};

export interface Board {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  family: Family;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  token_status: 'pre-token';
  implied_value_usd: number;
  airdrop_pool_usd: number;
  reward_per_1k_usd: number;
  model: { sector_multiple: number; sector_peers: number; dilution: number; growth: number; runway: number };
  farm_steps: string[];
  plan: PlanStep[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
}

export interface SectorRow {
  category: string;
  family: Family;
  live_peers: number;
  median_mcap_to_tvl: number;
  used_multiple: number;
  pre_token: number;
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(binance|coinbase|bybit|kraken|bitget|okx|bitfinex|gemini)\b/i;
/** Categories whose products are claims on a token that already trades (bridged, staked or exchange-held assets). */
const DERIVATIVE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Whether the board may add a protocol below the watchlist floor: pre-token, and not a wrapped, staked or bridged product, an exchange, or a versioned pool. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && !DERIVATIVE_CATEGORIES.has(p.category ?? '') && !VERSIONED.test(p.name) && !WRAPPED_WORD.test(p.name) && !EXCHANGE_PREFIX.test(p.name);
}

function median(xs: number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/** The market's multiples: median market cap over TVL per category among live tokens, shrunk toward the overall median. */
export function sectorTable(snapshot: Snapshot): { overall: number; byCategory: Map<string, { n: number; median: number; used: number }> } {
  const live = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX');
  const ratios = live.map((p) => p.mcap_usd! / p.tvl_usd);
  const overall = clamp(median(ratios), CONSTANTS.multiple_floor, CONSTANTS.multiple_cap);
  const groups = new Map<string, number[]>();
  for (const p of live) {
    const k = p.category ?? 'Uncategorised';
    const list = groups.get(k) ?? [];
    list.push(p.mcap_usd! / p.tvl_usd);
    groups.set(k, list);
  }
  const byCategory = new Map<string, { n: number; median: number; used: number }>();
  for (const [k, list] of groups) {
    const n = list.length;
    const m = median(list);
    const shrunk = (n * m + CONSTANTS.shrink_k * overall) / (n + CONSTANTS.shrink_k);
    byCategory.set(k, { n, median: m, used: clamp(shrunk, CONSTANTS.multiple_floor, CONSTANTS.multiple_cap) });
  }
  return { overall, byCategory };
}

export function scoreProtocol(p: SnapshotProtocol, asOf: string, table: ReturnType<typeof sectorTable>) {
  const peers = table.byCategory.get(p.category ?? 'Uncategorised');
  const sector = peers?.used ?? table.overall;
  const age = ageDays(asOf, p.listed_at);
  const growthPct = clamp(p.change_7d ?? 0, CONSTANTS.growth_min, CONSTANTS.growth_max);
  const growth = 1 + (CONSTANTS.growth_weight * growthPct) / 100;
  const runway = CONSTANTS.runway_floor + (CONSTANTS.runway_range * Math.min(age ?? CONSTANTS.unknown_age_days, CONSTANTS.runway_days)) / CONSTANTS.runway_days;
  const implied = Math.max(1, Math.round(p.tvl_usd * sector * CONSTANTS.fdv_per_mcap * growth * runway));
  const pool = Math.round(implied * CONSTANTS.pool_share);
  const per1k = (pool * 1000 * CONSTANTS.payout_haircut) / Math.max(p.tvl_usd, 1);
  return { implied, pool, per1k, age, sector, peers: peers?.n ?? 0, growth, runway };
}

/** How many pre-token protocols below the watchlist floor the board adds on top of the watchlist. */
export const EARLY_ROWS = 260;

const bySlugOrder = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function buildBoard(snapshot: Snapshot): Board[] {
  const table = sectorTable(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || bySlugOrder(a.slug, b.slug))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => ({ p, s: scoreProtocol(p, snapshot.as_of, table) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || bySlugOrder(a.p.slug, b.p.slug));
  return scored.map(({ p, s }, i) => {
    const plan = buildPlan({ name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d, age_days: s.age }, s.per1k);
    return {
      rank: i + 1,
      slug: p.slug,
      name: p.name,
      category: p.category,
      family: familyOf(p.category),
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      age_days: s.age,
      watchlist: watch.has(p.slug),
      token_status: 'pre-token' as const,
      implied_value_usd: s.implied,
      airdrop_pool_usd: s.pool,
      reward_per_1k_usd: Math.round(s.per1k * 100) / 100,
      model: {
        sector_multiple: Math.round(s.sector * 1000) / 1000,
        sector_peers: s.peers,
        dilution: CONSTANTS.fdv_per_mcap,
        growth: Math.round(s.growth * 1000) / 1000,
        runway: Math.round(s.runway * 1000) / 1000,
      },
      farm_steps: plan.map(stepText),
      plan,
    };
  });
}

/** The live-token protocols, by market cap: what the market already pays, shown apart from the board. */
export function liveRows(snapshot: Snapshot, limit = 40): LiveRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || bySlugOrder(a.slug, b.slug))
    .slice(0, limit)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, change_7d: p.change_7d }));
}

export function sectorRows(snapshot: Snapshot): SectorRow[] {
  const table = sectorTable(snapshot);
  const pre = new Map<string, number>();
  for (const p of snapshot.protocols) if (isRankable(p)) pre.set(p.category ?? 'Uncategorised', (pre.get(p.category ?? 'Uncategorised') ?? 0) + 1);
  const keys = new Set([...table.byCategory.keys(), ...pre.keys()]);
  return [...keys]
    .map((k) => {
      const t = table.byCategory.get(k);
      return {
        category: k,
        family: familyOf(k === 'Uncategorised' ? null : k),
        live_peers: t?.n ?? 0,
        median_mcap_to_tvl: t === undefined ? 0 : Math.round(t.median * 1000) / 1000,
        used_multiple: Math.round((t?.used ?? table.overall) * 1000) / 1000,
        pre_token: pre.get(k) ?? 0,
      };
    })
    .sort((a, b) => b.pre_token - a.pre_token || bySlugOrder(a.category, b.category));
}

export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  constants: typeof CONSTANTS;
  families: Record<string, string>;
  counts: { protocols: number; watchlist: number; rows: number; early: number; live_tokens: number };
  rows: Omit<Board, 'farm_steps'>[];
  live: LiveRow[];
  sectors: SectorRow[];
}

export function buildRadar(snapshot: Snapshot): { board: Board[]; radar: Radar } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    constants: CONSTANTS,
    families: FAMILY_LABEL,
    counts: {
      protocols: snapshot.protocols.length,
      watchlist: snapshot.watchlist.length,
      rows: board.length,
      early: board.filter((r) => !r.watchlist).length,
      live_tokens: snapshot.protocols.filter((p) => !isPreToken(p)).length,
    },
    rows: board.map(({ farm_steps: _steps, ...row }) => row),
    live,
    sectors: sectorRows(snapshot),
  };
  return { board, radar };
}

export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);
  const protocols = o.protocols.map((v, i): SnapshotProtocol => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || num(p.tvl_usd) === null) throw new SnapshotError(`protocol ${i} lacks a slug, a name or a TVL`);
    return {
      slug: p.slug,
      name: p.name,
      category: str(p.category),
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd as number,
      change_7d: num(p.change_7d),
      mcap_usd: num(p.mcap_usd),
      listed_at: str(p.listed_at),
      gecko_id: str(p.gecko_id),
      symbol: str(p.symbol),
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate takes, or null: coverage, ranks, order, a shared value, and the farm steps. */
export function boardIssue(board: Board[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board has ${board.length} rows, the gate wants at least 100`;
  const have = new Set(board.map((r) => r.slug));
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  const missing = snapshot.watchlist.filter((s) => !have.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  if (board.some((r) => !known.has(r.slug))) return 'the board names a slug the snapshot does not list';
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `row ${i + 1} has rank ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.trim().length < 20 || s.trim().length > 600) return `${r.slug} has a farm step of ${s.trim().length} characters`;
  }
  if (board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return 'every row shares one implied value';
  return null;
}

/** The dashboard's whole dataset as one script: no fetch, no network. */
export function dataScript(radar: Radar): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
