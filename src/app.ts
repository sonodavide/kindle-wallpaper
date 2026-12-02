import "./style.css";
import {
  PRESETS, DEFAULT_PRESET, isPresetId, getPreset, presetLabel, rgbaToGray, processImage, encodePngGray, makeZip,
  type Box, type GrayImage, type Preset, type PresetId,
} from "./kindle.ts";

// Larger images are downscaled: iOS caps canvas size at ~16.7 MP.
const MAX_SRC_PIXELS = 16_000_000;
const MIN_CROP = 40;
const MAX_VIEW_UPSCALE = 2;
const MAX_ZOOM_OUT = 4;
const ZOOM_STEP = 1.15;
const STORAGE_KEY = "kindle-wallpaper:settings";

function el<T extends Element>(selector: string, type: { new (): T; prototype: T }): T {
  const e = document.querySelector(selector);
  if (!(e instanceof type)) throw new Error(`Missing or wrong element: ${selector}`);
  return e;
}

function ctx2d(canvas: HTMLCanvasElement, options?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d", options);
  if (!ctx) throw new Error("Canvas 2D is not available in this browser");
  return ctx;
}

const ui = {
  view: el("#view", HTMLCanvasElement),
  stage: el("#stage", HTMLDivElement),
  empty: el("#empty", HTMLDivElement),
  emptyTitle: el("#empty-title", HTMLParagraphElement),
  dropHint: el("#drop-hint", HTMLDivElement),
  preview: el("#preview", HTMLCanvasElement),
  previewBusy: el("#preview-busy", HTMLSpanElement),
  info: el("#info", HTMLElement),
  status: el("#status", HTMLParagraphElement),
  queuePos: el("#queue-pos", HTMLSpanElement),
  queueName: el("#queue-name", HTMLSpanElement),
  savedList: el("#saved-list", HTMLUListElement),
  savedCount: el("#saved-count", HTMLSpanElement),
  preset: el("#preset", HTMLSelectElement),
  fileInput: el("#file-input", HTMLInputElement),
  zoomDialog: el("#zoom-dialog", HTMLDialogElement),
  zoomImg: el("#zoom-img", HTMLImageElement),
  modelsDialog: el("#models-dialog", HTMLDialogElement),
  modelsTable: el("#models-table", HTMLTableSectionElement),
  optionsDialog: el("#options-dialog", HTMLDialogElement),
  btnSave: el('[data-action="save"]', HTMLButtonElement),
  btnRotate: el('[data-action="rotate"]', HTMLButtonElement),
  btnSkip: el('[data-action="skip"]', HTMLButtonElement),
  btnZip: el('[data-action="zip"]', HTMLButtonElement),
  btnClear: el('[data-action="clear"]', HTMLButtonElement),
  zoomBar: el("#zoom-bar", HTMLDivElement),
  zoomLevel: el("#zoom-level", HTMLButtonElement),
  zoomOut: el('[data-action="zoom-out"]', HTMLButtonElement),
};

interface Settings {
  preset: PresetId;
  contrast: boolean;
  levels16: boolean;
  dither: boolean;
  grayPreview: boolean;
  fit: boolean;
  allowEmpty: boolean;
  padBlack: boolean;
  autoDownload: boolean;
}

type BoolSetting = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const DEFAULTS: Readonly<Settings> = {
  preset: DEFAULT_PRESET,
  contrast: true,
  levels16: true,
  dither: true,
  grayPreview: false,
  fit: false,
  allowEmpty: false,
  padBlack: false,
  autoDownload: true,
};

const BOOL_SETTINGS: readonly BoolSetting[] = [
  "contrast", "levels16", "dither", "grayPreview", "fit", "allowEmpty", "padBlack", "autoDownload",
];

function readSettings(): Settings {
  const s: Settings = { ...DEFAULTS };
  let raw: unknown;
  try {
    raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
  } catch {
    return s;
  }
  if (typeof raw !== "object" || raw === null) return s;
  const r = raw as Record<string, unknown>;
  for (const key of BOOL_SETTINGS) {
    const v = r[key];
    if (typeof v === "boolean") s[key] = v;
  }
  if (isPresetId(r["preset"])) s.preset = r["preset"];
  return s;
}

function storeSettings(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    return;
  }
}

const settings = readSettings();
const target = (): Preset => getPreset(settings.preset);
const ratio = (): number => target().w / target().h;

