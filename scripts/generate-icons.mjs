import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const BG = [255, 255, 255]; // #FFFFFF opaque
const RED = [255, 77, 77];  // #FF4D4D Yume primary

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

function encodeOpaqueRgbPng(width, height, rgb) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type RGB (strictly opaque, no alpha)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const raw = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    raw[y * (1 + width * 3)] = 0; // filter None
    rgb.copy(raw, y * (1 + width * 3) + 1, y * width * 3, (y + 1) * width * 3);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([signature, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

function sdSegment(px, py, ax, ay, bx, by, r) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h) - r;
}

function sampleColor(nx, ny, scale) {
  // Normalized coords centered at (0, 0), half-width = 1
  const sx = nx / scale;
  const sy = (ny - 0.018 * scale) / scale; // slight optical vertical centering for 5-petal blossom

  // 5 petals matching the Yume brandbook ume mark
  const petalDist = 0.375;
  const petalR = 0.312;
  let dFlower = sdCircle(sx, sy, 0, 0, 0.285);
  for (let i = 0; i < 5; i++) {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
    const cx = Math.cos(ang) * petalDist;
    const cy = Math.sin(ang) * petalDist;
    dFlower = Math.min(dFlower, sdCircle(sx, sy, cx, cy, petalR));
  }

  // 7-ray white stamen star matching the brandbook mark
  const rays = [
    [0, 0.265],
    [0.215, 0.105],
    [0.23, -0.09],
    [0.115, -0.245],
    [-0.115, -0.245],
    [-0.23, -0.09],
    [-0.215, 0.105],
  ];
  let dStar = sdCircle(sx, sy, 0, 0, 0.088);
  for (const [rx, ry] of rays) {
    dStar = Math.min(dStar, sdSegment(sx, sy, 0, 0, rx, ry, 0.036));
  }

  // Return [r, g, b]
  if (dFlower < 0 && dStar > 0) {
    return RED;
  }
  return BG;
}

function renderIcon(size, scale, outFile) {
  const rgb = Buffer.alloc(size * size * 3);
  const ss = 4; // 4x4 supersampling for crisp edges
  const inv = 1 / (ss * ss);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const nx = ((x + (sx + 0.5) / ss) / size) * 2 - 1;
          const ny = ((y + (sy + 0.5) / ss) / size) * 2 - 1;
          const c = sampleColor(nx, ny, scale);
          r += c[0];
          g += c[1];
          b += c[2];
        }
      }
      const idx = (y * size + x) * 3;
      rgb[idx] = Math.round(r * inv);
      rgb[idx + 1] = Math.round(g * inv);
      rgb[idx + 2] = Math.round(b * inv);
    }
  }
  const png = encodeOpaqueRgbPng(size, size, rgb);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, png);
  console.log(`Generated ${outFile} (${size}x${size}, ${png.length} bytes)`);
}

renderIcon(180, 1.04, 'public/apple-touch-icon.png');
renderIcon(192, 1.02, 'public/pwa-192x192.png');
renderIcon(512, 1.02, 'public/pwa-512x512.png');
// Maskable keeps icon well inside the central 80% safe circle
renderIcon(512, 0.80, 'public/pwa-maskable-512x512.png');
