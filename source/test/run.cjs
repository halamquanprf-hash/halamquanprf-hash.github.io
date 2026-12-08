// Drives the built site in headless Chromium and saves screenshots.
// Usage: node test/run.cjs [desktop|phone|fallback|views ...]   (default: all)
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium, devices } = require('/opt/node-tools/node_modules/playwright');

const root = path.resolve(__dirname, '..', 'dist');
const out = path.resolve(__dirname, 'out');
fs.mkdirSync(out, { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json', '.txt': 'text/plain', '.mp3': 'audio/mpeg' };
const srv = http.createServer((req, res) => {
  let u = decodeURIComponent(req.url.split('?')[0]);
  if (u.endsWith('/')) u += 'index.html';
  const p = path.join(root, u);
  if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
  fs.readFile(p, (e, d) => {
    if (e) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'application/octet-stream' });
    res.end(d);
  });
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function open(browser, ctxOpts, label, init) {
  const ctx = await browser.newContext(ctxOpts);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const log = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => log.push('[pageerror] ' + e.message));
  page.on('requestfailed', (r) => log.push('[requestfailed] ' + r.url()));
  page.on('response', (r) => { if (r.status() >= 400) log.push(`[${r.status()}] ${r.url()}`); });
  return { ctx, page, log, label };
}

async function ready(page) {
  const t0 = Date.now();
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await page.waitForFunction('window.__galleryReady === true', null, { timeout: 300000 });
  return ((Date.now() - t0) / 1000).toFixed(1);
}

async function settle(page, ms = 600) {
  await page.evaluate(() => window.__gallery.render());
  await wait(ms);
}

async function teleport(page, x, z, yaw) {
  await page.evaluate(([x, z, yaw]) => {
    const c = window.__gallery.controls;
    c.x = x; c.z = z; c.yaw = yaw; c.apply(); window.__gallery.render();
  }, [x, z, yaw]);
}

async function desktop(browser) {
  const s = await open(browser, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, 'desktop');
  const { page } = s;
  console.log('desktop ready in', await ready(page), 's');
  await page.screenshot({ path: path.join(out, 'd1-start.png') });
  await page.keyboard.press('Enter');
  await wait(1200);
  await page.screenshot({ path: path.join(out, 'd2-entered.png') });
  const musicState = () => page.evaluate(() => {
    const m = window.__gallery.music, b = document.querySelector('#music');
    return m.audio ? { playing: !m.audio.paused, volume: +m.audio.volume.toFixed(2), button: !b.hidden, pressed: b.getAttribute('aria-pressed') } : { none: true };
  });
  const m0 = await musicState();
  console.log('music after Enter', JSON.stringify(m0));
  if (!m0.none) await checkMusic();

  async function checkMusic() {
    await wait(4000);
    console.log('music after fade-in', JSON.stringify(await musicState()));
    await page.keyboard.press('KeyM');
    await wait(900);
    console.log('music after M', JSON.stringify(await musicState()));
    await page.click('#music');
    await wait(600);
    console.log('music after button', JSON.stringify(await musicState()));
  }
  await page.keyboard.down('ArrowUp');
  await wait(2500);
  await page.keyboard.up('ArrowUp');
  await page.keyboard.down('ArrowLeft');
  await wait(700);
  await page.keyboard.up('ArrowLeft');
  await wait(800);
  const pos = await page.evaluate(() => { const c = window.__gallery.controls; return { x: +c.x.toFixed(2), z: +c.z.toFixed(2), yaw: +c.yaw.toFixed(2) }; });
  console.log('after walking', JSON.stringify(pos));
  await page.screenshot({ path: path.join(out, 'd3-walked.png') });
  const hint = await page.evaluate(() => ({ hint: !document.querySelector('#hint').hidden, gone: document.querySelector('#hint').classList.contains('gone') }));
  console.log('hint', JSON.stringify(hint));
  // walk into the wall to check collision
  await teleport(page, 0, -6, Math.PI / 2);
  await page.keyboard.down('ArrowUp');
  await wait(4000);
  await page.keyboard.up('ArrowUp');
  await wait(600);
  console.log('wall stop', JSON.stringify(await page.evaluate(() => { const c = window.__gallery.controls; return { x: +c.x.toFixed(2), z: +c.z.toFixed(2) }; })));
  // walk straight at the bench: the visitor should step around it and carry on
  const bz = JSON.parse(fs.readFileSync(path.join(root, 'gallery.json'), 'utf8')).bench.pos[2];
  // stepped at a fixed 60 frames a second, so a slow software renderer cannot make it look stuck
  for (const x0 of [0, -0.4]) {
    const r = await page.evaluate(([x0, bz]) => {
      const c = window.__gallery.controls;
      c.x = x0; c.z = bz + 2.2; c.yaw = 0; c.v = 0; c.w = 0; c.apply();
      c.held = { f: 1, b: 0, l: 0, r: 0 };
      for (let i = 0; i < 400; i++) c.update(1 / 60);
      c.release();
      for (let i = 0; i < 120; i++) c.update(1 / 60);
      window.__gallery.render();
      return { x: +c.x.toFixed(2), z: +c.z.toFixed(2) };
    }, [x0, bz]);
    console.log(`bench from x=${x0}`, JSON.stringify(r), r.z < bz - 0.6 ? 'PASSED the bench' : 'STUCK at the bench');
  }
  console.log(s.log.join('\n') || 'no console errors');
  await s.ctx.close();
}

async function views(browser) {
  const s = await open(browser, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, 'views');
  const { page } = s;
  await ready(page);
  await page.evaluate(() => window.__gallery.go());
  const g = JSON.parse(fs.readFileSync(path.join(root, 'gallery.json'), 'utf8'));
  const L = g.room.l;
  const p1 = g.photos.find((p) => p.wall === 'left');
  const hero = g.photos.find((p) => p.hero);
  const right = g.photos.filter((p) => p.wall === 'right');
  const shots = [
    ['v1-left-photo', 0.6, p1.pos[2], Math.PI / 2],
    ['v2-left-angle', 1.2, p1.pos[2] - 2.2, Math.PI / 2 + 0.55],
    ['v3-hero', 0, hero.pos[2] + 4.2, 0],
    ['v4-hero-close', 0, hero.pos[2] + 2.0, 0],
    ['v5-right', -0.8, right[0].pos[2], -Math.PI / 2],
    ['v6-back-title', 0, -9, Math.PI],
    ['v7-bench', -2.6, g.bench.pos[2] + 3.2, -0.62],
    ['v8-long', 2.5, -2.2, 0.32],
  ];
  const tall = g.photos.find((p) => !p.hero && p.wall === 'left' && p.size[1] > p.size[0]);
  const wide = g.photos.filter((p) => !p.hero && p.wall === 'right').sort((a, b) => b.size[0] / b.size[1] - a.size[0] / a.size[1])[0];
  if (tall) shots.push(['v9-tall-close', -1.7, tall.pos[2], Math.PI / 2]);
  if (wide) shots.push(['v10-wide-close', 1.7, wide.pos[2], -Math.PI / 2]);
  shots.push(['v11-mid', 0, (g.bench.pos[2] - 6), 0.0]);
  for (const [name, x, z, yaw] of shots) {
    await teleport(page, x, z, yaw);
    await wait(2600);
    await settle(page, 500);
    await page.screenshot({ path: path.join(out, name + '.png') });
    console.log('shot', name);
  }
  const info = await page.evaluate(() => {
    const r = window.__gallery.renderer.info;
    return { calls: r.render.calls, tris: r.render.triangles, tex: r.memory.textures, geo: r.memory.geometries };
  });
  console.log('renderer', JSON.stringify(info));
  console.log(s.log.join('\n') || 'no console errors');
  await s.ctx.close();
}

async function title(browser) {
  const s = await open(browser, { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, 'title');
  const { page } = s;
  await ready(page);
  await page.evaluate(() => window.__gallery.go());
  await teleport(page, 0, -7, Math.PI);
  await wait(2500);
  await settle(page, 500);
  await page.screenshot({ path: path.join(out, 't1-title-wall.png') });
  console.log(s.log.join('\n') || 'no console errors');
  await s.ctx.close();
}

async function phone(browser) {
  const s = await open(browser, { ...devices['iPhone 13'] }, 'phone');
  const { page } = s;
  console.log('phone ready in', await ready(page), 's');
  await page.screenshot({ path: path.join(out, 'p1-start.png') });
  await page.tap('#enter');
  await wait(1200);
  await page.screenshot({ path: path.join(out, 'p2-entered.png') });
  const b = await page.locator('[data-dir=f]').boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await wait(2000);
  await page.mouse.up();
  const r = await page.locator('[data-dir=r]').boundingBox();
  await page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await page.mouse.down();
  await wait(900);
  await page.mouse.up();
  await wait(2200);
  console.log('phone after pad', JSON.stringify(await page.evaluate(() => { const c = window.__gallery.controls; return { x: +c.x.toFixed(2), z: +c.z.toFixed(2), yaw: +c.yaw.toFixed(2) }; })));
  await page.screenshot({ path: path.join(out, 'p3-walked.png') });
  const g = JSON.parse(fs.readFileSync(path.join(root, 'gallery.json'), 'utf8'));
  const p1 = g.photos.find((p) => p.wall === 'left');
  await teleport(page, 0.2, p1.pos[2], Math.PI / 2);
  await wait(2600);
  await settle(page, 500);
  await page.screenshot({ path: path.join(out, 'p4-photo.png') });
  console.log(s.log.join('\n') || 'no console errors');
  await s.ctx.close();
}

async function fallback(browser) {
  const kill = () => {
    const orig = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : orig.call(this, t, ...a); };
  };
  const s = await open(browser, { viewport: { width: 1280, height: 800 } }, 'fallback', kill);
  const { page } = s;
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await wait(2500);
  await page.screenshot({ path: path.join(out, 'f1-fallback.png'), fullPage: false });
  const n = await page.evaluate(() => document.querySelectorAll('#fallback-list figure').length);
  console.log('fallback figures', n);
  console.log(s.log.join('\n') || 'no console errors');
  await s.ctx.close();
}

async function share(browser) {
  const s = await open(browser, { viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 }, 'share');
  const { page } = s;
  await ready(page);
  await page.evaluate(() => window.__gallery.go());
  await page.addStyleTag({ content: '#mark,#hint,#caption,#pad,#pad-hint{display:none!important}' });
  const gj = JSON.parse(fs.readFileSync(path.join(root, 'gallery.json'), 'utf8'));
  const firstZ = Math.max(...gj.photos.filter((p) => !p.hero).map((p) => p.pos[2]));
  await teleport(page, 0, firstZ + 3.5, 0);
  await wait(3000);
  await settle(page, 600);
  await page.screenshot({ path: path.join(root, 'share.jpg'), type: 'jpeg', quality: 86 });
  console.log('share.jpg written');
  console.log(s.log.join('\n') || 'no console errors');
  await s.ctx.close();
}

srv.listen(0, '127.0.0.1', async () => {
  const which = process.argv.slice(2);
  const run = which.length ? which : ['desktop', 'views', 'phone', 'fallback'];
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-proxy-server'] });
  try {
    for (const k of run) await ({ desktop, views, phone, fallback, share, title })[k](browser);
  } catch (e) {
    console.log('FAILED', e.message);
  }
  await browser.close();
  srv.close();
});
