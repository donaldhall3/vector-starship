// Zero-dependency 256x256 Neon Vector Starship Windows .ICO generator
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const assetsDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

const W = 256;
const H = 256;
const pixels = new Uint8Array(W * H * 4);

function blendPixel(x, y, r, g, b, a) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= W || iy < 0 || iy >= H) return;
  const idx = (iy * W + ix) * 4;
  const srcA = Math.max(0, Math.min(1, a));
  pixels[idx] = Math.min(255, Math.round(pixels[idx] * (1 - srcA) + r * srcA));
  pixels[idx + 1] = Math.min(255, Math.round(pixels[idx + 1] * (1 - srcA) + g * srcA));
  pixels[idx + 2] = Math.min(255, Math.round(pixels[idx + 2] * (1 - srcA) + b * srcA));
  pixels[idx + 3] = 255;
}

function drawGlowLine(x1, y1, x2, y2, r, g, b, thickness = 3) {
  const steps = Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 2);
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    const cx = x1 + (x2 - x1) * t;
    const cy = y1 + (y2 - y1) * t;
    const rad = thickness * 3;
    for (let dy = -rad; dy <= rad; dy++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const d = Math.hypot(dx, dy);
        if (d <= thickness) {
          blendPixel(cx + dx, cy + dy, r, g, b, 0.95);
        } else if (d <= rad) {
          const f = 1 - (d - thickness) / (rad - thickness);
          blendPixel(cx + dx, cy + dy, r, g, b, f * f * 0.28);
        }
      }
    }
  }
}

// Fill dark CRT radial background
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const idx = (y * W + x) * 4;
    const dx = (x - 128) / 128;
    const dy = (y - 128) / 128;
    const d = Math.hypot(dx, dy);
    const glow = Math.max(0, 1 - d) * 22;
    pixels[idx] = Math.round(2 + glow * 0.1);
    pixels[idx + 1] = Math.round(6 + glow * 0.6);
    pixels[idx + 2] = Math.round(14 + glow);
    pixels[idx + 3] = 255;
  }
}

// Outer neon arcade border frame
const pad = 16;
drawGlowLine(pad, pad, W - pad, pad, 56, 242, 255, 2.5);
drawGlowLine(W - pad, pad, W - pad, H - pad, 56, 242, 255, 2.5);
drawGlowLine(W - pad, H - pad, pad, H - pad, 56, 242, 255, 2.5);
drawGlowLine(pad, H - pad, pad, pad, 56, 242, 255, 2.5);

// Iconic Vector Starship silhouette
const cyan = [56, 242, 255];
const amber = [255, 190, 59];
const green = [77, 255, 145];

const nose = [128, 36];
const cL = [104, 118];
const cR = [152, 118];
const wL = [42, 186];
const wR = [214, 186];
const bL = [100, 194];
const bR = [156, 194];
const tail = [128, 174];
const canTop = [128, 88];
const canBot = [128, 144];

// Wings & fuselage
drawGlowLine(...nose, ...cL, ...cyan, 3.2);
drawGlowLine(...nose, ...cR, ...cyan, 3.2);
drawGlowLine(...cL, ...wL, ...cyan, 3.2);
drawGlowLine(...cR, ...wR, ...cyan, 3.2);
drawGlowLine(...wL, ...bL, ...cyan, 3.2);
drawGlowLine(...wR, ...bR, ...cyan, 3.2);
drawGlowLine(...bL, ...tail, ...cyan, 3.2);
drawGlowLine(...bR, ...tail, ...cyan, 3.2);
drawGlowLine(...cL, ...bL, ...cyan, 2.4);
drawGlowLine(...cR, ...bR, ...cyan, 2.4);
drawGlowLine(...nose, ...canTop, ...cyan, 2.2);

// Canopy (amber)
drawGlowLine(...canTop, ...cL, ...amber, 2.6);
drawGlowLine(...canTop, ...cR, ...amber, 2.6);
drawGlowLine(...cL, ...canBot, ...amber, 2.6);
drawGlowLine(...cR, ...canBot, ...amber, 2.6);

// Wingtip laser cannons (green)
drawGlowLine(48, 178, 48, 114, ...green, 2.6);
drawGlowLine(208, 178, 208, 114, ...green, 2.6);

// Twin thruster plumes (amber)
drawGlowLine(108, 192, 114, 226, ...amber, 2.8);
drawGlowLine(120, 184, 114, 226, ...amber, 2.8);
drawGlowLine(148, 192, 142, 226, ...amber, 2.8);
drawGlowLine(136, 184, 142, 226, ...amber, 2.8);

// Encode PNG
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const rawRows = Buffer.alloc((W * 4 + 1) * H);
for (let y = 0; y < H; y++) {
  const rowOff = y * (W * 4 + 1);
  rawRows[rowOff] = 0;
  Buffer.from(pixels.buffer, y * W * 4, W * 4).copy(rawRows, rowOff + 1);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const idat = zlib.deflateSync(rawRows, { level: 9 });
const pngBuf = Buffer.concat([
  pngSig,
  pngChunk('IHDR', ihdr),
  pngChunk('IDAT', idat),
  pngChunk('IEND', Buffer.alloc(0)),
]);

fs.writeFileSync(path.join(assetsDir, 'icon.png'), pngBuf);

// Wrap PNG inside a Windows .ICO container (256x256 PNG-in-ICO)
const icoHeader = Buffer.alloc(6 + 16);
icoHeader.writeUInt16LE(0, 0); // reserved
icoHeader.writeUInt16LE(1, 2); // type 1 = ICO
icoHeader.writeUInt16LE(1, 4); // count = 1
icoHeader[6] = 0;              // width 0 = 256
icoHeader[7] = 0;              // height 0 = 256
icoHeader[8] = 0;              // color palette
icoHeader[9] = 0;              // reserved
icoHeader.writeUInt16LE(1, 10); // color planes
icoHeader.writeUInt16LE(32, 12); // bpp
icoHeader.writeUInt32LE(pngBuf.length, 14);
icoHeader.writeUInt32LE(22, 18); // offset to PNG

fs.writeFileSync(path.join(assetsDir, 'icon.ico'), Buffer.concat([icoHeader, pngBuf]));
console.log('Generated assets/icon.png and assets/icon.ico');
