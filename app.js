/* Neon Pulse — bitta barmoq refleks o'yini + 3D fon + 3 til + 1x demo himoyasi */
(() => {
'use strict';

const GAME_ID = 'pulse';
const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) { /* ignore */ } }
};

const isStandalone = () => window.DemoGate ? (window.DemoGate.isStandalone() || window.DemoGate.isGameInstalled(GAME_ID)) : (
  (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
  window.navigator.standalone === true
);
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const T = (k, v) => I18N.t(k, v);

/* ======================================================================
   Audio (Web Audio API)
   ====================================================================== */
const sfx = (() => {
  let ac = null;
  let muted = store.get('np_muted', '0') === '1';

  function unlock() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) try { ac = new AC(); } catch (e) {}
    }
    if (ac && ac.state === 'suspended') { try { ac.resume().catch(() => {}); } catch (e) {} }
  }
  function setMuted(m) { muted = !!m; store.set('np_muted', muted ? '1' : '0'); }
  const isMuted = () => muted;

  function tone(f, type, dur, vol, slide) {
    if (!ac || muted) return;
    const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(dur, vol) {
    if (!ac || muted) return;
    const n = Math.floor(ac.sampleRate * dur), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const s = ac.createBufferSource(), g = ac.createGain();
    s.buffer = b; g.gain.value = vol; s.connect(g); g.connect(ac.destination); s.start();
  }
  return {
    unlock, setMuted, isMuted,
    suspend() { if (ac && ac.state === 'running') ac.suspend().catch(() => {}); },
    resume() { if (ac && ac.state === 'suspended') ac.resume().catch(() => {}); },
    hit(c) { tone(520 + Math.min(c, 20) * 35, 'triangle', 0.14, 0.25); },
    perfect(c) { tone(880 + Math.min(c, 20) * 35, 'sine', 0.2, 0.3); tone(1320, 'square', 0.1, 0.1, 1760); },
    miss() { noise(0.35, 0.4); tone(160, 'sawtooth', 0.6, 0.35, 30); }
  };
})();

/* ======================================================================
   DOM & Canvas
   ====================================================================== */
const canvas = $('game');
const ctx = canvas.getContext('2d');
const body = document.body;

const el = {
  menu: $('menu'), over: $('over'), pause: $('pause'),
  downloadScreen: $('downloadScreen'), dlBadge: $('dlBadge'), dlDesc: $('dlDesc'),
  btnDlDownload: $('btnDlDownload'), btnDlPlay: $('btnDlPlay'),
  installProg: $('installProg'), iosGuide: $('iosGuide'), manualGuide: $('manualGuide'), installed: $('installed'),
  hudBest: $('hudBest'), hudCombo: $('hudCombo'),
  menuBest: $('menuBest'), menuDemoBadge: $('menuDemoBadge'), menuLockedBox: $('menuLockedBox'),
  overKicker: $('overKicker'), overScore: $('overScore'), overBest: $('overBest'),
  overCombo: $('overCombo'), overPerfect: $('overPerfect'), overLockedBox: $('overLockedBox'),
  barFill: $('barFill'), barTitle: $('barTitle'), toast: $('toast'),
  btnPlay: $('btnPlay'), btnInstall: $('btnInstall'), btnMenuInstallBig: $('btnMenuInstallBig'),
  btnRestart: $('btnRestart'), btnOverInstallBig: $('btnOverInstallBig'), btnOverHub: $('btnOverHub'),
  btnShare: $('btnShare'), btnMenu: $('btnMenu'), btnResume: $('btnResume'),
  btnIosOk: $('btnIosOk'), btnManualOk: $('btnManualOk'), btnInstalledOk: $('btnInstalledOk'),
  stage: $('stage'), card3d: $('card3d')
};

let W = 360, H = 640, dpr = 1, R = 100;
function resize() {
  const vh = window.visualViewport ? Math.min(window.innerHeight, window.visualViewport.height) : window.innerHeight;
  document.documentElement.style.setProperty('--app-h', Math.round(vh) + 'px');
  const r = $('app').getBoundingClientRect();
  W = Math.max(1, r.width);
  H = Math.max(1, r.height);
  dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  R = Math.min(W, H) * 0.29;
}

