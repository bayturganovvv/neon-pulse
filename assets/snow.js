/* Interactive Realistic Crystalline Snowfall + Multi-Ledge Accumulation + Touch & Shake Physics
   - Draws 130+ crisp 6-pointed crystalline snowflakes (not plain circles!).
   - Accumulates snow caps simultaneously on ALL visible [data-snow-ledge] elements (bottom dock + download/play buttons).
   - Touching/swiping or tilting/shaking the phone drops the snow off naturally! */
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
  let W = 360, H = 640, DPR = 1;
  const flakes = [];
  const bursts = [];
  const FLAKE_COUNT = 132;
  const STEP = 6;

  // Map<Element, { pile: number[], rect: DOMRect }>
  const ledgeMap = new WeakMap();
  let activeLedges = [];

  let windTilt = 0;
  let shakeEnergy = 0;
  let lastAcc = { x: 0, y: 0, z: 0, init: false };
  let motionRequested = false;

  // Pre-render 4 distinct realistic 6-pointed snowflake crystal sprites for fast 60fps rendering
  const sprites = [0, 1, 2, 3].map((variant) => {
    const s = 44;
    const c = document.createElement('canvas');
    c.width = s; c.height = s;
    const g = c.getContext('2d');
    const cx = s / 2, cy = s / 2;

    // Soft radial frost halo
    const rg = g.createRadialGradient(cx, cy, 0, cx, cy, s * 0.48);
    rg.addColorStop(0, 'rgba(255, 255, 255, 0.72)');
    rg.addColorStop(0.35, 'rgba(224, 242, 254, 0.25)');
    rg.addColorStop(1, 'rgba(224, 242, 254, 0)');
    g.fillStyle = rg;
    g.fillRect(0, 0, s, s);

    g.translate(cx, cy);
    g.strokeStyle = '#F8FAFC';
    g.lineCap = 'round';

    const armLen = variant === 0 ? 15 : (variant === 1 ? 13 : (variant === 2 ? 16 : 12));
    for (let k = 0; k < 6; k++) {
      g.save();
      g.rotate((k * TAU) / 6);

      // Main crystalline spine
      g.lineWidth = variant === 3 ? 1.8 : 1.45;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -armLen);
      g.stroke();

      // Inner V-branches
      g.lineWidth = 1.15;
      const b1 = armLen * 0.42;
      const l1 = armLen * (variant === 2 ? 0.34 : 0.28);
      g.beginPath();
      g.moveTo(0, -b1); g.lineTo(-l1, -b1 - l1 * 0.78);
      g.moveTo(0, -b1); g.lineTo(l1, -b1 - l1 * 0.78);
      g.stroke();

      // Outer V-branches
      const b2 = armLen * 0.72;
      const l2 = armLen * (variant === 1 ? 0.26 : 0.2);
      g.beginPath();
      g.moveTo(0, -b2); g.lineTo(-l2, -b2 - l2 * 0.75);
      g.moveTo(0, -b2); g.lineTo(l2, -b2 - l2 * 0.75);
      g.stroke();

      // Hexagonal tip crystal on variant 0 & 2
      if (variant === 0 || variant === 2) {
        g.fillStyle = '#FFFFFF';
        g.beginPath();
        g.arc(0, -armLen, 1.35, 0, TAU);
        g.fill();
      }
      g.restore();
    }

    // Center ice star
    g.fillStyle = '#FFFFFF';
    g.beginPath();
    g.arc(0, 0, 1.9, 0, TAU);
    g.fill();

    return c;
  });

  function resize() {
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * DPR);
    cv.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  function spawnFlake(randomY) {
    const depth = 0.45 + Math.random() * 0.85;
    return {
      x: Math.random() * W,
      y: randomY ? Math.random() * H : -18 - Math.random() * 60,
      size: 7 + depth * 11, // crisp 12–21px crystal sprites
      vy: 22 + depth * 38,
      vx: (Math.random() - 0.5) * 16,
      rot: Math.random() * TAU,
      vrot: (Math.random() - 0.5) * 1.4,
      phase: Math.random() * TAU,
      alpha: 0.42 + depth * 0.45,
      sprite: sprites[(Math.random() * sprites.length) | 0]
    };
  }
  for (let i = 0; i < FLAKE_COUNT; i++) flakes.push(spawnFlake(true));

  function collectActiveLedges() {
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
      if (clientY < r.top - 32 || clientY > r.bottom + 12) continue;
      if (clientX < r.left - radiusPx || clientX > r.right + radiusPx) continue;

      const cCenter = (clientX - r.left) / STEP;
      const cRad = Math.ceil(radiusPx / STEP);
      for (let i = Math.max(0, Math.floor(cCenter - cRad)); i <= Math.min(pile.length - 1, Math.ceil(cCenter + cRad)); i++) {
        const dist = Math.abs(i - cCenter);
        if (dist <= cRad && pile[i] > 0.25) {
          const drop = pile[i] * (1 - dist / (cRad + 0.5));
          pile[i] = Math.max(0, pile[i] - drop * 1.2);
          if (bursts.length < 240) {
            bursts.push({
              x: r.left + i * STEP + Math.random() * STEP,
              y: r.top - drop * 0.5,
              vx: (Math.random() - 0.5) * 95 + (i - cCenter) * 14,
              vy: -25 - Math.random() * 55,
              size: 5 + Math.random() * 6,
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
      flakes[i].vx += (Math.random() - 0.5) * 180 * power;
      flakes[i].vy += (Math.random() - 0.3) * 40 * power;
    }
    for (let k = 0; k < activeLedges.length; k++) {
      const L = activeLedges[k];
      const r = L.rect;
      const pile = L.pile;
      for (let i = 0; i < pile.length; i++) {
        if (pile[i] > 0.45 && Math.random() < 0.78) {
          const drop = pile[i] * (0.5 + Math.random() * 0.5);
          pile[i] = Math.max(0, pile[i] - drop);
          if (bursts.length < 260 && i % 2 === 0) {
            bursts.push({
              x: r.left + i * STEP,
              y: r.top - drop,
              vx: (Math.random() - 0.5) * 145,
              vy: -30 - Math.random() * 70,
              size: 5 + Math.random() * 7,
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
      knockSnowAt(e.clientX, e.clientY, 30);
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
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = reduce ? 0 : Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (reduce) return;

    collectActiveLedges();
    shakeEnergy = Math.max(0, shakeEnergy - dt * 1.8);

    // Smooth & tilt-slide all active snow ledges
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

    // Update & draw realistic rotating crystalline snowflakes
    for (let i = 0; i < flakes.length; i++) {
      const f = flakes[i];
      f.phase += dt * 1.8;
      f.rot += f.vrot * dt;
      const wind = windTilt * 95 + Math.sin(f.phase) * 18 + shakeEnergy * (Math.random() - 0.5) * 40;
      f.vx += (wind - f.vx) * Math.min(1, dt * 2.5);
      f.x += f.vx * dt;
      f.y += f.vy * dt;

      if (f.x < -20) f.x = W + 16;
      if (f.x > W + 20) f.x = -16;

      // Check landing on ANY visible snow ledge (buttons & bottom dock)
      let landed = false;
      for (let k = 0; k < activeLedges.length; k++) {
        const L = activeLedges[k];
        const r = L.rect;
        if (f.x >= r.left + 4 && f.x <= r.right - 4 && f.y >= r.top - 2 && f.y <= r.top + 10) {
          const idx = Math.floor((f.x - r.left) / STEP);
          const pile = L.pile;
          if (idx >= 0 && idx < pile.length && pile[idx] < 11) {
            pile[idx] = Math.min(11, pile[idx] + 1.4);
            if (idx > 0) pile[idx - 1] = Math.min(11, pile[idx - 1] + 0.7);
            if (idx < pile.length - 1) pile[idx + 1] = Math.min(11, pile[idx + 1] + 0.7);
            landed = true;
            break;
          }
        }
      }

      if (landed || f.y > H + 20) {
        flakes[i] = spawnFlake(false);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = f.alpha;
      ctx.translate(f.x, f.y);
      ctx.rotate(f.rot);
      ctx.drawImage(f.sprite, -f.size * 0.5, -f.size * 0.5, f.size, f.size);
      ctx.restore();
    }

    // Render snow caps on top of every visible ledge (dock + download/play buttons)
    for (let k = 0; k < activeLedges.length; k++) {
      const L = activeLedges[k];
      const r = L.rect;
      const pile = L.pile;
      if (pile.length < 3) continue;
      let hasSnow = false;
      for (let i = 0; i < pile.length; i++) { if (pile[i] > 0.18) { hasSnow = true; break; } }
      if (!hasSnow) continue;

      ctx.save();
      ctx.globalAlpha = 0.94;
      ctx.beginPath();
      const x0 = r.left + 10;
      const xEnd = r.right - 10;
      const yBase = r.top + 2.5;
      ctx.moveTo(x0, yBase);
      for (let i = 0; i < pile.length; i++) {
        const px = Math.min(xEnd, Math.max(x0, r.left + i * STEP + STEP * 0.5));
        const edgeFade = Math.min(1, i / 2.5, (pile.length - 1 - i) / 2.5);
        ctx.lineTo(px, yBase - pile[i] * edgeFade);
      }
      ctx.lineTo(xEnd, yBase);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, yBase - 12, 0, yBase + 3);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.55, '#E0F2FE');
      grad.addColorStop(1, 'rgba(125, 211, 252, 0.5)');
      ctx.fillStyle = grad;
      ctx.shadowColor = 'rgba(186, 230, 253, 0.75)';
      ctx.shadowBlur = 7;
      ctx.fill();
      ctx.restore();
    }

    // Dislodged falling snow crystals
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      b.vy += 260 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += 3 * dt;
      b.life -= dt * 1.35;
      if (b.life <= 0 || b.y > H + 14) { bursts.splice(i, 1); continue; }
      ctx.save();
      ctx.globalAlpha = Math.max(0, b.life);
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      ctx.drawImage(sprites[0], -b.size * 0.5, -b.size * 0.5, b.size, b.size);
      ctx.restore();
    }
  }

  requestAnimationFrame(frame);
})();
