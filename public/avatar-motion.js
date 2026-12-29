// PG1's head movement (public/index.html, PG1 AVATAR). Every angle of his head
// is a rendered frame in one sheet (/brand/avatar/head.webp: 15 turns by 5
// tilts), his eyes are a half-size sheet per mood, and this draws the one that
// fits what is happening. He moves for a reason:
//   typing            looks down at the message box
//   the City strip    glances up when a new event lands on it
//   a finger near him turns a little towards it
//   thinking          tilts and looks away, now and then
//   speaking          small nods
//   alert             faces you
//   quiet             looks round the room every few seconds, his shoulders
//                     going with him, and blinks (after five
//                     minutes with nobody there he just blinks)
//   an answer lands   one nod
// It reads the page only: no requests besides the pictures, nothing stored.
// Drawn only while he is on screen and something about him has changed, at
// most 30 times a second. Standing still he costs four quick looks a second.
(() => {
  const YAW = [-28, -24, -20, -16, -12, -8, -4, 0, 4, 8, 12, 16, 20, 24, 28]; const PITCH = [-10, -5, 0, 6, 12];
  const SHEET = { w: 264, h: 280 }; // one head in the sheet; the eyes' sheets are half that
  const WINDOW = { x: .17, y: 0, w: .66, h: .7 }; // where the head sits in the 640 px render
  const CROP = { x: 20 / 640, y: 40 / 640, w: 600 / 640 }; // the stills are cut to this
  const REST = { yaw: 12, pitch: 0 };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // Where he looks, and why. Pure: the time and what is happening in, angles out.
  function intent(now, s) {
    if (s.mood === 'alert') return { yaw: 0, pitch: 2, stiff: 9 };
    if (now < s.nodUntil) return { yaw: 5, pitch: Math.sin((1 - (s.nodUntil - now) / 620) * Math.PI) * 11, stiff: 16 };
    if (now < s.stripUntil) return { yaw: 4, pitch: -9, stiff: 8 };
    if (s.touch && now - s.touch.at < 1600) return { yaw: clamp(s.touch.dx * 26, -26, 26), pitch: clamp(s.touch.dy * 11, -9, 11), stiff: 7 };
    if (now - s.typedAt < 1800) return { yaw: 5, pitch: 11, stiff: 7 };
    if (s.mood === 'thinking') return [{ yaw: 20, pitch: -6, stiff: 4 }, { yaw: 15, pitch: -8, stiff: 3 }, { yaw: -10, pitch: -5, stiff: 3.5 }][Math.floor(now / 2600) % 3];
    if (s.mood === 'working') return { yaw: 10 + Math.sin(now / 1900) * 5, pitch: 8, stiff: 4 };
    if (s.mood === 'speaking') return { yaw: 5 + Math.sin(now / 1700) * 6, pitch: 1.5 + Math.sin(now / 260) * 1.8 + Math.sin(now / 610) * 1.6, stiff: 9 };
    if (now < s.lookUntil) return { yaw: s.lookYaw, pitch: s.lookPitch, stiff: 3 };
    return { ...REST, stiff: 3 };
  }
  // The two rendered angles either side of v, and how far between them.
  function between(list, v) { const c = clamp(v, list[0], list[list.length - 1]); let i = 0; while (i < list.length - 2 && c > list[i + 1]) i++; return { i, k: (c - list[i]) / (list[i + 1] - list[i]) }; }
  // A critically damped spring, solved exactly, so a slow frame can't make it overshoot.
  function spring(x, v, to, w, dt) { const d = x - to; const e = Math.exp(-w * dt); const n = v + w * d; return [to + (d + n * dt) * e, (v - w * n * dt) * e]; }

  const S = { mood: 'idle', nodUntil: 0, stripUntil: 0, typedAt: -1e9, usedAt: 0, touch: null, lookUntil: 0, lookYaw: 12, lookPitch: 0, lookNext: 0, blinkAt: 0, yaw: REST.yaw, pitch: 0, vy: 0, vp: 0 };
  const img = {}; let getMood = () => 'idle'; let last = 0; let raf = 0; let nap = 0; let started = false; const drawn = new WeakMap(); let lastMood = 'idle';
  const load = (name) => img[name] || (img[name] = Object.assign(new Image(), { decoding: 'async', src: `/brand/avatar/${name}.webp` }));
  const ready = (i) => !!i && i.complete && i.naturalWidth > 0;

  function draw(el, frame) {
    const body = el.querySelector('.pa-body'); const { head, idle: base } = img; let eyes = load(`eyes-${frame}`);
    if (!ready(eyes)) eyes = img['eyes-idle'];
    if (!body || !ready(head) || !ready(base) || !ready(eyes)) return;
    let cv = body.querySelector('canvas'); if (!cv) { cv = document.createElement('canvas'); body.append(cv); }
    const px = Math.round(clamp(body.clientWidth * Math.min(2.5, window.devicePixelRatio || 1), 40, 600));
    const a = between(YAW, S.yaw); const b = between(PITCH, S.pitch); const row = b.k > .5 ? b.i + 1 : b.i;
    const near = a.k > .5 ? a.i + 1 : a.i; const other = a.k > .5 ? a.i : a.i + 1; const mix = (a.k > .5 ? 1 - a.k : a.k) * clamp(Math.abs(S.vy) / 14, 0, 1);
    const look = [px, near, row, mix > .06 ? other + mix.toFixed(2) : '', eyes.src].join(); if (drawn.get(cv) === look) return; drawn.set(cv, look);
    if (cv.width !== px) { cv.width = px; cv.height = px; }
    const g = cv.getContext('2d'); const u = px / CROP.w;
    const x = (WINDOW.x - CROP.x) * u; const y = (WINDOW.y - CROP.y) * u; const w = WINDOW.w * u; const h = WINDOW.h * u;
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, px, px); g.drawImage(base, 0, 0, px, px); g.clearRect(x, y, w, h);
    // The nearer turn in full with the other laid over it, so he is never see-through between two.
    const cell = (im, c, scale, alpha) => { g.globalAlpha = alpha; g.drawImage(im, c * SHEET.w * scale, row * SHEET.h * scale, SHEET.w * scale, SHEET.h * scale, x, y, w, h); };
    cell(head, near, 1, 1); if (mix > .06) cell(head, other, 1, mix);
    g.globalCompositeOperation = 'lighter'; cell(eyes, near, .5, 1); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    body.classList.add('is-moving');
  }
  // His shoulders go a little with his head: a small turn and shift of the whole
  // figure, never past its circle. Written only when it changes.
  function lean(el) {
    const b = el.querySelector('.pa-body'); if (!b) return; const small = el.classList.contains('is-mini') ? .5 : 1;
    const t = `translate(${((S.yaw - REST.yaw) * .055 * small).toFixed(2)}%, ${(S.pitch * .06 * small).toFixed(2)}%) rotate(${((S.yaw - REST.yaw) * .05 * small).toFixed(2)}deg)`;
    if (b.dataset.lean !== t) { b.dataset.lean = t; b.style.setProperty('--lean', t); }
  }
  function frameName(now) {
    if (S.mood === 'speaking') return Math.floor(now / 170) % 2 ? 'speaking2' : 'speaking';
    if (S.mood !== 'idle') return S.mood;
    if (now > S.blinkAt + 150) S.blinkAt = now + 2800 + Math.random() * 4200;
    return now >= S.blinkAt ? 'blink' : 'idle';
  }
  function step(now) {
    raf = 0;
    if (document.hidden) { rest(1000); return; }
    if (now - last < 32) { raf = requestAnimationFrame(step); return; }
    const dt = Math.min(.1, (now - last) / 1000); last = now;
    const him = [...document.querySelectorAll('.pg1-avatar')].filter((el) => el.offsetParent); if (!him.length) { rest(500); return; }
    S.mood = getMood();
    if (S.mood !== lastMood) { if (lastMood === 'thinking' && S.mood !== 'alert') S.nodUntil = now + 620; lastMood = S.mood; }
    if (S.mood === 'idle' && now > S.lookNext && now - S.usedAt < 300000) { const spots = [-24, -16, -8, 0, 20, 28].filter((y) => Math.abs(y - S.yaw) > 12); S.lookYaw = spots[Math.floor(Math.random() * spots.length)]; S.lookPitch = [-6, 0, 0, 6][Math.floor(Math.random() * 4)]; S.lookUntil = now + 1500 + Math.random() * 1700; S.lookNext = now + 3800 + Math.random() * 4200; }
    // He comes to rest on a rendered angle, so he is sharp whenever he is still.
    const to = intent(now, S); if (S.mood !== 'speaking' && S.mood !== 'working') to.yaw = Math.round(to.yaw / 4) * 4;
    [S.yaw, S.vy] = spring(S.yaw, S.vy, to.yaw, to.stiff, dt); [S.pitch, S.vp] = spring(S.pitch, S.vp, to.pitch, to.stiff, dt);
    const f = frameName(now); him.forEach((el) => { draw(el, f); lean(el); });
    const still = S.mood !== 'speaking' && S.mood !== 'working' && now >= S.nodUntil && Math.abs(S.yaw - to.yaw) < .4 && Math.abs(S.pitch - to.pitch) < .4 && Math.abs(S.vy) < .8 && Math.abs(S.vp) < .8;
    if (still) { S.yaw = to.yaw; S.pitch = to.pitch; S.vy = 0; S.vp = 0; }
    if (still) rest(S.mood === 'idle' ? clamp((f === 'blink' ? S.blinkAt + 151 : S.blinkAt) - now, 16, now - S.usedAt < 300000 ? 250 : 1000) : 250); else raf = requestAnimationFrame(step);
  }
  // Still: nothing is drawn until something happens or it is time to blink.
  function rest(ms) { clearTimeout(nap); nap = setTimeout(wake, ms); }
  function used() { S.usedAt = performance.now(); }
  function wake() { clearTimeout(nap); nap = 0; if (started && !raf) raf = requestAnimationFrame(step); }
  function nearHim(e) {
    const el = [...document.querySelectorAll('.pg1-avatar')].find((x) => x.offsetParent); if (!el) return;
    const r = el.getBoundingClientRect(); const cx = r.left + r.width / 2; const cy = r.top + r.height * .4;
    if (Math.hypot(e.clientX - cx, e.clientY - cy) < Math.max(200, r.width * 1.5)) S.touch = { dx: clamp((e.clientX - cx) / (window.innerWidth / 2), -1, 1), dy: clamp((e.clientY - cy) / (window.innerHeight / 3), -1, 1), at: performance.now() }; else return;
    wake();
  }
  function start({ mood }) {
    if (started) return; started = true; getMood = mood; S.lookNext = performance.now() + 1200; used();
    for (const ev of ['pointerdown', 'pointermove', 'keydown', 'scroll', 'visibilitychange']) document.addEventListener(ev, used, { passive: true, capture: true });
    ['head', 'idle', 'eyes-idle', 'eyes-blink', 'eyes-thinking'].forEach(load);
    document.addEventListener('input', (e) => { if (e.target && e.target.id === 'prompt-input') { S.typedAt = performance.now(); wake(); } }, { passive: true });
    document.addEventListener('pointermove', nearHim, { passive: true }); document.addEventListener('pointerdown', nearHim, { passive: true });
    const line = document.getElementById('kingdom-mini-line');
    if (line) { let seen = line.textContent; new MutationObserver(() => { if (seen && line.textContent !== seen) { S.stripUntil = performance.now() + 1500; wake(); } seen = line.textContent; }).observe(line, { childList: true, characterData: true, subtree: true }); }
    wake();
  }
  window.pg1Motion = { start, intent, between, spring, state: S, YAW, PITCH };
})();