/* ======================================================================
   O'yin holati
   ====================================================================== */
let state = 'menu'; // menu | ready | play | paused | dying | over
let ang = -Math.PI / 2, dir = 1, speed = 2.6, tgt = 0.6, hw = 0.55;
let score = 0, combo = 0, maxCombo = 0, perfects = 0;
let best = parseInt(store.get('np_best', '0'), 10) || 0;
let bestAtStart = best;
let entered = false, shake = 0, flash = 0, popText = '', popT = 0, last = 0;
let parts = [];
let overTimer = 0;

if (window.BG3D) window.BG3D.setTheme(320, 185);

function newTarget() { tgt = (ang + dir * (1.3 + Math.random() * 1.8)) % TAU; }
function resetRun() {
  ang = -Math.PI / 2; dir = 1; speed = 2.6; hw = 0.55;
  score = 0; combo = 0; maxCombo = 0; perfects = 0;
  entered = false; parts = []; popText = ''; popT = 0; shake = 0; flash = 0;
  tgt = ang + 1.8;
  bestAtStart = best;
  updateHud();
}

function updateHud() {
  el.hudBest.textContent = best;
  el.hudCombo.textContent = 'x' + (1 + Math.floor(combo / 5));
}

const adist = (a, b) => {
  let d = (a - b) % TAU;
  if (d > Math.PI) d -= TAU;
  if (d < -Math.PI) d += TAU;
  return Math.abs(d);
};
const pt = (a, r) => [W / 2 + Math.cos(a) * r, H / 2 + Math.sin(a) * r];

function burst(x, y, n, col, spd) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, s = (0.3 + Math.random()) * spd;
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, l: 1, c: col });
  }
}

let toastTimer = 0;
function toast(msg) {
  el.toast.textContent = msg;
  el.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.toast.classList.remove('show'), 2600);
}

function showOnly(name) {
  ['menu', 'over', 'pause', 'installProg', 'installed', 'downloadScreen'].forEach((k) => {
    if (k !== name && el[k]) el[k].classList.remove('show');
  });
  if (name && el[name]) el[name].classList.add('show');
}

function refreshDemoGateUI() {
  const canPlay = window.DemoGate ? window.DemoGate.canPlay(GAME_ID) : true;
  const standalone = isStandalone();

  if (standalone) {
    el.menuDemoBadge.hidden = true;
    el.menuLockedBox.hidden = true;
    el.btnPlay.hidden = false;
    el.btnMenuInstallBig.hidden = true;
    el.btnInstall.hidden = true;
  } else if (canPlay) {
    el.menuDemoBadge.hidden = false;
    el.menuDemoBadge.textContent = T('demo.badgeLeft');
    el.menuLockedBox.hidden = true;
    el.btnPlay.hidden = false;
    el.btnMenuInstallBig.hidden = true;
    el.btnInstall.hidden = false;
  } else {
    el.menuDemoBadge.hidden = false;
    el.menuDemoBadge.textContent = T('demo.badgeUsed');
    el.menuLockedBox.hidden = false;
    el.btnPlay.hidden = true;
    el.btnMenuInstallBig.hidden = false;
    el.btnInstall.hidden = true;
  }

  if (el.dlBadge && el.dlDesc && el.btnDlDownload && el.btnDlPlay) {
    if (standalone) {
      el.dlBadge.textContent = T('dl.installedBadge');
      el.dlBadge.className = 'inline-block px-3 py-1 rounded-full text-xs font-extrabold border border-emerald-400/50 bg-emerald-500/20 text-emerald-300 mb-2';
      el.dlDesc.textContent = T('dl.installedDesc');
      el.btnDlDownload.hidden = true;
      el.btnDlPlay.hidden = false;
    } else {
      el.dlBadge.textContent = T('dl.badge');
      el.dlBadge.className = 'inline-block px-3 py-1 rounded-full text-xs font-extrabold border border-sky-400/40 bg-sky-500/15 text-sky-200 mb-2';
      el.dlDesc.textContent = T('dl.readyDesc');
      el.btnDlDownload.hidden = false;
      el.btnDlPlay.hidden = true;
    }
  }

  if (standalone || canPlay) {
    el.overLockedBox.hidden = true;
    el.btnRestart.hidden = false;
    el.btnOverInstallBig.hidden = true;
    el.btnMenu.hidden = false;
    el.btnOverHub.hidden = true;
  } else {
    el.overLockedBox.hidden = false;
    el.btnRestart.hidden = true;
    el.btnOverInstallBig.hidden = false;
    el.btnMenu.hidden = true;
    el.btnOverHub.hidden = false;
  }
}

