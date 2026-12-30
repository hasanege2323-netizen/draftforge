'use strict';
const G = (() => {
  const TAU = Math.PI * 2, E = 1e-9;
  const add = (a, b) => [a[0] + b[0], a[1] + b[1]], sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const mul = (a, k) => [a[0] * k, a[1] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1];
  const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  const ang = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]);
  const polar = (p, a, r) => [p[0] + r * Math.cos(a), p[1] + r * Math.sin(a)];
  const unit = v => mul(v, 1 / (Math.hypot(v[0], v[1]) || 1));
  const mid = (a, b) => mul(add(a, b), .5);
  const norm = a => ((a % TAU) + TAU) % TAU;
  const deg = r => r * 180 / Math.PI, rad = d => d * Math.PI / 180;
  const onArc = (c, a) => c.full || norm(a - c.a0 + E) <= norm(c.a1 - c.a0) + 2 * E;
  const seg = (a, b, inf) => ({ k: 's', a, b, inf });

  function prims(e) {
    if (e.t === 'line') return [seg(e.p1, e.p2)];
    if (e.t === 'pline') {
      const out = e.pts.slice(1).map((p, i) => seg(e.pts[i], p));
      if (e.closed && e.pts.length > 2) out.push(seg(e.pts[e.pts.length - 1], e.pts[0]));
      return out;
    }
    if (e.t === 'circle') return [{ k: 'c', c: e.c, r: e.r, full: true }];
    if (e.t === 'arc') return [{ k: 'c', c: e.c, r: e.r, a0: e.a0, a1: e.a1 }];
    if (e.t === 'dim') return dimGeom(e).segs.map(s => seg(s[0], s[1]));
    return [];
  }

  function intersect(A, B) {
    if (A.k === 'c' && B.k === 's') return intersect(B, A);
    if (A.k === 's') {
      const d = sub(A.b, A.a), inside = (s, t) => s.inf || (t >= -E && t <= 1 + E);
      if (B.k === 's') {
        const s = sub(B.b, B.a), den = cross(d, s);
        if (Math.abs(den) < 1e-12) return [];
        const w = sub(B.a, A.a), t = cross(w, s) / den, u = cross(w, d) / den;
        return inside(A, t) && inside(B, u) ? [add(A.a, mul(d, t))] : [];
      }
      const len = Math.hypot(d[0], d[1]);
      if (len < E) return [];
      const t0 = dot(sub(B.c, A.a), d) / (len * len), foot = add(A.a, mul(d, t0));
      const h = dist(foot, B.c);
      if (h > B.r + 1e-7) return [];
      const k = Math.sqrt(Math.max(0, B.r * B.r - h * h)) / len;
      return (k * len < 1e-7 ? [t0] : [t0 - k, t0 + k]).filter(t => inside(A, t))
        .map(t => add(A.a, mul(d, t))).filter(p => onArc(B, ang(B.c, p)));
    }
    const d = dist(A.c, B.c);
    if (d < E || d > A.r + B.r + 1e-7 || d < Math.abs(A.r - B.r) - 1e-7) return [];
    const x = (A.r * A.r - B.r * B.r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, A.r * A.r - x * x));
    const a = ang(A.c, B.c), m = polar(A.c, a, x);
    return [polar(m, a + Math.PI / 2, h), polar(m, a - Math.PI / 2, h)]
      .filter(p => onArc(A, ang(A.c, p)) && onArc(B, ang(B.c, p)));
  }

  function closest(q, p) {
    if (q.k === 's') {
      const d = sub(q.b, q.a), t = Math.max(0, Math.min(1, dot(sub(p, q.a), d) / (dot(d, d) || 1)));
      return add(q.a, mul(d, t));
    }
    const a = ang(q.c, p);
    if (onArc(q, a)) return polar(q.c, a, q.r);
    const s = polar(q.c, q.a0, q.r), t = polar(q.c, q.a1, q.r);
    return dist(p, s) < dist(p, t) ? s : t;
  }

  function dimGeom(d) {
    const h = d.h, fmt = v => String(+v.toFixed(d.prec ?? 2));
    let segs = [], arrows = [], tp, rot = 0, label;
    if (d.kind === 'lead') {
      segs = d.pts.slice(1).map((p, i) => [d.pts[i], p]);
      arrows = [[d.pts[0], ang(d.pts[1], d.pts[0])]];
      tp = add(d.pts[d.pts.length - 1], [d.text.length * h * .42 + h / 2, 0]); label = d.text;
    } else if (d.kind === 'rad' || d.kind === 'dia') {
      const r = dist(d.p1, d.p2), a = ang(d.p1, d.loc), edge = polar(d.p1, a, r);
      const start = d.kind === 'dia' ? polar(d.p1, a + Math.PI, r) : d.p1;
      segs = [[start, edge], [edge, d.loc]];
      arrows = [[edge, a]];
      if (d.kind === 'dia') arrows.push([start, a + Math.PI]);
      tp = add(d.loc, [0, h]); label = (d.kind === 'rad' ? 'R' : 'Ø') + fmt(d.kind === 'rad' ? r : 2 * r);
    } else if (d.kind === 'ang') {
      const r = dist(d.p1, d.loc);
      let a = ang(d.p1, d.p2), b = ang(d.p1, d.p3);
      if (norm(ang(d.p1, d.loc) - a) > norm(b - a)) [a, b] = [b, a];
      const sw = norm(b - a), pts = [];
      for (let i = 0; i <= 32; i++) pts.push(polar(d.p1, a + sw * i / 32, r));
      segs = pts.slice(1).map((p, i) => [pts[i], p]);
      segs.push([d.p1, pts[0]], [d.p1, pts[32]]);
      arrows = [[pts[0], ang(pts[1], pts[0])], [pts[32], ang(pts[31], pts[32])]];
      tp = polar(d.p1, a + sw / 2, r + h); label = fmt(deg(sw)) + '°';
    } else {
      let a, b;
      if (d.kind === 'lin') {
        a = d.dir === 'h' ? [d.p1[0], d.loc[1]] : [d.loc[0], d.p1[1]];
        b = d.dir === 'h' ? [d.p2[0], d.loc[1]] : [d.loc[0], d.p2[1]];
      } else {
        const u = unit(sub(d.p2, d.p1)), n = [-u[1], u[0]], off = dot(sub(d.loc, d.p1), n);
        a = add(d.p1, mul(n, off)); b = add(d.p2, mul(n, off));
      }
      segs = [[d.p1, a], [d.p2, b], [a, b]];
      arrows = [[a, ang(b, a)], [b, ang(a, b)]];
      rot = ang(a, b);
      if (Math.cos(rot) < -E || (Math.abs(Math.cos(rot)) < E && Math.sin(rot) < 0)) rot += Math.PI;
      tp = polar(mid(a, b), rot + Math.PI / 2, h); label = fmt(dist(a, b));
    }
    return { segs, arrows, tp, rot, label };
  }

  function bbox(e) {
    let pts = [];
    if (e.t === 'circle' || e.t === 'arc') pts = [sub(e.c, [e.r, e.r]), add(e.c, [e.r, e.r])];
    else if (e.t === 'point') pts = [e.p];
    else if (e.t === 'text') {
      const lines = e.text.split('\n'), w = Math.max(...lines.map(s => s.length)) * e.h * .85;
      const low = -(lines.length - 1) * e.h * 1.6;
      pts = [[0, low], [w, low], [w, e.h], [0, e.h]].map(q => add(e.p, polar([0, 0], Math.atan2(q[1], q[0]) + e.rot, Math.hypot(...q))));
    } else {
      prims(e).forEach(s => pts.push(s.a, s.b));
      if (e.t === 'dim') pts.push(dimGeom(e).tp);
    }
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    return [xs.reduce((a, b) => Math.min(a, b), Infinity), ys.reduce((a, b) => Math.min(a, b), Infinity),
      xs.reduce((a, b) => Math.max(a, b), -Infinity), ys.reduce((a, b) => Math.max(a, b), -Infinity)];
  }

  function hit(e, p, tol) {
    if (e.t === 'point') return dist(e.p, p) <= tol;
    const inBox = b => p[0] >= b[0] - tol && p[0] <= b[2] + tol && p[1] >= b[1] - tol && p[1] <= b[3] + tol;
    if (e.t === 'text') return inBox(bbox(e));
    if (e.t === 'dim' && dist(dimGeom(e).tp, p) <= e.h + tol) return true;
    return prims(e).some(q => dist(closest(q, p), p) <= tol);
  }

  function inWindow(e, a, b, crossing) {
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    const q = bbox(e);
    if (q[0] >= x0 && q[2] <= x1 && q[1] >= y0 && q[3] <= y1) return true;
    if (!crossing || q[0] > x1 || q[2] < x0 || q[1] > y1 || q[3] < y0) return false;
    if (e.t === 'text') return true;
    const c = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const edges = c.map((p, i) => seg(p, c[(i + 1) % 4]));
    const inside = p => p[0] >= x0 && p[0] <= x1 && p[1] >= y0 && p[1] <= y1;
    return prims(e).some(s => (s.k === 's' && inside(s.a)) || edges.some(g => intersect(s, g).length));
  }

  function transform(e, fn) {
    const o = fn([0, 0]), ex = sub(fn([1, 0]), o), ey = sub(fn([0, 1]), o);
    const k = Math.hypot(...ex), mirrored = cross(ex, ey) < 0, n = { ...e };
    for (const key of ['p1', 'p2', 'p3', 'p', 'loc']) if (e[key]) n[key] = fn(e[key]);
    if (e.pts) n.pts = e.pts.map(fn);
    if (e.c) { n.c = fn(e.c); n.r = e.r * k; }
    if (e.t === 'arc') {
      let s = ang(n.c, fn(polar(e.c, e.a0, e.r))), t = ang(n.c, fn(polar(e.c, e.a1, e.r)));
      if (mirrored) [s, t] = [t, s];
      n.a0 = s; n.a1 = t;
    }
    if (e.h) n.h = e.h * k;
    if (e.t === 'text') {
      n.rot = ang(n.p, fn(polar(e.p, e.rot, 1)));
      if (mirrored && Math.cos(n.rot) < 0) n.rot += Math.PI;
    }
    if (e.dir && Math.abs(ex[1]) > Math.abs(ex[0])) n.dir = e.dir === 'h' ? 'v' : 'h';
    return n;
  }

  function snaps(e) {
    const out = [], push = (type, p) => out.push({ type, p });
    if (e.t === 'line' || e.t === 'pline') prims(e).forEach(s => { push('end', s.a); push('end', s.b); push('mid', mid(s.a, s.b)); });
    if (e.c) {
      const c = prims(e)[0];
      push('cen', e.c);
      for (let i = 0; i < 4; i++) if (onArc(c, i * Math.PI / 2)) push('qua', polar(e.c, i * Math.PI / 2, e.r));
      if (e.t === 'arc') {
        push('end', polar(e.c, e.a0, e.r)); push('end', polar(e.c, e.a1, e.r));
        push('mid', polar(e.c, e.a0 + norm(e.a1 - e.a0) / 2, e.r));
      }
    }
    if (e.t === 'text' || e.t === 'point') push('ins', e.p);
    return out;
  }

  function offset(e, d, side) {
    if (e.c) {
      const r = e.r + (dist(side, e.c) > e.r ? d : -d);
      return r > E ? { ...e, r } : null;
    }
    if (e.t !== 'line' && e.t !== 'pline') return null;
    const S = prims(e);
    let near = S[0], best = Infinity;
    S.forEach(s => { const x = dist(closest(s, side), side); if (x < best) { best = x; near = s; } });
    const sign = cross(sub(near.b, near.a), sub(side, near.a)) > 0 ? 1 : -1;
    const moved = S.map(s => {
      const u = unit(sub(s.b, s.a)), v = mul([-u[1], u[0]], sign * d);
      return seg(add(s.a, v), add(s.b, v));
    });
    if (e.t === 'line') return { ...e, p1: moved[0].a, p2: moved[0].b };
    const join = (a, b) => intersect({ ...a, inf: true }, { ...b, inf: true })[0] || a.b;
    const pts = moved.slice(1).map((s, i) => join(moved[i], s));
    if (e.closed) pts.unshift(join(moved[moved.length - 1], moved[0]));
    else { pts.unshift(moved[0].a); pts.push(moved[moved.length - 1].b); }
    return { ...e, pts };
  }

  function trim(e, pick, cutters) {
    const me = prims(e)[0], hits = cutters.flatMap(c => intersect(me, c));
    if (e.t === 'line') {
      const d = sub(e.p2, e.p1), T = p => dot(sub(p, e.p1), d) / dot(d, d);
      const ts = hits.map(T).filter(t => t > 1e-7 && t < 1 - 1e-7), tp = T(pick);
      if (!ts.length) return null;
      const lo = Math.max(0, ...ts.filter(t => t < tp)), hi = Math.min(1, ...ts.filter(t => t >= tp));
      const out = [];
      if (lo > 0) out.push({ ...e, p2: add(e.p1, mul(d, lo)) });
      if (hi < 1) out.push({ ...e, p1: add(e.p1, mul(d, hi)) });
      return out;
    }
    if (e.t === 'circle') {
      const pa = ang(e.c, pick);
      const a = hits.map(p => norm(ang(e.c, p) - pa)).sort((x, y) => x - y);
      if (a.length < 2 || a[a.length - 1] - a[0] < 1e-7) return null;
      return [{ ...e, t: 'arc', a0: pa + a[0], a1: pa + a[a.length - 1] }];
    }
    if (e.t === 'arc') {
      const sw = norm(e.a1 - e.a0), U = p => norm(ang(e.c, p) - e.a0);
      const us = hits.map(U).filter(u => u > 1e-7 && u < sw - 1e-7), up = U(pick);
      if (!us.length) return null;
      const lo = Math.max(0, ...us.filter(u => u < up)), hi = Math.min(sw, ...us.filter(u => u >= up));
      const out = [];
      if (lo > 0) out.push({ ...e, a1: e.a0 + lo });
      if (hi < sw) out.push({ ...e, a0: e.a0 + hi });
      return out;
    }
    return null;
  }

  function extend(e, pick, bounds) {
    if (e.t !== 'line') return null;
    const d = sub(e.p2, e.p1), end = dist(pick, e.p2) < dist(pick, e.p1);
    const ts = bounds.flatMap(b => intersect(seg(e.p1, e.p2, true), b))
      .map(p => dot(sub(p, e.p1), d) / dot(d, d)).filter(t => end ? t > 1 + 1e-7 : t < -1e-7);
    if (!ts.length) return null;
    const p = add(e.p1, mul(d, end ? Math.min(...ts) : Math.max(...ts)));
    return end ? { ...e, p2: p } : { ...e, p1: p };
  }

  // Fillet (r) or chamfer (d1, d2) of two lines. Returns [line1, line2, connector?]
  function corner(l1, p1, l2, p2, o) {
    const I = intersect(seg(l1.p1, l1.p2, true), seg(l2.p1, l2.p2, true))[0];
    if (!I) return null;
    const side = (l, pick) => {
      let u = unit(sub(l.p2, l.p1));
      if (dot(sub(pick, I), u) < 0) u = mul(u, -1);
      return { u, far: dot(sub(l.p1, I), u) > dot(sub(l.p2, I), u) ? l.p1 : l.p2 };
    };
    const A = side(l1, p1), B = side(l2, p2);
    const half = Math.acos(Math.max(-1, Math.min(1, dot(A.u, B.u)))) / 2;
    const d1 = o.r !== undefined ? o.r / Math.tan(half) : o.d1;
    const d2 = o.r !== undefined ? d1 : o.d2;
    const T1 = add(I, mul(A.u, d1)), T2 = add(I, mul(B.u, d2));
    const out = [{ ...l1, p1: A.far, p2: T1 }, { ...l2, p1: B.far, p2: T2 }];
    if (o.r > 0) {
      const c = add(I, mul(unit(add(A.u, B.u)), o.r / Math.sin(half)));
      let a0 = ang(c, T1), a1 = ang(c, T2);
      if (norm(a1 - a0) > Math.PI) [a0, a1] = [a1, a0];
      out.push({ t: 'arc', layer: l1.layer, c, r: o.r, a0, a1 });
    } else if (o.r === undefined && dist(T1, T2) > E) out.push({ t: 'line', layer: l1.layer, p1: T1, p2: T2 });
    return out;
  }

  function hatch(e, gap, a) {
    const turn = (p, t) => [p[0] * Math.cos(t) - p[1] * Math.sin(t), p[0] * Math.sin(t) + p[1] * Math.cos(t)];
    const pts = e.pts && e.pts.map(p => turn(p, -a)), c = e.c && turn(e.c, -a);
    const y0 = c ? c[1] - e.r : Math.min(...pts.map(p => p[1]));
    const y1 = c ? c[1] + e.r : Math.max(...pts.map(p => p[1]));
    if (!(gap > 0) || (y1 - y0) / gap > 5000) return [];
    const out = [];
    for (let y = y0 + gap / 2; y < y1; y += gap) {
      let xs = [];
      if (c) { const w = Math.sqrt(e.r * e.r - (y - c[1]) ** 2); xs = [c[0] - w, c[0] + w]; }
      else pts.forEach((p, i) => {
        const q = pts[(i + 1) % pts.length];
        if ((p[1] > y) !== (q[1] > y)) xs.push(p[0] + (y - p[1]) * (q[0] - p[0]) / (q[1] - p[1]));
      });
      xs.sort((m, n) => m - n);
      for (let i = 0; i + 1 < xs.length; i += 2) out.push({ t: 'line', p1: turn([xs[i], y], a), p2: turn([xs[i + 1], y], a) });
    }
    return out;
  }

  function explode(e) {
    if (e.t === 'pline') return prims(e).map(s => ({ t: 'line', layer: e.layer, color: e.color, p1: s.a, p2: s.b }));
    if (e.t === 'dim') {
      const g = dimGeom(e), base = { layer: e.layer, color: e.color };
      const lines = g.segs.concat(g.arrows.flatMap(([p, a]) => [[p, polar(p, a + Math.PI - .3, e.h)], [p, polar(p, a + Math.PI + .3, e.h)]]));
      const start = polar(g.tp, g.rot + Math.PI, g.label.length * e.h * .42);
      return lines.map(s => ({ ...base, t: 'line', p1: s[0], p2: s[1] }))
        .concat({ ...base, t: 'text', p: start, h: e.h, rot: g.rot, text: g.label });
    }
    return [e];
  }

  return { TAU, add, sub, mul, dot, cross, dist, ang, polar, unit, mid, norm, deg, rad, prims, intersect,
    closest, dimGeom, bbox, hit, inWindow, transform, snaps, offset, trim, extend, corner, hatch, explode };
})();
if (typeof module !== 'undefined') module.exports = G;
```[cite: 1]

Kaydettikten sonra bir sonraki dosyaya geçebiliriz.
