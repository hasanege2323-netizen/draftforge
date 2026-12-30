'use strict';
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cv = $('cv'), cx = cv.getContext('2d'), boxes = new WeakMap();
const box = e => boxes.get(e) || (boxes.set(e, G.bbox(e)), boxes.get(e));
const COLORS = { '#ff0000': 'Red', '#ffff00': 'Yellow', '#00ff00': 'Green', '#00ffff': 'Cyan', '#0000ff': 'Blue', '#ff00ff': 'Magenta', '#ffffff': 'White', '#808080': 'Gray', '#c0c0c0': 'Silver', '#ff7f00': 'Orange' };
const options = (list, cur) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(t)}</option>`).join('');

const App = {
  docs: [], d: null, sel: new Set(), gen: null, req: null, name: '', last: '', lastPt: [0, 0], win: null, panning: false,
  mouse: [0, 0], cur: [0, 0], snap: null, track: null,
  tg: { SNAP: false, GRID: true, ORTHO: false, POLAR: true, OSNAP: true, OTRACK: true, DYN: true, LWT: false },
  modes: { end: true, mid: true, cen: true, int: true, qua: true, per: true, tan: false, nea: false, ins: true },

  // ---------- document ----------
  newDoc(data = {}, name, path = null) {
    const d = { name: name || `Drawing${this.docs.length + 1}.dfc`, path, ents: [], layers: [IO.newLayer('0')], cur: '0', next: 1,
      set: { textH: 2.5, dimH: 2.5, prec: 4, units: 'mm', grid: 10 }, view: { cx: 0, cy: 0, s: 2 }, undo: [], redo: [], dirty: false, ...data };
    this.docs.push(d);
    this.show(d);
  },
  show(d) { this.cancel(); this.d = d; this.sel.clear(); this.refresh(); },
  visible() { const off = new Set(this.d.layers.filter(l => !l.on || l.frozen).map(l => l.name)); return this.d.ents.filter(e => !off.has(e.layer)); },
  editable() { const lock = new Set(this.d.layers.filter(l => l.locked).map(l => l.name)); return this.visible().filter(e => !lock.has(e.layer)); },
  selected(edit) { return (edit ? this.editable() : this.d.ents).filter(e => this.sel.has(e.id)); },
  layerOf(e) { return this.d.layers.find(l => l.name === e.layer) || this.d.layers[0]; },
  add(e) { const n = { ...e, id: this.d.next++, layer: e.layer || this.d.cur }; this.d.ents.push(n); return n; },
  swap(list, fn) {
    const m = new Map(list.map(e => [e.id, [].concat(fn(e))]));
    this.d.ents = this.d.ents.flatMap(e => !m.has(e.id) ? [e] : m.get(e.id).map((n, i) => n === e ? e : { layer: e.layer, ...n, id: i ? this.d.next++ : e.id }));
  },
  pick(p) { const tol = 6 / this.d.view.s, v = this.editable(); for (let i = v.length - 1; i >= 0; i--) if (G.hit(v[i], p, tol)) return v[i]; return null; },
  refs(pts) {
    return pts.map(p => {
      if (!p) return null;
      for (const e of this.d.ents) if (e.t !== 'dim') {
        const i = G.snaps(e).findIndex(s => G.dist(s.p, p) < 1e-7);
        if (i >= 0) return [e.id, i];
      }
      return null;
    });
  },
  associate() {
    const byId = new Map(this.d.ents.map(e => [e.id, e]));
    this.d.ents = this.d.ents.map(d => {
      if (d.t !== 'dim' || !d.ref) return d;
      let n = d;
      d.ref.forEach((r, i) => {
        const e = r && byId.get(r[0]);
        if (!e) return;
        if (r[1] === 'r') {
          if (!e.c) return;
          const p2 = G.polar(e.c, G.ang(d.p1, d.p2), e.r);
          if (G.dist(e.c, d.p1) > 1e-9 || G.dist(p2, d.p2) > 1e-9) n = { ...n, p1: e.c, p2, loc: G.add(d.loc, G.sub(e.c, d.p1)) };
        } else {
          const s = G.snaps(e)[r[1]], key = ['p1', 'p2', 'p3'][i];
          if (s && G.dist(s.p, n[key]) > 1e-9) n = { ...n, [key]: s.p };
        }
      });
      return n;
    });
  },

  // ---------- undo ----------
  state() { const d = this.d; return { ents: d.ents.slice(), layers: JSON.stringify(d.layers), cur: d.cur, next: d.next, set: JSON.stringify(d.set) }; },
  commit(before) {
    this.associate();
    const d = this.d, now = this.state();
    if (before.layers === now.layers && before.set === now.set && before.cur === now.cur && before.ents.length === now.ents.length && before.ents.every((e, i) => e === now.ents[i])) return;
    d.undo.push(before); if (d.undo.length > 200) d.undo.shift();
    d.redo = []; d.dirty = true;
  },
  restore(from, to) {
    this.cancel();
    const s = this.d[from].pop();
    if (!s) return;
    this.d[to].push(this.state());
    Object.assign(this.d, { ents: s.ents, layers: JSON.parse(s.layers), cur: s.cur, next: s.next, set: JSON.parse(s.set), dirty: true });
    this.sel.clear(); this.refresh();
  },
  change(fn) { const b = this.state(); fn(); this.commit(b); this.refresh(); },
  layerChange(fn) { this.prevLayers = JSON.stringify([this.d.layers, this.d.cur]); fn(); },

  // ---------- commands ----------
  exec(text) {
    let n = text.trim().toUpperCase();
    if (!n) n = this.last;
    n = CMDS.ALIASES[n] || n;
    this.cancel();
    if (!n) return;
    this.log('Command: ' + n);
    const direct = {
      NEW: () => this.newDoc(), OPEN: () => this.open(), SAVE: () => this.save(), SAVEAS: () => this.save(true),
      DXFOUT: () => this.export('dxf'), SVGOUT: () => this.export('svg'), PNGOUT: () => this.export('png'),
      U: () => this.restore('undo', 'redo'), UNDO: () => this.restore('undo', 'redo'), REDO: () => this.restore('redo', 'undo'),
      REGEN: () => this.refresh(), PAN: () => { this.panning = true; this.log('Drag to pan; Esc to exit.'); },
      LAYER: () => { $('side').hidden = false; $('layers').scrollIntoView(); }, PROPERTIES: () => { $('side').hidden = !$('side').hidden; },
      LAYERP: () => { if (this.prevLayers) this.change(() => [this.d.layers, this.d.cur] = JSON.parse(this.prevLayers)); }
    };
    if (direct[n]) { direct[n](); return; }
    if (!Object.hasOwn(CMDS, n) || n === 'ALIASES') return this.log('Unknown command.');
    if (n[0] !== '_') this.last = n;
    this.name = n; this.before = this.state(); this.layerSnap = JSON.stringify([this.d.layers, this.d.cur]);
    this.gen = CMDS[n](this);
    this.next();
  },
  next(value) {
    let r;
    try { r = this.gen.next(value); } catch (err) { this.log('Error: ' + err.message); r = { done: true }; }
    if (r.done) return this.finish();
    this.req = r.value;
    this.refresh();
  },
  finish() {
    if (!this.gen) return;
    this.gen = this.req = this.win = null;
    if (JSON.stringify([this.d.layers, this.d.cur]) !== this.layerSnap) this.prevLayers = this.layerSnap;
    this.commit(this.before);
    this.refresh();
  },
  cancel() { if (this.d) { this.finish(); this.win = null; this.panning = false; } },
  parse(s) {
    const n = '(-?(?:\\d+\\.?\\d*|\\.\\d+))';
    let m = s.match(new RegExp(`^(@)?\\s*${n}\\s*,\\s*${n}$`));
    if (m) { const p = [+m[2], +m[3]]; return m[1] ? G.add(this.lastPt, p) : p; }
    m = s.match(new RegExp(`^(@)?\\s*${n}\\s*<\\s*${n}$`));
    if (m) return G.polar(m[1] ? this.lastPt : [0, 0], G.rad(+m[3]), +m[2]);
    return null;
  },
  input(raw) {
    const s = raw.trim();
    if (!this.gen) return this.exec(s);
    const q = this.req, key = s && (q.keys || []).find(k => k.toLowerCase().startsWith(s.toLowerCase()));
    if (key) return this.next(key);
    if (q.type === 'str') return this.next(raw || q.def || '');
    if (!s) return this.next(q.def ?? null);
    const num = Number(s), isNum = Number.isFinite(num), p = this.parse(s);
    if (q.type === 'point') {
      if (p) return this.point(p);
      if (isNum && q.base) return this.point(G.polar(q.base, G.ang(q.base, this.cur), num));
    } else if (q.type === 'dist') {
      if (isNum) return this.next(num);
      if (p) return this.next(G.dist(q.base, p));
    } else if ((q.type === 'num' || q.type === 'angle') && isNum) return this.next(num);
    else if (q.type === 'ent' && p) { const e = this.pick(p); if (e) return this.next({ e, p }); }
    else if (q.type === 'sel' && s.toLowerCase() === 'all') { this.editable().forEach(e => this.sel.add(e.id)); return this.refresh(); }
    this.log('Invalid input.');
  },
  point(p) { this.lastPt = p; this.track = null; this.next(p); },
  log(t) { const h = $('hist'); h.textContent += t + '\n'; h.scrollTop = h.scrollHeight; },
  num(v) { return String(+v.toFixed(this.d.set.prec)); },

  // ---------- view ----------
  toScreen(p) { const v = this.d.view; return [cv.clientWidth / 2 + (p[0] - v.cx) * v.s, cv.clientHeight / 2 - (p[1] - v.cy) * v.s]; },
  toWorld(p) { const v = this.d.view; return [v.cx + (p[0] - cv.clientWidth / 2) / v.s, v.cy - (p[1] - cv.clientHeight / 2) / v.s]; },
  zoom(k, at = [cv.clientWidth / 2, cv.clientHeight / 2]) {
    const v = this.d.view, w = this.toWorld(at), s = Math.min(1e6, Math.max(1e-6, v.s * k));
    v.cx = w[0] - (at[0] - cv.clientWidth / 2) / s; v.cy = w[1] + (at[1] - cv.clientHeight / 2) / s; v.s = s;
    this.draw();
  },
  zoomBox(b) {
    const v = this.d.view;
    v.cx = (b[0] + b[2]) / 2; v.cy = (b[1] + b[3]) / 2;
    v.s = Math.min(cv.clientWidth / (b[2] - b[0] || 100), cv.clientHeight / (b[3] - b[1] || 100)) * .9;
    this.draw();
  },
  zoomExtents() {
    const b = this.visible().map(box);
    if (!b.length) { Object.assign(this.d.view, { cx: 0, cy: 0, s: 2 }); return this.draw(); }
    this.zoomBox(b.reduce((a, q) => [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[2]), Math.max(a[3], q[3])]));
  },

  // ---------- snapping ----------
  locate() {
    const raw = this.toWorld(this.mouse), q = this.req, s = this.d.view.s, tol = 10 / s;
    this.snap = null; this.trackLine = null;
    if (!q || !['point', 'dist', 'angle'].includes(q.type)) return this.cur = raw;
    if (this.tg.OSNAP) {
      const near = this.visible().filter(e => { const b = box(e); return raw[0] >= b[0] - tol && raw[0] <= b[2] + tol && raw[1] >= b[1] - tol && raw[1] <= b[3] + tol; }).slice(0, 100);
      const found = [], prims = near.flatMap(G.prims), on = prims.filter(x => G.dist(G.closest(x, raw), raw) <= tol);
      near.forEach(e => found.push(...G.snaps(e)));
      on.forEach((a, i) => on.slice(i + 1).forEach(b => G.intersect(a, b).forEach(p => found.push({ type: 'int', p }))));
      if (q.base) for (const x of on) {
        if (x.k === 's') {
          const d = G.sub(x.b, x.a), t = G.dot(G.sub(q.base, x.a), d) / (G.dot(d, d) || 1);
          if (t >= 0 && t <= 1) found.push({ type: 'per', p: G.add(x.a, G.mul(d, t)) });
        } else {
          const a = G.ang(x.c, q.base), len = G.dist(x.c, q.base);
          found.push({ type: 'per', p: G.polar(x.c, a, x.r) });
          if (len > x.r) [1, -1].forEach(k => found.push({ type: 'tan', p: G.polar(x.c, a + k * Math.acos(x.r / len), x.r) }));
        }
      }
      let best = tol;
      for (const f of found) if (this.modes[f.type] && G.dist(f.p, raw) < best) { best = G.dist(f.p, raw); this.snap = f; }
      if (!this.snap && this.modes.nea && on.length) this.snap = { type: 'nea', p: G.closest(on[0], raw) };
      if (this.snap) { if (this.snap.type !== 'nea') this.track = this.snap.p; return this.cur = this.snap.p; }
    }
    let p = raw;
    if (q.base && !q.free) {
      const a = G.ang(q.base, raw), r = G.dist(q.base, raw);
      if (this.tg.ORTHO) p = Math.abs(raw[0] - q.base[0]) > Math.abs(raw[1] - q.base[1]) ? [raw[0], q.base[1]] : [q.base[0], raw[1]];
      else if (this.tg.POLAR) {
        const t = Math.round(a / (Math.PI / 4)) * Math.PI / 4;
        if (Math.abs(a - t) < .05) { p = G.polar(q.base, t, r); this.trackLine = [q.base, p]; }
      }
    }
    if (this.tg.SNAP) p = p.map(v => Math.round(v / this.d.set.grid) * this.d.set.grid);
    if (this.tg.OTRACK && this.track) for (const i of [0, 1]) if (Math.abs(p[i] - this.track[i]) * s < 7) {
      p = p.slice(); p[i] = this.track[i]; this.trackLine = [this.track, p];
    }
    return this.cur = p;
  },

  // ---------- rendering ----------
  draw() { if (!this.queued) { this.queued = true; requestAnimationFrame(() => { this.queued = false; this.paint(); }); } },
  path(pts, close) {
    cx.beginPath();
    pts.forEach((p, i) => { const s = this.toScreen(p); i ? cx.lineTo(s[0], s[1]) : cx.moveTo(s[0], s[1]); });
    if (close) cx.closePath();
    cx.stroke();
  },
  text(str, p, h, rot, center) {
    const s = this.toScreen(p), px = h * this.d.view.s / .72;
    cx.save(); cx.translate(s[0], s[1]); cx.rotate(-rot);
    cx.font = `${px}px Arial`; cx.textAlign = center ? 'center' : 'left'; cx.textBaseline = center ? 'middle' : 'alphabetic';
    str.split('\n').forEach((t, i) => cx.fillText(t, 0, i * h * 1.6 * this.d.view.s));
    cx.restore();
  },
  entity(e) {
    const s = this.d.view.s;
    if (e.t === 'line') this.path([e.p1, e.p2]);
    else if (e.t === 'pline') this.path(e.pts, e.closed);
    else if (e.c) {
      const c = this.toScreen(e.c);
      cx.beginPath();
      if (e.t === 'circle') cx.arc(c[0], c[1], e.r * s, 0, G.TAU); else cx.arc(c[0], c[1], e.r * s, -e.a0, -e.a1, true);
      cx.stroke();
    } else if (e.t === 'point') { const p = this.toScreen(e.p); cx.fillRect(p[0] - 2, p[1] - 2, 4, 4); }
    else if (e.t === 'text') this.text(e.text, e.p, e.h, e.rot);
    else {
      const g = G.dimGeom(e);
      g.segs.forEach(x => this.path(x));
      g.arrows.forEach(([p, a]) => {
        cx.beginPath();
        [p, G.polar(p, a + Math.PI - .2, e.h), G.polar(p, a + Math.PI + .2, e.h)].forEach((q, i) => { const t = this.toScreen(q); i ? cx.lineTo(...t) : cx.moveTo(...t); });
        cx.fill();
      });
      this.text(g.label, g.tp, e.h, g.rot, true);
    }
  },
  paint() {
    const W = cv.clientWidth, H = cv.clientHeight, dpr = devicePixelRatio, v = this.d.view;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cx.fillStyle = '#212830'; cx.fillRect(0, 0, W, H);
    const lo = this.toWorld([0, H]), hi = this.toWorld([W, 0]), O = this.toScreen([0, 0]);
    const rule = (x1, y1, x2, y2, c) => { cx.strokeStyle = c; cx.beginPath(); cx.moveTo(x1, y1); cx.lineTo(x2, y2); cx.stroke(); };
    cx.lineWidth = 1; cx.setLineDash([]);
    if (this.tg.GRID) {
      let step = this.d.set.grid;
      while (step * v.s < 8) step *= 5;
      for (let i = Math.ceil(lo[0] / step); i * step <= hi[0]; i++) { const x = this.toScreen([i * step, 0])[0]; rule(x, 0, x, H, i % 5 ? '#2a323d' : '#36404e'); }
      for (let i = Math.ceil(lo[1] / step); i * step <= hi[1]; i++) { const y = this.toScreen([0, i * step])[1]; rule(0, y, W, y, i % 5 ? '#2a323d' : '#36404e'); }
    }
    rule(0, O[1], W, O[1], '#7a3b3f'); rule(O[0], 0, O[0], H, '#3c6e45');
    cx.lineWidth = 2; rule(O[0], O[1], O[0] + 50, O[1], '#e05a5a'); rule(O[0], O[1], O[0], O[1] - 50, '#5ac06a');
    cx.strokeStyle = '#fff'; cx.lineWidth = 1; cx.strokeRect(O[0] - 4, O[1] - 4, 8, 8);
    cx.fillStyle = '#ccc'; cx.font = '12px sans-serif'; cx.fillText('X', O[0] + 55, O[1] + 4); cx.fillText('Y', O[0] - 4, O[1] - 55);

    const layers = new Map(this.d.layers.map(l => [l.name, l]));
    for (const e of this.d.ents) {
      const l = layers.get(e.layer), b = box(e);
      if (!l || !l.on || l.frozen || b[2] < lo[0] || b[0] > hi[0] || b[3] < lo[1] || b[1] > hi[1]) continue;
      const sel = this.sel.has(e.id);
      cx.strokeStyle = cx.fillStyle = sel ? '#4aa3e8' : e.color || l.color;
      cx.globalAlpha = 1 - l.tr / 100;
      cx.lineWidth = this.tg.LWT ? Math.max(1, (e.lw ?? l.lw) * 5) : 1;
      cx.setLineDash(sel ? [6, 3] : IO.LT[l.lt].map(x => Math.abs(x) * 1.5));
      this.entity(e);
    }
    cx.globalAlpha = 1; cx.lineWidth = 1;

    const q = this.req;
    if (q && q.preview) {
      let arg = this.cur;
      if (q.type === 'dist') arg = G.dist(q.base, this.cur);
      if (q.type === 'angle') arg = G.deg(G.ang(q.base, this.cur));
      cx.strokeStyle = cx.fillStyle = '#ddd'; cx.setLineDash([]);
      q.preview(arg).forEach(e => this.entity(e));
    }
    cx.setLineDash([4, 4]); cx.strokeStyle = '#9ad';
    if (q && q.base) this.path([q.base, this.cur]);
    if (this.trackLine) this.path(this.trackLine);
    cx.setLineDash([]);
    cx.fillStyle = '#2f7fd0';
    if (!this.gen) for (const g of this.grips()) { const s = this.toScreen(g.grip.p); cx.fillRect(s[0] - 4, s[1] - 4, 8, 8); }
    const m = this.mouse;
    if (this.win) {
      const a = this.toScreen(this.win), cross = m[0] < a[0];
      cx.fillStyle = cross ? '#3c9a4a33' : '#2f6fd033'; cx.strokeStyle = cross ? '#6d6' : '#6af';
      cx.setLineDash(cross ? [5, 3] : []);
      cx.fillRect(a[0], a[1], m[0] - a[0], m[1] - a[1]); cx.strokeRect(a[0], a[1], m[0] - a[0], m[1] - a[1]);
      cx.setLineDash([]);
    }
    if (this.snap) {
      const s = this.toScreen(this.snap.p);
      cx.strokeStyle = cx.fillStyle = '#5f5'; cx.lineWidth = 2;
      cx.strokeRect(s[0] - 6, s[1] - 6, 12, 12);
      cx.fillText({ end: 'Endpoint', mid: 'Midpoint', cen: 'Center', int: 'Intersection', qua: 'Quadrant', per: 'Perpendicular', tan: 'Tangent', nea: 'Nearest', ins: 'Insertion' }[this.snap.type], s[0] + 10, s[1] - 10);
      cx.lineWidth = 1;
    }
    rule(m[0] - 40, m[1], m[0] + 40, m[1], '#eee'); rule(m[0], m[1] - 40, m[0], m[1] + 40, '#eee');
    cx.strokeRect(m[0] - 4, m[1] - 4, 8, 8);
  },
  grips() {
    const list = this.selected(true);
    if (list.length > 50) return [];
    return list.flatMap(e => {
      const g = (p, set) => ({ e, grip: { p, set } });
      if (e.t === 'line') return [g(e.p1, p => ({ ...e, p1: p })), g(e.p2, p => ({ ...e, p2: p })), g(G.mid(e.p1, e.p2), p => G.transform(e, q => G.add(q, G.sub(p, G.mid(e.p1, e.p2)))))];
      if (e.t === 'pline') return e.pts.map((v, i) => g(v, p => ({ ...e, pts: e.pts.map((x, j) => j === i ? p : x) })));
      if (e.c) return [g(e.c, p => ({ ...e, c: p })), g(G.polar(e.c, e.t === 'arc' ? e.a0 : 0, e.r), p => ({ ...e, r: G.dist(e.c, p) }))];
      if (e.t === 'dim') return e.loc ? [g(e.loc, p => ({ ...e, loc: p }))] : [];
      return [g(e.p, p => ({ ...e, p }))];
    });
  },

  // ---------- mouse ----------
  addSel(e, remove) {
    const all = e.group ? this.editable().filter(x => x.group === e.group) : [e];
    all.forEach(x => remove ? this.sel.delete(x.id) : this.sel.add(x.id));
  },
  click(shift) {
    this.locate();
    const q = this.req, raw = this.toWorld(this.mouse);
    if (q) {
      if (q.type === 'point') return this.point(this.cur);
      if (q.type === 'dist') return this.next(G.dist(q.base, this.cur));
      if (q.type === 'angle') return this.next(G.deg(G.ang(q.base, this.cur)));
      if (q.type === 'ent') { const e = this.pick(raw); return e ? this.next({ e, p: raw }) : this.log('Nothing there.'); }
      if (q.type !== 'sel') return;
    }
    if (this.win) {
      const crossing = this.mouse[0] < this.toScreen(this.win)[0];
      this.editable().filter(e => G.inWindow(e, this.win, raw, crossing)).forEach(e => this.addSel(e, shift));
      this.win = null;
      return this.refresh();
    }
    if (!q) {
      const g = this.grips().find(g => G.dist(this.toScreen(g.grip.p), this.mouse) < 7);
      if (g) { this.hot = g; return this.exec('_GRIP'); }
    }
    const e = this.pick(raw);
    if (e) this.addSel(e, shift); else this.win = raw;
    this.refresh();
  },

  // ---------- files ----------
  native() { const { ents, layers, cur, next, set, view } = this.d; return JSON.stringify({ format: 'dfc1', ents, layers, cur, next, set, view }); },
  async save(as) {
    this.cancel();
    const d = this.d, file = await api.save({ file: as ? null : d.path, name: d.name, ext: 'dfc', data: this.native() });
    if (!file) return;
    Object.assign(d, { path: file, name: file.split(/[\\/]/).pop(), dirty: false });
    this.recent(file); this.refresh(); this.log('Saved ' + file);
  },
  async open(path) {
    try {
      const r = await api.open(path);
      if (!r) return;
      const name = r.file.split(/[\\/]/).pop();
      if (/\.dxf$/i.test(name)) {
        const { skipped, ...data } = IO.fromDXF(r.data);
        this.newDoc(data, name.replace(/\.dxf$/i, '.dfc'));
        const miss = Object.entries(skipped).map(x => x.join(' × ')).join(', ');
        if (miss) this.log('Not imported (unsupported): ' + miss);
        this.zoomExtents();
      } else {
        const { format, ...data } = JSON.parse(r.data);
        if (format !== 'dfc1') throw new Error('Not a DraftForge drawing.');
        this.newDoc(data, name, r.file);
      }
      this.recent(r.file);
    } catch (err) { this.log('Open failed: ' + err.message); }
  },
  recent(f) {
    const list = [f, ...JSON.parse(localStorage.getItem('recent') || '[]').filter(x => x !== f)].slice(0, 8);
    localStorage.setItem('recent', JSON.stringify(list));
  },
  async export(ext) {
    const name = this.d.name.replace(/\.\w+$/, '.' + ext);
    let data, base64 = false;
    if (ext === 'dxf') data = IO.toDXF(this.d);
    else if (ext === 'svg') data = IO.toSVG(this.d, [420, 297], 0).svg;
    else { this.paint(); data = cv.toDataURL('image/png').split(',')[1]; base64 = true; }
    const f = await api.save({ name, ext, data, base64 });
    if (f) this.log('Exported ' + f);
  },
  async plot(paper, scale) {
    const r = IO.toSVG(this.d, paper, scale);
    if (r.clipped) this.log('Warning: drawing is larger than the sheet at this scale and will be clipped.');
    const html = `<!doctype html><meta charset="utf-8"><style>@page{size:${paper[0]}mm ${paper[1]}mm;margin:0}body{margin:0}svg{display:block}</style>${r.svg}`;
    const f = await api.pdf({ html, name: this.d.name.replace(/\.\w+$/, '.pdf') });
    if (f) this.log(`PDF written at 1:${+r.scale.toFixed(3)}: ${f}`);
  },

  // ---------- palettes ----------
  refresh() {
    if (!this.d) return;
    $('fname').textContent = `DraftForge CAD – ${this.d.name}${this.d.dirty ? ' *' : ''}`;
    $('prompt').textContent = this.req ? `${this.name}: ${this.req.msg}:` : 'Command:';
    $('docs').innerHTML = this.docs.map((d, i) => `<button data-doc="${i}" class="${d === this.d ? 'on' : ''}">${esc(d.name)}${d.dirty ? ' *' : ''}</button>`).join('') + '<button data-cmd="NEW">+</button>';
    this.properties(); this.layerPanel(); this.status(); this.draw();
  },
  properties() {
    const list = this.selected(), el = $('props'), e = list[0], n = v => this.num(v);
    this.fields = [];
    if (!e) { el.innerHTML = '<h4>Properties</h4><p>No selection</p>'; return; }
    const F = (label, value, set) => {
      this.fields.push(set);
      return `<tr><td>${label}</td><td><input data-f="${this.fields.length - 1}" value="${esc(value)}"${set ? '' : ' readonly'}></td></tr>`;
    };
    const num = (label, v, fn) => F(label, n(v), fn && (s => { const x = Number(s); return s.trim() && Number.isFinite(x) ? fn(x) : e; }));
    const xy = (label, key) => num(label + ' X', e[key][0], x => ({ ...e, [key]: [x, e[key][1]] })) + num(label + ' Y', e[key][1], y => ({ ...e, [key]: [e[key][0], y] }));
    let rows = '';
    if (list.length === 1) {
      if (e.t === 'line') {
        const len = G.dist(e.p1, e.p2), a = G.ang(e.p1, e.p2);
        rows = xy('Start', 'p1') + xy('End', 'p2') + num('Length', len, v => v > 0 ? { ...e, p2: G.polar(e.p1, a, v) } : e) + num('Angle', G.deg(G.norm(a)), v => ({ ...e, p2: G.polar(e.p1, G.rad(v), len) }));
      } else if (e.c) {
        rows = xy('Center', 'c') + num('Radius', e.r, v => v > 0 ? { ...e, r: v } : e);
        if (e.t === 'circle') rows += num('Diameter', 2 * e.r, v => v > 0 ? { ...e, r: v / 2 } : e) + num('Area', Math.PI * e.r ** 2) + num('Circumference', G.TAU * e.r);
        else rows += num('Start angle', G.deg(G.norm(e.a0)), v => ({ ...e, a0: G.rad(v) })) + num('End angle', G.deg(G.norm(e.a1)), v => ({ ...e, a1: G.rad(v) })) + num('Arc length', e.r * G.norm(e.a1 - e.a0));
      } else if (e.t === 'pline') {
        const b = box(e), w = b[2] - b[0], h = b[3] - b[1];
        const isRect = e.closed && e.pts.length === 4 && e.pts.every(p => (Math.abs(p[0] - b[0]) < 1e-7 || Math.abs(p[0] - b[2]) < 1e-7) && (Math.abs(p[1] - b[1]) < 1e-7 || Math.abs(p[1] - b[3]) < 1e-7));
        const fit = (x, y, W, H) => W > 0 && H > 0 ? { ...e, pts: e.pts.map(p => [x + (p[0] - b[0]) * W / w, y + (p[1] - b[1]) * H / h]) } : e;
        const length = G.prims(e).reduce((t, s) => t + G.dist(s.a, s.b), 0);
        if (isRect) rows = num('Position X', b[0], v => fit(v, b[1], w, h)) + num('Position Y', b[1], v => fit(b[0], v, w, h)) + num('Width', w, v => fit(b[0], b[1], v, h)) + num('Height', h, v => fit(b[0], b[1], w, h)) + num('Area', w * h) + num('Perimeter', length);
        else {
          rows = num('Vertices', e.pts.length) + num('Length', length) + F('Closed (yes/no)', e.closed ? 'yes' : 'no', s => ({ ...e, closed: /^y/i.test(s) }));
          e.pts.slice(0, 100).forEach((p, i) => rows += F('Vertex ' + (i + 1), `${n(p[0])},${n(p[1])}`, s => { const q = this.parse(s); return q ? { ...e, pts: e.pts.map((x, j) => j === i ? q : x) } : e; }));
        }
      } else if (e.t === 'text') rows = xy('Position', 'p') + num('Height', e.h, v => v > 0 ? { ...e, h: v } : e) + num('Rotation', G.deg(e.rot), v => ({ ...e, rot: G.rad(v) })) + F('Text', e.text.replace(/\n/g, '\\n'), s => ({ ...e, text: s.replace(/\\n/g, '\n') }));
      else if (e.t === 'point') rows = xy('Position', 'p');
      else rows = F('Measurement', G.dimGeom(e).label) + num('Text height', e.h, v => v > 0 ? { ...e, h: v } : e);
    }
    el.innerHTML = `<h4>Properties: ${list.length > 1 ? list.length + ' objects' : e.t}</h4><table>
      <tr><td>Layer</td><td><select data-g="layer">${options(this.d.layers.map(l => [l.name, l.name]), e.layer)}</select></td></tr>
      <tr><td>Color</td><td><select data-g="color">${options([['', 'ByLayer'], ...Object.entries(COLORS)], e.color || '')}</select></td></tr>
      <tr><td>Lineweight</td><td><select data-g="lw">${options([['', 'ByLayer'], ...[.13, .25, .35, .5, .7, 1, 2].map(v => [v, v + ' mm'])], e.lw ?? '')}</select></td></tr>${rows}</table>`;
  },
  layerPanel() {
    const chk = (i, k, label, v) => `<label><input type="checkbox" data-l="${i}" data-k="${k}"${v ? ' checked' : ''}>${label}</label>`;
    $('layers').innerHTML = '<h4>Layer Properties <button data-new>New layer</button></h4>' + this.d.layers.map((l, i) => `
      <div class="layer"><input type="radio" title="Current" data-l="${i}" data-k="cur"${l.name === this.d.cur ? ' checked' : ''}>
      <input data-l="${i}" data-k="name" value="${esc(l.name)}"${l.name === '0' ? ' readonly' : ''}><button data-del="${i}" title="Delete">✕</button>
      <select data-l="${i}" data-k="color">${options(Object.entries(COLORS), l.color)}</select>
      <select data-l="${i}" data-k="lt">${options(Object.keys(IO.LT).map(k => [k, k]), l.lt)}</select>
      <select data-l="${i}" data-k="lw">${options([.13, .25, .35, .5, .7, 1, 2].map(v => [v, v + ' mm']), l.lw)}</select>
      <label>Transparency <input type="number" min="0" max="90" data-l="${i}" data-k="tr" value="${l.tr}" style="width:45px"></label>
      ${chk(i, 'on', 'On', l.on)}${chk(i, 'frozen', 'Freeze', l.frozen)}${chk(i, 'locked', 'Lock', l.locked)}${chk(i, 'plot', 'Plot', l.plot)}</div>`).join('');
  },
  status() {
    $('status').innerHTML = `<span id="coords"></span>` + Object.keys(this.tg).map(k => `<button data-tg="${k}" class="${this.tg[k] ? 'on' : ''}">${k}</button>`).join('') +
      `<button data-modes>Snap modes ▾</button><span style="flex:1"></span><span>MODEL</span><span>Layer: ${esc(this.d.cur)}</span><span>${esc(this.d.set.units)}</span><span id="scale"></span>`;
    this.readout();
  },
  readout() {
    const x = this.cur[0].toFixed(4), y = this.cur[1].toFixed(4);
    $('coords').textContent = `X ${x}   Y ${y}`;
    $('scale').textContent = `Zoom ${+this.d.view.s.toPrecision(3)} px/unit`;
    $('dx').placeholder = x; $('dy').placeholder = y;
  },
  menu(x, y, items) {
    const m = $('menu');
    m.innerHTML = '';
    for (const [label, fn] of items) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = ev => { ev.stopPropagation(); m.style.display = 'none'; fn(); };
      m.append(b);
    }
    m.style.display = 'flex';
    m.style.left = Math.min(x, innerWidth - 220) + 'px';
    m.style.top = Math.min(y, innerHeight - m.offsetHeight - 4) + 'px';
  }
};

// ---------- ribbon ----------
const ICONS = {
  LINE: 'M4 20L20 4', PLINE: 'M3 19L8 7L14 15L21 5', CIRCLE: 'M12 3a9 9 0 1 0 .1 0', ARC: 'M4 18A10 10 0 0 1 20 18',
  RECTANG: 'M4 6H20V18H4Z', POLYGON: 'M12 3L21 10L17 20H7L3 10Z', ELLIPSE: 'M2 12a10 6 0 1 0 20 0a10 6 0 1 0-20 0',
  SPLINE: 'M3 18C8 0 14 24 21 6', POINT: 'M10 12H14M12 10V14', HATCH: 'M4 4H20V20H4ZM4 12L12 4M4 20L20 4M12 20L20 12',
  MOVE: 'M12 3V21M3 12H21M9 6L12 3L15 6M18 9L21 12L18 15M9 18L12 21L15 18M6 9L3 12L6 15', COPY: 'M4 4H14V14H4ZM10 10H20V20H10Z',
  ROTATE: 'M19 12A7 7 0 1 1 12 5M12 2L16 5L12 8', MIRROR: 'M12 2V22M9 6L3 18H9ZM15 6L21 18H15Z', SCALE: 'M4 14H10V20H4ZM4 4H20V20',
  TRIM: 'M4 8H20M12 3V6M12 11V21', EXTEND: 'M20 3V21M3 12H17M13 8L17 12L13 16', OFFSET: 'M5 20V9Q5 5 9 5H20M10 20V11H20',
  FILLET: 'M5 3V13Q5 19 11 19H21', CHAMFER: 'M5 3V14L10 19H21', ERASE: 'M5 5L19 19M19 5L5 19', ARRAY: 'M4 4h5v5H4zM15 4h5v5h-5zM4 15h5v5H4zM15 15h5v5h-5z',
  TEXT: 'M5 5H19M12 5V20', DIMLINEAR: 'M4 4V20M20 4V20M4 10H20M7 7L4 10L7 13M17 7L20 10L17 13', LAYER: 'M12 3L22 8L12 13L2 8ZM2 13L12 18L22 13'
};
const icon = c => `<svg viewBox="0 0 24 24"><path d="${ICONS[c] || (c.startsWith('DIM') ? ICONS.DIMLINEAR : c.startsWith('LAY') ? ICONS.LAYER : 'M4 4H20V20H4ZM8 12H16')}"/></svg>`;
const items = s => s.split(',').map(x => x.split(':'));
const DRAW = 'LINE:Line,PLINE:Polyline,CIRCLE:Circle,ARC:Arc,RECTANG:Rectangle,POLYGON:Polygon,ELLIPSE:Ellipse,SPLINE:Spline,POINT:Point,HATCH:Hatch';
const MODIFY = 'MOVE:Move,COPY:Copy,STRETCH:Stretch,ROTATE:Rotate,MIRROR:Mirror,SCALE:Scale,TRIM:Trim,EXTEND:Extend,OFFSET:Offset,FILLET:Fillet,CHAMFER:Chamfer,ARRAY:Array,ERASE:Erase,EXPLODE:Explode,JOIN:Join,BREAK:Break,LENGTHEN:Lengthen,ALIGN:Align';
const DIMS = 'DIMLINEAR:Linear,DIMALIGNED:Aligned,DIMANGULAR:Angular,DIMRADIUS:Radius,DIMDIAMETER:Diameter';
const RIBBON = {
  Home: { Draw: DRAW, Modify: MODIFY, Annotation: 'TEXT:Text,MTEXT:Multiline,LEADER:Leader,CENTERMARK:Center Mark,' + DIMS,
    Layers: 'LAYER:Layer Properties,LAYMCUR:Make Current,LAYERP:Previous,LAYOFF:Off,LAYON:All On,LAYISO:Isolate,LAYFRZ:Freeze,LAYTHW:Thaw All,LAYLCK:Lock,LAYULK:Unlock',
    Properties: 'PROPERTIES:Properties,MATCHPROP:Match', Groups: 'GROUP:Group,UNGROUP:Ungroup' },
  Insert: { Import: 'OPEN:Import DXF' },
  Annotate: { Text: 'TEXT:Text,MTEXT:Multiline,STYLE:Text Style', Dimensions: DIMS + ',DIMSTYLE:Dim Style', Leaders: 'LEADER:Leader,CENTERMARK:Center Mark' },
  View: { Navigate: 'ZOOM:Zoom,ZOOMIN:Zoom In,ZOOMOUT:Zoom Out,ZOOMEXT:Extents,PAN:Pan,REGEN:Regen', Palettes: 'PROPERTIES:Palettes' },
  Manage: { Settings: 'UNITS:Units,PURGE:Purge', Inquiry: 'DIST:Distance,AREA:Area,ID:ID Point,LIST:List' },
  Output: { Plot: 'PLOT:Plot to PDF', Export: 'DXFOUT:DXF,SVGOUT:SVG,PNGOUT:PNG view' }
};
function run(c) {
  if (c === 'ZOOMIN') App.zoom(2);
  else if (c === 'ZOOMOUT') App.zoom(.5);
  else if (c === 'ZOOMEXT') App.zoomExtents();
  else App.exec(c);
}
function ribbon(tab, hidden) {
  $('tabs').innerHTML = Object.keys(RIBBON).map(t => `<button data-tab="${t}" class="${t === tab ? 'on' : ''}">${t}</button>`).join('') + '<button data-min>▴</button>';
  $('ribbon').hidden = !!hidden; $('ribbon').style.display = hidden ? 'none' : 'flex';
  $('ribbon').innerHTML = Object.entries(RIBBON[tab]).map(([name, list]) => `<div class="panel"><div class="tools">${items(list).map(([c, t]) => `<button data-cmd="${c}" title="${t} (${c})">${icon(c)}${t}</button>`).join('')}</div><div class="ptitle">${name} ▾</div></div>`).join('');
  App.tab = tab;
}

// ---------- events ----------
document.addEventListener('click', ev => {
  $('menu').style.display = 'none';
  const t = ev.target.closest('button, .ptitle');
  if (!t) return;
  const d = t.dataset;
  t.blur();
  if (t.className === 'ptitle') t.parentElement.classList.toggle('closed');
  else if (d.cmd) { $('sugg').innerHTML = ''; run(d.cmd); }
  else if (d.tab) ribbon(d.tab);
  else if ('min' in d) ribbon(App.tab, !$('ribbon').hidden);
  else if (d.doc) App.show(App.docs[d.doc]);
  else if (d.tg) {
    App.tg[d.tg] = !App.tg[d.tg];
    if (d.tg === 'ORTHO' && App.tg.ORTHO) App.tg.POLAR = false;
    if (d.tg === 'POLAR' && App.tg.POLAR) App.tg.ORTHO = false;
    App.status(); App.draw();
  } else if ('modes' in d) {
    ev.stopPropagation();
    App.menu(ev.clientX, ev.clientY, Object.keys(App.modes).map(k => [(App.modes[k] ? '✓ ' : '   ') + k.toUpperCase(), () => App.modes[k] = !App.modes[k]]));
  } else if ('new' in d) App.change(() => {
    let i = 1;
    while (App.d.layers.some(l => l.name === 'Layer' + i)) i++;
    App.d.layers.push(IO.newLayer('Layer' + i));
  });
  else if (d.del) {
    const l = App.d.layers[d.del];
    if (l.name === '0' || l.name === App.d.cur || App.d.ents.some(e => e.layer === l.name)) App.log('Cannot delete layer 0, the current layer or a layer in use.');
    else App.change(() => App.d.layers.splice(d.del, 1));
  }
});
$('layers').addEventListener('change', ev => {
  const t = ev.target, k = t.dataset.k, l = App.d.layers[t.dataset.l];
  App.cancel();
  App.layerChange(() => {});
  App.change(() => {
    if (k === 'cur') { l.frozen = false; App.d.cur = l.name; }
    else if (k === 'name') {
      const v = t.value.trim();
      if (!v || /[<>\/\\":;?*|=,]/.test(v) || App.d.layers.some(x => x.name === v)) return;
      App.d.ents = App.d.ents.map(e => e.layer === l.name ? { ...e, layer: v } : e);
      if (App.d.cur === l.name) App.d.cur = v;
      l.name = v;
    } else if (t.type === 'checkbox') l[k] = k === 'frozen' && l.name === App.d.cur ? false : t.checked;
    else if (k === 'lw') l.lw = +t.value;
    else if (k === 'tr') l.tr = Math.max(0, Math.min(90, +t.value || 0));
    else l[k] = t.value;
  });
});
$('props').addEventListener('change', ev => {
  const t = ev.target, { f, g } = t.dataset;
  const list = App.selected(true), value = t.value, set = App.fields[f];
  App.cancel();
  if (!list.length) return App.log('Object is on a locked layer.');
  App.change(() => App.swap(list, e => g ? { ...e, [g]: value === '' ? undefined : g === 'lw' ? +value : value } : set(value)));
});

let drag = null;
cv.addEventListener('mousemove', ev => {
  const m = [ev.offsetX, ev.offsetY];
  if (drag) { const v = App.d.view; v.cx -= (m[0] - drag[0]) / v.s; v.cy += (m[1] - drag[1]) / v.s; drag = m; }
  App.mouse = m;
  App.locate(); App.readout(); App.draw();
  const dyn = $('dyn');
  dyn.style.display = App.tg.DYN ? 'block' : 'none';
  dyn.style.left = Math.min(m[0] + 18, cv.clientWidth - 230) + 'px';
  dyn.style.top = Math.min(m[1] + 18, cv.clientHeight - 30) + 'px';
});
cv.addEventListener('mousedown', ev => {
  ev.preventDefault();
  document.activeElement.blur();
  if (ev.button === 1 && ev.detail === 2) return App.zoomExtents();
  if (ev.button === 1 || (ev.button === 0 && App.panning)) drag = [ev.offsetX, ev.offsetY];
  else if (ev.button === 0) { App.mouse = [ev.offsetX, ev.offsetY]; App.click(ev.shiftKey); }
});
addEventListener('mouseup', () => drag = null);
cv.addEventListener('wheel', ev => { ev.preventDefault(); App.zoom(Math.pow(1.0015, -ev.deltaY), [ev.offsetX, ev.offsetY]); App.locate(); App.readout(); }, { passive: false });
cv.addEventListener('contextmenu', ev => {
  ev.preventDefault();
  const c = name => [name[0] + name.slice(1).toLowerCase(), () => App.exec(name)];
  const list = App.gen
    ? [['Enter', () => App.input('')], ['Cancel', () => App.cancel()], ...(App.req.keys || []).map(k => [k, () => App.input(k)])]
    : [['Repeat ' + App.last, () => App.exec('')], ...(App.sel.size ? ['MOVE', 'COPY', 'ROTATE', 'SCALE', 'MIRROR', 'ERASE', 'PROPERTIES'].map(c) : []), c('UNDO'), c('REDO'), ['Zoom Extents', () => App.zoomExtents()],
      ...JSON.parse(localStorage.getItem('recent') || '[]').map(f => ['Open ' + f.split(/[\\/]/).pop(), () => App.open(f)])];
  App.menu(ev.clientX, ev.clientY, list);
});

function submit(el) { const v = el.value; el.value = ''; $('sugg').innerHTML = ''; if (v) App.log('> ' + v); App.input(v); }
for (const el of [$('line'), $('search')]) el.addEventListener('keydown', ev => {
  const text = App.req && App.req.type === 'str';
  if (ev.key === 'Enter' || (ev.key === ' ' && !text)) { ev.preventDefault(); submit(el); el.blur(); }
  else if (ev.key === 'Tab') {
    ev.preventDefault();
    const first = $('sugg').firstChild;
    if (first) el.value = first.dataset.cmd; else if (App.tg.DYN) $('dx').focus();
  }
});
$('line').addEventListener('input', () => {
  const v = $('line').value.toUpperCase();
  $('sugg').innerHTML = !App.gen && v ? Object.keys(CMDS).filter(k => k !== 'ALIASES' && k[0] !== '_' && k.startsWith(v)).slice(0, 8).map(k => `<button data-cmd="${k}">${k}</button>`).join('') : '';
});
for (const el of [$('dx'), $('dy')]) el.addEventListener('keydown', ev => {
  const x = $('dx'), y = $('dy');
  if (ev.key === 'Tab') { ev.preventDefault(); (el === x ? y : x).focus(); }
  else if (ev.key === 'Enter' || ev.key === ' ') {
    ev.preventDefault();
    let a = x.value.trim(), b = y.value.trim();
    if (b) {
      const rel = (a + b).includes('@') ? '@' : '';
      a = a.replace('@', ''); b = b.replace('@', '');
      a = rel + (a || (rel ? 0 : App.cur[0])) + ',' + b;
    }
    x.value = y.value = ''; el.blur();
    if (a) App.log('> ' + a);
    App.input(a);
  }
});
addEventListener('keydown', ev => {
  const typing = /INPUT|SELECT/.test(document.activeElement.tagName);
  const fkey = { F3: 'OSNAP', F7: 'GRID', F8: 'ORTHO', F9: 'SNAP', F10: 'POLAR', F11: 'OTRACK', F12: 'DYN' }[ev.key];
  if (fkey) { ev.preventDefault(); document.querySelector(`[data-tg="${fkey}"]`).click(); }
  else if (ev.key === 'Escape') {
    $('line').value = $('dx').value = $('dy').value = ''; $('sugg').innerHTML = '';
    document.activeElement.blur();
    if (App.gen || App.win || App.panning) App.cancel(); else App.sel.clear();
    App.log('*Cancel*'); App.refresh();
  } else if (ev.ctrlKey) {
    const c = { n: 'NEW', o: 'OPEN', s: ev.shiftKey ? 'SAVEAS' : 'SAVE', z: 'UNDO', y: 'REDO', p: 'PLOT' }[ev.key.toLowerCase()];
    if (c) { ev.preventDefault(); App.exec(c); }
    else if (ev.key.toLowerCase() === 'a' && !typing) { ev.preventDefault(); App.editable().forEach(e => App.sel.add(e.id)); App.refresh(); }
  } else if (!typing) {
    if (ev.key === 'Delete') App.exec('ERASE');
    else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); App.input(''); }
    else if (ev.key.length === 1) {
      const coord = App.tg.D