function startRun() {
  if (window.DemoGate && !window.DemoGate.canPlay(GAME_ID)) {
    refreshDemoGateUI();
    triggerInstallFlow();
    return;
  }
  if (window.DemoGate) window.DemoGate.consumeDemo(GAME_ID);
  sfx.unlock();
  requestWake();
  tryLockOrientation();
  clearTimeout(overTimer);
  resetRun();
  state = 'ready';
  showOnly(null);
  body.classList.add('playing');
  body.classList.add('prompt-show');
}

function judge() {
  const d = adist(ang, tgt);
  if (d <= hw) {
    const perfect = d <= hw * 0.3;
    combo++;
    if (combo > maxCombo) maxCombo = combo;
    if (perfect) perfects++;
    score += (1 + Math.floor(combo / 5)) + (perfect ? 1 : 0);
    if (score > best) { best = score; store.set('np_best', best); }
    perfect ? sfx.perfect(combo) : sfx.hit(combo);
    const [x, y] = pt(ang, R);
    burst(x, y, perfect ? 32 : 16, perfect ? '#ffffff' : '#00f0ff', 260);
    if (window.BG3D) window.BG3D.pulse(perfect ? 185 : 320, perfect ? 0.95 : 0.45);
    if (perfect) { popText = T('np.perfect'); popT = 1; flash = 0.25; }
    else if (combo % 5 === 0) { popText = T('np.comboPop', { x: 1 + Math.floor(combo / 5) }); popT = 1; }
    dir *= -1;
    speed = Math.min(7.2, speed + 0.12);
    hw = Math.max(0.13, hw * 0.96);
    entered = false;
    newTarget();
    updateHud();
    if (navigator.vibrate) try { navigator.vibrate(perfect ? 18 : 8); } catch (e) {}
  } else {
    triggerGameOver();
  }
}

function triggerGameOver() {
  if (state === 'dying' || state === 'over') return;
  state = 'dying';
  sfx.miss();
  shake = 26;
  flash = 0.5;
  const [x, y] = pt(ang, R);
  burst(x, y, 70, '#ff2bd6', 380);
  if (window.BG3D) window.BG3D.pulse(340, 1.0);
  const isBest = score > bestAtStart && score > 0;
  if (score > best) { best = score; store.set('np_best', best); }
  if (navigator.vibrate) try { navigator.vibrate([60, 40, 90]); } catch (e) {}
  overTimer = setTimeout(() => showOverScreen(isBest), 600);
}

function showOverScreen(isBest) {
  if (state !== 'dying') return;
  state = 'over';
  body.classList.remove('playing', 'prompt-show');
  el.overKicker.textContent = isBest ? T('k.record') : T('over.kicker');
  el.overKicker.classList.toggle('record', isBest);
  el.overScore.textContent = score;
  el.overBest.textContent = best;
  el.overCombo.textContent = maxCombo;
  el.overPerfect.textContent = perfects;
  refreshDemoGateUI();
  showOnly('over');
}

function goMenu() {
  clearTimeout(overTimer);
  state = 'menu';
  body.classList.remove('playing', 'prompt-show');
  el.menuBest.textContent = best;
  refreshDemoGateUI();
  showOnly('menu');
}

/* ======================================================================
   Single-pointer gameplay input
   ====================================================================== */
let activeId = null;
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (activeId !== null || !e.isPrimary) return;
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  activeId = e.pointerId;
  try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
  sfx.unlock();
  if (state === 'ready') {
    state = 'play';
    body.classList.remove('prompt-show');
    last = performance.now();
  } else if (state === 'paused') {
    resumeGame();
  } else if (state === 'play') {
    judge();
  }
}, { passive: false });

