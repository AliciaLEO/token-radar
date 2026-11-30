// Farm-plan generator for token-radar-01 (radar-2).
//
// Every plan is derived from the protocol's own snapshot fields — category,
// chains, TVL and age — never from its name. The same templates run in the
// dashboard (dashboard/farm.js) so the page shows exactly the steps
// board.json carries; a check script compares the two outputs row by row.
//
// Money model (stated in the dashboard's methodology, so a reader can redo
// it): gas is a typical mid-2026 price per transaction on the protocol's
// main chain; unlisted chains use a $0.50 estimate. A plan is 11
// transactions (fund 1, core action 2, liquidity 1, weekly 6, exit 1) plus a
// bridge fee ($5 into Ethereum, $2 elsewhere). The expected share assumes
// 10% of the implied value reaches about 10,000 qualifying wallets, so
// expected = implied / 100,000. Active time is 205 minutes across the six
// weeks. The verdict is net expected dollars per active hour.

export interface FarmInput {
  name: string;
  category: string;
  chain: string;
  tvl: number;
  ageDays: number | null;
  implied: number;
}

export interface FarmPlan {
  steps: string[];
  capital: number;
  holdDays: number;
  weeks: number;
  totalCost: number;
  hours: number;
  expected: number;
  netPerHour: number;
  verdict: string;
}

/** Typical gas per transaction, in whole US dollars, by chain. */
const GAS: Record<string, number> = {
  Ethereum: 5,
  Bitcoin: 2,
  Solana: 0.01,
  Sui: 0.01,
  Aptos: 0.01,
  Near: 0.01,
  Algorand: 0.01,
  Stellar: 0.01,
  Ripple: 0.01,
  Ronin: 0.01,
  Monad: 0.01,
  'Hyperliquid L1': 0.01,
  Sei: 0.01,
  Flow: 0.01,
  Peaq: 0.01,
  MegaETH: 0.01,
  XION: 0.01,
  Aleo: 0.01,
  Proton: 0.01,
  Qubic: 0.01,
  Noble: 0.01,
  Stable: 0.01,
  Base: 0.05,
  Arbitrum: 0.05,
  Optimism: 0.05,
  Unichain: 0.05,
  Ink: 0.05,
  Linea: 0.05,
  Scroll: 0.05,
  'zkSync Era': 0.05,
  'Polygon zkEVM': 0.05,
  Mode: 0.05,
  Blast: 0.05,
  'World Chain': 0.05,
  Zircuit: 0.05,
  Taiko: 0.05,
  Metis: 0.05,
  BOB: 0.05,
  Mantle: 0.05,
  Morph: 0.05,
  RISE: 0.05,
  Soneium: 0.05,
  Fraxtal: 0.05,
  Op_Bnb: 0.05,
  Polygon: 0.05,
  Celo: 0.05,
  Plasma: 0.05,
  'Robinhood Chain': 0.05,
  Berachain: 0.05,
  Sonic: 0.05,
  'Plume Mainnet': 0.05,
  Plume: 0.05,
  Flare: 0.05,
  Katana: 0.05,
  Arc: 0.05,
  Hemi: 0.05,
  TAC: 0.05,
  Starknet: 0.05,
  CORE: 0.05,
  Pharos: 0.05,
  Tempo: 0.05,
  Citrea: 0.05,
  Etherlink: 0.05,
  Fluent: 0.05,
  'X Layer': 0.05,
  Sophon: 0.05,
  RSK: 0.05,
  Telos: 0.05,
  ZetaChain: 0.05,
  Saga: 0.05,
  Bittensor: 0.01,
  'Bittensor EVM': 0.05,
  Filecoin: 0.05,
  ApeChain: 0.05,
  zkLink: 0.05,
  Evmos: 0.05,
  ThunderCore: 0.05,
  Astar: 0.05,
  Moonbeam: 0.05,
  Klaytn: 0.05,
  Canton: 0.05,
  Strato: 0.05,
  Manta: 0.05,
  Mezo: 0.05,
  'Reya Network': 0.05,
  HeLa: 0.05,
  Corn: 0.05,
  Nibiru: 0.05,
  ZIGChain: 0.05,
  Stacks: 0.05,
  Hibachi: 0.05,
  BSquared: 0.05,
  'XRPL EVM': 0.05,
  Rayls: 0.05,
  Swellchain: 0.05,
  Provenance: 0.05,
  'Babylon Genesis': 0.05,
  Goat: 0.05,
  'Bifrost Network': 0.05,
  'Elysium Kinetiq': 0.05,
  Pulse: 0.05,
  'BOT Chain': 0.05,
  MetalL2: 0.05,
  Lisk: 0.05,
  Story: 0.05,
  Binance: 0.2,
  Avalanche: 0.3,
  Cardano: 0.2,
  Tron: 0.5,
  Cronos: 0.1,
  Fantom: 0.1,
  Kava: 0.1,
  Litecoin: 0.05,
  Doge: 0.05,
  Zcash: 0.05,
};