interface LoadedImage {
  name: string;
  canvas: HTMLCanvasElement;
  gray: GrayImage;
  reduced: boolean;
}

interface SavedItem {
  name: string;
  blob: Blob;
  url: string;
}

type Drag =
  | { mode: "move"; offset: [x: number, y: number] }
  | { mode: "resize"; anchor: [x: number, y: number] }
  | { mode: "pinch"; dist: number; w0: number };

const state: {
  files: File[];
  index: number;
  img: LoadedImage | null;
  crop: Box;
  saved: SavedItem[];
  finished: boolean;
  saving: boolean;
} = {
  files: [],
  index: -1,
  img: null,
  crop: [0, 0, 1, 1],
  saved: [],
  finished: false,
  saving: false,
};

let viewScale = 1, offX = 0, offY = 0, stageW = 0, stageH = 0, dpr = 1, bitmapScale = 0;
let viewColor: HTMLCanvasElement | null = null;
let viewGray: HTMLCanvasElement | null = null;

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

async function loadImage(file: File): Promise<LoadedImage> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    let w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) throw new Error("empty image");
    const k = Math.min(1, Math.sqrt(MAX_SRC_PIXELS / (w * h)));
    w = Math.max(1, Math.round(w * k));
    h = Math.max(1, Math.round(h * k));
    const canvas = makeCanvas(w, h);
    const ctx = ctx2d(canvas, { willReadFrequently: true });
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, w, h);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    return { name: file.name, canvas, gray: grayOf(canvas), reduced: k < 1 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function grayOf(canvas: HTMLCanvasElement): GrayImage {
  const { width: w, height: h } = canvas;
  const ctx = ctx2d(canvas, { willReadFrequently: true });
  const data = new Uint8Array(w * h);
  const strip = Math.max(1, Math.floor(4_000_000 / w));
  for (let y = 0; y < h; y += strip) {
    const sh = Math.min(strip, h - y);
    rgbaToGray(ctx.getImageData(0, y, w, sh).data, data, y * w);
  }
  return { data, width: w, height: h };
}

const IMAGE_EXT = /\.(jpe?g|png|webp|gif|bmp|avif|tiff?)$/i;

function openFiles(list: Iterable<File>): void {
  const files = [...list].filter((f) => f.type.startsWith("image/") || IMAGE_EXT.test(f.name));
  if (!files.length) {
    setStatus("None of the selected files is an image.");
    return;
  }
  state.files = files;
  state.index = -1;
  void nextImage();
}

let loadToken = 0;

async function nextImage(): Promise<void> {
  const token = ++loadToken;
  state.img = null;
  state.finished = false;
  updateUI();
  while (true) {
    state.index++;
    const file = state.files[state.index];
    if (!file) {
      state.finished = state.files.length > 0;
      showEmpty();
      return;
    }
    setStatus(`Opening ${file.name}…`);
    try {
      const img = await loadImage(file);
      if (token !== loadToken) return;
      state.img = img;
      break;
    } catch (err) {
      if (token !== loadToken) return;
      console.error(err);
      setStatus(`Can't open ${file.name}: this browser doesn't support the format.`);
      await sleep(900);
    }
  }
  setStatus(state.img.reduced ? "Very large image: downscaled to 16 megapixels to work in the browser." : "");
  setupView();
  resetCrop();
}

function showEmpty(): void {
  ui.view.hidden = true;
  ui.empty.hidden = false;
  ui.emptyTitle.textContent = state.finished ? "Done! Drop more images here" : "Drop images here";
  clearPreview();
  updateUI();
  if (state.finished) {
    const n = state.saved.length;
    setStatus(n ? `Done. ${n} image${n === 1 ? "" : "s"} ready in the “Saved” panel.` : "No images saved.");
  }
}

function setupView(): void {
  const img = state.img;
  if (!img) return;
  ui.empty.hidden = true;
  ui.view.hidden = false;
  const r = ui.stage.getBoundingClientRect();
  stageW = Math.max(1, r.width);
  stageH = Math.max(1, r.height);
  dpr = window.devicePixelRatio || 1;
  ui.view.style.width = `${stageW}px`;
  ui.view.style.height = `${stageH}px`;
  ui.view.width = Math.round(stageW * dpr);
  ui.view.height = Math.round(stageH * dpr);
  bitmapScale = 0;
  fitView(img);
  updateUI();
}

function fitView(img: LoadedImage): void {
  const { width: iw, height: ih } = img.canvas;
  let x0 = 0, y0 = 0, x1 = iw, y1 = ih;
  if (settings.allowEmpty && !settings.fit) {
    const [cx, cy, cw, ch] = state.crop;
    x0 = Math.min(x0, cx);
    y0 = Math.min(y0, cy);
    x1 = Math.max(x1, cx + cw);
    y1 = Math.max(y1, cy + ch);
  }
  const pad = 20;
  const bw = x1 - x0, bh = y1 - y0;
  viewScale = Math.max(0.01, Math.min((stageW - pad * 2) / bw, (stageH - pad * 2) / bh, MAX_VIEW_UPSCALE));
  offX = (stageW - bw * viewScale) / 2 - x0 * viewScale;
  offY = (stageH - bh * viewScale) / 2 - y0 * viewScale;

  if (viewColor && Math.abs(bitmapScale - viewScale) / viewScale < 0.02) return;
  bitmapScale = viewScale;
  viewColor = makeCanvas(Math.max(1, Math.round(iw * viewScale * dpr)), Math.max(1, Math.round(ih * viewScale * dpr)));
  const cctx = ctx2d(viewColor, { willReadFrequently: true });
  cctx.imageSmoothingQuality = "high";
  cctx.drawImage(img.canvas, 0, 0, viewColor.width, viewColor.height);
  viewGray = null;
}

function refitView(): void {
  if (!state.img) return;
  fitView(state.img);
  redraw();
}

function getViewGray(color: HTMLCanvasElement): HTMLCanvasElement {
  if (!viewGray) {
    const gray = makeCanvas(color.width, color.height);
    const src = ctx2d(color, { willReadFrequently: true }).getImageData(0, 0, color.width, color.height);
    const g = rgbaToGray(src.data, new Uint8Array(src.width * src.height));
    for (let i = 0; i < g.length; i++) {
      const v = g[i]!;
      src.data[i * 4] = src.data[i * 4 + 1] = src.data[i * 4 + 2] = v;
    }
    ctx2d(gray).putImageData(src, 0, 0);
    viewGray = gray;
  }
  return viewGray;
}

function fullCropW(img: LoadedImage): number {
  return Math.min(img.canvas.width, img.canvas.height * ratio());
}

function maxCropW(img: LoadedImage): number {
  return fullCropW(img) * (settings.allowEmpty ? MAX_ZOOM_OUT : 1);
}

function resetCrop(): void {
  const img = state.img;
  if (!img) return;
  const { width: iw, height: ih } = img.canvas;
  const w = fullCropW(img);
  const h = w / ratio();
  state.crop = [(iw - w) / 2, (ih - h) / 2, w, h];
  fitView(img);
  redraw();
  updateUI();
  schedulePreview(0);
}

function clampCrop(img: LoadedImage): void {
  const { width: iw, height: ih } = img.canvas;
  let [x, y, w, h] = state.crop;
  const maxW = maxCropW(img);
  if (w > maxW) {
    const cx = x + w / 2, cy = y + h / 2;
    w = maxW;
    h = w / ratio();
    x = cx - w / 2;
    y = cy - h / 2;
  }
  if (settings.allowEmpty) {
    x = clamp(x, -w / 2, iw - w / 2);
    y = clamp(y, -h / 2, ih - h / 2);
  } else {
    x = clamp(x, 0, iw - w);
    y = clamp(y, 0, ih - h);
  }
  state.crop = [x, y, w, h];
}

function clamp(v: number, a: number, b: number): number {
  return Math.min(Math.max(v, a), b);
}

function zoom(factor: number): void {
  const img = state.img;
  if (!img || settings.fit) return;
  const [x, y, w, h] = state.crop;
  if (factor > 1 && w >= maxCropW(img) - 0.5) {
    if (!settings.allowEmpty) setStatus("Turn on “Allow empty space” to zoom out further and add space around the image.");
    return;
  }
  zoomTo(img, w * factor, x + w / 2, y + h / 2);
}

function zoomTo(img: LoadedImage, newW: number, cx: number, cy: number): void {
  const maxW = maxCropW(img);
  const w = Math.max(Math.min(MIN_CROP, maxW), Math.min(newW, maxW));
  const h = w / ratio();
  state.crop = [cx - w / 2, cy - h / 2, w, h];
  clampCrop(img);
  redraw();
  updateUI();
}

function zoomStep(factor: number): void {
  zoom(factor);
  refitView();
  schedulePreview(0);
}

function zoomPercent(img: LoadedImage): number {
  return Math.round((fullCropW(img) / state.crop[2]) * 100);
}

function redraw(): void {
  const img = state.img;
  if (!img || !viewColor) return;
  const ctx = ctx2d(ui.view);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ui.view.width, ui.view.height);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const s = viewScale;
  const { width: iw, height: ih } = img.canvas;
  const bitmap = settings.grayPreview ? getViewGray(viewColor) : viewColor;
  const t = target();

  if (settings.fit) {
    ctx.drawImage(bitmap, offX, offY, iw * s, ih * s);
    const k = Math.min(t.w / iw, t.h / ih);
    setInfo(`Fit whole image: ${Math.round(iw * k)}×${Math.round(ih * k)} inside ${t.w}×${t.h}`);
    return;
  }

  const [x, y, w, h] = state.crop;
  const x0 = offX + x * s, y0 = offY + y * s, x1 = offX + (x + w) * s, y1 = offY + (y + h) * s;

  ctx.fillStyle = settings.padBlack ? "#000" : "#fff";
  ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  ctx.drawImage(bitmap, offX, offY, iw * s, ih * s);

  const outside = new Path2D();
  outside.rect(0, 0, stageW, stageH);
  outside.rect(x0, y0, x1 - x0, y1 - y0);
  ctx.fillStyle = "rgba(0,0,0,.55)";
  ctx.fill(outside, "evenodd");

  ctx.save();
  ctx.setLineDash([3, 4]);
  ctx.strokeStyle = "rgba(128,128,128,.8)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (const i of [1, 2]) {
    const gx = x0 + ((x1 - x0) * i) / 3, gy = y0 + ((y1 - y0) * i) / 3;
    ctx.moveTo(gx, y0);
    ctx.lineTo(gx, y1);
    ctx.moveTo(x0, gy);
    ctx.lineTo(x1, gy);
  }
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = "#ffcc00";
  ctx.lineWidth = 2;
  ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  ctx.fillStyle = "#ffcc00";
  ctx.strokeStyle = "#000";
  ctx.lineWidth = 1;
  for (const [cx, cy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]] as const) {
    ctx.fillRect(cx - 6, cy - 6, 12, 12);
    ctx.strokeRect(cx - 6, cy - 6, 12, 12);
  }

  const empty = x < -0.5 || y < -0.5 || x + w > iw + 0.5 || y + h > ih + 0.5;
  const visible = Math.min(w, iw) * Math.min(h, ih);
  const warn = visible >= 1 && w <= iw && w < t.w ? "The crop is smaller than the Kindle resolution, so it will be upscaled." : "";
  setInfo(`Crop ${Math.round(w)}×${Math.round(h)} → ${t.w}×${t.h}${empty ? " · with empty space" : ""}`, warn);
}

