#!/usr/bin/env python3
"""Lay out the room for the photos and bake its lighting into textures.

Usage: python3 -I tools/bake.py <photos dir with photos.json> <dist dir>

Writes <dist>/gallery.json and <dist>/assets/room/*.jpg.
The lighting model is the same as three.js (r170) MeshStandardMaterial with SpotLights
(decay 2) and a HemisphereLight, followed by three.js ACES Filmic tone mapping, so the
baked room matches the concept renders while phones only have to draw textures.
"""
import json, math, sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter

# ---------------------------------------------------------------- look (matches the board)
W, H = 8.0, 4.2
FIX_Y = H - 0.16
EXPOSURE = 1.0
LI = 1.4                      # spot multiplier used for the board renders
PPM_WALL, PPM_FLOOR = 120, 48  # texels per metre
SEG_MAX = 12.0                 # metres per texture segment
ROOM = {'l': 22.0}


def srgb_to_lin(c):
    c = np.asarray(c, dtype=np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def lin_to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(c, 1 / 2.4) - 0.055)


def hexcol(h):
    return srgb_to_lin(np.array([(h >> 16) & 255, (h >> 8) & 255, h & 255]) / 255.0)


LIGHT_COL = hexcol(0xFFF4EA)
HEMI_SKY = np.array([1.0, 1.0, 1.0]) * 2.0
HEMI_GROUND = hexcol(0xB4B4B4) * 2.0
NOISE_MEAN = float(srgb_to_lin(232 / 255))          # the board's noise maps were centred on 232
ALB = {
    'wall': hexcol(0x444447) * NOISE_MEAN,
    'floor': hexcol(0x2C2C2C) * NOISE_MEAN,
    'ceiling': hexcol(0x3A3B3F),
    'mat': hexcol(0xF3F2EF),
    'frame': hexcol(0x0C0C0C) * 0.75,           # black metal: track rails, light stems, bench legs
    'pictureFrame': hexcol(0xE4E2DC),           # white painted picture frames, a shade below the mat
    'wood': hexcol(0x3A2C20),
    'can': hexcol(0x151515) * 0.7,
}

ACES_IN = np.array([[0.59719, 0.35458, 0.04823], [0.07600, 0.90834, 0.01566], [0.02840, 0.13383, 0.83777]])
ACES_OUT = np.array([[1.60475, -0.53108, -0.07367], [-0.10208, 1.10813, -0.00605], [-0.00327, -0.07276, 1.07602]])


def aces(c):
    c = c * (EXPOSURE / 0.6)
    c = c @ ACES_IN.T
    a = c * (c + 0.0245786) - 0.000090537
    b = c * (0.983729 * c + 0.4329510) + 0.238081
    c = (a / b) @ ACES_OUT.T
    return np.clip(c, 0, 1)


# ---------------------------------------------------------------- layout
def photo_size(px_w, px_h, hero):
    r = px_w / px_h
    area, cap = (2.94, 2.4) if hero else (0.66, 1.6 if max(r, 1 / r) > 2 else 1.15)
    w, h = math.sqrt(area * r), math.sqrt(area / r)
    k = min(1.0, cap / max(w, h))
    return round(w * k, 3), round(h * k, 3)


ENTRY = 5.0  # extra floor between the entrance and the first photos, so the walk starts well back from the bench
GAP = 2.0    # bare wall between neighbouring frames, metres (was 1.15; Quan asked for more space)


def frame_dims(p, is_hero):
    """Print size, mat, frame width and the outer size of the framed print."""
    pw, ph = photo_size(p['w'], p['h'], is_hero)
    mat, fw = (0.2, 0.045) if is_hero else (0.12, 0.032)
    return pw, ph, mat, fw, pw + 2 * mat + 2 * fw, ph + 2 * mat + 2 * fw


