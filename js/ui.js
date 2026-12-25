/* Автосправочник — интерфейс: вкладки, детали узлов графа VW, чат и связка с каталогом. */
(function () {
  'use strict';
  const { engines, gearboxes, models } = window.VW;
  const G = window.VWGraph, Chat = window.VWChat;
  const CatalogUI = window.VWCatalogUI || null;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ccShort = (e) => (e.disp ? `${e.cc} см³` : '—');
  const ccText = (e) => (e.disp ? `${e.cc} см³ (${String(e.disp).replace('.', ',')} л)` : 'нет — электромотор');
  const TYPE_LABEL = { 'робот': 'робот (DSG)', 'механика': 'механика', 'автомат': 'автомат', 'редуктор': 'редуктор' };

  const TABS = ['graph', 'catalog', 'geo'];
  const TAB_HINT = {
    graph: 'Колесо мыши — масштаб · перетаскивание фона — сдвиг · клик по узлу — характеристики',
    catalog: 'Клик по карточке — подробная информация: годы выпуска, завод, город сборки и разработка',
    geo: 'Где собирали, когда выпускали и где придумали — поиск, фильтры и сортировка по всей таблице'
  };
  let activeTab = 'graph';
  let graphHiddenAtLeastOnce = false;

  const details = $('details'), detailsBody = $('detailsBody'), messages = $('messages');
  const input = $('chatInput'), form = $('chatForm');

  const chip = {
    model: (m) => `<button class="chip chip--model" data-node="model:${m.id}">${esc(m.short)}</button>`,
    engine: (e) => `<button class="chip chip--engine" data-node="engine:${e.id}">${esc(e.name)}</button>`,
    gear: (g) => `<button class="chip chip--gearbox" data-node="gearbox:${g.id}">${esc(g.name)}</button>`
  };
  const kv = (pairs) => `<dl class="kv-grid">${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;

  /* ───────────── вкладки ───────────── */
  function showTab(name) {
    if (TABS.indexOf(name) < 0) name = 'graph';
    if (name !== 'catalog' && CatalogUI && CatalogUI.currentCar) CatalogUI.closeCar();
    if (activeTab === 'graph' && name !== 'graph') graphHiddenAtLeastOnce = true;
    activeTab = name;
    document.querySelectorAll('#tabs .tab').forEach((b) => {
      const on = b.dataset.tab === name;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    TABS.forEach((t) => {
      const v = $('view' + t.charAt(0).toUpperCase() + t.slice(1));
      if (v) v.classList.toggle('is-hidden', t !== name);
    });
    const hint = $('stageHint');
    if (hint) hint.textContent = TAB_HINT[name] || '';
  }

  /* ───────────── панель характеристик узла графа ───────────── */
  const modelsUsingEngine = (eid) => models.filter((m) => m.gens.some((g) => g.eng && g.eng[eid]));
  const modelsUsingGearbox = (gid) => models.filter((m) => m.gens.some((g) => (g.gears || []).includes(gid)));
  const enginesUsingGearbox = (gid) => Object.values(engines).filter((e) => e.gearboxes.includes(gid));

  function modelDetails(m) {
    const eids = [];
    m.gens.forEach((g) => Object.keys(g.eng || {}).forEach((id) => { if (engines[id] && !eids.includes(id)) eids.push(id); }));
    const gids = [];
    m.gens.forEach((g) => (g.gears || []).forEach((id) => { if (gearboxes[id] && !gids.includes(id)) gids.push(id); }));
    let html = `<p class="d-note">${esc(m.desc)}</p>`;
    html += kv([
      ['Класс', esc(m.cls)],
      ['Годы выпуска', 'с ' + esc(m.since)],
      ['Поколений', String(m.gens.length)],
      ['Двигатели', eids.map((id) => chip.engine(engines[id])).join(' ') || '—'],
      ['Коробки', gids.map((id) => chip.gear(gearboxes[id])).join(' ') || '—']
    ]);
    html += `<div class="d-section"><h3>Поколения</h3><div class="gen-list">`;
    m.gens.forEach((g) => {
      html += `<div class="gen"><div class="gen__head"><b>${esc(m.short)} ${esc(g.code)}</b><span class="gen__years">${esc(g.years)}</span></div><div class="gen__body">`;
      if (g.drive) html += `<div class="gen__drive">Привод: ${esc(g.drive)}</div>`;
      if (g.eng) {
        const rows = Object.keys(g.eng).filter((id) => engines[id]).map((id) => {
          const e = engines[id], t = g.eng[id];
          return `<tr><td>${chip.engine(e)}</td><td>${esc(ccShort(e))}</td><td>${esc(t[0])}</td><td>${esc(t[1])} с</td></tr>`;
        }).join('');
        html += `<table class="spec-table"><thead><tr><th>Двигатель</th><th>Объём</th><th>Мощность</th><th>0–100</th></tr></thead><tbody>${rows}</tbody></table>`;
        const gs = (g.gears || []).map((id) => gearboxes[id]).filter(Boolean);
        html += `<div class="chip-row">${gs.map(chip.gear).join('')}</div>`;
      } else {
        html += `<div class="gen__text">${esc(g.text || '')}</div>`;
        if (g.legacyGears) html += `<div class="gen__drive">Коробки: ${esc(g.legacyGears)}</div>`;
      }
      if (g.note) html += `<div class="d-note">${esc(g.note)}</div>`;
      html += `</div></div>`;
    });
    html += `</div></div>`;
    const vcar = CatalogUI && CatalogUI.cars.find((c) => c.section === 'vw' && c.vw === m.id);
    if (vcar) {
      html += `<div class="car-actions"><button type="button" class="btn" data-car-link="${esc(vcar.id)}">Где и когда: завод, город, годы</button></div>`;
    }
    html += `<p class="d-note">Данные справочные: комплектации зависят от рынка и года выпуска.</p>`;
    return html;
  }

  function engineDetails(e) {
    let html = `<p class="d-note">${esc(e.desc)}</p>`;
    html += kv([
      ['Объём', esc(ccText(e))], ['Компоновка', esc(e.layout)], ['Топливо', esc(e.fuel)],
      ['Мощность', esc(e.power)], ['Крутящий момент', esc(e.torque)], ['Расход', esc(e.consumption)],
      ['Семейство', esc(e.family)], ['Годы', esc(e.years)]
    ]);
    const gs = e.gearboxes.map((id) => gearboxes[id]).filter(Boolean);
    html += `<div class="d-section"><h3>Коробки передач</h3><div class="chip-row">${gs.map(chip.gear).join('')}</div></div>`;
    const usage = [];
    models.forEach((m) => {
      const rows = [];
      m.gens.forEach((g) => { if (g.eng && g.eng[e.id]) rows.push(`${g.code} (${g.years}) — ${g.eng[e.id][0]} л.с.`); });
      if (rows.length) usage.push(`<li><b>${esc(m.short)}</b>: ${esc(rows.join('; '))}</li>`);
    });
    html += `<div class="d-section"><h3>Где встречается</h3><ul class="d-list">${usage.join('')}</ul></div>`;
    return html;
  }

  function gearboxDetails(g) {
    let html = `<p class="d-note">${esc(g.desc)}</p>`;
    const pairs = [['Тип', esc(TYPE_LABEL[g.type] || g.type)], ['Ступеней', String(g.gears)]];
    if (g.clutch) pairs.push(['Сцепление', esc(g.clutch)]);
    pairs.push(['Макс. момент', esc(g.torqueMax)]);
    html += kv(pairs);
    const ms = modelsUsingGearbox(g.id), es = enginesUsingGearbox(g.id);
    html += `<div class="d-section"><h3>Модели (${ms.length})</h3><div class="chip-row">${ms.map(chip.model).join('')}</div></div>`;
    html += `<div class="d-section"><h3>Двигатели (${es.length})</h3><div class="chip-row">${es.map(chip.engine).join('')}</div></div>`;
    return html;
  }

  function openDetails(nodeId) {
    const n = G.getNode(nodeId);
    if (!n) return;
    const r = n.ref;
    const badge = $('detailsBadge');
    badge.className = 'badge';
    if (n.kind === 'model') {
      badge.textContent = 'Модель';
      $('detailsTitle').textContent = r.name;
      $('detailsSubtitle').textContent = `${r.cls} · с ${r.since} года`;
      detailsBody.innerHTML = modelDetails(r);
    } else if (n.kind === 'engine') {
      badge.classList.add('badge--engine');
      badge.textContent = 'Двигатель';
      $('detailsTitle').textContent = r.name;
      $('detailsSubtitle').textContent = `${r.fuel} · ${r.layout} · ${r.family}`;
      detailsBody.innerHTML = engineDetails(r);
    } else {
      badge.classList.add('badge--gearbox');
      badge.textContent = 'Коробка передач';
      $('detailsTitle').textContent = r.name;
      $('detailsSubtitle').textContent = `${TYPE_LABEL[r.type] || r.type}${r.gears > 1 ? ', ' + r.gears + ' ступеней' : ''}${r.clutch ? ', ' + r.clutch + ' сцепление' : ''}`;
      detailsBody.innerHTML = gearboxDetails(r);
    }
    details.classList.remove('is-hidden');
    detailsBody.scrollTop = 0;
    const stageW = $('stage').clientWidth;
    G.setInset(stageW > 880 ? 452 : 0);
  }

  function closeDetails() { details.classList.add('is-hidden'); G.setInset(0); }

  function openGraphNode(nodeId) {
    if (!G.getNode(nodeId)) return false;
    showTab('graph');
    openDetails(nodeId);
    G.selectNode(nodeId);
    return true;
  }

  /* ───────────── чат ───────────── */
  function scrollChat() { messages.scrollTop = messages.scrollHeight; }

  function addUser(text) {
    const el = document.createElement('div');
    el.className = 'msg msg--user';
    el.innerHTML = `<div class="bubble">${esc(text)}</div>`;
    messages.appendChild(el);
    scrollChat();
  }

  function addBot(html, chips, withChips) {
    const el = document.createElement('div');
    el.className = 'msg msg--bot';
    let inner = `<div class="bubble">${html}</div>`;
    if (withChips !== false && chips && chips.length) {
      inner += `<div class="msg__chips">${chips.map((c) => `<button class="chip chip--go" data-ask="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
    }
    el.innerHTML = inner;
    messages.appendChild(el);
    scrollChat();
    return el;
  }

  function addTyping() {
    const el = document.createElement('div');
    el.className = 'msg msg--bot';
    el.innerHTML = `<div class="bubble"><span class="typing"><i></i><i></i><i></i></span></div>`;
    messages.appendChild(el);
    scrollChat();
    return el;
  }

  let busy = false;
  let chatGen = 0;
  function ask(text) {
    const q = String(text || '').trim();
    if (!q || busy) return;
    busy = true;
    const gen = chatGen;
    addUser(q);
    input.value = '';
    const typing = addTyping();
    setTimeout(() => {
      if (gen !== chatGen) return; // диалог очистили, пока готовился ответ
      let res;
      try { res = Chat.answer(q); } catch (err) {
        res = { html: '<p>Не получилось обработать вопрос. Попробуйте переформулировать.</p>', focus: [], chips: [] };
        if (window.console) console.error(err);
      }
      typing.remove();
      addBot(res.html, res.chips);
      applyAnswer(res, q);
      busy = false;
      input.focus({ preventScroll: true });
    }, 240);
  }

  function applyAnswer(res, question) {
    const nq = Chat.norm(question || '');
    const generic = /^(какие|список|что такое|что есть|что ты|сколько|как пользоваться|помощь|перечисли|где и когда)/.test(nq);

    // 1) ответ по каталогу: показываем строку в «Где и когда» или карточку в «Каталоге»
    if (res.view === 'geo' && res.car && CatalogUI) {
      CatalogUI.showGeoRow(res.car);
    } else if (res.car && CatalogUI) {
      CatalogUI.openInCatalog(res.car, { flash: true });
    } else if ((res.view === 'geo' || res.view === 'catalog') && TABS.indexOf(res.view) >= 0) {
      if (CatalogUI) CatalogUI.closeCar();
      showTab(res.view);
    }

    // 2) ответ по графу VW: подсветка узлов
    const focus = (res.focus || []).filter(Boolean);
    if (!focus.length) { G.clearHighlight(); return; }
    if (!generic) showTab('graph');
    const openPrimary = focus.length <= 8 && !(generic && focus.length > 4);
    if (openPrimary) {
      const primary = focus.find((id) => id.startsWith('model:')) || focus[0];
      if (primary && G.getNode(primary)) openDetails(primary); else closeDetails();
    } else {
      closeDetails();
    }
    G.focusNodes(focus, { pulse: true, maxK: focus.length > 12 ? 0.7 : 0.95 });
  }

  /* deep links: #tab=catalog|geo|graph, #car=<id>, #geo=<id>, #ask=вопрос, #node=model:golf, #fit=1 */
  function applyHash() {
    const h = location.hash.replace(/^#/, '');
    if (!h) return;
    const params = new URLSearchParams(h);
    const tab = params.get('tab');
    if (tab && TABS.indexOf(tab) >= 0) showTab(tab);
    if (params.get('fit')) { showTab('graph'); G.fitAll(false); }
    const node = params.get('node');
    if (node && G.getNode(node)) { showTab('graph'); openDetails(node); G.selectNode(node); }
    const car = params.get('car');
    if (car && CatalogUI && CatalogUI.byId[car]) CatalogUI.openInCatalog(car, { flash: true });
    const geoCar = params.get('geo');
    if (geoCar && CatalogUI && CatalogUI.byId[geoCar]) CatalogUI.showGeoRow(geoCar);
    const q = params.get('ask');
    if (q) ask(q);
  }

  function bindChat() {
    form.addEventListener('submit', (e) => { e.preventDefault(); ask(input.value); });
    messages.addEventListener('click', (e) => {
      const askBtn = e.target.closest('[data-ask]');
      if (askBtn) { ask(askBtn.dataset.ask); return; }
      const carBtn = e.target.closest('[data-car]');
      if (carBtn && CatalogUI) { CatalogUI.openInCatalog(carBtn.dataset.car, { flash: true }); return; }
      const nodeBtn = e.target.closest('[data-node]');
      if (nodeBtn) openGraphNode(nodeBtn.dataset.node);
    });
    $('chatClear').addEventListener('click', () => {
      chatGen++;
      messages.innerHTML = '';
      busy = false;
      welcome();
    });
  }

  function welcome() {
    const hello = Chat.answer('');
    addBot(
      `<h4>Здравствуйте! Я — автоассистент справочника</h4><p>Помогу с <b>Volkswagen</b> (модели, двигатели, коробки, поколения), а также с автомобилями <b>СССР и России</b>: когда выпускались, где их собирали и где придумали.</p><p class="muted">Нажмите на подсказку ниже или напишите свой вопрос. Например: «Когда выпускался ВАЗ-2107?», «Где собирали Москвич-412?» или «Какой объём у Golf 2.0 TSI?».</p>`,
      hello.chips
    );
  }

  function buildQuickChips() {
    const quick = [
      'Когда выпускался ВАЗ-2107?',
      'Где собирали Москвич-412?',
      'Где придумали Ниву?',
      'Какой объём у Golf 2.0 TSI?',
      'Какая коробка у Passat B8?',
      'Двигатели Tiguan',
      'Сравни Golf и Passat'
    ];
    $('chips').innerHTML = quick.map((q) => `<button class="chip" data-ask="${esc(q)}">${esc(q)}</button>`).join('');
    $('chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ask]');
      if (b) ask(b.dataset.ask);
    });
  }

  /* ───────────── запуск ───────────── */
  function init() {
    G.init({
      onSelect: (id) => { openDetails(id); },
      onEmpty: () => { G.clearHighlight(); closeDetails(); }
    });

    const tabsEl = $('tabs');
    if (tabsEl) {
      tabsEl.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tab]');
        if (b) showTab(b.dataset.tab);
      });
      const cnt = tabsEl.querySelector('[data-tab="catalog"] .tab__count');
      if (cnt && CatalogUI) cnt.textContent = CatalogUI.cars.length;
    }

    $('btnFit').addEventListener('click', () => { showTab('graph'); G.fitAll(true); });
    $('btnZoomIn').addEventListener('click', () => G.zoomBy(1.25));
    $('btnZoomOut').addEventListener('click', () => G.zoomBy(1 / 1.25));
    $('btnZoomReset').addEventListener('click', () => G.resetView());
    $('detailsClose').addEventListener('click', () => { closeDetails(); G.clearHighlight(); });

    detailsBody.addEventListener('click', (e) => {
      const carBtn = e.target.closest('[data-car-link]');
      if (carBtn && CatalogUI) { CatalogUI.openInCatalog(carBtn.dataset.carLink, { flash: true }); return; }
      const b = e.target.closest('[data-node]');
      if (!b) return;
      const id = b.dataset.node;
      if (G.getNode(id)) { openDetails(id); G.selectNode(id); }
    });

    // не даём «+»/«−» в полях поиска и списках масштабировать скрытый граф
    window.addEventListener('keydown', (e) => {
      const t = e.target;
      if (!t || !t.tagName) return;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT') {
        if (e.key === '+' || e.key === '-' || e.key === '=' || e.key === '_') e.stopPropagation();
      }
    }, true);

    bindChat();
    buildQuickChips();
    welcome();
    showTab('graph');
    input.focus({ preventScroll: true });
    applyHash();
    window.addEventListener('hashchange', applyHash);
  }

  window.VWApp = {
    showTab, openGraphNode,
    get tab() { return activeTab; },
    get graphWasHidden() { return graphHiddenAtLeastOnce; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