function setInfo(text: string, warn = ""): void {
  ui.info.textContent = text;
  if (warn) {
    const span = document.createElement("span");
    span.className = "warn";
    span.textContent = `⚠ ${warn}`;
    ui.info.append(span);
  }
}

let previewTimer = 0;

function currentResult(img: LoadedImage): Uint8ClampedArray<ArrayBuffer> {
  return processImage(img.gray, state.crop, target(), {
    fitWhole: settings.fit,
    padColor: settings.padBlack ? 0 : 255,
    autocontrast: settings.contrast,
    dither: settings.dither,
    sixteenLevels: settings.levels16,
  });
}

function schedulePreview(delay = 120): void {
  window.clearTimeout(previewTimer);
  if (!state.img) return;
  ui.previewBusy.hidden = false;
  previewTimer = window.setTimeout(() => {
    requestAnimationFrame(() => {
      const img = state.img;
      if (!img) return;
      const t = target();
      drawGray(ui.preview, currentResult(img), t.w, t.h);
      ui.previewBusy.hidden = true;
    });
  }, delay);
}

function drawGray(canvas: HTMLCanvasElement, px: Uint8ClampedArray, w: number, h: number): void {
  canvas.width = w;
  canvas.height = h;
  const image = new ImageData(w, h);
  for (let i = 0; i < px.length; i++) {
    const v = px[i]!, p = i * 4;
    image.data[p] = image.data[p + 1] = image.data[p + 2] = v;
    image.data[p + 3] = 255;
  }
  ctx2d(canvas).putImageData(image, 0, 0);
}

