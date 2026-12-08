import * as THREE from 'three';
import { buildRoom, OVERLAY_LAYER } from './build.js';
import { PhotoSet, loadImage } from './photos.js';
import { waitForFonts } from './text.js';
import { Controls } from './controls.js';
import { setupMusic } from './music.js';

const $ = (s) => document.querySelector(s);
const site = window.SITE || {};
const touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

function verticalFov(aspect) {
  const h = (75 * Math.PI) / 180;
  const v = (2 * Math.atan(Math.tan(h / 2) / aspect) * 180) / Math.PI;
  return Math.min(75, Math.max(50, v));
}

function webgl2() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch (e) { return false; }
}

async function showFallback(reason) {
  const box = $('#fallback');
  const list = $('#fallback-list');
  $('#enter').hidden = true;
  $('#keys').hidden = true;
  $('#loadbar').hidden = true;
  $('#status').hidden = true;
  box.hidden = false;
  if (reason) console.warn(reason);
  try {
    const g = await fetch('gallery.json').then((r) => r.json());
    const ordered = [...g.photos.filter((p) => p.hero), ...g.photos.filter((p) => !p.hero)];
    for (const p of ordered) {
      const fig = document.createElement('figure');
      const img = document.createElement('img');
      img.src = 'assets/photos/' + p.src1024;
      img.alt = p.title;
      img.loading = 'lazy';
      const cap = document.createElement('figcaption');
      cap.textContent = p.sub ? `${p.title}, ${p.sub}` : p.title;
      fig.append(img, cap);
      list.append(fig);
    }
  } catch (e) { /* nothing more to show */ }
}

async function main() {
  const stage = $('#stage'), enter = $('#enter'), bar = $('#progress'), status = $('#status');
  if (!webgl2()) return showFallback('no WebGL2');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    return showFallback(e);
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  stage.appendChild(renderer.domElement);
  const aniso = renderer.capabilities.getMaxAnisotropy();

  const g = await fetch('gallery.json').then((r) => r.json());
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050505);
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 80);
  camera.layers.enable(OVERLAY_LAYER);
  const controls = new Controls(camera, g);

  let done = 0;
  const total = g.surfaces.length + g.photos.length;
  const tick = () => {
    done++;
    bar.style.width = ((100 * done) / total).toFixed(1) + '%';
    status.textContent = `Loading the room, ${Math.round((100 * done) / total)}%`;
  };

  const fontsReady = waitForFonts([...g.photos.map((p) => `${p.title} ${p.sub}`), site.name || '', site.title || '']);
  const roomTextures = {};
  await Promise.all(g.surfaces.map(async (s) => {
    const t = new THREE.Texture(await loadImage(s.tex));
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = aniso;
    t.needsUpdate = true;
    roomTextures[s.tex] = t;
    tick();
  }));
  await fontsReady;

  const photoSet = new PhotoSet(renderer, 'assets/photos/');
  const { reflector, labelSpots } = buildRoom({ g, site, renderer, scene, roomTextures, photoSet });

  let dirty = true;
  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = verticalFov(camera.aspect);
    camera.updateProjectionMatrix();
    const pr = renderer.getPixelRatio();
    reflector.resize(Math.max(256, Math.round((w * pr) / 2)), Math.max(256, Math.round((h * pr) / 2)));
    dirty = true;
  };
  resize();
  window.addEventListener('resize', resize);

  // The title of the photo the visitor faces, in plain text at the bottom of the screen.
  const caption = $('#caption'), capTitle = $('#cap-title'), capSub = $('#cap-sub');
  let shown = null;
  const facing = () => {
    if (!controls.enabled) return null;
    const fx = -Math.sin(controls.yaw), fz = -Math.cos(controls.yaw);
    let best = null, bestScore = Infinity;
    for (const p of g.photos) {
      const dx = p.pos[0] - controls.x, dz = p.pos[2] - controls.z;
      const d = Math.hypot(dx, dz);
      if (d > (p.hero ? 11 : 7) || p.normal[0] * dx + p.normal[2] * dz > 0) continue;
      const c = (dx * fx + dz * fz) / d;
      if (c < 0.955) continue;
      const score = d * (2 - c);
      if (score < bestScore) { bestScore = score; best = p; }
    }
    return best;
  };
  // Leave the caption out once the label on the wall is big enough to read, or would sit behind it.
  const v = new THREE.Vector3();
  const labelReadable = (p) => {
    const s = labelSpots[p.id];
    const dist = camera.position.distanceTo(s.centre);
    const pxPerM = window.innerHeight / (2 * dist * Math.tan((camera.fov * Math.PI) / 360));
    if (s.h * 0.18 * pxPerM >= 10) return true;
    v.copy(s.centre).project(camera);
    const y = ((1 - v.y) / 2) * window.innerHeight, half = (s.h / 2) * pxPerM;
    const r = caption.getBoundingClientRect();
    return y + half > r.top - 12 && y - half < r.bottom + 12;
  };
  const updateCaption = () => {
    let p = facing();
    if (p && labelReadable(p)) p = null;
    if (p === shown) return;
    shown = p;
    if (!p) { caption.classList.remove('on'); return; }
    capTitle.textContent = p.title;
    capSub.textContent = p.sub || '';
    caption.classList.add('on');
    $('#hint').classList.add('gone');
    $('#pad-hint').classList.add('gone');
  };

  let last = performance.now(), lastLod = 0;
  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (controls.update(dt)) dirty = true;
    if (now - lastLod > 250) { lastLod = now; photoSet.update(camera.position, () => { dirty = true; }); }
    if (dirty) { updateCaption(); renderer.render(scene, camera); dirty = false; }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  await photoSet.loadSmall(() => { tick(); dirty = true; });
  status.textContent = 'Ready';
  document.body.classList.add('loaded');
  enter.disabled = false;
  enter.textContent = 'Enter the gallery';
  window.__galleryReady = true;

  const music = setupMusic(site.music, $('#music'));
  const go = () => {
    if (document.body.classList.contains('walking')) return;
    document.body.classList.add('walking');
    music.start();
    $('#start').setAttribute('aria-hidden', 'true');
    controls.enabled = true;
    if (touch) {
      document.body.classList.add('touch');
      $('#pad').hidden = false;
      $('#pad-hint').hidden = false;
    } else {
      $('#hint').hidden = false;
    }
    controls.onFirstMove = () => setTimeout(() => {
      $('#hint').classList.add('gone');
      $('#pad-hint').classList.add('gone');
    }, 1500);
    renderer.domElement.focus?.();
    updateCaption();
  };
  enter.addEventListener('click', go);
  window.addEventListener('keydown', (e) => {
    if (!document.body.classList.contains('walking') && (e.code === 'ArrowUp' || e.code === 'Enter') && !enter.disabled) {
      e.preventDefault();
      go();
    } else if (document.body.classList.contains('walking') && e.code === 'KeyM' && !e.repeat && !e.metaKey && !e.ctrlKey && !e.altKey) {
      music.toggle();
    }
  });
  controls.bindKeys(window);
  controls.bindButtons($('#pad'));
  window.__gallery = { controls, camera, renderer, scene, go, music, render: () => { dirty = true; } };
}

main().catch((e) => {
  console.error(e);
  const s = document.querySelector('#status');
  if (s) s.textContent = 'The room could not load. Please reload the page.';
});