def layout(photos):
    hero = next((p for p in photos if p.get('hero')), None)
    if hero is None and len(photos) >= 3:
        hero = photos[-1]
    regs = [p for p in photos if p is not hero]
    m = len(regs)
    k_left = math.ceil(m / 2) if m else 0
    k_right = m - k_left
    # A few photos get generous spacing; a full room packs them closer. Horizontal prints are wider,
    # so neighbours are spaced by their actual frame widths, never closer than GAP of bare wall.
    loose = min(4.0, max(0.0, 4.0 - max(0, k_left - 4) * 0.35))
    outer_w = [frame_dims(p, False)[4] for p in regs]

    def pitch(a, b):
        return max(loose, (outer_w[a] + outer_w[b]) / 2 + GAP)

    z_first = -4.5 - ENTRY
    left_z = [z_first]
    for i in range(1, k_left):
        left_z.append(left_z[-1] - pitch(i - 1, i))
    z_last = left_z[-1] if k_left else z_first
    right_z = []
    for j in range(k_right):
        idx = k_left + j
        right_z.append(z_last if j == 0 else right_z[-1] + pitch(idx - 1, idx))
    L = round(-(z_last - 5.5), 3)
    placed = []

    def put(p, wall, along, cy=1.55):
        is_hero = wall == 'end'
        pw, ph, mat, fw, _, _ = frame_dims(p, is_hero)
        if wall == 'left':
            pos, n = [-W / 2, cy, along], [1, 0, 0]
        elif wall == 'right':
            pos, n = [W / 2, cy, along], [-1, 0, 0]
        else:
            pos, n = [along, cy, -L], [0, 0, 1]
        placed.append(dict(p, wall=wall, pos=pos, normal=n, size=[pw, ph], mat=mat, frame=fw, hero=is_hero))

    for i in range(k_left):
        put(regs[i], 'left', round(left_z[i], 3))
    for j in range(k_right):
        put(regs[k_left + j], 'right', round(right_z[j], 3))
    if hero is not None:
        put(hero, 'end', 0.0, cy=1.75)

    lights = []
    for p in placed:
        n = np.array(p['normal'], float)
        c = np.array(p['pos'], float)
        out = 2.6 if p['hero'] else 1.55
        lp = c + n * out
        lp[1] = FIX_Y
        tp = c + np.array([0, -0.08, 0])
        # widen the beam for wide (horizontal, panoramic) frames so the pool of light still holds the whole frame
        half_w = p['size'][0] / 2 + p['mat'] + p['frame']
        reach = math.atan(half_w / np.linalg.norm(tp - lp))
        a = max(0.37, reach / 0.95) if p['hero'] else max(0.3, reach / 0.72)
        lights.append(dict(p=lp.round(4).tolist(), t=tp.round(4).tolist(), i=(120 if p['hero'] else 34) * LI,
                           a=round(min(a, 0.6), 4), pen=0.85, fixture=True))
    lights.append(dict(p=[0, FIX_Y, -2.2], t=[0, 2.05, 0], i=75 * LI, a=0.5, pen=0.9, fixture=True))
    zb = round((z_first + z_last) / 2, 3) if k_left else -L / 2
    lights.append(dict(p=[0, FIX_Y, zb], t=[0, 0, zb], i=20 * LI, a=0.42, pen=0.95, fixture=True))
    bench = dict(pos=[0, 0, zb], size=[2.0, 0.45, 0.55])
    return placed, lights, bench, L


# ---------------------------------------------------------------- lighting
def radiance(P, N, albedo, lights):
    """P: (...,3) points, N: (3,) normal. Returns linear radiance (...,3)."""
    E = np.zeros(P.shape[:-1] + (3,))
    for l in lights:
        lp, lt = np.array(l['p']), np.array(l['t'])
        d_axis = lt - lp
        d_axis /= np.linalg.norm(d_axis)
        Lv = lp - P
        dist = np.linalg.norm(Lv, axis=-1)
        ldir = Lv / dist[..., None]
        cos_ang = -(ldir @ d_axis)
        cone, pen = math.cos(l['a']), math.cos(l['a'] * (1 - l['pen']))
        t = np.clip((cos_ang - cone) / (pen - cone), 0, 1)
        spot = t * t * (3 - 2 * t)
        dotnl = np.clip(ldir @ np.asarray(N, float), 0, 1)
        e = l['i'] * spot * dotnl / np.maximum(dist ** 2, 0.01)
        E += e[..., None] * LIGHT_COL
    w = 0.5 * N[1] + 0.5
    hemi = HEMI_GROUND * (1 - w) + HEMI_SKY * w
    return (E + hemi) * albedo / math.pi