function clearPreview(): void {
  window.clearTimeout(previewTimer);
  ui.previewBusy.hidden = true;
  const t = target();
  ui.preview.width = t.w;
  ui.preview.height = t.h;
  setInfo(`Result preview (${t.w}×${t.h})`);
}

interface Point {
  x: number;
  y: number;
}

const pointers = new Map<number, Point>();
let drag: Drag | null = null;

function pointerPos(e: PointerEvent | MouseEvent): Point {
  const r = ui.view.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function toImage(p: Point): Point {
  return { x: (p.x - offX) / viewScale, y: (p.y - offY) / viewScale };
}

function hitCorner(p: Point, radius: number): { anchor: [number, number]; diag: "nwse" | "nesw" } | null {
  const s = viewScale;
  const [x, y, w, h] = state.crop;
  const corners = [
    [0, 0, [x + w, y + h]],
    [1, 0, [x, y + h]],
    [0, 1, [x + w, y]],
    [1, 1, [x, y]],
  ] as const;
  for (const [cx, cy, anchor] of corners) {
    const px = offX + (x + cx * w) * s, py = offY + (y + cy * h) * s;
    if (Math.abs(p.x - px) <= radius && Math.abs(p.y - py) <= radius) {
      return { anchor: [anchor[0], anchor[1]], diag: cx === cy ? "nwse" : "nesw" };
    }
  }
  return null;
}

function insideCrop(p: Point): boolean {
  const q = toImage(p);
  const [x, y, w, h] = state.crop;
  return q.x >= x && q.x <= x + w && q.y >= y && q.y <= y + h;
}

function twoPointerDistance(): number {
  const [a, b] = [...pointers.values()];
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) || 1 : 1;
}

