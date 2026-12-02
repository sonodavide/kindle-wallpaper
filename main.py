#!/usr/bin/env python3
"""
Kindle Wallpaper (desktop version): crop, resize and convert images into Kindle screensavers.

Usage:
    python main.py                  # opens a file picker
    python main.py photo1.jpg photo2.png ...

Requires: pip install pillow (Tkinter ships with Python)

Controls:
    drag inside the frame    move the crop
    drag a corner            resize (the Kindle aspect ratio is kept)
    mouse wheel              zoom the crop
    R                        rotate 90°
    G                        grayscale preview on/off
    F                        fit whole image (no crop, bars on the sides)
    S or Enter               save and go to the next image
    N                        skip the image
"""

import sys
from pathlib import Path
import tkinter as tk
from tkinter import ttk, filedialog, messagebox

from PIL import Image, ImageOps, ImageTk

PRESETS = {
    "Paperwhite 7th/10th gen, Kindle 11th/12th gen, Voyage, Oasis 1 (1072×1448)": (1072, 1448),
    "Paperwhite 11th gen 6.8″ / Signature (1236×1648)": (1236, 1648),
    "Paperwhite 12th gen 7″, Colorsoft, Oasis 2/3 (1264×1680)": (1264, 1680),
    "Paperwhite 5th/6th gen (758×1024)": (758, 1024),
    "Kindle 4th-10th gen, Touch, Keyboard, older (600×800)": (600, 800),
    "Kindle DX (824×1200)": (824, 1200),
    "Scribe (1860×2480)": (1860, 2480),
}
DEFAULT_PRESET = next(iter(PRESETS))

MAX_VIEW_W, MAX_VIEW_H = 900, 750
HANDLE = 12
MIN_CROP = 40

try:
    DITHER_FS = Image.Dither.FLOYDSTEINBERG
    DITHER_NONE = Image.Dither.NONE
    LANCZOS = Image.Resampling.LANCZOS
except AttributeError:  # Pillow < 9.1
    DITHER_FS, DITHER_NONE, LANCZOS = Image.FLOYDSTEINBERG, Image.NONE, Image.LANCZOS


def load_image(path):
    img = Image.open(path)
    img = ImageOps.exif_transpose(img)
    if img.mode in ("RGBA", "LA", "P"):
        img = img.convert("RGBA")
        bg = Image.new("RGBA", img.size, (255, 255, 255, 255))
        img = Image.alpha_composite(bg, img)
    return img.convert("RGB")


def to_kindle_gray(img, dither=True):
    gray = img.convert("L")
    palette = []
    for i in range(16):
        v = i * 17
        palette += [v, v, v]
    palette += [0] * (768 - len(palette))
    pal_img = Image.new("P", (1, 1))
    pal_img.putpalette(palette)
    q = gray.convert("RGB").quantize(
        palette=pal_img, dither=DITHER_FS if dither else DITHER_NONE
    )
    return q.convert("L")