def soft_rect(U, V, u0, u1, v0, v1, sigma):
    """Soft-edged rectangle mask via separable erf (exact Gaussian blur of a box)."""
    from scipy.special import erf
    s = sigma * math.sqrt(2)
    fu = 0.5 * (erf((U - u0) / s) - erf((U - u1) / s))
    fv = 0.5 * (erf((V - v0) / s) - erf((V - v1) / s))
    return fu * fv


def noise(shape, sigma_px, seed):
    rng = np.random.default_rng(seed)
    n = gaussian_filter(rng.standard_normal(shape), sigma_px, mode='wrap')
    return n / (n.std() + 1e-9)


def encode(rad, path, seed):
    col = lin_to_srgb(aces(rad)) * 255.0
    rng = np.random.default_rng(seed)
    col += rng.random(col.shape) - rng.random(col.shape)      # triangular dither against banding
    img = Image.fromarray(np.clip(col + 0.5, 0, 255).astype(np.uint8), 'RGB')
    img.save(path, 'JPEG', quality=92, subsampling=0, optimize=True, progressive=True)


def bake_quad(name, corners, normal, ppm, kind, lights, photos, bench, out_dir, seed):
    c00, c10, c11, c01 = (np.array(c, float) for c in corners)
    len_u, len_v = np.linalg.norm(c10 - c00), np.linalg.norm(c01 - c00)
    cols, rows = max(8, round(len_u * ppm)), max(8, round(len_v * ppm))
    u = (np.arange(cols) + 0.5) / cols
    v = 1 - (np.arange(rows) + 0.5) / rows
    UU, VV = np.meshgrid(u, v)
    P = c00 + UU[..., None] * (c10 - c00) + VV[..., None] * (c01 - c00)
    N = np.array(normal, float)
    alb = ALB[kind]
    rad = radiance(P, N, alb, lights)
    if kind == 'wall':
        shade = np.ones((rows, cols))
        for p in photos:
            if np.dot(p['normal'], N) < 0.99 or abs(np.dot(np.array(p['pos']) - c00, N)) > 0.01:
                continue
            ow = p['size'][0] + 2 * p['mat'] + 2 * p['frame']
            oh = p['size'][1] + 2 * p['mat'] + 2 * p['frame']
            eu = (c10 - c00) / len_u
            cu = np.dot(np.array(p['pos']) - c00, eu)
            cyy = p['pos'][1] - 0.05
            Um, Vm = UU * len_u, P[..., 1]
            shade *= 1 - 0.55 * soft_rect(Um, Vm, cu - ow / 2, cu + ow / 2, cyy - oh / 2, cyy + oh / 2, 0.05)
        y = P[..., 1]
        shade *= 1 - 0.18 * np.exp(-y / 0.12)                 # contact darkening at the floor
        shade *= 1 + 0.03 * noise((rows, cols), 0.25 * ppm, seed) + 0.02 * noise((rows, cols), 0.6, seed + 1)
        rad *= shade[..., None]
    elif kind == 'floor':
        shade = np.ones((rows, cols))
        x, z = P[..., 0], P[..., 2]
        edge = np.minimum(W / 2 - np.abs(x), np.minimum(z + ROOM['l'], -z))
        shade *= 1 - 0.22 * np.exp(-edge / 0.18)
        bx, _, bz = bench['pos']
        sw, _, sd = bench['size']
        under = soft_rect(x, z, bx - sw / 2, bx + sw / 2, bz - sd / 2, bz + sd / 2, 0.06)
        # the seat blocks most of the bench downlight; the rest of the room light stays
        bench_light = [l for l in lights if abs(l['p'][0] - bx) < 1e-6 and abs(l['p'][2] - bz) < 1e-6 and l['t'][1] == 0]
        if bench_light:
            rad_b = radiance(P, N, alb, bench_light) - radiance(P, N, alb, [])
            rad -= rad_b * (0.85 * under)[..., None]
        shade *= 1 - 0.35 * soft_rect(x, z, bx - sw / 2, bx + sw / 2, bz - sd / 2, bz + sd / 2, 0.18)
        shade *= 1 + 0.10 * noise((rows, cols), 0.08 * ppm, seed) + 0.06 * noise((rows, cols), 0.4 * ppm, seed + 1) \
            + 0.03 * noise((rows, cols), 0.7, seed + 2)
        rad *= shade[..., None]
    fname = f'{name}.jpg'
    encode(rad, out_dir / fname, seed + 7)
    return dict(tex=f'assets/room/{fname}', corners=[c.round(4).tolist() for c in (c00, c10, c11, c01)],
                normal=N.tolist(), kind=kind)