const DEFAULT_GAS = 0.5;

export function gasPerTx(chain: string): number {
  const g = GAS[chain];
  return g === undefined ? DEFAULT_GAS : g;
}

/** Working capital for one wallet, by TVL band. */
export function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 200;
  if (tvl >= 250_000_000) return 150;
  if (tvl >= 100_000_000) return 100;
  return 50;
}

/** Days to leave the position untouched; younger protocols get longer holds. */
export function holdDaysFor(ageDays: number | null): number {
  if (ageDays === null || ageDays === undefined) return 45;
  if (ageDays < 180) return 60;
  if (ageDays < 365) return 45;
  return 30;
}

const WEEKS = 6;
const TX_COUNT = 11;
const ACTIVE_MINUTES = 205;

function money(n: number): string {
  const sign = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a >= 100) return sign + '$' + Math.round(a).toLocaleString('en-US');
  if (a >= 1) return sign + '$' + a.toFixed(2).replace(/\.00$/, '');
  return sign + '$' + a.toFixed(2);
}

function money2(n: number): string {
  return '$' + n.toFixed(2);
}

/**
 * The protocol's core action, by category: the one real thing a farmer does
 * with the protocol. Lower-cased category lookup; anything unlisted falls
 * back to the generic action. Placeholders: {n} name, {c} chain, {k}
 * capital, {h} half of capital, {g} gas per transaction.
 */
