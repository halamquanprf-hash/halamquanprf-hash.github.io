// Quiet background music. Browsers only allow sound after the visitor clicks, taps or presses a key,
// so it starts when they enter and fades in. The button in the corner stops and restarts it, the M key
// does the same, and the choice is remembered on this device. The file itself is mastered quiet,
// because iPhones ignore volume set by a web page.

const KEY = 'gallery-music';
const FADE_IN = 4000;

function remembered() {
  try { return localStorage.getItem(KEY); } catch (e) { return null; }
}
function remember(v) {
  try { localStorage.setItem(KEY, v); } catch (e) { /* private browsing: not remembered */ }
}

export function setupMusic(src, button) {
  if (!src || !button) return { start() {}, toggle() {} };
  const audio = new Audio();
  audio.preload = 'none';
  audio.loop = true;
  audio.src = src;
  const probe = new Audio();
  probe.volume = 0.5;
  const canFade = probe.volume === 0.5; // false on iPhone and iPad
  let on = false, raf = 0;

  function fade(to, ms, done) {
    cancelAnimationFrame(raf);
    if (!canFade) { if (done) done(); return; }
    const from = audio.volume, t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms);
      audio.volume = from + (to - from) * k * k * (3 - 2 * k);
      if (k < 1) raf = requestAnimationFrame(step);
      else if (done) done();
    };
    raf = requestAnimationFrame(step);
  }

  function show() {
    button.classList.toggle('off', !on);
    button.setAttribute('aria-pressed', String(on));
    button.setAttribute('aria-label', on ? 'Turn the music off' : 'Turn the music on');
  }

  function play() {
    on = true;
    show();
    if (canFade) audio.volume = 0;
    Promise.resolve(audio.play()).then(() => fade(1, FADE_IN)).catch(() => { on = false; show(); });
  }

  function stop() {
    on = false;
    show();
    fade(0, 500, () => audio.pause());
  }

  function toggle() {
    if (on) { stop(); remember('off'); } else { play(); remember('on'); }
  }

  button.addEventListener('click', toggle);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.pause();
    else if (on) audio.play().catch(() => {});
  });

  return {
    audio,
    toggle,
    // call from the click or key press that enters the gallery
    start() {
      button.hidden = false;
      if (remembered() === 'off') show();
      else play();
    },
  };
}
