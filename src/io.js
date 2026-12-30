'use strict';
const IO = (() => {
  const g = typeof G !== 'undefined' ? G : require('./geometry');
  const ACI = { '#ff0000': 1, '#ffff00': 2, '#00ff00': 3, '#00ffff': 4, '#0000ff': 5, '#ff00ff': 6, '#ffffff': 7, '#808080': 8, '#c0c0c0': 9, '#ff7f00': 30 };
  const hex = n => Object.keys(ACI).find(k => ACI[k] === n) || '#ffffff';
  const LT = { Continuous: [], Dashed: [6, -3], Center: [12, -3, 3, -3], Hidden: [3, -3] };
  const newLayer = name => ({ name, color: '#ffffff', lt: 'Continuous', lw: .25, tr: 0, on: true, frozen: false, locked: false, plot: true });

  function toDXF(doc) {
    const o = [], w = (...a) => { for (let i = 0; i < a.length; i += 2) o.push(a[i], a[i + 1]); };
    const enc = s => s.replace(/Ø/g, '%%c').replace(/°/g, '%%d').replace(/±/g, '%%p');
    w(0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1009', 0, 'ENDSEC', 0, 'SECTION', 2, 'TABLES');
    w(0, 'TABLE', 2, 'LTYPE', 70, 4);
    for (const [name, p] of Object.entries(LT)) {
      w(0, 'LTYPE', 2, name.toUpperCase(), 70, 0, 3, name, 72, 65, 73, p.length, 40, p.reduce((a, b) => a + Math.abs(b), 0));
      p.forEach(v => w(49, v));
    }
    w(0, 'ENDTAB', 0, 'TABLE', 2, 'LAYER', 70, doc.layers.length);
    for (const l of doc.layers) w(0, 'LAYER', 2, l.name, 70, (l.frozen ? 1 : 0) | (l.locked ? 4 : 0),
      62, (l.on ? 1 : -1) * ACI[l.color], 6, l.lt.toUpperCase());
    w(0, 'ENDTAB', 0, 'ENDSEC', 0, 'SECTION', 2, 'ENTITIES');
    const xy = (p, c = 10) => w(c, p[0], c + 10, p[1], c + 20, 0);
    const head = (type, e) => { w(0, type, 8, e.layer); if (e.color) w(62, ACI[e.color]); };
    for (const src of doc.ents) for (const e of src.t === 'dim' ? g.explode(src) : [src]) {
      if (e.t === 'line') { head('LINE', e); xy(e.p1); xy(e.p2, 11); }
      else if (e.t === 'circle') { head('CIRCLE', e); xy(e.c); w(40, e.r); }
      else if (e.t === 'arc') { head('ARC', e); xy(e.c); w(40, e.r, 50, g.deg(g.norm(e.a0)), 51, g.deg(g.norm(e.a1))); }
      else if (e.t === 'point') { head('POINT', e); xy(e.p); }
      else if (e.t === 'pline') {
        head('POLYLINE', e); w(66, 1, 70, e.closed ? 1 : 0);
        e.pts.forEach(p => { w(0, 'VERTEX', 8, e.layer); xy(p); });
        w(0, 'SEQEND', 8, e.layer);
      } else if (e.t === 'text') e.text.split('\n').forEach((s, i) => {
        head('TEXT', e); xy(g.polar(e.p, e.rot - Math.PI / 2, i * e.h * 1.6)); w(40, e.h, 1, enc(s), 50, g.deg(e.rot));
      });
    }
    w(0, 'ENDSEC', 0, 'EOF');
    return o.join('\r\n') + '\r\n';
  }

  function fromDXF(text) {
    const L = text.split(/\r?\n/), recs = [];
    let rec = null;
    for (let i = 0; i + 1 < L.length; i += 2) {
      const c = parseInt(L[i], 10), v = L[i + 1].trim();
      if (c === 0) recs.push(rec = { type: v, all: [] });
      else if (rec) rec.all.push([c, v]);
    }
    const get = (r, c, d = 0) => { const x = r.all.find(q => q[0] === c); return x ? x[1] : d; };
    const num = (r, c, d = 0) => parseFloat(get(r, c, d));
    const dec = s => String(s).replace(/%%c/gi, 'Ø').replace(/%%d/gi, '°').replace(/%%p/gi, '±');
    const layers = [newLayer('0')], ents = [], skipped = {};
    let section = '', poly = null;
    const bulged = (V, closed) => {
      const out = [];
      V.forEach((v, i) => {
        out.push(v.p);
        const next = V[(i + 1) % V.length];
        if (!v.b || (!closed && i === V.length - 1)) return;
        const th = 4 * Math.atan(v.b), chord = g.dist(v.p, next.p), r = chord / (2 * Math.sin(th / 2));
        const c = g.polar(g.mid(v.p, next.p), g.ang(v.p, next.p) + Math.PI / 2, r * Math.cos(th / 2));
        const n = Math.ceil(Math.abs(th) / .1);
        for (let k = 1; k < n; k++) out.push(g.polar(c, g.ang(c, v.p) + th * k / n, Math.abs(r)));
      });
      return out;
    };
    for (const r of recs) {
      if (r.type === 'SECTION') { section = get(r, 2); continue; }
      if (section === 'TABLES' && r.type === 'LAYER') {
        const name = get(r, 2, '0'), c = num(r, 62, 7), flags = num(r, 70);
        let l = layers.find(x => x.name === name);
        if (!l) layers.push(l = newLayer(name));
        const lt = String(get(r, 6, '')).toUpperCase();
        Object.assign(l, { color: hex(Math.abs(c)), on: c >= 0, frozen: !!(flags & 1), locked: !!(flags & 4),
          lt: Object.keys(LT).find(k => k.toUpperCase() === lt) || 'Continuous' });
      }
      if (section !== 'ENTITIES') continue;
      const base = { layer: get(r, 8, '0') };
      if (r.all.some(q => q[0] === 62)) base.color = hex(num(r, 62));
      const P = (c = 10) => [num(r, c), num(r, c + 10)];
      const put = e => ents.push({ ...base, ...e });
      if (r.type === 'LINE') put({ t: 'line', p1: P(), p2: P(11) });
      else if (r.type === 'CIRCLE') put({ t: 'circle', c: P(), r: num(r, 40) });
      else if (r.type === 'ARC') put({ t: 'arc', c: P(), r: num(r, 40), a0: g.rad(num(r, 50)), a1: g.rad(num(r, 51)) });
      else if (r.type === 'POINT') put({ t: 'point', p: P() });
      else if (r.type === 'TEXT' || r.type === 'MTEXT') {
        let s = r.all.filter(q => q[0] === 3 || q[0] === 1).map(q => q[1]).join('');
        if (r.type === 'MTEXT') s = s.replace(/\\P/g, '\n').replace(/\\[A-Za-z][^;\\]*;|[{}]/g, '');
        put({ t: 'text', p: P(), h: num(r, 40, 2.5), rot: g.rad(num(r, 50)), text: dec(s) });
      } else if (r.type === 'LWPOLYLINE') {
        const V = [];
        for (const [c, v] of r.all) {
          if (c === 10) V.push({ p: [+v, 0], b: 0 });
          if (c === 20 && V.length) V[V.length - 1].p[1] = +v;
          if (c === 42 && V.length) V[V.length - 1].b = +v;
        }
        const closed = !!(num(r, 70) & 1);
        put({ t: 'pline', pts: bulged(V, closed), closed });
      } else if (r.type === 'POLYLINE') poly = { base, V: [], closed: !!(num(r, 70) & 1) };
      else if (r.type === 'VERTEX' && poly) poly.V.push({ p: P(), b: num(r, 42) });
      else if (r.type === 'SEQEND' && poly) {
        ents.push({ ...poly.base, t: 'pline', pts: bulged(poly.V, poly.closed), closed: poly.closed });
        poly = null;
      } else if (r.type !== 'ENDSEC' && r.type !== 'EOF') skipped[r.type] = (skipped[r.type] || 0) + 1;
    }
    for (const e of ents) if (!layers.some(l => l.name === e.layer)) layers.push(newLayer(e.layer));
    ents.forEach((e, i) => e.id = i + 1);
    return { layers, ents, next: ents.length + 1, skipped };
  }

  function toSVG(doc, [W, H], scale) {
    const list = doc.ents.filter(e => { const l = doc.layers.find(x => x.name === e.layer); return l.on && !l.frozen && l.plot; });
    const b = list.map(g.bbox).reduce((a, q) => [Math.min(a[0], q[0]), Math.min(a[1], q[1]), Math.max(a[2], q[2]), Math.max(a[3], q[3])], [Infinity, Infinity, -Infinity, -Infinity]);
    if (!list.length) b.splice(0, 4, 0, 0, 1, 1);
    const s = scale || Math.max((b[2] - b[0]) / (W - 20), (b[3] - b[1]) / (H - 20)) || 1;
    const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const vx = (b[0] + b[2]) / 2 - W * s / 2, vy = -(b[1] + b[3]) / 2 - H * s / 2;
    let out = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}mm" height="${H}mm" viewBox="${vx} ${vy} ${W * s} ${H * s}">`;
    for (const e of list) {
      const l = doc.layers.find(x => x.name === e.layer), c0 = e.color || l.color, c = c0 === '#ffffff' ? '#000000' : c0;
      const sw = (e.lw ?? l.lw) * s, dash = LT[l.lt].map(v => Math.abs(v) * s).join(' ');
      const st = `fill="none" stroke="${c}" stroke-width="${sw}" opacity="${1 - l.tr / 100}" stroke-dasharray="${dash}"`;
      for (const q of e.t === 'dim' ? g.explode(e) : [e]) {
        if (q.t === 'line') out += `<line x1="${q.p1[0]}" y1="${-q.p1[1]}" x2="${q.p2[0]}" y2="${-q.p2[1]}" ${st}/>`;
        else if (q.t === 'pline') out += `<${q.closed ? 'polygon' : 'polyline'} points="${q.pts.map(p => p[0] + ',' + -p[1]).join(' ')}" ${st}/>`;
        else if (q.t === 'circle') out += `<circle cx="${q.c[0]}" cy="${-q.c[1]}" r="${q.r}" ${st}/>`;
        else if (q.t === 'arc') {
          const a = g.polar(q.c, q.a0, q.r), z = g.polar(q.c, q.a1, q.r);
          out += `<path d="M${a[0]} ${-a[1]}A${q.r} ${q.r} 0 ${g.norm(q.a1 - q.a0) > Math.PI ? 1 : 0} 0 ${z[0]} ${-z[1]}" ${st}/>`;
        } else if (q.t === 'text') q.text.split('\n').forEach((t, i) => {
          out += `<text transform="translate(${q.p[0]} ${-q.p[1]}) rotate(${-g.deg(q.rot)})" y="${i * q.h * 1.6}" font-family="Arial" font-size="${q.h / .72}" fill="${c}">${esc(t)}</text>`;
        });
      }
    }
    return { svg: out + '</svg>', clipped: (b[2] - b[0]) / s > W || (b[3] - b[1]) / s > H, scale: s };
  }
  return { toDXF, fromDXF, toSVG, newLayer, ACI, LT };
})();
if (typeof module !== 'undefined') module.exports = IO;
```[cite: 1]

Kaydettikten sonra bir sonraki dosyaya geçebiliriz.