const CORE_ACTION: Record<string, string> = {
  dexs: 'Swap {h} USDC for the chain’s native asset on {n}, then swap it back half an hour later. Two real trades of about {h} each, 15 minutes, roughly {g} in gas. Real swaps count; a single tiny test trade does not.',
  lending: 'Supply {k} USDC to {n} on {c} as collateral, then borrow {h} against it and repay it a week later. Keep the health factor above 2 the whole time. 15 minutes, roughly {g} in gas.',
  yield: 'Deposit {k} USDC into {n}’s highest-TVL vault on {c} and leave it earning for at least 30 days. 15 minutes, roughly {g} in gas. Withdrawing after two days is not a farm.',
  'yield aggregator': 'Deposit {k} USDC into {n}’s auto-compounding vault on {c} and let it run for at least 30 days. 15 minutes, roughly {g} in gas. One deposit that stays put beats five that churn.',
  rwa: 'Buy {k} of {n}’s tokenized real-world asset position on {c} and hold it for at least 30 days. 15 minutes, roughly {g} in gas. Read what backs the token before you buy.',
  'risk curators': 'Deposit {k} USDC into {n}’s largest curated vault on {c} and leave it for at least 30 days. 15 minutes, roughly {g} in gas. Check which curator runs the vault first.',
  'onchain capital allocator': 'Allocate {k} USDC to {n}’s flagship strategy on {c} and keep the allocation for at least 30 days. 15 minutes, roughly {g} in gas.',
  derivatives: 'Open a {k} notional position at 3x leverage on {n} on {c}, hold it open for at least 10 minutes with a stop-loss set, then close it. 15 minutes, roughly {g} in gas. Low leverage: a liquidation ends the farm.',
  cdp: 'Lock {k} of collateral in {n} on {c} and mint {h} of its stablecoin against it, then repay the mint a week later. 15 minutes, roughly {g} in gas. Keep the collateral ratio well above the minimum.',
  'basis trading': 'Open a delta-neutral basis position of {k} on {n} on {c} — long spot, short the perp — and hold it for a week. 15 minutes, roughly {g} in gas. The point is the funding, not the direction.',
  chain: 'Bridge {k} USDC to {c} through its official bridge and use it in the chain’s flagship app: one swap and one supply, 15 minutes, roughly {g} in gas. Activity on the chain itself is what counts.',
  'staking pool': 'Stake {k} of the native asset in {n}’s staking pool on {c} and leave it staked for at least 30 days. 15 minutes, roughly {g} in gas.',
  'liquidity manager': 'Deposit {k} USDC into {n}’s managed concentrated-liquidity position on {c} and leave it for at least 30 days. 15 minutes, roughly {g} in gas. Let the manager rebalance; do not pull it after a week.',
  'leveraged farming': 'Open a {k} leveraged farming position at 2x on {n} on {c} and hold it for at least two weeks. 15 minutes, roughly {g} in gas. Watch the borrow rate daily for the first week.',
  restaking: 'Restake {k} of liquid-staked assets into {n}’s restaking pool on {c} and leave it for at least 30 days. 15 minutes, roughly {g} in gas.',
  'anchor btc': 'Deposit {k} of a BTC-pegged asset into {n}’s anchor vault on {c} and hold the position for at least 30 days. 15 minutes, roughly {g} in gas.',
  'decentralized btc': 'Mint {k} of {n}’s BTC-pegged asset on {c} with collateral and hold it for at least 30 days. 15 minutes, roughly {g} in gas.',
  cedefi: 'Deposit {k} USDC into {n}’s CeDeFi vault on {c} and leave it for at least 30 days. 15 minutes, roughly {g} in gas. Note the custodian arrangement before you deposit.',
  'dual-token stablecoin': 'Mint {k} of {n}’s stablecoin on {c} with {k} of collateral and hold the mint for at least two weeks. 15 minutes, roughly {g} in gas.',
  'uncollateralized lending': 'Supply {k} USDC to {n}’s credit pool on {c} and leave it for at least 30 days. 15 minutes, roughly {g} in gas. This is unsecured credit: size it like money you can lose.',
  'interest rate derivatives': 'Open a {k} fixed-rate position on {n} on {c} for a 30-day term. 15 minutes, roughly {g} in gas. A fixed term that runs to maturity reads as real usage.',
  insurance: 'Buy {k} of cover on {n} on {c} for a 30-day period. 15 minutes, roughly {g} in gas. Cover that is never claimed still counts as activity.',
  farm: 'Stake {k} of LP tokens in {n}’s farm on {c} and leave them staked for at least 30 days. 15 minutes, roughly {g} in gas. Claim rewards weekly instead of daily.',
  payments: 'Send {k} in three separate payments through {n} on {c} over two weeks, to three different recipients. 15 minutes in total, roughly {g} in gas per payment. Real payments, not self-transfers.',
  'governance incentives': 'Lock {k} in {n} on {c} and vote on two live proposals over the next month. 15 minutes, roughly {g} in gas. Votes on real proposals count; locking alone does not.',
  'crypto card issuer': 'Order {n}’s card, fund it with {k} USDC on {c}, and spend {h} on real purchases over two weeks. 15 minutes to set up, roughly {g} in gas. Card spending is the activity.',
  'prediction market': 'Place {k} across three different markets on {n} on {c} over two weeks, on outcomes you have a view on. 15 minutes, roughly {g} in gas. Spread the bets; one market is not a pattern.',
  'stablecoin wrapper': 'Wrap {k} of stablecoin into {n}’s wrapped version on {c} and hold it for at least 30 days. 15 minutes, roughly {g} in gas.',
  indexes: 'Buy {k} of {n}’s index token on {c} and hold it for at least 30 days. 15 minutes, roughly {g} in gas. An index held for a month is a position, not a flip.',
  'collateral markets': 'Supply {k} of collateral to {n}’s market on {c} and keep the position open for at least 30 days. 15 minutes, roughly {g} in gas.',
};