ui.view.addEventListener("pointerdown", (e) => {
  const img = state.img;
  if (!img || settings.fit) return;
  e.preventDefault();
  ui.view.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, pointerPos(e));

  if (pointers.size === 2) {
    drag = { mode: "pinch", dist: twoPointerDistance(), w0: state.crop[2] };
    return;
  }
  if (pointers.size > 2) return;

  const p = pointerPos(e);
  const corner = hitCorner(p, e.pointerType === "touch" ? 26 : 12);
  if (corner) {
    drag = { mode: "resize", anchor: corner.anchor };
    return;
  }
  const q = toImage(p);
  const [x, y, w, h] = state.crop;
  if (insideCrop(p)) {
    drag = { mode: "move", offset: [q.x - x, q.y - y] };
  } else {
    drag = { mode: "move", offset: [w / 2, h / 2] };
    dragTo(img, drag, p);
  }
});

ui.view.addEventListener("pointermove", (e) => {
  const img = state.img;
  if (!img) return;
  const p = pointerPos(e);
  if (pointers.has(e.pointerId)) pointers.set(e.pointerId, p);

  if (!drag) {
    updateCursor(p);
    return;
  }
  if (drag.mode === "pinch") {
    if (pointers.size < 2) return;
    const [x, y, w, h] = state.crop;
    zoomTo(img, drag.w0 * (drag.dist / twoPointerDistance()), x + w / 2, y + h / 2);
    return;
  }
  dragTo(img, drag, p);
});

function endPointer(e: PointerEvent): void {
  if (!pointers.delete(e.pointerId)) return;
  if (pointers.size === 0) {
    if (drag) {
      refitView();
      schedulePreview();
    }
    drag = null;
  } else if (drag?.mode === "pinch") {
    drag = null;
  }
}
ui.view.addEventListener("pointerup", endPointer);
ui.view.addEventListener("pointercancel", endPointer);

function updateCursor(p: Point): void {
  if (settings.fit) {
    ui.view.style.cursor = "default";
    return;
  }
  const corner = hitCorner(p, 12);
  ui.view.style.cursor = corner ? `${corner.diag}-resize` : insideCrop(p) ? "move" : "crosshair";
}

function dragTo(img: LoadedImage, d: Exclude<Drag, { mode: "pinch" }>, p: Point): void {
  const { x: ix, y: iy } = toImage(p);
  const { width: iw, height: ih } = img.canvas;
  const R = ratio();
  if (d.mode === "move") {
    const [ox, oy] = d.offset;
    const [, , w, h] = state.crop;
    state.crop = [ix - ox, iy - oy, w, h];
  } else {
    const [ax, ay] = d.anchor;
    const sx = ix >= ax ? 1 : -1;
    const sy = iy >= ay ? 1 : -1;
    const maxW = settings.allowEmpty
      ? maxCropW(img)
      : Math.min(sx > 0 ? iw - ax : ax, (sy > 0 ? ih - ay : ay) * R);
    const w = Math.max(Math.min(MIN_CROP, maxW), Math.min(Math.max(Math.abs(ix - ax), Math.abs(iy - ay) * R), maxW));
    const h = w / R;
    state.crop = [sx > 0 ? ax : ax - w, sy > 0 ? ay : ay - h, w, h];
  }
  clampCrop(img);
  redraw();
  updateUI();
}

