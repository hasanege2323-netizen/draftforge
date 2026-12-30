'use strict';
const CMDS = (() => {
  const P = (msg, o) => ({ type: 'point', msg, ...o });
  const D = (msg, base, o) => ({ type: 'dist', msg, base, ...o });
  const N = (msg, def) => ({ type: 'num', msg: `${msg} <${def}>`, def });
  const S = (msg, def) => ({ type: 'str', msg, def });
  const EN = (msg, o) => ({ type: 'ent', msg, ...o });
  const line = (p1, p2) => ({ t: 'line', p1, p2 });
  const pl = (pts, closed) => ({ t: 'pline', pts, closed });
  const rect = (a, b) => pl([a, [b[0], a[1]], b, [a[0], b[1]]], true);
  const mem = { r: 0, c1: 10, c2: 10, off: 10, gap: 5 };

  function* objects(A) {
    let list = A.selected(true);
    if (!list.length) { yield { type: 'sel', msg: 'Select objects, then press Enter' }; list = A.selected(true); }
    A.sel.clear();
    return list;
  }
  function* movement(A, copy) {
    const list = yield* objects(A);
    if (!list.length) return;
    const base = yield P('Specify base point');
    if (!base) return;
    const fn = to => p => G.add(p, G.sub(to, base));
    do {
      const to = yield P('Specify second point', { base, preview: q => list.slice(0, 300).map(e => G.transform(e, fn(q))) });
      if (!to) return;
      if (copy) list.forEach(e => A.add(G.transform(e, fn(to))));
      else A.swap(list, e => G.transform(e, fn(to)));
    } while (copy);
  }
  const cutters = (A, not) => A.visible().filter(e => e.id !== not.id).flatMap(G.prims);
  function circle3(a, b, c) {
    const d = 2 * G.cross(G.sub(b, a), G.sub(c, a));
    if (Math.abs(d) < 1e-9) return null;
    const u = G.sub(b, a), v = G.sub(c, a), uu = G.dot(u, u), vv = G.dot(v, v);
    const o = G.add(a, [(v[1] * uu - u[1] * vv) / d, (u[0] * vv - v[0] * uu) / d]);
    let a0 = G.ang(o, a), a1 = G.ang(o, c);
    if (d < 0) [a0, a1] = [a1, a0];
    return { t: 'arc', c: o, r: G.dist(o, a), a0, a1 };
  }
  function* points(msg, first) {
    const pts = [first];
    for (;;) {
      const q = yield P(msg, { base: pts[pts.length - 1], keys: ['Close', 'Undo'], preview: p => [pl([...pts, p])] });
      if (q === 'Undo') { if (pts.length > 1) pts.pop(); }
      else if (q === 'Close') return { pts, closed: true };
      else if (!q) return { pts, closed: false };
      else pts.push(q);
    }
  }
  function* dim(A, kind) {
    const base = () => ({ t: 'dim', kind, h: A.d.set.dimH, prec: A.d.set.prec });
    if (kind === 'rad' || kind === 'dia') {
      const q = yield EN('Select arc or circle');
      if (!q || !q.e.c) return A.log('Not an arc or circle.');
      const d = { ...base(), p1: q.e.c, p2: G.polar(q.e.c, G.ang(q.e.c, q.p), q.e.r), ref: [[q.e.id, 'r']] };
      const loc = yield P('Specify text location', { preview: l => [{ ...d, loc: l }] });
      if (loc) A.add({ ...d, loc });
      return;
    }
    const p1 = yield P(kind === 'ang' ? 'Specify angle vertex' : 'Specify first extension line origin');
    if (!p1) return;
    const p2 = yield P('Specify second point', { base: p1 });
    if (!p2) return;
    const d = { ...base(), p1, p2 };
    if (kind === 'ang') d.p3 = yield P('Specify third point', { base: p1 });
    const make = loc => ({ ...d, loc, dir: kind !== 'lin' ? undefined : Math.abs(loc[1] - (p1[1] + p2[1]) / 2) >= Math.abs(loc[0] - (p1[0] + p2[0]) / 2) ? 'h' : 'v' });
    const loc = yield P('Specify dimension line location', { preview: l => [make(l)] });
    if (loc) A.add({ ...make(loc), ref: A.refs([d.p1, d.p2, d.p3]) });
  }
  function* corner(A, chamfer) {
    for (;;) {
      const a = yield EN('Select first line or [Radius/Distance]', { keys: chamfer ? ['Distance'] : ['Radius'] });
      if (!a) return;
      if (a === 'Radius') { mem.r = yield N('Fillet radius', mem.r); continue; }
      if (a === 'Distance') { mem.c1 = yield N('First distance', mem.c1); mem.c2 = yield N('Second distance', mem.c2); continue; }
      const b = yield EN('Select second line');
      if (!b || a.e.t !== 'line' || b.e.t !== 'line' || a.e.id === b.e.id) return A.log('Select two different lines (EXPLODE polylines first).');
      const out = G.corner(a.e, a.p, b.e, b.p, chamfer ? { d1: mem.c1, d2: mem.c2 } : { r: mem.r });
      if (!out) return A.log('Lines are parallel.');
      A.swap([a.e, b.e], e => e.id === a.e.id ? out[0] : out[1]);
      if (out[2]) A.add(out[2]);
      return;
    }
  }
  function* layerPick(A, fn) {
    const q = yield EN('Select object on the layer');
    if (q) A.layerChange(() => fn(A.layerOf(q.e)));
  }

  const C = {
    *LINE(A) {
      const first = yield P('Specify first point');
      if (!first) return;
      let p = first;
      const made = [];
      for (;;) {
        const q = yield P('Specify next point or [Close/Undo]', { base: p, keys: ['Close', 'Undo'], preview: x => [line(p, x)] });
        if (!q) return;
        if (q === 'Close') { if (made.length > 1) A.add(line(p, first)); return; }
        if (q === 'Undo') { const h = made.pop(); if (h) { A.swap([h.e], () => []); p = h.from; } continue; }
        made.push({ e: A.add(line(p, q)), from: p });
        p = q;
      }
    },
    *PLINE(A) {
      const a = yield P('Specify start point');
      if (!a) return;
      const r = yield* points('Specify next point or [Close/Undo]', a);
      if (r.pts.length > 1) A.add(pl(r.pts, r.closed));
    },
    *SPLINE(A) {
      const a = yield P('Specify first fit point');
      if (!a) return;
      const { pts: p, closed } = yield* points('Specify next fit point', a), n = p.length;
      if (n < 3) return A.log('Need at least 3 points.');
      const at = i => p[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))], out = [];
      for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k < 24; k++) {
        const t = k / 24, q = [at(i - 1), at(i), at(i + 1), at(i + 2)];
        out.push([0, 1].map(j => .5 * (2 * q[1][j] + (q[2][j] - q[0][j]) * t + (2 * q[0][j] - 5 * q[1][j] + 4 * q[2][j] - q[3][j]) * t * t + (3 * q[1][j] - q[0][j] - 3 * q[2][j] + q[3][j]) * t ** 3)));
      }
      if (!closed) out.push(p[n - 1]);
      A.add(pl(out, closed));
    },
    *CIRCLE(A) {
      const c = yield P('Specify center point');
      if (!c) return;
      let r = yield D('Specify radius or [Diameter]', c, { keys: ['Diameter'], preview: x => [{ t: 'circle', c, r: x }] });
      if (r === 'Diameter') r = (yield D('Specify diameter', c)) / 2;
      if (r > 0) A.add({ t: 'circle', c, r });
    },
    *ARC(A) {
      const a = yield P('Specify start point');
      const b = a && (yield P('Specify second point on arc', { base: a }));
      const c = b && (yield P('Specify end point', { preview: x => circle3(a, b, x) ? [circle3(a, b, x)] : [] }));
      const arc = c && circle3(a, b, c);
      if (arc) A.add(arc);
    },
    *RECTANG(A) {
      const a = yield P('Specify first corner');
      if (!a) return;
      let b = yield P('Specify other corner or [Dimensions]', { base: a, free: true, keys: ['Dimensions'], preview: x => [rect(a, x)] });
      if (b === 'Dimensions') {
        const w = yield N('Width', 100), h = yield N('Height', 100);
        b = G.add(a, [w, h]);
      }
      if (b) A.add(rect(a, b));
    },
    *POLYGON(A) {
      const n = Math.round(yield N('Number of sides', 6));
      if (!(n >= 3 && n <= 1024)) return;
      const c = yield P('Specify center');
      if (!c) return;
      const circ = (yield S('[Inscribed/Circumscribed] <I>', 'I')).toUpperCase().startsWith('C');
      const r = yield D('Specify radius', c);
      const R = circ ? r / Math.cos(Math.PI / n) : r;
      A.add(pl(Array.from({ length: n }, (_, i) => G.polar(c, -Math.PI / 2 - Math.PI / n + i * G.TAU / n, R)), true));
    },
    *ELLIPSE(A) {
      const c = yield P('Specify center');
      const a = c && (yield P('Specify axis endpoint', { base: c }));
      if (!a) return;
      const rx = G.dist(c, a), t = G.ang(c, a), ry = yield D('Specify other semi-axis length', c);
      A.add(pl(Array.from({ length: 180 }, (_, i) => {
        const u = i * G.TAU / 180, x = rx * Math.cos(u), y = ry * Math.sin(u);
        return G.add(c, [x * Math.cos(t) - y * Math.sin(t), x * Math.sin(t) + y * Math.cos(t)]);
      }), true));
    },
    *POINT(A) { const p = yield P('Specify a point'); if (p) A.add({ t: 'point', p }); },
    *HATCH(A) {
      const q = yield EN('Select closed polyline or circle');
      if (!q || !(q.e.t === 'circle' || (q.e.t === 'pline' && q.e.closed))) return A.log('Needs a closed polyline or circle.');
      mem.gap = yield N('Line spacing', mem.gap);
      const a = yield N('Angle', 45);
      G.hatch(q.e, mem.gap, G.rad(a)).forEach(l => A.add(l));
    },
    *MOVE(A) { yield* movement(A, false); },
    *COPY(A) { yield* movement(A, true); },
    *ROTATE(A) {
      const list = yield* objects(A);
      const b = list.length && (yield P('Specify base point'));
      if (!b) return;
      const fn = d => p => G.add(b, G.polar([0, 0], G.ang(b, p) + G.rad(d), G.dist(b, p)));
      const d = yield { type: 'angle', msg: 'Specify rotation angle', base: b, preview: x => list.slice(0, 300).map(e => G.transform(e, fn(x))) };
      if (d !== null) A.swap(list, e => G.transform(e, fn(d)));
    },
    *SCALE(A) {
      const list = yield* objects(A);
      const b = list.length && (yield P('Specify base point'));
      if (!b) return;
      const k = yield N('Scale factor', 1);
      if (k > 0) A.swap(list, e => G.transform(e, p => G.add(b, G.mul(G.sub(p, b), k))));
    },
    *MIRROR(A) {
      const list = yield* objects(A);
      const a = list.length && (yield P('First point of mirror line'));
      if (!a) return;
      const fn = b => p => {
        const u = G.unit(G.sub(b, a)), v = G.sub(p, a);
        return G.add(a, G.sub(G.mul(u, 2 * G.dot(v, u)), v));
      };
      const b = yield P('Second point of mirror line', { base: a, preview: x => list.slice(0, 300).map(e => G.transform(e, fn(x))) });
      if (!b) return;
      const erase = (yield S('Erase source objects? [Yes/No] <N>', 'N')).toUpperCase().startsWith('Y');
      if (erase) A.swap(list, e => G.transform(e, fn(b)));
      else list.forEach(e => A.add(G.transform(e, fn(b))));
    },
    *ARRAY(A) {
      const list = yield* objects(A);
      if (!list.length) return;
      const type = (yield S('[Rectangular/Polar] <R>', 'R')).toUpperCase();
      if (type.startsWith('P')) {
        const c = yield P('Center of array');
        if (!c) return;
        const n = Math.min(1000, Math.round(yield N('Number of items', 6))), fill = G.rad(yield N('Angle to fill', 360));
        const step = fill / (Math.abs(fill) >= G.TAU - 1e-9 ? n : n - 1);
        for (let i = 1; i < n; i++) list.forEach(e => A.add(G.transform(e, p => G.add(c, G.polar([0, 0], G.ang(c, p) + i * step, G.dist(c, p))))));
      } else {
        const r = Math.round(yield N('Rows', 2)), c = Math.round(yield N('Columns', 3));
        const dy = yield N('Row spacing', 100), dx = yield N('Column spacing', 100);
        if (r * c * list.length > 100000) return A.log('Array too large.');
        for (let i = 0; i < r; i++) for (let j = 0; j < c; j++) if (i || j) list.forEach(e => A.add(G.transform(e, p => G.add(p, [j * dx, i * dy]))));
      }
    },
    *OFFSET(A) {
      mem.off = yield N('Offset distance', mem.off);
      for (;;) {
        const q = yield EN('Select object to offset');
        if (!q) return;
        const side = yield P('Specify point on side to offset');
        if (!side) return;
        const n = G.offset(q.e, mem.off, side);
        if (n) { delete n.id; A.add(n); } else A.log('Cannot offset that object.');
      }
    },
    *TRIM(A) {
      for (;;) {
        const q = yield EN('Click the portion to trim (all objects are cutting edges)');
        if (!q) return;
        let e = q.e;
        if (e.t === 'pline') {
          const parts = G.explode(e);
          A.swap([e], () => parts);
          e = A.pick(q.p);
        }
        const out = e && G.trim(e, q.p, cutters(A, e));
        if (out) A.swap([e], () => out); else A.log('No cutting intersection.');
      }
    },
    *EXTEND(A) {
      for (;;) {
        const q = yield EN('Click near the end of a line to extend');
        if (!q) return;
        const n = G.extend(q.e, q.p, cutters(A, q.e));
        if (n) A.swap([q.e], () => n); else A.log('No boundary found.');
      }
    },
    *FILLET(A) { yield* corner(A, false); },
    *CHAMFER(A) { yield* corner(A, true); },
    *ERASE(A) { A.swap(yield* objects(A), () => []); },
    *EXPLODE(A) { A.swap(yield* objects(A), G.explode); },
    *JOIN(A) {
      const all = (yield* objects(A)).filter(e => e.t === 'line' || (e.t === 'pline' && !e.closed));
      const rest = all.slice(), used = [], made = [], same = (a, b) => G.dist(a, b) < 1e-6;
      const ends = e => e.t === 'line' ? [e.p1, e.p2] : e.pts.slice();
      while (rest.length) {
        const first = rest.shift();
        let pts = ends(first), found = true;
        const group = [first];
        while (found) {
          found = false;
          for (let i = 0; i < rest.length; i++) {
            let q = ends(rest[i]);
            const a = pts[0], z = pts[pts.length - 1], s = q[0], t = q[q.length - 1];
            if (same(z, s)) pts = pts.concat(q.slice(1));
            else if (same(z, t)) pts = pts.concat(q.reverse().slice(1));
            else if (same(a, t)) pts = q.concat(pts.slice(1));
            else if (same(a, s)) pts = q.reverse().concat(pts.slice(1));
            else continue;
            group.push(...rest.splice(i, 1));
            found = true;
            break;
          }
        }
        if (group.length < 2) continue;
        const closed = same(pts[0], pts[pts.length - 1]);
        if (closed) pts.pop();
        used.push(...group);
        made.push({ ...pl(pts, closed), layer: first.layer });
      }
      A.swap(used, () => []);
      made.forEach(e => A.add(e));
      A.log(`${made.length} polyline(s) created.`);
    },
    *BREAK(A) {
      const q = yield EN('Select line, arc or circle at the first break point');
      const b = q && (yield P('Specify second break point'));
      if (!b) return;
      const mark = p => q.e.c ? { k: 's', a: q.e.c, b: G.polar(q.e.c, G.ang(q.e.c, p), q.e.r * 2) } : (() => {
        const f = G.closest({ k: 's', a: q.e.p1, b: q.e.p2 }, p), t = G.ang(q.e.p1, q.e.p2) + Math.PI / 2;
        return { k: 's', a: G.polar(f, t, 1), b: G.polar(f, t, -1) };
      })();
      let between;
      if (q.e.c) between = G.polar(q.e.c, G.ang(q.e.c, q.p) + G.norm(G.ang(q.e.c, b) - G.ang(q.e.c, q.p)) / 2, q.e.r);
      else if (q.e.t === 'line') between = G.mid(q.p, b);
      else return A.log('EXPLODE polylines first.');
      const out = G.trim(q.e, between, [mark(q.p), mark(b)]);
      if (out) A.swap([q.e], () => out);
    },
    *STRETCH(A) {
      const a = yield P('Crossing window: first corner');
      const b = a && (yield P('Opposite corner', { base: a, free: true, preview: x => [rect(a, x)] }));
      const base = b && (yield P('Specify base point'));
      const to = base && (yield P('Specify second point', { base }));
      if (!to) return;
      const v = G.sub(to, base);
      const inside = p => p[0] >= Math.min(a[0], b[0]) && p[0] <= Math.max(a[0], b[0]) && p[1] >= Math.min(a[1], b[1]) && p[1] <= Math.max(a[1], b[1]);
      const mv = p => inside(p) ? G.add(p, v) : p;
      A.swap(A.editable().filter(e => G.inWindow(e, a, b, true)), e => {
        if (e.t === 'line') return { ...e, p1: mv(e.p1), p2: mv(e.p2) };
        if (e.t === 'pline') return { ...e, pts: e.pts.map(mv) };
        if (e.c) return inside(e.c) ? G.transform(e, p => G.add(p, v)) : e;
        if (e.p) return { ...e, p: mv(e.p) };
        return e;
      });
    },
    *LENGTHEN(A) {
      const d = yield N('Length to add (negative shortens)', 10);
      for (;;) {
        const q = yield EN('Select a line near the end to change');
        if (!q) return;
        const e = q.e;
        if (e.t !== 'line' || G.dist(e.p1, e.p2) + d <= 0) { A.log('Cannot lengthen that object.'); continue; }
        const end = G.dist(q.p, e.p2) < G.dist(q.p, e.p1) ? 'p2' : 'p1', other = end === 'p2' ? e.p1 : e.p2;
        A.swap([e], () => ({ ...e, [end]: G.polar(other, G.ang(other, e[end]), G.dist(e.p1, e.p2) + d) }));
      }
    },
    *ALIGN(A) {
      const list = yield* objects(A);
      const s1 = list.length && (yield P('First source point'));
      const d1 = s1 && (yield P('First destination point', { base: s1 }));
      const s2 = d1 && (yield P('Second source point'));
      const d2 = s2 && (yield P('Second destination point', { base: d1 }));
      if (!d2) return;
      const t = G.ang(d1, d2) - G.ang(s1, s2);
      A.swap(list, e => G.transform(e, p => G.polar(d1, G.ang(s1, p) + t, G.dist(s1, p))));
    },
    *TEXT(A) {
      const p = yield P('Specify start point');
      if (!p) return;
      const h = yield N('Height', A.d.set.textH), rot = yield N('Rotation angle', 0), text = yield S('Enter text');
      A.d.set.textH = h;
      if (text) A.add({ t: 'text', p, h, rot: G.rad(rot), text });
    },
    *MTEXT(A) {
      const p = yield P('Specify insertion point');
      if (!p) return;
      const h = yield N('Height', A.d.set.textH), lines = [];
      for (;;) { const s = yield S('Enter line (empty line finishes)'); if (!s) break; lines.push(s); }
      if (lines.length) A.add({ t: 'text', p, h, rot: 0, text: lines.join('\n') });
    },
    *DIMLINEAR(A) { yield* dim(A, 'lin'); },
    *DIMALIGNED(A) { yield* dim(A, 'ali'); },
    *DIMANGULAR(A) { yield* dim(A, 'ang'); },
    *DIMRADIUS(A) { yield* dim(A, 'rad'); },
    *DIMDIAMETER(A) { yield* dim(A, 'dia'); },
    *LEADER(A) {
      const a = yield P('Specify arrowhead point');
      const b = a && (yield P('Specify landing point', { base: a, preview: x => [line(a, x)] }));
      if (!b) return;
      const text = yield S('Enter annotation text');
      if (text) A.add({ t: 'dim', kind: 'lead', pts: [a, b], text, h: A.d.set.dimH });
    },
    *CENTERMARK(A) {
      const q = yield EN('Select arc or circle');
      if (!q || !q.e.c) return;
      const c = q.e.c, r = q.e.r * 1.2;
      A.add(line([c[0] - r, c[1]], [c[0] + r, c[1]]));
      A.add(line([c[0], c[1] - r], [c[0], c[1] + r]));
    },
    *DIMSTYLE(A) {
      A.d.set.dimH = yield N('Dimension text and arrow height', A.d.set.dimH);
      A.d.set.prec = Math.max(0, Math.min(8, Math.round(yield N('Decimal places', A.d.set.prec))));
    },
    *STYLE(A) { A.d.set.textH = yield N('Default text height', A.d.set.textH); },
    *UNITS(A) {
      A.d.set.units = yield S(`Unit label <${A.d.set.units}>`, A.d.set.units);
      A.d.set.prec = Math.max(0, Math.min(8, Math.round(yield N('Decimal places', A.d.set.prec))));
    },
    *MATCHPROP(A) {
      const q = yield EN('Select source object');
      if (!q) return;
      A.swap(yield* objects(A), e => ({ ...e, layer: q.e.layer, color: q.e.color, lw: q.e.lw }));
    },
    *GROUP(A) { const list = yield* objects(A), g = 'g' + A.d.next; A.swap(list, e => ({ ...e, group: g })); },
    *UNGROUP(A) { A.swap(yield* objects(A), e => ({ ...e, group: undefined })); },
    *DIST(A) {
      const a = yield P('First point');
      const b = a && (yield P('Second point', { base: a }));
      if (b) A.log(`Distance = ${A.num(G.dist(a, b))}, Angle = ${A.num(G.deg(G.norm(G.ang(a, b))))}°, ΔX = ${A.num(b[0] - a[0])}, ΔY = ${A.num(b[1] - a[1])}`);
    },
    *AREA(A) {
      const q = yield EN('Select closed polyline or circle');
      if (!q) return;
      const e = q.e;
      if (e.t === 'circle') A.log(`Area = ${A.num(Math.PI * e.r * e.r)}, Circumference = ${A.num(G.TAU * e.r)}`);
      else if (e.t === 'pline' && e.closed) {
        const s = e.pts.reduce((t, p, i) => t + G.cross(p, e.pts[(i + 1) % e.pts.length]), 0) / 2;
        A.log(`Area = ${A.num(Math.abs(s))}, Perimeter = ${A.num(G.prims(e).reduce((t, x) => t + G.dist(x.a, x.b), 0))}`);
      } else A.log('Object is not closed.');
    },
    *ID(A) { const p = yield P('Specify point'); if (p) A.log(`X = ${A.num(p[0])}  Y = ${A.num(p[1])}`); },
    *LIST(A) { (yield* objects(A)).forEach(e => A.log(JSON.stringify(e))); },
    *PURGE(A) {
      A.layerChange(() => A.d.layers = A.d.layers.filter(l => l.name === '0' || l.name === A.d.cur || A.d.ents.some(e => e.layer === l.name)));
    },
    *ZOOM(A) {
      const k = yield S('[Extents/Window/In/Out] <E>', 'E'), c = k[0].toUpperCase();
      if (c === 'E') A.zoomExtents();
      else if (c === 'I') A.zoom(2);
      else if (c === 'O') A.zoom(.5);
      else if (c === 'W') {
        const a = yield P('First corner');
        const b = a && (yield P('Opposite corner', { base: a, free: true, preview: x => [rect(a, x)] }));
        if (b) A.zoomBox([Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]);
      }
    },
    *LAYMCUR(A) { yield* layerPick(A, l => A.d.cur = l.name); },
    *LAYOFF(A) { yield* layerPick(A, l => l.on = false); },
    *LAYFRZ(A) { yield* layerPick(A, l => { if (l.name !== A.d.cur) l.frozen = true; }); },
    *LAYLCK(A) { yield* layerPick(A, l => l.locked = true); },
    *LAYULK(A) { yield* layerPick(A, l => l.locked = false); },
    *LAYISO(A) { yield* layerPick(A, l => { A.d.layers.forEach(x => x.on = x === l); A.d.cur = l.name; }); },
    *LAYON(A) { A.layerChange(() => A.d.layers.forEach(l => l.on = true)); },
    *LAYTHW(A) { A.layerChange(() => A.d.layers.forEach(l => l.frozen = false)); },
    *_GRIP(A) {
      const { e, grip } = A.hot;
      const p = yield P('Specify new grip position', { base: grip.p, preview: x => [grip.set(x)] });
      if (p) A.swap([e], () => grip.set(p));
    },
    *PLOT(A) {
      const sizes = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841] };
      const name = (yield S('Paper [A4/A3/A2/A1/A0] <A4>', 'A4')).toUpperCase();
      const scale = yield N('Scale 1:n (0 = fit)', 0);
      A.plot(sizes[name] || sizes.A4, scale);
    }
  };
  C.ALIASES = { L: 'LINE', PL: 'PLINE', C: 'CIRCLE', A: 'ARC', REC: 'RECTANG', POL: 'POLYGON', EL: 'ELLIPSE', SPL: 'SPLINE',
    H: 'HATCH', PO: 'POINT', M: 'MOVE', CO: 'COPY', RO: 'ROTATE', MI: 'MIRROR', SC: 'SCALE', S: 'STRETCH', TR: 'TRIM',
    EX: 'EXTEND', O: 'OFFSET', F: 'FILLET', CHA: 'CHAMFER', AR: 'ARRAY', E: 'ERASE', X: 'EXPLODE', J: 'JOIN',
    AL: 'ALIGN', BR: 'BREAK', T: 'TEXT', MT: 'MTEXT', DIM: 'DIMLINEAR', DIMENSION: 'DIMLINEAR', DLI: 'DIMLINEAR',
    DAL: 'DIMALIGNED', DAN: 'DIMANGULAR', DRA: 'DIMRADIUS', DDI: 'DIMDIAMETER', LE: 'LEADER', Z: 'ZOOM',
    P: 'PAN', RE: 'REGEN', LA: 'LAYER', MA: 'MATCHPROP', G: 'GROUP', EXPORT: 'DXFOUT' };
  return C;
})();
```[cite: 1, 5]

Kaydettikten sonra bir sonraki dosyayı sorabilirsin[cite: 1, 5].