const release = (e) => { if (e.pointerId === activeId) activeId = null; };
['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture'].forEach((t) => canvas.addEventListener(t, release));

document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
['gesturestart', 'gesturechange', 'gestureend'].forEach((t) => document.addEventListener(t, (e) => e.preventDefault(), { passive: false }));
document.addEventListener('touchmove', (e) => {
  if (e.target && e.target.closest && e.target.closest('.screen, dialog')) return;
  e.preventDefault();
}, { passive: false });

/* ======================================================================
   Wake Lock & Pauza
   ====================================================================== */
let wake = null;
async function requestWake() {
  try {
    if ('wakeLock' in navigator && !wake && document.visibilityState === 'visible') {
      wake = await navigator.wakeLock.request('screen');
      wake.addEventListener('release', () => { wake = null; });
    }
  } catch (e) { wake = null; }
}
function tryLockOrientation() {
  try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('portrait').catch(() => {}); } catch (e) {}
}
function pauseGame() {
  if (state !== 'play') return;
  state = 'paused';
  activeId = null;
  sfx.suspend();
  el.pause.classList.add('show');
}
function resumeGame() {
  if (state !== 'paused') return;
  state = 'play';
  last = performance.now();
  sfx.resume();
  el.pause.classList.remove('show');
  requestWake();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseGame();
  else if (state === 'play' || state === 'ready') { requestWake(); sfx.resume(); last = performance.now(); }
});
window.addEventListener('pagehide', pauseGame);

/* ======================================================================
   Update & Draw (shaffof fon — 3D animatsiya orqada)
   ====================================================================== */
function update(dt) {
  if (state === 'play') {
    ang = (ang + dir * speed * dt) % TAU;
    const inZone = adist(ang, tgt) <= hw;
    if (inZone) entered = true;
    else if (entered) triggerGameOver();
  }
  for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.985; p.vy *= 0.985; p.l -= dt * 1.4; }
  parts = parts.filter((p) => p.l > 0);
  shake *= Math.pow(0.001, dt);
  flash = Math.max(0, flash - dt * 1.5);
  popT = Math.max(0, popT - dt * 1.4);
}

function draw() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  if (state === 'menu' || state === 'over') {
    // Draw subtle ghost ring behind overlays
    ctx.save();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = 'rgba(0,240,255,.5)';
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(W / 2, H / 2, R, 0, TAU); ctx.stroke();
    ctx.restore();
    return;
  }

  ctx.save();
  if (shake > 0.5) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  ctx.lineCap = 'round';

  // Ring
  ctx.shadowColor = '#00f0ff'; ctx.shadowBlur = 18;
  ctx.strokeStyle = 'rgba(0,240,255,.55)'; ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(W / 2, H / 2, R, 0, TAU); ctx.stroke();

  // Target Zone
  ctx.shadowColor = '#ff2bd6'; ctx.strokeStyle = '#ff2bd6'; ctx.lineWidth = 18;
  ctx.beginPath(); ctx.arc(W / 2, H / 2, R, tgt - hw, tgt + hw); ctx.stroke();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 4; ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.arc(W / 2, H / 2, R, tgt - hw * 0.3, tgt + hw * 0.3); ctx.stroke();

  // Orbiting Marker + Trail
  ctx.shadowColor = '#00f0ff'; ctx.shadowBlur = 24;
  for (let i = 6; i >= 1; i--) {
    const [tx, ty] = pt(ang - dir * speed * 0.018 * i, R);
    ctx.fillStyle = 'rgba(0,240,255,' + (0.5 - i * 0.07) + ')';
    ctx.beginPath(); ctx.arc(tx, ty, 13 - i, 0, TAU); ctx.fill();
  }
  const [mx, my] = pt(ang, R);
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(mx, my, 14, 0, TAU); ctx.fill();

  // Particles
  for (const p of parts) {
    ctx.globalAlpha = Math.max(0, p.l); ctx.fillStyle = p.c; ctx.shadowColor = p.c; ctx.shadowBlur = 10;
    ctx.beginPath(); ctx.arc(p.x, p.y, 3.2, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1; ctx.shadowBlur = 0;

  // Center Score
  ctx.textAlign = 'center'; ctx.fillStyle = '#fff';
  ctx.font = '900 ' + Math.round(R * 0.6) + 'px system-ui,sans-serif';
  ctx.fillText(score, W / 2, H / 2 + R * 0.21);

  if (popT > 0) {
    ctx.globalAlpha = popT; ctx.fillStyle = '#fff'; ctx.shadowColor = '#00f0ff'; ctx.shadowBlur = 20;
    ctx.font = '900 28px system-ui,sans-serif';
    ctx.fillText(popText, W / 2, H / 2 - R - 38 - (1 - popT) * 24);
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
  }
  ctx.restore();

  if (flash > 0) {
    ctx.fillStyle = 'rgba(255,255,255,' + (flash * 0.35) + ')';
    ctx.fillRect(0, 0, W, H);
  }
}

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

/* ======================================================================
   UI Events, Til, Jonli Onlayn, PWA O'rnatish
   ====================================================================== */
let lastUi = 0;
function onTap(node, fn) {
  if (!node) return;
  let down = null, doneAt = -1e9;
  const fire = () => {
    const now = performance.now();
    if (now - lastUi < 220) return;
    lastUi = now;
    fn();
  };
  node.addEventListener('pointerdown', (e) => { if (e.isPrimary) down = { x: e.clientX, y: e.clientY }; });
  node.addEventListener('pointercancel', () => { down = null; });
  node.addEventListener('pointerup', (e) => {
    if (!down || !e.isPrimary) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 28) return;
    doneAt = performance.now();
    fire();
  });
  node.addEventListener('click', () => { if (performance.now() - doneAt < 700) return; fire(); });
}

