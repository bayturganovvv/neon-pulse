/* Interactive Lightweight Crystalline Snowfall (Zero-Lag 60fps Edition)
   - Draws 72 pre-rendered 6-pointed crystalline snowflakes at DPR=1 for zero GPU bottleneck.
   - Accumulates snow caps on [data-snow-ledge] elements using cached rects (no per-frame reflow!).
   - Touching/swiping or tilting/shaking drops snow off naturally. */
(() => {
  'use strict';
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const cv = document.createElement('canvas');
  cv.id = 'snowLayer';
  cv.setAttribute('aria-hidden', 'true');
  cv.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:45;';
  document.body.appendChild(cv);
  const ctx = cv.getContext('2d');
  if (!ctx) return;

  const TAU = Math.PI * 2;
  let W = 360, H = 640;
  const flakes = [];
  const bursts = [];
  const FLAKE_COUNT = 72;
  const STEP = 8;

  const ledgeMap = new WeakMap();
  let activeLedges = [];
  let ledgesDirty = true;

  let windTilt = 0;
  let shakeEnergy = 0;
  let lastAcc = { x: 0, y: 0, z: 0, init: false };
  let motionRequested = false;

  // Pre-render 4 crisp 6-pointed crystalline sprites once at startup
  const sprites = [0, 1, 2, 3].map((variant) => {
    const s = 36;
    const c = document.createElement('canvas');
    c.width = s; c.height = s;
    const g = c.getContext('2d');
    const cx = s / 2, cy = s / 2;

    const rg = g.createRadialGradient(cx, cy, 0, cx, cy, s * 0.46);
    rg.addColorStop(0, 'rgba(255, 255, 255, 0.7)');
    rg.addColorStop(0.4, 'rgba(224, 242, 254, 0.22)');
    rg.addColorStop(1, 'rgba(224, 242, 254, 0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, s, s);

    g.translate(cx, cy);
    g.strokeStyle = '#F8FAFC';
    g.lineCap = 'round';

    const armLen = variant === 0 ? 12 : (variant === 1 ? 10.5 : (variant === 2 ? 13 : 9.5));
    for (let k = 0; k < 6; k++) {
      g.save();
      g.rotate((k * TAU) / 6);
      g.lineWidth = variant === 3 ? 1.5 : 1.2;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -armLen);
      g.stroke();

      g.lineWidth = 1.0;
      const b1 = armLen * 0.44;
      const l1 = armLen * 0.28;
      g.beginPath();
      g.moveTo(0, -b1); g.lineTo(-l1, -b1 - l1 * 0.78);
      g.moveTo(0, -b1); g.lineTo(l1, -b1 - l1 * 0.78);
      g.stroke();

      const b2 = armLen * 0.72;
      const l2 = armLen * 0.22;
      g.beginPath();
      g.moveTo(0, -b2); g.lineTo(-l2, -b2 - l2 * 0.75);
      g.moveTo(0, -b2); g.lineTo(l2, -b2 - l2 * 0.75);
      g.stroke();
      g.restore();
    }

    g.fillStyle = '#FFFFFF';
    g.beginPath();
    g.arc(0, 0, 1.6, 0, TAU);
    g.fill();
    return c;
  });

  function resize() {
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    cv.width = W;
    cv.height = H;
    ledgesDirty = true;
  }
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('scroll', () => { ledgesDirty = true; }, { capture: true, passive: true });
  document.addEventListener('click', () => { ledgesDirty = true; }, { passive: true });

  function spawnFlake(randomY) {
    const depth = 0.45 + Math.random() * 0.85;
    return {
      x: Math.random() * W,
      y: randomY ? Math.random() * H : -16 - Math.random() * 50,
      size: 6.5 + depth * 9.5,
      vy: 22 + depth * 36,
      vx: (Math.random() - 0.5) * 14,
      rot: Math.random() * TAU,
      vrot: (Math.random() - 0.5) * 1.2,
      phase: Math.random() * TAU,
      alpha: 0.4 + depth * 0.42,
      sprite: sprites[(Math.random() * sprites.length) | 0]
    };
  }
  for (let i = 0; i < FLAKE_COUNT; i++) flakes.push(spawnFlake(true));

  function collectActiveLedges() {
    ledgesDirty = false;
    const nodes = document.querySelectorAll('[data-snow-ledge]');
    const list = [];
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.offsetParent === null || n.hidden) continue;
      const scr = n.closest('.screen');
      if (scr && !scr.classList.contains('show')) continue;
      const r = n.getBoundingClientRect();
      if (r.width < 40 || r.height < 18 || r.top < 72 || r.top > H - 6) continue;

      let state = ledgeMap.get(n);
      const cols = Math.max(4, Math.ceil(r.width / STEP));
      if (!state) {
        state = { pile: new Array(cols).fill(0), rect: r };
        ledgeMap.set(n, state);
      } else {
        if (state.pile.length !== cols) {
          const next = new Array(cols).fill(0);
          for (let j = 0; j < Math.min(cols, state.pile.length); j++) next[j] = state.pile[j];
          state.pile = next;
        }
        state.rect = r;
      }
      list.push(state);
    }
    activeLedges = list;
  }

  function knockSnowAt(clientX, clientY, radiusPx) {
    for (let k = 0; k < activeLedges.length; k++) {
      const L = activeLedges[k];
      const r = L.rect;
      const pile = L.pile;
      if (clientY < r.top - 30 || clientY > r.bottom + 12) continue;
      if (clientX < r.left - radiusPx || clientX > r.right + radiusPx) continue;

      const cCenter = (clientX - r.left) / STEP;
      const cRad = Math.ceil(radiusPx / STEP);
      for (let i = Math.max(0, Math.floor(cCenter - cRad)); i <= Math.min(pile.length - 1, Math.ceil(cCenter + cRad)); i++) {
        const dist = Math.abs(i - cCenter);
        if (dist <= cRad && pile[i] > 0.25) {
          const drop = pile[i] * (1 - dist / (cRad + 0.5));
          pile[i] = Math.max(0, pile[i] - drop * 1.2);
          if (bursts.length < 120) {
            bursts.push({
              x: r.left + i * STEP + Math.random() * STEP,
              y: r.top - drop * 0.5,
              vx: (Math.random() - 0.5) * 90 + (i - cCenter) * 14,
              vy: -24 - Math.random() * 50,
              size: 5 + Math.random() * 5,
              rot: Math.random() * TAU,
              life: 1
            });
          }
        }
      }
    }
  }

  function shakeOffAllSnow(power) {
    for (let i = 0; i < flakes.length; i++) {
      flakes[i].vx += (Math.random() - 0.5) * 170 * power;
      flakes[i].vy += (Math.random() - 0.3) * 35 * power;
    }
    for (let k = 0; k < activeLedges.length; k++) {
      const L = activeLedges[k];
      const r = L.rect;
      const pile = L.pile;
      for (let i = 0; i < pile.length; i++) {
        if (pile[i] > 0.45 && Math.random() < 0.78) {
          const drop = pile[i] * (0.5 + Math.random() * 0.5);
          pile[i] = Math.max(0, pile[i] - drop);
          if (bursts.length < 140 && i % 2 === 0) {
            bursts.push({
              x: r.left + i * STEP,
              y: r.top - drop,
              vx: (Math.random() - 0.5) * 140,
              vy: -28 - Math.random() * 65,
              size: 5 + Math.random() * 6,
              rot: Math.random() * TAU,
              life: 1
            });
          }
        }
      }
    }
  }

  document.addEventListener('pointerdown', (e) => {
    knockSnowAt(e.clientX, e.clientY, 34);
    if (!motionRequested) {
      motionRequested = true;
      try {
        if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') {
          DeviceMotionEvent.requestPermission().catch(() => {});
        }
        if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
          DeviceOrientationEvent.requestPermission().catch(() => {});
        }
      } catch (err) { /* ignore */ }
    }
  }, { passive: true });

  document.addEventListener('pointermove', (e) => {
    if (e.buttons > 0 || e.pointerType === 'touch') {
      knockSnowAt(e.clientX, e.clientY, 28);
    }
  }, { passive: true });

  window.addEventListener('deviceorientation', (e) => {
    if (typeof e.gamma === 'number') windTilt = Math.max(-1, Math.min(1, e.gamma / 35));
  }, { passive: true });

  window.addEventListener('devicemotion', (e) => {
    const a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || a.x == null) return;
    if (!lastAcc.init) {
      lastAcc = { x: a.x, y: a.y || 0, z: a.z || 0, init: true };
      return;
    }
    const mag = Math.hypot(a.x - lastAcc.x, (a.y || 0) - lastAcc.y, (a.z || 0) - lastAcc.z);
    lastAcc = { x: a.x, y: a.y || 0, z: a.z || 0, init: true };
    if (mag > 4.2) {
      shakeEnergy = Math.min(2, shakeEnergy + (mag - 4.2) * 0.14);
      if (mag > 8.5) shakeOffAllSnow(Math.min(1.5, mag / 12));
    }
  }, { passive: true });

  let last = performance.now();
  let lastCollect = 0;

  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    const dt = reduce ? 0 : Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;

    ctx.clearRect(0, 0, W, H);
    if (reduce) return;

    if (ledgesDirty || (now - lastCollect > 600)) {
      lastCollect = now;
      collectActiveLedges();
    }
    shakeEnergy = Math.max(0, shakeEnergy - dt * 1.8);

    // Smooth & tilt-slide snow piles
    for (let k = 0; k < activeLedges.length; k++) {
      const pile = activeLedges[k].pile;
      if (pile.length > 2) {
        for (let i = 1; i < pile.length - 1; i++) {
          pile[i] = (pile[i - 1] + pile[i] * 4 + pile[i + 1]) / 6;
        }
        if (Math.abs(windTilt) > 0.45) {
          const slideRate = Math.abs(windTilt) * 1.5 * dt;
          for (let i = 0; i < pile.length; i++) pile[i] = Math.max(0, pile[i] - slideRate);
        }
      }
    }

    // Flakes without per-flake save()/restore()
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.phase += dt * 1.8;
      f.rot += f.vrot * dt;
      const wind = windTilt * 90 + Math.sin(f.phase) * 16 + shakeEnergy * (Math.random() - 0.5) * 35;
      f.vx += (wind - f.vx) * Math.min(1, dt * 2.5);
      f.x += f.vx * dt;
      f.y += f.vy * dt;

      if (f.x < -20) f.x = W + 16;
      if (f.x > W + 20) f.x = -16;

      let landed = false;
      for (let k = 0; k < activeLedges.length; k++) {
        const L = activeLedges[k];
        const r = L.rect;
        if (f.x >= r.left + 4 && f.x <= r.right - 4 && f.y >= r.top - 2 && f.y <= r.top + 10) {
          const idx = Math.floor((f.x - r.left) / STEP);
          const pile = L.pile;
          if (idx >= 0 && idx < pile.length && pile[idx] < 10) {
            pile[idx] = Math.min(10, pile[idx] + 1.5);
            if (idx > 0) pile[idx - 1] = Math.min(10, pile[idx - 1] + 0.75);
            if (idx < pile.length - 1) pile[idx + 1] = Math.min(10, pile[idx + 1] + 0.75);
            landed = true;
            break;
          }
        }
      }

      if (landed || f.y > H + 20) {
        flakes[i] = spawnFlake(false);
        continue;
      }

      const cos = Math.cos(f.rot);
      const sin = Math.sin(f.rot);
      ctx.globalAlpha = f.alpha;
      ctx.setTransform(cos, sin, -sin, cos, f.x, f.y);
      ctx.drawImage(f.sprite, -f.size * 0.5, -f.size * 0.5, f.size, f.size);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);

    // Fast snow caps (no shadowBlur or per-frame gradient allocations)
    for (let k = 0; k < activeLedges.length; k++) {
      const L = activeLedges[k];
      const r = L.rect;
      const pile = L.pile;
      if (pile.length < 3) continue;
      let hasSnow = false;
      for (let i = 0; i < pile.length; i++) { if (pile[i] > 0.2) { hasSnow = true; break; } }
      if (!hasSnow) continue;

      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      const x0 = r.left + 10;
      const xEnd = r.right - 10;
      const yBase = r.top + 2;
      ctx.moveTo(x0, yBase);
      for (let i = 0; i < pile.length; i++) {
        const px = Math.min(xEnd, Math.max(x0, r.left + i * STEP + STEP * 0.5));
        const edgeFade = Math.min(1, i / 2.2, (pile.length - 1 - i) / 2.2);
        ctx.lineTo(px, yBase - pile[i] * edgeFade);
      }
      ctx.lineTo(xEnd, yBase);
      ctx.closePath();
      ctx.fillStyle = '#F0F9FF';
      ctx.fill();
    }

    // Dislodged falling crystals
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      b.vy += 260 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += 3 * dt;
      b.life -= dt * 1.4;
      if (b.life <= 0 || b.y > H + 14) { bursts.splice(i, 1); continue; }
      const cos = Math.cos(b.rot);
      const sin = Math.sin(b.rot);
      ctx.globalAlpha = Math.max(0, b.life);
      ctx.setTransform(cos, sin, -sin, cos, b.x, b.y);
      ctx.drawImage(sprites[0], -b.size * 0.5, -b.size * 0.5, b.size, b.size);
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
  }

  requestAnimationFrame(frame);
})();
