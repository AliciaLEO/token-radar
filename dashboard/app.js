// Token Radar dashboard. Reads window.RADAR (written beside dashboard/ by
// main.ts) and renders the ranked board, a filterable table, a per-protocol
// detail drawer with the model's own arithmetic and the protocol's farm plan,
// plus a live-token lane for calibration. No network: every byte it shows is
// in data.js. Rows are compact arrays; the index map:
// [slug, name, category, chains, tvl, change7d, ageDays, implied, low, high,
//  pLaunch, confidence, watchlist, valueIfLaunched]
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('board');
  if (!DATA || !app) return;

  var ROWS = DATA.rows;
  var LIVE = DATA.live;
  var MODEL = DATA.model;
  var KPI = DATA.kpi;

  // Launch-probability adjustment by category (fitted; missing means 1.0).
  var ADJ = { Lending: 1.217, Dexs: 1.154, 'Cross Chain Bridge': 1.138, 'Basis Trading': 1.08, 'Liquid Restaking': 1.083, 'Token Locker': 1.187, Restaking: 1.067, 'Leveraged Farming': 1.035, 'Liquidity Manager': 1.03, RWA: 1.006, Yield: 1.006, CDP: 0.976, 'Liquid Staking': 0.975, 'Canonical Bridge': 0.967, Bridge: 0.96, Chain: 0.959, Farm: 0.959, Derivatives: 0.947, 'Staking Pool': 0.941, 'Yield Aggregator': 0.906, 'Onchain Capital Allocator': 0.83, CEX: 0.79, 'Risk Curators': 0.69 };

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
  // page's code and the board's data are visibly the same arithmetic.
  function launchCdf(a) { return 0.85 * (1 - Math.exp(-a / 730)); }
  function p2y(a) { return (launchCdf(a + 730) - launchCdf(a)) / (1 - launchCdf(a)); }
  function recompute(row) {
    var age = row[6];
    var base = age === null || age === undefined ? p2y(677) : p2y(age);
    var adj = ADJ[row[2]] || 1.0;
    var p = Math.min(0.9, Math.max(0.05, base * adj));
    var vLaunch = Math.max(1, Math.round(MODEL.value_scale * Math.pow(row[4], MODEL.value_exponent)));
    return { vLaunch: vLaunch, p: p, implied: Math.max(1, Math.round(vLaunch * p)) };
  }

  function rowInput(row) {
    return { name: row[1], category: row[2] || '', chain: row[3] && row[3].length > 0 ? row[3][0] : 'Ethereum', tvl: row[4], ageDays: row[6], implied: row[7] };
  }

  // ---- header meta + KPI strip ----
  var meta = document.getElementById('meta');
  meta.appendChild(el('div', {}, [el('b', { text: 'Snapshot ' }), document.createTextNode(DATA.as_of + ' (DefiLlama)')]));
  meta.appendChild(el('div', {}, [el('b', { text: 'Model ' }), document.createTextNode(DATA.version + ' · leave-one-out error ×' + MODEL.loo_male.toFixed(2))]));

  var kpi = document.getElementById('kpi');
  [
    ['Watchlist', String(KPI.watchlist), 'protocols'],
    ['Board rows', String(KPI.rows), 'of ' + KPI.protocols + ' protocols'],
    ['Top implied value', fmtUsd(KPI.top_implied_usd), ''],
    ['Median mcap / TVL', fmtMult(KPI.median_multiple), '128 tokens fitted'],
    ['Median age', fmtAge(KPI.median_age_days), '677d prior when unknown']
  ].forEach(function (k) {
    kpi.appendChild(el('div', {}, [el('div', { class: 'k', text: k[0] }), el('div', { class: 'v' }, [document.createTextNode(k[1]), k[2] ? el('small', { text: ' ' + k[2] }) : null])]));
  });

  // ---- controls ----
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
      if (key === 'implied') return b[7] - a[7] || (a[0] < b[0] ? -1 : 1);
      if (key === 'tvl') return b[4] - a[4] || (a[0] < b[0] ? -1 : 1);
      if (key === 'change') return (b[5] === null ? -1e9 : b[5]) - (a[5] === null ? -1e9 : a[5]);
      if (key === 'prob') return b[10] - a[10] || (a[0] < b[0] ? -1 : 1);
      if (key === 'confidence') return CONF_RANK[b[11]] - CONF_RANK[a[11]] || b[7] - a[7];
      return ROWS.indexOf(a) - ROWS.indexOf(b);
    });
    return out;
  }

  function renderBoard() {
    app.setAttribute('aria-busy', 'false');
    while (app.firstChild) app.removeChild(app.firstChild);
    var rows = filtered();
    app.appendChild(el('p', { class: 'count', text: rows.length + ' of ' + ROWS.length + ' rows — click a row for the detail view and farm plan.' }));
    var table = el('table', { class: 'board' });
    var head = el('tr', {}, ['#', 'Protocol', 'Category', 'Chains', 'TVL', '7d', 'Age', 'Implied value', 'Range', 'Launch odds', 'Confidence'].map(function (h, i) {
      return el('th', { class: (i === 0 || i >= 4) ? 'num' : '', text: h });
    }));
    table.appendChild(el('thead', {}, [head]));
    var body = el('tbody', {});
    rows.forEach(function (r, i) {
      var rank = ROWS.indexOf(r) + 1;
      var tr = el('tr', { class: state.selected === r[0] ? 'sel' : '', onclick: function () { select(r[0]); } });
      tr.appendChild(el('td', { class: 'num', text: String(rank) }));
      var nameCell = el('td', { class: 'name' }, [el('b', { text: r[1] }), document.createTextNode(' '), el('span', { class: 'slug', text: r[0] })]);
      if (r[12] === 1) nameCell.appendChild(el('span', { class: 'badge', text: 'WATCH' }));
      tr.appendChild(nameCell);
      tr.appendChild(el('td', { text: r[2] || '—' }));
      tr.appendChild(el('td', { text: (r[3] || []).slice(0, 3).join(', ') + ((r[3] || []).length > 3 ? ' +' + ((r[3] || []).length - 3) : '') }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r[4]) }));
      var ch = el('td', { class: 'num ' + (r[5] === null ? '' : r[5] > 0 ? 'pos' : r[5] < 0 ? 'neg' : ''), text: fmtPct(r[5]) });
      tr.appendChild(ch);
      tr.appendChild(el('td', { class: 'num', text: fmtAge(r[6]) }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r[7]) }));
      tr.appendChild(el('td', { class: 'num', text: fmtUsd(r[8]) + '–' + fmtUsd(r[9]) }));
      tr.appendChild(el('td', { class: 'num', text: (r[10] * 100).toFixed(0) + '%' }));
      tr.appendChild(el('td', {}, [el('span', { class: 'conf ' + r[11], text: r[11] })]));
      body.appendChild(tr);
      if (i >= 400) return;
    });
    table.appendChild(body);
    app.appendChild(table);
    if (rows.length > 400) app.appendChild(el('p', { class: 'count', text: 'Showing the first 400 matches — narrow the filters to see the rest.' }));
  }

  function renderLive() {
    var box = document.getElementById('live');
    while (box.firstChild) box.removeChild(box.firstChild);
    box.appendChild(el('h2', { text: 'Live tokens — the calibration lane' }));
    box.appendChild(el('p', { text: 'These protocols already record a token, so they are not ranked. Their real market caps are the ground truth the model was fitted on: the median token trades at ' + fmtMult(MODEL.median_multiple) + ' of TVL.' }));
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

  function select(slug) {
    state.selected = slug;
    var row = null;
    ROWS.forEach(function (r) { if (r[0] === slug) row = r; });
    var box = document.getElementById('detail');
    while (box.firstChild) box.removeChild(box.firstChild);
    if (!row) { box.hidden = true; renderBoard(); return; }
    box.hidden = false;
    var re = recompute(row);
    var plan = window.FarmPlan.planFor(rowInput(row));
    var match = re.implied === row[7];
    box.appendChild(el('button', { class: 'close', type: 'button', text: 'Close', onclick: function () { state.selected = null; box.hidden = true; renderBoard(); } }));
    var h = el('h2', {}, [document.createTextNode(row[1] + '  '), el('small', { text: row[0] + (row[12] === 1 ? ' · on the watchlist' : '') })]);
    box.appendChild(h);
    var dl = el('dl', {});
    [['Category', row[2] || '—'], ['Chains', (row[3] || []).join(', ')], ['TVL', fmtUsdFull(row[4])],
     ['7-day change', fmtPct(row[5])], ['Age without a recorded token', fmtAge(row[6])],
     ['Launch odds (2y)', (row[10] * 100).toFixed(1) + '%'], ['Confidence', row[11]],
     ['Implied value', fmtUsdFull(row[7])], ['Value range (50%)', fmtUsdFull(row[8]) + ' – ' + fmtUsdFull(row[9])],
     ['Farm verdict', plan.verdict + ' · net ' + (plan.netPerHour < 0 ? '-' : '') + '$' + Math.abs(plan.netPerHour).toFixed(2) + '/hour']
    ].forEach(function (kv) {
      dl.appendChild(el('dt', { text: kv[0] }));
      dl.appendChild(el('dd', { text: kv[1] }));
    });
    box.appendChild(dl);
    box.appendChild(el('h3', { text: 'Value breakdown — recomputed in this page' }));
    var math = el('div', { class: 'math' });
    math.appendChild(document.createTextNode(
      'value if launched = ' + MODEL.value_scale + ' × TVL^' + MODEL.value_exponent + ' = ' + fmtUsdFull(re.vLaunch) + '\n' +
      'launch odds = ' + (re.p * 100).toFixed(1) + '%  →  implied = ' + fmtUsdFull(re.vLaunch) + ' × ' + re.p.toFixed(4) + ' = ' + fmtUsdFull(re.implied) + '  '));
    math.appendChild(el('span', { class: match ? 'ok' : 'bad', text: match ? '✓ matches the board' : '✗ differs from the board (' + fmtUsdFull(row[7]) + ')' }));
    box.appendChild(math);
    box.appendChild(el('h3', { text: 'Farm plan — 6 weeks, costed' }));
    var ol = el('ol', { class: 'steps' });
    plan.steps.forEach(function (s) { ol.appendChild(el('li', { text: s })); });
    box.appendChild(ol);
    box.appendChild(el('p', {}, [
      document.createTextNode('Cost '), el('b', { text: '$' + plan.totalCost.toFixed(2) }),
      document.createTextNode(' · time ' + plan.hours.toFixed(1) + 'h · expected share '),
      el('b', { text: '$' + plan.expected.toFixed(2) }), document.createTextNode(' · '),
      el('span', { class: 'verdict ' + (plan.netPerHour > 20 ? 'good' : plan.netPerHour >= 5 ? 'mid' : 'poor'), text: plan.verdict })
    ]));
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    renderBoard();
  }

  function render() {
    if (state.tab === 'live') { renderLive(); }
    else { renderBoard(); }
  }

  // ---- methodology ----
  var method = document.getElementById('method');
  method.appendChild(el('h2', { text: 'How the radar works' }));
  var ul = el('ul', {});
  [
    'Data: DefiLlama protocols snapshot, ' + DATA.as_of + ' — ' + KPI.protocols + ' protocols at $5M+ TVL, ' + KPI.watchlist + ' on the watchlist (TVL $50M+, records no token, not a wrapped, staked or bridged product). The snapshot is frozen; nothing here updates live.',
    'Value if launched: ' + MODEL.value_scale + ' × TVL^' + MODEL.value_exponent + ', fitted by ordinary least squares on log market cap vs log TVL over the 128 protocols that record a token (R² = 0.194). Big protocols trade cheaper per TVL dollar, so the exponent is below 1.',
    'Launch odds: the chance of a launch within two years, from a fitted age curve (share with a token by age) times a category adjustment from the same record, clamped to 5–90%. Older unlaunched protocols get lower odds. Age unknown uses the median age of 677 days.',
    'Validation: leave-one-out median absolute log error ' + MODEL.loo_male.toFixed(4) + ' (about ×3.4 typical error). The model kept only terms that lowered leave-one-out error; category medians, 7-day momentum and an age factor in value were all tested and dropped. The 50% range is ×' + MODEL.interval_low + '–×' + MODEL.interval_high + '; the 80% range is ×0.09–×11.08.',
    'Coverage: all ' + KPI.watchlist + ' watchlist protocols are ranked, plus the rankable protocols below the $50M floor — ' + KPI.rows + ' rows in total. Twenty higher-TVL protocols that pass the checkable filters but are not on the watchlist are left out: the house excluded them (parent protocol, not in the snapshot), so this board follows the watchlist.',
    'Farm plans are generated from category and chain, never from a name: 11 transactions over 6 weeks, gas at typical mid-2026 prices per chain (unlisted chains: $0.50 estimate), a $5 bridge into Ethereum, $2 elsewhere. The expected share assumes 10% of the implied value reaches about 10,000 qualifying wallets.',
    'Wording: a protocol is described as recording no token, never as having no token — DefiLlama’s record can miss one. No token launch is confirmed for any row on this board.'
  ].forEach(function (t) { ul.appendChild(el('li', { text: t })); });
  method.appendChild(ul);

  renderBoard();
})();
