import { test } from "node:test";
import assert from "node:assert/strict";
import { inflateSync } from "node:zlib";
import {
  PRESETS, DEFAULT_PRESET, rgbaToGray, resizeGray, containSize, autoContrast, quantize16,
  processImage, encodePngGray, makeZip, crc32, isPresetId, getPreset, presetLabel,
  type GrayImage,
} from "../src/kindle.ts";

function gradient(w: number, h: number): GrayImage {
  const data = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = Math.round(((x + y) / (w + h - 2)) * 200) + 20;
  return { data, width: w, height: h };
}

test("presets are portrait with unique ids", () => {
  for (const p of PRESETS) assert.ok(p.w < p.h, p.id);
  assert.equal(new Set(PRESETS.map((p) => p.id)).size, PRESETS.length);
});

test("preset lookup, validation and labels", () => {
  assert.ok(isPresetId(DEFAULT_PRESET));
  assert.ok(!isPresetId("1072x1448"));
  assert.ok(!isPresetId(42));
  const pw7 = getPreset("paperwhite-7");
  assert.deepEqual([pw7.w, pw7.h], [1072, 1448]);
  const pw12 = getPreset("paperwhite-12");
  assert.deepEqual([pw12.w, pw12.h], [1264, 1680]);
  assert.equal(presetLabel(pw7), "Paperwhite 7th gen (2015), 6″ · “Paperwhite 3” — 1072×1448");
  for (const p of PRESETS) assert.ok(p.group && p.model && p.year && p.screen, p.id);
});

test("grayscale uses the Pillow formula and flattens transparency on white", () => {
  const out = rgbaToGray(new Uint8Array([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0]), new Uint8Array(3));
  assert.deepEqual([...out], [76, 150, 255]);
});

test("resize keeps a flat image flat and returns the right size", () => {
  const src = { data: new Uint8Array(300 * 200).fill(123), width: 300, height: 200 };
  const out = resizeGray(src, [10, 20, 150, 100], 75, 50);
  assert.equal(out.length, 75 * 50);
  assert.ok(out.every((v) => v === 123));
});

test("containSize matches ImageOps.contain", () => {
  assert.deepEqual(containSize(2000, 1000, 1072, 1448), [1072, 536]);
  assert.deepEqual(containSize(1000, 4000, 1072, 1448), [362, 1448]);
  assert.deepEqual(containSize(1072, 1448, 1072, 1448), [1072, 1448]);
});

test("auto-contrast stretches to 0-255", () => {
  const px = Uint8ClampedArray.from({ length: 1000 }, (_, i) => 50 + (i % 101));
  const out = autoContrast(px, 0.5);
  assert.equal(Math.min(...out), 0);
  assert.equal(Math.max(...out), 255);
});

test("16 gray levels with and without dithering", () => {
  const px = Uint8ClampedArray.from({ length: 64 * 64 }, (_, i) => i % 256);
  for (const dither of [true, false]) {
    const out = quantize16(px, 64, 64, dither);
    assert.ok(out.every((v) => v % 17 === 0), `dither=${dither}`);
  }
  const flat = new Uint8ClampedArray(64 * 64).fill(100);
  const d = quantize16(flat, 64, 64, true);
  const mean = d.reduce((a, b) => a + b, 0) / d.length;
  assert.ok(Math.abs(mean - 100) < 1, `mean ${mean}`);
});

test("full pipeline: crop and fit whole image", () => {
  const src = gradient(800, 600);
  const size = { w: 300, h: 400 };
  const a = processImage(src, [100, 50, 300, 400], size);
  assert.equal(a.length, 300 * 400);
  assert.ok(a.every((v) => v % 17 === 0));
  const b = processImage(src, null, size, { fitWhole: true, padColor: 0, autocontrast: false, sixteenLevels: false });
  assert.equal(b[0], 0);
  assert.notEqual(b[200 * 300 + 150], 0);
});

test("clear errors for invalid input", () => {
  const src = gradient(100, 100);
  assert.throws(() => resizeGray(src, [90, 0, 20, 10], 10, 10), RangeError);
  assert.throws(() => resizeGray(src, [0, 0, 10, 10], 0, 10), RangeError);
  assert.throws(() => quantize16(new Uint8ClampedArray(10), 3, 3), RangeError);
  assert.throws(() => processImage(src, null, { w: 10, h: 10 }), /missing crop/);
});

test("PNG is valid 8-bit grayscale and decodes to the same pixels", async () => {
  const w = 37, h = 23;
  const px = Uint8ClampedArray.from({ length: w * h }, (_, i) => (i * 7) % 256);
  const png = await encodePngGray(px, w, h);
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  const dv = new DataView(png.buffer);
  assert.equal(dv.getUint32(16), w);
  assert.equal(dv.getUint32(20), h);
  assert.equal(png[24], 8);
  assert.equal(png[25], 0);
  let o = 8;
  const idat: Uint8Array[] = [];
  while (o < png.length) {
    const len = dv.getUint32(o), type = String.fromCharCode(...png.subarray(o + 4, o + 8));
    assert.equal(dv.getUint32(o + 8 + len), crc32(png.subarray(o + 4, o + 8 + len)), `CRC ${type}`);
    if (type === "IDAT") idat.push(png.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (w + 1)]!;
    for (let x = 0; x < w; x++) {
      const v = raw[y * (w + 1) + 1 + x]!;
      const a = x ? out[y * w + x - 1]! : 0, b = y ? out[(y - 1) * w + x]! : 0, c = x && y ? out[(y - 1) * w + x - 1]! : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      const pred = [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
      assert.ok(pred !== undefined, `unknown PNG filter: ${f}`);
      out[y * w + x] = (v + pred) & 0xff;
    }
  }
  assert.deepEqual([...out], [...px]);
});

test("ZIP has correct signatures and entry count", () => {
  const zip = makeZip([{ name: "a.png", data: new Uint8Array([1, 2, 3]) }, { name: "é.png", data: new Uint8Array(10) }]);
  const dv = new DataView(zip.buffer);
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  const end = zip.length - 22;
  assert.equal(dv.getUint32(end, true), 0x06054b50);
  assert.equal(dv.getUint16(end + 10, true), 2);
  assert.equal(dv.getUint32(end + 16, true) + dv.getUint32(end + 12, true), end);
});
