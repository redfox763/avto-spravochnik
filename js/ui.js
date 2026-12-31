/* Автосправочник — интерфейс: вкладки, карточки двигателей и коробок передач VW, чат и связка с каталогом. */
(function () {
  'use strict';
  const { engines, gearboxes, models } = window.VW;
  const Chat = window.VWChat;
  const CatalogUI = window.VWCatalogUI || null;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ccShort = (e) => (e.disp ? `${e.cc} см³` : '—');
  const ccText = (e) => (e.disp ? `${e.cc} см³ (${String(e.disp).replace('.', ',')} л)` : 'нет — электромотор');
  const TYPE_LABEL = { 'робот': 'робот (DSG)', 'механика': 'механика', 'автомат': 'автомат', 'редуктор': 'редуктор' };

  const TABS = ['catalog', 'geo', 'prices'];
  const TAB_HINT = {
    catalog: 'Клик по карточке — подробная информация: годы выпуска, завод, город сборки, разработка, цены, фото и звук',
    geo: 'Где собирали, когда выпускали и где придумали — поиск, фильтры и сортировка по всей таблице',
    prices: 'Цены б/у и новые у дилера, средний ценовой сегмент — фильтры по сегментам и разделам'
  };
  let activeTab = 'catalog';

  const messages = $('messages'), input = $('chatInput'), form = $('chatForm');
  const nodePanel = $('nodePanel'), nodeBackdrop = $('nodeBackdrop');

  const chip = {
    model: (m) => `<button type="button" class="chip chip--model" data-node="model:${esc(m.id)}">${esc(m.short)}</button>`,
    engine: (e) => `<button type="button" class="chip chip--engine" data-node="engine:${esc(e.id)}">${esc(e.name)}</button>`,
    gear: (g) => `<button type="button" class="chip chip--gearbox" data-node="gearbox:${esc(g.id)}">${esc(g.name)}</button>`
  };
  const kv = (pairs) => `<dl class="kv-grid">${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;

  /* ───────────── вкладки ───────────── */
  function showTab(name) {
    if (TABS.indexOf(name) < 0) name = 'catalog';
    if (name !== 'catalog' && CatalogUI && CatalogUI.currentCar) CatalogUI.closeCar();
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
    if (name === 'prices' && window.VWPricesUI) window.VWPricesUI.render();
  }

  /* ───────────── карточка двигателя / коробки / модели VW ───────────── */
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
        if (gs.length) html += `<div class="chip-row">${gs.map(chip.gear).join('')}</div>`;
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
      html += `<div class="car-actions"><button type="button" class="btn btn--accent" data-car-link="${esc(vcar.id)}">Открыть карточку в каталоге: завод, город, фото и звук</button></div>`;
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

  let nodeCur = null;
  let nodeHistory = [];

  function resolveNode(nodeId) {
    const s = String(nodeId || '');
    const k = s.indexOf(':');
    if (k < 0) return null;
    const kind = s.slice(0, k), id = s.slice(k + 1);
    if (kind === 'model') {
      const m = models.find((x) => x.id === id);
      if (!m) return null;
      return {
        kind, ref: m, badge: 'Модель',
        title: m.name, subtitle: `${m.cls} · с ${m.since} года`,
        body: () => modelDetails(m)
      };
    }
    if (kind === 'engine' && engines[id]) {
      const e = engines[id];
      return {
        kind, ref: e, badge: 'Двигатель',
        title: e.name, subtitle: `${e.fuel} · ${e.layout} · ${e.family}`,
        body: () => engineDetails(e)
      };
    }
    if (kind === 'gearbox' && gearboxes[id]) {
      const g = gearboxes[id];
      return {
        kind, ref: g, badge: 'Коробка передач',
        title: g.name,
        subtitle: `${TYPE_LABEL[g.type] || g.type}${g.gears > 1 ? ', ' + g.gears + ' ступеней' : ''}${g.clutch ? ', ' + g.clutch + ' сцепление' : ''}`,
        body: () => gearboxDetails(g)
      };
    }
    return null;
  }

  function renderNode() {
    if (!nodePanel) return false;
    const n = resolveNode(nodeCur);
    if (!n) { closeNode(); return false; }
    const badgeCls = n.kind === 'engine' ? ' badge--engine' : n.kind === 'gearbox' ? ' badge--gearbox' : '';
    nodePanel.innerHTML = `<div class="details__head">
      <div>
        <span class="badge${badgeCls}">${esc(n.badge)}</span>
        <h2>${esc(n.title)}</h2>
        <p>${esc(n.subtitle)}</p>
      </div>
      <div class="node-btns">
        ${nodeHistory.length ? `<button type="button" class="node-back" data-node-back title="Вернуться к предыдущей карточке">← Назад</button>` : ''}
        <button type="button" class="icon-btn" data-node-close title="Закрыть">✕</button>
      </div>
    </div>
    <div class="details__body">${n.body()}</div>`;
    nodePanel.dataset.node = nodeCur;
    nodePanel.classList.remove('is-hidden');
    if (nodeBackdrop) nodeBackdrop.classList.remove('is-hidden');
    const body = nodePanel.querySelector('.details__body');
    if (body) body.scrollTop = 0;
    return true;
  }

  function openNode(nodeId, opts) {
    if (!resolveNode(nodeId)) return false;
    opts = opts || {};
    if (opts.push && nodeCur && nodeCur !== nodeId) nodeHistory.push(nodeCur);
    else if (!opts.back) nodeHistory = [];
    nodeCur = nodeId;
    return renderNode();
  }

  function nodeBack() {
    if (!nodeHistory.length) return false;
    nodeCur = nodeHistory.pop();
    return renderNode();
  }

  function closeNode() {
    nodeCur = null;
    nodeHistory = [];
    if (nodePanel) {
      nodePanel.classList.add('is-hidden');
      nodePanel.innerHTML = '';
      nodePanel.removeAttribute('data-node');
    }
    if (nodeBackdrop) nodeBackdrop.classList.add('is-hidden');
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
    // ответ по каталогу: показываем строку в «Где и когда» или карточку в «Каталоге»
    if (res.priceSeg || res.view === 'prices') {
      if (window.VWPricesUI) window.VWPricesUI.focus({ seg: res.priceSeg || undefined, kind: res.priceKind || undefined, section: res.priceSection || undefined, q: res.priceQ != null ? res.priceQ : '' });
      if (res.car && CatalogUI) CatalogUI.openCar(res.car, { flash: true });
      else if (CatalogUI) CatalogUI.closeCar();
      return;
    }
    if (res.view === 'geo' && res.car && CatalogUI) {
      CatalogUI.showGeoRow(res.car);
    } else if (res.car && CatalogUI) {
      CatalogUI.openInCatalog(res.car, { flash: true });
    } else if ((res.view === 'geo' || res.view === 'catalog') && TABS.indexOf(res.view) >= 0) {
      if (CatalogUI) CatalogUI.closeCar();
      showTab(res.view);
    }
  }

  /* deep links: #tab=catalog|geo, #car=<id>, #geo=<id>, #ask=вопрос, #node=engine:<id> */
  function applyHash() {
    const h = location.hash.replace(/^#/, '');
    if (!h) return;
    const params = new URLSearchParams(h);
    const tab = params.get('tab');
    if (tab && TABS.indexOf(tab) >= 0) showTab(tab);
    if (tab === 'prices' && window.VWPricesUI) {
      const seg = params.get('seg'), kind = params.get('kind'), section = params.get('section');
      if (seg || kind || section) window.VWPricesUI.focus({ seg: seg || undefined, kind: kind || undefined, section: section || undefined, q: '' });
    }
    const node = params.get('node');
    if (node && resolveNode(node)) openNode(node);
    else closeNode();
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
      if (nodeBtn) openNode(nodeBtn.dataset.node);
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
      `<h4>Здравствуйте! Я — автоассистент справочника</h4><p>Помогу с <b>Volkswagen</b> и <b>Audi</b> (модели, поколения, двигатели, коробки, привод), автомобилями <b>СССР, России</b> и <b>спортивными/гоночными машинами</b>: когда выпускались, где их собирали, где придумали, для чего создавались, что чаще ломается, насколько они ликвидны, сколько весят, какова их максимальная скорость и обороты, а также <b>сколько стоят</b> — б/у и новые у дилера.</p><p class="muted">Нажмите на подсказку ниже или напишите свой вопрос. Например: «Что ломается у Audi A4?», «Сколько стоит б/у Passat B5?», «Какая максимальная скорость у Hyundai Solaris?», «Какие обороты у Golf GTI?», «Сколько весит ВАЗ-2107?» или «Какие спортивные машины есть?».</p>`,
      hello.chips
    );
  }

  function buildQuickChips() {
    const quick = [
      'Сколько стоит б/у Passat B5?',
      'Что ломается у Audi A4?',
      'Ликвидный ли Москвич 8?',
      'Какие спортивные машины есть?',
      'Поколения Golf',
      'Чем отличается Passat B5 от B6?',
      'Средний ценовой сегмент',
      'Что ломается у ВАЗ-2107?',
      'Для чего создавалась Нива?',
      'Какие модели Audi есть?',
      'Какая максимальная скорость у Hyundai Solaris?',
      'Какие обороты у Golf GTI?',
      'Сколько весит ВАЗ-2107?'
    ];
    $('chips').innerHTML = quick.map((q) => `<button class="chip" data-ask="${esc(q)}">${esc(q)}</button>`).join('');
    $('chips').addEventListener('click', (e) => {
      const b = e.target.closest('[data-ask]');
      if (b) ask(b.dataset.ask);
    });
  }

  /* ───────────── запуск ───────────── */
  function init() {
    const tabsEl = $('tabs');
    if (tabsEl) {
      tabsEl.addEventListener('click', (e) => {
        const b = e.target.closest('[data-tab]');
        if (b) showTab(b.dataset.tab);
      });
      const cnt = tabsEl.querySelector('[data-tab="catalog"] .tab__count');
      if (cnt && CatalogUI) cnt.textContent = CatalogUI.cars.length;
    }

    if (nodePanel) {
      nodePanel.addEventListener('click', (e) => {
        if (e.target.closest('[data-node-close]')) { closeNode(); return; }
        if (e.target.closest('[data-node-back]')) { nodeBack(); return; }
        const carBtn = e.target.closest('[data-car-link]');
        if (carBtn && CatalogUI) {
          const id = carBtn.dataset.carLink;
          closeNode();
          CatalogUI.openInCatalog(id, { flash: true });
          return;
        }
        const b = e.target.closest('[data-node]');
        if (b) openNode(b.dataset.node, { push: true });
      });
      if (nodeBackdrop) nodeBackdrop.addEventListener('click', closeNode);
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && nodeCur) {
          closeNode();
          e.preventDefault();
          if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        }
      }, true);
    }

    bindChat();
    buildQuickChips();
    welcome();
    showTab('catalog');
    input.focus({ preventScroll: true });
    applyHash();
    window.addEventListener('hashchange', applyHash);
  }

  window.VWApp = {
    showTab, openNode, openGraphNode: openNode, closeNode,
    get tab() { return activeTab; },
    get node() { return nodeCur; }
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
