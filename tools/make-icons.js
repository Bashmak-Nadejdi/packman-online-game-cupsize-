// Рисует PNG-иконки приложения из пиксельного спрайта CUPMAN.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const S = require('../public/js/sprites.js');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, px) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = px(x, y);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];

function icon(size, pad) {
  const grid = 16; // спрайт 10x10 в сетке 16x16
  const cell = size / grid;
  const sprite = S.CUP_FRAMES[2];
  const bg = hex('#1a1240'), border = hex('#8f86ff'), dot = hex('#ffe7c2');
  return png(size, (x, y) => {
    const gx = Math.floor(x / cell), gy = Math.floor(y / cell);
    const sx = gx - 3, sy = gy - 3;
    if (sx >= 0 && sx < 10 && sy >= 0 && sy < 10) {
      const ch = sprite[sy][sx];
      if (S.CUP_PAL[ch]) return hex(S.CUP_PAL[ch]);
    }
    if (gy === 8 && (gx === 14)) return dot;
    if (!pad && (gx === 0 || gy === 0 || gx === grid - 1 || gy === grid - 1)) return border;
    return bg;
  });
}

const out = path.join(__dirname, '..', 'public', 'icons');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon-192.png'), icon(192, false));
fs.writeFileSync(path.join(out, 'icon-512.png'), icon(512, false));
fs.writeFileSync(path.join(out, 'maskable-512.png'), icon(512, true));
fs.writeFileSync(path.join(out, 'favicon-32.png'), icon(32, false));
console.log('Иконки готовы:', out);
