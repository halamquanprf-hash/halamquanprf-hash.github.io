#!/usr/bin/env python3
"""Make the web copies of the photographs.

Usage: python3 -I tools/process_photos.py <source folder> <output folder>

Source file names set the order and the label:
    "03 Mist - Da Lat, 2024.jpg"  ->  order 3, title "Mist", second line "Da Lat, 2024"
    "00 Pier.tif"                  ->  the large print on the end wall
Files without a leading number are placed after the numbered ones, by name.

For each photo this writes two JPEGs (2048 px and 1024 px on the long edge), with no
metadata at all (no EXIF, no GPS, no camera data, no colour profile), converted to sRGB.
Black-and-white photos are stored as true single-channel greyscale, so they cannot pick
up a colour cast; toned prints (sepia etc.) keep their colour.
Writes photos.json next to the images.
"""
import io, json, re, sys, unicodedata
from pathlib import Path

import numpy as np
from PIL import Image, ImageCms, ImageFilter, ImageOps

Image.MAX_IMAGE_PIXELS = 400_000_000
EXTS = {'.jpg', '.jpeg', '.tif', '.tiff', '.png', '.webp'}
SIZES = {2048: dict(quality=90, usm=(0.6, 40, 2)), 1024: dict(quality=88, usm=(0.5, 35, 2))}
SRGB = ImageCms.createProfile('sRGB')


def parse_name(stem):
    stem = unicodedata.normalize('NFC', stem).strip()
    m = re.match(r'^\s*(\d+)\s*[._\-)]?\s*(.*)$', stem)
    order, rest = (int(m.group(1)), m.group(2)) if m else (None, stem)
    parts = re.split(r'\s+[-–—]\s+', rest, maxsplit=1)
    title = parts[0].strip() or stem
    title = title[:1].upper() + title[1:]          # wall labels start with a capital, the rest stays as written
    sub = parts[1].strip() if len(parts) > 1 else ''
    return order, title, sub


def to_8bit(im):
    """Return an 8-bit 'L' or 'RGB' image in sRGB, orientation applied."""
    im = ImageOps.exif_transpose(im)
    icc = im.info.get('icc_profile')
    if im.mode in ('I;16', 'I;16B', 'I;16L', 'I'):
        a = np.asarray(im, dtype=np.float64)
        mx = 65535.0 if a.max() > 255 else 255.0
        im = Image.fromarray(np.clip(a / mx * 255.0 + 0.5, 0, 255).astype(np.uint8), 'L')
    elif im.mode == 'F':
        a = np.asarray(im, dtype=np.float64)
        im = Image.fromarray(np.clip(a / max(a.max(), 1e-6) * 255 + 0.5, 0, 255).astype(np.uint8), 'L')
    elif im.mode in ('LA', 'La'):
        im = im.convert('L')
    elif im.mode in ('RGBA', 'RGBa', 'P', 'PA', 'CMYK', 'YCbCr', 'LAB', 'HSV', '1'):
        if im.mode == 'CMYK' and icc:
            try:
                im = ImageCms.profileToProfile(im, ImageCms.ImageCmsProfile(io.BytesIO(icc)), SRGB, outputMode='RGB')
                icc = None
            except Exception:
                im = im.convert('RGB')
        else:
            im = im.convert('RGB')
    if icc:
        try:
            src = ImageCms.ImageCmsProfile(io.BytesIO(icc))
            if im.mode == 'L':
                im = ImageCms.profileToProfile(im.convert('RGB') if False else im, src, SRGB, outputMode='RGB')
            else:
                im = ImageCms.profileToProfile(im, src, SRGB, outputMode='RGB')
        except Exception as e:
            print(f'  note: colour profile not applied ({e}); treating as sRGB')
    if im.mode not in ('L', 'RGB'):
        im = im.convert('RGB')
    return im


def is_grey(im):
    if im.mode == 'L':
        return True
    small = np.asarray(im.resize((256, max(1, round(256 * im.height / im.width))), Image.BILINEAR), dtype=np.int16)
    chroma = small.max(axis=2) - small.min(axis=2)
    return float(chroma.mean()) < 2.0 and float(np.percentile(chroma, 99)) < 8


def main(src_dir, out_dir):
    src_dir, out_dir = Path(src_dir), Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    files = sorted(p for p in src_dir.iterdir() if p.suffix.lower() in EXTS and not p.name.startswith('.'))
    if not files:
        sys.exit(f'No photos found in {src_dir}')
    items = []
    for p in files:
        order, title, sub = parse_name(p.stem)
        items.append(dict(path=p, order=order, title=title, sub=sub))
    numbered = sorted((i for i in items if i['order'] is not None), key=lambda i: (i['order'], i['path'].name))
    unnumbered = sorted((i for i in items if i['order'] is None), key=lambda i: i['path'].name)
    items = numbered + unnumbered
    hero = next((i for i in items if i['order'] == 0), None)
    out = []
    for n, it in enumerate(items):
        pid = f'p{n + 1:02d}'
        with Image.open(it['path']) as raw:
            raw.load()
            src_w, src_h = raw.size
            im = to_8bit(raw)
        grey = is_grey(im)
        if grey and im.mode != 'L':
            im = im.convert('L')
        rec = dict(id=pid, title=it['title'], sub=it['sub'], grey=grey, hero=it is hero,
                   source=it['path'].name, sourceSize=[src_w, src_h])
        for size, opt in SIZES.items():
            scale = min(1.0, size / max(im.size))
            w, h = max(1, round(im.width * scale)), max(1, round(im.height * scale))
            r = im.resize((w, h), Image.LANCZOS, reducing_gap=3.0) if scale < 1 else im.copy()
            rad, pct, thr = opt['usm']
            if scale < 1:
                r = r.filter(ImageFilter.UnsharpMask(radius=rad, percent=pct, threshold=thr))
            name = f'{pid}-{size}.jpg'
            kw = dict(quality=opt['quality'], optimize=True, progressive=True)
            if r.mode == 'RGB':
                kw['subsampling'] = 0
            r.save(out_dir / name, 'JPEG', **kw)  # no exif=, no icc_profile= : nothing carried over
            rec[f'src{size}'] = name
            rec['w'], rec['h'] = (w, h) if size == 2048 else (rec.get('w', w), rec.get('h', h))
        if max(src_w, src_h) < 2048:
            print(f'  note: {it["path"].name} is only {src_w}x{src_h}; the near copy cannot be 2048 px')
        out.append(rec)
        print(f'{pid}  {"grey " if grey else "colour"}  {rec["w"]}x{rec["h"]}  {it["title"]!r} {it["sub"]!r}{"  [end wall]" if rec["hero"] else ""}')
    (out_dir / 'photos.json').write_text(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
