/* Автосправочник — локальный ассистент: разбор вопросов и ответы по базе.
   Работает полностью офлайн, без AI и внешних запросов. */
(function () {
  'use strict';

  const { engines, gearboxes, models } = window.VW;
  const ENGINES = Object.values(engines);
  const GEARBOXES = Object.values(gearboxes);
  const MODEL_COUNT = models.length, ENGINE_COUNT = ENGINES.length, GEARBOX_COUNT = GEARBOXES.length;

  /* ───────────── утилиты ───────────── */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\u00a0/g, ' ').replace(/(\d),(\d)/g, '$1.$2').replace(/\s+/g, ' ').trim();
  const divider = '<div class="answer-divider"></div>';
  const ccText = (e) => (e.disp ? `${e.cc} см³ (${String(e.disp).replace('.', ',')} л)` : 'нет — электромотор');
  const ccShort = (e) => (e.disp ? `${e.cc} см³` : '—');
  const gearMeta = (g) => {
    if (g.type === 'редуктор') return 'одноступенчатый редуктор';
    return `${g.type}, ${g.gears} ${g.gears === 1 ? 'ступень' : 'ступеней'}${g.clutch ? ', ' + g.clutch + ' сцепление' : ''}`;
  };
  const TYPE_LABEL = { 'робот': 'робот (DSG)', 'механика': 'механика', 'автомат': 'автомат', 'редуктор': 'редуктор' };

  const chipModel = (m) => `<button class="chip chip--model" data-node="model:${m.id}">${esc(m.short)}</button>`;
  const chipEngine = (e) => `<button class="chip chip--engine" data-node="engine:${e.id}">${esc(e.name)}</button>`;
  const chipGear = (g) => `<button class="chip chip--gearbox" data-node="gearbox:${g.id}">${esc(g.name)}</button>`;
  const chipRow = (arr) => `<div class="chip-row">${arr.join('')}</div>`;

  /* ───────────── поиск сущностей ───────────── */
  const ORD = { 'перв': 1, 'втор': 2, 'трет': 3, 'четверт': 4, 'пят': 5, 'шест': 6, 'седьм': 7, 'восьм': 8, 'девят': 9 };

  function findModels(n) {
    return models.filter((m) => m.aliases.some((a) => n.includes(a)));
  }

  function findGen(model, n) {
    // 1) явные алиасы поколения (самый длинный)
    let best = null;
    for (const g of model.gens) {
      for (const a of (g.aliases || [])) {
        if (n.includes(a) && (!best || a.length > best.a.length)) best = { g, a };
      }
    }
    if (best) return best.g;

    // 2) номер поколения: mk7 / мк7 / «7 поколение» / «седьмого поколения» / «golf 7»
    let num = null;
    let m = n.match(/(?:mk|мк)\s*([1-9])\b/);
    if (m) num = +m[1];
    if (!num) { m = n.match(/\b([1-9])\s*(?:-?\s*(?:го|е|ое|ый|ом|я))?\s+поколен/); if (m) num = +m[1]; }
    if (!num && /поколен/.test(n)) {
      for (const k in ORD) { if (n.includes(k)) { num = ORD[k]; break; } }
    }
    if (!num) {
      for (const a of model.aliases) {
        if (!a || /[.*+?^${}()|[\]\\]/.test(a)) continue;
        const idx = n.indexOf(a);
        if (idx < 0) continue;
        const after = n.slice(idx + a.length);
        const mm = after.match(/^\s*(?:mk|мк)?\s*([1-9])(?![0-9.])/);
        if (mm) { num = +mm[1]; break; }
      }
    }
    if (!num) return null;
    return model.gens.find((g) => {
      const d = (g.code.match(/\d+/) || [])[0];
      return d === String(num) || (g.aliases || []).includes(num + ' поколен');
    }) || null;
  }

  function parseEngineQuery(n) {
    let disp = null;
    let m = n.match(/(?:^|[^0-9.])([1-6])\.([0-9])(?![0-9])/);
    if (m) disp = parseFloat(m[1] + '.' + m[2]);
    if (disp === null) {
      m = n.match(/\b([1-6](?:[.,][0-9])?)\s*литр/);
      if (m) disp = parseFloat(m[1].replace(',', '.'));
    }
    const badges = [];
    if (/tsi|tfsi|тси|тsi/.test(n)) badges.push('tsi');
    if (/tdi|тди|дизел/.test(n)) badges.push('tdi');
    if (/mpi|атмосфер/.test(n)) badges.push('mpi');
    if (/vr6|вр6/.test(n)) badges.push('vr6');
    if (/(?:^|[^a-zа-я0-9])v\s?6(?![a-z0-9])|(?:^|[^a-zа-я0-9])в\s?6(?![a-z0-9])/.test(n)) badges.push('v6');
    if (/(?:^|[^a-zа-я0-9])v\s?8(?![a-z0-9])|(?:^|[^a-zа-я0-9])в\s?8(?![a-z0-9])/.test(n)) badges.push('v8');
    if (/(?:^|[^a-zа-я0-9])v\s?10(?![a-z0-9])|(?:^|[^a-zа-я0-9])в\s?10(?![a-z0-9])/.test(n)) badges.push('v10');
    if (/электр|\bev\b/.test(n)) badges.push('электро');
    return { disp, badges };
  }

  function matchEngines(q) {
    if (q.disp === null && q.badges.length === 0) return [];
    return ENGINES.filter((e) => {
      if (q.disp !== null && e.disp !== q.disp) return false;
      if (q.badges.length && !q.badges.some((b) => e.badges.includes(b))) return false;
      return true;
    });
  }

  function parseGearQuery(n) {
    const ids = [];
    [['dq400e', /dq\s*400/], ['dq500', /dq\s*500/], ['dq381', /dq\s*381/], ['dq250', /dq\s*250/], ['dq200', /dq\s*200/]]
      .forEach(([id, re]) => { if (re.test(n)) ids.push(id); });
    const types = [];
    if (/dsg|дсг|робот|преселектив|s-tronic/.test(n)) types.push('робот');
    if (/мкпп|механик|механикой|ручн(?:ая|ой) коробк|\bmanual\b/.test(n)) types.push('механика');
    if (/акпп|автомат|aisin|гидроавтомат|типтроник/.test(n)) types.push('автомат');
    if (/редуктор/.test(n)) types.push('редуктор');
    if (!ids.length) {
      const nm = n.match(/(\d{1,2})\s*[- ]?\s*(?:ст|ступ)[а-я]*/);
      if (nm) {
        const num = nm[1];
        if (types.includes('автомат')) { if (num === '6') ids.push('at6'); if (num === '8') ids.push('at8'); if (num === '10') ids.push('at10'); }
        if (types.includes('механика')) { if (num === '5') ids.push('mt5'); if (num === '6') ids.push('mt6'); }
      }
    }
    return { ids: [...new Set(ids)], types: [...new Set(types)] };
  }

  function intents(n) {
    return {
      cc: /объем|обьем|литраж|кубатур|сколько литров|сколько кубов/.test(n),
      power: /мощност|лошадин|лошад|(?:^|\s)л\.?\s*с\.?(?![а-яa-z])|крутящ|момент|разгон|динамик|быстре|до сотни|0-100|0 - 100|сколько едет|самы[йм].*(мощн|быстр)/.test(n),
      fuel: /расход|топлив|аппетит|\bбак\b|запас хода|батаре/.test(n),
      gear: /коробк|кпп|трансмисс|передач|dsg|дсг|робот|механик|автомат|акпп|редуктор/.test(n),
      drive: /привод|4motion|4 motion|полнопривод|переднепривод|заднепривод/.test(n),
      years: /поколен|выпуска|годы|годов|с какого|по какой|когда (?:выпускал|появил|начал|снял)/.test(n),
      all: /характеристик|все о|все про|расскажи|описан|подробн|спецификац|что за|что такое|поведай|информац/.test(n)
    };
  }

  /* ───────────── доступность в модели ───────────── */
  const mappedGens = (model) => model.gens.filter((g) => g.eng);

  function modelEngineIds(model, gens) {
    const ids = [];
    (gens || mappedGens(model)).forEach((g) => Object.keys(g.eng || {}).forEach((id) => {
      if (engines[id] && !ids.includes(id)) ids.push(id);
    }));
    return ids.sort((a, b) => engines[a].disp - engines[b].disp);
  }

  function modelGearboxIds(gens) {
    const ids = [];
    gens.forEach((g) => (g.gears || []).forEach((id) => { if (gearboxes[id] && !ids.includes(id)) ids.push(id); }));
    return ids;
  }

  const availableGearboxes = (model, gen) => modelGearboxIds(gen ? [gen] : mappedGens(model)).map((id) => gearboxes[id]);

  function filterGearboxes(list, gq) {
    if (gq.ids.length) return list.filter((g) => gq.ids.includes(g.id));
    if (gq.types.length) return list.filter((g) => gq.types.includes(g.type));
    return list;
  }

  function gearboxesForEngine(model, gen, eid) {
    const e = engines[eid];
    const gens = gen ? [gen] : mappedGens(model).filter((g) => g.eng && g.eng[eid]);
    const arr = [];
    gens.forEach((g) => (g.gears || []).forEach((gid) => {
      if (e.gearboxes.includes(gid) && !arr.includes(gid)) arr.push(gid);
    }));
    if (!arr.length) e.gearboxes.forEach((gid) => { if (gearboxes[gid] && !arr.includes(gid)) arr.push(gid); });
    return arr.map((id) => gearboxes[id]);
  }

  function occurrences(model, genFilter, eid) {
    const out = [];
    (genFilter ? [genFilter] : model.gens).forEach((g) => {
      if (g.eng && g.eng[eid]) out.push({ gen: g, power: g.eng[eid][0], accel: g.eng[eid][1] });
    });
    return out;
  }

  const modelsUsingEngine = (eid) => models.filter((m) => m.gens.some((g) => g.eng && g.eng[eid]));
  const enginesUsingGearbox = (gid) => ENGINES.filter((e) => e.gearboxes.includes(gid));
  const modelsUsingGearbox = (gid) => models.filter((m) => m.gens.some((g) => (g.gears || []).includes(gid)));

  /* ───────────── отрисовка: двигатели и КПП ───────────── */
  function kv(pairs) {
    return `<dl class="kv-grid">${pairs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${v}</dd>`).join('')}</dl>`;
  }

  function gearBullets(list, withDesc) {
    return `<ul class="gear-bullets">${list.map((g) => {
      const extra = g.torqueMax && g.torqueMax !== '—' ? `, ${esc(g.torqueMax)}` : '';
      return `<li>${chipGear(g)} — ${esc(gearMeta(g))}${extra}${withDesc ? '. ' + esc(g.desc) : ''}</li>`;
    }).join('')}</ul>`;
  }

  function engineSpecPairs(e) {
    return [
      ['Объём', esc(ccText(e))],
      ['Компоновка', esc(e.layout)],
      ['Топливо', esc(e.fuel)],
      ['Мощность', esc(e.power)],
      ['Крутящий момент', esc(e.torque)],
      ['Расход', esc(e.consumption)],
      ['Семейство', esc(e.family + ', ' + e.years)]
    ];
  }

  function engineCard(e, it, gq, hasG) {
    const ms = modelsUsingEngine(e.id);
    let html = `<h4>${esc(e.name)} <span class="muted">· ${esc(e.fuel)}, ${esc(e.layout)}</span></h4>`;
    const leads = [];
    if (it.cc) leads.push(`<b>Объём двигателя ${esc(e.name)} — ${esc(ccText(e))}.</b>`);
    if (it.power) leads.push(`<b>Мощность:</b> ${esc(e.power)}, крутящий момент — ${esc(e.torque)}.`);
    if (leads.length) html += `<p>${leads.join(' ')}</p>`;
    html += kv(engineSpecPairs(e));
    html += `<p>${esc(e.desc)}</p>`;
    let gs = e.gearboxes.map((id) => gearboxes[id]).filter(Boolean);
    if (hasG) { const f = filterGearboxes(gs, gq); if (f.length) gs = f; }
    html += `<p><b>${hasG ? 'Подходящие коробки передач' : 'Коробки передач'}:</b></p>` + gearBullets(gs, hasG);
    html += `<p><b>Модели с этим мотором (${ms.length}):</b></p>` + chipRow(ms.map(chipModel));
    return { html, focus: ['engine:' + e.id, ...gs.map((g) => 'gearbox:' + g.id)] };
  }

  function engineInModelBlock(model, gen, e, it, gq, hasG) {
    const occ = occurrences(model, gen, e.id);
    const genPart = gen ? ' ' + gen.code : '';
    let gs = gearboxesForEngine(model, gen, e.id);
    let notAvail = false;
    if (hasG) {
      const f = filterGearboxes(gs, gq);
      if (f.length) gs = f; else notAvail = true;
    }
    let html = `<h4>${esc(model.short)}${esc(genPart)} — ${esc(e.name)}</h4>`;
    const leads = [];
    if (it.cc) leads.push(`<b>Объём двигателя ${esc(e.name)} — ${esc(ccText(e))}.</b>`);
    if (it.power) leads.push(`<b>Мощность ${esc(e.name)}:</b> ${esc(e.power)}; у ${esc(model.short)}${esc(genPart)} — ${esc([...new Set(occ.map((o) => o.power))].join('; '))}.`);
    if (hasG && !notAvail) leads.push(`<b>${esc(e.name)} у ${esc(model.short)}${esc(genPart)} ставится с коробками:</b>`);
    if (leads.length) html += `<p>${leads.join(' ')}</p>`;
    if (notAvail) html += `<p class="muted">Указанная коробка в базе не сочетается с ${esc(e.name)} у ${esc(model.short)}${esc(genPart)} — ниже все доступные варианты.</p>`;
    html += kv(engineSpecPairs(e));
    if (occ.length === 1) {
      const o = occ[0];
      html += `<p><b>${esc(model.short)} ${esc(o.gen.code)} (${esc(o.gen.years)}):</b> ${esc(o.power)} л.с., 0–100 за ${esc(o.accel)} с.</p>`;
    } else if (occ.length > 1) {
      html += `<p><b>Где встречается у ${esc(model.short)}:</b></p><ul>` +
        occ.map((o) => `<li><b>${esc(o.gen.code)}</b> (${esc(o.gen.years)}): ${esc(o.power)} л.с., 0–100 за ${esc(o.accel)} с</li>`).join('') + '</ul>';
    }
    if (hasG && !notAvail) html += gearBullets(gs, true);
    else html += `<p><b>Коробки передач:</b> ${gs.map(chipGear).join(' ')}</p>`;
    html += `<p class="muted">${esc(e.desc)}</p>`;
    return { html, focus: ['model:' + model.id, 'engine:' + e.id, ...gs.map((g) => 'gearbox:' + g.id)] };
  }

  function gearboxForModelAnswer(model, gen, list, gq) {
    const genPart = gen ? ' ' + gen.code : '';
    let html = `<h4>${esc(model.short)}${esc(genPart)} — коробки передач</h4>`;
    if (gen) html += `<p class="muted">Поколение ${esc(gen.code)} (${esc(gen.years)}) комплектовалось:</p>`;
    else html += `<p class="muted">В поколениях ${esc(model.short)} с подробными данными встречаются такие КПП:</p>`;
    html += gearBullets(list, true);
    const genFocus = gen ? [] : [];
    return { html, focus: ['model:' + model.id, ...list.map((g) => 'gearbox:' + g.id), ...genFocus] };
  }

  function gearCard(g) {
    const ms = modelsUsingGearbox(g.id), es = enginesUsingGearbox(g.id);
    let html = `<h4>${esc(g.name)} <span class="muted">· ${esc(TYPE_LABEL[g.type] || g.type)}</span></h4>`;
    const pairs = [['Тип', esc(TYPE_LABEL[g.type] || g.type)], ['Ступеней', String(g.gears)]];
    if (g.clutch) pairs.push(['Сцепление', esc(g.clutch)]);
    pairs.push(['Макс. момент', esc(g.torqueMax)]);
    html += kv(pairs);
    html += `<p>${esc(g.desc)}</p>`;
    html += `<p><b>Модели (${ms.length}):</b></p>` + chipRow(ms.map(chipModel));
    html += `<p><b>Двигатели с этой КПП (${es.length}):</b></p>` + chipRow(es.map(chipEngine));
    return { html, focus: ['gearbox:' + g.id] };
  }

  function gearTypeCardsAnswer(list, rawTypes) {
    const label = rawTypes.map((t) => TYPE_LABEL[t] || t).join(' / ');
    let html = `<h4>${esc(label)} <span class="muted">· типов в базе: ${list.length}</span></h4>`;
    html += list.map((g) => {
      const ms = modelsUsingGearbox(g.id);
      let b = `<p><b>${esc(g.name)}</b> — ${esc(gearMeta(g))}${g.torqueMax && g.torqueMax !== '—' ? ', ' + esc(g.torqueMax) : ''}.</p>`;
      b += `<p>${esc(g.desc)}</p>`;
      b += `<p><b>Модели (${ms.length}):</b></p>` + chipRow(ms.map(chipModel));
      return b;
    }).join(divider);
    return { html, focus: list.map((g) => 'gearbox:' + g.id) };
  }

  /* ───────────── отрисовка: модели и поколения ───────────── */
  function followUpModel(model, gen) {
    return gen
      ? [`Коробки ${model.short} ${gen.code}`, `Объём ${model.short} ${gen.code}`, `Мощность ${model.short} ${gen.code}`]
      : [`Двигатели ${model.short}`, `Коробки ${model.short}`, `Привод ${model.short}`, `Поколения ${model.short}`];
  }

  function modelSummary(model) {
    const eids = modelEngineIds(model);
    const gids = modelGearboxIds(mappedGens(model));
    const drives = [...new Set(mappedGens(model).map((g) => g.drive).filter(Boolean))];
    let html = `<h4>${esc(model.name)} <span class="muted">· ${esc(model.cls.toLowerCase())}, с ${esc(model.since)}</span></h4>`;
    html += `<p>${esc(model.desc)}</p>`;
    html += `<p><b>Поколения (${model.gens.length}):</b> ${model.gens.map((g) => `${esc(g.code)} (${esc(g.years)})`).join(', ')}.</p>`;
    html += `<p><b>Двигатели (${eids.length}):</b></p>` + chipRow(eids.map((id) => chipEngine(engines[id])));
    html += `<p><b>Коробки передач (${gids.length}):</b></p>` + chipRow(gids.map((id) => chipGear(gearboxes[id])));
    if (drives.length) html += `<p><b>Привод:</b> ${esc(drives.join('; '))}</p>`;
    const mg = mappedGens(model)[0];
    let ex = '';
    if (mg) { const na = (mg.aliases || []).find((a) => /\d поколен/.test(a)); ex = na ? na.replace('поколен', 'поколение') : mg.code; }
    html += `<p class="muted">Нажмите на чип, чтобы открыть подробную карточку двигателя или коробки${ex ? `, или спросите, например: «${esc(model.short)} ${esc(ex)}»` : ''}.</p>`;
    return { html, focus: ['model:' + model.id], chips: followUpModel(model, null) };
  }

  function genAnswer(model, gen) {
    const eids = Object.keys(gen.eng || {}).filter((id) => engines[id]);
    const rows = eids.map((id) => {
      const e = engines[id], t = gen.eng[id];
      return `<tr><td>${chipEngine(e)}</td><td>${esc(ccShort(e))}</td><td>${esc(t[0])}</td><td>${esc(t[1])} с</td></tr>`;
    }).join('');
    const gs = (gen.gears || []).map((id) => gearboxes[id]).filter(Boolean);
    let html = `<h4>${esc(model.short)} ${esc(gen.code)} <span class="muted">· ${esc(gen.years)}</span></h4>`;
    html += `<p>${esc(model.name)}${gen.drive ? `. <b>Привод:</b> ${esc(gen.drive)}` : ''}.</p>`;
    html += `<p><b>Двигатели:</b></p><table class="spec-table"><thead><tr><th>Двигатель</th><th>Объём</th><th>Мощность</th><th>0–100</th></tr></thead><tbody>${rows}</tbody></table>`;
    html += `<p><b>Коробки передач:</b> ${gs.map(chipGear).join(' ')}</p>`;
    if (gen.note) html += `<p class="muted">${esc(gen.note)}</p>`;
    return { html, focus: ['model:' + model.id, ...eids.map((id) => 'engine:' + id), ...gs.map((g) => 'gearbox:' + g.id)], chips: followUpModel(model, gen) };
  }

  function legacyGenAnswer(model, gen) {
    let html = `<h4>${esc(model.short)} ${esc(gen.code)} <span class="muted">· ${esc(gen.years)}</span></h4>`;
    html += `<p><b>Двигатели:</b> ${esc(gen.text)}</p>`;
    if (gen.legacyGears) html += `<p><b>Коробки передач:</b> ${esc(gen.legacyGears)}</p>`;
    html += `<p class="muted">По этому поколению в базе приведены краткие данные. Постепенно добавляйте детализацию — или спросите про более новые поколения ${esc(model.short)}.</p>`;
    return { html, focus: ['model:' + model.id], chips: followUpModel(model, null) };
  }

  function driveAnswer(model, gen) {
    if (gen) {
      if (!gen.drive) return legacyGenAnswer(model, gen);
      return {
        html: `<h4>${esc(model.short)} ${esc(gen.code)} — привод</h4><p><b>Привод:</b> ${esc(gen.drive)}.</p><p class="muted">Поколение ${esc(gen.code)}, ${esc(gen.years)}.</p>`,
        focus: ['model:' + model.id], chips: followUpModel(model, gen)
      };
    }
    const mg = mappedGens(model);
    const parts = mg.map((g) => `${g.code} — ${g.drive || 'н/д'}`);
    return {
      html: `<h4>${esc(model.short)} — привод</h4><p>${parts.map((p) => `<b>${esc(p.split(' — ')[0])}:</b> ${esc(p.split(' — ')[1])}`).join(' · ')}</p><p class="muted">В поколениях с подробными данными.</p>`,
      focus: ['model:' + model.id], chips: followUpModel(model, null)
    };
  }

  function enginesTableAnswer(model, gen, mode) {
    const ids = modelEngineIds(model, gen ? [gen] : null);
    const gp = gen ? ' ' + gen.code : '';
    const titles = { cc: 'объёмы двигателей', fuel: 'расход топлива', power: 'мощность и динамика' };
    let html = `<h4>${esc(model.short)}${esc(gp)} — ${titles[mode]}</h4>`;
    let head, rows;
    if (mode === 'cc') {
      head = '<tr><th>Двигатель</th><th>Объём</th><th>Топливо</th><th>Мощность</th></tr>';
      rows = ids.map((id) => { const e = engines[id]; return `<tr><td>${chipEngine(e)}</td><td>${esc(ccShort(e))}</td><td>${esc(e.fuel)}</td><td>${esc(e.power)}</td></tr>`; }).join('');
    } else if (mode === 'fuel') {
      head = '<tr><th>Двигатель</th><th>Топливо</th><th>Расход</th></tr>';
      rows = ids.map((id) => { const e = engines[id]; return `<tr><td>${chipEngine(e)}</td><td>${esc(e.fuel)}</td><td>${esc(e.consumption)}</td></tr>`; }).join('');
    } else {
      head = '<tr><th>Двигатель</th><th>Мощность у модели</th><th>0–100</th></tr>';
      rows = ids.map((id) => {
        const occ = occurrences(model, gen, id);
        const p = [...new Set(occ.map((o) => o.power))].join('; ');
        const a = [...new Set(occ.map((o) => o.accel))].join('; ');
        return `<tr><td>${chipEngine(engines[id])}</td><td>${esc(p)}</td><td>${esc(a)} с</td></tr>`;
      }).join('');
    }
    html += `<table class="spec-table"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
    if (mode === 'fuel') html += `<p class="muted">Расход — типичный для семейства мотора: зависит от кузова, коробки и стиля езды.</p>`;
    return { html, focus: ['model:' + model.id, ...ids.map((id) => 'engine:' + id)], chips: followUpModel(model, gen) };
  }

  function powerRanking(model, gen) {
    const ids = modelEngineIds(model, gen ? [gen] : null);
    const rows = [];
    ids.forEach((id) => occurrences(model, gen, id).forEach((o) => {
      const nums = (String(o.power).match(/\d+/g) || ['0']).map(Number);
      rows.push({ e: engines[id], o, mx: Math.max(...nums) });
    }));
    rows.sort((a, b) => b.mx - a.mx);
    const top = rows.slice(0, 5);
    const best = top[0];
    const gp = gen ? ' ' + gen.code : '';
    let html = `<h4>Самые мощные версии ${esc(model.short)}${esc(gp)}</h4>`;
    html += `<p><b>${esc(best.e.name)}</b> — ${esc(best.o.power)} л.с., 0–100 за ${esc(best.o.accel)} с (${esc(best.o.gen.code)}, ${esc(best.o.gen.years)}).</p>`;
    html += `<table class="spec-table"><thead><tr><th>Двигатель</th><th>Поколение</th><th>Мощность</th><th>0–100</th></tr></thead><tbody>` +
      top.map((r) => `<tr><td>${chipEngine(r.e)}</td><td>${esc(r.o.gen.code)}</td><td>${esc(r.o.power)}</td><td>${esc(r.o.accel)} с</td></tr>`).join('') + '</tbody></table>';
    return { html, focus: ['model:' + model.id, ...top.map((r) => 'engine:' + r.e.id)], chips: followUpModel(model, gen) };
  }

  function compareModels(a, b) {
    const fuelChips = (m, fuel) => {
      const cs = modelEngineIds(m).map((id) => engines[id]).filter((e) => e.fuel === fuel).map(chipEngine);
      return cs.length ? cs.join(' ') : '—';
    };
    const gearChips = (m) => {
      const cs = modelGearboxIds(mappedGens(m)).map((id) => chipGear(gearboxes[id]));
      return cs.length ? cs.join(' ') : '—';
    };
    const drives = (m) => esc([...new Set(mappedGens(m).map((g) => g.drive).filter(Boolean))].join('; ') || '—');
    const row = (label, va, vb) => `<tr><th>${label}</th><td>${va}</td><td>${vb}</td></tr>`;
    const table = `<table class="spec-table spec-table--cmp"><thead><tr><th></th><th>${esc(a.short)}</th><th>${esc(b.short)}</th></tr></thead><tbody>` +
      row('Класс', esc(a.cls), esc(b.cls)) +
      row('Годы выпуска', `с ${esc(a.since)}`, `с ${esc(b.since)}`) +
      row('Поколений', String(a.gens.length), String(b.gens.length)) +
      row('Бензин', fuelChips(a, 'бензин'), fuelChips(b, 'бензин')) +
      row('Дизель', fuelChips(a, 'дизель'), fuelChips(b, 'дизель')) +
      row('Электро', fuelChips(a, 'электро'), fuelChips(b, 'электро')) +
      row('Коробки', gearChips(a), gearChips(b)) +
      row('Привод', drives(a), drives(b)) +
      '</tbody></table>';
    return {
      html: `<h4>${esc(a.short)} vs ${esc(b.short)}</h4>` + table +
        `<p class="muted">Сравнение по данным базы: нажмите на чип двигателя или коробки, чтобы увидеть подробности.</p>`,
      focus: ['model:' + a.id, 'model:' + b.id],
      chips: [`Двигатели ${a.short}`, `Двигатели ${b.short}`, `Коробки ${a.short}`, `Коробки ${b.short}`]
    };
  }

  function modelsListAnswer() {
    let html = `<h4>Модели Volkswagen в базе (${MODEL_COUNT})</h4>`;
    html += `<p class="muted">Легковые, кроссоверы, коммерческие и электромобили. Нажмите на чип, чтобы открыть карточку модели с поколениями, двигателями и коробками.</p>`;
    html += `<div class="chip-row">${models.map(chipModel).join('')}</div>`;
    return { html, focus: models.map((m) => 'model:' + m.id), chips: ['Двигатели', 'Коробки передач', 'Сколько всего в базе?'] };
  }

  function statsAnswer() {
    const catalog = CAT_STATS.total
      ? `<li><b>${CAT_STATS.total}</b> автомобилей в каталоге: <b>${CAT_STATS.ussr}</b> СССР, <b>${CAT_STATS.russia}</b> Россия, <b>${CAT_STATS.vw}</b> Volkswagen; из них <b>${CAT_STATS.active}</b> выпускается сейчас</li>`
      : '';
    return {
      html: `<h4>Что есть в справочнике</h4><ul><li><b>${MODEL_COUNT}</b> моделей Volkswagen в базе</li><li><b>${ENGINE_COUNT}</b> двигателей — от 1.0 TSI до 5.0 V10 TDI и электромотора MEB</li><li><b>${GEARBOX_COUNT}</b> коробок передач: МКПП, DSG, классические автоматы и редуктор</li>${catalog}</ul><p>Всё работает локально: без интернета, API-ключей и нейросетей.</p>`,
      focus: [], chips: ['Какие модели есть?', 'Какие модели ВАЗ?', 'Какие грузовики СССР?', 'Где придумали Ниву?']
    };
  }

  function greetingAnswer() {
    return {
      html: '<p>Привет! Я — автоассистент справочника. Отвечаю про Volkswagen (модели, двигатели, коробки, поколения), а также про автомобили СССР и России: когда выпускались, где их собирали и где придумали.</p><p>Например: «Когда выпускался ВАЗ-2107?», «Где собирали Москвич-412?», «Какой объём у Golf 2.0 TSI?».</p>',
      focus: [], chips: SAMPLE_QUESTIONS.slice(0, 3)
    };
  }

  function helpAnswer() {
    return {
      html: `<h4>Что я умею</h4><ul><li>Рассказывать о <b>моделях VW</b>: поколения, годы, двигатели, коробки, привод.</li><li>Отвечать про <b>двигатели</b> и <b>коробки</b> Volkswagen, сравнивать модели.</li><li>По каталогу <b>СССР и России</b>: «ВАЗ-2107», «Нива», «ГАЗ-66», «КамАЗ» — годы выпуска, где собирали и где разработали.</li><li>Находить <b>подборки</b>: «Какие модели ВАЗ?», «Какие грузовики СССР?», «Автобусы России».</li><li>Открывать <b>карточку</b> в каталоге или строку во вкладке «Где и когда»; двигатели и коробки Volkswagen открываются в подробной карточке по клику на чип.</li></ul><p class="muted">Понимаю вопросы без строгих команд: «где собирали москвич 412», «когда выпускалась нива», «кто придумал оку», «golf где собирают».</p>`,
      focus: [], chips: SAMPLE_QUESTIONS.slice(0, 4)
    };
  }

  function brandAnswer() {
    return {
      html: `<h4>Volkswagen — что есть в базе</h4><p>В базе ${MODEL_COUNT} самых популярных моделей Volkswagen с мирового рынка, ${ENGINE_COUNT} двигателей и ${GEARBOX_COUNT} коробок передач. Уточните модель или мотор — и я расскажу подробнее.</p><div class="chip-row">${models.map(chipModel).join('')}</div>`,
      focus: [], chips: ['Какие модели есть?', 'Двигатели Golf', 'Коробки Passat']
    };
  }

  function fallbackAnswer(raw) {
    return {
      html: `<p>Не нашёл ответа на вопрос «${esc(raw)}» в справочнике. Я отвечаю про Volkswagen (модели, двигатели, коробки, характеристики), а также про автомобили СССР и России: «ВАЗ-2107», «Москвич-412», «Нива», «ГАЗ-66», «КамАЗ-5320», «ЛиАЗ-677».</p><p class="muted">Попробуйте назвать модель, марку или страну — например, «Какие грузовики СССР?». Подсказки ниже.</p>`,
      focus: [], chips: ['Какие модели ВАЗ?', 'Какие грузовики СССР?', 'Где придумали Ниву?', 'Какой объём у Golf 2.0 TSI?']
    };
  }

  const SAMPLE_QUESTIONS = [
    'Когда выпускался ВАЗ-2107?',
    'Где собирали Москвич-412?',
    'Где придумали Ниву?',
    'Какой объём у Golf 2.0 TSI?',
    'Какая коробка у Passat B8?',
    'Двигатели Tiguan',
    'Что такое DSG DQ200?',
    'Сравни Golf и Passat',
    'Самый мощный Golf'
  ];

  /* ═════════════ каталог: СССР, Россия и Volkswagen ═════════════ */
  const CAT = window.VWCatalog || { cars: [] };
  const CARS = CAT.cars || [];
  // полное название — тоже алиас: клик по чипу с названием всегда находит свою модель
  CARS.forEach((c) => {
    if (!c.aliases) c.aliases = [];
    const full = norm(c.name);
    if (full && c.aliases.indexOf(full) < 0) c.aliases.push(full);
  });
  const VW_CAR = {};
  CARS.forEach((c) => { if (c.section === 'vw' && c.vw) VW_CAR[c.vw] = c; });
  const CAT_STATS = {
    total: CARS.length,
    ussr: CARS.filter((c) => c.section === 'ussr').length,
    russia: CARS.filter((c) => c.section === 'russia').length,
    vw: CARS.filter((c) => c.section === 'vw').length,
    active: CARS.filter((c) => c.ended === null).length
  };
  const SEC_ORD = { ussr: 0, russia: 1, vw: 2 };
  const CAR_CHIP = (c, label) => `<button type="button" class="chip chip--car" data-ask="${esc(c.name)}">${esc(label || c.name)}</button>`;
  const LOOK_B = '(?<![a-zа-я0-9])';
  const LOOK_A = '(?![a-zа-я0-9])';
  const ALIAS_RE = new Map();

  function pluralYears(n) {
    const a = Math.abs(n) % 100, b = a % 10;
    if (a > 10 && a < 20) return 'лет';
    if (b > 1 && b < 5) return 'года';
    if (b === 1) return 'год';
    return 'лет';
  }

  /* окончания для последнего слова алиаса: «волга» → «волги/волге/волгу», «москвич» → «москвича» */
  function inflectLastToken(tok) {
    if (!/^[а-я]+$/.test(tok)) return null;
    const escTok = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (/[ая]$/.test(tok)) {
      const stem = escTok(tok.slice(0, -1));
      const end = tok.slice(-1) === 'а'
        ? '(?:а|ы|и|е|у|ой|ою|ам|ами|ах)'
        : '(?:я|и|е|ю|ей|ею|ям|ями|ях)';
      return stem + end;
    }
    if (/ь$/.test(tok)) return escTok(tok.slice(0, -1)) + '(?:ь|и|ью|я|ю|ем|е|ей)?';
    if (/й$/.test(tok)) return escTok(tok.slice(0, -1)) + '(?:й|я|ю|ем|е|и|ев)?';
    if (/[оеуюэ]$/.test(tok)) return escTok(tok);              // «алеко», «комби», «поло» — без изменений
    if (/и$/.test(tok)) return escTok(tok.slice(0, -1)) + '(?:и|ей|ям|ями|ях)?';
    if (tok === 'зим') return 'зим(?:а|ом|е)?';                 // «ЗИМ»/«ЗИМа», но не «на зиму»
    if (/ец$/.test(tok)) return '(?:' + escTok(tok) + '(?:а|у|ем|е|ы|ов|ам|ами|ах)?|' + escTok(tok.slice(0, -2) + 'ц') + '(?:а|у|ем|е|ы|ов|ам|ами|ах))'; // запорожец → запорожца
    return escTok(tok) + '(?:а|я|у|ю|е|и|ы|ом|ем|ой|ей)?';    // согласная: москвич → москвича, иж → ижа
  }

  function aliasRegex(alias) {
    let re = ALIAS_RE.get(alias);
    if (re) return re;
    const tokens = alias.split(/[\s\-]+/).filter(Boolean);
    const escTok = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = tokens.map((t, i) => {
      if (i === tokens.length - 1) { const inf = inflectLastToken(t); if (inf) return inf; }
      return escTok(t);
    });
    let src = parts.join('[\\s\\-]+');
    const last = tokens[tokens.length - 1] || '';
    // слитная форма: «ваз 2107» → «ваз2107», «газ 21» → «газ21» (но «газ а» → «газа» не считаем совпадением)
    if (tokens.length > 1 && last.length > 1) src = '(?:' + src + '|' + parts.join('[\\s\\-]*') + ')';
    re = new RegExp(LOOK_B + '(?:' + src + ')' + LOOK_A, 'g');
    ALIAS_RE.set(alias, re);
    return re;
  }

  function findCatalogCars(n) {
    const out = [];
    for (const c of CARS) {
      let best = 0;
      const als = c.aliases || [];
      for (let i = 0; i < als.length; i++) {
        const a = norm(als[i]);
        if (!a) continue;
        const re = aliasRegex(a);
        re.lastIndex = 0;
        const m = re.exec(n);
        if (m && m[0].length > best) best = m[0].length;
      }
      if (best > 0) out.push({ car: c, score: best });
    }
    return out;
  }

  function sortCatalogMatches(arr) {
    return arr.slice().sort((a, b) => (b.score - a.score) || (a.car.started - b.car.started) || a.car.name.localeCompare(b.car.name, 'ru'));
  }

  /* интенты «где/когда» для каталога */
  function catalogIntent(n) {
    const when = /когда\s+(?:же\s+)?(?:его\s+|ее\s+|её\s+|их\s+|она\s+|он\s+)?(?:выпускал|выпускает|выпускают|производил|производит|собирал|собирают|делал|делают|начал|снял|перестал|перестали|прекратил|появил|вышел|вышла|стартовал)|(?:годы|год[а-я]*|период)\s+(?:его\s+)?(?:выпуска|производств|серийного)|сколько\s+лет\s+(?:выпускал|производил|собирал|делал|выпускается)|с\s+какого\s+(?:года|по)|до\s+какого\s+года|по\s+какой\s+год|выпускал[а-я]*\s+ли|выпускает[а-я]*\s+ли|снят[а-я]*\s+с\s+производства|ещё\s+выпуска|еще\s+выпуска|актуальн[а-я]*\s+модел/.test(n);
    const built = /где\s+(?:же\s+)?(?:его\s+|ее\s+|её\s+|их\s+|она\s+|он\s+)?(?:собира|производ|дела[а-я]*|изготавлив|выпуска|строил|собрал|изготовлял|родился|родилась)|на\s+каком\s+(?:заводе|предприятии)|(?:какой|каком)\s+завод|место\s+сборки|сборочн|(?<![а-яa-z])завод[а-я]*(?![а-яa-z])|сборк[а-я]*/.test(n);
    const dev = /где\s+(?:же\s+)?(?:его\s+|ее\s+|её\s+|их\s+|она\s+|он\s+)?(?:придумал|разработал|спроектировал|создал|родил)|кто\s+(?:его\s+|ее\s+|её\s+|их\s+)?(?:придумал|разработал|спроектировал|создал|сконструировал|конструктор)|кем\s+(?:был[а-я]*\s+)?(?:разработан|придуман|спроектирован|создан|сконструирован)|где\s+(?:был[а-я]*\s+)?(?:разработан|придуман|спроектирован|создан|сконструирован)|разработчик|разработк|придумал|придуман|спроектирован|конструктор|конструкторск|откуда\s+родом|родин[а-я]*\s+модел/.test(n);
    return { when, built, dev, any: when || built || dev };
  }

  const LIST_ASK = /какие\s+(?:модели|машины|автомобили|грузовики|автобусы|легковые|бывают|есть|выпускал|выпускались|выпускала|выпускали|производил|собирал)|список|модельный ряд|что выпускал|все модели|перечисли|какие были|какие есть|какие вообще/;

  /* бренды с падежными окончаниями: «ВАЗа», «Лады», «Москвича», «УАЗы» и т.п. */
  const B_END = '(?:а|у|ом|ем|е|ы|и|ов|ей|ам|ям|ами|ями|ах|ях)?';
  const brandRe = (stem) => new RegExp('(?<![а-яa-z])(?:' + stem + ')' + B_END + '(?![а-яa-z])');
  const BRAND_PATTERNS = [
    { re: new RegExp('(?<![а-яa-z])(?:ваз|автоваз)' + B_END + '(?![а-яa-z])'), brands: ['ВАЗ'], label: 'ВАЗ' },
    { re: /(?<![а-яa-z])(?:лада|лады|ладе|ладу|ладой|ладою|lada)(?![а-яa-z])/, brands: ['Lada'], label: 'Lada' },
    { re: brandRe('газ'), brands: ['ГАЗ'], label: 'ГАЗ' },
    { re: brandRe('зил'), brands: ['ЗиЛ'], label: 'ЗиЛ' },
    { re: brandRe('зис'), brands: ['ЗиС'], label: 'ЗиС' },
    { re: /(?<![а-яa-z])зим(?:а|ом|е)?(?![а-яa-z])/, brands: ['ЗИМ'], label: 'ЗИМ' },
    { re: brandRe('камаз'), brands: ['КамАЗ'], label: 'КамАЗ' },
    { re: brandRe('урал'), brands: ['Урал'], label: 'Урал' },
    { re: brandRe('краз'), brands: ['КрАЗ'], label: 'КрАЗ' },
    { re: brandRe('белаз'), brands: ['БелАЗ'], label: 'БелАЗ' },
    { re: brandRe('маз'), brands: ['МАЗ'], label: 'МАЗ' },
    { re: brandRe('лиаз'), brands: ['ЛиАЗ'], label: 'ЛиАЗ' },
    { re: brandRe('паз'), brands: ['ПАЗ'], label: 'ПАЗ' },
    { re: brandRe('лаз'), brands: ['ЛАЗ'], label: 'ЛАЗ' },
    { re: brandRe('кавз'), brands: ['КАвЗ'], label: 'КАвЗ' },
    { re: brandRe('раф'), brands: ['РАФ'], label: 'РАФ' },
    { re: brandRe('ераз'), brands: ['ЕрАЗ'], label: 'ЕрАЗ' },
    { re: brandRe('нефаз'), brands: ['НефАЗ'], label: 'НефАЗ' },
    { re: brandRe('уаз|уазик'), brands: ['УАЗ'], label: 'УАЗ' },
    { re: brandRe('заз'), brands: ['ЗАЗ'], label: 'ЗАЗ' },
    { re: brandRe('луаз'), brands: ['ЛуАЗ'], label: 'ЛуАЗ' },
    { re: brandRe('иж'), brands: ['ИЖ'], label: 'ИЖ' },
    { re: brandRe('сеаз'), brands: ['СеАЗ'], label: 'СеАЗ' },
    { re: brandRe('москвич'), brands: ['Москвич'], label: 'Москвич' },
    { re: new RegExp('(?<![а-яa-z])(?:аурус|aurus)' + B_END + '(?![а-яa-z])'), brands: ['Aurus'], label: 'Aurus' },
    { re: new RegExp('(?<![а-яa-z])(?:эволют' + B_END + '|evolute|evoluta)(?![а-яa-z])'), brands: ['Evolute'], label: 'Evolute' },
    { re: /(?<![а-яa-z])(?:маруся|маруси|марусе|марусю|марусей|marussia)(?![а-яa-z])/, brands: ['Marussia'], label: 'Marussia' },
    { re: /(?<![а-яa-z])(?:шевроле|chevrolet)(?![а-яa-z])/, brands: ['Chevrolet'], label: 'Chevrolet' },
    { re: brandRe('волгабас'), brands: ['Волгабас'], label: 'Волгабас' }
  ];

  function findCatalogBrands(n) {
    const hits = [];
    for (const b of BRAND_PATTERNS) if (b.re.test(n)) hits.push(b);
    return hits;
  }

  function catalogListQuery(n) {
    let section = null;
    if (/ссср|советск|совет|союз/.test(n)) section = 'ussr';
    else if (/росси|рф/.test(n)) section = 'russia';
    let category = null;
    if (/грузов|грузовик|самосвал|тягач|полуторк|трехтонк/.test(n)) category = 'Грузовые';
    else if (/автобус|микроавтобус|фургон|маршрутк/.test(n)) category = 'Автобусы';
    else if (/легков|седаны?|хэтчбек|внедорожник|кроссовер|универсал/.test(n)) category = 'Легковые';
    return { section, category };
  }

  /* «Где и когда» / карточка в ответе чата */
  const carSecLabel = (c) => (c.section === 'ussr' ? 'СССР' : c.section === 'russia' ? 'Россия' : 'Volkswagen');
  const carCatLabel = (c) => (c.category === 'Автобусы' ? 'Автобусы и фургоны' : c.category);
  const carStatus = (c) => (c.ended === null ? 'выпускается' : (c.limited ? 'мелкосерийный' : 'снят с производства'));
  const carYearsShort = (c) => (c.ended === null ? c.started + ' — н.в.' : (c.started === c.ended ? String(c.started) : c.started + '–' + c.ended));
  function carYearsPhrase(c) {
    if (c.ended === null) return `выпускается с ${c.started} года по настоящее время`;
    if (c.ended === c.started) return `выпускался в ${c.started} году`;
    return `выпускался с ${c.started} по ${c.ended} год (${c.ended - c.started} ${pluralYears(c.ended - c.started)})`;
  }

  /* модели той же «семьи» (по названию в кавычках) или той же марки */
  function familyCars(c) {
    const m = /«([^»]+)»/.exec(c.name);
    const key = m ? norm(m[1]) : '';
    let list = [];
    if (key && key.length >= 3) {
      list = CARS.filter((x) => {
        if (x.id === c.id) return false;
        if (norm(x.name).includes(key)) return true;
        return (x.aliases || []).some((a) => {
          const na = norm(a);
          return na === key || na.indexOf(key + ' ') === 0 || na.endsWith(' ' + key);
        });
      });
    }
    if (list.length < 2) {
      const extra = CARS.filter((x) => x.id !== c.id && x.section === c.section && x.brand === c.brand && list.indexOf(x) < 0);
      list = list.concat(extra);
    }
    if (!list.length) {
      list = CARS.filter((x) => x.id !== c.id && x.section === c.section && x.category === c.category);
    }
    return list;
  }

  function catalogCarAnswer(c, intent, opts) {
    opts = opts || {};
    const vwModel = opts.vw || null;
    let html = `<h4>${esc(c.name)} <span class="muted">· ${esc(carSecLabel(c))} · ${esc(carCatLabel(c))}</span></h4>`;
    if (intent.built) {
      html += `<p><b>Где ${c.ended === null ? 'собирают' : 'собирали'}:</b> ${esc(c.plant)} — ${esc(c.builtCity)}${c.builtCountry ? ', ' + esc(c.builtCountry) : ''}.${c.builtNote ? ` <span class="muted">${esc(c.builtNote)}.</span>` : ''}</p>`;
    }
    if (intent.dev) {
      html += `<p><b>Где придумали (разработали):</b> ${esc(c.devCity)} — ${esc(c.devBy)}.${c.devNote ? ` <span class="muted">${esc(c.devNote)}.</span>` : ''}</p>`;
    }
    if (intent.when) {
      html += `<p><b>Годы выпуска:</b> ${esc(carYearsPhrase(c))}; статус — ${esc(carStatus(c))}.</p>`;
    }
    if (!intent.any) {
      html += `<p>${esc(c.desc)}</p>`;
      html += kv([
        ['Годы выпуска', esc(carYearsShort(c)) + ' · ' + esc(carStatus(c))],
        ['Где собирали', esc(c.plant) + '<br>' + esc(c.builtCity + (c.builtCountry ? ', ' + c.builtCountry : ''))],
        ['Где разработали', esc(c.devCity) + ' — ' + esc(c.devBy)],
        ['Двигатели', esc(c.engines || '—')],
        ['Мощность', esc(c.power || '—')],
        ['Коробка передач', esc(c.gearbox || '—')]
      ]);
      const notes = [c.devNote, c.builtNote].filter(Boolean);
      if (notes.length) html += `<p class="muted">${esc(notes.join('. '))}.</p>`;
    }
    if (opts.others && opts.others.length) {
      html += `<p><b>Ещё по запросу (${opts.others.length}):</b></p><div class="chip-row">${opts.others.slice(0, 10).map((x) => CAR_CHIP(x)).join('')}</div>`;
    }

    const chips = [];
    if (vwModel) {
      chips.push(`Поколения ${vwModel.short}`, `Двигатели ${vwModel.short}`, `Коробки ${vwModel.short}`);
    } else {
      const base = c.short || c.name;
      if (!intent.when) chips.push(`Когда выпускался ${base}?`);
      if (!intent.built) chips.push(`Где собирали ${base}?`);
      if (!intent.dev) chips.push(`Где придумали ${base}?`);
      const skip = {};
      skip[c.id] = true;
      (opts.others || []).forEach((x) => { skip[x.id] = true; });
      familyCars(c)
        .filter((x) => !skip[x.id])
        .sort((a, b) => Math.abs(a.started - c.started) - Math.abs(b.started - c.started) || a.started - b.started)
        .slice(0, 4)
        .forEach((x) => chips.push(x.name));
    }
    return { html, car: c.id, view: intent.any ? 'geo' : 'catalog', focus: [], chips };
  }

  function catalogListTitle(q, brandHits) {
    const what = q.category === 'Грузовые' ? 'Грузовые автомобили' : q.category === 'Автобусы' ? 'Автобусы и фургоны' : q.category === 'Легковые' ? 'Легковые автомобили' : 'Автомобили';
    const where = q.section === 'ussr' ? ' СССР' : q.section === 'russia' ? ' России' : '';
    if (brandHits.length) return brandHits.map((b) => b.label).join(' и ') + (q.category || q.section ? ' — ' + what + where : ' — модели в каталоге');
    return what + where;
  }

  function catalogListAnswer(q, brandHits, n) {
    const allowed = [];
    brandHits.forEach((b) => b.brands.forEach((x) => { if (allowed.indexOf(x) < 0) allowed.push(x); }));
    if (!allowed.length && !q.section && !q.category) return null;
    const list = CARS.filter((c) => {
      if (allowed.length && allowed.indexOf(c.brand) < 0) return false;
      if (q.section && c.section !== q.section) return false;
      if (q.category && c.category !== q.category) return false;
      return true;
    });
    if (!list.length) {
      return { html: '<p>В каталоге не нашлось моделей по такому запросу. Попробуйте изменить его или откройте вкладку «Каталог».</p>', focus: [], view: 'catalog', chips: ['Какие модели ВАЗ?', 'Какие грузовики СССР?', 'Какие автобусы России?'] };
    }
    list.sort((a, b) => (SEC_ORD[a.section] - SEC_ORD[b.section]) || (a.started - b.started) || a.name.localeCompare(b.name, 'ru'));
    const title = catalogListTitle(q, brandHits);
    const MAX = 42;
    const gi = catalogIntent(n);
    let html = `<h4>${esc(title)} <span class="muted">· ${list.length}</span></h4>`;
    html += gi.any && allowed.length
      ? '<p class="muted">Уточните модель — или выберите из списка. В карточке каждой модели есть годы выпуска, завод и место разработки.</p>'
      : '<p class="muted">Нажмите на модель, чтобы открыть карточку: годы выпуска, завод и город сборки, место разработки.</p>';
    html += `<div class="chip-row">${list.slice(0, MAX).map((c) => CAR_CHIP(c, c.short || c.name)).join('')}</div>`;
    if (list.length > MAX) html += `<p class="muted">…и ещё ${list.length - MAX} — полный список во вкладке «Каталог» и в таблице «Где и когда».</p>`;
    const f = list[0];
    return { html, focus: [], view: 'catalog', chips: [`Когда выпускался ${f.short}?`, `Где собирали ${f.short}?`, `Где придумали ${f.short}?`] };
  }

  /* ───────────── маршрутизация вопроса ───────────── */
  function requestedName(gq) {
    if (gq.ids.length) return gq.ids.map((id) => gearboxes[id] ? gearboxes[id].name : id).join(' / ');
    return gq.types.map((t) => TYPE_LABEL[t] || t).join(' / ');
  }

  function answerModel(model, gen, ctx) {
    const { engMatches, gq, it, hasG } = ctx;
    const focusBase = ['model:' + model.id];

    // старое поколение с кратким описанием
    if (gen && !gen.eng) {
      const base = legacyGenAnswer(model, gen);
      if (engMatches.length) {
        let extra = divider + `<p class="muted">Справка по мотору из базы (без привязки к поколению ${esc(gen.code)}):</p>`;
        const focus = [...base.focus];
        engMatches.forEach((e, i) => {
          if (i) extra += divider;
          const c = engineCard(e, it, gq, hasG);
          extra += c.html; focus.push(...c.focus);
        });
        return { html: base.html + extra, focus: [...new Set(focus)], chips: base.chips };
      }
      return base;
    }

    const avail = modelEngineIds(model, gen ? [gen] : null);
    const avantGear = availableGearboxes(model, gen);

    // 1) в вопросе указан двигатель
    if (engMatches.length) {
      const matched = engMatches.filter((e) => avail.includes(e.id));
      const genTxt = gen ? ' ' + gen.code : '';
      if (!matched.length) {
        const names = [...new Set(engMatches.map((e) => e.name))].join(' / ');
        return {
          html: `<h4>${esc(model.name)}${esc(genTxt)}</h4><p>Двигателя <b>${esc(names)}</b> в базе нет для ${esc(model.short)}${esc(genTxt)} — в этом поколении он не значится. Доступные моторы:</p><div class="chip-row">${avail.map((id) => chipEngine(engines[id])).join('')}</div>`,
          focus: [...focusBase, ...avail.map((id) => 'engine:' + id)],
          chips: followUpModel(model, gen)
        };
      }
      const blocks = [], focus = [...focusBase];
      matched.forEach((e, i) => {
        if (i) blocks.push(divider);
        const b = engineInModelBlock(model, gen, e, it, gq, hasG);
        blocks.push(b.html); focus.push(...b.focus);
      });
      return { html: blocks.join(''), focus: [...new Set(focus)], chips: followUpModel(model, gen) };
    }

    // 2) явно указана коробка или её тип
    if (hasG) {
      const filtered = filterGearboxes(avantGear, gq);
      if (filtered.length) {
        let html = `<h4>${esc(model.short)}${gen ? ' ' + esc(gen.code) : ''} — ${esc(requestedName(gq))}</h4>`;
        html += `<p class="muted">${gen ? 'Поколение ' + esc(gen.code) + ' (' + esc(gen.years) + ')' : 'Среди поколений ' + esc(model.short) + ' с подробными данными'} — подходящие КПП:</p>`;
        html += gearBullets(filtered, true);
        return { html, focus: ['model:' + model.id, ...filtered.map((g) => 'gearbox:' + g.id)], chips: followUpModel(model, gen) };
      }
      return {
        html: `<h4>${esc(model.short)}${gen ? ' ' + esc(gen.code) : ''} — коробки передач</h4><p>Варианта <b>${esc(requestedName(gq))}</b> в базе нет для ${esc(model.short)}${gen ? ' ' + esc(gen.code) : ''}. Доступные КПП:</p><div class="chip-row">${avantGear.map(chipGear).join(' ')}</div>`,
        focus: ['model:' + model.id, ...avantGear.map((g) => 'gearbox:' + g.id)],
        chips: followUpModel(model, gen)
      };
    }

    // 3) общий вопрос про коробку
    if (it.gear) return gearboxForModelAnswer(model, gen, avantGear, gq);

    // 4) привод
    if (it.drive) return driveAnswer(model, gen);

    // 5) «самый мощный / быстрый»
    if (/самы[йм]|самы[ех]|(?:^|\s)топ(?![а-яa-z])/.test(ctx.n) && it.power) return powerRanking(model, gen);

    // 6) объём, расход, мощность — таблицей
    if (it.cc) return enginesTableAnswer(model, gen, 'cc');
    if (it.fuel) return enginesTableAnswer(model, gen, 'fuel');
    if (it.power) return enginesTableAnswer(model, gen, 'power');

    // 7) конкретное поколение — полная карточка
    if (gen) return genAnswer(model, gen);

    // 8) по умолчанию — сводка по модели
    return modelSummary(model);
  }

  function answerEngines(engMatches, ctx) {
    const { it, gq, hasG } = ctx;
    const useGear = hasG || it.gear;
    const blocks = [], focus = [];
    engMatches.forEach((e, i) => {
      if (i) blocks.push(divider);
      const c = engineCard(e, it, gq, useGear);
      blocks.push(c.html); focus.push(...c.focus);
    });
    const chips = engMatches.length === 1
      ? [`Объём ${engMatches[0].name}`, `Какие модели с ${engMatches[0].name}?`, `Коробки для ${engMatches[0].name}`]
      : ['Какие двигатели?', 'Какие модели есть?'];
    return { html: blocks.join(''), focus: [...new Set(focus)], chips };
  }

  function answerGearOnly(gq) {
    if (gq.ids.length) {
      const gs = gq.ids.map((id) => gearboxes[id]).filter(Boolean);
      if (!gs.length) return null;
      return {
        html: gs.map((g) => gearCard(g).html).join(divider),
        focus: gs.map((g) => 'gearbox:' + g.id),
        chips: gs.length === 1 ? [`Какие модели с ${gs[0].name}?`, 'Какие коробки есть?'] : ['Какие коробки есть?']
      };
    }
    if (gq.types.length) {
      const list = GEARBOXES.filter((g) => gq.types.includes(g.type));
      const res = gearTypeCardsAnswer(list, gq.types);
      res.chips = ['Какие коробки есть?', 'Что такое DSG DQ200?', 'Что такое DSG DQ381?'];
      return res;
    }
    return null;
  }

  function allGearboxesAnswer() {
    const groups = [['робот', 'Роботизированные (DSG)'], ['механика', 'Механические'], ['автомат', 'Классические автоматы'], ['редуктор', 'Электромобили']];
    let html = `<h4>Коробки передач Volkswagen (${GEARBOX_COUNT})</h4>`;
    const focus = [];
    groups.forEach(([type, title]) => {
      const gs = GEARBOXES.filter((g) => g.type === type);
      if (!gs.length) return;
      html += `<p><b>${title}:</b></p>` + chipRow(gs.map(chipGear));
      focus.push(...gs.map((g) => 'gearbox:' + g.id));
    });
    html += `<p class="muted">Нажмите на чип, чтобы открыть карточку коробки, или спросите, например: «Что такое DSG DQ381?».</p>`;
    return { html, focus, chips: ['Что такое DSG DQ200?', 'Что такое DSG DQ381?', 'DSG DQ200 или DQ250'] };
  }

  function allEnginesAnswer() {
    const groups = [['бензин', 'Бензиновые'], ['дизель', 'Дизельные'], ['электро', 'Электрические']];
    let html = `<h4>Двигатели Volkswagen в базе (${ENGINE_COUNT})</h4>`;
    const focus = [];
    groups.forEach(([fuel, title]) => {
      const es = ENGINES.filter((e) => e.fuel === fuel);
      if (!es.length) return;
      html += `<p><b>${title}:</b></p><div class="chip-row">${es.map(chipEngine).join('')}</div>`;
      focus.push(...es.map((e) => 'engine:' + e.id));
    });
    html += `<p class="muted">Объём, мощность и коробки — по клику на чип или спросите, например: «Какой объём у 2.0 TDI?».</p>`;
    return { html, focus, chips: ['Какой объём у 2.0 TDI?', 'Какой объём у 1.4 TSI?', 'Что такое 5.0 V10 TDI?'] };
  }

  function route(n) {
    if (!n) return { html: '<p>Напишите вопрос — например, «Когда выпускался ВАЗ-2107?» или «Какой объём двигателя у Golf 2.0 TSI?»</p>', focus: [], chips: SAMPLE_QUESTIONS.slice(0, 4) };

    if (/^(привет|здравствуй|здравствуйте|добрый (день|вечер|утро)|хай|hello|hi|салют|прив)(?![а-яa-z])/.test(n) && n.length < 45) return greetingAnswer();
    if (/что ты умеешь|как (?:тобой )?пользоваться|помощь|\bhelp\b|что можно спросить|твои возможности/.test(n)) return helpAnswer();

    const fModels = findModels(n);
    const eq = parseEngineQuery(n);
    const engMatches = matchEngines(eq);
    const gq = parseGearQuery(n);
    const it = intents(n);
    const hasG = gq.ids.length > 0 || gq.types.length > 0;
    const sel = fModels.map((m) => ({ model: m, gen: findGen(m, n) }));
    const gi = catalogIntent(n);
    const cat = sortCatalogMatches(findCatalogCars(n));
    const brandHits = findCatalogBrands(n);
    const cq = catalogListQuery(n);
    const cqAsk = cq.section || cq.category;
    const ctx = { n, engMatches, gq, it, hasG };

    if (/сколько (?:всего )?(?:модел|машин|двигател|мотор|коробок|кпп|позиц|автомобил)|сколько (?:всего )?в базе|что есть в базе|размер базы/.test(n) && !fModels.length && !cat.length && !brandHits.length && !cqAsk) return statsAnswer();
    if (/какие (?:модели|марки|машины)|список моделей|все модели/.test(n) && !fModels.length && !cat.length && !brandHits.length && !cqAsk) return modelsListAnswer();

    // 1) Volkswagen: модели (сравнение, характеристики, поколения)
    if (sel.length >= 2) return compareModels(sel[0].model, sel[1].model);
    if (sel.length === 1) {
      const m = sel[0].model;
      const vcar = VW_CAR[m.id];
      const vwSpec = engMatches.length > 0 || hasG || !!sel[0].gen || /tsi|tfsi|tdi|mpi|vr6|атмосфер|дизел|бензин|электр|поколен|двигател|мотор|коробк|кпп|dsg|дсг|привод|4motion|мощност|объем|обьем|расход|разгон|лошад|момент|быстрее|самы[йм]/.test(n);
      if (vcar && gi.any && !vwSpec) return catalogCarAnswer(vcar, gi, { vw: m });
      return answerModel(m, sel[0].gen, ctx);
    }

    // 2) каталог СССР / России: конкретная модель (годы, завод, город, разработка)
    if (cat.length) {
      const top = cat[0];
      const primary = top.car;
      const others = cat.slice(1).filter((x) => x.score === top.score || x.score >= 4).map((x) => x.car);
      const vwModel = primary.section === 'vw' && primary.vw ? models.find((m) => m.id === primary.vw) : null;
      if (primary.section === 'vw') {
        if (vwModel && gi.any) return catalogCarAnswer(primary, gi, { vw: vwModel, others });
        if (vwModel) return answerModel(vwModel, null, ctx);
      }
      return catalogCarAnswer(primary, gi, { others });
    }

    // 3) Volkswagen: двигатели, коробки и прочие вопросы по базе
    if (engMatches.length) return answerEngines(engMatches, ctx);
    if (hasG) { const r = answerGearOnly(gq); if (r) return r; }
    if (it.gear) return allGearboxesAnswer();
    if (/какие (?:двигатели|моторы)|список двигателей|все двигатели/.test(n)) return allEnginesAnswer();

    // 4) каталог: подборки по марке, стране и типу
    const listAsk = LIST_ASK.test(n);
    const listWanted = brandHits.length > 0 || (cqAsk && (listAsk || /сколько|насчит|существует|было|выпускалось|есть/.test(n)));
    if (listWanted) {
      const r = catalogListAnswer(cq, brandHits, n);
      if (r) return r;
    }

    if (/volkswagen|\bvw\b|фольксваген|фольцваген|фольксваген|фольцваген|(?:^|\s)фв(?![а-яa-z])|vokswagen|folkswagen/.test(n)) return brandAnswer();
    return fallbackAnswer(n);
  }

  window.VWChat = {
    answer: (q) => route(norm(q)),
    norm, findModels, findGen,
    findCatalogCars: (q) => sortCatalogMatches(findCatalogCars(norm(q))),
    VW_CAR, CARS
  };
})();