function applyMuteClass() { body.classList.toggle('muted', sfx.isMuted()); }
document.querySelectorAll('[data-sound]').forEach((b) => {
  b.addEventListener('click', () => { sfx.unlock(); sfx.setMuted(!sfx.isMuted()); applyMuteClass(); });
});
applyMuteClass();

document.querySelectorAll('[data-lang]').forEach((b) => onTap(b, () => I18N.set(b.getAttribute('data-lang'))));
I18N.apply();
I18N.onChange(() => {
  refreshDemoGateUI();
  if (state === 'over') el.overKicker.textContent = (score > bestAtStart && score > 0) ? T('k.record') : T('over.kicker');
  if (lastPresenceSnap) renderPresence(lastPresenceSnap);
});

onTap(el.btnPlay, startRun);
onTap(el.btnRestart, startRun);
onTap(el.btnMenu, goMenu);
onTap(el.btnResume, resumeGame);
onTap(el.btnIosOk, () => el.iosGuide.close());
onTap(el.btnManualOk, () => el.manualGuide.close());
onTap(el.btnInstalledOk, () => showOnly(state === 'over' ? 'over' : 'menu'));
onTap(el.btnShare, shareScore);

if (!('closedBy' in HTMLDialogElement.prototype)) {
  [el.iosGuide, el.manualGuide].forEach((dlg) => {
    if (!dlg) return;
    const outside = (e) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOut = false;
    dlg.addEventListener('pointerdown', (e) => { pressedOut = outside(e); });
    dlg.addEventListener('pointerup', (e) => { if (pressedOut && outside(e)) dlg.close(); });
  });
}

