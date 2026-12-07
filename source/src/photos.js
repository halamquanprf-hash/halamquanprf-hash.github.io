import * as THREE from 'three';

// Photos are drawn without any lighting, so they show at their true tones. White in the
// file sits a touch under the mat (0xe4 = 228), as a print's paper does in a frame.
const GAIN = 0.776;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

// Black-and-white photos live on the GPU as one channel (a quarter of the memory of colour)
// and are decoded from sRGB here, so there is nothing that could tint them.
const FRAG_GREY = /* glsl */ `
uniform sampler2D map;
uniform float gain;
varying vec2 vUv;
void main() {
  float s = texture2D(map, vUv).r;
  float l = s <= 0.04045 ? s / 12.92 : pow((s + 0.055) / 1.055, 2.4);
  gl_FragColor = vec4(vec3(l * gain), 1.0);
  #include <colorspace_fragment>
}`;

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => (img.decode ? img.decode().catch(() => {}).then(() => resolve(img)) : resolve(img));
    img.onerror = () => reject(new Error('Could not load ' + url));
    img.src = url;
  });
}

function makeTexture(img, grey, aniso) {
  const t = new THREE.Texture(img);
  if (grey) {
    t.format = THREE.RedFormat;
    t.internalFormat = 'R8';
    t.colorSpace = THREE.NoColorSpace;
  } else {
    t.colorSpace = THREE.SRGBColorSpace;
  }
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

export function photoMaterial(grey) {
  if (grey) {
    return new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, gain: { value: GAIN } },
      vertexShader: VERT,
      fragmentShader: FRAG_GREY,
    });
  }
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(0xe4e4e4) });
}

function setMap(mat, tex) {
  if (mat.isShaderMaterial) mat.uniforms.map.value = tex;
  else { mat.map = tex; mat.needsUpdate = true; }
}

// Far photos use the 1024 px copy; the few nearest the visitor swap to 2048 px.
export class PhotoSet {
  constructor(renderer, base) {
    this.renderer = renderer;
    this.base = base;
    this.aniso = renderer.capabilities.getMaxAnisotropy();
    this.items = [];
    this.busy = false;
    this.maxBig = 6;
  }

  add(photo, mesh, centre) {
    this.items.push({ photo, mesh, centre, small: null, big: null, wantBig: false });
  }

  async loadSmall(onEach) {
    const queue = [...this.items];
    const worker = async () => {
      while (queue.length) {
        const it = queue.shift();
        try {
          const img = await loadImage(this.base + it.photo.src1024);
          it.small = makeTexture(img, it.photo.grey, this.aniso);
          setMap(it.mesh.material, it.small);
          this.renderer.initTexture(it.small);
        } catch (e) {
          console.warn(e);
        }
        onEach();
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  }

  // Call often; does at most one download at a time.
  update(camPos, onChange) {
    const d = (it) => it.centre.distanceTo(camPos);
    const sorted = [...this.items].sort((a, b) => d(a) - d(b));
    sorted.forEach((it, i) => { it.wantBig = i < this.maxBig && d(it) < 6.5; });
    for (const it of sorted) {
      if (it.big && !it.wantBig && d(it) > 10) {
        if (it.small) setMap(it.mesh.material, it.small);
        it.big.dispose();
        it.big = null;
        onChange();
      }
    }
    if (this.busy) return;
    const next = sorted.find((it) => it.wantBig && !it.big && it.photo.src2048 !== it.photo.src1024);
    if (!next) return;
    this.busy = true;
    loadImage(this.base + next.photo.src2048)
      .then((img) => {
        const tex = makeTexture(img, next.photo.grey, this.aniso);
        this.renderer.initTexture(tex);
        next.big = tex;
        setMap(next.mesh.material, tex);
        onChange();
      })
      .catch((e) => console.warn(e))
      .finally(() => { this.busy = false; });
  }
}