let wheelTimer = 0;
ui.view.addEventListener(
  "wheel",
  (e) => {
    if (!state.img || settings.fit) return;
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1 / ZOOM_STEP : ZOOM_STEP);
    window.clearTimeout(wheelTimer);
    wheelTimer = window.setTimeout(() => {
      refitView();
      schedulePreview(0);
    }, 250);
  },
  { passive: false },
);

function rotate(): void {
  const img = state.img;
  if (!img) return;
  const src = img.canvas;
  const c = makeCanvas(src.height, src.width);
  const ctx = ctx2d(c, { willReadFrequently: true });
  ctx.translate(c.width, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(src, 0, 0);
  state.img = { ...img, canvas: c, gray: grayOf(c) };
  setupView();
  resetCrop();
}

async function save(): Promise<void> {
  const img = state.img;
  if (!img || state.saving) return;
  state.saving = true;
  updateUI();
  try {
    const t = target();
    const png = await encodePngGray(currentResult(img), t.w, t.h);
    const name = uniqueName(`${stem(img.name)}_kindle.png`);
    const blob = new Blob([png], { type: "image/png" });
    const item: SavedItem = { name, blob, url: URL.createObjectURL(blob) };
    state.saved.push(item);
    renderSaved();
    if (settings.autoDownload) download(item.url, name);
    setStatus(`Saved: ${name}`);
    await sleep(300);
    await nextImage();
  } catch (err) {
    console.error(err);
    setStatus(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    state.saving = false;
    updateUI();
  }
}

function stem(name: string): string {
  const i = name.lastIndexOf(".");
  return i > 0 ? name.slice(0, i) : name;
}

function uniqueName(name: string): string {
  const taken = new Set(state.saved.map((s) => s.name));
  if (!taken.has(name)) return name;
  const base = name.replace(/\.png$/, "");
  let n = 2;
  while (taken.has(`${base}_${n}.png`)) n++;
  return `${base}_${n}.png`;
}

function download(url: string, name: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
}

async function downloadZip(): Promise<void> {
  if (!state.saved.length) return;
  const files = await Promise.all(
    state.saved.map(async (s) => ({ name: s.name, data: new Uint8Array(await s.blob.arrayBuffer()) })),
  );
  const zip = new Blob([makeZip(files)], { type: "application/zip" });
  const url = URL.createObjectURL(zip);
  download(url, "kindle-wallpapers.zip");
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function clearSaved(): void {
  const n = state.saved.length;
  if (!n) return;
  if (!confirm(`Remove ${n} saved image${n === 1 ? "" : "s"} from the list?`)) return;
  for (const s of state.saved) URL.revokeObjectURL(s.url);
  state.saved = [];
  renderSaved();
}

function renderSaved(): void {
  ui.savedList.replaceChildren(
    ...state.saved.map((s) => {
      const li = document.createElement("li");
      const a = document.createElement("a");
      a.href = s.url;
      a.download = s.name;
      a.title = `Download ${s.name}`;
      const img = document.createElement("img");
      img.src = s.url;
      img.alt = "";
      img.loading = "lazy";
      const span = document.createElement("span");
      span.textContent = s.name;
      a.append(img, span);
      li.append(a);
      return li;
    }),
  );
  ui.savedCount.textContent = state.saved.length ? `(${state.saved.length})` : "";
  updateUI();
}

function selectPreset(id: PresetId): void {
  if (id === settings.preset) return;
  settings.preset = id;
  ui.preset.value = id;
  storeSettings();
  if (state.img) resetCrop();
  else clearPreview();
}

function buildModelsTable(): void {
  const rows: HTMLTableRowElement[] = [];
  let group = "";
  for (const p of PRESETS) {
    if (p.group !== group) {
      group = p.group;
      const tr = document.createElement("tr");
      tr.className = "group";
      const th = document.createElement("th");
      th.colSpan = 4;
      th.textContent = group;
      tr.append(th);
      rows.push(tr);
    }
    const tr = document.createElement("tr");
    tr.dataset["preset"] = p.id;
    tr.tabIndex = 0;
    const notes = [p.alias ? `Known as “${p.alias}”` : "", p.note ?? ""].filter(Boolean).join(". ");
    for (const text of [p.model, p.year, p.screen, `${p.w}×${p.h}`]) {
      const td = document.createElement("td");
      td.textContent = text;
      tr.append(td);
    }
    if (notes) {
      const small = document.createElement("small");
      small.textContent = notes;
      tr.firstElementChild?.append(small);
    }
    rows.push(tr);
  }
  ui.modelsTable.replaceChildren(...rows);

  const pick = (e: Event): void => {
    if (!(e.target instanceof Element)) return;
    const id = e.target.closest<HTMLElement>("tr[data-preset]")?.dataset["preset"];
    if (!isPresetId(id)) return;
    selectPreset(id);
    ui.modelsDialog.close();
  };
  ui.modelsTable.addEventListener("click", pick);
  ui.modelsTable.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(e);
    }
  });
}

