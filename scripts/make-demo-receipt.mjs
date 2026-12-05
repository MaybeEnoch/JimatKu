// Generates a clean demo dental receipt PNG into web/public/demo/.
// No image libraries: builds the bitmap by hand and encodes PNG (zlib via node:zlib).
// Usage: node scripts/make-demo-receipt.mjs

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, "..", "web", "public", "demo");
mkdirSync(outDir, { recursive: true });

const W = 480;
const H = 640;

// Simple 5x7 bitmap font (A-Z, 0-9, punctuation). 1 = ink.
const FONT = {
  A: ["01110","10001","10001","11111","10001","10001","10001"],
  B: ["11110","10001","10001","11110","10001","10001","11110"],
  C: ["01111","10000","10000","10000","10000","10000","01111"],
  D: ["11110","10001","10001","10001","10001","10001","11110"],
  E: ["11111","10000","10000","11110","10000","10000","11111"],
  F: ["11111","10000","10000","11110","10000","10000","10000"],
  G: ["01111","10000","10000","10111","10001","10001","01111"],
  H: ["10001","10001","10001","11111","10001","10001","10001"],
  I: ["11111","00100","00100","00100","00100","00100","11111"],
  J: ["00111","00010","00010","00010","00010","10010","01100"],
  K: ["10001","10010","10100","11000","10100","10010","10001"],
  L: ["10000","10000","10000","10000","10000","10000","11111"],
  M: ["10001","11011","10101","10101","10001","10001","10001"],
  N: ["10001","11001","10101","10011","10001","10001","10001"],
  O: ["01110","10001","10001","10001","10001","10001","01110"],
  P: ["11110","10001","10001","11110","10000","10000","10000"],
  Q: ["01110","10001","10001","10001","10101","10010","01101"],
  R: ["11110","10001","10001","11110","10100","10010","10001"],
  S: ["01111","10000","10000","01110","00001","00001","11110"],
  T: ["11111","00100","00100","00100","00100","00100","00100"],
  U: ["10001","10001","10001","10001","10001","10001","01110"],
  V: ["10001","10001","10001","10001","10001","01010","00100"],
  W: ["10001","10001","10001","10101","10101","10101","01010"],
  X: ["10001","10001","01010","00100","01010","10001","10001"],
  Y: ["10001","10001","01010","00100","00100","00100","00100"],
  Z: ["11111","00001","00010","00100","01000","10000","11111"],
  "0": ["01110","10001","10011","10101","11001","10001","01110"],
  "1": ["00100","01100","00100","00100","00100","00100","01110"],
  "2": ["01110","10001","00001","00010","00100","01000","11111"],
  "3": ["11110","00001","00001","01110","00001","00001","11110"],
  "4": ["00010","00110","01010","10010","11111","00010","00010"],
  "5": ["11111","10000","11110","00001","00001","10001","01110"],
  "6": ["00110","01000","10000","11110","10001","10001","01110"],
  "7": ["11111","00001","00010","00100","01000","01000","01000"],
  "8": ["01110","10001","10001","01110","10001","10001","01110"],
  "9": ["01110","10001","10001","01111","00001","00010","01100"],
  " ": ["00000","00000","00000","00000","00000","00000","00000"],
  "-": ["00000","00000","00000","11111","00000","00000","00000"],
  ".": ["00000","00000","00000","00000","00000","00000","00100"],
  ":": ["00000","00100","00000","00000","00000","00100","00000"],
  "/": ["00001","00010","00010","00100","01000","01000","10000"],
  "(": ["00010","00100","01000","01000","01000","00100","00010"],
  ")": ["01000","00100","00010","00010","00010","00100","01000"],
  "$": ["00100","01111","10100","01110","00101","11110","00100"],
  "(": ["00010","00100","01000","01000","01000","00100","00010"],
};

let pixels; // reset to a white page for each receipt
const ink = [20, 20, 20];
const lightInk = [120, 120, 120];

function setPx(x, y, color) {
  if (x < 0 || x >= W || y < 0 || y >= H) return;
  const i = (y * W + x) * 3;
  pixels[i] = color[0];
  pixels[i + 1] = color[1];
  pixels[i + 2] = color[2];
}

