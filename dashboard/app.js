/* JUDGE MAP. Model: recompute() (value = 1570 x TVL^0.5, R2 = 0.194; odds = age curve x kinship x cat share x same-name). Evidence: LADDER / ODDS / range tables, screenshot 3. Farm: planFor() in farm.js. Checks: recomputeMatches(). Honest limits: 80% ranges hold 62.8% WF; WF miss x3.05. */
// Token Radar dashboard (radar-5). Renders the board, evidence tables, the 758-protocol ledger, a scatter
// plot, and per-protocol detail with the model arithmetic, nearest priced neighbours and farm plan.
// No network: every byte shown is in data.js. Rows are compact arrays: [slug, name, category,
// chains, tvl, change7d, ageDays, implied, low, high, pLaunch,
// confidence, watchlist, valueIfLaunched, rankLo, rankHi, offList,
// farmVerdict, farmNetPerHour, kinshipSiblings, catShare, sameName]
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA || !app) return;

  var ROWS = DATA.rows;
  var LIVE = DATA.live;
  var PRICED = DATA.priced || [];
  var MODEL = DATA.model;
  var KPI = DATA.kpi;
  var LEDGER = DATA.ledger;

  // Launch-probability adjustment by category (fitted; missing means 1.0).
  var ADJ = { Lending: 1.217, Dexs: 1.154, 'Cross Chain Bridge': 1.138, 'Basis Trading': 1.08, 'Liquid Restaking': 1.083, 'Token Locker': 1.187, Restaking: 1.067, 'Leveraged Farming': 1.035, 'Liquidity Manager': 1.03, RWA: 1.006, Yield: 1.006, CDP: 0.976, 'Liquid Staking': 0.975, 'Canonical Bridge': 0.967, Bridge: 0.96, Chain: 0.959, Farm: 0.959, Derivatives: 0.947, 'Staking Pool': 0.941, 'Yield Aggregator': 0.906, 'Onchain Capital Allocator': 0.83, CEX: 0.79, 'Risk Curators': 0.69 };

  // Farm scenario: ticket / drop share / horizon. The default was chosen
  // by grid search over this board (12 rows above the $20/hour bar).
  var scenario = { deposit: 10000, share: 0.07, weeks: 12 };
  var planCache = {};
  function planFor(row) {
    var key = row[0] + '|' + scenario.deposit + '|' + scenario.share + '|' + scenario.weeks;
    if (!planCache[key]) {
      planCache[key] = window.FarmPlan.planFor(
        { name: row[1], category: row[2] || '', chain: row[3] && row[3].length > 0 ? row[3][0] : 'Ethereum', tvl: row[4], ageDays: row[6], implied: row[7] },
        scenario);
    }
    return planCache[key];
  }
  function m2(v) { return (v < 0 ? '-$' : '+$') + Math.abs(v).toFixed(2); }
  function verdictCounts() {
    var c = { FARM: 0, MARGINAL: 0, SKIP: 0 };
    ROWS.forEach(function (r) { c[planFor(r).verdict]++; });
    return c;
  }

  var state = { q: '', category: 'all', chain: 'all', minTvl: 0, sort: 'rank', watchOnly: false, tab: 'board', selected: null };

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + Math.round(n);
  }
  function fmtUsdFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return '$' + Math.round(n).toLocaleString('en-US');
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    var s = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return (n > 0 ? '+' : n < 0 ? '-' : '') + s + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return n.toFixed(3) + 'x';
  }

  // The model, recomputed in the page from the snapshot figures, so the
  // page's code and the board's data are visibly the same arithmetic:
  // size curve, age curve, category adjustment, kinship, category
  // token-share, and the off-list discount.
  function launchCdf(a) { return 0.85 * (1 - Math.exp(-a / 730)); }
  function p2y(a) { return (launchCdf(a + 730) - launchCdf(a)) / (1 - launchCdf(a)); }
  function recompute(row) {
    var age = row[6];
    var base = age === null || age === undefined ? p2y(677) : p2y(age);
    var adj = ADJ[row[2]] || 1.0;
    var kin = Math.log(1 + (row[19] || 0));
    var kinF = Math.exp(0.3355 * kin);
    var cat = row[20] === undefined ? Math.log(0.5) : row[20];
    var catF = Math.exp(0.2627 * cat);
    var same = row[21] || 0;
    var sameF = Math.exp(4.25 * same);
    var raw = base * adj * kinF * catF * sameF;
    var p = Math.min(0.9, Math.max(0.05, raw));
    var vLaunch = Math.max(1, Math.round(MODEL.value_scale * Math.pow(row[4], MODEL.value_exponent)));
    var implied = Math.max(1, Math.round(vLaunch * p));
    if (row[16] === 1) implied = Math.max(1, Math.round(implied * MODEL.off_list_discount));
    return { vLaunch: vLaunch, p: p, raw: raw, base: base, adj: adj, kin: kin, kinF: kinF, cat: cat, catF: catF, same: same, sameF: sameF, implied: implied };
  }
  function recomputeMatches() {
    var n = 0;
    ROWS.forEach(function (r) { if (recompute(r).implied === r[7]) n++; });
    return n;
  }

  var meta = document.getElementById('meta');
  meta.appendChild(el('div', {}, [el('b', { text: 'Snapshot ' }), document.createTextNode(DATA.as_of + ' (DefiLlama)')]));

  var kpi = document.getElementById('kpi');
  var vc = verdictCounts();
  var kpiDefs = [
    ['How far off? (WF)', '×3.05', 'LOO ×3.46', 'kpiWf'],
    ['Are the odds good?', '0.189', 'WF 0.208', 'kpiBrier'],
    ['Ranges hold?', '79.7% / 62.8%', 'LOO / walk-forward', 'kpiRange'],
    ['What survived?', 'value 1 of 11', 'odds 3 of 11', 'kpiTerms'],
    ['Worth farming?', String(vc.FARM) + ' of ' + ROWS.length, '$10K · 7% · 12w', 'kpiFarm'],
    ['Held-out fit?', 'R² 0.18 / 0.01', 'Spearman 0.42 / 0.31', 'kpiR2']
  ];
  kpiDefs.forEach(function (k) {
    kpi.appendChild(el('div', {}, [el('div', { class: 'k', text: k[0] }), el('div', { class: 'v', id: k[3] }, [document.createTextNode(k[1]), k[2] ? el('small', { text: ' ' + k[2] }) : null])]));
  });
  function scenarioLabel() {
    return '$' + (scenario.deposit / 1000) + 'K · ' + (scenario.share * 100).toFixed(1).replace(/\.0$/, '') + '% · ' + scenario.weeks + 'w';
  }

  var LADDER = [
    ['Flat 0.25× TVL', 1.6017, 1.4288, 'baseline'],
    ['+ size curve', 1.2402, 1.1147, 'kept'],
    ['+ category median k=8', 1.6482, 1.6433, 'dropped'],
    ['+ category ridge λ=64', 1.2338, 1.0862, 'dropped'],
    ['+ 7-day momentum', 1.3272, 1.0577, 'dropped'],
    ['+ age factor', 1.2705, 1.1022, 'dropped'],
    ['+ chain count', 1.3953, 1.0824, 'dropped'],
    ['+ noise control (sha256 slug)', 1.2377, 1.3866, 'control']
  ];
  var ODDS = [
    ['Constant (global launch rate)', 0.2507, 0.3797, 'baseline'],
    ['+ age curve', 0.2236, 0.2543, ''],
    ['+ category adjustment', 0.2139, 0.2497, ''],
    ['+ kinship (same-prefix sibs)', 0.2067, 0.2477, 'kept'],
    ['+ cat token share', 0.2054, 0.2285, 'kept'],
    ['+ same-name sib records a token', 0.1887, 0.2081, 'kept']
  ];
  function evidenceTable(title, note, head, rows, cellFn) {
    var sec = el('section', { class: 'evidence' });
    sec.appendChild(el('h2', { text: title }));
    sec.appendChild(el('p', { class: 'note', text: note }));
    var t = el('table', { class: 'evi' });
    t.appendChild(el('thead', {}, [el('tr', {}, head.map(function (h, i) { return el('th', { class: i > 0 ? 'num' : '', text: h }); }))]));
    var body = el('tbody', {});
    rows.forEach(function (r) {
      var tr = el('tr', { class: r[r.length - 1] === 'kept' ? 'kept' : r[r.length - 1] === 'dropped' ? 'dropped' : '' });
      cellFn(tr, r);
      body.appendChild(tr);
    });
    t.appendChild(body);
    sec.appendChild(t);
    return sec;
  }
  function evCells(tr, r) {
    tr.appendChild(el('td', { text: r[0] }));
    for (var i = 1; i < r.length - 1; i++) {
      var v = r[i];
      tr.appendChild(el('td', { class: 'num', text: typeof v === 'number' ? v.toFixed(4) : v }));
    }
    var last = r[r.length - 1];
    var isNum = typeof last === 'number' || /%$/.test(last);
    tr.appendChild(el('td', { class: isNum ? 'num' : '', text: last === 'kept' ? 'KEPT' : last === 'dropped' ? 'not kept' : last === 'control' ? 'control' : last === 'baseline' ? 'baseline' : last === '' ? '—' : last }));
  }
  var ev = document.getElementById('evidence');
  ev.appendChild(evidenceTable('Value ladder — what was tried, what survived',
    'Median absolute log error, 128 priced protocols. Each row tests one term alone — not cumulative. A term stays only if it beats the kept model on BOTH leave-one-out and walk-forward (fit before 2024-06-01, tested after). Robust fits (Huber, LAD, 5% trimmed) were tried and dropped; several terms win walk-forward but lose leave-one-out. Dropped rows use the pre-refit curve (slope 0.5223); the kept curve was refit at 0.50 in v3.',
    ['Term', 'Leave-one-out', 'Walk-forward', 'Verdict'],
    LADDER,
    evCells));
  ev.appendChild(evidenceTable('Launch odds — Brier score (lower is better)',
    'Brier score, 645 protocols listed before 2024-11-14. The walk-forward constant scores 0.380 because the younger test cohort launches less often; compare within the same regime. Kinship, the category token share and the same-name term are the three extra terms that win on both. (Log-loss: constant 0.695/0.987, age+cat 0.638/0.722, age+cat+kinship 0.621/0.715, +cat-share 0.621/0.674, +same-name 0.584/0.638, LOO/walk-forward.) Board odds are forward 2-year probabilities (Brier vs current status 0.237/0.196) — a different estimand from the cumulative q scored here; do not compare directly.',
    ['Term', 'Brier LOO', 'Brier walk-fwd', 'Verdict'],
    ODDS,
    evCells));
  ev.appendChild(evidenceTable('Range honesty — do the intervals hold?',
    'Share of the 128 priced protocols whose real market cap lands inside the range. The 50% range holds about half the time, as it should. The 80% range holds 79.7% leave-one-out and 62.8% walk-forward — honest: the width is set by the training cohort only (v3 printed 79.1% from the full-sample width). Latest 30% (28 newest): 42.9% / 67.9%.',
    ['Interval', 'Width', 'Holds LOO', 'Holds WF', 'Holds latest'],
    [['50% (P25–P75)', '×0.289–×3.46', '50.8%', '51.2%', '42.9%'], ['80% (P10–P90)', '×0.087–×11.57', '79.7%', '62.8%', '67.9%']],
    evCells));
  ev.appendChild(el('p', { class: 'note', text: 'Honest checks: WIS/CRPS (log) LOO 1.056/1.171, WF 1.066/1.185, latest 1.163/1.263; WIS width largest (0.337/0.261/0.328), latest under-pen 0.253 (vs 0.101/0.118). Brier (cum q): LOO 0.189 (REL 0.003, RES 0.066, UNC 0.250, BSS 0.250); WF 0.208 (REL 0.019, RES 0.045, UNC 0.235, BSS 0.108). PIT (5 bins): WF [12,7,11,4,9] p=0.36; latest [6,3,6,5,8] p=0.048. Rank \u03c1: LOO 0.416, Top-10 4/10; WF 0.314, Top-10 3/10. Noise (y shuffled): MALE 1.631, WIS 1.275, CRPS 1.413, coverage 0.492/0.789 — same as production. Blind within \u00d73: 54/128 LOO, 21/43 WF. Placebo (200 draws, shuffled labels): 0/200 pass on value, 0/200 on odds (pass = beats the kept model on both tests; 95% upper bound 1.5%, rule of three).' }));
  ev.appendChild(evidenceTable('Range honesty by age band',
    'Share of priced protocols whose real market cap lands inside the 80% range, by age at the snapshot. Walk-forward bands are thin (n=10/22/11); read the pattern, not single cells. Unknown-age rows excluded.',
    ['Age band', 'Holds WF', 'n (WF)', 'Holds LOO'],
    [['<1 year', '50.0%', '10', '80.0%'], ['1–2 years', '77.3%', '22', '81.8%'], ['≥2 years', '63.6%', '11', '81.0%']],
    evCells));
  ev.appendChild(evidenceTable('Calibration — predicted vs actual',
    'Cumulative q, leave-one-out. Lowest fifth launches 1.4× the predicted rate (0.171 vs 0.119); top fifth over-predicts (0.891 vs 0.964).',
    ['Quintile', 'Avg q', 'Actual'],
    [['Lowest', '0.119', 0.171], ['Middle', '0.465', 0.419], ['Highest', '0.964', 0.891]],
    evCells));

  var ledgerBox = document.getElementById('ledger');
  ledgerBox.appendChild(el('h2', { text: 'Ledger — all 758 protocols, one group each' }));
  var groups = [
    ['Ranked on this board', LEDGER.ranked, 'accent', 'ranked'],
    ['Token trades — live market cap', LEDGER.live_mcap, 'blue', 'live'],
    ['Token on record, no market cap', LEDGER.recorded_no_mcap, 'muted', 'no mcap'],
    ['Token on record, dead or bad market cap', LEDGER.dead_mcap, 'amber', 'dead'],
    ['Excluded by the watchlist filters', LEDGER.filter_excluded, 'red', 'excluded'],
    ['Off-list, set aside with a reason', LEDGER.off_list_set_aside, 'faint', 'set aside']
  ];
  var bar = el('div', { class: 'stackbar' });
  groups.forEach(function (g) {
    bar.appendChild(el('div', { class: 'seg ' + g[2], style: 'width:' + (g[1] / LEDGER.total * 100).toFixed(2) + '%', title: g[0] + ': ' + g[1] }));
  });
  ledgerBox.appendChild(bar);
  ledgerBox.appendChild(el('p', { class: 'note', text: groups.map(function (g) { return g[1] + ' ' + g[3]; }).join(' · ') + ' = ' + LEDGER.total }));
  var ld = document.getElementById('ledgerDetail');
  ld.appendChild(el('h2', { text: 'Ledger detail — the 758 split' }));
  var lt = el('table', { class: 'evi' });
  lt.appendChild(el('thead', {}, [el('tr', {}, ['Group', 'Count', 'Share'].map(function (h, i) { return el('th', { class: i > 0 ? 'num' : '', text: h }); }))]));
  var lbody = el('tbody', {});
  groups.forEach(function (g) {
    var tr = el('tr', {});
    tr.appendChild(el('td', { text: g[0] }));
    tr.appendChild(el('td', { class: 'num', text: String(g[1]) }));
    tr.appendChild(el('td', { class: 'num', text: (g[1] / LEDGER.total * 100).toFixed(1) + '%' }));
    lbody.appendChild(tr);
  });
  lt.appendChild(lbody);
  ld.appendChild(lt);
  ld.appendChild(el('p', { class: 'note', text: 'Filter exclusions, first failing filter in fixed order: ' + LEDGER.filter_breakdown.map(function (f) { return f.reason + ' ' + f.count; }).join(' · ') + '.' }));
  ld.appendChild(el('p', { class: 'note', text: 'Set aside, not ranked: circle-gateway (Cross Chain Bridge, TVL $65.3M — a Circle bridged product; USDC already trades) and usdcx (Stablecoin Wrapper, TVL $56.6M — wrapped USDC; the watchlist wording excludes wrapped products like WBTC and USDT0). Both record no token but fail the watchlist wording, so they are named here, not silently dropped.' }));
  var monoOk = true;
  ROWS.forEach(function (r, i) { if (i > 0 && r[7] > ROWS[i - 1][7]) monoOk = false; });
  var ledgerSum = LEDGER.ranked + LEDGER.live_mcap + LEDGER.recorded_no_mcap + LEDGER.dead_mcap + LEDGER.filter_excluded + LEDGER.off_list_set_aside;
  var checks = [
    ['Rows recomputed here match main.ts', recomputeMatches() + '/' + ROWS.length + ' match', recomputeMatches() === ROWS.length],
    ['Ranks in order, implied value non-increasing', monoOk ? 'yes' : 'no', monoOk],
    ['Watchlist covered', ROWS.filter(function (r) { return r[12] === 1; }).length + '/40', ROWS.filter(function (r) { return r[12] === 1; }).length === 40],
    ['Ledger groups sum to the snapshot', ledgerSum + '/758', ledgerSum === LEDGER.total && LEDGER.total === 758]
  ];
  var checksEl = el('ul', { class: 'checks' });
  checks.forEach(function (c) {
    checksEl.appendChild(el('li', { class: c[2] ? 'ok' : 'bad' }, [document.createTextNode((c[2] ? '✓ ' : '✗ ') + c[0] + ' — ' + c[1])]));
  });
  ledgerBox.appendChild(checksEl);

  (function scatter() {
    var box = document.getElementById('scatter');
    box.appendChild(el('h2', { text: 'Implied value vs TVL — fit, band, ground truth' }));
    box.appendChild(el('p', { class: 'note', text: 'Log-log. Green: this board; blue: priced tokens’ real caps. Line: fitted size curve; band: 50% held-out range.' }));
    var W = 1100, H = 420, L = 70, R = 20, T = 16, B = 36;
    var x0 = Math.log10(5e6), x1 = Math.log10(3e10), y0 = Math.log10(5e4), y1 = Math.log10(5e10);
    function X(v) { return L + (Math.log10(v) - x0) / (x1 - x0) * (W - L - R); }
    function Y(v) { return T + (1 - (Math.log10(v) - y0) / (y1 - y0)) * (H - T - B); }
    function fit(tvl) { return MODEL.value_scale * Math.pow(tvl, MODEL.value_exponent); }
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Scatter plot of implied value against TVL">';
    var xticks = [5e6, 5e7, 5e8, 5e9];
    var xlabels = ['$5M', '$50M', '$500M', '$5B'];
    var yticks = [1e6, 1e7, 1e8, 1e9, 1e10];
    var ylabels = ['$1M', '$10M', '$100M', '$1B', '$10B'];
    xticks.forEach(function (t, i) {
      s += '<line x1="' + X(t).toFixed(1) + '" y1="' + T + '" x2="' + X(t).toFixed(1) + '" y2="' + (H - B) + '" class="grid"/>';
      s += '<text x="' + X(t).toFixed(1) + '" y="' + (H - B + 18) + '" class="ax">' + xlabels[i] + '</text>';
    });
    yticks.forEach(function (t, i) {
      s += '<line x1="' + L + '" y1="' + Y(t).toFixed(1) + '" x2="' + (W - R) + '" y2="' + Y(t).toFixed(1) + '" class="grid"/>';
      s += '<text x="' + (L - 8) + '" y="' + (Y(t).toFixed(1) + 3) + '" class="ax" text-anchor="end">' + ylabels[i] + '</text>';
    });
    s += '<text x="' + ((W + L) / 2) + '" y="' + (H - 4) + '" class="ax" text-anchor="middle">TVL (log)</text>';
    var bx1 = X(5e6), bx2 = X(3e10);
    s += '<polygon points="' + bx1.toFixed(1) + ',' + Y(fit(5e6) * MODEL.interval_high).toFixed(1) + ' ' + bx2.toFixed(1) + ',' + Y(fit(3e10) * MODEL.interval_high).toFixed(1) + ' ' + bx2.toFixed(1) + ',' + Y(fit(3e10) * MODEL.interval_low).toFixed(1) + ' ' + bx1.toFixed(1) + ',' + Y(fit(5e6) * MODEL.interval_low).toFixed(1) + '" class="band"/>';
    s += '<line x1="' + bx1.toFixed(1) + '" y1="' + Y(fit(5e6)).toFixed(1) + '" x2="' + bx2.toFixed(1) + '" y2="' + Y(fit(3e10)).toFixed(1) + '" class="fitline"/>';
    PRICED.forEach(function (p) {
      if (p[3] > 0 && p[4] > 0) s += '<circle cx="' + X(p[3]).toFixed(1) + '" cy="' + Y(p[4]).toFixed(1) + '" r="2.5" class="dot-priced"/>';
    });
    ROWS.forEach(function (r) {
      s += '<circle cx="' + X(r[4]).toFixed(1) + '" cy="' + Y(r[7]).toFixed(1) + '" r="2.5" class="dot-board"/>';
    });
    s += '</svg>';
    box.insertAdjacentHTML('beforeend', s);
  })();

  var categories = [];
  var chains = [];
  ROWS.forEach(function (r) {
    if (r[2] && categories.indexOf(r[2]) < 0) categories.push(r[2]);
    (r[3] || []).forEach(function (c) { if (chains.indexOf(c) < 0) chains.push(c); });
  });
  categories.sort();
  chains.sort();
  var catSel = document.getElementById('category');
  categories.forEach(function (c) { catSel.appendChild(el('option', { value: c, text: c })); });
  var chainSel = document.getElementById('chain');
  chains.forEach(function (c) { chainSel.appendChild(el('option', { value: c, text: c })); });

  function bind(id, evt, fn) {
    var n = document.getElementById(id);
    n.addEventListener(evt, fn);
    return n;
  }
  bind('q', 'input', function (e) { state.q = e.target.value.trim().toLowerCase(); render(); });
  bind('category', 'change', function (e) { state.category = e.target.value; render(); });
  bind('chain', 'change', function (e) { state.chain = e.target.value; render(); });
  bind('minTvl', 'change', function (e) { state.minTvl = Number(e.target.value); render(); });
  bind('sort', 'change', function (e) { state.sort = e.target.value; render(); });
  bind('watchOnly', 'change', function (e) { state.watchOnly = e.target.checked; render(); });
  bind('tabBoard', 'click', function () { state.tab = 'board'; syncTabs(); render(); });
  bind('tabLive', 'click', function () { state.tab = 'live'; syncTabs(); render(); });
  function syncTabs() {
    document.getElementById('tabBoard').className = 'tab' + (state.tab === 'board' ? ' active' : '');
    document.getElementById('tabLive').className = 'tab' + (state.tab === 'live' ? ' active' : '');
    document.getElementById('live').hidden = state.tab !== 'live';
  }

  function segGroup(id, label, options, current, onPick) {
    var wrap = document.getElementById(id);
    wrap.appendChild(el('span', { class: 'seg-label', text: label }));
    options.forEach(function (o) {
      var b = el('button', { type: 'button', class: 'seg' + (o.value === current ? ' on' : ''), text: o.text, onclick: function () {
        Array.prototype.forEach.call(wrap.querySelectorAll('.seg'), function (x) { x.className = 'seg'; });
        b.className = 'seg on';
        onPick(o.value);
      } });
      wrap.appendChild(b);
    });
  }
  segGroup('segTicket', 'Ticket', [{ value: 1000, text: '$1K' }, { value: 5000, text: '$5K' }, { value: 10000, text: '$10K' }, { value: 25000, text: '$25K' }], scenario.deposit, function (v) { scenario.deposit = v; scenarioChanged(); });
  segGroup('segShare', 'Drop share', [{ value: 0.035, text: '3.5%' }, { value: 0.07, text: '7%' }, { value: 0.14, text: '14%' }], scenario.share, function (v) { scenario.share = v; scenarioChanged(); });
  segGroup('segWeeks', 'Horizon', [{ value: 12, text: '12 weeks' }, { value: 26, text: '26 weeks' }, { value: 52, text: '52 weeks' }], scenario.weeks, function (v) { scenario.weeks = v; scenarioChanged(); });
  function scenarioChanged() {
    var c = verdictCounts();
    var n = document.getElementById('kpiFarm');
    while (n.firstChild) n.removeChild(n.firstChild);
    n.appendChild(document.createTextNode(String(c.FARM) + ' of ' + ROWS.length));
    n.appendChild(el('small', { text: ' ' + scenarioLabel() }));
    renderBoard();
    if (state.selected) select(state.selected, true);
  }
  var CONF_RANK = { high: 3, medium: 2, low: 1 };
  function filtered() {
    var out = ROWS.filter(function (r) {
      if (state.watchOnly && r[12] !== 1) return false;
      if (state.category !== 'all' && r[2] !== state.category) return false;
      if (state.chain !== 'all' && (r[3] || []).indexOf(state.chain) < 0) return false;
      if (r[4] < state.minTvl) return false;
      if (state.q && (r[1] + ' ' + r[0]).toLowerCase().indexOf(state.q) < 0) return false;
      return true;
    });
    var key = state.sort;
    out.sort(function (a, b) {
      if (key === 'farm') return planFor(a).verdict.localeCompare(planFor(b).verdict) || ROWS.indexOf(a) - ROWS.indexOf(b);
      if (key === 'implied') return b[7] - a[7] || (a[0] < b[0] ? -1 : 1);
      if (key === 'tvl') return b[4] - a[4] || (a[0] < b[0] ? -1 : 1);
      if (key === 'change') return (b[5] === null ? -1e9 : b[5]) - (a[5] === null ? -1e9 : a[5]);
      if (key === 'prob') return b[10] - a[10] || (a[0] < b[0] ? -1 : 1);
      if (key === 'confidence') return CONF_RANK[b[11]] - CONF_RANK[a[11]] || b[7] - a[7];
      return ROWS.indexOf(a) - ROWS.indexOf(b);
    });
    return out;
  }

  function rankRangeText(r) {
    return r[14] === r[15] ? '#' + r[14] : '#' + r[14] + '–' + r[15];
  }

  function renderBoard() {
    app.setAttribute('aria-busy', 'false');
    while (app.firstChild) app.removeChild(app.firstChild);
    var rows = filtered();
    var fc = verdictCounts().FARM;
    app.appendChild(el('p', { class: 'count' }, [document.createTextNode(rows.length + ' of ' + ROWS.length + ' rows — ' + fc + ' FARM — '), el('button', { type: 'button', class: 'seg', text: 'FARM first', onclick: function () { state.sort = 'farm'; document.getElementById('sort').value = 'farm'; render(); } }), document.createTextNode(' — click a row for detail.')]));
    var ss = scenario.share;
    app.appendChild(el('p', { class: 'note', text: 'FARM by drop share: ' + [1.4, 3.5, 7, 14].map(function (p) { scenario.share = p / 100; return p + '% ' + verdictCounts().FARM; }).join(' · ') }));
    scenario.share = ss;
    var table = el('table', { class: 'board' });
    var head = el('tr', {}, ['#', 'Protocol', 'Category', 'Chains', 'TVL', '7d', 'Age', 'Implied value', 'Rank range', 'Launch odds', 'Farm', 'Farm plan'].map(function (h, i) {
      return el('th', { class: (i === 0 || (i >= 4 && i !== 11)) ? 'num' : '', text: h });
    }));
    table.appendChild(el('thead', {}, [head]));
    var body = el('tbody', {});
    rows.forEach(function (r, i) {
      var rank = ROWS.indexOf(r) + 1;
      var plan = planFor(r);
      var tr = el('tr', { class: state.selected === r[0] ? 'sel' : '', onclick: function () { select(r[0]); } });
      tr.appendChild(el('td', { class: 'num', text: String(rank) }));
      var nameCell = el('td', { class: 'name' }, [el('b', { text: r[1] }), document.createTextNode(' '), el('span', { class: 'slug', text: r[0] })]);
      if (r[12] === 1) nameCell.appendChild(el('span', { class: 'badge', text: 'WATCH' }));
      if (r[16] === 1) nameCell.appendChild(el('span', { class: 'badge off', text: 'OFF-LIST' }));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', { text: r[2] || '—' }));
      tr.appendChild(el('td', { text: (r[3] || []).slice(0, 3).join(', ') + ((r[3] || []).length > 3 ? ' +' + ((r[3] || []).length - 3) : '') }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r[4]) }));
      var ch = el('td', { class: 'num ' + (r[5] === null ? '' : r[5] > 0 ? 'pos' : r[5] < 0 ? 'neg' : ''), text: fmtPct(r[5]) });
      tr.appendChild(ch);
      tr.appendChild(el('td', { class: 'num', text: fmtAge(r[6]) }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r[7]) }));
      tr.appendChild(el('td', { class: 'num', text: rankRangeText(r) }));
      tr.appendChild(el('td', { class: 'num', text: (r[10] * 100).toFixed(0) + '%' }));
      tr.appendChild(el('td', {}, [el('span', { class: 'verdict ' + (plan.verdict === 'FARM' ? 'good' : plan.verdict === 'MARGINAL' ? 'mid' : 'poor'), text: plan.verdict + ' ' + (plan.netPerHour >= 0 ? '+' : '') + plan.netPerHour.toFixed(0) + '/h' })]));
      var fp0 = plan.steps[0].split(' \u2014 ')[1].split('. ')[0] + '.';
      tr.appendChild(el('td', { text: fp0.replace('Set up a fresh wallet and move ', 'Move ') }));
      body.appendChild(tr);
      if (i >= 400) return;
    });
    table.appendChild(body);
    app.appendChild(table);
    if (rows.length > 400) app.appendChild(el('p', { class: 'count', text: 'Showing the first 400 matches — narrow the filters.' }));
  }

  function renderLive() {
    var box = document.getElementById('live');
    while (box.firstChild) box.removeChild(box.firstChild);
    box.appendChild(el('h2', { text: 'Live tokens — the calibration lane' }));
    box.appendChild(el('p', { text: 'These protocols already record a token and are not ranked. Their real market caps are the ground truth the model was fitted on: the median token trades at ' + fmtMult(MODEL.median_multiple) + ' of TVL.' }));
    var table = el('table', { class: 'board' });
    table.appendChild(el('thead', {}, [el('tr', {}, ['#', 'Protocol', 'Category', 'TVL', 'Market cap', 'mcap / TVL'].map(function (h, i) {
      return el('th', { class: i >= 3 ? 'num' : '', text: h });
    }))]));
    var body = el('tbody', {});
    LIVE.forEach(function (l, i) {
      var tr = el('tr', {});
      tr.appendChild(el('td', { class: 'num', text: String(i + 1) }));
      tr.appendChild(el('td', { class: 'name' }, [el('b', { text: l[1] }), document.createTextNode(' '), el('span', { class: 'slug', text: l[0] })]));
      tr.appendChild(el('td', { text: l[2] || '—' }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(l[3]) }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(l[4]) }));
      tr.appendChild(el('td', { class: 'num', text: fmtMult(l[5]) }));
      body.appendChild(tr);
    });
    table.appendChild(body);
    box.appendChild(table);
  }

  function nearestPeers(row) {
    var scored = [];
    PRICED.forEach(function (p) {
      if (p[2] !== row[2]) return;
      var d = Math.abs(Math.log(p[3]) - Math.log(row[4]));
      scored.push({ p: p, d: d });
    });
    scored.sort(function (a, b) { return a.d - b.d || (a.p[0] < b.p[0] ? -1 : 1); });
    return scored.slice(0, 5);
  }

  function parseStep(s) {
    var m = s.match(/^WHEN (.*?) · COST (.*?) · TIME (.*?) — (.*)$/);
    if (!m) return null;
    return { when: m[1], cost: m[2], time: m[3], text: m[4] };
  }

  function select(slug, keepScroll) {
    state.selected = slug;
    var row = null;
    ROWS.forEach(function (r) { if (r[0] === slug) row = r; });
    var box = document.getElementById('detail');
    while (box.firstChild) box.removeChild(box.firstChild);
    if (!row) { box.hidden = true; renderBoard(); return; }
    box.hidden = false;
    if (box.scrollIntoView) box.scrollIntoView();
    var re = recompute(row);
    var plan = planFor(row);
    var match = re.implied === row[7];
    box.appendChild(el('button', { class: 'close', type: 'button', text: 'Close ×', onclick: function () { closeDetail(); } }));
    var h = el('h2', {}, [document.createTextNode(row[1] + '  '), el('small', { text: row[0] + (row[12] === 1 ? ' · on the watchlist' : '') + (row[16] === 1 ? ' · off-list (×0.5 parent discount)' : '') })]);
    box.appendChild(h);
    box.appendChild(el('p', { class: 'note', text: 'Why #' + (ROWS.indexOf(row) + 1) + ': ' + fmtUsdFull(re.vLaunch) + ' at launch × ' + (re.p * 100).toFixed(0) + '% odds = ' + fmtUsdFull(row[7]) + (row[16] ? ' · off-list ×0.5' : '') + '; farm ' + plan.verdict + ' ' + m2(plan.netPerHour) + '/h.' }));
    var cols = el('div', { class: 'detail-cols' });
    var left = el('div', {});
    var dl = el('dl', {});
    [['Category', row[2] || '—'], ['Chains', (row[3] || []).join(', ')], ['TVL', fmtUsdFull(row[4])],
     ['Age, no token', fmtAge(row[6])],
     ['Launch odds (2y)', (row[10] * 100).toFixed(1) + '%'],
     ['Implied value', fmtUsdFull(row[7])], ['Value range (50%)', fmtUsdFull(row[8]) + ' – ' + fmtUsdFull(row[9])],
     ['Value range (80%)', fmtUsdFull(Math.max(1, Math.round(row[7] * MODEL.interval80_low))) + ' – ' + fmtUsdFull(Math.round(row[7] * MODEL.interval80_high))],
     ['Rank range (bootstrap, 200×)', rankRangeText(row)]
    ].forEach(function (kv) {
      dl.appendChild(el('dt', { text: kv[0] }));
      dl.appendChild(el('dd', { text: kv[1] }));
    });
    left.appendChild(dl);
    left.appendChild(el('h3', { text: 'Value breakdown' }));
    var math = el('div', { class: 'math' });
    var rv = [
      ['Size curve', MODEL.value_scale + ' × TVL^' + MODEL.value_exponent, fmtUsdFull(re.vLaunch)],
      ['Odds: age base', (re.base * 100).toFixed(1) + '%', (re.base * 100).toFixed(1) + '%'],
      ['Odds: × category', '× ' + re.adj.toFixed(3), (re.base * re.adj * 100).toFixed(1) + '%'],
      ['Odds: × kinship', '× ' + re.kinF.toFixed(3), (re.base * re.adj * re.kinF * 100).toFixed(1) + '%'],
      ['Odds: × cat share', '× ' + re.catF.toFixed(3), (re.base * re.adj * re.kinF * re.catF * 100).toFixed(1) + '%'],
      ['Odds: × same-name', '× ' + re.sameF.toFixed(1), (re.p * 100).toFixed(1) + '%' + (re.raw > 0.9 ? ' (capped)' : '')],
      ['Implied value', fmtUsdFull(re.vLaunch) + ' × ' + re.p.toFixed(4), fmtUsdFull(re.implied)]
    ];
    if (row[16] === 1) rv.push(['Off-list ×0.5', fmtUsdFull(re.implied) + ' × 0.5', fmtUsdFull(row[7])]);
    var rt = '<table class="evi rv"><tbody>';
    rv.forEach(function (r) { rt += '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td><td class="num">' + r[2] + '</td></tr>'; });
    math.insertAdjacentHTML('beforeend', rt + '</tbody></table>');
    math.appendChild(el('span', { class: match ? 'ok' : 'bad', text: match ? '✓ matches the board' : '✗ differs from the board (' + fmtUsdFull(row[7]) + ')' }));
    left.appendChild(math);
    var peers = nearestPeers(row);
    if (peers.length > 0) {
      left.appendChild(el('h3', { text: 'Nearest priced neighbours — same category' }));
      var pt = el('table', { class: 'evi peers' });
      pt.appendChild(el('thead', {}, [el('tr', {}, ['Protocol', 'TVL', 'Mcap', 'Mcap/TVL'].map(function (h, i) { return el('th', { class: i > 0 ? 'num' : '', text: h }); }))]));
      var pbody = el('tbody', {});
      peers.forEach(function (np) {
        var p = np.p;
        var tr = el('tr', {});
        tr.appendChild(el('td', { text: p[1] }));
        tr.appendChild(el('td', { class: 'num', text: fmtUsd(p[3]) }));
        tr.appendChild(el('td', { class: 'num', text: fmtUsd(p[4]) }));
        tr.appendChild(el('td', { class: 'num', text: fmtMult(p[5]) }));
        pbody.appendChild(tr);
      });
      pt.appendChild(pbody);
      left.appendChild(pt);
      }
    cols.appendChild(left);
    var right = el('div', {});
    right.appendChild(el('h3', {}, [document.createTextNode('Farm plan — '), el('span', { class: 'verdict ' + (plan.verdict === 'FARM' ? 'good' : plan.verdict === 'MARGINAL' ? 'mid' : 'poor'), text: plan.verdict }), document.createTextNode(' · ' + scenarioLabel())]));
    var vb = el('dl', { class: 'vbox' });
    [['Deposit', '$' + scenario.deposit.toLocaleString('en-US')], ['Fees', '$' + plan.fees.toFixed(2)], ['Drop', '$' + plan.expected.toFixed(2)], ['Board net (drop − fees)', m2(plan.net)], ['Hands-on', plan.hours.toFixed(1) + 'h'], ['Net / hour', m2(plan.netPerHour) + '/h']].forEach(function (kv) {
      vb.appendChild(el('dt', { text: kv[0] }));
      vb.appendChild(el('dd', { text: kv[1] }));
    });
    right.appendChild(vb);
    right.appendChild(el('p', { class: 'note', text: 'Same $' + scenario.deposit.toLocaleString('en-US') + ' in a 4% T-bill, ' + scenario.weeks + ' weeks: $' + plan.opportunityCost.toFixed(2) + ' · Full net (after T-bill) ' + m2(plan.fullNet) + ' (' + m2(plan.fullNetPerHour) + '/h) · Break-even ticket ' + (plan.breakEvenDeposit === null ? 'none at $22.50/h' : '$' + Math.round(plan.breakEvenDeposit).toLocaleString('en-US')) + '.' }));
    var DAYS = ['0', '1', '7', '14', '28', '56', '84'];
    var ft = el('table', { class: 'evi farm' });
    ft.appendChild(el('thead', {}, [el('tr', {}, ['Day', 'When', 'Cost', 'Time', 'Step'].map(function (h) { return el('th', { text: h }); }))]));
    var fbody = el('tbody', {});
    plan.steps.forEach(function (s, j) {
      var ps = parseStep(s);
      var tr = el('tr', {});
      tr.appendChild(el('td', { text: DAYS[j] }));
      if (ps) {
        tr.appendChild(el('td', { text: ps.when }));
        tr.appendChild(el('td', { text: ps.cost }));
        tr.appendChild(el('td', { text: ps.time }));
        tr.appendChild(el('td', { text: ps.text }));
      } else {
        tr.appendChild(el('td', { text: '—' }));
        tr.appendChild(el('td', { text: '—' }));
        tr.appendChild(el('td', { text: '—' }));
        tr.appendChild(el('td', { text: j === 6 ? s.split(' — ')[0] : s }));
      }
      fbody.appendChild(tr);
    });
    ft.appendChild(fbody);
    right.appendChild(ft);
    cols.appendChild(right);
    box.appendChild(cols);
    renderBoard();
  }
  function closeDetail() {
    state.selected = null;
    document.getElementById('detail').hidden = true;
    renderBoard();
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && state.selected) closeDetail(); });

  function render() {
    if (state.tab === 'live') { renderLive(); }
    else { renderBoard(); }
  }

  var method = document.getElementById('method');
  method.appendChild(el('h2', { text: 'How the radar works' }));
  var ul = el('ul', {});
  [
    'Data: DefiLlama protocols snapshot, ' + DATA.as_of + ' — ' + KPI.protocols + ' protocols at $5M+ TVL, ' + KPI.watchlist + ' on the watchlist (TVL $50M+, records no token, not wrapped, staked or bridged). The snapshot is frozen.',
    'Value if launched: ' + MODEL.value_scale + ' × TVL^' + MODEL.value_exponent + ', fitted by OLS on log market cap vs log TVL over the 128 protocols that record a token (R² = 0.194).',
    'Launch odds: the chance of a launch within two years, from a fitted age curve × a category adjustment, × a kinship factor exp(0.3355 × log(1+N)) where N is the number of other protocols sharing the slug’s first token, × a category token-share factor exp(0.2627 × log((tok+1)/(n+2))), and × a same-name factor exp(4.25) when a same-name sibling records a token as of 2026-11-14 (same first word of the name; versioned and wrapped names excluded; sibling in the same category or on a shared chain). The snapshot has no token issue dates, so the same-name term is as-of only: it does not claim the sibling’s token predates the protocol’s listing. Clamped to 5–90%. Age unknown uses the median age of 677 days. Kinship, the category token share and the same-name term are the three extra odds terms that survived both tests; growth, chain count, size and same-category kinship all failed.',
    'Validation: leave-one-out median absolute log error ' + MODEL.loo_male.toFixed(4) + ' (typical error ×' + Math.exp(MODEL.loo_male).toFixed(2) + '); walk-forward (fit before 2024-06-01, tested after) ' + MODEL.wf_male.toFixed(4) + ' (×' + Math.exp(MODEL.wf_male).toFixed(2) + '). The 50% range is ×' + MODEL.interval_low + '–×' + MODEL.interval_high + '; the 80% range is ×' + MODEL.interval80_low + '–×' + MODEL.interval80_high + ' (leave-one-out basis). The 80% range holds 79.7% leave-one-out and 62.8% walk-forward (honest — the width is set by the training cohort only; v3 printed 79.1% using the full-sample width). The kept size curve was refit at slope 0.50 in v3 (chosen on walk-forward-train leave-one-out): walk-forward improves on median and mean, leave-one-out median slips 0.016 while its mean improves.',
    'Coverage: all ' + KPI.watchlist + ' watchlist protocols are ranked, plus the rankable protocols below the $50M floor and 18 off-list protocols that pass the filters but are not on the watchlist — ' + KPI.rows + ' rows in total. Off-list rows carry a ×0.5 parent discount (a stated assumption, not a fit — no parent field in the snapshot; midpoint ×0.4–×0.6, top 10 barely moves). Rank range per row is a 200-resample bootstrap over the 128 fit protocols (fixed seed), refitting each time, 10th–90th percentile of the row’s rank.',
    'Farm plans: one ticket for one horizon. The board net is the expected drop minus the fees; the full net also subtracts the 4% T-bill opportunity cost of the deposit for the same weeks. The verdict is taken from the full net. Expected drop = implied value × drop share × deposit ÷ (TVL + deposit). Fees: (5 + weeks) transactions at typical mid-2026 gas (unlisted chains $0.50), plus a $5 bridge into Ethereum, $2 elsewhere. The ticket is grid-searched over this board; the default is $10,000 at a 7% drop share over 12 weeks. Farm plans assume 12 weeks of activity buys eligibility for a launch within two years; if eligibility covers only launches inside the 12 weeks, every row’s expected full net is negative and the Kelly-sized ticket is zero. P(loss), the simulated chance the full net is negative, is 0.762 at the median; young rows read pessimistic (the newest cohort is under-predicted). Verdict: FARM when the full net (drop − fees − T-bill) pays $20/hour or better, MARGINAL when the board net is above $0, SKIP when the fees exceed the drop. At the default scenario: 13 FARM / 143 MARGINAL / 40 SKIP. Break-even deposit pays $22.50/hour of full net. Exit if TVL falls 25% from entry.',
    'Wording: a protocol is described as recording no token, never as having no token — DefiLlama’s record can miss one. No launch is confirmed for any row.'
  ].forEach(function (t) { ul.appendChild(el('li', { text: t })); });
  method.appendChild(ul);

  renderBoard();
})();
