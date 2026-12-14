// option.js — glowing orbs that trail the mouse cursor, hidden as an easter egg.
//
// A web port of CursorOption (https://github.com/winebarrel/CursorOption): four
// orbs retrace the exact path the cursor took, the way options trail the player's
// ship in side-scrolling shooters, and auto-fire lasers and missiles. Lasers fly
// straight right; missiles dive down and to the right, then crawl along the
// bottom edge of the viewport.
//
// Toggle it with the header button. The choice is remembered in localStorage.
// Everything is drawn on one click-through, full-viewport canvas.

(() => {
  'use strict';
  if (window.__option) return; // guard against double-load

  // --- tuning (from CursorOption's Tuning.swift) ------------------------------
  const T = {
    options: 4,
    optionGap: 60,             // path length cursor -> 1st option, and between options
    orbWidth: 32, orbHeight: 20,
    muzzleOffset: 8,
    maxShots: 400,
    laserSpeed: 28, laserLength: 220, laserInterval: 8,
    missileFallSpeed: 6, missileCrawlSpeed: 9,
    missileFloor: 6, missileDrop: 8, missileInterval: 30,
  };

  // --- the cursor's recent path (port of Trail.swift, y-down) -----------------
  // Oldest first; the last point is the cursor. Each option sits (index + 1) gaps
  // back along the path itself, so options retrace where the cursor has been and
  // stop when it stops.
  const maxLength = T.optionGap * T.options;
  let points = [];
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function record(p) {
    const last = points[points.length - 1];
    if (last && last.x === p.x && last.y === p.y) return;
    points.push(p);
    let length = 0;
    for (let i = points.length - 1; i > 0; i--) {
      length += dist(points[i], points[i - 1]);
      if (length >= maxLength) { points.splice(0, i - 1); return; }
    }
  }

  function optionAt(index) {
    let remaining = T.optionGap * (index + 1);
    for (let i = points.length - 1; i > 0; i--) {
      const a = points[i], b = points[i - 1];
      const d = dist(a, b);
      if (d >= remaining) {
        const t = remaining / d;
        return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      }
      remaining -= d;
    }
    return points[0];
  }

  // --- shots (port of Shots.swift: laser + missile only, y-down) --------------
  let shots = [];
  const tailX = s => s.kind === 'laser' ? Math.max(s.originX, s.x - T.laserLength) : s.x;
  const crawling = s => s.y >= s.floorY;

  function add(kind, x, y, floorY) {
    shots.push({ kind, originX: x, x, y, floorY });
    if (shots.length > T.maxShots) shots.splice(0, shots.length - T.maxShots);
  }

  function fireLasers(muzzles) {
    for (const p of muzzles) add('laser', p.x + T.muzzleOffset, p.y, 0);
  }
  function fireMissiles(muzzles) {
    const floorY = window.innerHeight - T.missileFloor;
    for (const p of muzzles) add('missile', p.x, Math.min(floorY, p.y + T.missileDrop), floorY);
  }

  function advance() {
    for (const s of shots) {
      if (s.kind === 'laser') s.x += T.laserSpeed;
      else if (crawling(s)) s.x += T.missileCrawlSpeed;
      else { s.x += T.missileFallSpeed; s.y = Math.min(s.floorY, s.y + T.missileFallSpeed); }
    }
    const maxX = window.innerWidth;
    shots = shots.filter(s => tailX(s) <= maxX);
  }

  // --- missile pixel art (MissileSprite.swift): k outline, w body ------------
  const DOT = 2;
  function pose(rows) {
    const h = rows.length, w = rows[0].length;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const c = cv.getContext('2d');
    rows.forEach((line, y) => [...line].forEach((ch, x) => {
      if (ch === '.') return;
      c.fillStyle = ch === 'k' ? 'rgb(51,51,51)' : 'rgb(247,247,247)';
      c.fillRect(x, y, 1, 1);
    }));
    return { img: cv, w: w * DOT, h: h * DOT };
  }
  const LEVEL = pose([
    'kkkkkkkk..',
    'kwwwwwwwk.',
    'kwwwwwwwwk',
    'kwwwwwwwk.',
    'kkkkkkkk..',
  ]);
  const DIVE = pose([
    '.kk.......',
    'kwwk......',
    'kwwwk.....',
    '.kwwwk....',
    '..kwwwk...',
    '...kwwwk..',
    '....kwwk..',
    '.....kk...',
  ]);

  // --- drawing ----------------------------------------------------------------
  let canvas = null, ctx = null, dpr = 1;

  function resize() {
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
  }

  // A hot white core in an orange glow, a horizontal oval that pulses.
  function drawOrb(p, time) {
    // 0.85 -> 1.1 and back every 0.4s (0.2s each way, like the CA animation)
    const ph = (time % 400) / 200;
    const k = 0.85 + 0.25 * (ph <= 1 ? ph : 2 - ph);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(k * T.orbWidth / 2, k * T.orbHeight / 2);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, '#fff');
    g.addColorStop(0.25, 'rgb(255,217,115)');
    g.addColorStop(0.55, 'rgba(255,115,26,0.6)');
    g.addColorStop(1, 'rgba(255,77,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // A thin beam: white along the middle, cyan glow fading out above and below.
  function drawLaser(s) {
    const x0 = tailX(s), w = Math.max(1, s.x - x0), h = 8;
    const g = ctx.createLinearGradient(0, s.y - h / 2, 0, s.y + h / 2);
    g.addColorStop(0, 'rgba(77,204,255,0)');
    g.addColorStop(0.3, 'rgba(77,204,255,0.7)');
    g.addColorStop(0.5, '#fff');
    g.addColorStop(0.7, 'rgba(77,204,255,0.7)');
    g.addColorStop(1, 'rgba(77,204,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x0, s.y - h / 2, w, h);
  }

  function drawMissile(s) {
    const p = crawling(s) ? LEVEL : DIVE;
    ctx.drawImage(p.img, Math.round(s.x - p.w / 2), Math.round(s.y - p.h / 2), p.w, p.h);
  }

  function draw(time) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    ctx.imageSmoothingEnabled = false;
    // stacking as in the app: shots below, orbs on top
    for (const s of shots) s.kind === 'laser' ? drawLaser(s) : drawMissile(s);
    for (let i = T.options - 1; i >= 0; i--) drawOrb(optionAt(i), time);
  }

  // --- runtime: mouse tracking, fixed 60fps timestep --------------------------
  let running = false, raf = 0, acc = 0, last = 0, tick = 0, credit = null;

  function onMove(e) { record({ x: e.clientX, y: e.clientY }); }

  function step() {
    tick++;
    const muzzles = Array.from({ length: T.options }, (_, i) => optionAt(i));
    if (tick % T.laserInterval === 0) fireLasers(muzzles);
    if (tick % T.missileInterval === 0) fireMissiles(muzzles);
    advance();
  }

  function loop(now) {
    if (!last) last = now;
    acc += (now - last) / 1000; last = now;
    if (acc > 0.25) acc = 0.25; // don't spiral after a background tab wakes
    const dt = 1 / 60;
    while (acc >= dt) { step(); acc -= dt; }
    draw(now);
    raf = requestAnimationFrame(loop);
  }

  function start() {
    if (running) return;
    running = true;
    canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      position: 'fixed', left: '0', top: '0', width: '100vw', height: '100vh',
      pointerEvents: 'none', zIndex: '2147483646',
    });
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    resize();
    points = [{ x: window.innerWidth / 2, y: window.innerHeight / 2 }];
    shots = []; tick = 0; last = 0; acc = 0;
    window.addEventListener('mousemove', onMove);
    window.addEventListener('resize', resize);
    raf = requestAnimationFrame(loop);

    credit = document.createElement('a');
    credit.className = 'option-credit';
    credit.href = 'https://github.com/winebarrel/CursorOption';
    credit.target = '_blank';
    credit.rel = 'noopener';
    credit.textContent = 'CursorOption';
    document.body.appendChild(credit);
  }

  function stop() {
    if (!running) return;
    running = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('mousemove', onMove);
    window.removeEventListener('resize', resize);
    canvas.remove();
    canvas = null; ctx = null; shots = [];
    if (credit) { credit.remove(); credit = null; }
  }

  // --- easter-egg trigger: the button in the header ---------------------------
  const KEY = 'option:on';
  let on = false;
  try { on = localStorage.getItem(KEY) === '1'; } catch {}

  let btn = null;
  function reflect() {
    if (!btn) return;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  function setOn(v) {
    on = v;
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch {}
    if (v) start(); else stop();
    reflect();
  }

  function wire() {
    btn = document.getElementById('option-toggle');
    if (btn) btn.addEventListener('click', () => setOn(!on));
    reflect();
    if (on) start(); // restore across reloads
  }

  window.__option = { start, stop, toggle: () => setOn(!on) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();
