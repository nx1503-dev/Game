const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ -1) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, combined, crcBuf]);
}

// 24x24 pixel-art Golden Battle City Tank matrix
const PALETTE = {
  '.': null, // background / transparent
  B: [18, 42, 31, 255], // subtle grid/frame accent
  T: [113, 63, 18, 255], // dark tread
  L: [254, 240, 138, 255], // bright gold highlight / tread link
  H: [234, 179, 8, 255], // main hull gold
  D: [161, 98, 7, 255], // turret dark gold
  M: [245, 158, 11, 255], // muzzle amber
  R: [220, 38, 38, 255], // crimson star core
};

const TANK_GRID = [
  '........................',
  '..........MMMM..........',
  '..........LLLL..........',
  '...........LL...........',
  '...........LL...........',
  '...........LL...........',
  '...TTT.....LL.....TTT...',
  '...LLL.HHHHHHHHHH.LLL...',
  '...TTT.HLHHHHHHHH.TTT...',
  '...LLL.HLHHDDHHHH.LLL...',
  '...TTT.HLHDDDDHHH.TTT...',
  '...LLL.HLHDRRDHHH.LLL...',
  '...TTT.HLHDRRDHHH.TTT...',
  '...LLL.HLHDDDDHHH.LLL...',
  '...TTT.HLHHDDHHHH.TTT...',
  '...LLL.HLHHHHHHHH.LLL...',
  '...TTT.HHHHHHHHHH.TTT...',
  '...LLL.HHHHHHHHHH.LLL...',
  '...TTT.HHHHHHHHHH.TTT...',
  '...LLL............LLL...',
  '...TTT............TTT...',
  '........................',
  '........................',
  '........................',
];

function sampleTankPixel(nx, ny, padRatio) {
  const lx = (nx - padRatio) / (1 - padRatio * 2);
  const ly = (ny - padRatio) / (1 - padRatio * 2);
  if (lx < 0 || lx >= 1 || ly < 0 || ly >= 1) return null;
  const gx = Math.floor(lx * 24);
  const gy = Math.floor(ly * 24);
  const row = TANK_GRID[gy];
  if (!row) return null;
  const ch = row[gx];
  return PALETTE[ch] || null;
}

function renderPng(filePath, size, options = {}) {
  const {
    padRatio = 0.12,
    transparentBg = false,
    circleClip = false,
    roundedFrame = false,
  } = options;

  const bg = [8, 17, 13, 255];
  const frame = [21, 128, 61, 255];
  const raw = Buffer.alloc((size * 4 + 1) * size);

  const half = size / 2;
  const r2 = half * half;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    const ny = (y + 0.5) / size;

    for (let x = 0; x < size; x++) {
      const nx = (x + 0.5) / size;
      const off = rowStart + 1 + x * 4;

      if (circleClip) {
        const dx = x + 0.5 - half;
        const dy = y + 0.5 - half;
        if (dx * dx + dy * dy > r2) {
          raw[off] = 0;
          raw[off + 1] = 0;
          raw[off + 2] = 0;
          raw[off + 3] = 0;
          continue;
        }
      }

      let color = sampleTankPixel(nx, ny, padRatio);
      if (!color) {
        if (transparentBg) {
          color = [0, 0, 0, 0];
        } else {
          color = bg;
          if (roundedFrame) {
            const m = Math.round(size * 0.04);
            const t = Math.max(2, Math.round(size * 0.025));
            const onBorder =
              (x >= m && x < size - m && ((y >= m && y < m + t) || (y >= size - m - t && y < size - m))) ||
              (y >= m && y < size - m && ((x >= m && x < m + t) || (x >= size - m - t && x < size - m)));
            if (onBorder) {
              color = frame;
            }
          }
          if (circleClip) {
            const dx = x + 0.5 - half;
            const dy = y + 0.5 - half;
            const d = Math.hypot(dx, dy);
            if (d > half * 0.91 && d < half * 0.96) {
              color = frame;
            }
          }
        }
      }

      raw[off] = color[0];
      raw[off + 1] = color[1];
      raw[off + 2] = color[2];
      raw[off + 3] = color[3];
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const compressed = zlib.deflateSync(raw);
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, png);
}

// 1. Update PWA PNG icons in public/
const publicDir = path.resolve(__dirname, '..', 'public');
if (fs.existsSync(publicDir)) {
  renderPng(path.join(publicDir, 'pwa-192x192.png'), 192, { padRatio: 0.1, roundedFrame: true });
  renderPng(path.join(publicDir, 'pwa-512x512.png'), 512, { padRatio: 0.1, roundedFrame: true });
  renderPng(path.join(publicDir, 'pwa-maskable-512x512.png'), 512, { padRatio: 0.18 });
  renderPng(path.join(publicDir, 'apple-touch-icon.png'), 180, { padRatio: 0.1, roundedFrame: true });
  console.log('Updated PWA icons in public/');
}

// 2. Generate Android APK launcher icons if android/ res folder exists
const androidResDir = path.resolve(__dirname, '..', 'android', 'app', 'src', 'main', 'res');
if (fs.existsSync(androidResDir)) {
  const densities = [
    { dir: 'mipmap-mdpi', launcher: 48, foreground: 108 },
    { dir: 'mipmap-hdpi', launcher: 72, foreground: 162 },
    { dir: 'mipmap-xhdpi', launcher: 96, foreground: 216 },
    { dir: 'mipmap-xxhdpi', launcher: 144, foreground: 324 },
    { dir: 'mipmap-xxxhdpi', launcher: 192, foreground: 432 },
  ];

  for (const d of densities) {
    const dirPath = path.join(androidResDir, d.dir);
    fs.mkdirSync(dirPath, { recursive: true });
    // Remove potential conflicting .webp icons generated by Android templates
    for (const f of ['ic_launcher.webp', 'ic_launcher_round.webp', 'ic_launcher_foreground.webp']) {
      const wp = path.join(dirPath, f);
      if (fs.existsSync(wp)) fs.unlinkSync(wp);
    }

    renderPng(path.join(dirPath, 'ic_launcher.png'), d.launcher, {
      padRatio: 0.12,
      roundedFrame: true,
    });
    renderPng(path.join(dirPath, 'ic_launcher_round.png'), d.launcher, {
      padRatio: 0.15,
      circleClip: true,
    });
    renderPng(path.join(dirPath, 'ic_launcher_foreground.png'), d.foreground, {
      padRatio: 0.22,
      transparentBg: true,
    });
  }

  // Adaptive icon background color + v26 adaptive XMLs
  const valuesDir = path.join(androidResDir, 'values');
  fs.mkdirSync(valuesDir, { recursive: true });
  fs.writeFileSync(
    path.join(valuesDir, 'ic_launcher_background.xml'),
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#08110d</color>\n</resources>\n'
  );

  const anyDpiDir = path.join(androidResDir, 'mipmap-anydpi-v26');
  fs.mkdirSync(anyDpiDir, { recursive: true });
  const adaptiveXml =
    '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n' +
    '    <background android:drawable="@color/ic_launcher_background"/>\n' +
    '    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>\n' +
    '</adaptive-icon>\n';
  fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher.xml'), adaptiveXml);
  fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher_round.xml'), adaptiveXml);

  console.log('Generated Android APK Tank launcher icons in android/app/src/main/res/');
}