async function shareScore() {
  const url = location.href.split('#')[0].split('?')[0];
  const text = T('np.shareText', { n: score, best: best });
  try {
    if (navigator.share) { await navigator.share({ title: 'Neon Pulse', text, url }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const full = text + ' ' + url;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(full);
      toast(T('toast.copied'));
      return;
    }
  } catch (e) {}
  toast(T('toast.copyFail'));
}

// 3D Card Tilt
el.stage.addEventListener('pointermove', (e) => {
  const r = el.card3d.getBoundingClientRect();
  const px = (e.clientX - (r.left + r.width / 2)) / r.width;
  const py = (e.clientY - (r.top + r.height / 2)) / r.height;
  el.card3d.style.setProperty('--ry', clamp(px * 22, -24, 24).toFixed(1) + 'deg');
  el.card3d.style.setProperty('--rx', clamp(-py * 22, -24, 24).toFixed(1) + 'deg');
});
['pointerleave', 'pointerup', 'pointercancel'].forEach((n) => el.stage.addEventListener(n, () => {
  el.card3d.style.setProperty('--ry', '0deg');
  el.card3d.style.setProperty('--rx', '0deg');
}));

// Presence
let lastPresenceSnap = null;
function renderPresence(snap) {
  lastPresenceSnap = snap;
  document.querySelectorAll('[data-online-pill]').forEach((pill) => {
    const txt = pill.querySelector('[data-online-text]');
    if (!snap.online) {
      pill.classList.add('is-offline');
      if (txt) txt.textContent = T('presence.offline');
    } else {
      pill.classList.remove('is-offline');
      if (txt) txt.textContent = T('presence.inGame', { n: snap.roomCount, total: snap.total });
    }
  });
}
if (window.Presence) {
  const p = window.Presence.create({ room: GAME_ID });
  p.subscribe(renderPresence);
}

// PWA Install
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
  refreshDemoGateUI();
});
window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  el.installProg.classList.remove('show');
  if (!(el.downloadScreen && el.downloadScreen.classList.contains('show'))) {
    showOnly('installed');
  }
  refreshDemoGateUI();
});
try {
  const mq = window.matchMedia('(display-mode: standalone)');
  const onChange = () => { refreshDemoGateUI(); if (isStandalone()) tryLockOrientation(); };
  if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
} catch (e) {}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function animateBar(ms) {
  const t0 = performance.now();
  el.barFill.style.width = '0%';
  el.barTitle.textContent = T('bar.load');
  for (;;) {
    const k = clamp((performance.now() - t0) / ms, 0, 1);
    el.barFill.style.width = (k * 100).toFixed(0) + '%';
    if (k > 0.5) el.barTitle.textContent = T('bar.install');
    if (k >= 1) break;
    await sleep(40);
  }
}
async function runInstall() {
  const dp = deferredPrompt;
  showOnly('installProg');
  await animateBar(900);
  el.installProg.classList.remove('show');
  if (state === 'over') el.over.classList.add('show'); else el.menu.classList.add('show');
  try { await dp.prompt(); await dp.userChoice; } catch (e) { toast(T('toast.installFail')); }
  deferredPrompt = null;
}
function triggerInstallFlow(skipConfirm) {
  if (isStandalone()) return;
  if (window.InstallUI) {
    window.InstallUI.start({
      appId: GAME_ID,
      title: 'Neon Pulse',
      skipConfirm: !!skipConfirm,
      onInstalled: () => { refreshDemoGateUI(); }
    });
    return;
  }
  if (deferredPrompt) runInstall();
  else if (isIOS && el.iosGuide && el.iosGuide.showModal) el.iosGuide.showModal();
  else if (el.manualGuide && el.manualGuide.showModal) el.manualGuide.showModal();
  else toast(T('toast.installManual'));
}
onTap(el.btnInstall, () => triggerInstallFlow(false));
onTap(el.btnMenuInstallBig, () => triggerInstallFlow(false));
onTap(el.btnOverInstallBig, () => triggerInstallFlow(false));
onTap(el.btnDlDownload, () => triggerInstallFlow(true));
onTap(el.btnDlPlay, startRun);

function boot() {
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 120));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);
  el.menuBest.textContent = best;
  refreshDemoGateUI();
  if (window.DemoGate) {
    window.DemoGate.syncDemoUsed(GAME_ID).then((used) => { if (used) refreshDemoGateUI(); });
  }
  if (isStandalone()) { body.classList.add('standalone'); tryLockOrientation(); }
  requestAnimationFrame((t) => { last = t; frame(t); });

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  }
  const wantDownload = /[?&](download|autoinstall)=1/.test(location.search);
  const canPlay = window.DemoGate ? window.DemoGate.canPlay(GAME_ID) : true;
  if (wantDownload || (!isStandalone() && !canPlay)) {
    showOnly('downloadScreen');
  }
}
boot();
})();
