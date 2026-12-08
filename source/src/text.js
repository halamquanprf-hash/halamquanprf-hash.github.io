import * as THREE from 'three';

const FONT = 'Inter, "Helvetica Neue", Arial, sans-serif';

export async function waitForFonts(texts) {
  if (!document.fonts || !document.fonts.load) return;
  const sample = texts.join(' ') || 'Aa';
  try {
    await Promise.race([
      Promise.all([document.fonts.load(`600 64px Inter`, sample), document.fonts.load(`400 44px Inter`, sample)]),
      new Promise((r) => setTimeout(r, 4000)),
    ]);
  } catch (e) { /* fall back to the system font */ }
}

function fitFont(g, text, weight, size, maxW) {
  let s = size;
  g.font = `${weight} ${s}px ${FONT}`;
  while (s > 12 && g.measureText(text).width > maxW) {
    s -= 2;
    g.font = `${weight} ${s}px ${FONT}`;
  }
  return s;
}

function spaced(g, text, cx, y, spacing) {
  const chars = [...text];
  const widths = chars.map((c) => g.measureText(c).width);
  const total = widths.reduce((a, b) => a + b, 0) + spacing * (chars.length - 1);
  let x = cx - total / 2;
  g.textAlign = 'left';
  chars.forEach((c, i) => { g.fillText(c, x, y); x += widths[i] + spacing; });
  g.textAlign = 'center';
  return total;
}

// One texture holding every label, two per row, 1024 x 256 px each.
export function labelAtlas(photos, aniso) {
  const cw = 1024, ch = 256, cols = 2, rows = Math.max(1, Math.ceil(photos.length / cols));
  const c = document.createElement('canvas');
  c.width = cw * cols; c.height = ch * rows;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  const uvs = photos.map((p, i) => {
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    fitFont(g, p.title, 600, 64, cw - 96);
    g.globalAlpha = 1;
    g.fillText(p.title, x + cw / 2, y + 96);
    if (p.sub) {
      fitFont(g, p.sub, 400, 44, cw - 96);
      g.globalAlpha = 0.85;
      g.fillText(p.sub, x + cw / 2, y + 166);
      g.globalAlpha = 1;
    }
    return [x / c.width, 1 - (y + ch) / c.height, (x + cw) / c.width, 1 - y / c.height];
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return { tex, uvs };
}

// The title wall at the entrance: name, exhibition title, one line under it.
export function titleWallTexture(site, aniso) {
  const c = document.createElement('canvas');
  c.width = 2048; c.height = 768;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  const name = (site.name || '').toUpperCase();
  let size = 125;
  g.font = `600 ${size}px ${FONT}`;
  while (size > 40) {
    g.font = `600 ${size}px ${FONT}`;
    const w = [...name].reduce((a, ch) => a + g.measureText(ch).width, 0) + 30 * (name.length - 1);
    if (w < 1900) break;
    size -= 5;
  }
  const title = (site.title || '').trim();
  // without an exhibition title the name and the line under it close up around the middle of the wall
  spaced(g, name, 1024, title ? 280 : 355, size * 0.24);
  if (title) {
    fitFont(g, title, 400, 75, 1900);
    g.fillText(title, 1024, 430);
  }
  const line = [site.subtitle, site.instagram ? `Instagram ${site.instagram}` : ''].filter(Boolean).join('  ·  ');
  fitFont(g, line, 400, 42, 1900);
  g.globalAlpha = 0.6;
  g.fillText(line, 1024, title ? 560 : 470);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}
