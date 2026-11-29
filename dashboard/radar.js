(() => {
  'use strict';
  const D = window.RADAR;
  const app = document.getElementById('app');
  if (!D) {
    app.textContent = 'The snapshot data did not load (data.js).';
    return;
  }
  const C = D.constants;
  const PAGE = 80;

  // ---------- helpers ----------
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') n.className = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const k of kids.flat()) if (k != null && k !== false) n.append(k.nodeType ? k : document.createTextNode(String(k)));
    return n;
  };
  const usd = (n) => {
    if (n == null) return 'n/a';
    const a = Math.abs(n);
    if (a >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
    if (a >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `$${(n / 1e6).toFixed(a >= 1e8 ? 0 : 1)}M`;
    if (a >= 1e3) return `$${(n / 1e3).toFixed(0)}K`;
    return `$${Math.round(n)}`;
  };
  const money = (n) => (n >= 100 ? `$${Math.round(n)}` : n >= 1 ? `$${n.toFixed(1)}` : `$${n.toFixed(2)}`);
  const pct = (n) => (n == null ? 'n/a' : `${n > 0 ? '+' : ''}${n.toFixed(1)}%`);
  const days = (n) => (n == null ? 'unknown' : n >= 730 ? `${(n / 365).toFixed(1)} y` : `${n} d`);
  const tone = (n) => (n == null ? '' : n > 0.05 ? 'pos' : n < -0.05 ? 'neg' : '');
  const byName = new Map(D.rows.map((r) => [r.slug, r]));
  const chains = [...new Set(D.rows.flatMap((r) => r.chains))].sort();
  const families = Object.entries(D.families).filter(([k]) => D.rows.some((r) => r.family === k));
  const maxImplied = D.rows[0].implied_value_usd;

  // ---------- state in the address, so every view can be linked ----------
  const DEFAULTS = { q: '', family: '', chain: '', min: '0', wl: '', sort: 'implied', limit: String(PAGE) };
  const read = () => {
    const raw = location.hash.replace(/^#\/?/, '');
    const [path, query = ''] = raw.split('?');
    const s = { ...DEFAULTS, view: 'board', slug: '' };
    const parts = path.split('/');
    if (parts[0] === 'model' || parts[0] === 'live') s.view = parts[0];
    if (parts[0] === 'p' && parts[1]) s.slug = decodeURIComponent(parts[1]);
    for (const [k, v] of new URLSearchParams(query)) if (k in DEFAULTS) s[k] = v;
    return s;
  };
  let st = read();
  const write = () => {
    const q = new URLSearchParams();
    for (const k of Object.keys(DEFAULTS)) if (st[k] !== DEFAULTS[k]) q.set(k, st[k]);
    const path = st.view !== 'board' ? st.view : st.slug ? `p/${encodeURIComponent(st.slug)}` : 'board';
    const qs = q.toString();
    history.replaceState(null, '', `#/${path}${qs ? `?${qs}` : ''}`);
  };

  // ---------- header ----------
  const tabs = document.getElementById('tabs');
  const drawTabs = () => {
    tabs.replaceChildren(
      ...[['board', 'Board'], ['model', 'Value model'], ['live', 'Live tokens']].map(([k, label]) =>
        el('a', { href: `#/${k}`, 'aria-current': st.view === k ? 'page' : false }, label),
      ),
    );
  };
  document.getElementById('sub').textContent = `${D.counts.rows} protocols with no recorded token, ranked by implied value. Snapshot ${D.as_of}, DefiLlama TVL. Model ${D.model_version}.`;
  document.getElementById('foot').textContent = `${D.source}. Implied value is this radar's own claim from the snapshot's figures, never a price or advice. A DefiLlama record is not proof that no token exists: a protocol may carry one it does not list.`;

  // ---------- board ----------
  const SORTS = {
    implied: ['Implied value', (a, b) => a.rank - b.rank],
    tvl: ['TVL', (a, b) => b.tvl_usd - a.tvl_usd],
    growth: ['7-day TVL growth', (a, b) => (b.change_7d ?? -1e9) - (a.change_7d ?? -1e9)],
    reward: ['Reward per $1,000', (a, b) => b.reward_per_1k_usd - a.reward_per_1k_usd],
    age: ['Time without a token', (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1)],
  };
  const matches = (r) => {
    if (st.family && r.family !== st.family) return false;
    if (st.chain && !r.chains.includes(st.chain)) return false;
    if (r.tvl_usd < Number(st.min)) return false;
    if (st.wl && !r.watchlist) return false;
    const q = st.q.trim().toLowerCase();
    return !q || r.name.toLowerCase().includes(q) || r.slug.includes(q) || (r.category || '').toLowerCase().includes(q);
  };

  let listBox;
  const drawBoard = () => {
    const rows = D.rows.filter(matches).sort(SORTS[st.sort][1]);
    const shown = rows.slice(0, Number(st.limit));
    const sel = st.slug ? byName.get(st.slug) : null;
    const table = el(
      'div',
      { class: 'tablewrap' },
      shown.length
        ? el(
            'table',
            {},
            el('thead', {}, el('tr', {}, el('th', {}, '#'), el('th', {}, 'Protocol'), el('th', { class: 'hide-s' }, 'Chains'), el('th', { class: 'num' }, 'TVL'), el('th', { class: 'num hide-s' }, '7d'), el('th', { class: 'num hide-s' }, 'No token for'), el('th', { class: 'num' }, 'Implied value'), el('th', { class: 'num hide-s' }, 'Per $1K'))),
            el(
              'tbody',
              {},
              shown.map((r) =>
                el(
                  'tr',
                  { tabindex: '0', class: sel && sel.slug === r.slug ? 'sel' : '', onclick: () => open(r.slug), onkeydown: (e) => { if (e.key === 'Enter') open(r.slug); } },
                  el('td', { class: 'rank' }, r.rank),
                  el('td', {}, el('span', { class: 'pname' }, r.name), r.watchlist ? el('span', { class: 'chip wl' }, 'watchlist') : null, el('div', { class: 'sub' }, r.category || 'Uncategorised')),
                  el('td', { class: 'hide-s sub' }, r.chains.slice(0, 3).join(', ') + (r.chains.length > 3 ? ` +${r.chains.length - 3}` : '')),
                  el('td', { class: 'num' }, usd(r.tvl_usd)),
                  el('td', { class: `num hide-s ${tone(r.change_7d)}` }, pct(r.change_7d)),
                  el('td', { class: 'num hide-s' }, days(r.age_days)),
                  el('td', { class: 'num valcell' }, usd(r.implied_value_usd), el('div', { class: 'bar' }, el('i', { style: `width:${Math.max(2, (100 * r.implied_value_usd) / maxImplied).toFixed(1)}%` }))),
                  el('td', { class: 'num hide-s' }, money(r.reward_per_1k_usd)),
                ),
              ),
            ),
          )
        : el('div', { class: 'empty' }, 'No protocol matches these filters.'),
      rows.length > shown.length
        ? el('div', { class: 'more' }, el('button', { class: 'btn', onclick: () => { st.limit = String(Number(st.limit) + PAGE); write(); drawBoard(); } }, `Show ${Math.min(PAGE, rows.length - shown.length)} more of ${rows.length - shown.length} left`))
        : null,
    );
    listBox.replaceChildren(el('div', { class: `split${sel ? ' has-detail' : ''}` }, table, sel ? detail(sel) : null));
    document.getElementById('count').textContent = `${rows.length} of ${D.rows.length} rows`;
  };

  const open = (slug) => {
    st.slug = slug;
    write();
    drawBoard();
  };

  const select = (id, label, opts, key) =>
    el(
      'div',
      { class: 'field' },
      el('label', { for: id }, label),
      el('select', { id, onchange: (e) => { st[key] = e.target.value; st.limit = DEFAULTS.limit; write(); drawBoard(); } }, opts.map(([v, t]) => el('option', { value: v, selected: st[key] === v }, t))),
    );

  const viewBoard = () => {
    const total = D.rows.reduce((a, r) => a + r.implied_value_usd, 0);
    listBox = el('div', {});
    app.replaceChildren(
      el('div', { class: 'kpis' },
        el('div', { class: 'kpi' }, el('b', {}, D.counts.protocols), el('span', {}, 'protocols in the snapshot (TVL of $5M or more)')),
        el('div', { class: 'kpi ok' }, el('b', {}, `${D.rows.filter((r) => r.watchlist).length} / ${D.counts.watchlist}`), el('span', {}, 'watchlist protocols on the board')),
        el('div', { class: 'kpi' }, el('b', {}, D.counts.early), el('span', {}, 'early rows below the $50M watchlist floor')),
        el('div', { class: 'kpi' }, el('b', {}, usd(total)), el('span', {}, `implied value across the board (${D.counts.live_tokens} live-token protocols set apart)`)),
      ),
      el('div', { class: 'controls' },
        el('div', { class: 'field' }, el('label', { for: 'q' }, 'Search'), el('input', { id: 'q', type: 'search', placeholder: 'name or category', value: st.q, oninput: (e) => { st.q = e.target.value; st.limit = DEFAULTS.limit; write(); drawBoard(); } })),
        select('family', 'Sector', [['', 'All sectors'], ...families.map(([k, v]) => [k, v])], 'family'),
        select('chain', 'Chain', [['', 'All chains'], ...chains.map((c) => [c, c])], 'chain'),
        select('min', 'Minimum TVL', [['0', 'Any'], ['10000000', '$10M'], ['50000000', '$50M'], ['100000000', '$100M'], ['500000000', '$500M']], 'min'),
        select('sort', 'Sort by', Object.entries(SORTS).map(([k, v]) => [k, v[0]]), 'sort'),
        el('label', { class: 'check' }, el('input', { type: 'checkbox', checked: !!st.wl, onchange: (e) => { st.wl = e.target.checked ? '1' : ''; write(); drawBoard(); } }), 'Watchlist only'),
        el('button', { class: 'btn', onclick: () => { st = { ...st, ...DEFAULTS }; write(); viewBoard(); } }, 'Reset'),
        el('span', { class: 'count', id: 'count' }),
      ),
      listBox,
    );
    drawBoard();
  };

  // ---------- detail ----------
  const detail = (r) => {
    const m = r.model;
    const step = (s) => el('li', {}, s.text, el('div', { class: 'meta' }, el('span', { class: 'cost' }, `Cost: ${s.cost}`), el('span', {}, `Time: ${s.time}`)));
    const line = (a, b, cls) => el('div', { class: cls || '' }, el('span', {}, a), el('span', {}, b));
    return el(
      'aside',
      { class: 'detail', 'aria-label': `${r.name} detail` },
      el('button', { class: 'btn close', onclick: () => open('') }, 'Close'),
      el('h2', {}, r.name, el('span', { class: 'chip' }, r.category || 'Uncategorised'), r.watchlist ? el('span', { class: 'chip wl' }, 'watchlist') : null),
      el('div', { class: 'big' }, usd(r.implied_value_usd)),
      el('div', { class: 'sub' }, `implied token value, rank ${r.rank} of ${D.rows.length}. No token is recorded for ${r.name}.`),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('b', {}, usd(r.tvl_usd)), el('span', {}, 'TVL')),
        el('div', { class: `fact` }, el('b', { class: tone(r.change_7d) }, pct(r.change_7d)), el('span', {}, 'TVL, 7 days')),
        el('div', { class: 'fact' }, el('b', {}, days(r.age_days)), el('span', {}, 'tracked without a token')),
        el('div', { class: 'fact' }, el('b', {}, usd(r.airdrop_pool_usd)), el('span', {}, `airdrop pool (${C.pool_share * 100}% of value)`)),
        el('div', { class: 'fact' }, el('b', {}, money(r.reward_per_1k_usd)), el('span', {}, 'per $1,000 deposited')),
        el('div', { class: 'fact' }, el('b', {}, r.chains.length), el('span', {}, r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? '...' : ''))),
      ),
      el('h3', {}, 'How the value is built'),
      el('div', { class: 'calc' },
        line('TVL', usd(r.tvl_usd)),
        line(`x sector multiple (${m.sector_peers} live peers)`, m.sector_multiple.toFixed(3)),
        line('x dilution, fully diluted over market cap', m.dilution.toFixed(2)),
        line(`x growth, TVL ${pct(r.change_7d)} in 7 days`, m.growth.toFixed(3)),
        line(`x runway, ${days(r.age_days)} without a token`, m.runway.toFixed(3)),
        line('= implied value', usd(r.implied_value_usd), 'tot'),
      ),
      el('h3', {}, 'How to farm it'),
      el('ol', { class: 'plan' }, r.plan.map(step)),
      el('p', { class: 'note' }, 'A plan is a starting point, not a promise: nothing says this protocol will issue a token or reward this activity. Never send funds to a link you did not reach from its own site.'),
    );
  };

  // ---------- model ----------
  const viewModel = () => {
    const consts = [
      ['Dilution (FDV over market cap)', C.fdv_per_mcap],
      ['Sector shrink toward overall median', `${C.shrink_k} protocols`],
      ['Sector multiple, floor to cap', `${C.multiple_floor} to ${C.multiple_cap}`],
      ['Growth weight', C.growth_weight],
      ['Growth clamp, 7-day TVL', `${C.growth_min}% to +${C.growth_max}%`],
      ['Runway floor and range', `${C.runway_floor} + ${C.runway_range}`],
      ['Runway saturates at', `${C.runway_days} days`],
      ['Unknown age is read as', `${C.unknown_age_days} days`],
      ['Airdrop pool share of value', `${C.pool_share * 100}%`],
      ['Payout haircut (sybil filters, vesting)', `${C.payout_haircut * 100}% kept`],
    ];
    app.replaceChildren(
      el('div', { class: 'panel' },
        el('h2', {}, 'What the radar claims'),
        el('p', {}, 'For each protocol with no token on record, the board asks what its token would be worth if the record stayed as it is. The answer comes only from the snapshot: TVL, seven-day TVL growth, how long the protocol has been tracked, and the multiples the market already pays tokens in the same sector. No protocol is named in the code and no list is hard-coded.'),
        el('div', { class: 'formula' }, 'implied = TVL\n        x sector      median(market cap / TVL) of live tokens in the category, shrunk toward all categories\n        x dilution    2.2, a new token floats a minority of its supply\n        x growth      1 + 0.6 x clamp(7-day TVL change, -50%, +100%) / 100\n        x runway      0.75 + 0.5 x min(days tracked, 900) / 900'),
        el('p', {}, 'The reward per $1,000 is the airdrop pool, 8% of implied value, spread over the protocol\'s TVL and halved for the sybil filters and vesting a real programme applies. It prices a farm plan against the gas it costs to run: a plan is worth following only when the reward beats its cost.'),
        el('div', { class: 'consts' }, consts.map(([a, b]) => el('div', { class: 'fact' }, el('b', {}, b), el('span', {}, a)))),
      ),
      el('div', { class: 'panel' },
        el('h2', {}, 'Sector multiples the market already pays'),
        el('p', {}, 'Live tokens set the price of each sector: the median of market cap over TVL, shrunk toward the overall median when a sector has few peers, so one outlier cannot set a multiple.'),
        el('div', { class: 'tablewrap' },
          el('table', {},
            el('thead', {}, el('tr', {}, el('th', {}, 'Category'), el('th', { class: 'num' }, 'Live peers'), el('th', { class: 'num' }, 'Median mcap / TVL'), el('th', { class: 'num' }, 'Multiple used'), el('th', { class: 'num' }, 'Pre-token rows'))),
            el('tbody', {}, D.sectors.filter((s) => s.pre_token > 0).slice(0, 24).map((s) =>
              el('tr', {}, el('td', {}, s.category), el('td', { class: 'num' }, s.live_peers), el('td', { class: 'num' }, s.live_peers ? s.median_mcap_to_tvl.toFixed(3) : 'none'), el('td', { class: 'num' }, s.used_multiple.toFixed(3)), el('td', { class: 'num' }, s.pre_token)))),
          ),
        ),
      ),
    );
  };

  // ---------- live tokens ----------
  const viewLive = () => {
    app.replaceChildren(
      el('div', { class: 'panel' },
        el('h2', {}, 'Tokens that already trade'),
        el('p', {}, 'These protocols record a token and a market cap, so the market has priced them and the radar does not. They are shown apart from the board: they are the evidence behind each sector multiple, not candidates to farm.'),
        el('div', { class: 'tablewrap' },
          el('table', {},
            el('thead', {}, el('tr', {}, el('th', {}, 'Protocol'), el('th', {}, 'Category'), el('th', { class: 'num' }, 'Market cap'), el('th', { class: 'num' }, 'TVL'), el('th', { class: 'num' }, 'Mcap / TVL'), el('th', { class: 'num' }, '7d'))),
            el('tbody', {}, D.live.map((p) =>
              el('tr', {}, el('td', { class: 'pname' }, p.name), el('td', { class: 'sub' }, p.category || 'Uncategorised'), el('td', { class: 'num' }, usd(p.mcap_usd)), el('td', { class: 'num' }, usd(p.tvl_usd)), el('td', { class: 'num' }, (p.mcap_usd / p.tvl_usd).toFixed(2)), el('td', { class: `num ${tone(p.change_7d)}` }, pct(p.change_7d))))),
          ),
        ),
      ),
    );
  };

  const render = () => {
    st = read();
    drawTabs();
    if (st.view === 'model') viewModel();
    else if (st.view === 'live') viewLive();
    else viewBoard();
    app.removeAttribute('aria-busy');
  };
  window.addEventListener('hashchange', render);
  render();
})();
