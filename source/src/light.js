// The same lighting as tools/bake.py (three.js physical spot lights, decay 2, a hemisphere
// fill, then ACES Filmic). Used once at load time to colour the frames, mats and fittings,
// so the running page needs no lights at all.

const ACES_IN = [0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777];
const ACES_OUT = [1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602];

function mul(m, x, y, z, out) {
  out[0] = m[0] * x + m[1] * y + m[2] * z;
  out[1] = m[3] * x + m[4] * y + m[5] * z;
  out[2] = m[6] * x + m[7] * y + m[8] * z;
}
const fit = (v) => (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.432951) + 0.238081);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function makeShader(cfg) {
  const lights = cfg.lights.map((l) => {
    let dx = l.t[0] - l.p[0], dy = l.t[1] - l.p[1], dz = l.t[2] - l.p[2];
    const n = Math.hypot(dx, dy, dz);
    return { p: l.p, d: [dx / n, dy / n, dz / n], i: l.i, cone: Math.cos(l.a), pen: Math.cos(l.a * (1 - l.pen)) };
  });
  const lc = cfg.lightColor, sky = cfg.hemiSky, gr = cfg.hemiGround, k = cfg.exposure / 0.6;
  const t3 = [0, 0, 0];

  // Linear colour after tone mapping, ready for a vertex colour or a material colour.
  return function shade(px, py, pz, nx, ny, nz, alb, out) {
    let e = 0;
    for (const l of lights) {
      let lx = l.p[0] - px, ly = l.p[1] - py, lz = l.p[2] - pz;
      const dist = Math.hypot(lx, ly, lz);
      lx /= dist; ly /= dist; lz /= dist;
      let t = (-(lx * l.d[0] + ly * l.d[1] + lz * l.d[2]) - l.cone) / (l.pen - l.cone);
      if (t <= 0) continue;
      if (t > 1) t = 1;
      const dot = lx * nx + ly * ny + lz * nz;
      if (dot <= 0) continue;
      e += (l.i * t * t * (3 - 2 * t) * Math.min(dot, 1)) / Math.max(dist * dist, 0.01);
    }
    const w = 0.5 * ny + 0.5;
    for (let c = 0; c < 3; c++) t3[c] = ((e * lc[c] + gr[c] * (1 - w) + sky[c] * w) * alb[c] / Math.PI) * k;
    mul(ACES_IN, t3[0], t3[1], t3[2], out);
    const a = fit(out[0]), b = fit(out[1]), c = fit(out[2]);
    mul(ACES_OUT, a, b, c, out);
    out[0] = clamp01(out[0]); out[1] = clamp01(out[1]); out[2] = clamp01(out[2]);
    return out;
  };
}
