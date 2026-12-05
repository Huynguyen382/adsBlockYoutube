const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Precompute CRC32 table for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const crcVal = crc32(Buffer.concat([typeBuf, data]));
  crcBuf.writeUInt32BE(crcVal, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * width * 4, (y + 1) * width * 4);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function pointInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = (d1 < 0) || (d2 < 0) || (d3 < 0);
  const hasPos = (d1 > 0) || (d2 > 0) || (d3 > 0);
  return !(hasNeg && hasPos);
}

function roundedRectSignedDist(x, y, cx, cy, hw, hh, r) {
  const dx = Math.abs(x - cx) - (hw - r);
  const dy = Math.abs(y - cy) - (hh - r);
  const ox = Math.max(dx, 0);
  const oy = Math.max(dy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(dx, dy), 0) - r;
}

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const hw = size * 0.45;
  const hh = size * 0.33;
  const radius = size * 0.13;

  // Play triangle vertices
  const ax = cx - size * 0.10;
  const ay = cy - size * 0.16;
  const bx = cx - size * 0.10;
  const by = cy + size * 0.16;
  const tx = cx + size * 0.17;
  const ty = cy;

  const samples = 4; // 4x4 supersampling for clean anti-aliased edges
  const invTotal = 1 / (samples * samples);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;

      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;

          const dist = roundedRectSignedDist(px, py, cx, cy, hw, hh, radius);
          if (dist <= 0) {
            const inTri = pointInTriangle(px, py, ax, ay, bx, by, tx, ty);
            if (inTri) {
              rAcc += 255;
              gAcc += 255;
              bAcc += 255;
              aAcc += 255;
            } else {
              // Subtle vertical gradient from #FF1A1A to #CC0000
              const t = Math.min(1, Math.max(0, (py - (cy - hh)) / (2 * hh)));
              rAcc += 255 - Math.round(35 * t);
              gAcc += Math.round(18 * (1 - t));
              bAcc += Math.round(18 * (1 - t));
              aAcc += 255;
            }
          }
        }
      }

      const idx = (y * size + x) * 4;
      const alpha = Math.round(aAcc * invTotal);
      if (alpha > 0) {
        const scale = 255 / aAcc;
        rgba[idx] = Math.min(255, Math.round(rAcc * scale));
        rgba[idx + 1] = Math.min(255, Math.round(gAcc * scale));
        rgba[idx + 2] = Math.min(255, Math.round(bAcc * scale));
        rgba[idx + 3] = alpha;
      }
    }
  }

  return encodePNG(size, size, rgba);
}

const iconsDir = path.resolve(__dirname, '..', 'icons');
fs.mkdirSync(iconsDir, { recursive: true });

for (const size of [16, 48, 128]) {
  const outPath = path.join(iconsDir, `icon${size}.png`);
  fs.writeFileSync(outPath, renderIcon(size));
  console.log(`Generated ${outPath}`);
}
