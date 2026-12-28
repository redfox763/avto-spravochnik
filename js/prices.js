/* Автосправочник — вкладка «Цены»: средние цены б/у и новые у дилера, ценовые сегменты.
   Зависит от window.VWCatalog, window.VWPrices и window.VWCatalogUI. */
(function () {
  'use strict';

  const CAT = window.VWCatalog || { cars: [] };
  const CARS = CAT.cars || [];
  const PRICES = window.VWPrices || {};
  const SEG_LABEL = window.VWPriceSegments || { budget: 'Бюджетный', middle: 'Средний', premium: 'Премиальный', lux: 'Люкс' };
  const SEC_LABEL = { ussr: 'СССР', russia: 'Россия', vw: 'Volkswagen', audi: 'Audi', sport: 'Спорт' };
  const SEC_ORDER = { ussr: 0, russia: 1, vw: 2, audi: 3, sport: 4 };
  const SEG_ORDER = { budget: 0, middle: 1, premium: 2, lux: 3 };
  const RANGES = { budget: 'до 1,5 млн ₽', middle: '1,5–4 млн ₽', premium: '4–10 млн ₽', lux: 'от 10 млн ₽' };
  const byId = {};
  CARS.forEach((c) => { byId[c.id] = c; });

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();

  function fmtMoney(n) {
    if (n == null) return '—';
    if (n >= 1000000) {
      const m = n / 1000000;
      const s = m >= 10 ? m.toFixed(0) : m.toFixed(2).replace(/\.?0+$/, '');
      return s.replace('.', ',') + ' млн ₽';
    }
    return Math.round(n / 1000) + ' тыс. ₽';
  }
  const fmtRange = (r) => (r ? fmtMoney(r[0]) + ' – ' + fmtMoney(r[1]) : '—');

  /* поисковый стог: модель, марка, синонимы, сегмент, тип */
  const HAY = {};
  CARS.forEach((c) => {
    const p = PRICES[c.id];
    HAY[c.id] = norm([
      c.name, c.short, c.brand, c.type, c.category, SEC_LABEL[c.section] || '', (c.aliases || []).join(' '),
      p ? SEG_LABEL[p.seg] + ' ' + (SEG_LABEL[p.seg] || '').toLowerCase() : '', p && p.new ? 'новый у дилера автосалон' : 'б/у вторичка'
    ].join(' '));
  });

  const state = { section: 'all', seg: 'all', kind: 'all', q: '', sort: 'default' };
  const el = {};
  let currentCar = null;

  function segPill(seg) {
    return `<span class="seg seg--${esc(seg)}">${esc(SEG_LABEL[seg] || seg)}</span>`;
  }

  function filtered() {
    const qq = norm(state.q);
    const list = CARS.filter((c) => {
      const p = PRICES[c.id];
      if (!p) return false;
      if (state.section !== 'all' && c.section !== state.section) return false;
      if (state.seg !== 'all' && p.seg !== state.seg) return false;
      if (state.kind === 'new' && !p.new) return false;
      if (state.kind === 'used' && !(p.used && p.used[1])) return false;
      if (qq && !qq.split(' ').every((w) => (HAY[c.id] || '').includes(w))) return false;
      return true;
    });
    const byName = (a, b) => a.name.localeCompare(b.name, 'ru');
    const avgOf = (c) => (PRICES[c.id] ? PRICES[c.id].avg : 0);
    switch (state.sort) {
      case 'name': list.sort(byName); break;
      case 'cheap': list.sort((a, b) => avgOf(a) - avgOf(b) || byName(a, b)); break;
      case 'expensive': list.sort((a, b) => avgOf(b) - avgOf(a) || byName(a, b)); break;
      case 'newest': list.sort((a, b) => (b.started - a.started) || byName(a, b)); break;
      case 'oldest': list.sort((a, b) => (a.started - b.started) || byName(a, b)); break;
      case 'seg': list.sort((a, b) => (SEG_ORDER[PRICES[a.id].seg] - SEG_ORDER[PRICES[b.id].seg]) || (avgOf(a) - avgOf(b)) || byName(a, b)); break;
      default: list.sort((a, b) => ((SEC_ORDER[a.section] || 0) - (SEC_ORDER[b.section] || 0)) || (avgOf(a) - avgOf(b)) || byName(a, b));
    }
    return list;
  }

  function summaryHtml() {
    const all = CARS.filter((c) => PRICES[c.id]);
    if (!all.length) return '';
    const segStats = {};
    Object.keys(SEG_ORDER).forEach((s) => { segStats[s] = { n: 0, min: Infinity, max: 0 }; });
    let withNew = 0, newMin = Infinity, newMax = 0;
    all.forEach((c) => {
      const p = PRICES[c.id];
      const s = segStats[p.seg];
      if (s) { s.n++; s.min = Math.min(s.min, p.avg); s.max = Math.max(s.max, p.avg); }
      if (p.new) { withNew++; newMin = Math.min(newMin, p.new[0]); newMax = Math.max(newMax, p.new[1]); }
    });
    const cards = Object.keys(SEG_ORDER).map((s) => {
      const st = segStats[s];
      const active = state.seg === s ? ' is-active' : '';
      return `<button type="button" class="price-card price-card--${s}${active}" data-price-seg="${s}" title="Показать только этот сегмент">
        <span class="price-card__k">${esc(SEG_LABEL[s])} сегмент</span>
        <b class="price-card__n">${st.n}</b>
        <span class="price-card__r">${esc(RANGES[s])}</span>
        <span class="price-card__s">средняя б/у: ${st.n ? esc(fmtMoney(st.min)) + ' – ' + esc(fmtMoney(st.max)) : '—'}</span>
      </button>`;
    }).join('');
    return `<div class="price-cards">${cards}
      <button type="button" class="price-card price-card--new${state.kind === 'new' ? ' is-active' : ''}" data-price-kind="new" title="Показать только модели, которые ещё выпускаются и продаются новыми">
        <span class="price-card__k">Новые у дилера</span>
        <b class="price-card__n">${withNew}</b>
        <span class="price-card__r">только выпускающиеся модели</span>
        <span class="price-card__s">${withNew ? 'цены от ' + esc(fmtMoney(newMin)) + ' до ' + esc(fmtMoney(newMax)) : '—'}</span>
      </button>
    </div>`;
  }

  function rowHtml(c) {
    const p = PRICES[c.id];
    const active = currentCar === c.id ? ' class="is-active"' : '';
    const years = c.ended === null ? c.started + ' — н.в.' : (c.started === c.ended ? String(c.started) : c.started + '–' + c.ended);
    const isImport = p.new && (c.section === 'vw' || c.section === 'audi');
    return `<tr data-car="${esc(c.id)}"${active}>
      <td class="price-car">
        <div class="price-name">${esc(c.name)}${p.collect ? ' <span class="price-tag" title="Коллекционная / ограниченный рынок">коллекционная</span>' : ''}</div>
        <div class="price-sub"><span class="sec-tag sec-tag--${esc(c.section)} sec-tag--sm">${esc(SEC_LABEL[c.section] || c.section)}</span> ${esc(c.brand)} · ${esc(c.category === 'Автобусы' ? 'Автобусы и фургоны' : c.category)}</div>
      </td>
      <td class="price-years">${esc(years)}</td>
      <td class="price-segcell">${segPill(p.seg)}</td>
      <td class="price-avg"><b>${esc(fmtMoney(p.avg))}</b></td>
      <td class="price-range">${esc(fmtRange(p.used))}</td>
      <td class="price-new">${p.new ? `<b>${esc(fmtRange(p.new))}</b><span class="price-new__n">${isImport ? 'у дилера, в т.ч. параллельный импорт' : 'у официального дилера'}</span>` : '<span class="muted">не продаётся новый</span>'}</td>
    </tr>`;
  }

  function syncInputs() {
    if (el.search) el.search.value = state.q;
    if (el.searchClear) el.searchClear.hidden = !state.q;
    if (el.section) el.section.value = state.section;
    if (el.seg) el.seg.value = state.seg;
    if (el.kind) el.kind.value = state.kind;
    if (el.sort) el.sort.value = state.sort;
  }

  function render() {
    if (!el.body) return;
    const list = filtered();
    if (el.summary) el.summary.innerHTML = summaryHtml();
    el.body.innerHTML = list.map(rowHtml).join('');
    if (el.count) el.count.textContent = list.length === CARS.length ? `Все ${CARS.length} моделей` : `Показано ${list.length} из ${CARS.length}`;
    if (el.table) el.table.hidden = !list.length;
    if (el.empty) el.empty.hidden = list.length > 0;
    syncInputs();
  }

  function reset() {
    state.section = 'all'; state.seg = 'all'; state.kind = 'all'; state.q = ''; state.sort = 'default';
    render();
  }

  function focus(opts) {
    opts = opts || {};
    state.seg = opts.seg || 'all';
    state.section = opts.section || 'all';
    state.kind = opts.kind || 'all';
    state.q = opts.q != null ? opts.q : '';
    if (window.VWApp && window.VWApp.showTab) window.VWApp.showTab('prices');
    render();
  }

  function bind() {
    if (!el.body) return;
    el.search.addEventListener('input', () => { state.q = el.search.value; render(); });
    el.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { el.search.value = ''; state.q = ''; render(); e.stopPropagation(); }
    });
    if (el.searchClear) el.searchClear.addEventListener('click', () => { el.search.value = ''; state.q = ''; render(); el.search.focus(); });
    el.section.addEventListener('change', () => { state.section = el.section.value; render(); });
    el.seg.addEventListener('change', () => { state.seg = el.seg.value; render(); });
    el.kind.addEventListener('change', () => { state.kind = el.kind.value; render(); });
    el.sort.addEventListener('change', () => { state.sort = el.sort.value; render(); });
    if (el.reset) el.reset.addEventListener('click', reset);
    if (el.emptyReset) el.emptyReset.addEventListener('click', reset);
    if (el.summary) el.summary.addEventListener('click', (e) => {
      const segBtn = e.target.closest('[data-price-seg]');
      if (segBtn) { const s = segBtn.dataset.priceSeg; state.seg = state.seg === s ? 'all' : s; state.kind = 'all'; render(); return; }
      const kindBtn = e.target.closest('[data-price-kind]');
      if (kindBtn) { state.kind = state.kind === 'new' ? 'all' : 'new'; render(); }
    });
    el.body.addEventListener('click', (e) => {
      const row = e.target.closest('tr[data-car]');
      if (row && window.VWCatalogUI) {
        currentCar = row.dataset.car;
        el.body.querySelectorAll('tr.is-active').forEach((n) => n.classList.remove('is-active'));
        row.classList.add('is-active');
        window.VWCatalogUI.openCar(row.dataset.car);
      }
    });
  }

  function init() {
    el.body = $('priceBody'); el.table = $('priceTable'); el.count = $('priceCount'); el.summary = $('priceSummary');
    el.search = $('priceSearch'); el.searchClear = $('priceSearchClear'); el.section = $('priceSection');
    el.seg = $('priceSeg'); el.kind = $('priceKind'); el.sort = $('priceSort'); el.reset = $('priceReset');
    el.empty = $('priceEmpty'); el.emptyReset = $('priceEmptyReset');
    if (!el.body) return;
    bind();
    render();
  }

  window.VWPricesUI = {
    render, focus, reset, state, fmtMoney, fmtRange, segLabel: (s) => SEG_LABEL[s] || s,
    setCurrent: (id) => {
      currentCar = id || null;
      if (el.body) el.body.querySelectorAll('tr.is-active').forEach((n) => n.classList.remove('is-active'));
      if (currentCar && el.body) { const row = el.body.querySelector(`tr[data-car="${currentCar}"]`); if (row) row.classList.add('is-active'); }
    }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
