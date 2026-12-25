/* VW Knowledge Graph — граф узлов в стиле Unity Visual Scripting:
   панорамирование, зум, перетаскивание узлов, подсветка связей. */
window.VWGraph = (function () {
  'use strict';
  const { engines, gearboxes, models } = window.VW;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const W = { model: 252, engine: 236, gear: 236 };
  const H = { model: 78, engine: 80, gear: 66 };
  const COL = { model: 40, engine: 660, gear: 1215 };
  const PORT = { modelEngine: 47, modelGear: 63 };
  const MIN_K = 0.18, MAX_K = 2.4;

  let vp, world, svg, nodesEl, nodes = {}, edges = [], edgeByPair = {}, state;
  let onSelect = null, onEmpty = null;

  /* ── построение графа ── */
  function build() {
    nodes = {}; edges = []; edgeByPair = {};

    models.forEach((m, i) => addNode({ id: 'model:' + m.id, kind: 'model', ref: m, x: COL.model, y: 40 + i * 94, w: W.model, h: H.model }));
    Object.values(engines).forEach((e, i) => addNode({ id: 'engine:' + e.id, kind: 'engine', ref: e, x: COL.engine, y: 40 + i * 104, w: W.engine, h: H.engine }));
    Object.values(gearboxes).forEach((g, i) => addNode({ id: 'gearbox:' + g.id, kind: 'gearbox', ref: g, x: COL.gear, y: 60 + i * 142, w: W.gear, h: H.gear }));

    models.forEach((m) => {
      const eids = [], gids = [];
      m.gens.filter((g) => g.eng).forEach((g) => {
        Object.keys(g.eng).forEach((id) => { if (engines[id] && !eids.includes(id)) eids.push(id); });
        (g.gears || []).forEach((id) => { if (gearboxes[id] && !gids.includes(id)) gids.push(id); });
      });
      eids.forEach((id) => addEdge('model:' + m.id, 'engine', 'engine:' + id, 'in', 'engine'));
      gids.forEach((id) => addEdge('model:' + m.id, 'gearbox', 'gearbox:' + id, 'in', 'gearbox'));
    });
    Object.values(engines).forEach((e) => {
      (e.gearboxes || []).forEach((gid) => { if (gearboxes[gid]) addEdge('engine:' + e.id, 'out', 'gearbox:' + gid, 'in', 'gearbox'); });
    });

    render();
  }

  function addNode(n) { nodes[n.id] = n; }

  function addEdge(from, fromPort, to, toPort, kind) {
    const key = from + '→' + to;
    if (edgeByPair[key]) return;
    const e = { from, fromPort, to, toPort, kind, el: null };
    edges.push(e); edgeByPair[key] = e;
  }

  function portPos(n, port) {
    if (n.kind === 'model') return { x: n.x + n.w, y: n.y + (port === 'engine' ? PORT.modelEngine : PORT.modelGear) };
    return { x: n.x + (port === 'out' ? n.w : 0), y: n.y + n.h / 2 };
  }

  function edgePath(e) {
    const a = portPos(nodes[e.from], e.fromPort), b = portPos(nodes[e.to], e.toPort);
    const dx = Math.max(36, Math.min(230, Math.abs(b.x - a.x) * 0.5));
    return `M ${a.x} ${a.y} C ${a.x + dx} ${a.y}, ${b.x - dx} ${b.y}, ${b.x} ${b.y}`;
  }

  function nodeHTML(n) {
    const r = n.ref, pos = `left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px`;
    if (n.kind === 'model') {
      return `<div class="node node--model" data-id="${n.id}" style="${pos}">
        <div class="node__head"><span class="node__title">${esc(r.name)}</span><span class="node__kind">модель</span></div>
        <div class="node__body"><div class="node__meta">${esc(r.cls)}</div><div class="node__meta"><b>${r.gens.length}</b> поколений · с ${esc(r.since)}</div></div>
        <span class="port port--out port--engine" style="top:${PORT.modelEngine - 5.5}px" title="Двигатели"></span>
        <span class="port port--out port--gearbox" style="top:${PORT.modelGear - 5.5}px" title="Коробки передач"></span>
      </div>`;
    }
    if (n.kind === 'engine') {
      return `<div class="node node--engine" data-id="${n.id}" style="${pos}">
        <div class="node__head"><span class="node__title">${esc(r.name)}</span><span class="node__kind">двигатель</span></div>
        <div class="node__body"><div class="node__meta">${r.disp ? r.cc + ' см³' : 'электро'} · ${esc(r.fuel)} · ${esc(r.layout)}</div><div class="node__meta">${esc(r.power)} · ${esc(r.torque)}</div></div>
        <span class="port port--in" style="top:${n.h / 2 - 5.5}px"></span>
        <span class="port port--out" style="top:${n.h / 2 - 5.5}px"></span>
      </div>`;
    }
    return `<div class="node node--gearbox" data-id="${n.id}" style="${pos}">
      <div class="node__head"><span class="node__title">${esc(r.name)}</span><span class="node__kind">КПП</span></div>
      <div class="node__body"><div class="node__meta">${esc(r.type)} · ${r.gears} ст.${r.clutch ? ' · ' + esc(r.clutch) + ' сцепл.' : ''}${r.torqueMax && r.torqueMax !== '—' ? ' · ' + esc(r.torqueMax) : ''}</div></div>
      <span class="port port--in" style="top:${n.h / 2 - 5.5}px"></span>
    </div>`;
  }

  function render() {
    nodesEl.innerHTML = Object.values(nodes).map(nodeHTML).join('');
    const maxX = 2200, maxY = 2600;
    svg.setAttribute('width', maxX); svg.setAttribute('height', maxY);
    svg.innerHTML = edges.map((e) => `<path class="edge edge--${e.kind}" d="${edgePath(e)}"></path>`).join('');
    const paths = svg.querySelectorAll('path');
    edges.forEach((e, i) => { e.el = paths[i]; });
    Object.values(nodes).forEach((n) => {
      n.el = nodesEl.querySelector(`[data-id="${n.id}"]`);
      const linked = edges.filter((e) => e.from === n.id || e.to === n.id);
      n.linkedEdges = linked;
      n.neighborIds = new Set(linked.map((e) => (e.from === n.id ? e.to : e.from)));
    });
  }

  /* ── вид (пан/зум) ── */
  function applyView(animate) {
    if (animate) {
      world.style.transition = 'transform .42s cubic-bezier(.2,.7,.2,1)';
      clearTimeout(applyView._t);
      applyView._t = setTimeout(() => { world.style.transition = ''; }, 460);
    } else {
      world.style.transition = '';
    }
    world.style.transform = `translate(${state.vx}px, ${state.vy}px) scale(${state.k})`;
  }

  function setView(vx, vy, k, animate) {
    state.vx = vx; state.vy = vy; state.k = Math.max(MIN_K, Math.min(MAX_K, k));
    applyView(animate);
  }

  function zoomAt(cx, cy, kNew, animate) {
    kNew = Math.max(MIN_K, Math.min(MAX_K, kNew));
    const ratio = kNew / state.k;
    setView(cx - (cx - state.vx) * ratio, cy - (cy - state.vy) * ratio, kNew, animate);
  }

  function zoomBy(factor) {
    zoomAt(vp.clientWidth / 2, vp.clientHeight / 2, state.k * factor, true);
  }

  function bboxOf(ids) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    ids.forEach((id) => {
      const n = nodes[id]; if (!n) return;
      minX = Math.min(minX, n.x); minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.w); maxY = Math.max(maxY, n.y + n.h);
    });
    return { minX, minY, maxX, maxY };
  }

  function fitBox(ids, padding, maxK, minK, animate) {
    if (!ids.length) return;
    const b = bboxOf(ids);
    const vw = vp.clientWidth, vh = vp.clientHeight;
    const inset = vw > 880 ? (state.leftInset || 0) : 0;
    const bw = Math.max(40, b.maxX - b.minX), bh = Math.max(40, b.maxY - b.minY);
    let k = Math.min((vw - inset - padding * 2) / bw, (vh - padding * 2) / bh, maxK);
    k = Math.max(minK, Math.min(MAX_K, k));
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    const screenCx = inset + (vw - inset) / 2;
    setView(screenCx - cx * k, vh / 2 - cy * k, k, animate);
  }

  function fitAll(animate) {
    fitBox(Object.keys(nodes), 28, 0.85, MIN_K, animate !== false);
  }

  function centerOnNode(id, animate) {
    const n = nodes[id]; if (!n) return;
    const vw = vp.clientWidth, vh = vp.clientHeight;
    const inset = vw > 880 ? (state.leftInset || 0) : 0;
    const sx = state.vx + (n.x + n.w / 2) * state.k, sy = state.vy + (n.y + n.h / 2) * state.k;
    if (sx > inset + 40 && sx < vw - 60 && sy > 70 && sy < vh - 60) return;
    const k = Math.max(state.k, 0.66);
    const screenCx = inset + (vw - inset) / 2;
    setView(screenCx - (n.x + n.w / 2) * k, vh / 2 - (n.y + n.h / 2) * k, k, animate !== false);
  }

  /* ── подсветка ── */
  function clearHighlight() {
    state.selected = [];
    Object.values(nodes).forEach((n) => n.el.classList.remove('is-dim', 'is-selected', 'is-related', 'is-match'));
    edges.forEach((e) => e.el.classList.remove('is-hi', 'is-dim'));
  }

  function applyHighlight(ids, pulse) {
    const sel = new Set(ids.filter((id) => nodes[id]));
    if (!sel.size) { clearHighlight(); return; }
    const related = new Set(sel);
    sel.forEach((id) => nodes[id].neighborIds.forEach((nid) => related.add(nid)));
    state.selected = [...sel];

    Object.values(nodes).forEach((n) => {
      const el = n.el;
      el.classList.toggle('is-selected', sel.has(n.id));
      el.classList.toggle('is-related', !sel.has(n.id) && related.has(n.id));
      el.classList.toggle('is-dim', !related.has(n.id));
      el.classList.remove('is-match');
      if (pulse && sel.has(n.id)) {
        // перезапуск анимации
        void el.offsetWidth;
        el.classList.add('is-match');
        setTimeout(() => el.classList.remove('is-match'), 3200);
      }
    });
    edges.forEach((e) => {
      const active = related.has(e.from) && related.has(e.to) && (sel.has(e.from) || sel.has(e.to));
      e.el.classList.toggle('is-hi', active);
      e.el.classList.toggle('is-dim', !active);
    });
  }

  function selectNode(id, opts) {
    if (!nodes[id]) return;
    opts = opts || {};
    applyHighlight([id], true);
    if (opts.center !== false) centerOnNode(id, true);
  }

  function focusNodes(ids, opts) {
    opts = opts || {};
    const valid = ids.filter((id) => nodes[id]);
    if (!valid.length) { clearHighlight(); return; }
    applyHighlight(valid, opts.pulse !== false);
    fitBox(valid, opts.padding || 70, opts.maxK || 0.95, opts.minK || 0.42, true);
  }

  /* ── события мыши ── */
  function bindEvents() {
    let mode = null, drag = null, pan = null;
    const capture = (id) => { try { vp.setPointerCapture(id); } catch (err) { /* синтетические события */ } };
    const release = (id) => { try { if (vp.hasPointerCapture(id)) vp.releasePointerCapture(id); } catch (err) {} };

    vp.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const nodeEl = e.target.closest('.node');
      if (nodeEl) {
        const id = nodeEl.dataset.id, n = nodes[id];
        if (!n) return;
        mode = 'node';
        drag = { id, n, sx: e.clientX, sy: e.clientY, nx: n.x, ny: n.y, moved: false };
        nodeEl.classList.add('is-dragging');
        capture(e.pointerId);
      } else {
        mode = 'pan';
        pan = { sx: e.clientX, sy: e.clientY, vx: state.vx, vy: state.vy, moved: false };
        vp.classList.add('is-panning');
        capture(e.pointerId);
      }
      e.preventDefault();
    });

    vp.addEventListener('pointermove', (e) => {
      if (mode === 'node' && drag) {
        const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
        if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true;
        if (drag.moved) {
          drag.n.x = drag.nx + dx / state.k; drag.n.y = drag.ny + dy / state.k;
          drag.n.el.style.left = drag.n.x + 'px'; drag.n.el.style.top = drag.n.y + 'px';
          drag.n.linkedEdges.forEach((ed) => { ed.el.setAttribute('d', edgePath(ed)); });
        }
      } else if (mode === 'pan' && pan) {
        const dx = e.clientX - pan.sx, dy = e.clientY - pan.sy;
        if (!pan.moved && Math.hypot(dx, dy) > 4) pan.moved = true;
        if (pan.moved) { state.vx = pan.vx + dx; state.vy = pan.vy + dy; applyView(false); }
      }
    });

    const endPointer = (e) => {
      if (mode === 'node' && drag) {
        drag.n.el.classList.remove('is-dragging');
        if (!drag.moved) {
          if (onSelect) onSelect(drag.id);
          applyHighlight([drag.id], true);
          centerOnNode(drag.id, true);
        }
        release(e.pointerId);
      } else if (mode === 'pan' && pan) {
        vp.classList.remove('is-panning');
        if (!pan.moved && onEmpty) onEmpty();
        release(e.pointerId);
      }
      mode = null; drag = null; pan = null;
    };
    vp.addEventListener('pointerup', endPointer);
    vp.addEventListener('pointercancel', endPointer);

    vp.addEventListener('wheel', (e) => {
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0012));
      zoomAt(e.clientX - r.left, e.clientY - r.top, state.k * factor, false);
    }, { passive: false });

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && onEmpty) onEmpty();
      if (e.key === '+' || e.key === '=') zoomBy(1.2);
      if (e.key === '-' || e.key === '_') zoomBy(1 / 1.2);
    });
  }

  /* ── публичный API ── */
  function init(opts) {
    vp = document.getElementById('viewport');
    world = document.getElementById('world');
    svg = document.getElementById('edges');
    nodesEl = document.getElementById('nodes');
    onSelect = opts.onSelect; onEmpty = opts.onEmpty;
    state = { vx: 10, vy: 8, k: 0.74, selected: [], leftInset: 0 };
    build();
    bindEvents();
    applyView(false);
  }

  function setInset(v) { if (state) state.leftInset = v || 0; }

  return {
    init, selectNode, applyHighlight, clearHighlight, focusNodes, fitAll, zoomBy, centerOnNode, setInset,
    resetView: () => setView(10, 8, 0.74, true),
    getNode: (id) => nodes[id] || null,
    get nodes() { return nodes; },
    get edges() { return edges; },
    get selected() { return state ? state.selected : []; }
  };
})();
