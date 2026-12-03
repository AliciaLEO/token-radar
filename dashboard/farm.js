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

  // Per-tx gas in dollars, grouped by price (21 chains at $0.01, 85 at $0.05).
  var G001 = ['Solana', 'Sui', 'Aptos', 'Near', 'Algorand', 'Stellar', 'Ripple', 'Ronin', 'Monad', 'Hyperliquid L1', 'Sei', 'Flow', 'Peaq', 'MegaETH', 'XION', 'Aleo', 'Proton', 'Qubic', 'Noble', 'Stable', 'Bittensor'];
  var G005 = ['Base', 'Arbitrum', 'Optimism', 'Unichain', 'Ink', 'Linea', 'Scroll', 'zkSync Era', 'Polygon zkEVM', 'Mode', 'Blast', 'World Chain', 'Zircuit', 'Taiko', 'Metis', 'BOB', 'Mantle', 'Morph', 'RISE', 'Soneium', 'Fraxtal', 'Bnb', 'Polygon', 'Celo', 'Plasma', 'Robinhood Chain', 'Berachain', 'Sonic', 'Plume Mainnet', 'Plume', 'Flare', 'Katana', 'Arc', 'Hemi', 'TAC', 'Starknet', 'CORE', 'Pharos', 'Tempo', 'Citrea', 'Etherlink', 'Fluent', 'X Layer', 'Sophon', 'RSK', 'Telos', 'ZetaChain', 'Saga', 'Bittensor EVM', 'Filecoin', 'ApeChain', 'zkLink', 'Evmos', 'ThunderCore', 'Astar', 'Moonbeam', 'Klaytn', 'Canton', 'Strato', 'Manta', 'Mezo', 'Reya Network', 'HeLa', 'Corn', 'Nibiru', 'ZIGChain', 'Stacks', 'Hibachi', 'BSquared', 'XRPL EVM', 'Rayls', 'Swellchain', 'Provenance', 'Babylon Genesis', 'Goat', 'Bifrost Network', 'Elysium Kinetiq', 'Pulse', 'BOT Chain', 'MetalL2', 'Lisk', 'Story', 'Litecoin', 'Doge', 'Zcash'];
  var GAS = {Ethereum: 5, Bitcoin: 2, Binance: 0.2, Avalanche: 0.3, Cardano: 0.2, Tron: 0.5, Cronos: 0.1, Fantom: 0.1, Kava: 0.1};
  G001.forEach(function (c) { GAS[c] = 0.01; });
  G005.forEach(function (c) { GAS[c] = 0.05; });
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
  function moneyCents(n) {
    var sign = n < 0 ? '-' : '';
    var rounded = Math.round(Math.abs(n) * 100) / 100;
    var whole = Math.floor(rounded).toLocaleString('en-US');
    var cents = Math.round((rounded - Math.floor(rounded)) * 100).toString();
    while (cents.length < 2) cents = '0' + cents;
    return sign + '$' + whole + '.' + cents;
  }

  var CORE_ACTION = {
    dexs: 'Swap {h} USDC for the chain’s native asset on {n}, then swap it back half an hour later. Two real trades of about {h} each, {G}. Real swaps count; a single tiny test trade does not.',
    lending: 'Supply {k} USDC to {n} on {c} as collateral, then borrow {h} against it and repay it a week later. Keep the health factor above 2 the whole time. {G}.',
    yield: 'Deposit {k} USDC into {n}’s highest-TVL vault on {c} and leave it earning {E} Withdrawing after two days is not a farm.',
    'yield aggregator': 'Deposit {k} USDC into {n}’s auto-compounding vault on {c} and let it run {E} One deposit that stays put beats five that churn.',
    rwa: 'Buy {k} of {n}’s tokenized real-world asset position on {c} and hold it {E} Read what backs the token before you buy.',
    'risk curators': 'Deposit {k} USDC into {n}’s largest curated vault on {c} and leave it {E} Check which curator runs the vault first.',
    'onchain capital allocator': 'Allocate {k} USDC to {n}’s flagship strategy on {c} and keep the allocation {E}',
    derivatives: 'Open a {k} notional position at 3x leverage on {n} on {c}, hold it open for at least 10 minutes with a stop-loss set, then close it. {G}. Low leverage: a liquidation ends the farm.',
    cdp: 'Lock {k} of collateral in {n} on {c} and mint {h} of its stablecoin against it, then repay the mint a week later. {G}. Keep the collateral ratio well above the minimum.',
    'basis trading': 'Open a delta-neutral basis position of {k} on {n} on {c} — long spot, short the perp — and hold it for a week. {G}. The point is the funding, not the direction.',
    chain: 'Bridge {k} USDC to {c} through its official bridge and use it in the chain’s flagship app: one swap and one supply, {G}. Activity on the chain itself is what counts.',
    'staking pool': 'Stake {k} of the native asset in {n}’s staking pool on {c} and leave it staked {E}',
    'liquidity manager': 'Deposit {k} USDC into {n}’s managed concentrated-liquidity position on {c} and leave it {E} Let the manager rebalance; do not pull it after a week.',
    'leveraged farming': 'Open a {k} leveraged farming position at 2x on {n} on {c} and hold it for at least two weeks. {G}. Watch the borrow rate daily for the first week.',
    restaking: 'Restake {k} of liquid-staked assets into {n}’s restaking pool on {c} and leave it {E}',
    'anchor btc': 'Deposit {k} of a BTC-pegged asset into {n}’s anchor vault on {c} and hold the position {E}',
    'decentralized btc': 'Mint {k} of {n}’s BTC-pegged asset on {c} with collateral and hold it {E}',
    cedefi: 'Deposit {k} USDC into {n}’s CeDeFi vault on {c} and leave it {E} Note the custodian arrangement before you deposit.',
    'dual-token stablecoin': 'Mint {k} of {n}’s stablecoin on {c} with {k} of collateral and hold the mint for at least two weeks. {G}.',
    'uncollateralized lending': 'Supply {k} USDC to {n}’s credit pool on {c} and leave it {E} This is unsecured credit: size it like money you can lose.',
    'interest rate derivatives': 'Open a {k} fixed-rate position on {n} on {c} for a 30-day term. {G}. A fixed term that runs to maturity reads as real usage.',
    insurance: 'Buy {k} of cover on {n} on {c} for a 30-day period. {G}. Cover that is never claimed still counts as activity.',
    farm: 'Stake {k} of LP tokens in {n}’s farm on {c} and leave them staked {E} Claim rewards weekly instead of daily.',
    payments: 'Send {k} in three separate payments through {n} on {c} over two weeks, to three different recipients. 15 minutes in total, roughly {g} in gas per payment. Real payments, not self-transfers.',
    'governance incentives': 'Lock {k} in {n} on {c} and vote on two live proposals over the next month. {G}. Votes on real proposals count; locking alone does not.',
    'crypto card issuer': 'Order {n}’s card, fund it with {k} USDC on {c}, and spend {h} on real purchases over two weeks. 15 minutes to set up, roughly {g} in gas. Card spending is the activity.',
    'prediction market': 'Place {k} across three different markets on {n} on {c} over two weeks, on outcomes you have a view on. {G}. Spread the bets; one market is not a pattern.',
    'stablecoin wrapper': 'Wrap {k} of stablecoin into {n}’s wrapped version on {c} and hold it {E}',
    indexes: 'Buy {k} of {n}’s index token on {c} and hold it {E} An index held for a month is a position, not a flip.',
    'collateral markets': 'Supply {k} of collateral to {n}’s market on {c} and keep the position open {E}'
  };
  var GENERIC_ACTION = 'Use {n}’s main feature on {c} with {k} — one real transaction, {G}. Do the thing the protocol exists for, not a token transfer in and out.';

  // {G} = '15 minutes, roughly <gas> in gas'; {D} = 'for at least 30 days'; {E} = '{D}. {G}.'.
  // Factored from the 30 action templates; the rendered steps are identical.
  function fill(template, name, chain, deposit, gas) {
    var half = Math.round(deposit / 2);
    return template.split('{n}').join(name).split('{c}').join(chain)
      .split('{k}').join(money(deposit)).split('{h}').join(money(half)).split('{g}').join(gas)
      .split('{E}').join('{D}. {G}.').split('{G}').join('15 minutes, roughly ' + gas + ' in gas').split('{D}').join('for at least 30 days');
  }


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
    var gasText = '$' + gas.toFixed(2);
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
    var asset = input.chain === 'Bitcoin' ? 'BTC' : 'USDC';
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
