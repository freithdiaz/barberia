import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function renderIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const scale = size / 128;

  // Colors: bg #09090b, amber #f59e0b
  const bg = [9, 9, 11, 255];
  const amber = [245, 158, 11, 255];

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter type None
    const gy = y / scale;

    for (let x = 0; x < size; x++) {
      const gx = x / scale;
      let isAmber = false;

      // Outer rounded border (approx rect 8..120, thickness 5)
      const inOuter = gx >= 8 && gx <= 120 && gy >= 8 && gy <= 120;
      const inInner = gx >= 14 && gx <= 114 && gy >= 14 && gy <= 114;
      if (inOuter && !inInner) {
        isAmber = true;
      }

      // Scissors rings: (42, 42) r=12 and (42, 86) r=12, stroke ~6.5
      const dRing1 = Math.abs(Math.hypot(gx - 42, gy - 42) - 12);
      const dRing2 = Math.abs(Math.hypot(gx - 42, gy - 86) - 12);
      if (dRing1 <= 3.6 || dRing2 <= 3.6) {
        isAmber = true;
      }

      // Scissors blades: (51,50)->(94,88) and (51,78)->(94,40)
      const dBlade1 = distToSegment(gx, gy, 51, 50, 94, 88);
      const dBlade2 = distToSegment(gx, gy, 51, 78, 94, 40);
      if (dBlade1 <= 3.6 || dBlade2 <= 3.6) {
        isAmber = true;
      }

      const px = rowStart + 1 + x * 4;
      const col = isAmber ? amber : bg;
      raw[px] = col[0];
      raw[px + 1] = col[1];
      raw[px + 2] = col[2];
      raw[px + 3] = col[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    sig,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", idat),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

const outDir = path.resolve(process.cwd(), "public");
fs.mkdirSync(outDir, { recursive: true });

// Elimina archivos PWA manuales antiguos para evitar choque con vite-plugin-pwa
for (const legacy of ["sw.js", "manifest.webmanifest"]) {
  const legacyPath = path.join(outDir, legacy);
  if (fs.existsSync(legacyPath)) {
    fs.unlinkSync(legacyPath);
    console.log(`[icons] Removed legacy ${legacyPath}`);
  }
}

for (const size of [192, 512]) {
  const filePath = path.join(outDir, `pwa-${size}x${size}.png`);
  fs.writeFileSync(filePath, renderIconPng(size));
  console.log(`[icons] Generated ${filePath}`);
}
