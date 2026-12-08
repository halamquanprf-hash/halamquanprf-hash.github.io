import * as THREE from 'three';
import { floorReflector } from './reflector.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeShader } from './light.js';
import { labelAtlas, titleWallTexture } from './text.js';
import { photoMaterial } from './photos.js';

export const OVERLAY_LAYER = 1; // drawn by the visitor's camera, skipped by the floor reflection

function quad(c) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([...c[0], ...c[1], ...c[2], ...c[3]], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo;
}

// Bake lighting into vertex colours, in world space.
function colorize(geo, shade, albedo) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const out = [0, 0, 0];
  for (let i = 0; i < pos.count; i++) {
    shade(pos.getX(i), pos.getY(i), pos.getZ(i), nor.getX(i), nor.getY(i), nor.getZ(i), albedo, out);
    col[i * 3] = out[0]; col[i * 3 + 1] = out[1]; col[i * 3 + 2] = out[2];
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

// Satin black metal: the room light, plus a soft sheen along the side that faces up and into the room.
function colorizeMetal(geo, shade, albedo, sheen, k) {
  colorize(geo, shade, albedo);
  const nor = geo.attributes.normal, col = geo.attributes.color;
  for (let i = 0; i < nor.count; i++) {
    const d = Math.max(0, nor.getX(i) * sheen.x + nor.getY(i) * sheen.y + nor.getZ(i) * sheen.z);
    const s = k * d ** 6;
    col.setXYZ(i, col.getX(i) + s, col.getY(i) + s, col.getZ(i) + s);
  }
  return geo;
}

function placed(geo, matrix) {
  geo.applyMatrix4(matrix);
  return geo;
}

function strip(geo) {
  // keep only what the merged meshes use, so mergeGeometries sees matching attributes
  for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'color', 'uv'].includes(name)) geo.deleteAttribute(name);
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
  return geo.index ? geo.toNonIndexed() : geo;
}

