/* Каталог автомобилей СССР и России + вкладка «Где и когда».
   Зависит от window.VWCatalog (js/catalog-data.js). */
(function () {
  'use strict';

  const CAT = window.VWCatalog || { cars: [] };
  const CARS = CAT.cars || [];
  const MEDIA = window.VWCatalogMedia || { photos: {}, audio: {} };
  const EXTRA = window.VWExtra || {};
  const SPECS = window.VWSpecs || {};
  const LIQ_CLASS = { 'Высокая': 'high', 'Средняя': 'mid', 'Низкая': 'low' };
  const liqClass = (level) => LIQ_CLASS[level] || 'mid';
  const photoOf = (c) => c.photo || MEDIA.photos[c.id] || null;
  const soundOf = (c) => c.sound || MEDIA.audio[c.id] || null;
  const byId = {};
  CARS.forEach((c) => { byId[c.id] = c; });

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const NOW = new Date().getFullYear();

  const SECTIONS = {
    ussr: { label: 'СССР', short: 'СССР', title: 'Автомобили СССР' },
    russia: { label: 'Россия', short: 'Россия', title: 'Автомобили России' },
    vw: { label: 'Volkswagen', short: 'VW', title: 'Volkswagen' },
    audi: { label: 'Audi', short: 'Audi', title: 'Audi' },
    sport: { label: 'Спорт', short: 'Спорт', title: 'Спортивные и гоночные автомобили' }
  };
  const CAT_LABEL = { 'Легковые': 'Легковые', 'Грузовые': 'Грузовые', 'Автобусы': 'Автобусы и фургоны' };
  const SEC_ORDER = { ussr: 0, russia: 1, vw: 2, audi: 3, sport: 4 };
  const SEC_LIST = ['ussr', 'russia', 'vw', 'audi', 'sport'];
  const CATS = ['Легковые', 'Грузовые', 'Автобусы'];

  /* ───────────── утилиты ───────────── */
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const pluralYears = (n) => {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return 'лет';
    if (b > 1 && b < 5) return 'года';
    if (b === 1) return 'год';
    return 'лет';
  };
  function yearsShort(c) {
    if (c.ended === null) return c.started + ' — н.в.';
    return c.ended === c.started ? String(c.started) : c.started + '–' + c.ended;
  }
  function yearsText(c) {
    if (c.ended === null) return 'с ' + c.started + ' года — выпускается до сих пор';
    if (c.ended === c.started) return c.started + ' год';
    return c.started + '–' + c.ended + ' (' + (c.ended - c.started) + ' ' + pluralYears(c.ended - c.started) + ')';
  }
  function statusOf(c) {
    if (c.ended === null) return { key: 'active', label: 'выпускается', cls: 'active' };
    if (c.limited) return { key: 'limited', label: 'мелкосерийный', cls: 'limited' };
    return { key: 'ended', label: 'снят с производства', cls: 'ended' };
  }
  function secLabel(c) { return (SECTIONS[c.section] || { label: c.section }).label; }
  function catLabel(c) { return CAT_LABEL[c.category] || c.category; }
  function secTag(c, small) {
    return `<span class="sec-tag sec-tag--${esc(c.section)}${small ? ' sec-tag--sm' : ''}">${esc(secLabel(c))}</span>`;
  }
  const stPill = (st) => `<span class="st st--${st.cls}">${esc(st.label)}</span>`;
  const kv = (pairs) => `<dl class="kv-grid">${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;

  /* поисковый «стог» по каждой записи */
  const PRICES = window.VWPrices || {};
  const SEG_LABEL = window.VWPriceSegments || {};
  const HAY = {};
  CARS.forEach((c) => {
    const secWords = c.section === 'ussr' ? 'ссср советский' : c.section === 'russia' ? 'россия российский'
      : c.section === 'audi' ? 'audi ауди германия' : c.section === 'sport' ? 'спорт спортивный гоночный ралли гонки' : 'volkswagen vw германия';
    const x = EXTRA[c.id];
    HAY[c.id] = norm([
      c.name, c.short, c.brand, c.type, c.category, c.country, c.plant, c.builtCity, c.builtCountry,
      c.builtNote, c.devCity, c.devBy, c.devNote, c.engines, c.gearbox, secWords, (c.aliases || []).join(' '),
      x ? [x.p, x.w, x.l, x.ln].join(' ') : '',
      SPECS[c.id] ? 'масса вес ' + (SPECS[c.id].mass || '') + ' скорость максимальная максималка ' + (SPECS[c.id].vmax || '') + ' обороты двигателя отсечка ' + (SPECS[c.id].rpm || '') : ''
    ].join(' '));
  });
  function matchHay(c, q) {
    const qq = norm(q);
    if (!qq) return true;
    const hay = HAY[c.id] || '';
    return qq.split(' ').every((w) => hay.includes(w));
  }

  /* ───────────── состояние ───────────── */
  const state = { section: 'all', category: '', q: '', sort: 'default' };
  const geo = { section: 'all', category: '', status: 'all', q: '', sort: 'default' };
  let currentCar = null;
  let toastTimer = null;
  const el = {};

  function toast(msg) {
    const t = $('toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('is-on'), 2000);
  }

  /* ───────────── каталог: выборка и сортировка ───────────── */
  function filteredCatalog() {
    const list = CARS.filter((c) => {
      if (state.section !== 'all' && c.section !== state.section) return false;
      if (state.category && c.category !== state.category) return false;
      return matchHay(c, state.q);
    });
    const byName = (a, b) => a.name.localeCompare(b.name, 'ru');
    switch (state.sort) {
      case 'name': list.sort(byName); break;
      case 'oldest': list.sort((a, b) => (a.started - b.started) || byName(a, b)); break;
      case 'newest': list.sort((a, b) => (b.started - a.started) || byName(a, b)); break;
      case 'active': list.sort((a, b) => ((a.ended === null ? 0 : 1) - (b.ended === null ? 0 : 1)) || byName(a, b)); break;
      case 'longest':
        list.sort((a, b) => ((b.ended === null ? NOW : b.ended) - b.started) - ((a.ended === null ? NOW : a.ended) - a.started) || byName(a, b));
        break;
      default:
        list.sort((a, b) => ((SEC_ORDER[a.section] || 0) - (SEC_ORDER[b.section] || 0)) || (a.started - b.started) || byName(a, b));
    }
    return list;
  }

  function headingText() {
    let base = state.section === 'all'
      ? 'Все автомобили'
      : (SECTIONS[state.section] || { title: state.section }).title + (state.category ? ' · ' + (CAT_LABEL[state.category] || state.category) : '');
    if (state.q.trim()) base += ' · поиск «' + state.q.trim() + '»';
    return base;
  }

  /* ───────────── каталог: сайдбар ───────────── */
  function renderSide() {
    if (!el.side) return;
    const total = CARS.length;
    const cnt = (fn) => CARS.filter(fn).length;
    let h = `<div class="cat-side__title">Каталог моделей</div>
      <div class="cat-side__sub">${total} автомобилей · СССР, Россия, VW, Audi, Спорт</div>
      <div class="cat-nav" id="catNav">`;
    h += `<button type="button" class="cat-nav__item${state.section === 'all' ? ' is-active' : ''}" data-sec="all"><span class="cat-nav__label">Все автомобили</span><b class="cat-nav__num">${total}</b></button>`;
    SEC_LIST.forEach((sec) => {
      const secTotal = cnt((c) => c.section === sec);
      const groupActive = state.section === sec && !state.category;
      h += `<div class="cat-nav__group">`;
      h += `<button type="button" class="cat-nav__item cat-nav__item--group${groupActive ? ' is-active' : ''}" data-sec="${sec}"><span class="cat-nav__label"><i class="nav-dot nav-dot--${sec}"></i>${SECTIONS[sec].label}</span><b class="cat-nav__num">${secTotal}</b></button>`;
      CATS.forEach((cat) => {
        const n = cnt((c) => c.section === sec && c.category === cat);
        if (!n) return;
        const act = state.section === sec && state.category === cat;
        h += `<button type="button" class="cat-nav__item cat-nav__item--sub${act ? ' is-active' : ''}" data-sec="${sec}" data-cat="${cat}"><span class="cat-nav__label">${CAT_LABEL[cat]}</span><b class="cat-nav__num">${n}</b></button>`;
      });
      h += `</div>`;
    });
    h += `</div>
      <div class="cat-side__note">Серийные, мелкосерийные, спортивные и гоночные машины. Каждое поколение Volkswagen и Audi — отдельная карточка. Данные справочные: годы и площадки указаны по основным модификациям.</div>`;
    el.side.innerHTML = h;
  }

  /* ───────────── каталог: карточки ───────────── */
  function cardHtml(c) {
    const st = statusOf(c);
    const ph = photoOf(c);
    const sd = soundOf(c);
    const x = EXTRA[c.id];
    return `<button type="button" class="car-card sec-${esc(c.section)}${currentCar === c.id ? ' is-active' : ''}" data-car="${esc(c.id)}">
      ${ph ? `<span class="car-card__photo"><img src="${esc(ph.src)}" alt="" loading="lazy" decoding="async">${sd ? `<span class="car-card__sound" title="Есть аудиозапись${sd.match === 'exact' ? ' этой модели' : ' (типовая)'}" aria-label="Есть аудиозапись">♪</span>` : ''}</span>` : ''}
      <span class="car-card__top">${secTag(c)}<span class="car-card__cat">${esc(catLabel(c))}</span><span class="car-card__years">${esc(yearsShort(c))}</span></span>
      <span class="car-card__name">${esc(c.name)}</span>
      <span class="car-card__meta">${esc(c.type)} · ${esc(c.builtCity)} ${stPill(st)}</span>
      <span class="car-card__desc">${esc(c.desc)}</span>
      ${x ? `<span class="car-card__liq"><span class="liq liq--${liqClass(x.l)}">Ликвидность: ${esc(String(x.l).toLowerCase())}</span></span>` : ''}
    </button>`;
  }

  function renderCatalog(scrollTop) {
    if (!el.grid) return;
    const list = filteredCatalog();
    if (el.head) el.head.innerHTML = `<h2 class="cat-title">${esc(headingText())}</h2><span class="cat-count">${list.length} из ${CARS.length}</span>`;
    el.grid.innerHTML = list.map(cardHtml).join('');
    el.grid.hidden = !list.length;
    if (el.empty) {
      el.empty.hidden = list.length > 0;
      if (!list.length) el.empty.innerHTML = `<b>Ничего не найдено.</b><span>Попробуйте изменить запрос или сбросить фильтры.</span><button type="button" class="btn" data-reset-cat>Сбросить фильтры</button>`;
    }
    if (el.scroll && scrollTop !== false) el.scroll.scrollTop = 0;
    syncInputs();
  }

  function syncInputs() {
    if (el.search && el.search.value !== state.q) el.search.value = state.q;
    if (el.searchClear) el.searchClear.hidden = !state.q;
    if (el.sort && el.sort.value !== state.sort) el.sort.value = state.sort;
  }

  function resetCatalog() {
    state.section = 'all'; state.category = ''; state.q = ''; state.sort = 'default';
    renderSide();
    renderCatalog();
  }

  /* ───────────── карточка модели (панель) ───────────── */
  function vwBlock(c) {
    const VW = window.VW;
    if (c.section !== 'vw' || !c.gens || !c.gens.length || !VW) return '';
    let html = `<div class="d-section"><h3>Поколения Volkswagen</h3><div class="gen-list">`;
    c.gens.forEach((g) => {
      html += `<div class="gen"><div class="gen__head"><b>${esc(c.short)} ${esc(g.code)}</b><span class="gen__years">${esc(g.years)}</span></div><div class="gen__body">`;
      if (g.drive) html += `<div class="gen__drive">Привод: ${esc(g.drive)}</div>`;
      if (g.eng) {
        const rows = Object.keys(g.eng).filter((id) => VW.engines[id]).map((id) => {
          const e = VW.engines[id], t = g.eng[id];
          return `<tr><td><button type="button" class="chip chip--engine" data-vw-node="engine:${esc(e.id)}">${esc(e.name)}</button></td><td>${e.cc ? esc(e.cc + ' см³') : '—'}</td><td>${esc(t[0])}</td><td>${esc(t[1])} с</td></tr>`;
        }).join('');
        html += `<table class="spec-table"><thead><tr><th>Двигатель</th><th>Объём</th><th>Мощность</th><th>0–100</th></tr></thead><tbody>${rows}</tbody></table>`;
        const gs = (g.gears || []).map((id) => VW.gearboxes[id]).filter(Boolean);
        if (gs.length) html += `<div class="chip-row">${gs.map((x) => `<button type="button" class="chip chip--gearbox" data-vw-node="gearbox:${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>`;
      } else if (g.text) {
        html += `<div class="gen__text">${esc(g.text)}</div>`;
        if (g.legacyGears) html += `<div class="gen__drive">Коробки: ${esc(g.legacyGears)}</div>`;
      }
      if (g.note) html += `<div class="d-note">${esc(g.note)}</div>`;
      html += `</div></div>`;
    });
    html += `</div></div>`;
    return html;
  }

  function creditHtml(m) {
    const lic = m.license
      ? (m.licenseUrl ? `, <a href="${esc(m.licenseUrl)}" target="_blank" rel="noopener noreferrer">${esc(m.license)}</a>` : `, ${esc(m.license)}`)
      : '';
    const src = m.source
      ? ` · <a href="${esc(m.source)}" target="_blank" rel="noopener noreferrer">${esc(m.sourceName || 'источник')}</a>`
      : '';
    return `${esc(m.author || 'автор не указан')}${lic}${src}`;
  }

  function mediaBlock(c) {
    const ph = photoOf(c);
    const sd = soundOf(c);
    if (!ph && !sd) return '';
    let html = `<div class="car-media">`;
    if (ph) {
      html += `<figure class="car-photo">
        <img src="${esc(ph.src)}" alt="${esc(c.name)} — фотография" loading="eager" decoding="async">
        <figcaption class="car-credit"><span class="car-credit__k">Фото</span> ${creditHtml(ph)}${ph.title ? `<span class="car-credit__t">${esc(ph.title)}</span>` : ''}${ph.note ? `<span class="media-note">${esc(ph.note)}</span>` : ''}</figcaption>
      </figure>`;
    }
    if (sd) {
      const exact = sd.match === 'exact';
      html += `<div class="car-sound">
        <div class="car-sound__head"><span class="car-sound__k">Звук</span><span class="match ${exact ? 'match--exact' : 'match--type'}">${exact ? 'запись модели' : 'типовая запись'}</span></div>
        <audio class="car-audio" controls preload="metadata" src="${esc(sd.src)}"></audio>
        <div class="car-sound__title">${esc(sd.title)}</div>
        <div class="car-credit"><span class="car-credit__k">Запись</span> ${creditHtml(sd)}</div>
        ${sd.note ? `<div class="media-note">${esc(sd.note)}</div>` : ''}
      </div>`;
    }
    return html + `</div>`;
  }

  function panelHtml(c) {
    const st = statusOf(c);
    const sec = SECTIONS[c.section] || { label: c.section, title: c.section };
    const sp = SPECS[c.id] || {};
    let html = `<div class="details__head">
      <div>
        <span class="badge badge--${esc(c.section)}">${esc(sec.label)} · ${esc(catLabel(c))}</span>
        <h2>${esc(c.name)}</h2>
        <p>${esc(c.brand)} · ${esc(c.type)} · ${esc(yearsShort(c))}</p>
      </div>
      <button class="icon-btn" type="button" data-close-car title="Закрыть">✕</button>
    </div>
    <div class="details__body">
      <p class="car-lead">${esc(c.desc)}</p>
      ${mediaBlock(c)}
      <div class="d-section"><h3>Где и когда</h3>
        <div class="geo-facts">
          <div class="geo-fact"><span class="geo-fact__k">Когда выпускался</span><span class="geo-fact__v">${esc(yearsText(c))} ${stPill(st)}</span></div>
          <div class="geo-fact"><span class="geo-fact__k">Где построили</span><span class="geo-fact__v">${esc(c.plant)}<br><span class="fact-note">${esc(c.builtCity)}${c.builtCountry ? ', ' + esc(c.builtCountry) : ''}</span>${c.builtNote ? `<br><span class="fact-note">${esc(c.builtNote)}</span>` : ''}</span></div>
          <div class="geo-fact"><span class="geo-fact__k">Где придумали</span><span class="geo-fact__v">${esc(c.devCity)}<br><span class="fact-note">${esc(c.devBy)}</span>${c.devNote ? `<br><span class="fact-note">${esc(c.devNote)}</span>` : ''}</span></div>
        </div>
      </div>
      <div class="d-section"><h3>Основное</h3>${kv([
        ['Марка', esc(c.brand)],
        ['Тип кузова', esc(c.type)],
        ['Категория', esc(catLabel(c))],
        ['Годы выпуска', esc(yearsText(c))],
        ['Статус', stPill(st)],
        ['Раздел', esc(sec.title || sec.label)]
      ])}</div>
      <div class="d-section"><h3>Техника</h3>${kv([
        ['Двигатели', esc(c.engines)],
        ['Мощность', esc(c.power || '—')],
        ['Коробка передач', esc(c.gearbox)],
        ['Масса (снаряжённая)', sp.mass ? esc(sp.mass).replace(/ /g, '\u00a0') + '&nbsp;кг' : '—'],
        ['Максимальная скорость', sp.vmax ? esc(sp.vmax).replace(/ /g, '\u00a0') + '&nbsp;км/ч' : '—'],
        ['Максимальные обороты', sp.rpm ? esc(sp.rpm).replace(/ /g, '\u00a0') + '&nbsp;об/мин' : '—']
      ])}<p class="d-note">Масса снаряжённая, максимальная скорость и максимальные обороты — ориентировочно, по основной или топовой модификации; диапазон указан для разных поколений и версий.${sp.ev ? ' Для электромобиля указаны максимальные обороты тягового электромотора.' : ''}</p></div>`;
    const x = EXTRA[c.id];
    if (x) {
      html += `<div class="d-section"><h3>Для чего создавалась</h3><p class="car-lead">${esc(x.p)}</p></div>`;
      html += `<div class="d-section"><h3>Что чаще ломается</h3><p class="car-lead">${esc(x.w)}</p></div>`;
      html += `<div class="d-section"><h3>Ликвидность на вторичном рынке</h3><p class="car-lead"><span class="liq liq--${liqClass(x.l)}">${esc(x.l)}</span> ${esc(x.ln)}</p></div>`;
    }
    const pr = PRICES[c.id];
    if (pr) {
      const fm = (window.VWPricesUI && window.VWPricesUI.fmtMoney) ? window.VWPricesUI.fmtMoney : (n) => (n >= 1000000 ? (Math.round(n / 10000) / 100) + ' млн ₽' : Math.round(n / 1000) + ' тыс. ₽');
      const rg = (r) => (r ? fm(r[0]) + ' – ' + fm(r[1]) : '—');
      const imp = pr.new && (c.section === 'vw' || c.section === 'audi');
      html += `<div class="d-section"><h3>Цены</h3>
        <div class="geo-facts">
          <div class="geo-fact"><span class="geo-fact__k">Ценовой сегмент</span><span class="geo-fact__v"><span class="seg seg--${esc(pr.seg)}">${esc(SEG_LABEL[pr.seg] || pr.seg)}</span></span></div>
          <div class="geo-fact"><span class="geo-fact__k">Б/у, средняя</span><span class="geo-fact__v"><b>${esc(fm(pr.avg))}</b><br><span class="fact-note">диапазон: ${esc(rg(pr.used))}</span></span></div>
          <div class="geo-fact"><span class="geo-fact__k">Новый у дилера</span><span class="geo-fact__v">${pr.new ? `<b>${esc(rg(pr.new))}</b><br><span class="fact-note">${imp ? 'в т. ч. параллельный импорт' : 'официальный дилер'}</span>` : `<span class="fact-note">${c.ended === null ? 'не продаётся — гоночная или мелкосерийная модель' : 'модель снята с производства — новых не продают'}</span>`}</span></div>
        </div>
        <p class="d-note">Цены ориентировочные, по открытым объявлениям и прайс-листам 2025–2026 гг.; не оферта. <button type="button" class="link-btn" data-open-prices="${esc(c.id)}">Открыть раздел «Цены»</button></p></div>`;
    }
    if (c.parent && byId[c.parent]) {
      html += `<div class="d-section"><h3>Обзорная карточка модели</h3><p class="car-lead">Это отдельная карточка поколения <b>${esc(c.genCode || c.short)}</b>. Все поколения и двигатели модели — в общей карточке «${esc(byId[c.parent].name)}».</p><div class="car-actions"><button type="button" class="btn" data-car-catalog="${esc(c.parent)}">Открыть ${esc(byId[c.parent].name)}</button></div></div>`;
    }
    html += vwBlock(c);
    html += `<div class="car-actions">
      ${c.section === 'vw' && c.vw ? `<button type="button" class="btn btn--accent" data-vw-node="model:${esc(c.vw)}">Двигатели и коробки VW</button>` : ''}
      <button type="button" class="btn" data-car-geo="${esc(c.id)}">Показать в «Где и когда»</button>
      <button type="button" class="btn" data-car-catalog="${esc(c.id)}">Найти в каталоге</button>
    </div>
    <p class="d-note">Данные справочные: годы выпуска, заводы и города указаны по основным серийным модификациям — в разные годы производство могло вестись на нескольких площадках.</p>`;
    return html;
  }

  function openCar(id, opts) {
    const c = byId[id];
    if (!c || !el.panel) return false;
    if (window.VWApp && window.VWApp.closeNode) window.VWApp.closeNode();
    currentCar = id;
    el.panel.innerHTML = panelHtml(c);
    el.panel.dataset.car = id;
    el.panel.classList.remove('is-hidden');
    if (window.VWPricesUI && window.VWPricesUI.setCurrent) window.VWPricesUI.setCurrent(id);
    const body = el.panel.querySelector('.details__body');
    if (body) body.scrollTop = 0;
    document.querySelectorAll('.car-card.is-active').forEach((n) => n.classList.remove('is-active'));
    document.querySelectorAll('#geoBody tr.is-active').forEach((n) => n.classList.remove('is-active'));
    if (el.grid) { const card = el.grid.querySelector(`[data-car="${id}"]`); if (card) card.classList.add('is-active'); }
    if (el.geoBody) { const row = el.geoBody.querySelector(`tr[data-car="${id}"]`); if (row) row.classList.add('is-active'); }
    if (opts && opts.flash) {
      el.panel.classList.remove('is-flash'); void el.panel.offsetWidth; el.panel.classList.add('is-flash');
      setTimeout(() => el.panel.classList.remove('is-flash'), 1600);
    }
    return true;
  }

  function closeCar() {
    currentCar = null;
    if (el.panel) {
      el.panel.classList.add('is-hidden');
      el.panel.innerHTML = '';
      el.panel.removeAttribute('data-car');
    }
    if (window.VWPricesUI && window.VWPricesUI.setCurrent) window.VWPricesUI.setCurrent(null);
    document.querySelectorAll('.car-card.is-active, #geoBody tr.is-active, #priceBody tr.is-active').forEach((n) => n.classList.remove('is-active'));
  }

  function bindCatalog() {
    el.side.addEventListener('click', (e) => {
      const b = e.target.closest('[data-sec]');
      if (!b) return;
      state.section = b.dataset.sec;
      state.category = b.dataset.cat || '';
      renderSide();
      renderCatalog();
    });
    el.search.addEventListener('input', () => {
      state.q = el.search.value;
      if (el.searchClear) el.searchClear.hidden = !state.q;
      renderCatalog();
    });
    el.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        el.search.value = ''; state.q = '';
        if (el.searchClear) el.searchClear.hidden = true;
        renderCatalog();
        e.stopPropagation();
      }
    });
    if (el.searchClear) el.searchClear.addEventListener('click', () => {
      el.search.value = ''; state.q = '';
      el.searchClear.hidden = true;
      renderCatalog();
      el.search.focus();
    });
    el.sort.addEventListener('change', () => { state.sort = el.sort.value; renderCatalog(); });
    el.grid.addEventListener('click', (e) => {
      const b = e.target.closest('[data-car]');
      if (b) openCar(b.dataset.car);
    });
    if (el.empty) el.empty.addEventListener('click', (e) => {
      if (e.target.closest('[data-reset-cat]')) resetCatalog();
    });
  }

  function bindPanel() {
    el.panel.addEventListener('click', (e) => {
      if (e.target.closest('[data-close-car]')) { closeCar(); return; }
      const geoBtn = e.target.closest('[data-car-geo]');
      if (geoBtn) { const id = geoBtn.dataset.carGeo; closeCar(); showGeoRow(id); return; }
      const catBtn = e.target.closest('[data-car-catalog]');
      if (catBtn) { openInCatalog(catBtn.dataset.carCatalog); return; }
      const prBtn = e.target.closest('[data-open-prices]');
      if (prBtn) {
        const pc = byId[prBtn.dataset.openPrices];
        const p = PRICES[prBtn.dataset.openPrices];
        if (window.VWPricesUI) window.VWPricesUI.focus({ section: pc ? pc.section : 'all', q: pc ? pc.name : '' });
        return;
      }
      const vwBtn = e.target.closest('[data-vw-node]');
      if (vwBtn && window.VWApp && window.VWApp.openNode) window.VWApp.openNode(vwBtn.dataset.vwNode);
    });
  }

  /* ───────────── вкладка «Где и когда» ───────────── */
  function filteredGeo() {
    const list = CARS.filter((c) => {
      if (geo.section !== 'all' && c.section !== geo.section) return false;
      if (geo.category && c.category !== geo.category) return false;
      const st = statusOf(c);
      if (geo.status === 'active' && st.key !== 'active') return false;
      if (geo.status === 'ended' && st.key !== 'ended') return false;
      if (geo.status === 'limited' && st.key !== 'limited') return false;
      return matchHay(c, geo.q);
    });
    const byName = (a, b) => a.name.localeCompare(b.name, 'ru');
    switch (geo.sort) {
      case 'name': list.sort(byName); break;
      case 'newest': list.sort((a, b) => (b.started - a.started) || byName(a, b)); break;
      case 'built': list.sort((a, b) => (a.builtCity || '').localeCompare(b.builtCity || '', 'ru') || byName(a, b)); break;
      case 'dev': list.sort((a, b) => (a.devCity || '').localeCompare(b.devCity || '', 'ru') || byName(a, b)); break;
      default:
        list.sort((a, b) => ((SEC_ORDER[a.section] || 0) - (SEC_ORDER[b.section] || 0)) || (a.started - b.started) || byName(a, b));
    }
    return list;
  }

  function geoRowHtml(c) {
    const st = statusOf(c);
    return `<tr data-car="${esc(c.id)}"${currentCar === c.id ? ' class="is-active"' : ''}>
      <td class="geo-car">
        <div class="geo-name">${esc(c.name)}</div>
        <div class="geo-sub">${secTag(c, true)} ${esc(c.brand)} · ${esc(catLabel(c))}</div>
      </td>
      <td class="geo-years"><b>${esc(yearsShort(c))}</b>${stPill(st)}</td>
      <td class="geo-built">
        <div class="geo-main">${esc(c.plant)}</div>
        <div class="geo-sub">${esc(c.builtCity)}${c.builtCountry ? ', ' + esc(c.builtCountry) : ''}</div>
        ${c.builtNote ? `<div class="geo-note">${esc(c.builtNote)}</div>` : ''}
      </td>
      <td class="geo-dev">
        <div class="geo-main">${esc(c.devCity)}</div>
        <div class="geo-sub">${esc(c.devBy)}</div>
        ${c.devNote ? `<div class="geo-note">${esc(c.devNote)}</div>` : ''}
      </td>
    </tr>`;
  }

  function syncGeoInputs() {
    if (el.geoSearch) el.geoSearch.value = geo.q;
    if (el.geoSearchClear) el.geoSearchClear.hidden = !geo.q;
    if (el.geoSection) el.geoSection.value = geo.section;
    if (el.geoCategory) el.geoCategory.value = geo.category;
    if (el.geoStatus) el.geoStatus.value = geo.status;
    if (el.geoSort) el.geoSort.value = geo.sort;
  }

  function renderGeo() {
    if (!el.geoBody) return;
    const list = filteredGeo();
    el.geoBody.innerHTML = list.map(geoRowHtml).join('');
    if (el.geoCount) el.geoCount.textContent = list.length === CARS.length ? `Все ${CARS.length} автомобилей` : `Показано ${list.length} из ${CARS.length}`;
    if (el.geoTable) el.geoTable.hidden = !list.length;
    if (el.geoEmpty) el.geoEmpty.hidden = list.length > 0;
  }

  function resetGeo() {
    geo.section = 'all'; geo.category = ''; geo.status = 'all'; geo.q = ''; geo.sort = 'default';
    syncGeoInputs();
    renderGeo();
  }

  function bindGeo() {
    if (!el.geoBody) return;
    el.geoSearch.addEventListener('input', () => {
      geo.q = el.geoSearch.value;
      if (el.geoSearchClear) el.geoSearchClear.hidden = !geo.q;
      renderGeo();
    });
    el.geoSearch.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        el.geoSearch.value = ''; geo.q = '';
        if (el.geoSearchClear) el.geoSearchClear.hidden = true;
        renderGeo();
        e.stopPropagation();
      }
    });
    if (el.geoSearchClear) el.geoSearchClear.addEventListener('click', () => {
      el.geoSearch.value = ''; geo.q = '';
      el.geoSearchClear.hidden = true;
      renderGeo();
      el.geoSearch.focus();
    });
    el.geoSection.addEventListener('change', () => { geo.section = el.geoSection.value; renderGeo(); });
    el.geoCategory.addEventListener('change', () => { geo.category = el.geoCategory.value; renderGeo(); });
    el.geoStatus.addEventListener('change', () => { geo.status = el.geoStatus.value; renderGeo(); });
    el.geoSort.addEventListener('change', () => { geo.sort = el.geoSort.value; renderGeo(); });
    if (el.geoReset) el.geoReset.addEventListener('click', resetGeo);
    if (el.geoEmptyReset) el.geoEmptyReset.addEventListener('click', resetGeo);
    el.geoBody.addEventListener('click', (e) => {
      const row = e.target.closest('tr[data-car]');
      if (row) openCar(row.dataset.car);
    });
  }

  /* показать строку в таблице «Где и когда» (при необходимости сбросив фильтры) */
  function showGeoRow(id) {
    const c = byId[id];
    if (!c || !el.geoBody) return false;
    const visible = filteredGeo().some((x) => x.id === id);
    if (!visible) {
      geo.section = 'all'; geo.category = ''; geo.status = 'all'; geo.q = ''; geo.sort = 'default';
      syncGeoInputs();
      renderGeo();
    }
    if (window.VWApp && window.VWApp.showTab) window.VWApp.showTab('geo');
    const row = el.geoBody.querySelector(`tr[data-car="${id}"]`);
    if (row) {
      document.querySelectorAll('#geoBody tr.is-active').forEach((n) => n.classList.remove('is-active'));
      row.classList.add('is-active');
      if (row.scrollIntoView) row.scrollIntoView({ block: 'center', inline: 'nearest' });
      row.classList.remove('is-flash'); void row.offsetWidth; row.classList.add('is-flash');
      setTimeout(() => row.classList.remove('is-flash'), 1900);
    }
    return true;
  }

  /* показать карточку в каталоге и открыть панель */
  function openInCatalog(id, opts) {
    const c = byId[id];
    if (!c || !el.grid) return false;
    opts = opts || {};
    state.section = c.section; state.category = ''; state.q = ''; state.sort = 'default';
    if (window.VWApp && window.VWApp.showTab) window.VWApp.showTab('catalog');
    renderSide();
    renderCatalog(false);
    const card = el.grid.querySelector(`[data-car="${id}"]`);
    if (card) {
      if (card.scrollIntoView) card.scrollIntoView({ block: 'center', inline: 'nearest' });
      card.classList.remove('is-flash'); void card.offsetWidth; card.classList.add('is-flash');
      setTimeout(() => card.classList.remove('is-flash'), 1900);
    }
    if (opts.panel !== false) openCar(id, { flash: true });
    return true;
  }

  function setSearch(q, opts) {
    opts = opts || {};
    if (opts.section) state.section = opts.section;
    state.q = q || '';
    state.category = '';
    if (window.VWApp && window.VWApp.showTab) window.VWApp.showTab('catalog');
    renderSide();
    renderCatalog();
  }

  /* ───────────── запуск ───────────── */
  function init() {
    el.side = $('catSide'); el.grid = $('catGrid'); el.head = $('catHead'); el.empty = $('catEmpty'); el.scroll = $('catScroll');
    el.search = $('catSearch'); el.searchClear = $('catSearchClear'); el.sort = $('catSort');
    el.panel = $('carPanel');
    el.geoBody = $('geoBody'); el.geoCount = $('geoCount'); el.geoEmpty = $('geoEmpty');
    el.geoReset = $('geoReset'); el.geoEmptyReset = $('geoEmptyReset');
    el.geoTable = el.geoBody ? el.geoBody.closest('table') : null;
    el.geoSearch = $('geoSearch'); el.geoSearchClear = $('geoSearchClear');
    el.geoSection = $('geoSection'); el.geoCategory = $('geoCategory'); el.geoStatus = $('geoStatus'); el.geoSort = $('geoSort');
    if (!el.side || !el.grid) return;
    bindCatalog();
    bindPanel();
    bindGeo();
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && currentCar && el.panel && !el.panel.classList.contains('is-hidden')) {
        closeCar();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
      }
    });
    renderSide();
    renderCatalog(false);
    syncInputs();
    renderGeo();
    syncGeoInputs();
  }

  window.VWCatalogUI = {
    openCar, closeCar, openInCatalog, showGeoRow, setSearch, resetCatalog, resetGeo, toast,
    render: () => { renderSide(); renderCatalog(false); renderGeo(); },
    get currentCar() { return currentCar; },
    get state() { return state; },
    get geo() { return geo; },
    yearsShort, secLabel, catLabel,
    cars: CARS, byId, extra: EXTRA
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