def process(
    img,
    box,
    size,
    *,
    fit_whole=False,
    pad_color=255,
    autocontrast=True,
    dither=True,
    sixteen_levels=True,
):
    tw, th = size
    if fit_whole:
        part = ImageOps.contain(img, size, LANCZOS)
        out = Image.new("RGB", size, (pad_color,) * 3)
        out.paste(part, ((tw - part.width) // 2, (th - part.height) // 2))
    else:
        x, y, w, h = box
        out = img.crop((round(x), round(y), round(x + w), round(y + h))).resize(
            size, LANCZOS
        )

    gray = out.convert("L")
    if autocontrast:
        gray = ImageOps.autocontrast(gray, cutoff=0.5)
    if sixteen_levels:
        gray = to_kindle_gray(gray, dither=dither)
    return gray


class App:
    def __init__(self, root, files):
        self.root = root
        self.files = list(files)
        self.index = -1
        self.img = None
        self.out_dir = None

        root.title("Kindle Wallpaper")
        root.resizable(False, False)

        bar = ttk.Frame(root, padding=6)
        bar.pack(fill="x")

        ttk.Label(bar, text="Kindle:").pack(side="left")
        self.preset = tk.StringVar(value=DEFAULT_PRESET)
        cb = ttk.Combobox(
            bar,
            textvariable=self.preset,
            values=list(PRESETS),
            state="readonly",
            width=52,
        )
        cb.pack(side="left", padx=(4, 10))
        cb.bind("<<ComboboxSelected>>", lambda e: self.reset_crop())

        self.v_contrast = tk.BooleanVar(value=True)
        self.v_dither = tk.BooleanVar(value=True)
        self.v_16 = tk.BooleanVar(value=True)
        self.v_gray_preview = tk.BooleanVar(value=False)
        self.v_fit = tk.BooleanVar(value=False)
        self.v_pad_black = tk.BooleanVar(value=False)

        for text, var in (
            ("Auto-contrast", self.v_contrast),
            ("16 grays", self.v_16),
            ("Dithering", self.v_dither),
        ):
            ttk.Checkbutton(bar, text=text, variable=var).pack(side="left", padx=3)

        bar2 = ttk.Frame(root, padding=(6, 0, 6, 6))
        bar2.pack(fill="x")
        ttk.Checkbutton(
            bar2,
            text="Grayscale preview (G)",
            variable=self.v_gray_preview,
            command=self.refresh_view,
        ).pack(side="left", padx=3)
        ttk.Checkbutton(
            bar2, text="Fit whole image (F)", variable=self.v_fit, command=self.redraw
        ).pack(side="left", padx=3)
        ttk.Checkbutton(bar2, text="Black bars", variable=self.v_pad_black).pack(
            side="left", padx=3
        )
        ttk.Button(bar2, text="Open…", command=self.open_files).pack(
            side="right", padx=3
        )
        ttk.Button(bar2, text="Skip (N)", command=self.next_image).pack(
            side="right", padx=3
        )
        ttk.Button(bar2, text="Rotate (R)", command=self.rotate).pack(
            side="right", padx=3
        )
        ttk.Button(bar2, text="Save (S)", command=self.save).pack(side="right", padx=3)

        self.canvas = tk.Canvas(
            root, width=600, height=500, bg="#333", highlightthickness=0
        )
        self.canvas.pack(padx=6)

        self.status = tk.StringVar(value="Open one or more images to start.")
        ttk.Label(root, textvariable=self.status, padding=6).pack(fill="x")

        self.canvas.bind("<ButtonPress-1>", self.on_press)
        self.canvas.bind("<B1-Motion>", self.on_drag)
        self.canvas.bind("<MouseWheel>", self.on_wheel)
        self.canvas.bind("<Button-4>", lambda e: self.zoom(1 / 1.08))
        self.canvas.bind("<Button-5>", lambda e: self.zoom(1.08))
        root.bind("<Key-s>", lambda e: self.save())
        root.bind("<Return>", lambda e: self.save())
        root.bind("<Key-r>", lambda e: self.rotate())
        root.bind("<Key-n>", lambda e: self.next_image())
        root.bind(
            "<Key-g>",
            lambda e: (
                self.v_gray_preview.set(not self.v_gray_preview.get()),
                self.refresh_view(),
            ),
        )
        root.bind(
            "<Key-f>", lambda e: (self.v_fit.set(not self.v_fit.get()), self.redraw())
        )

        self.mode = None
        if self.files:
            self.next_image()
        else:
            root.after(100, self.open_files)

    def open_files(self):
        paths = filedialog.askopenfilenames(
            title="Choose images",
            filetypes=[
                ("Images", "*.jpg *.jpeg *.png *.webp *.bmp *.gif *.tif *.tiff"),
                ("All files", "*.*"),
            ],
        )
        if paths:
            self.files = list(paths)
            self.index = -1
            self.next_image()

    def next_image(self):
        while True:
            self.index += 1
            if self.index >= len(self.files):
                self.img = None
                self.canvas.delete("all")
                self.canvas.config(width=600, height=200)
                self.canvas.create_text(
                    300,
                    100,
                    fill="white",
                    font=("", 14),
                    text="Done! Press “Open…” for more images.",
                )
                self.status.set(
                    f"Done. Files saved in: {self.out_dir}"
                    if self.out_dir
                    else "No images saved."
                )
                return
            path = self.files[self.index]
            try:
                self.img = load_image(path)
                break
            except Exception as ex:
                messagebox.showwarning(
                    "Error", f"Can't open:\n{path}\n\n{ex}"
                )
        self.setup_view()

    @property
    def target(self):
        return PRESETS[self.preset.get()]

    @property
    def ratio(self):
        tw, th = self.target
        return tw / th

    def setup_view(self):
        iw, ih = self.img.size
        self.scale = min(MAX_VIEW_W / iw, MAX_VIEW_H / ih, 1.0)
        self.vw, self.vh = (
            max(1, round(iw * self.scale)),
            max(1, round(ih * self.scale)),
        )
        self.canvas.config(width=self.vw, height=self.vh)
        self.view_color = self.img.resize((self.vw, self.vh), LANCZOS)
        self.view_gray = self.view_color.convert("L")
        self.reset_crop()

    def reset_crop(self):
        if self.img is None:
            return
        iw, ih = self.img.size
        w = min(iw, ih * self.ratio)
        h = w / self.ratio
        self.crop = [(iw - w) / 2, (ih - h) / 2, w, h]
        self.refresh_view()

    def clamp(self):
        iw, ih = self.img.size
        x, y, w, h = self.crop
        x = min(max(0, x), iw - w)
        y = min(max(0, y), ih - h)
        self.crop = [x, y, w, h]

    def refresh_view(self):
        if self.img is None:
            return
        src = self.view_gray if self.v_gray_preview.get() else self.view_color
        self.photo = ImageTk.PhotoImage(src)
        self.redraw()

    def redraw(self):
        if self.img is None:
            return
        c = self.canvas
        c.delete("all")
        c.create_image(0, 0, image=self.photo, anchor="nw")
        tw, th = self.target
        fit = self.v_fit.get()

        if fit:
            iw, ih = self.img.size
            k = min(tw / iw, th / ih)
            self.status.set(
                f"[{self.index + 1}/{len(self.files)}] {Path(self.files[self.index]).name}"
                f"  —  fit whole image: {round(iw * k)}×{round(ih * k)} inside {tw}×{th}"
            )
            return

        s = self.scale
        x, y, w, h = self.crop
        x0, y0, x1, y1 = x * s, y * s, (x + w) * s, (y + h) * s
        for r in (
            (0, 0, self.vw, y0),
            (0, y1, self.vw, self.vh),
            (0, y0, x0, y1),
            (x1, y0, self.vw, y1),
        ):
            c.create_rectangle(*r, fill="black", stipple="gray50", outline="")
        for i in (1, 2):
            gx = x0 + (x1 - x0) * i / 3
            gy = y0 + (y1 - y0) * i / 3
            c.create_line(gx, y0, gx, y1, fill="#bbbbbb", dash=(3, 4))
            c.create_line(x0, gy, x1, gy, fill="#bbbbbb", dash=(3, 4))
        c.create_rectangle(x0, y0, x1, y1, outline="#ffcc00", width=2)
        for cx, cy in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
            c.create_rectangle(
                cx - 5, cy - 5, cx + 5, cy + 5, fill="#ffcc00", outline="black"
            )

        warn = (
            "  ⚠ crop is smaller than the resolution, it will be upscaled"
            if w < tw
            else ""
        )
        self.status.set(
            f"[{self.index + 1}/{len(self.files)}] {Path(self.files[self.index]).name}"
            f"  —  crop {round(w)}×{round(h)} → {tw}×{th}{warn}"
        )

    def on_press(self, e):
        if self.img is None or self.v_fit.get():
            self.mode = None
            return
        s = self.scale
        x, y, w, h = self.crop
        corners = {
            (0, 0): (x + w, y + h),
            (1, 0): (x, y + h),
            (0, 1): (x + w, y),
            (1, 1): (x, y),
        }
        for (cx, cy), anchor in corners.items():
            px, py = (x + cx * w) * s, (y + cy * h) * s
            if abs(e.x - px) <= HANDLE and abs(e.y - py) <= HANDLE:
                self.mode, self.anchor = "resize", anchor
                return
        ix, iy = e.x / s, e.y / s
        if x <= ix <= x + w and y <= iy <= y + h:
            self.mode, self.offset = "move", (ix - x, iy - y)
        else:
            self.mode, self.offset = "move", (w / 2, h / 2)
            self.on_drag(e)

    def on_drag(self, e):
        if self.mode is None:
            return
        s = self.scale
        ix, iy = e.x / s, e.y / s
        iw, ih = self.img.size
        R = self.ratio
        if self.mode == "move":
            ox, oy = self.offset
            self.crop[0], self.crop[1] = ix - ox, iy - oy
            self.clamp()
        else:
            ax, ay = self.anchor
            sx = 1 if ix >= ax else -1
            sy = 1 if iy >= ay else -1
            w = max(abs(ix - ax), abs(iy - ay) * R)
            max_w = min(iw - ax if sx > 0 else ax, (ih - ay if sy > 0 else ay) * R)
            w = max(MIN_CROP, min(w, max_w))
            h = w / R
            x = ax if sx > 0 else ax - w
            y = ay if sy > 0 else ay - h
            self.crop = [x, y, w, h]
            self.clamp()
        self.redraw()

    def on_wheel(self, e):
        self.zoom(1 / 1.08 if e.delta > 0 else 1.08)

    def zoom(self, factor):
        if self.img is None or self.v_fit.get():
            return
        iw, ih = self.img.size
        x, y, w, h = self.crop
        cx, cy = x + w / 2, y + h / 2
        w = max(MIN_CROP, min(w * factor, iw, ih * self.ratio))
        h = w / self.ratio
        self.crop = [cx - w / 2, cy - h / 2, w, h]
        self.clamp()
        self.redraw()

    def rotate(self):
        if self.img is None:
            return
        self.img = self.img.rotate(-90, expand=True)
        self.setup_view()

    def save(self):
        if self.img is None:
            return
        src = Path(self.files[self.index])
        self.out_dir = src.parent / "kindle"
        self.out_dir.mkdir(exist_ok=True)
        out_path = self.out_dir / f"{src.stem}_kindle.png"
        n = 2
        while out_path.exists():
            out_path = self.out_dir / f"{src.stem}_kindle_{n}.png"
            n += 1
        result = process(
            self.img,
            self.crop,
            self.target,
            fit_whole=self.v_fit.get(),
            pad_color=0 if self.v_pad_black.get() else 255,
            autocontrast=self.v_contrast.get(),
            dither=self.v_dither.get(),
            sixteen_levels=self.v_16.get(),
        )
        result.save(out_path, optimize=True)
        self.status.set(f"Saved: {out_path}")
        self.root.after(400, self.next_image)


def main():
    files = [p for p in sys.argv[1:] if Path(p).is_file()]
    root = tk.Tk()
    App(root, files)
    root.mainloop()


if __name__ == "__main__":
    main()
