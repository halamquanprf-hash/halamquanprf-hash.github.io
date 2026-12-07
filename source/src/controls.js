// Walking with four arrows: up walks forward, down steps back, left and right turn.
// The same four directions come from the keyboard or the on-screen buttons.

const KEYMAP = {
  ArrowUp: 'f', KeyW: 'f', ArrowDown: 'b', KeyS: 'b', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r',
};
const SPEED = 1.6;      // metres per second, an unhurried gallery walk
const TURN = 1.25;      // radians per second, about 72 degrees
const EYE = 1.6;
const approach = (v, t, step) => (v < t ? Math.min(t, v + step) : Math.max(t, v - step));

export class Controls {
  constructor(camera, g) {
    this.cam = camera;
    this.room = g.room;
    this.bench = g.bench;
    this.x = g.start.pos[0];
    this.z = g.start.pos[2];
    this.yaw = g.start.yaw;
    this.v = 0;
    this.w = 0;
    this.held = { f: 0, b: 0, l: 0, r: 0 };
    this.enabled = false;
    this.onFirstMove = null;
    this.apply();
  }

  press(dir, on) {
    this.held[dir] = on ? 1 : 0;
    if (on && this.enabled && this.onFirstMove) { const f = this.onFirstMove; this.onFirstMove = null; f(); }
  }

  release() { this.held = { f: 0, b: 0, l: 0, r: 0 }; }

  bindKeys(target) {
    target.addEventListener('keydown', (e) => {
      const d = KEYMAP[e.code];
      if (!d || e.metaKey || e.ctrlKey || e.altKey || !this.enabled) return;
      if (e.target && e.target.closest && e.target.closest('input, textarea, select')) return;
      e.preventDefault();
      this.press(d, true);
    });
    target.addEventListener('keyup', (e) => { const d = KEYMAP[e.code]; if (d) this.press(d, false); });
    window.addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.release(); });
  }

  bindButtons(root) {
    for (const btn of root.querySelectorAll('[data-dir]')) {
      const d = btn.dataset.dir;
      const down = (e) => { e.preventDefault(); btn.setPointerCapture?.(e.pointerId); btn.classList.add('down'); this.press(d, true); };
      const up = () => { btn.classList.remove('down'); this.press(d, false); };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('lostpointercapture', up);
      btn.addEventListener('contextmenu', (e) => e.preventDefault());
      btn.addEventListener('keydown', (e) => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); btn.classList.add('down'); this.press(d, true); } });
      btn.addEventListener('keyup', (e) => { if (e.code === 'Space' || e.code === 'Enter') up(); });
    }
  }

  update(dt) {
    const k = this.enabled ? this.held : { f: 0, b: 0, l: 0, r: 0 };
    const vt = (k.f - k.b) * SPEED, wt = (k.l - k.r) * TURN;
    this.v = approach(this.v, vt, (vt === 0 ? 6 : 4) * dt);
    this.w = approach(this.w, wt, (wt === 0 ? 9 : 6) * dt);
    if (this.v === 0 && this.w === 0) return false;
    this.yaw += this.w * dt;
    const nx = this.x - Math.sin(this.yaw) * this.v * dt;
    const nz = this.z - Math.cos(this.yaw) * this.v * dt;
    [this.x, this.z] = this.collide(nx, nz);
    this.apply();
    return true;
  }

  collide(x, z) {
    const m = 0.45, W = this.room.w, L = this.room.l;
    const clampX = (v) => Math.min(W / 2 - m, Math.max(-W / 2 + m, v));
    x = clampX(x);
    z = Math.min(-m, Math.max(-L + m, z));
    const b = this.bench, hw = b.size[0] / 2 + 0.3, hd = b.size[2] / 2 + 0.3;
    if (Math.abs(x - b.pos[0]) < hw && Math.abs(z - b.pos[2]) < hd) {
      const px = this.x - b.pos[0], pz = this.z - b.pos[2];
      const ax = x - this.x, az = z - this.z;
      if (Math.abs(pz) >= hd - 1e-6) {
        // Walking into the long side of the bench: stop at it and step sideways toward the nearer end,
        // so holding forward carries the visitor around the bench instead of leaving them stuck.
        const side = Math.abs(px) > 0.05 ? Math.sign(px) : Math.sign(ax) || 1;
        z = b.pos[2] + Math.sign(pz || 1) * hd;
        x = clampX(this.x + ax + side * Math.abs(az));
      } else {
        x = b.pos[0] + Math.sign(px || 1) * hw;
      }
    }
    return [x, z];
  }

  apply() {
    this.cam.position.set(this.x, EYE, this.z);
    this.cam.rotation.set(0, this.yaw, 0, 'YXZ');
  }
}