def segments(z0, z1, max_len):
    n = max(1, math.ceil(abs(z1 - z0) / max_len))
    edges = np.linspace(z0, z1, n + 1)
    return list(zip(edges[:-1], edges[1:]))


def main(photo_dir, dist):
    photo_dir, dist = Path(photo_dir), Path(dist)
    room_dir = dist / 'assets' / 'room'
    room_dir.mkdir(parents=True, exist_ok=True)
    for old in room_dir.glob('*.jpg'):
        old.unlink()
    photos = json.loads((photo_dir / 'photos.json').read_text())
    placed, lights, bench, L = layout(photos)
    ROOM['l'] = L
    surfaces, seed = [], 100
    for i, (za, zb) in enumerate(segments(0.0, -L, SEG_MAX)):
        surfaces.append(bake_quad(f'left-{i}', [[-W / 2, 0, za], [-W / 2, 0, zb], [-W / 2, H, zb], [-W / 2, H, za]],
                                  [1, 0, 0], PPM_WALL, 'wall', lights, placed, bench, room_dir, seed)); seed += 10
        surfaces.append(bake_quad(f'right-{i}', [[W / 2, 0, zb], [W / 2, 0, za], [W / 2, H, za], [W / 2, H, zb]],
                                  [-1, 0, 0], PPM_WALL, 'wall', lights, placed, bench, room_dir, seed)); seed += 10
    surfaces.append(bake_quad('end', [[-W / 2, 0, -L], [W / 2, 0, -L], [W / 2, H, -L], [-W / 2, H, -L]],
                              [0, 0, 1], PPM_WALL, 'wall', lights, placed, bench, room_dir, seed)); seed += 10
    surfaces.append(bake_quad('entrance', [[W / 2, 0, 0], [-W / 2, 0, 0], [-W / 2, H, 0], [W / 2, H, 0]],
                              [0, 0, -1], PPM_WALL, 'wall', lights, placed, bench, room_dir, seed)); seed += 10
    for i, (za, zb) in enumerate(segments(0.0, -L, 16.0)):
        surfaces.append(bake_quad(f'floor-{i}', [[-W / 2, 0, za], [W / 2, 0, za], [W / 2, 0, zb], [-W / 2, 0, zb]],
                                  [0, 1, 0], PPM_FLOOR, 'floor', lights, placed, bench, room_dir, seed)); seed += 10
    ceil_rad = radiance(np.zeros((1, 3)) + [0, H, -L / 2], np.array([0, -1.0, 0]), ALB['ceiling'], [])
    gallery = dict(
        room=dict(w=W, h=H, l=L),
        lighting=dict(exposure=EXPOSURE, lightColor=LIGHT_COL.round(5).tolist(), hemiSky=HEMI_SKY.tolist(),
                      hemiGround=HEMI_GROUND.round(5).tolist(), lights=lights,
                      albedo={k: v.round(5).tolist() for k, v in ALB.items()}),
        ceiling=dict(color=aces(ceil_rad)[0].round(5).tolist()),
        surfaces=surfaces,
        photos=[{k: p[k] for k in ('id', 'title', 'sub', 'grey', 'src1024', 'src2048', 'w', 'h', 'wall', 'pos',
                                   'normal', 'size', 'mat', 'frame', 'hero')} for p in placed],
        bench=bench,
        rails=[dict(x=x, z0=-0.5, z1=-L + 0.5) for x in (-(W / 2 - 1.55), W / 2 - 1.55)],
        titleWall=dict(pos=[0, 2.15, -0.004], size=[5.2, 1.95]),
        start=dict(pos=[0, 1.6, -1.3], yaw=0),
    )
    (dist / 'gallery.json').write_text(json.dumps(gallery, ensure_ascii=False))
    total = sum((room_dir / Path(s['tex']).name).stat().st_size for s in surfaces)
    print(f'room {W} x {L} m, {len(placed)} photos, {len(surfaces)} baked surfaces, {total / 1024:.0f} KB')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