function openModelsHelp(): void {
  let current: HTMLElement | null = null;
  for (const tr of ui.modelsTable.querySelectorAll<HTMLTableRowElement>("tr[data-preset]")) {
    const isCurrent = tr.dataset["preset"] === settings.preset;
    tr.classList.toggle("current", isCurrent);
    if (isCurrent) current = tr;
  }
  ui.modelsDialog.showModal();
  current?.scrollIntoView({ block: "center" });
  current?.focus({ preventScroll: true });
}

function closeOnBackdrop(dialog: HTMLDialogElement): void {
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog) dialog.close();
  });
}

function setStatus(text: string): void {
  ui.status.textContent = text;
}

const checkboxes: Record<BoolSetting, HTMLInputElement> = {
  contrast: el("#opt-contrast", HTMLInputElement),
  levels16: el("#opt-16", HTMLInputElement),
  dither: el("#opt-dither", HTMLInputElement),
  grayPreview: el("#opt-gray", HTMLInputElement),
  fit: el("#opt-fit", HTMLInputElement),
  allowEmpty: el("#opt-empty", HTMLInputElement),
  padBlack: el("#opt-black", HTMLInputElement),
  autoDownload: el("#opt-autodl", HTMLInputElement),
};

function updateUI(): void {
  const has = state.img !== null;
  ui.btnSave.disabled = !has || state.saving;
  ui.btnRotate.disabled = !has || state.saving;
  ui.btnSkip.disabled = !has || state.saving;
  ui.btnZip.disabled = !state.saved.length;
  ui.btnClear.disabled = !state.saved.length;

  ui.queuePos.textContent = state.img
    ? `Image ${state.index + 1} of ${state.files.length}`
    : state.finished ? "Done" : "No image";
  ui.queueName.textContent = state.img?.name ?? "";

  setEnabled(checkboxes.dither, settings.levels16);
  setEnabled(checkboxes.padBlack, settings.fit || settings.allowEmpty);

  const zooming = state.img !== null && !settings.fit;
  ui.zoomBar.hidden = !zooming;
  if (state.img && zooming) {
    ui.zoomLevel.textContent = `${zoomPercent(state.img)}%`;
    ui.zoomOut.disabled = !settings.allowEmpty && state.crop[2] >= fullCropW(state.img) - 0.5;
  }
}

function setEnabled(input: HTMLInputElement, enabled: boolean): void {
  input.disabled = !enabled;
  input.parentElement?.classList.toggle("off", !enabled);
}

const actions = {
  open: () => ui.fileInput.click(),
  save: () => void save(),
  rotate,
  skip: () => void nextImage(),
  zip: () => void downloadZip(),
  clear: clearSaved,
  "models-help": openModelsHelp,
  "options-help": () => ui.optionsDialog.showModal(),
  "zoom-in": () => zoomStep(1 / ZOOM_STEP),
  "zoom-out": () => zoomStep(ZOOM_STEP),
  "zoom-reset": resetCrop,
} satisfies Record<string, () => void>;

function isAction(name: string | undefined): name is keyof typeof actions {
  return name !== undefined && Object.hasOwn(actions, name);
}