export function buildRoom({ g, site, renderer, scene, roomTextures, photoSet }) {
  const shade = makeShader(g.lighting);
  const alb = g.lighting.albedo;
  const aniso = renderer.capabilities.getMaxAnisotropy();
  const { w: W, h: H, l: L } = g.room;

  // Walls and floor: one quad each, lighting already painted into the texture.
  for (const s of g.surfaces) {
    const tex = roomTextures[s.tex];
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(quad(s.corners), mat);
    if (s.kind === 'floor') {
      mat.transparent = true;
      mat.opacity = 0.86;
      mat.depthWrite = false;
      mesh.position.y = 0.002;
      mesh.layers.set(OVERLAY_LAYER);
    }
    scene.add(mesh);
  }

  const ceilColor = new THREE.Color().setRGB(...g.ceiling.color, THREE.LinearSRGBColorSpace);
  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(W, L), new THREE.MeshBasicMaterial({ color: ceilColor }));
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, H, -L / 2);
  scene.add(ceiling);

  // Polished concrete: a soft, dim reflection under a mostly opaque floor.
  const reflector = floorReflector(new THREE.PlaneGeometry(W, L), new THREE.Color(0x7a7a7a));
  reflector.rotation.x = -Math.PI / 2;
  reflector.position.set(0, 0, -L / 2);
  scene.add(reflector);

  const props = [], mats = [], lenses = [], labels = [];
  const labelSpots = {};
  const atlas = labelAtlas(g.photos, aniso);
  const o = new THREE.Object3D();

  g.photos.forEach((p, idx) => {
    o.position.set(...p.pos);
    o.rotation.set(0, Math.atan2(p.normal[0], p.normal[2]), 0);
    o.updateMatrixWorld(true);
    const m = o.matrixWorld;
    const [pw, ph] = p.size;
    const depth = 0.04, fw = p.frame;
    const ow = pw + 2 * p.mat, oh = ph + 2 * p.mat;

    mats.push(colorize(placed(new THREE.BoxGeometry(ow, oh, depth, 8, 16, 1).translate(0, 0, depth / 2 + 0.004), m), shade, alb.mat));
    // White frame. The bars are cut into short pieces so the lamp's fall-off shows along them.
    const segs = (len) => Math.max(4, Math.ceil(len / 0.1));
    const fd = depth + 0.008, fz = depth / 2 + 0.006;
    const bars = [
      new THREE.BoxGeometry(ow + 2 * fw, fw, fd, segs(ow + 2 * fw), 1, 1).translate(0, oh / 2 + fw / 2, fz),
      new THREE.BoxGeometry(ow + 2 * fw, fw, fd, segs(ow + 2 * fw), 1, 1).translate(0, -oh / 2 - fw / 2, fz),
      new THREE.BoxGeometry(fw, oh, fd, 1, segs(oh), 1).translate(-ow / 2 - fw / 2, 0, fz),
      new THREE.BoxGeometry(fw, oh, fd, 1, segs(oh), 1).translate(ow / 2 + fw / 2, 0, fz),
    ];
    for (const b of bars) props.push(colorize(placed(b, m), shade, alb.pictureFrame || alb.frame));

    const photo = new THREE.Mesh(placed(new THREE.PlaneGeometry(pw, ph).translate(0, 0, depth + 0.0055), m), photoMaterial(p.grey));
    photo.name = p.id;
    scene.add(photo);
    const centre = new THREE.Vector3(...p.pos).add(new THREE.Vector3(...p.normal).multiplyScalar(0.05));
    photoSet.add(p, photo, centre);

    const lw = p.hero ? 1.0 : 0.7;
    const ly = -oh / 2 - fw - (p.hero ? 0.2 : 0.14);
    const label = new THREE.PlaneGeometry(lw, lw / 4).translate(0, ly, 0.004);
    labelSpots[p.id] = { centre: new THREE.Vector3(0, ly, 0.004).applyMatrix4(m), h: lw / 4 };
    const [u0, v0, u1, v1] = atlas.uvs[idx];
    const uv = label.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    labels.push(placed(label, m));
  });

  // Picture lamps: wall plate, arm, hood and the glowing strip under the hood. The lamp's own
  // light never falls on its outside, so these are coloured by the room light alone.
  const shadeFitting = makeShader({ ...g.lighting, lamps: [] });
  const lampAlb = alb.lamp || alb.can;
  const up = new THREE.Vector3(0, 1, 0);
  for (const lamp of g.lighting.lamps || []) {
    const n = new THREE.Vector3(...lamp.n), al = new THREE.Vector3(...lamp.along);
    // local frame: x along the lamp, y up, z out of the wall; origin at the hood centre
    const m = new THREE.Matrix4().makeBasis(al, up, n).setPosition(...lamp.c);
    const R = 0.027, len = lamp.len, off = lamp.off;
    const sheen = up.clone().multiplyScalar(0.6).addScaledVector(n, 0.8).normalize();
    const metal = (geo) => props.push(colorizeMetal(placed(geo, m), shadeFitting, lampAlb, sheen, 0.05));
    metal(new THREE.CylinderGeometry(R, R, len, 28, 1, false).rotateZ(Math.PI / 2));
    const arms = len >= 1.0 ? [-0.3 * len, 0.3 * len] : [0];
    for (const x of arms) {
      const root = new THREE.Vector3(x, 0.13, -off + 0.012), tip = new THREE.Vector3(x, 0.012, -0.018);
      const dir = tip.clone().sub(root), armLen = dir.length();
      const arm = new THREE.CylinderGeometry(0.0065, 0.0065, armLen, 10, 1, true);
      arm.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, dir.normalize()));
      arm.translate(...root.clone().add(tip).multiplyScalar(0.5).toArray());
      metal(arm);
      metal(new THREE.BoxGeometry(0.055, 0.1, 0.012).translate(x, 0.13, -off + 0.006));
      metal(new THREE.SphereGeometry(0.011, 12, 8).translate(x, 0.012, -0.018));
    }
    // the strip of light faces down and a little towards the print
    const strip = new THREE.PlaneGeometry(len - 0.012, 0.02).rotateX(Math.PI / 2 + 0.2);
    strip.translate(0, -(R + 0.0008) * Math.cos(0.2), -(R + 0.0008) * Math.sin(0.2));
    lenses.push(placed(strip, m));
  }

  // Ceiling spots (title wall, bench) on short stems.
  for (const l of g.lighting.lights) {
    if (!l.fixture) continue;
    o.position.set(...l.p);
    o.rotation.set(0, 0, 0);
    o.lookAt(new THREE.Vector3(...l.t));
    o.updateMatrixWorld(true);
    const m = o.matrixWorld;
    props.push(colorize(placed(new THREE.CylinderGeometry(0.045, 0.055, 0.19, 20, 1, true).rotateX(Math.PI / 2), m), shade, alb.can));
    props.push(colorize(placed(new THREE.CircleGeometry(0.045, 20).rotateY(Math.PI).translate(0, 0, -0.095), m), shade, alb.can));
    lenses.push(placed(new THREE.CircleGeometry(0.04, 20).translate(0, 0, 0.03), m));
    const stemLen = H - 0.02 - l.p[1];
    props.push(colorize(new THREE.CylinderGeometry(0.008, 0.008, stemLen, 8).translate(l.p[0], l.p[1] + stemLen / 2, l.p[2]), shade, alb.frame));
    props.push(colorize(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 20).translate(l.p[0], H - 0.01, l.p[2]), shade, alb.frame));
  }

  // Bench.
  const b = g.bench;
  props.push(colorize(new THREE.BoxGeometry(b.size[0], 0.07, b.size[2]).translate(b.pos[0], b.size[1], b.pos[2]), shade, alb.wood));
  for (const sx of [-0.85, 0.85]) {
    props.push(colorize(new THREE.BoxGeometry(0.07, b.size[1] - 0.03, b.size[2] - 0.05).translate(b.pos[0] + sx, (b.size[1] - 0.03) / 2, b.pos[2]), shade, alb.frame));
  }

  const vc = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
  scene.add(new THREE.Mesh(mergeGeometries(props.map(strip)), vc));
  scene.add(new THREE.Mesh(mergeGeometries(mats.map(strip)), new THREE.MeshBasicMaterial({ vertexColors: true })));
  scene.add(new THREE.Mesh(mergeGeometries(lenses.map(strip)), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff1e2) })));
  const labelMesh = new THREE.Mesh(mergeGeometries(labels.map(strip)), new THREE.MeshBasicMaterial({
    map: atlas.tex, transparent: true, depthWrite: false, color: new THREE.Color(0xa3a3a3),
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  scene.add(labelMesh);

  // Title wall at the entrance.
  const t = g.titleWall;
  const title = new THREE.Mesh(new THREE.PlaneGeometry(t.size[0], t.size[1]), new THREE.MeshBasicMaterial({
    map: titleWallTexture(site, aniso), transparent: true, depthWrite: false, color: new THREE.Color(0xcfcfcf),
  }));
  title.position.set(...t.pos);
  title.rotation.y = Math.PI;
  scene.add(title);

  return { reflector, labelSpots };
}
