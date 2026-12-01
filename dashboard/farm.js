// Farm-plan generator for the dashboard. The same derivation main.ts
// writes to board.json (lib/farm.ts): ticket, drop share and horizon
// decide the drop, the costs and the verdict; category, chain and TVL
// decide the action text. Default scenario: $10,000 ticket, 7% drop
// share, 12 weeks. Drop = implied * share * deposit / (TVL + deposit);
// costs are (5 + weeks) transactions at the chain's typical gas price
// plus one bridge fee ($5 into Ethereum, $2 elsewhere); the 4% T-bill
// is the opportunity cost of the deposit. Board net = drop - fees;
// the T-bill is a benchmark, not a board deduction. Verdict: FARM
// when the full net (drop - fees - T-bill) pays $20/h or better,
// MARGINAL when the board net is above $0, SKIP when fees exceed
// the drop. Active time is 60 minutes of setup plus 20 minutes per
// week. Break-even deposit is the ticket that pays $22.50/h, by
// bisection; rows whose best net per hour is below $22.50 have none.
// Exit if TVL falls 25% from entry.
(function () {
  'use strict';

  var GAS = {
    Ethereum: 5, Bitcoin: 2, Solana: 0.01, Sui: 0.01, Aptos: 0.01,
    Near: 0.01, Algorand: 0.01, Stellar: 0.01, Ripple: 0.01, Ronin: 0.01,
    Monad: 0.01, 'Hyperliquid L1': 0.01, Sei: 0.01, Flow: 0.01, Peaq: 0.01,
    MegaETH: 0.01, XION: 0.01, Aleo: 0.01, Proton: 0.01, Qubic: 0.01,
    Noble: 0.01, Stable: 0.01, Base: 0.05, Arbitrum: 0.05, Optimism: 0.05,
    Unichain: 0.05, Ink: 0.05, Linea: 0.05, Scroll: 0.05, 'zkSync Era': 0.05,
    'Polygon zkEVM': 0.05, Mode: 0.05, Blast: 0.05, 'World Chain': 0.05,
    Zircuit: 0.05, Taiko: 0.05, Metis: 0.05, BOB: 0.05, Mantle: 0.05,
    Morph: 0.05, RISE: 0.05, Soneium: 0.05, Fraxtal: 0.05, Op_Bnb: 0.05,
    Polygon: 0.05, Celo: 0.05, Plasma: 0.05, 'Robinhood Chain': 0.05,
    Berachain: 0.05, Sonic: 0.05, 'Plume Mainnet': 0.05, Plume: 0.05,
    Flare: 0.05, Katana: 0.05, Arc: 0.05, Hemi: 0.05, TAC: 0.05,
    Starknet: 0.05, CORE: 0.05, Pharos: 0.05, Tempo: 0.05, Citrea: 0.05,
    Etherlink: 0.05, Fluent: 0.05, 'X Layer': 0.05, Sophon: 0.05, RSK: 0.05,
    Telos: 0.05, ZetaChain: 0.05, Saga: 0.05, Bittensor: 0.01,
    'Bittensor EVM': 0.05, Filecoin: 0.05, ApeChain: 0.05, zkLink: 0.05,
    Evmos: 0.05, ThunderCore: 0.05, Astar: 0.05, Moonbeam: 0.05,
    Klaytn: 0.05, Canton: 0.05, Strato: 0.05, Manta: 0.05, Mezo: 0.05,
    'Reya Network': 0.05, HeLa: 0.05, Corn: 0.05, Nibiru: 0.05,
    ZIGChain: 0.05, Stacks: 0.05, Hibachi: 0.05, BSquared: 0.05,
    'XRPL EVM': 0.05, Rayls: 0.05, Swellchain: 0.05, Provenance: 0.05,
    'Babylon Genesis': 0.05, Goat: 0.05, 'Bifrost Network': 0.05,
    'Elysium Kinetiq': 0.05, Pulse: 0.05, 'BOT Chain': 0.05, MetalL2: 0.05,
    Lisk: 0.05, Story: 0.05, Binance: 0.2, Avalanche: 0.3, Cardano: 0.2,
    Tron: 0.5, Cronos: 0.1, Fantom: 0.1, Kava: 0.1, Litecoin: 0.05,
    Doge: 0.05, Zcash: 0.05
  };
  var DEFAULT_GAS = 0.5;
  var T_BILL_RATE = 0.04;
  var TIME_VALUE_LOW = 20;
  var TIME_VALUE_MID = 22.5;
  var DEFAULT_SCENARIO = { deposit: 10000, share: 0.07, weeks: 12 };
  var VERDICT_LABEL = {
    FARM: 'FARM — beats the 4% T-bill and $20/hour',
    MARGINAL: 'MARGINAL — covers the fees, not T-bill or time',
    SKIP: 'SKIP — fees exceed the expected drop'
  };

  function gasPerTx(chain) {
    var g = GAS[chain];
    return g === undefined ? DEFAULT_GAS : g;
  }
  function money(n) {
    var sign = n < 0 ? '-' : '';
    var a = Math.abs(n);
    if (a >= 100) return sign + '$' + Math.round(a).toLocaleString('en-US');
    if (a >= 1) return sign + '$' + a.toFixed(2).replace(/\.00$/, '');
    return sign + '$' + a.toFixed(2);
  }
  function money2(n) { return '$' + n.toFixed(2); }
  // Exact to the cent, for the summary line where the equation must balance.
  function moneyCents(n) {
    var sign = n < 0 ? '-' : '';
    var rounded = Math.round(Math.abs(n) * 100) / 100;
    var whole = Math.floor(rounded).toLocaleString('en-US');
    var cents = Math.round((rounded - Math.floor(rounded)) * 100).toString();
    while (cents.length < 2) cents = '0' + cents;
    return sign + '$' + whole + '.' + cents;
  }

  var CORE_ACTION = {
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
    'collateral markets': 'Supply {k} of collateral to {n}’s market on {c} and keep the position open for at least 30 days. 15 minutes, roughly {g} in gas.'
  };
  var GENERIC_ACTION = 'Use {n}’s main feature on {c} with {k} — one real transaction, 15 minutes, roughly {g} in gas. Do the thing the protocol exists for, not a token transfer in and out.';

  function fill(template, name, chain, deposit, gas) {
    var half = Math.round(deposit / 2);
    return template.split('{n}').join(name).split('{c}').join(chain)
      .split('{k}').join(money(deposit)).split('{h}').join(money(half)).split('{g}').join(gas);
  }

  // What one wallet funds with: BTC on Bitcoin, USDC everywhere else.
  function fundingAsset(chain) { return chain === 'Bitcoin' ? 'BTC' : 'USDC'; }

  function breakEvenDeposit(input, scenario, fees, hours) {
    var r = T_BILL_RATE * scenario.weeks / 52;
    if (r <= 0 || input.implied <= 0) return null;
    var target = fees + hours * TIME_VALUE_MID;
    function netAt(d) {
      return (input.implied * scenario.share * d) / (input.tvl + d) - d * r - target;
    }
    var dStar = Math.sqrt((input.implied * scenario.share * input.tvl) / r) - input.tvl;
    if (dStar <= 0 || netAt(dStar) <= 0) return null;
    var lo = 0, hi = dStar, mid, i;
    for (i = 0; i < 80; i++) {
      mid = (lo + hi) / 2;
      if (netAt(mid) < 0) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // input: {name, category, chain, tvl, ageDays, implied}; scenario: {deposit, share, weeks}
  function planFor(input, scenario) {
    scenario = scenario || DEFAULT_SCENARIO;
    var deposit = scenario.deposit, share = scenario.share, weeks = scenario.weeks;
    var gas = gasPerTx(input.chain);
    var gasText = money2(gas);
    var bridgeFee = input.chain === 'Ethereum' ? 5 : 2;
    var txs = 5 + weeks;
    var fees = txs * gas + bridgeFee;
    var opportunityCost = deposit * T_BILL_RATE * (weeks / 52);
    var expected = (input.implied * share * deposit) / (input.tvl + deposit);
    var hours = (60 + 20 * weeks) / 60;
    // Board net = drop - fees (T-bill is a benchmark, not a deduction).
    // FARM is judged on the full net, so a FARM row beats the T-bill too.
    var net = expected - fees;
    var netPerHour = net / hours;
    var fullNet = expected - fees - opportunityCost;
    var fullNetPerHour = fullNet / hours;
    var verdict = fullNetPerHour >= TIME_VALUE_LOW ? 'FARM' : net > 0 ? 'MARGINAL' : 'SKIP';
    var be = breakEvenDeposit(input, scenario, fees, hours);
    var coreTemplate = CORE_ACTION[(input.category || '').toLowerCase()] || GENERIC_ACTION;
    var core = fill(coreTemplate, input.name, input.chain, deposit, gasText);
    var weekly = Math.max(10, Math.round(deposit / 4));
    var asset = fundingAsset(input.chain);
    var funding = asset === 'BTC' ? money(deposit) + ' of BTC' : money(deposit) + ' USDC';
    var steps = [
      'WHEN week 0 · COST 1 tx ≈ ' + gasText + ' + $' + bridgeFee + ' bridge · TIME 10 min — Set up a fresh wallet and move ' + funding + ' to ' + input.chain + ' for ' + input.name + '. Keep this wallet separate from your main funds; never fund it from an exchange withdrawal address you use elsewhere.',
      'WHEN week 0 · COST 2 txs ≈ ' + money(2 * gas) + ' · TIME 15 min — ' + core,
      'WHEN week 0 · COST 1 tx ≈ ' + gasText + ' · TIME 15 min — Provide ' + money(deposit) + ' of liquidity to ' + input.name + '’s main pool on ' + input.chain + ' (or stake it where the protocol has no pool) and leave it untouched until week ' + weeks + '. Do not pull it early: short stays rarely count for points.',
      'WHEN weeks 1–' + weeks + ' · COST ' + weeks + ' txs ≈ ' + money(weeks * gas) + ' · TIME 15 min × ' + weeks + ' = ' + ((15 * weeks) / 60).toFixed(1) + ' h — Repeat one small real action every week for ' + weeks + ' weeks — a ' + money(weekly) + ' swap, supply or trade, 10–20 minutes each. Spread the activity out: 20 transactions in 48 hours looks like a bot and can disqualify the wallet.',
      'WHEN weeks 1–' + weeks + ' · COST $0 · TIME 5 min × ' + weeks + ' = ' + ((5 * weeks) / 60).toFixed(1) + ' h — Check ' + input.name + '’s points or quests page every week and finish any listed off-chain tasks (social posts, referrals, feedback forms). Points rules change without notice; screenshot your points balance weekly so you have a record. Watch TVL: if it falls 25% below the level when you entered, exit at the next weekly action (step 6) instead of continuing.',
      'WHEN week ' + weeks + ' or the exit trigger · COST 1 tx ≈ ' + gasText + ' · TIME 20 min — Withdraw the position and claim any points. Log every action in a sheet — date, transaction hash, amount and gas paid. After week 2, confirm your points balance moved; if a week shows zero points, re-read the eligibility rules before spending more.',
      'Expected drop ' + moneyCents(expected) + ' − fees ' + moneyCents(fees) + ' − T-bill ' + moneyCents(opportunityCost) + ' = net ' + moneyCents(fullNet) + ' over ' + hours.toFixed(1) + ' h → ' + money(fullNetPerHour) + '/h — ' + VERDICT_LABEL[verdict] + '. Break-even deposit ' + (be === null ? 'none at $22.50/h' : money(be)) + ' (ticket that pays $22.50/h). Exit if TVL falls 25% from entry. No token launch is confirmed; this is a bet on a future launch, not a yield.'
    ];
    return {
      steps: steps, deposit: deposit, share: share, weeks: weeks,
      fees: fees, opportunityCost: opportunityCost, expected: expected,
      net: net, hours: hours, netPerHour: netPerHour,
      fullNet: fullNet, fullNetPerHour: fullNetPerHour,
      verdict: verdict, breakEvenDeposit: be
    };
  }

  window.FarmPlan = {
    planFor: planFor, gasPerTx: gasPerTx,
    DEFAULT_SCENARIO: DEFAULT_SCENARIO, VERDICT_LABEL: VERDICT_LABEL
  };
})();