function initControls(): void {
  const groups = new Map<string, HTMLOptGroupElement>();
  for (const p of PRESETS) {
    let og = groups.get(p.group);
    if (!og) {
      og = document.createElement("optgroup");
      og.label = p.group;
      groups.set(p.group, og);
      ui.preset.append(og);
    }
    og.append(new Option(presetLabel(p), p.id));
  }
  ui.preset.value = settings.preset;
  ui.preset.addEventListener("change", () => {
    if (isPresetId(ui.preset.value)) selectPreset(ui.preset.value);
  });
  buildModelsTable();

  const onToggle: Partial<Record<BoolSetting, () => void>> = {
    grayPreview: redraw,
    fit: () => {
      refitView();
      schedulePreview(0);
    },
    allowEmpty: () => {
      setStatus("");
      if (state.img) clampCrop(state.img);
      refitView();
      updateUI();
      schedulePreview(0);
    },
    padBlack: () => {
      redraw();
      schedulePreview(0);
    },
    autoDownload: () => {},
  };
  for (const key of BOOL_SETTINGS) {
    const input = checkboxes[key];
    input.checked = settings[key];
    input.addEventListener("change", () => {
      settings[key] = input.checked;
      storeSettings();
      updateUI();
      (onToggle[key] ?? (() => schedulePreview(0)))();
    });
  }

  ui.fileInput.addEventListener("change", () => {
    if (ui.fileInput.files) openFiles(ui.fileInput.files);
    ui.fileInput.value = "";
  });

  document.addEventListener("click", (e) => {
    if (!(e.target instanceof Element)) return;
    const btn = e.target.closest<HTMLElement>("[data-action]");
    const name = btn?.dataset["action"];
    if (btn && !(btn instanceof HTMLButtonElement && btn.disabled) && isAction(name)) actions[name]();
  });
  ui.empty.addEventListener("click", (e) => {
    if (e.target instanceof Element && !e.target.closest("button")) ui.fileInput.click();
  });

  ui.preview.addEventListener("click", () => {
    if (!state.img) return;
    ui.zoomImg.src = ui.preview.toDataURL("image/png");
    ui.zoomDialog.showModal();
  });
  for (const d of [ui.zoomDialog, ui.modelsDialog, ui.optionsDialog]) closeOnBackdrop(d);

  document.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.target instanceof Element && e.target.closest("select, input[type=text], textarea, dialog")) return;
    const onButton = e.target instanceof Element && e.target.closest("button, a, summary") !== null;
    const toggle = (key: BoolSetting): void => {
      const input = checkboxes[key];
      if (input.disabled) return;
      input.checked = !input.checked;
      input.dispatchEvent(new Event("change"));
    };
    switch (e.key.toLowerCase()) {
      case "enter":
        if (onButton) return;
        void save();
        break;
      case "s": void save(); break;
      case "r": rotate(); break;
      case "n": if (state.img) void nextImage(); break;
      case "g": toggle("grayPreview"); break;
      case "f": toggle("fit"); break;
      case "e": toggle("allowEmpty"); break;
      case "+": case "=": if (state.img) zoomStep(1 / ZOOM_STEP); break;
      case "-": case "_": if (state.img) zoomStep(ZOOM_STEP); break;
      case "0": resetCrop(); break;
      case "?": openModelsHelp(); break;
      default: return;
    }
    e.preventDefault();
  });

  let dragDepth = 0;
  const hasFiles = (e: DragEvent): boolean => [...(e.dataTransfer?.types ?? [])].includes("Files");
  window.addEventListener("dragenter", (e) => {
    if (!hasFiles(e)) return;
    dragDepth++;
    ui.dropHint.hidden = false;
  });
  window.addEventListener("dragleave", () => {
    if (--dragDepth <= 0) {
      dragDepth = 0;
      ui.dropHint.hidden = true;
    }
  });
  window.addEventListener("dragover", (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  window.addEventListener("drop", (e) => {
    if (!hasFiles(e) || !e.dataTransfer) return;
    e.preventDefault();
    dragDepth = 0;
    ui.dropHint.hidden = true;
    openFiles(e.dataTransfer.files);
  });

  window.addEventListener("paste", (e) => {
    const files = e.clipboardData?.files;
    if (files?.length) openFiles(files);
  });

  let resizeTimer = 0;
  new ResizeObserver(() => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (!state.img) return;
      setupView();
      redraw();
    }, 80);
  }).observe(ui.stage);

  window.addEventListener("beforeunload", (e) => {
    if (state.saved.length && !settings.autoDownload) e.preventDefault();
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => window.setTimeout(r, ms));
}

initControls();
clearPreview();
updateUI();
