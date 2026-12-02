export type GrayPixels = Uint8Array<ArrayBuffer> | Uint8ClampedArray<ArrayBuffer>;

export interface GrayImage {
  data: GrayPixels;
  width: number;
  height: number;
}

export type Box = [x: number, y: number, w: number, h: number];

export interface Size {
  w: number;
  h: number;
}

export interface Preset extends Size {
  id: string;
  group: string;
  model: string;
  year: string;
  screen: string;
  alias?: string;
  note?: string;
}

export interface ProcessOptions {
  fitWhole?: boolean;
  padColor?: number;
  autocontrast?: boolean;
  dither?: boolean;
  sixteenLevels?: boolean;
}

export interface ZipEntry {
  name: string;
  data: Uint8Array;
}

const PRESET_LIST = [
  { id: "paperwhite-12", group: "Kindle Paperwhite", model: "Paperwhite 12th gen", year: "2024", screen: "7″", note: "Also Signature Edition", w: 1264, h: 1680 },
  { id: "paperwhite-11", group: "Kindle Paperwhite", model: "Paperwhite 11th gen", year: "2021", screen: "6.8″", alias: "Paperwhite 5", note: "Also Signature Edition and Kids", w: 1236, h: 1648 },
  { id: "paperwhite-10", group: "Kindle Paperwhite", model: "Paperwhite 10th gen", year: "2018", screen: "6″", alias: "Paperwhite 4", w: 1072, h: 1448 },
  { id: "paperwhite-7", group: "Kindle Paperwhite", model: "Paperwhite 7th gen", year: "2015", screen: "6″", alias: "Paperwhite 3", w: 1072, h: 1448 },
  { id: "paperwhite-6", group: "Kindle Paperwhite", model: "Paperwhite 6th gen", year: "2013", screen: "6″", alias: "Paperwhite 2", w: 758, h: 1024 },
  { id: "paperwhite-5", group: "Kindle Paperwhite", model: "Paperwhite 5th gen", year: "2012", screen: "6″", alias: "Paperwhite 1", w: 758, h: 1024 },
  { id: "kindle-12", group: "Kindle (basic)", model: "Kindle 12th gen", year: "2024", screen: "6″", w: 1072, h: 1448 },
  { id: "kindle-11", group: "Kindle (basic)", model: "Kindle 11th gen", year: "2022", screen: "6″", note: "Also Kids", w: 1072, h: 1448 },
  { id: "kindle-10", group: "Kindle (basic)", model: "Kindle 10th gen", year: "2019", screen: "6″", note: "Also Kids", w: 600, h: 800 },
  { id: "kindle-8", group: "Kindle (basic)", model: "Kindle 8th gen", year: "2016", screen: "6″", w: 600, h: 800 },
  { id: "kindle-7", group: "Kindle (basic)", model: "Kindle 7th gen", year: "2014", screen: "6″", w: 600, h: 800 },
  { id: "kindle-5", group: "Kindle (basic)", model: "Kindle 5th / 4th gen", year: "2012 / 2011", screen: "6″", w: 600, h: 800 },
  { id: "colorsoft-1", group: "Kindle Colorsoft", model: "Colorsoft", year: "2024", screen: "7″", note: "Also Signature Edition", w: 1264, h: 1680 },
  { id: "oasis-10", group: "Kindle Oasis", model: "Oasis 10th gen", year: "2019", screen: "7″", alias: "Oasis 3", w: 1264, h: 1680 },
  { id: "oasis-9", group: "Kindle Oasis", model: "Oasis 9th gen", year: "2017", screen: "7″", alias: "Oasis 2", w: 1264, h: 1680 },
  { id: "oasis-8", group: "Kindle Oasis", model: "Oasis 8th gen", year: "2016", screen: "6″", alias: "Oasis 1", w: 1072, h: 1448 },
  { id: "voyage-7", group: "Kindle Voyage", model: "Voyage 7th gen", year: "2014", screen: "6″", w: 1072, h: 1448 },
  { id: "scribe-2", group: "Kindle Scribe", model: "Scribe 2nd gen", year: "2024", screen: "10.2″", w: 1860, h: 2480 },
  { id: "scribe-1", group: "Kindle Scribe", model: "Scribe 1st gen", year: "2022", screen: "10.2″", w: 1860, h: 2480 },
  { id: "touch", group: "Legacy models", model: "Kindle Touch", year: "2011", screen: "6″", w: 600, h: 800 },
  { id: "keyboard", group: "Legacy models", model: "Kindle Keyboard", year: "2010", screen: "6″", w: 600, h: 800 },
  { id: "kindle-2", group: "Legacy models", model: "Kindle 2 / Kindle 1", year: "2009 / 2007", screen: "6″", w: 600, h: 800 },
  { id: "dx", group: "Legacy models", model: "Kindle DX", year: "2009–2010", screen: "9.7″", w: 824, h: 1200 },
] as const satisfies readonly Preset[];