const GENERIC_ACTION =
  'Use {n}’s main feature on {c} with {k} — one real transaction, 15 minutes, roughly {g} in gas. Do the thing the protocol exists for, not a token transfer in and out.';

function fill(template: string, name: string, chain: string, capital: number, gas: string): string {
  const half = Math.round(capital / 2);
  return template
    .replaceAll('{n}', name)
    .replaceAll('{c}', chain)
    .replaceAll('{k}', money(capital))
    .replaceAll('{h}', money(half))
    .replaceAll('{g}', gas);
}

/** What one wallet funds with: BTC on Bitcoin, USDC everywhere else. */
function fundingAsset(chain: string): string {
  return chain === 'Bitcoin' ? 'BTC' : 'USDC';
}

/** The seven-step plan for one protocol. Deterministic: same input, same text. */
export function farmPlan(input: FarmInput): FarmPlan {
  const capital = capitalFor(input.tvl);
  const hold = holdDaysFor(input.ageDays);
  const gas = gasPerTx(input.chain);
  const gasText = money2(gas);
  const bridgeFee = input.chain === 'Ethereum' ? 5 : 2;
  const totalCost = TX_COUNT * gas + bridgeFee;
  const hours = ACTIVE_MINUTES / 60;
  const expected = input.implied / 100000;
  const netPerHour = (expected - totalCost) / hours;
  const verdict =
    netPerHour > 20
      ? 'Worth farming'
      : netPerHour >= 5
        ? 'Marginal — farm only if you already use this kind of protocol'
        : 'Not worth farming for the airdrop alone';
  const coreTemplate = CORE_ACTION[(input.category || '').toLowerCase()] ?? GENERIC_ACTION;
  const core = fill(coreTemplate, input.name, input.chain, capital, gasText);
  const weekly = Math.max(10, Math.round(capital / 4));
  const asset = fundingAsset(input.chain);
  const funding = asset === 'BTC' ? `${money(capital)} of BTC` : `${money(capital)} USDC`;

  const steps = [
    `Set up a fresh wallet and move ${funding} to ${input.chain} for ${input.name}. Budget about ${gasText} in gas per transaction on ${input.chain} and 10 minutes. Keep this wallet separate from your main funds; never fund it from an exchange withdrawal address you use elsewhere.`,
    core,
    `Provide ${money(capital)} of liquidity to ${input.name}’s main pool on ${input.chain} (or stake it where the protocol has no pool) and leave it untouched for at least ${hold} days. Budget ${gasText} in gas and 15 minutes. Do not pull it early: short stays rarely count for points.`,
    `Repeat one small real action every week for ${WEEKS} weeks — a ${money(weekly)} swap, supply or trade, 10–20 minutes each. Spread the activity out: 20 transactions in 48 hours looks like a bot and can disqualify the wallet.`,
    `Check ${input.name}’s points or quests page every week and finish any listed off-chain tasks (social posts, referrals, feedback forms). Points rules change without notice; screenshot your points balance weekly so you have a record.`,
    `Log every action in a sheet — date, transaction hash, amount and gas paid. After week 2, confirm your points balance moved; if a week shows zero points, re-read the eligibility rules before spending more.`,
    `Total out-of-pocket about ${money(totalCost)} (gas and fees) over ${WEEKS} weeks, about ${hours.toFixed(1)} hours of active time. Expected share about ${money(expected)} (assumes 10% of the implied value reaches about 10,000 qualifying wallets). Net about ${money(netPerHour)}/hour — ${verdict}. No token launch is confirmed; this is a bet on a future launch, not a yield.`,
  ];
  return { steps, capital, holdDays: hold, weeks: WEEKS, totalCost, hours, expected, netPerHour, verdict };
}
