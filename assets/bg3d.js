/* Shared 3D Winter Neon Perspective Background Engine (canvas #bg3d)
   Includes: 3D perspective aurora grid, floating 3D crystals, and decorated 3D Christmas trees! */
(() => {
  'use strict';
  const canvas = document.getElementById('bg3d');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const TAU = Math.PI * 2;
  let W = 360, H = 640, DPR = 1;
  let hueA = 195, hueB = 335;
  let pulseStr = 0, pulseHue = 195;
  let tiltX = 0, tiltY = 0, targetTiltX = 0, targetTiltY = 0;

  // 3D Starfield / Frost Dust
  const stars = [];
  for (let i = 0; i < 68; i++) {
    stars.push({
      x: (Math.random() - 0.5) * 16,
      y: (Math.random() - 0.5) * 12,
      z: 1 + Math.random() * 16,
      hue: i % 3 === 0 ? 195 : (i % 3 === 1 ? 155 : 45),
      size: 1 + Math.random() * 1.9
    });
  }

  // 3D Decorated Christmas Trees lining the left & right sides of the perspective road
  const trees = [];
  const TREE_PAIRS = 6;
  const Z_NEAR = 1.2, Z_FAR = 16.5;
  for (let i = 0; i < TREE_PAIRS; i++) {
    const zBase = Z_NEAR + (i / TREE_PAIRS) * (Z_FAR - Z_NEAR);
    trees.push({ side: -1, xOff: -2.45 - (i % 2) * 0.55, z: zBase, phase: i * 1.1 });
    trees.push({ side: 1, xOff: 2.45 + (i % 2) * 0.55, z: zBase + 1.2, phase: i * 1.7 + 0.6 });
  }

  // 3D Polyhedra (Ice Crystals)
  const OCTA_V = [[0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1]];
  const OCTA_E = [[0, 2], [0, 3], [0, 4], [0, 5], [1, 2], [1, 3], [1, 4], [1, 5], [2, 4], [4, 3], [3, 5], [5, 2]];

  function resize() {
    W = Math.max(1, window.innerWidth);
    H = Math.max(1, window.innerHeight);
    DPR = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  window.addEventListener('pointermove', (e) => {
    targetTiltX = ((e.clientX / W) - 0.5) * 0.45;
    targetTiltY = ((e.clientY / H) - 0.5) * 0.3;
  }, { passive: true });

  // Subtle tilt reaction on mobile orientation
  window.addEventListener('deviceorientation', (e) => {
    if (typeof e.gamma === 'number') {
      targetTiltX = Math.max(-0.4, Math.min(0.4, e.gamma / 70));
    }
  }, { passive: true });

  function rot3(p, rx, ry, rz) {
    const x = p[0], y = p[1], z = p[2];
    const cy = Math.cos(ry), sy = Math.sin(ry);
    const x1 = x * cy - z * sy, z1 = x * sy + z * cy;
    const cx = Math.cos(rx), sx = Math.sin(rx);
    const y2 = y * cx - z1 * sx, z2 = y * sx + z1 * cx;
    const cz = Math.cos(rz), sz = Math.sin(rz);
    return [x1 * cz - y2 * sz, x1 * sz + y2 * cz, z2];
  }

  function project(x, y, z, fov, cx, cy) {
    if (z <= 0.15) return null;
    const s = fov / z;
    return [cx + x * s, cy + y * s, s];
  }

  function drawWire(verts, edges, ox, oy, oz, rx, ry, rz, scale, fov, cx, cy, color, alpha, lw) {
    const pts = verts.map((v) => {
      const r = rot3([v[0] * scale, v[1] * scale, v[2] * scale], rx, ry, rz);
      return project(r[0] + ox, r[1] + oy, r[2] + oz, fov, cx, cy);
    });
    ctx.save();
    ctx.strokeStyle = color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i < edges.length; i++) {
      const a = pts[edges[i][0]], b = pts[edges[i][1]];
      if (!a || !b) continue;
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  function drawTree3D(tree, floorY, fov, vanishX, horizonY, tAcc) {
    const worldX = tree.xOff - tiltX * 1.4;
    const base = project(worldX, floorY, tree.z, fov, vanishX, horizonY);
    if (!base) return;
    const [bx, by, sc] = base;
    if (bx < -160 || bx > W + 160) return;

    const depthFade = Math.max(0, Math.min(1, 1 - (tree.z - Z_NEAR) / (Z_FAR - Z_NEAR)));
    const alpha = Math.pow(depthFade, 0.75) * 0.92;
    if (alpha < 0.04) return;

    const h = sc * 1.95; // tree height in px
    const w = sc * 0.92; // half-width at bottom tier

    ctx.save();
    ctx.globalAlpha = alpha;

    // Trunk
    ctx.fillStyle = '#78350F';
    ctx.fillRect(bx - w * 0.11, by - h * 0.14, w * 0.22, h * 0.14);

    // 3 Glowing Pine Tiers with Snow Rim
    const tiers = [
      { yTop: by - h * 0.56, yBot: by - h * 0.13, hw: w * 0.95, fill: 'rgba(16, 185, 129, 0.22)', stroke: '#34D399' },
      { yTop: by - h * 0.79, yBot: by - h * 0.37, hw: w * 0.74, fill: 'rgba(16, 185, 129, 0.28)', stroke: '#6EE7B7' },
      { yTop: by - h * 0.98, yBot: by - h * 0.60, hw: w * 0.50, fill: 'rgba(52, 211, 153, 0.34)', stroke: '#A7F3D0' }
    ];
    ctx.lineJoin = 'round';
    for (let i = 0; i < tiers.length; i++) {
      const tr = tiers[i];
      ctx.beginPath();
      ctx.moveTo(bx, tr.yTop);
      ctx.lineTo(bx + tr.hw, tr.yBot);
      ctx.lineTo(bx - tr.hw, tr.yBot);
      ctx.closePath();
      ctx.fillStyle = tr.fill;
      ctx.fill();
      ctx.lineWidth = Math.max(1, sc * 0.025);
      ctx.strokeStyle = tr.stroke;
      ctx.stroke();

      // Subtle snow frost tip on each tier
      ctx.beginPath();
      ctx.moveTo(bx, tr.yTop);
      ctx.lineTo(bx + tr.hw * 0.32, tr.yTop + (tr.yBot - tr.yTop) * 0.32);
      ctx.lineTo(bx - tr.hw * 0.32, tr.yTop + (tr.yBot - tr.yTop) * 0.32);
      ctx.closePath();
      ctx.fillStyle = 'rgba(224, 242, 254, 0.42)';
      ctx.fill();
    }

    // Twinkling Garland Ornaments
    const bulbCols = ['#FF2E93', '#FBBF24', '#38BDF8', '#FB7185', '#A78BFA'];
    const bulbPts = [
      [-0.45, 0.24], [0.35, 0.22], [-0.1, 0.30],
      [-0.32, 0.48], [0.28, 0.46], [0.02, 0.54],
      [-0.18, 0.70], [0.16, 0.72]
    ];
    const rBulb = Math.max(1.3, sc * 0.048);
    for (let i = 0; i < bulbPts.length; i++) {
      const blink = 0.45 + 0.55 * Math.sin(tAcc * 3.6 + tree.phase + i * 1.4);
      const ox = bx + bulbPts[i][0] * w;
      const oy = by - bulbPts[i][1] * h;
      ctx.globalAlpha = alpha * blink;
      ctx.fillStyle = bulbCols[i % bulbCols.length];
      ctx.beginPath();
      ctx.arc(ox, oy, rBulb, 0, TAU);
      ctx.fill();
    }

    // Golden Top Star
    ctx.globalAlpha = alpha;
    const starY = by - h * 1.02;
    const starR = Math.max(2, sc * 0.085);
    ctx.fillStyle = '#FDE047';
    ctx.beginPath();
    for (let s = 0; s < 10; s++) {
      const ang = -Math.PI / 2 + (s * Math.PI) / 5;
      const rr = s % 2 === 0 ? starR : starR * 0.42;
      const sx = bx + Math.cos(ang) * rr;
      const sy = starY + Math.sin(ang) * rr;
      if (s === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
    }
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  let last = performance.now();
  let tAcc = 0;

  function renderFrame(now) {
    const dt = reduce ? 0 : Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    tAcc += dt;
    pulseStr = Math.max(0, pulseStr - dt * 2.2);
    tiltX += (targetTiltX - tiltX) * Math.min(1, dt * 4);
    tiltY += (targetTiltY - tiltY) * Math.min(1, dt * 4);

    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#07070D';
    ctx.fillRect(0, 0, W, H);

    const fov = Math.min(W, H) * 0.85;
    const horizonY = H * (0.41 + tiltY * 0.14);
    const vanishX = W * (0.5 + tiltX * 0.18);

    // Winter Aurora Glow
    const g1 = ctx.createRadialGradient(vanishX, horizonY, 0, vanishX, horizonY, Math.max(W, H) * 0.78);
    const activeHue = pulseStr > 0.1 ? pulseHue : hueA;
    g1.addColorStop(0, `hsla(${activeHue}, 95%, 45%, ${(0.18 + pulseStr * 0.14).toFixed(3)})`);
    g1.addColorStop(0.45, `hsla(${hueB}, 85%, 36%, ${(0.09 + pulseStr * 0.06).toFixed(3)})`);
    g1.addColorStop(1, 'rgba(7, 7, 13, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    // 3D Perspective Floor Grid
    ctx.save();
    const floorY = 2.3;
    const speedZ = tAcc * 2.1;

    ctx.lineWidth = 1;
    for (let gx = -9; gx <= 9; gx++) {
      const worldX = gx * 0.95 - tiltX * 1.4;
      const p1 = project(worldX, floorY, 1.0, fov, vanishX, horizonY);
      const p2 = project(worldX, floorY, 16.0, fov, vanishX, horizonY);
      if (!p1 || !p2) continue;
      const fade = 1 - Math.min(1, Math.abs(gx) / 10);
      ctx.strokeStyle = `hsla(${hueA}, 95%, 65%, ${(0.17 * fade + pulseStr * 0.12).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(p1[0], p1[1]);
      ctx.lineTo(p2[0], p2[1]);
      ctx.stroke();
    }

    const steps = 14;
    for (let i = 0; i < steps; i++) {
      const z = 1.0 + ((i - (speedZ % 1) + steps) % steps) * (15.0 / steps);
      const left = project(-10, floorY, z, fov, vanishX, horizonY);
      const right = project(10, floorY, z, fov, vanishX, horizonY);
      if (!left || !right) continue;
      const depthAlpha = Math.pow(1 - (z - 1.0) / 15.0, 1.4);
      ctx.strokeStyle = `hsla(${hueB}, 95%, 66%, ${(depthAlpha * 0.22 + pulseStr * 0.12).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(left[0], left[1]);
      ctx.lineTo(right[0], right[1]);
      ctx.stroke();
    }
    ctx.restore();

    // Update & Draw 3D Decorated Christmas Trees (back-to-front painter sort)
    if (!reduce) {
      for (let i = 0; i < trees.length; i++) {
        trees[i].z -= dt * (2.1 + pulseStr * 2.0);
        if (trees[i].z < Z_NEAR) trees[i].z += (Z_FAR - Z_NEAR);
      }
    }
    const sortedTrees = trees.slice().sort((a, b) => b.z - a.z);
    for (let i = 0; i < sortedTrees.length; i++) {
      drawTree3D(sortedTrees[i], floorY, fov, vanishX, horizonY, tAcc);
    }

    // Floating 3D Ice Crystal Octahedra
    const bob1 = Math.sin(tAcc * 0.9) * 0.25;
    const bob2 = Math.cos(tAcc * 0.75) * 0.28;
    drawWire(OCTA_V, OCTA_E, -1.55 - tiltX * 0.8, -1.05 + bob1, 5.6, tAcc * 0.45, tAcc * 0.65, tAcc * 0.2, 0.58 + pulseStr * 0.1, fov, vanishX, horizonY, '#7DD3FC', 0.2 + pulseStr * 0.24, 1.2);
    drawWire(OCTA_V, OCTA_E, 1.65 - tiltX * 0.6, -0.8 + bob2, 6.8, -tAcc * 0.35, tAcc * 0.52, tAcc * 0.28, 0.5 + pulseStr * 0.1, fov, vanishX, horizonY, '#F9A8D4', 0.18 + pulseStr * 0.2, 1.2);

    // 3D Frost / Starfield Particles
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < stars.length; i++) {
      const s = stars[i];
      if (!reduce) {
        s.z -= dt * (2.2 + pulseStr * 3.0);
        if (s.z < 0.8) {
          s.z = 16;
          s.x = (Math.random() - 0.5) * 16;
          s.y = (Math.random() - 0.5) * 11;
        }
      }
      const p = project(s.x - tiltX * 1.2, s.y - tiltY * 1.2, s.z, fov, vanishX, horizonY);
      if (!p) continue;
      if (p[0] < -20 || p[0] > W + 20 || p[1] < -20 || p[1] > H + 20) continue;
      const depth = 1 - s.z / 16;
      const r = Math.max(0.7, s.size * (p[2] / 180));
      ctx.fillStyle = `hsla(${s.hue}, 100%, 78%, ${(depth * 0.68).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p[0], p[1], r, 0, TAU);
      ctx.fill();
    }
    ctx.restore();

    if (!reduce) requestAnimationFrame(renderFrame);
  }

  requestAnimationFrame(renderFrame);

  window.BG3D = {
    setTheme(a, b) {
      if (typeof a === 'number') hueA = a;
      if (typeof b === 'number') hueB = b;
    },
    pulse(hue, strength) {
      if (typeof hue === 'number') pulseHue = hue;
      pulseStr = Math.min(1, Math.max(pulseStr, strength || 0.7));
    }
  };
})();
