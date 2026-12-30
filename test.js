'use strict';
const assert = require('assert');
const G = require('./src/geometry');
const IO = require('./src/io');

const L1 = { t: 'line', p1: [0, 0], p2: [100, 0] };
const L2 = { t: 'line', p1: [50, -50], p2: [50, 50] };
assert.deepStrictEqual(G.intersect(G.prims(L1)[0], G.prims(L2)[0]), [[50, 0]]);
assert(Math.abs(G.dist([0, 0], [3, 4]) - 5) < 1e-9);

const moved = G.transform(L1, p => [p[0] + 10, p[1] + 20]);
assert.deepStrictEqual(moved.p1, [10, 20]);
assert.deepStrictEqual(moved.p2, [110, 20]);

const filleted = G.corner({ ...L1, layer: '0' }, [90, 0], { ...L2, layer: '0' }, [50, 40], { r: 10 });
assert.strictEqual(filleted.length, 3);
assert.strictEqual(filleted[2].t, 'arc');

const sq = { t: 'pline', pts: [[0, 0], [10, 0], [10, 10], [0, 10]], closed: true, layer: '0' };
const hatches = G.hatch(sq, 2, 0);
assert(hatches.length >= 4);

const doc = {
  layers: [IO.newLayer('0'), { ...IO.newLayer('WALLS'), color: '#ff0000' }],
  ents: [
    { id: 1, t: 'line', layer: 'WALLS', p1: [0, 0], p2: [200, 0] },
    { id: 2, t: 'circle', layer: '0', c: [100, 100], r: 25 },
    { id: 3, t: 'text', layer: '0', p: [10, 20], h: 5, rot: 0, text: 'Ø25 ±0.1°' }
  ]
};
const dxf = IO.toDXF(doc);
const back = IO.fromDXF(dxf);
assert.strictEqual(back.ents.length, 3);
assert.strictEqual(back.ents[2].text, 'Ø25 ±0.1°');

const svg = IO.toSVG(doc, [297, 210], 0);
assert(svg.svg.startsWith('<svg '));
assert.strictEqual(svg.clipped, false);

console.log('All tests passed.');
