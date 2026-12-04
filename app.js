(() => {
'use strict';
const $ = s => document.querySelector(s);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const dev = new URLSearchParams(location.search).get('dev') === '1' &&
            ['localhost', '127.0.0.1'].includes(location.hostname);

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {}));
}

if (standalone || dev) { $('#gate').remove(); startGame(); }
else { $('#game-root').remove(); startGate(); }

/* =================== MODE 1: INSTALL GATE =================== */
function startGate() {
  const gate = $('#gate'), card = $('#card');
  gate.addEventListener('pointermove', e => {
    const x = e.clientX / innerWidth - .5, y = e.clientY / innerHeight - .5;
    card.style.transform = `rotateY(${x * 22}deg) rotateX(${-y * 22}deg)`;
  });
  gate.addEventListener('pointerleave', () => { card.style.transform = ''; });

  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
              (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let deferred = null;
  if (ios) $('#ios').hidden = false;

  addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; });

  const steps = ['Downloading Assets...', 'Compiling Shaders...', 'Installing App...'];
  function runProgress(done) {
    $('#prog').hidden = false;
    let p = 0;
    const t = setInterval(() => {
      p = Math.min(100, p + 2 + Math.random() * 3);
      $('#bar').style.setProperty('--p', p);
      $('#pct').textContent = Math.floor(p) + '%';
      $('#pmsg').textContent = steps[Math.min(2, Math.floor(p / 34))];
      if (p >= 100) { clearInterval(t); done(); }
    }, 60);
  }

  $('#install').onclick = () => {
    if (ios) { $('#ios').hidden = false; $('#ios').scrollIntoView({ behavior: 'smooth' }); return; }
    if (!deferred) { $('#hint').hidden = false; return; }
    runProgress(async () => {
      $('#prog').hidden = true;
      try { deferred.prompt(); await deferred.userChoice; } catch (e) {}
      deferred = null;
    });
  };
  addEventListener('appinstalled', () => { $('#prog').hidden = true; $('#done').hidden = false; });
}

