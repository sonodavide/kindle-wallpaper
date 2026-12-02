# Kindle Wallpaper

Turn any image into a screensaver for your Kindle, right in your browser.
Nothing to install, nothing uploaded: images are processed on your device.

**Open it:** https://sonodavide.github.io/kindle-wallpaper/

## How to use

1. **Pick your Kindle** from the menu at the top. Not sure which one you have? Press the **?** button next to it.
2. **Open one or more images**: drag them onto the page, click to choose them, or paste with <kbd>Ctrl</kbd>+<kbd>V</kbd>.
3. **Frame the picture**: move the yellow frame, drag a corner to resize it, zoom with the **− / +** buttons, the mouse wheel or a pinch. Turn on **Allow empty space** to push the frame past the edges of the photo (to center a subject that sits at the edge, or to zoom out and leave room around it). Or turn on **Fit whole image** to keep the whole picture with bars on the sides.
4. **Save**. The file is downloaded right away (or collected in the **Saved** panel, to download everything as a `.zip`), and the next image opens.

The result preview on the right shows exactly what the Kindle will display. Click it to see it at full size.

### Options

| Option | What it does |
|---|---|
| Fit whole image | No cropping: the whole image fits the screen, empty space becomes bars |
| Allow empty space | The frame can go past the image edges; the uncovered part is filled with white |
| Black fill | Empty space is black instead of white |
| Zoom − / + | Makes the image smaller or bigger on the screen; 100% fills the screen, below 100% needs Allow empty space |
| Auto-contrast | Stretches the tones from pure black to pure white |
| 16 grays | Reduces the image to the 16 shades an e-ink screen can show |
| Dithering | Fine dot patterns that keep gradients smooth with 16 grays |
| Grayscale preview | Shows the editing area in grayscale (doesn't change the file) |
| Download immediately | Downloads each image as soon as it's saved |

### Keyboard shortcuts

| Key | Action |
|---|---|
| <kbd>S</kbd> / <kbd>Enter</kbd> | Save and go to the next image |
| <kbd>N</kbd> | Skip the image |
| <kbd>R</kbd> | Rotate 90° |
| <kbd>+</kbd> / <kbd>−</kbd> | Zoom in / out |
| <kbd>0</kbd> | Reset zoom |
| <kbd>E</kbd> | Allow empty space on/off |
| <kbd>F</kbd> | Fit whole image on/off |
| <kbd>G</kbd> | Grayscale preview on/off |
| <kbd>?</kbd> | Which Kindle do I have? |

## Which Kindle do I have?

On your Kindle: **Settings → Device Options → Device Info**. It's also listed in your Amazon account under **Manage Your Content and Devices → Devices**.

Quick hints: 6.8″ screen is the 2021 Paperwhite; 7″ is the 2024 Paperwhite, Colorsoft or Oasis; a USB-C port means a 2021 or newer model. Models with the same resolution produce the same file.

| Model | Year | Screen | Resolution |
|---|---|---|---|
| Paperwhite 12th gen (also Signature Edition) | 2024 | 7″ | 1264×1680 |
| Paperwhite 11th gen “Paperwhite 5” (also Signature Edition, Kids) | 2021 | 6.8″ | 1236×1648 |
| Paperwhite 10th gen “Paperwhite 4” | 2018 | 6″ | 1072×1448 |
| Paperwhite 7th gen “Paperwhite 3” | 2015 | 6″ | 1072×1448 |
| Paperwhite 6th gen “Paperwhite 2” | 2013 | 6″ | 758×1024 |
| Paperwhite 5th gen “Paperwhite 1” | 2012 | 6″ | 758×1024 |
| Kindle 12th gen | 2024 | 6″ | 1072×1448 |
| Kindle 11th gen (also Kids) | 2022 | 6″ | 1072×1448 |
| Kindle 10th gen (also Kids) | 2019 | 6″ | 600×800 |
| Kindle 8th, 7th, 5th, 4th gen | 2016–2011 | 6″ | 600×800 |
| Colorsoft (also Signature Edition) | 2024 | 7″ | 1264×1680 |
| Oasis 10th gen “Oasis 3”, 9th gen “Oasis 2” | 2019, 2017 | 7″ | 1264×1680 |
| Oasis 8th gen “Oasis 1” | 2016 | 6″ | 1072×1448 |
| Voyage 7th gen | 2014 | 6″ | 1072×1448 |
| Scribe 2nd and 1st gen | 2024, 2022 | 10.2″ | 1860×2480 |
| Kindle Touch, Keyboard, Kindle 2, Kindle 1 | 2011–2007 | 6″ | 600×800 |
| Kindle DX | 2009–2010 | 9.7″ | 824×1200 |

## Putting the image on your Kindle

Amazon doesn't officially support custom screensavers. Showing your own images requires unofficial methods that depend on your model and firmware, so check a guide for your specific Kindle. This tool only prepares the files: grayscale PNGs at the exact screen resolution.

## Development

TypeScript (strict) built with [Vite](https://vite.dev). No runtime dependencies, only standard browser APIs. Requires Node 22.18 or newer.

```sh
npm install
npm run dev      # local dev server with hot reload
npm run check    # type check + tests + build, same as CI
```

| Path | Contents |
|---|---|
| `src/kindle.ts` | Image processing: grayscale, Lanczos resize, auto-contrast, 16 levels, PNG and ZIP encoding. No DOM. |
| `src/app.ts` | User interface |
| `src/style.css`, `index.html`, `public/` | Page and static assets |
| `tests/` | Tests with `node:test`, run directly as TypeScript |
| `main.py` | Original desktop version (Python + Tkinter): `pip install pillow`, then `python main.py` |

To add a Kindle model, add an entry to `PRESET_LIST` in `src/kindle.ts`.

Every push to `main` runs [the workflow](.github/workflows/pages.yml): install, type check, tests, build, deploy to GitHub Pages. If any step fails, the live site stays on the previous version.