function drawText(text, x, y, color = ink, scale = 2) {
  let cursor = x;
  for (const ch of text.toUpperCase()) {
    const glyph = FONT[ch];
    if (!glyph) {
      cursor += 4 * scale;
      continue;
    }
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] === "1") {
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              setPx(cursor + col * scale + dx, y + row * scale + dy, color);
            }
          }
        }
      }
    }
    cursor += 6 * scale;
  }
  return cursor;
}

function centerText(text, y, color = ink, scale = 2) {
  const width = text.length * 6 * scale;
  drawText(text, Math.round((W - width) / 2), y, color, scale);
}

function drawHLine(y, x0 = 40, x1 = W - 40, color = lightInk) {
  for (let x = x0; x < x1; x++) setPx(x, y, color);
}

function drawTextRight(text, y, color = ink, scale = 2) {
  const width = text.length * 6 * scale;
  drawText(text, W - 48 - width, y, color, scale);
}

// --- Demo receipts ---
// Each one must match its fixture in server/src/parsers/mockParser.ts.
const RECEIPTS = [
  {
    // The original one-click demo (RM180), kept for the regression tests.
    file: "dental-receipt.png",
    lines: [["DENTAL CHECK-UP", "120.00"], ["SCALING", "60.00"]],
    total: "180.00",
  },
  {
    // v2 one-click demo: company pays RM300, RM150 goes to tax relief.
    file: "dental-receipt-v2.png",
    lines: [["SCALING", "180.00"], ["FILLING", "270.00"]],
    total: "450.00",
  },
  {
    // v2 split demo: whitening is cosmetic and gets nothing.
    file: "dental-whitening-receipt.png",
    lines: [["SCALING", "180.00"], ["WHITENING", "350.00"]],
    total: "530.00",
  },
];

function drawReceipt({ lines, total }) {
  pixels = new Uint8Array(W * H * 3).fill(255);

  centerText("TAMING SARI DENTAL CLINIC", 30, ink, 3);
  centerText("NO 12, JALAN MERDEKA, 50000 KUALA LUMPUR", 62, lightInk, 1);
  centerText("TEL: 03-2222 3333   GST NO: 000123456", 76, lightInk, 1);

  drawHLine(100);

  drawText("RECEIPT", 48, 114, ink, 2);
  drawHLine(150);

  drawText("DATE", 48, 162, lightInk, 2);
  drawTextRight("04/12/2026", 162, ink, 2);

  drawText("PATIENT", 48, 194, lightInk, 2);
  drawTextRight("AINA RAHMAN", 194, ink, 2);

  drawHLine(230);

  drawText("ITEM", 48, 244, ink, 2);
  drawTextRight("RM", 244, ink, 2);

  // Lines 30px apart from y=276; everything below shifts with the line count
  // (two lines reproduce the original layout exactly).
  lines.forEach(([label, amount], i) => {
    drawText(label, 48, 276 + i * 30, ink, 2);
    drawTextRight(amount, 276 + i * 30, ink, 2);
  });
  const rule = 276 + (lines.length - 1) * 30 + 34;

  drawHLine(rule);

  drawText("TOTAL", 48, rule + 14, ink, 3);
  drawTextRight(total, rule + 14, ink, 3);

  drawHLine(rule + 60);

  drawText("PAYMENT: CASH", 48, rule + 74, lightInk, 2);
  drawText("THANK YOU - PLEASE KEEP THIS", 48, rule + 120, lightInk, 2);
  drawText("RECEIPT FOR CLAIMS", 48, rule + 140, lightInk, 2);
}

// --- PNG encoding ---
function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function encodePng() {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  const pixelBuf = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0; // filter: none
    pixelBuf.copy(raw, y * (W * 3 + 1) + 1, y * W * 3, (y + 1) * W * 3);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

for (const receipt of RECEIPTS) {
  drawReceipt(receipt);
  const png = encodePng();
  const out = join(outDir, receipt.file);
  writeFileSync(out, png);
  console.log(`Wrote ${out} (${png.length} bytes)`);
}