/* =================== MODE 2: GAME =================== */
function startGame() {
  const root = $('#game-root');
  const cv = document.createElement('canvas');
  root.appendChild(cv);
  const ctx = cv.getContext('2d');
  const TAU = Math.PI * 2;
  let W = 0, H = 0, dpr = 1, R = 100;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 3);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    R = Math.min(W, H) * 0.3;
  }
  addEventListener('resize', resize); resize();

  try { screen.orientation && screen.orientation.lock && screen.orientation.lock('portrait').catch(() => {}); } catch (e) {}

  let wake = null;
  async function getWake() {
    try { if ('wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); } catch (e) {}
  }
  getWake();

  /* ---- storage ---- */
  let best = 0;
  try { best = +localStorage.getItem('np_best') || 0; } catch (e) {}

  /* ---- audio ---- */
  let ac = null;
  function audio() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} }
    if (ac && ac.state === 'suspended') ac.resume();
  }
  function tone(f, type, dur, vol, slide) {
    if (!ac) return;
    const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol) {
    if (!ac) return;
    const n = Math.floor(ac.sampleRate * dur), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ac.createBufferSource(), g = ac.createGain();
    s.buffer = b; g.gain.value = vol; s.connect(g); g.connect(ac.destination); s.start();
  }
  const sfxHit = c => { tone(520 + Math.min(c, 20) * 35, 'triangle', .14, .25); };
  const sfxPerfect = c => { tone(880 + Math.min(c, 20) * 35, 'sine', .2, .3); tone(1320, 'square', .1, .1, 1760); };
  const sfxMiss = () => { noise(.35, .4); tone(160, 'sawtooth', .6, .35, 30); };

  /* ---- game state ---- */
  let state = 'ready', ang = -Math.PI / 2, dir = 1, speed = 2.6, tgt = 0.6, hw = 0.55;
  let score = 0, combo = 0, entered = false, shake = 0, flash = 0, popText = '', popT = 0, last = 0;
  let parts = [];

  function newTarget() { tgt = (ang + dir * (1.3 + Math.random() * 1.8)) % TAU; }
  function reset() {
    ang = -Math.PI / 2; dir = 1; speed = 2.6; hw = 0.55; score = 0; combo = 0; entered = false;
    tgt = ang + 1.8; parts = []; popText = '';
  }
  reset();

  const adist = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return Math.abs(d); };
  const pt = (a, r) => [W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r];

  function burst(x, y, n, col, spd) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, s = (0.3 + Math.random()) * spd;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, l: 1, c: col });
    }
  }

  function judge() {
    const d = adist(ang, tgt);
    if (d <= hw) {
      const perfect = d <= hw * 0.3;
      combo++;
      score += (1 + Math.floor(combo / 5)) + (perfect ? 1 : 0);
      perfect ? sfxPerfect(combo) : sfxHit(combo);
      const [x, y] = pt(ang, R);
      burst(x, y, perfect ? 32 : 16, perfect ? '#ffffff' : '#00f0ff', 260);
      if (perfect) { popText = 'PERFECT'; popT = 1; flash = .25; }
      else if (combo % 5 === 0) { popText = 'COMBO x' + (1 + Math.floor(combo / 5)); popT = 1; }
      dir *= -1; speed = Math.min(7.2, speed + 0.12); hw = Math.max(0.13, hw * 0.96);
      entered = false; newTarget();
      if (navigator.vibrate) navigator.vibrate(perfect ? 18 : 8);
    } else gameOver();
  }

  function gameOver() {
    state = 'over'; sfxMiss(); shake = 28; flash = .5;
    const [x, y] = pt(ang, R); burst(x, y, 70, '#ff2bd6', 380);
    const isBest = score > best;
    if (isBest) { best = score; try { localStorage.setItem('np_best', String(best)); } catch (e) {} }
    if (navigator.vibrate) navigator.vibrate([60, 40, 90]);
    setTimeout(() => showOver(isBest), 650);
  }

  function showOver(isBest) {
    if (state !== 'over') return;
    const o = document.createElement('div'); o.id = 'over';
    o.innerHTML = `<h2>GAME OVER</h2><div class="big">${score}</div>
      <p>${isBest ? '🏆 NEW BEST!' : 'Best: ' + best}</p>
      <button id="again">PLAY AGAIN</button><button id="share" class="alt">SHARE SCORE</button>`;
    root.appendChild(o);
    $('#again').onclick = () => { o.remove(); reset(); state = 'ready'; last = performance.now(); audio(); };
    $('#share').onclick = async () => {
      const text = `I scored ${score} in NEON PULSE ⚡ Can you beat me?`;
      try {
        if (navigator.share) await navigator.share({ title: 'NEON PULSE', text, url: location.origin + location.pathname });
        else { await navigator.clipboard.writeText(text + ' ' + location.href); $('#share').textContent = 'COPIED ✓'; }
      } catch (e) {}
    };
  }

  /* ---- single-pointer armor ---- */
  let activeId = null;
  cv.addEventListener('pointerdown', e => {
    e.preventDefault();
    if (activeId !== null || !e.isPrimary) return;
    activeId = e.pointerId;
    try { cv.setPointerCapture(e.pointerId); } catch (err) {}
    audio();
    if (state === 'ready') { state = 'play'; last = performance.now(); }
    else if (state === 'paused') { state = 'play'; last = performance.now(); getWake(); }
    else if (state === 'play') judge();
  }, { passive: false });
  const release = e => { if (e.pointerId === activeId) activeId = null; };
  ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach(t => cv.addEventListener(t, release));
  ['touchstart', 'touchmove', 'gesturestart', 'contextmenu', 'dblclick'].forEach(t =>
    document.addEventListener(t, e => e.preventDefault(), { passive: false }));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (state === 'play') state = 'paused'; activeId = null; if (ac) ac.suspend(); }
    else { getWake(); if (ac) ac.resume(); last = performance.now(); }
  });

  /* ---- update + draw ---- */
  function update(dt) {
    if (state === 'play') {
      ang = (ang + dir * speed * dt) % TAU;
      const inZone = adist(ang, tgt) <= hw;
      if (inZone) entered = true;
      else if (entered) gameOver();
    }
    for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .985; p.vy *= .985; p.l -= dt * 1.4; }
    parts = parts.filter(p => p.l > 0);
    shake *= Math.pow(.001, dt); flash = Math.max(0, flash - dt * 1.5); popT = Math.max(0, popT - dt * 1.4);
  }

  function draw(now) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#05060f'; ctx.fillRect(0, 0, W, H);
    const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.max(W, H) * .7);
    g.addColorStop(0, `hsla(${(now / 40) % 360},70%,14%,1)`); g.addColorStop(1, '#05060f');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    ctx.save();
    if (shake > .5) ctx.translate((Math.random() - .5) * shake, (Math.random() - .5) * shake);
    ctx.lineCap = 'round';

    // ring
    ctx.shadowColor = '#00f0ff'; ctx.shadowBlur = 18;
    ctx.strokeStyle = 'rgba(0,240,255,.55)'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, R, 0, TAU); ctx.stroke();

    // target zone
    ctx.shadowColor = '#ff2bd6'; ctx.strokeStyle = '#ff2bd6'; ctx.lineWidth = 18;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, R, tgt - hw, tgt + hw); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, R, tgt - hw * .3, tgt + hw * .3); ctx.stroke();

    // marker + trail
    ctx.shadowColor = '#00f0ff'; ctx.shadowBlur = 24;
    for (let i = 6; i >= 1; i--) {
      const [tx, ty] = pt(ang - dir * speed * 0.018 * i, R);
      ctx.fillStyle = `rgba(0,240,255,${0.5 - i * 0.07})`;
      ctx.beginPath(); ctx.arc(tx, ty, 13 - i, 0, TAU); ctx.fill();
    }
    const [mx, my] = pt(ang, R);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(mx, my, 14, 0, TAU); ctx.fill();

    // particles
    for (const p of parts) {
      ctx.globalAlpha = Math.max(0, p.l); ctx.fillStyle = p.c; ctx.shadowColor = p.c; ctx.shadowBlur = 10;
      ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;

    // HUD
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    ctx.font = '900 ' + Math.round(R * .6) + 'px system-ui,sans-serif';
    ctx.fillText(score, W / 2, H / 2 + R * .21);
    ctx.font = '700 15px system-ui,sans-serif'; ctx.fillStyle = '#9fb0ff';
    ctx.fillText('BEST ' + best, W / 2, 56);
    if (combo > 1) { ctx.fillStyle = '#ff7ae9'; ctx.fillText('COMBO ' + combo, W / 2, H / 2 + R + 46); }
    if (popT > 0) {
      ctx.globalAlpha = popT; ctx.fillStyle = '#fff'; ctx.shadowColor = '#00f0ff'; ctx.shadowBlur = 20;
      ctx.font = '900 28px system-ui,sans-serif'; ctx.fillText(popText, W / 2, H / 2 - R - 40 - (1 - popT) * 24);
      ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    }
    ctx.restore();

    if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${flash * .35})`; ctx.fillRect(0, 0, W, H); }
    ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
    if (state === 'ready' || state === 'paused') {
      ctx.globalAlpha = .6 + Math.sin(now / 300) * .4; ctx.font = '800 20px system-ui,sans-serif';
      ctx.fillText(state === 'paused' ? 'PAUSED · TAP TO RESUME' : 'TAP TO START', W / 2, H - 90);
      ctx.globalAlpha = 1;
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); last = now;
    update(dt); draw(now);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(t => { last = t; frame(t); });
}
})();