export type PresetId = (typeof PRESET_LIST)[number]["id"];

export const PRESETS: readonly (Preset & { id: PresetId })[] = PRESET_LIST;

export const DEFAULT_PRESET: PresetId = "paperwhite-10";

export function isPresetId(id: unknown): id is PresetId {
  return PRESETS.some((p) => p.id === id);
}

export function getPreset(id: PresetId): Preset {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown model: ${id}`);
  return p;
}

export function presetLabel(p: Preset): string {
  const alias = p.alias ? ` · “${p.alias}”` : "";
  return `${p.model} (${p.year}), ${p.screen}${alias} — ${p.w}×${p.h}`;
}

export function rgbaToGray<T extends GrayPixels>(rgba: ArrayLike<number>, out: T, offset = 0): T {
  const n = rgba.length >> 2;
  if (offset + n > out.length) throw new RangeError("rgbaToGray: output buffer too small");
  for (let i = 0, p = 0; i < n; i++, p += 4) {
    let r = rgba[p]!, g = rgba[p + 1]!, b = rgba[p + 2]!;
    const a = rgba[p + 3]!;
    if (a !== 255) {
      const k = a / 255, w = 255 * (1 - k);
      r = r * k + w;
      g = g * k + w;
      b = b * k + w;
    }
    out[offset + i] = (r * 19595 + g * 38470 + b * 7471 + 0x8000) >> 16;
  }
  return out;
}

function lanczos3(x: number): number {
  if (x === 0) return 1;
  if (x <= -3 || x >= 3) return 0;
  const px = Math.PI * x;
  return (3 * Math.sin(px) * Math.sin(px / 3)) / (px * px);
}

interface Coefficients {
  lo: Int32Array;
  cnt: Int32Array;
  w: Float32Array;
  k: number;
}

function coefficients(start: number, size: number, outSize: number): Coefficients {
  const scale = size / outSize;
  const fs = Math.max(scale, 1);
  const support = 3 * fs;
  const k = Math.ceil(support) * 2 + 1;
  const lo = new Int32Array(outSize);
  const cnt = new Int32Array(outSize);
  const w = new Float32Array(outSize * k);
  for (let i = 0; i < outSize; i++) {
    const center = start + (i + 0.5) * scale;
    const a = Math.max(start, Math.floor(center - support + 0.5));
    const b = Math.min(start + size, Math.floor(center + support + 0.5));
    let sum = 0;
    for (let j = a; j < b; j++) {
      const v = lanczos3((j - center + 0.5) / fs);
      w[i * k + j - a] = v;
      sum += v;
    }
    if (sum !== 0) for (let j = 0; j < b - a; j++) w[i * k + j]! /= sum;
    lo[i] = a;
    cnt[i] = b - a;
  }
  return { lo, cnt, w, k };
}

function assertInt(name: string, v: number, min: number, max = Infinity): void {
  if (!Number.isInteger(v) || v < min || v > max) throw new RangeError(`Invalid ${name}: ${v}`);
}

export function resizeGray(src: GrayImage, box: Box, tw: number, th: number): Uint8ClampedArray<ArrayBuffer> {
  const { data, width, height } = src;
  const [bx, by, bw, bh] = box;
  assertInt("output width", tw, 1);
  assertInt("output height", th, 1);
  assertInt("crop x", bx, 0, width - 1);
  assertInt("crop y", by, 0, height - 1);
  assertInt("crop width", bw, 1, width - bx);
  assertInt("crop height", bh, 1, height - by);

  const H = coefficients(bx, bw, tw);
  const V = coefficients(by, bh, th);

  const tmp = new Float32Array(tw * bh);
  for (let y = 0; y < bh; y++) {
    const row = (by + y) * width;
    const dst = y * tw;
    for (let i = 0; i < tw; i++) {
      const lo = row + H.lo[i]!, n = H.cnt[i]!, o = i * H.k;
      let s = 0;
      for (let j = 0; j < n; j++) s += data[lo + j]! * H.w[o + j]!;
      tmp[dst + i] = s;
    }
  }

  const out = new Uint8ClampedArray(tw * th);
  const acc = new Float32Array(tw);
  for (let i = 0; i < th; i++) {
    acc.fill(0);
    const lo = V.lo[i]! - by, n = V.cnt[i]!, o = i * V.k;
    for (let j = 0; j < n; j++) {
      const wgt = V.w[o + j]!, r = (lo + j) * tw;
      for (let x = 0; x < tw; x++) acc[x]! += tmp[r + x]! * wgt;
    }
    out.set(acc, i * tw);
  }
  return out;
}

export function containSize(w: number, h: number, tw: number, th: number): [w: number, h: number] {
  const imRatio = w / h, destRatio = tw / th;
  if (imRatio > destRatio) return [tw, Math.max(1, Math.round((h / w) * tw))];
  if (imRatio < destRatio) return [Math.max(1, Math.round((w / h) * th)), th];
  return [tw, th];
}

export function autoContrast(px: GrayPixels, cutoffPercent = 0.5): Uint8ClampedArray<ArrayBuffer> {
  const h = new Float64Array(256);
  for (let i = 0; i < px.length; i++) h[px[i]!]!++;

  const total = Math.floor((px.length * cutoffPercent) / 100);
  let cut = total;
  for (let lo = 0; lo < 256 && cut > 0; lo++) {
    if (cut > h[lo]!) { cut -= h[lo]!; h[lo] = 0; } else { h[lo]! -= cut; cut = 0; }
  }
  cut = total;
  for (let hi = 255; hi >= 0 && cut > 0; hi--) {
    if (cut > h[hi]!) { cut -= h[hi]!; h[hi] = 0; } else { h[hi]! -= cut; cut = 0; }
  }

  let lo = 0, hi = 255;
  while (lo < 256 && h[lo] === 0) lo++;
  while (hi >= 0 && h[hi] === 0) hi--;
  if (hi <= lo) return Uint8ClampedArray.from(px);

  const scale = 255 / (hi - lo), offset = -lo * scale;
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) lut[i] = Math.max(0, Math.min(255, Math.trunc(i * scale + offset)));
  const out = new Uint8ClampedArray(px.length);
  for (let i = 0; i < px.length; i++) out[i] = lut[px[i]!]!;
  return out;
}

export function quantize16(px: GrayPixels, w: number, h: number, dither = true): Uint8ClampedArray<ArrayBuffer> {
  if (px.length !== w * h) throw new RangeError(`quantize16: got ${px.length} pixels, expected ${w}×${h}`);
  const out = new Uint8ClampedArray(px.length);
  if (!dither) {
    for (let i = 0; i < px.length; i++) out[i] = Math.round(px[i]! / 17) * 17;
    return out;
  }
  const buf = Float32Array.from(px);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const old = buf[i]!;
      const q = Math.min(15, Math.max(0, Math.round(old / 17))) * 17;
      out[i] = q;
      const e = old - q;
      if (x + 1 < w) buf[i + 1]! += (e * 7) / 16;
      if (y + 1 < h) {
        if (x > 0) buf[i + w - 1]! += (e * 3) / 16;
        buf[i + w]! += (e * 5) / 16;
        if (x + 1 < w) buf[i + w + 1]! += e / 16;
      }
    }
  }
  return out;
}

export function processImage(
  src: GrayImage,
  crop: Box | null,
  size: Size,
  { fitWhole = false, padColor = 255, autocontrast = true, dither = true, sixteenLevels = true }: ProcessOptions = {},
): Uint8ClampedArray<ArrayBuffer> {
  const { w: tw, h: th } = size;
  let out: Uint8ClampedArray<ArrayBuffer>;
  if (fitWhole) {
    const [cw, ch] = containSize(src.width, src.height, tw, th);
    out = new Uint8ClampedArray(tw * th).fill(padColor);
    paste(out, tw, resizeGray(src, [0, 0, src.width, src.height], cw, ch), cw, (tw - cw) >> 1, (th - ch) >> 1);
  } else {
    if (!crop) throw new Error("processImage: missing crop");
    const [x, y, w, h] = crop;
    const ax = cropAxis(x, w, src.width, tw);
    const ay = cropAxis(y, h, src.height, th);
    if (!ax || !ay) {
      out = new Uint8ClampedArray(tw * th).fill(padColor);
    } else {
      const [sx0, sx1, dx0, dx1] = ax;
      const [sy0, sy1, dy0, dy1] = ay;
      const box: Box = [sx0, sy0, sx1 - sx0, sy1 - sy0];
      if (dx0 === 0 && dy0 === 0 && dx1 === tw && dy1 === th) {
        out = resizeGray(src, box, tw, th);
      } else {
        out = new Uint8ClampedArray(tw * th).fill(padColor);
        paste(out, tw, resizeGray(src, box, dx1 - dx0, dy1 - dy0), dx1 - dx0, dx0, dy0);
      }
    }
  }
  if (autocontrast) out = autoContrast(out, 0.5);
  if (sixteenLevels) out = quantize16(out, tw, th, dither);
  return out;
}

function cropAxis(pos: number, len: number, size: number, out: number): [s0: number, s1: number, d0: number, d1: number] | null {
  if (pos >= size || pos + len <= 0) return null;
  const k = out / len;
  let s0: number, s1: number, d0: number, d1: number;
  if (pos >= 0) { s0 = Math.round(pos); d0 = 0; } else { s0 = 0; d0 = Math.round(-pos * k); }
  if (pos + len <= size) { s1 = Math.round(pos + len); d1 = out; } else { s1 = size; d1 = Math.round((size - pos) * k); }
  s0 = clamp(s0, 0, size - 1);
  s1 = clamp(s1, s0 + 1, size);
  d0 = clamp(d0, 0, out - 1);
  d1 = clamp(d1, d0 + 1, out);
  return [s0, s1, d0, d1];
}

function paste(dst: Uint8ClampedArray, dstW: number, part: Uint8ClampedArray, partW: number, ox: number, oy: number): void {
  const partH = part.length / partW;
  for (let y = 0; y < partH; y++) dst.set(part.subarray(y * partW, (y + 1) * partW), (oy + y) * dstW + ox);
}

function clamp(v: number, a: number, b: number): number {
  return Math.min(Math.max(v, a), b);
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return ~c >>> 0;
}

async function zlibDeflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

const PNG_FILTERS = [0, 1, 2, 4] as const;

export async function encodePngGray(px: GrayPixels, w: number, h: number): Promise<Uint8Array<ArrayBuffer>> {
  if (px.length !== w * h) throw new RangeError(`encodePngGray: got ${px.length} pixels, expected ${w}×${h}`);
  const stride = w + 1;
  const raw = new Uint8Array(stride * h);
  const cand = PNG_FILTERS.map(() => new Uint8Array(w));
  const zero = new Uint8Array(w);
  for (let y = 0; y < h; y++) {
    const cur = px.subarray(y * w, (y + 1) * w);
    const prev = y ? px.subarray((y - 1) * w, y * w) : zero;
    let best = 0, bestSum = Infinity;
    PNG_FILTERS.forEach((type, ci) => {
      const f = cand[ci]!;
      let sum = 0;
      for (let x = 0; x < w; x++) {
        const a = x ? cur[x - 1]! : 0, b = prev[x]!, c = x ? prev[x - 1]! : 0;
        const pred = type === 0 ? 0 : type === 1 ? a : type === 2 ? b : paeth(a, b, c);
        const v = (cur[x]! - pred) & 0xff;
        f[x] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < bestSum) { bestSum = sum; best = ci; }
    });
    raw[y * stride] = PNG_FILTERS[best]!;
    raw.set(cand[best]!, y * stride + 1);
  }

  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr.set([8, 0, 0, 0, 0], 8);

  return concat([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", await zlibDeflate(raw)),
    pngChunk("IEND", new Uint8Array(0)),
  ]);
}

function pngChunk(type: string, data: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  dv.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

function concat(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export function makeZip(files: readonly ZipEntry[], date = new Date()): Uint8Array<ArrayBuffer> {
  const enc = new TextEncoder();
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;

  for (const f of files) {
    const name = enc.encode(f.name);
    const crc = crc32(f.data);
    const size = f.data.length;

    const lh = new Uint8Array(30 + name.length);
    const l = new DataView(lh.buffer);
    l.setUint32(0, 0x04034b50, true);
    l.setUint16(4, 20, true);
    l.setUint16(6, 0x0800, true);
    l.setUint16(8, 0, true);
    l.setUint16(10, time, true);
    l.setUint16(12, day, true);
    l.setUint32(14, crc, true);
    l.setUint32(18, size, true);
    l.setUint32(22, size, true);
    l.setUint16(26, name.length, true);
    lh.set(name, 30);
    locals.push(lh, f.data);

    const ch = new Uint8Array(46 + name.length);
    const c = new DataView(ch.buffer);
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(10, 0, true);
    c.setUint16(12, time, true);
    c.setUint16(14, day, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, size, true);
    c.setUint32(24, size, true);
    c.setUint16(28, name.length, true);
    c.setUint32(42, offset, true);
    ch.set(name, 46);
    centrals.push(ch);

    offset += lh.length + size;
  }

  const cdSize = centrals.reduce((n, p) => n + p.length, 0);
  const end = new Uint8Array(22);
  const e = new DataView(end.buffer);
  e.setUint32(0, 0x06054b50, true);
  e.setUint16(8, files.length, true);
  e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true);
  e.setUint32(16, offset, true);
  return concat([...locals, ...centrals, end]);
}
