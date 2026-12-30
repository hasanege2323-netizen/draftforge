const fs = require('fs');
const zlib = require('zlib');

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const b = Buffer.alloc(12 + data.length);
  b.writeUInt32BE(data.length, 0); b.write(type, 4, 'ascii'); data.copy(b, 8);
  const t = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  b.writeUInt32BE(crc32(t), 8 + data.length);
  return b;
}
function makePNG(size) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const half = size * 0.34, t = Math.max(2, size * 0.11);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const px = row + 1 + x * 4;
      const dx = x - size / 2, dy = y - size / 2;
      const onBar = Math.abs(dy) < t && Math.abs(dx) < half;
      const onVert = Math.abs(dx + half * 0.55) < t && dy > -half && dy < half * 0.85;
      const onDiag = Math.abs((dx - half * 0.35) * 0.7 + dy * 0.7) < t * 0.85 && Math.abs(dx - half * 0.35) < half * 0.7;
      if (onBar || onVert || onDiag) { raw[px] = 74; raw[px + 1] = 163; raw[px + 2] = 232; raw[px + 3] = 255; }
      else { raw[px] = 27; raw[px + 1] = 33; raw[px + 2] = 41; raw[px + 3] = 255; }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function makeICO(pngs) {
  const header = Buffer.alloc(6);
  header.writeUInt16BE(1, 2); header.writeUInt16BE(pngs.length, 4);
  let offset = 6 + pngs.length * 16;
  const entries = pngs.map(p => {
    const e = Buffer.alloc(16), sz = p.readUInt32BE(16);
    e[0] = sz >= 256 ? 0 : sz; e[1] = sz >= 256 ? 0 : sz;
    e.writeUInt16BE(1, 4); e.writeUInt16BE(32, 6);
    e.writeUInt32LE(p.length, 8); e.writeUInt32LE(offset, 12);
    offset += p.length;
    return e;
  });
  return Buffer.concat([header, ...entries, ...pngs]);
}
fs.mkdirSync('build', { recursive: true });
fs.writeFileSync('build/icon.png', makePNG(512));
fs.writeFileSync('build/icon.ico', makeICO([16, 32, 48, 256].map(makePNG)));
