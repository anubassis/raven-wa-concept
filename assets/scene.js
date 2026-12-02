/* RAVENGO scene: a winding road that a diving raven dismantles as you scroll,
   then the raven assembles a vertiport where the road was. Canvas 2D, transforms only, no libraries. */
(function () {
  'use strict';

  var canvas = document.getElementById('scene-canvas');
  var bcanvas = document.getElementById('bird-canvas');
  var sceneEl = document.querySelector('.scene');
  if (!canvas || !canvas.getContext || !sceneEl) return;

  var ctx = canvas.getContext('2d', { alpha: false });
  var bctx = bcanvas && bcanvas.getContext ? bcanvas.getContext('2d') : null;
  var reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  var reduce = reduceMQ.matches;
  var noSmooth = document.documentElement.hasAttribute('data-nosmooth');

  var me = document.currentScript;
  var ver = me && me.src && me.src.indexOf('?') > -1 ? me.src.split('?')[1] : '';
  var sprite = new Image();
  var spriteReady = false;
  sprite.onload = function () { spriteReady = true; kick(); };
  sprite.src = 'assets/raven-dive.png' + (ver ? '?' + ver : '');

  /* ---------- constants ---------- */
  var N = 34;                 // road rows (far to near)
  var COLS = 5;               // shoulder, 3 lanes, shoulder
  var F = [-1.2, -1, -0.3333, 0.3333, 1, 1.2];
  var IMP = 0.34;             // dive progress at which the raven strikes
  var FALLSPAN = 0.46;        // crack, fall and fade length (in dive progress)
  var HEAD = 136 * Math.PI / 180;   // sprite head heading, unmirrored
  var HEAD_M = Math.PI - HEAD;      // sprite head heading, mirrored
  var GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789ABCDEF';
  var RAIN_FONT = '"Noto Sans Mono CJK JP", "Noto Sans CJK JP", "Source Code Pro", ui-monospace, monospace';

  /* ---------- state ---------- */
  var w = 0, h = 0, dpr = 1, mobile = false;
  var gaps = [], K = 1, destTop = 0, destH = 0, artTop = 0;
  var yH0 = 0, yH1 = 0, yH = 0, slotTop = 0, slotH = 0;
  var AMP = 0, HWN = 0, HWF = 0, PH0 = 0.4, PP = 5.4;
  var Y = [], CX = [], HW = [], Yf = [], CXf = [], HWf = [];
  var tiles = [], tileE = [], tileG = [];
  var dives = [], U = [], tg = [];
  var trees = [], ferns = [], tufts = [], rain = [];
  var scrollSmooth = 0, scrollTarget = 0, running = false, lastT = 0, now = 0;
  var birdDirty = false;
  var quoteEl = document.querySelector('.destination-line');
  var artEl = document.querySelector('.hero-art');
  var qa = [0, 0, 0, 0, 0, 0, 0, 0], qd = [0, 0, 0, 0, 0, 0, 0, 0];
  var pp = { x: 0, y: 0, a: 0 }, pg = { x: 0, y: 0, a: 0 };

  /* ---------- helpers ---------- */
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOut(t) { return 1 - Math.pow(1 - t, 3); }
  function smooth(a, b, t) { t = clamp((t - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function parseHex(hex) {
    hex = hex.replace('#', '');
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
  }
  function lerpHex(a, b, t) {
    var A = parseHex(a), B = parseHex(b);
    return 'rgb(' + Math.round(lerp(A[0], B[0], t)) + ',' + Math.round(lerp(A[1], B[1], t)) + ',' + Math.round(lerp(A[2], B[2], t)) + ')';
  }
  function mixHex(a, b, t) {
    var A = parseHex(a), B = parseHex(b), o = '#', i, v;
    for (i = 0; i < 3; i++) { v = Math.round(lerp(A[i], B[i], t)); o += (v < 16 ? '0' : '') + v.toString(16); }
    return o;
  }
  function rgbaHex(hex, a) { var c = parseHex(hex); return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a + ')'; }

  /* ---------- measuring ---------- */
  function measure() {
    var sy0 = window.pageYOffset || 0, i, els, r;
    els = document.querySelectorAll('.gap');
    gaps = [];
    for (i = 0; i < els.length; i++) {
      r = els[i].getBoundingClientRect();
      gaps.push({ top: r.top + sy0, h: r.height });
    }
    var d = document.querySelector('.destination');
    if (d) { r = d.getBoundingClientRect(); destTop = r.top + sy0; destH = r.height; }
    if (artEl) { r = artEl.getBoundingClientRect(); artTop = r.top + sy0; }
  }

  function setHorizon() {
    yH0 = clamp(artTop + 0.30 * (h - artTop), 0.55 * h, 0.74 * h);
    yH1 = h * (mobile ? 0.40 : 0.43);
  }

  function geo(horizon, oy, ocx, ohw) {
    var bottom = h + 12, k, t, ph, sw;
    for (k = 0; k <= N; k++) {
      t = Math.pow(k / N, 1.4);
      oy[k] = horizon + (bottom - horizon) * t;
      ph = PH0 + PP * (1 - t * t);
      sw = Math.sin(ph) + 0.28 * Math.sin(2.3 * ph + 1.1);
      ocx[k] = w * 0.5 + AMP * t * sw;
      ohw[k] = w * (HWF + HWN * t);
    }
  }

  function makeCrack(rng) {
    var lines = [], i, j, pts, a, x, y;
    for (i = 0; i < 2; i++) {
      pts = [[0, 0]]; a = rng() * 6.283; x = 0; y = 0;
      for (j = 0; j < 3; j++) {
        a += (rng() - 0.5) * 1.4;
        x += Math.cos(a) * (0.16 + rng() * 0.12);
        y += Math.sin(a) * (0.2 + rng() * 0.14);
        pts.push([clamp(x, -0.55, 0.55), clamp(y, -0.55, 0.55)]);
      }
      lines.push(pts);
    }
    return lines;
  }

  function tileCenter(r, c, outGeo) {
    var o = outGeo || 0, yy, xx, hwv;
    var oy = o ? Yf : Y, ocx = o ? CXf : CX, ohw = o ? HWf : HW;
    yy = (oy[r] + oy[r + 1]) * 0.5;
    hwv = (ohw[r] + ohw[r + 1]) * 0.5;
    xx = (ocx[r] + ocx[r + 1]) * 0.5 + hwv * (F[c] + F[c + 1]) * 0.5;
    return { x: xx, y: yy, hw: hwv };
  }

  function buildWorld() {
    var rng = mulberry32(1051), i, r, c, k;
    AMP = w * (mobile ? 0.27 : 0.23);
    HWN = mobile ? 0.19 : 0.10;
    HWF = mobile ? 0.006 : 0.0035;
    setHorizon();
    geo(yH1, Yf, CXf, HWf);

    K = Math.max(1, gaps.length);
    var perm = [4, 1, 5, 2, 6, 0, 3], order = [];
    for (i = 0; i < perm.length; i++) if (perm[i] < K) order.push(perm[i]);
    while (order.length < K) order.push(order.length);
    var colC = [2, 1, 3, 2, 3, 1, 2];
    dives = []; U = []; tg = [];
    for (k = 0; k < K; k++) {
      dives.push({ row: (order[k] + 0.5) * N / K, col: colC[k % colC.length], side: (k % 2 === 0) ? 1 : -1 });
      U.push(0);
      tg.push({ x: 0, y: 0, t: 0, hw: 0 });
    }

    tiles = []; tileE = []; tileG = [];
    for (r = 0; r < N; r++) {
      for (c = 0; c < COLS; c++) {
        var bd = 1e9, bg = 0, dist;
        for (k = 0; k < K; k++) {
          dist = Math.abs(r + 0.5 - dives[k].row) + 1.05 * Math.abs(c - dives[k].col);
          if (dist < bd) { bd = dist; bg = k; }
        }
        tiles.push({
          g: bg, d: bd * 0.0105 + rng() * 0.02,
          vx: (rng() - 0.5) * 2, vy: 0.7 + rng() * 0.7,
          spin: (rng() - 0.5) * 3.6, dig: rng() < 0.5, s: rng(),
          crack: makeCrack(rng)
        });
        tileE.push(0); tileG.push(0);
      }
    }

    /* Forest */
    trees = []; ferns = []; tufts = []; rain = [];
    function fy(frac) { return yH1 + (h - yH1) * frac; }
    function addTree(x, y, ht, wid, delay, depth, tile) {
      trees.push({ x: x, y: y, h: ht, wid: wid, delay: delay, depth: depth, lean: (rng() - 0.5) * 0.12, seed: rng(), tile: tile });
    }
    for (i = 0; i < 16; i++) addTree((rng() * 0.42 + (i % 2) * 0.48) * w, fy(lerp(0.08, 0.33, rng())), 70 + rng() * 90, 36 + rng() * 28, 0.48 + rng() * 0.16, 0, -1);
    for (i = 0; i < 14; i++) addTree((i < 7 ? rng() * 0.30 : 0.70 + rng() * 0.30) * w, fy(lerp(0.57, 0.97, rng())), 160 + rng() * 180, 70 + rng() * 50, 0.52 + rng() * 0.18, 1, -1);
    var frames = [[0.02, 0.92], [0.10, 0.98], [0.18, 0.88], [0.82, 0.90], [0.90, 0.98], [0.97, 0.93]];
    for (i = 0; i < frames.length; i++) {
      addTree((frames[i][0] + (rng() - 0.5) * 0.03) * w, lerp(fy(0.79), h - 8, frames[i][1] * 0.4 + 0.4), 280 + rng() * 220, 110 + rng() * 70, 0.55 + i * 0.03 + rng() * 0.06, 2, -1);
    }
    for (i = 0; i < 22; i++) {
      r = 5 + Math.floor(rng() * (N - 7)); c = 1 + Math.floor(rng() * 3);
      var tc = tileCenter(r, c, 1), tt = clamp((tc.y - yH1) / (h + 12 - yH1), 0, 1);
      var ht = 26 + 150 * tt * (0.6 + rng() * 0.7);
      addTree(tc.x, tc.y, ht, ht * 0.5, 0, 1, r * COLS + c);
    }
    trees.sort(function (a, b) { return a.depth - b.depth || a.y - b.y; });

    for (i = 0; i < 14; i++) {
      var fl = i < 7;
      ferns.push({ x: fl ? rng() * w * 0.38 : w * 0.62 + rng() * w * 0.38, y: lerp(fy(0.77), h - 6, 0.4 + rng() * 0.6), size: 28 + rng() * 48, delay: 0.58 + rng() * 0.22, dir: fl ? 1 : -1, seed: rng(), tile: -1 });
    }
    for (i = 0; i < 12; i++) {
      r = 8 + Math.floor(rng() * (N - 10)); c = 1 + Math.floor(rng() * 3);
      var fc = tileCenter(r, c, 1);
      ferns.push({ x: fc.x, y: fc.y, size: 18 + rng() * 30, delay: 0, dir: rng() < 0.5 ? 1 : -1, seed: rng(), tile: r * COLS + c });
    }
    for (i = 0; i < 200; i++) {
      tufts.push({ x: rng() * w, y: lerp(fy(0.55), h, rng()), h: 6 + rng() * 16, w: 3 + rng() * 6, delay: 0.42 + rng() * 0.3, shade: rng(), seed: rng(), tile: -1, road: false });
    }
    for (i = 0; i < 170; i++) {
      r = 3 + Math.floor(rng() * (N - 3)); c = 1 + Math.floor(rng() * 3);
      var uc = tileCenter(r, c, 1);
      tufts.push({ x: uc.x + (rng() - 0.5) * uc.hw * 0.6, y: uc.y + (rng() - 0.5) * 6, h: 8 + rng() * 18, w: 3 + rng() * 5, delay: 0, shade: rng(), seed: rng(), tile: r * COLS + c, road: true });
    }

    var colsN = w < 700 ? 15 : w < 1100 ? 24 : 34;
    for (i = 0; i < colsN; i++) {
      var cxp = (i + 0.5) / colsN;
      rain.push({ x: cxp * w, y: rng() * h, speed: 1.4 + rng() * 3.4, len: 7 + Math.floor(rng() * 8), seed: rng() * 1000, size: 11 + rng() * 7, center: Math.abs(cxp - 0.5) < 0.22 });
    }
  }

  function resize() {
    var vw = document.documentElement.clientWidth || window.innerWidth;
    var vh = sceneEl.clientHeight || window.innerHeight;
    if (vw === w && Math.abs(vh - h) < 2 && canvas.width) { measure(); kick(); return; }
    dpr = Math.min(window.devicePixelRatio || 1, vw > 1100 ? 2 : 1.75);
    w = vw; h = vh; mobile = w < 700;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    if (bcanvas) {
      bcanvas.width = Math.round(w * dpr); bcanvas.height = Math.round(h * dpr);
      bcanvas.style.width = w + 'px'; bcanvas.style.height = h + 'px';
    }
    measure();
    buildWorld();
    kick();
  }

  /* ---------- background ---------- */
  function drawSky(p) {
    var g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, lerpHex('#071c24', '#06231c', p * 0.85));
    g.addColorStop(0.45, lerpHex('#0b3340', '#0c3a32', p * 0.85));
    g.addColorStop(0.72, lerpHex('#173e40', '#164834', p));
    g.addColorStop(1, lerpHex('#1a4a3c', '#1e5a38', p));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  function drawLandscape(p) {
    ctx.save();
    ctx.beginPath(); ctx.rect(0, Math.max(0, slotTop - 2), w, h - Math.max(0, slotTop) + 4); ctx.clip();
    ctx.translate(0, slotTop); ctx.scale(w / 1440, slotH / 620);
    var sky = ctx.createLinearGradient(0, 0, 0, 620);
    sky.addColorStop(0, 'rgba(11,51,64,' + lerp(0, 0.15, p) + ')');
    sky.addColorStop(0.18, lerpHex('#24586a', '#1f5c4a', p * 0.7));
    sky.addColorStop(0.5, lerpHex('#8eaeaa', '#7eaf8e', p * 0.6));
    sky.addColorStop(0.78, lerpHex('#e4d2a8', '#d9dc9e', p * 0.35));
    sky.addColorStop(1, lerpHex('#f0e2bc', '#e8eab0', p * 0.3));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, 1440, 620);
    ctx.restore();

    // sun and glow in screen space so the sun stays round
    var sunY = yH - (338 - 262) / 282 * (h - yH);
    var sr = clamp(w * 0.022 + 6, 12, 28);
    ctx.save();
    ctx.translate(w * 0.5, sunY); ctx.scale(1, 0.42);
    var gr = Math.max(90, w * 0.15);
    var glow = ctx.createRadialGradient(0, 0, 4, 0, 0, gr);
    glow.addColorStop(0, 'rgba(255,243,196,0.95)');
    glow.addColorStop(0.35, 'rgba(240,212,138,0.45)');
    glow.addColorStop(1, 'rgba(240,212,138,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, gr, 0, 6.2832); ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#f7e7b5'; ctx.beginPath(); ctx.arc(w * 0.5, sunY, sr, 0, 6.2832); ctx.fill();

    ctx.save();
    ctx.beginPath(); ctx.rect(0, Math.max(0, slotTop - 2), w, h - Math.max(0, slotTop) + 4); ctx.clip();
    ctx.translate(0, slotTop); ctx.scale(w / 1440, slotH / 620);
    ctx.fillStyle = lerpHex('#1a3f45', '#163f32', p);
    ctx.beginPath(); ctx.moveTo(0, 290);
    ctx.bezierCurveTo(160, 250, 280, 248, 400, 268); ctx.bezierCurveTo(500, 284, 560, 300, 640, 292);
    ctx.bezierCurveTo(690, 288, 700, 276, 720, 274); ctx.bezierCurveTo(740, 276, 750, 288, 800, 292);
    ctx.bezierCurveTo(880, 300, 940, 284, 1040, 268); ctx.bezierCurveTo(1160, 248, 1280, 250, 1440, 290);
    ctx.lineTo(1440, 330); ctx.lineTo(0, 330); ctx.closePath(); ctx.fill();
    ctx.fillStyle = lerpHex('#163830', '#14462a', p);
    ctx.beginPath(); ctx.moveTo(80, 318);
    ctx.bezierCurveTo(180, 292, 250, 286, 340, 304); ctx.bezierCurveTo(410, 318, 470, 336, 560, 322);
    ctx.bezierCurveTo(620, 312, 680, 298, 720, 300); ctx.bezierCurveTo(760, 298, 820, 312, 880, 322);
    ctx.bezierCurveTo(970, 336, 1030, 318, 1100, 304); ctx.bezierCurveTo(1190, 286, 1260, 292, 1360, 318);
    ctx.lineTo(1440, 340); ctx.lineTo(0, 340); ctx.closePath(); ctx.fill();
    // water strip at the horizon
    var water = ctx.createLinearGradient(0, 330, 0, 372);
    water.addColorStop(0, lerpHex('#1c5a62', '#1a5c48', p * 0.65));
    water.addColorStop(1, lerpHex('#13464c', '#134c3a', p * 0.65));
    ctx.fillStyle = water; ctx.fillRect(0, 330, 1440, 44);
    // valley land under the road
    var land = ctx.createLinearGradient(0, 372, 0, 620);
    land.addColorStop(0, lerpHex('#173d33', '#1a5233', p));
    land.addColorStop(1, lerpHex('#0e2a20', '#12421f', p));
    ctx.fillStyle = land; ctx.fillRect(0, 372, 1440, 250);
    // distant ridges beside the road
    ctx.fillStyle = lerpHex('#10291f', '#0f3318', p);
    ctx.beginPath(); ctx.moveTo(-20, 440);
    ctx.bezierCurveTo(80, 410, 150, 392, 230, 414); ctx.bezierCurveTo(300, 436, 340, 470, 430, 448);
    ctx.bezierCurveTo(480, 436, 520, 428, 560, 440); ctx.lineTo(560, 620); ctx.lineTo(-20, 620); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(1460, 440);
    ctx.bezierCurveTo(1360, 410, 1290, 392, 1210, 414); ctx.bezierCurveTo(1140, 436, 1100, 470, 1010, 448);
    ctx.bezierCurveTo(960, 436, 920, 428, 880, 440); ctx.lineTo(880, 620); ctx.lineTo(1460, 620); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* ---------- road ---------- */
  function tileQuad(r, c, q) {
    var k1 = r + 1;
    q[0] = CX[r] + HW[r] * F[c]; q[1] = Y[r];
    q[2] = CX[r] + HW[r] * F[c + 1]; q[3] = Y[r];
    q[4] = CX[k1] + HW[k1] * F[c + 1]; q[5] = Y[k1];
    q[6] = CX[k1] + HW[k1] * F[c]; q[7] = Y[k1];
  }
  function dashQuad(r, q) {
    var k1 = r + 1, f0 = 0.18, f1 = 0.78;
    var ya = Y[r] + (Y[k1] - Y[r]) * f0, yb = Y[r] + (Y[k1] - Y[r]) * f1;
    var xa = CX[r] + (CX[k1] - CX[r]) * f0, xb = CX[r] + (CX[k1] - CX[r]) * f1;
    var ha = (HW[r] + (HW[k1] - HW[r]) * f0) * 0.05, hb = (HW[r] + (HW[k1] - HW[r]) * f1) * 0.05;
    q[0] = xa - ha; q[1] = ya; q[2] = xa + ha; q[3] = ya; q[4] = xb + hb; q[5] = yb; q[6] = xb - hb; q[7] = yb;
  }
  function poly(q) {
    ctx.beginPath(); ctx.moveTo(q[0], q[1]); ctx.lineTo(q[2], q[3]); ctx.lineTo(q[4], q[5]); ctx.lineTo(q[6], q[7]); ctx.closePath();
  }
  function polyRel(q, cx, cy) {
    ctx.beginPath(); ctx.moveTo(q[0] - cx, q[1] - cy); ctx.lineTo(q[2] - cx, q[3] - cy);
    ctx.lineTo(q[4] - cx, q[5] - cy); ctx.lineTo(q[6] - cx, q[7] - cy); ctx.closePath();
  }

  function drawBed(pw) {
    var k;
    ctx.beginPath();
    ctx.moveTo(CX[0] + HW[0] * F[0], Y[0]);
    for (k = 1; k <= N; k++) ctx.lineTo(CX[k] + HW[k] * F[0], Y[k]);
    for (k = N; k >= 0; k--) ctx.lineTo(CX[k] + HW[k] * F[5], Y[k]);
    ctx.closePath();
    var m = smooth(0.15, 0.8, pw);
    var g = ctx.createLinearGradient(0, yH, 0, h);
    g.addColorStop(0, lerpHex('#3a3328', '#2d5a32', m));
    g.addColorStop(1, lerpHex('#2a241b', '#1f4a26', m));
    ctx.fillStyle = g; ctx.fill();
  }

  function drawRoad(mode, pw) {
    var r, c, idx, tl, u, a, e, ac, t, laneHex, col, cx, cy, dx, dy, rot, sc, alpha, unit, bw, bh, i, j, ln, bottom = h + 12;
    drawBed(pw);
    for (r = 0; r < N; r++) {
      t = clamp(((Y[r] + Y[r + 1]) * 0.5 - yH) / (bottom - yH), 0, 1);
      laneHex = mixHex('#dccdb0', '#76685a', t);
      unit = (HW[r] + HW[r + 1]) * 0.45 + 6;
      for (c = 0; c < COLS; c++) {
        idx = r * COLS + c; tl = tiles[idx];
        if (mode === 1) a = -1; else a = (U[tl.g] - IMP - tl.d) / FALLSPAN;
        tileG[idx] = clamp((a - 0.55) / 0.6, 0, 1);
        tileQuad(r, c, qa);
        col = (c === 0 || c === COLS - 1) ? '#4a4036' : laneHex;
        if (a <= 0) {
          tileE[idx] = 0;
          ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 0.9;
          poly(qa); ctx.fill(); ctx.stroke();
          if (tl.s > 0.64) { ctx.fillStyle = 'rgba(255,248,230,0.07)'; ctx.fill(); }
          else if (tl.s < 0.2) { ctx.fillStyle = 'rgba(30,20,10,0.09)'; ctx.fill(); }
          if (c === 2 && (r & 1) === 0 && r > 2) {
            dashQuad(r, qd); poly(qd); ctx.fillStyle = 'rgba(243,238,228,0.9)'; ctx.fill();
          }
          continue;
        }
        if (a < 0.2) { ac = a / 0.2; e = 0; } else { e = (a - 0.2) / 0.8; ac = 1; }
        if (e >= 1) { tileE[idx] = 1; continue; }
        tileE[idx] = e;
        cx = (qa[0] + qa[2] + qa[4] + qa[6]) * 0.25; cy = (qa[1] + qa[3] + qa[5] + qa[7]) * 0.25;
        bw = Math.abs(qa[2] - qa[0]) + 2; bh = Math.abs(qa[5] - qa[1]) + 2;
        if (e <= 0) {
          dx = Math.sin(now * 0.045 + tl.s * 40) * unit * 0.03 * ac;
          dy = Math.cos(now * 0.05 + tl.s * 31) * unit * 0.02 * ac;
          rot = 0; sc = 1; alpha = 1;
        } else {
          var ee = easeOut(e);
          dx = tl.vx * ee * unit * 1.5;
          dy = (-0.5 * ee + 3.1 * e * e) * unit * tl.vy;
          rot = tl.spin * ee; sc = 1 - 0.32 * e;
          alpha = 1 - smooth(0.6, 1, e);
        }
        if (tl.dig && e > 0) col = lerpHex(col.charAt(0) === '#' ? col : '#a8987c', '#3cff7a', clamp(e * 2.2, 0, 0.85));
        ctx.save();
        ctx.translate(cx + dx, cy + dy); ctx.rotate(rot); ctx.scale(sc, sc);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = 0.9;
        polyRel(qa, cx, cy); ctx.fill(); ctx.stroke();
        if (c === 2 && (r & 1) === 0 && r > 2) {
          dashQuad(r, qd); polyRel(qd, cx, cy); ctx.fillStyle = 'rgba(243,238,228,0.9)'; ctx.fill();
        }
        if (ac > 0.04) {
          ctx.strokeStyle = 'rgba(24,17,10,' + (0.85 * clamp(ac * 1.4, 0, 1)) + ')';
          ctx.lineWidth = Math.max(1, Math.min(bw, 60) * 0.025);
          ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          for (i = 0; i < tl.crack.length; i++) {
            ln = tl.crack[i];
            ctx.beginPath(); ctx.moveTo(0, 0);
            for (j = 1; j < ln.length; j++) {
              if (j > 1 + ac * 2.2) break;
              ctx.lineTo(ln[j][0] * bw, ln[j][1] * bh);
            }
            ctx.stroke();
          }
        }
        if (tl.dig && e > 0.06 && alpha > 0.25 && bw > 14) {
          ctx.fillStyle = 'rgba(184,255,201,' + (alpha * 0.6) + ')';
          ctx.font = '600 ' + Math.max(8, Math.min(bw * 0.38, 20)) + 'px ' + RAIN_FONT;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(GLYPHS.charAt((Math.floor(tl.s * 80 + now * 0.006) + idx) % GLYPHS.length), 0, 0);
        }
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- forest (grows where road is gone) ---------- */
  function drawEvergreen(t, grow) {
    if (grow <= 0.02) return;
    var H = t.h * easeOut(grow), W = t.wid * (0.72 + 0.28 * grow), i, u, ly, lw, lh;
    ctx.save();
    ctx.translate(t.x, t.y); ctx.rotate(t.lean * grow);
    ctx.fillStyle = t.depth === 0 ? '#1a2e20' : t.depth === 1 ? '#2a2418' : '#3a2e1c';
    ctx.fillRect(-W * 0.055, -H * 0.2, W * 0.11, H * 0.2);
    var layers = t.depth === 0 ? 4 : 5;
    var palettes = [['#16382a', '#1a4030', '#133226'], ['#1b4a32', '#22603c', '#174432'], ['#1e5a36', '#287444', '#174c2e', '#2d7a48']];
    var pal = palettes[t.depth] || palettes[1];
    for (i = 0; i < layers; i++) {
      u = i / (layers - 1);
      ly = -H * 0.12 - u * H * 0.86; lw = W * (1 - u * 0.72); lh = H * (t.depth === 2 ? 0.3 : 0.34);
      ctx.fillStyle = pal[i % pal.length];
      ctx.beginPath(); ctx.moveTo(0, ly - lh * 0.85); ctx.lineTo(lw * 0.52, ly + lh * 0.28);
      ctx.quadraticCurveTo(0, ly + lh * 0.12, -lw * 0.52, ly + lh * 0.28); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  function drawFern(f, grow) {
    if (grow <= 0.02) return;
    var s = f.size * easeOut(grow), i, t, px, py, len, leaflets = 7;
    ctx.save(); ctx.translate(f.x, f.y);
    ctx.strokeStyle = 'rgba(36,110,58,' + (0.85 * grow) + ')';
    ctx.lineWidth = Math.max(1.2, s * 0.05); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(f.dir * s * 0.15, -s * 0.45, f.dir * s * 0.08, -s); ctx.stroke();
    for (i = 1; i <= leaflets; i++) {
      t = i / (leaflets + 1);
      px = f.dir * s * 0.08 * t * t + f.dir * s * 0.12 * t; py = -s * t; len = s * 0.28 * (1 - t * 0.55);
      ctx.strokeStyle = 'rgba(' + Math.round(28 + f.seed * 20) + ',' + Math.round(100 + f.seed * 40) + ',50,' + (0.8 * grow) + ')';
      ctx.lineWidth = Math.max(1, s * 0.04);
      ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + f.dir * len * 0.7, py - len * 0.15, px + f.dir * len, py + len * 0.08); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px - f.dir * len * 0.15, py - len * 0.1, px - f.dir * len * 0.45, py + len * 0.2); ctx.stroke();
    }
    ctx.restore();
  }
  function growOf(item, pw) {
    var g = item.tile >= 0 ? smooth(0, 1, tileG[item.tile]) : smooth(item.delay, item.delay + 0.2, pw);
    var f = clearingFade(item.x, item.y, item);
    if (f > 0.5) return 0;
    return g * (1 - f);
  }
  function drawGrass(pw) {
    var i, t, grow, gh, col;
    ctx.lineCap = 'round'; ctx.lineWidth = 1.15;
    for (i = 0; i < tufts.length; i++) {
      t = tufts[i]; grow = growOf(t, pw);
      if (grow <= 0.02) continue;
      gh = t.h * easeOut(grow);
      col = t.shade < 0.33 ? '#2f6a38' : t.shade < 0.66 ? '#3d7a45' : '#245c32';
      ctx.globalAlpha = (t.road ? 0.95 : 0.7) * grow; ctx.strokeStyle = col;
      ctx.beginPath(); ctx.moveTo(t.x, t.y);
      ctx.quadraticCurveTo(t.x + (t.seed - 0.5) * t.w, t.y - gh * 0.55, t.x + (t.seed - 0.5) * t.w * 1.4, t.y - gh); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(t.x, t.y);
      ctx.quadraticCurveTo(t.x - (t.seed - 0.4) * t.w, t.y - gh * 0.4, t.x - t.w, t.y - gh * 0.75); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  function drawForest(pw, front) {
    var i;
    if (front) for (i = 0; i < ferns.length; i++) drawFern(ferns[i], growOf(ferns[i], pw));
    for (i = 0; i < trees.length; i++) {
      if ((trees[i].depth >= 2) !== front) continue;
      drawEvergreen(trees[i], growOf(trees[i], pw));
    }
  }

  function drawRain(pw, dt, intens) {
    if (intens <= 0.02) return;
    var i, col, row, y, head, fade, size, local;
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (i = 0; i < rain.length; i++) {
      col = rain[i];
      col.y += col.speed * (dt / 16.6) * (1.5 + intens * 1.2);
      size = col.size * (col.center ? 1.05 : 0.9);
      if (col.y - col.len * size * 0.95 > h + 20) col.y = -20 - (col.seed * 80 % 200);
      ctx.font = '600 ' + size + 'px ' + RAIN_FONT;
      local = intens * (col.center ? 0.8 : 0.55);
      for (row = 0; row < col.len; row++) {
        y = col.y - row * size * 0.95;
        if (y < -20 || y > h + 20) continue;
        head = row === 0; fade = Math.max(0, 1 - row / col.len);
        ctx.fillStyle = head ? 'rgba(240,255,244,' + local + ')' : row < 3 ? 'rgba(150,255,180,' + (0.9 * fade * local) + ')' : 'rgba(50,230,110,' + (0.7 * fade * local) + ')';
        ctx.fillText(GLYPHS.charAt(Math.abs(Math.floor(col.seed + row * 13 + Math.floor(now / 90))) % GLYPHS.length), col.x, y);
      }
    }
    ctx.restore();
  }

  /* ---------- raven ---------- */
  function qbez(x0, y0, cx, cy, x1, y1, t, o) {
    var m = 1 - t;
    o.x = m * m * x0 + 2 * m * t * cx + t * t * x1;
    o.y = m * m * y0 + 2 * m * t * cy + t * t * y1;
    o.a = Math.atan2(2 * m * (cy - y0) + 2 * t * (y1 - cy), 2 * m * (cx - x0) + 2 * t * (x1 - cx));
  }
  function divePath(k, u, o) {
    var d = dives[k], T = tg[k], s = d.side, tau;
    var P0x = T.x - s * w * 0.32, P0y = -0.16 * h;
    var CAx = T.x - s * w * 0.09, CAy = T.y - 0.62 * (T.y - P0y);
    if (u <= IMP) {
      tau = Math.pow(clamp(u / IMP, 0, 1), 1.55);
      qbez(P0x, P0y, CAx, CAy, T.x, T.y, tau, o);
    } else {
      var dx = T.x - CAx, dy = T.y - CAy, L = Math.sqrt(dx * dx + dy * dy) || 1;
      dx /= L; dy /= L;
      tau = clamp((u - IMP) / (1 - IMP), 0, 1);
      tau = 1 - Math.pow(1 - tau, 1.7);
      qbez(T.x, T.y, T.x + dx * 0.1 * h, T.y + dy * 0.1 * h, T.x + s * w * 0.62, -0.22 * h, tau, o);
    }
  }
  function drawSprite(x, y, ang, S, mirror, alpha) {
    bctx.save();
    bctx.translate(x, y);
    bctx.rotate(ang - (mirror ? HEAD_M : HEAD));
    if (mirror) bctx.scale(-1, 1);
    bctx.globalAlpha = alpha;
    bctx.drawImage(sprite, -S / 2, -S / 2, S, S);
    bctx.restore();
  }
  function chunkPoly(x, y, r, rot, col, alpha) {
    bctx.save(); bctx.translate(x, y); bctx.rotate(rot); bctx.globalAlpha = alpha; bctx.fillStyle = col;
    bctx.beginPath(); bctx.moveTo(-r, -r * 0.5); bctx.lineTo(r * 0.2, -r * 0.8); bctx.lineTo(r, -r * 0.1);
    bctx.lineTo(r * 0.6, r * 0.7); bctx.lineTo(-r * 0.7, r * 0.6); bctx.closePath(); bctx.fill();
    bctx.restore();
  }
  function drawDive(k, u, unit) {
    var d = dives[k], T = tg[k], mirror = d.side > 0, S = unit * (0.26 + 0.2 * T.t), g, ug, j;
    divePath(k, u, pp);
    if (spriteReady) {
      for (g = 3; g >= 1; g--) {
        ug = Math.max(0, u - 0.016 * g);
        divePath(k, ug, pg);
        drawSprite(pg.x, pg.y, pg.a, S * (1 - 0.03 * g), mirror, 0.16 / g * (u < 0.02 ? 0 : 1));
      }
      drawSprite(pp.x, pp.y, pp.a, S, mirror, 1);
    }
    // dust at the strike
    if (u > IMP && u < IMP + 0.22) {
      var td = (u - IMP) / 0.22, sc = 0.45 + 0.8 * T.t;
      for (j = 0; j < 9; j++) {
        var an = -Math.PI * (j + 0.5) / 9;
        bctx.globalAlpha = 0.5 * (1 - td);
        bctx.fillStyle = '#d9c9a6';
        bctx.beginPath();
        bctx.arc(T.x + Math.cos(an) * (10 + 70 * td) * sc, T.y + Math.sin(an) * (6 + 42 * td) * sc, (3 + 9 * td) * sc, 0, 6.2832);
        bctx.fill();
      }
      bctx.globalAlpha = 1;
    }
    // chunks carried off in the talons, then dropped
    if (u > IMP) {
      var cr = Math.max(4, T.hw * 0.2 + 3);
      for (j = 0; j < 3; j++) {
        var dropU = IMP + 0.08 + 0.065 * j, ox, oy, p1x, p1y, p2x, p2y, du;
        var offA = pp.a + Math.PI * (0.75 + 0.2 * (j - 1));
        if (u < dropU) {
          chunkPoly(pp.x + Math.cos(offA) * S * 0.3, pp.y + Math.sin(offA) * S * 0.3, cr * (1 - 0.15 * j), u * 14 + j, '#cdbd9f', 1);
        } else {
          divePath(k, dropU, pg); p1x = pg.x; p1y = pg.y;
          divePath(k, dropU + 0.01, pg); p2x = pg.x; p2y = pg.y;
          du = u - dropU;
          ox = p1x + Math.cos(offA) * S * 0.3 + (p2x - p1x) * 100 * du * 0.35;
          oy = p1y + Math.sin(offA) * S * 0.3 + (p2y - p1y) * 100 * du * 0.2 + h * 3.2 * du * du;
          chunkPoly(ox, oy, cr * (1 - 0.15 * j), dropU * 14 + j + du * 9, '#bfae90', 1 - smooth(0.1, 0.3, du));
        }
      }
    }
  }
  function drawFlyaway(uF, unit) {
    if (!spriteReady || uF <= 0 || uF >= 1) return;
    var e = uF * uF * (3 - 2 * uF), o = {};
    qbez(-0.12 * w, 0.7 * h, 0.36 * w, 0.1 * h, 1.12 * w, 0.2 * h, e, o);
    drawSprite(o.x, o.y, o.a, unit * 0.3, true, 1);
  }

  function drawBirds(unit, uF) {
    if (!bctx) return;
    var k, any = false;
    bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (birdDirty) bctx.clearRect(0, 0, w, h);
    for (k = 0; k < K; k++) {
      if (U[k] > 0 && U[k] < 1) { drawDive(k, U[k], unit); any = true; }
    }
    if (drawDeliveries(finaleV, unit)) any = true;
    bctx.globalAlpha = 1;
    birdDirty = any;
  }

  /* ---------- vertiport finale ---------- */
  var finaleV = 0, capEl = document.querySelector('.finale-caption');
  var PAD_T = 0.58;
  var DEL_IMP = 0.42;
  var VP = [
    { id: 'pad',    t0: 0.03, t1: 0.20 },
    { id: 'mark',   t0: 0.16, t1: 0.32 },
    { id: 'lights', t0: 0.28, t1: 0.44 },
    { id: 'sock',   t0: 0.40, t1: 0.54 },
    { id: 'canopy', t0: 0.50, t1: 0.64 }
  ];
  var LIGHT_ON = 0.68;
  var EV_A = 0.74;
  var EV_B = 0.94;
  var pad = { x: 0, y: 0, s: 80 };
  var TAU = Math.PI * 2;

  function finaleProgress(sy) {
    if (!destTop) return 0;
    var maxs = Math.max(1, document.documentElement.scrollHeight - (window.innerHeight || h));
    var start = Math.min(destTop - 0.08 * h, maxs - 0.55 * h);
    var end = maxs;
    if (end <= start) { start = Math.max(0, maxs - h); end = maxs; }
    return clamp((sy - start) / Math.max(1, end - start), 0, 1.15);
  }

  function setPad() {
    var want = mobile ? 0.48 : PAD_T, k, t, best = 0, bd = 1e9;
    for (k = 0; k <= N; k++) {
      t = Math.pow(k / N, 1.4);
      if (Math.abs(t - want) < bd) { bd = Math.abs(t - want); best = k; }
    }
    pad.s = clamp(HW[best] * 3.4 + w * 0.035, mobile ? 72 : 96, mobile ? w * 0.30 : w * 0.195);
    pad.x = clamp(CX[best], pad.s * 1.45, w - pad.s * 1.45);
    pad.y = Y[best];
  }

  function settle(v, t0, t1) {
    var u = clamp((v - (t0 + (t1 - t0) * DEL_IMP)) / (0.12 + (t1 - t0) * 0.25), 0, 1);
    return easeOut(u);
  }

  function clearingFade(x, y, item) {
    var amt, dx, dy, d, f, adx, half, overlapsY;
    if (finaleV <= 0) return 0;
    amt = smooth(0.0, 0.12, finaleV);
    dx = (x - pad.x) / (pad.s * (mobile ? 1.5 : 1.35));
    dy = (y - pad.y) / (pad.s * (mobile ? 1.15 : 0.8));
    d = dx * dx + dy * dy;
    f = d < 1 ? (1 - d) : 0;
    if (item && item.depth >= 2 && item.h) {
      half = (item.wid || item.h * 0.5) * 0.55;
      adx = Math.abs(x - pad.x) / (pad.s * 1.2 + half);
      overlapsY = (y > pad.y - pad.s * 0.6) && (y - item.h < pad.y + pad.s * 0.55);
      if (overlapsY && adx < 1) f = Math.max(f, Math.pow(1 - adx, 0.55));
    }
    return amt * f;
  }

  function ellipsePath(cx, cy, rx, ry) {
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, TAU);
  }

  function drawWindsock(x, y, s, a, tnow, frozen) {
    var lean = frozen ? 0.35 : 0.32 + 0.16 * Math.sin(tnow * 0.0032);
    var flap = frozen ? 0 : 0.12 * Math.sin(tnow * 0.007);
    var i, px, py, L = s * 0.95, pole = s * 1.35;
    ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y);
    ctx.strokeStyle = '#2a2418'; ctx.lineWidth = Math.max(2, s * 0.07); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -pole); ctx.stroke();
    ctx.fillStyle = '#3a3328'; ctx.beginPath(); ctx.arc(0, -pole, s * 0.07, 0, TAU); ctx.fill();
    ctx.save(); ctx.translate(0, -pole); ctx.rotate(lean);
    for (i = 0; i < 4; i++) {
      px = (i / 4) * L; py = flap * s * (i / 4);
      ctx.fillStyle = i % 2 === 0 ? '#d4782a' : '#f3ead6';
      ctx.beginPath();
      ctx.moveTo(px, py - s * 0.22 * (1 - i / 5));
      ctx.lineTo(px + L / 4, py - s * 0.18 * (1 - (i + 1) / 5) + flap * s * 0.15);
      ctx.lineTo(px + L / 4, py + s * 0.18 * (1 - (i + 1) / 5) + flap * s * 0.15);
      ctx.lineTo(px, py + s * 0.22 * (1 - i / 5));
      ctx.closePath(); ctx.fill();
    }
    ctx.restore(); ctx.restore();
  }

  function drawCanopy(p, a) {
    var W = p.s * 0.92, H = p.s * 0.32, D = p.s * 0.26;
    var x = p.x + p.s * 1.2, y = p.y + p.s * 0.2;
    var post, i;
    ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y);
    ctx.fillStyle = 'rgba(20, 28, 18, 0.3)';
    ellipsePath(0, 10, W * 0.72, H * 0.32); ctx.fill();
    ctx.fillStyle = '#3a3228';
    ctx.fillRect(-W * 0.38, -H * 0.08, Math.max(2.5, p.s * 0.035), H * 0.08);
    ctx.fillRect(W * 0.22, -H * 0.08, Math.max(2.5, p.s * 0.035), H * 0.08);
    ctx.fillRect(-W * 0.38 + D * 0.55, -H * 0.08 - D * 0.28, Math.max(2.5, p.s * 0.035), H * 0.08);
    ctx.fillRect(W * 0.22 + D * 0.55, -H * 0.08 - D * 0.28, Math.max(2.5, p.s * 0.035), H * 0.08);
    ctx.fillStyle = '#efe8d8';
    ctx.fillRect(W * 0.02, -H * 0.95, W * 0.4, H * 0.87);
    ctx.fillStyle = '#163e44';
    ctx.fillRect(W * 0.1, -H * 0.82, W * 0.12, H * 0.38);
    ctx.fillRect(W * 0.26, -H * 0.82, W * 0.12, H * 0.38);
    ctx.fillStyle = '#0f3d38';
    ctx.beginPath();
    ctx.moveTo(-W * 0.52, -H * 0.92); ctx.lineTo(W * 0.5, -H * 0.92);
    ctx.lineTo(W * 0.5 + D * 0.7, -H * 0.92 - D * 0.42); ctx.lineTo(-W * 0.52 + D * 0.7, -H * 0.92 - D * 0.42);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c9a24a';
    ctx.fillRect(-W * 0.5, -H * 0.92, W * 1.0, Math.max(2, H * 0.08));
    post = [[-W * 0.4, 0], [-W * 0.08, 0], [W * 0.18, 0]];
    ctx.strokeStyle = '#2a2418'; ctx.lineWidth = Math.max(2, p.s * 0.028); ctx.lineCap = 'round';
    for (i = 0; i < post.length; i++) {
      ctx.beginPath(); ctx.moveTo(post[i][0], post[i][1]); ctx.lineTo(post[i][0], -H * 0.55); ctx.stroke();
    }
    ctx.beginPath(); ctx.moveTo(-W * 0.42, -H * 0.55); ctx.lineTo(W * 0.2, -H * 0.55); ctx.stroke();
    if (finaleV >= LIGHT_ON) {
      ctx.fillStyle = '#f0e6a0';
      ctx.beginPath(); ctx.arc(-W * 0.25, -H * 0.55, p.s * 0.032, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.arc(-W * 0.02, -H * 0.55, p.s * 0.032, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  function drawHmark(R) {
    var hw = R * 0.18, hh = R * 0.42, t = R * 0.11;
    ctx.beginPath();
    ctx.moveTo(-hw - t, -hh); ctx.lineTo(-hw + t * 0.2, -hh);
    ctx.lineTo(-hw + t * 0.2, -t * 0.55); ctx.lineTo(hw - t * 0.2, -t * 0.55);
    ctx.lineTo(hw - t * 0.2, -hh); ctx.lineTo(hw + t, -hh);
    ctx.lineTo(hw + t, hh); ctx.lineTo(hw - t * 0.2, hh);
    ctx.lineTo(hw - t * 0.2, t * 0.55); ctx.lineTo(-hw + t * 0.2, t * 0.55);
    ctx.lineTo(-hw + t * 0.2, hh); ctx.lineTo(-hw - t, hh);
    ctx.closePath();
  }

  function drawVertiport(v, tnow, frozen) {
    if (v <= 0.001) return;
    var p = pad, R = p.s, k, a, ang, lx, ly, glow, pulse, lit, rx, ry;
    var aPad = frozen ? 1 : settle(v, VP[0].t0, VP[0].t1);
    var aMark = frozen ? 1 : settle(v, VP[1].t0, VP[1].t1);
    var aLight = frozen ? 1 : settle(v, VP[2].t0, VP[2].t1);
    var aSock = frozen ? 1 : settle(v, VP[3].t0, VP[3].t1);
    var aCan = frozen ? 1 : settle(v, VP[4].t0, VP[4].t1);
    rx = R; ry = R * 0.36;

    if (aPad > 0) {
      ctx.save(); ctx.globalAlpha = aPad;
      ctx.fillStyle = 'rgba(22, 28, 18, 0.35)';
      ellipsePath(p.x, p.y + ry * 0.55, rx * 1.08, ry * 1.15); ctx.fill();
      ctx.fillStyle = '#6e685c';
      ellipsePath(p.x, p.y + ry * 0.28, rx * 1.02, ry * 1.02); ctx.fill();
      var grd = ctx.createRadialGradient(p.x - rx * 0.2, p.y - ry * 0.4, R * 0.1, p.x, p.y, R);
      grd.addColorStop(0, '#d4cfc4'); grd.addColorStop(0.7, '#b7b0a2'); grd.addColorStop(1, '#9a9488');
      ctx.fillStyle = grd;
      ellipsePath(p.x, p.y, rx, ry); ctx.fill();
      ctx.strokeStyle = '#8a8478'; ctx.lineWidth = Math.max(1.5, R * 0.025);
      ellipsePath(p.x, p.y, rx, ry); ctx.stroke();
      ctx.restore();
    }
    if (aMark > 0) {
      ctx.save(); ctx.globalAlpha = aMark;
      ctx.strokeStyle = 'rgba(247, 243, 234, 0.92)';
      ctx.lineWidth = Math.max(1.6, R * 0.032); ctx.setLineDash([R * 0.14, R * 0.1]);
      ellipsePath(p.x, p.y, rx * 0.96, ry * 0.96); ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#e6c84a'; ctx.lineWidth = Math.max(2.2, R * 0.045);
      ellipsePath(p.x, p.y, rx * 0.7, ry * 0.7); ctx.stroke();
      ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1, 0.36);
      ctx.fillStyle = '#f7f3ea'; drawHmark(R * 0.7); ctx.fill();
      ctx.restore(); ctx.restore();
    }
    if (aCan > 0) drawCanopy(p, aCan);
    if (aSock > 0) drawWindsock(p.x - R * 0.92, p.y + ry * 1.05, R * 0.4, aSock, tnow, frozen);
    if (aLight > 0) {
      lit = frozen || v >= LIGHT_ON;
      pulse = frozen ? 1 : (0.55 + 0.45 * Math.sin(tnow * 0.0058));
      for (k = 0; k < 12; k++) {
        ang = (k / 12) * TAU - Math.PI / 2;
        lx = p.x + Math.cos(ang) * rx * 0.86;
        ly = p.y + Math.sin(ang) * ry * 0.86;
        a = aLight;
        ctx.save(); ctx.globalAlpha = a; ctx.translate(lx, ly);
        ctx.fillStyle = '#2c2a26';
        ctx.beginPath(); ctx.moveTo(-1.2, 0); ctx.lineTo(1.2, 0); ctx.lineTo(0.6, -R * 0.08); ctx.lineTo(-0.6, -R * 0.08);
        ctx.closePath(); ctx.fill();
        if (lit) {
          glow = (k % 2 === 0 ? pulse : 1 - pulse * 0.35);
          ctx.fillStyle = 'rgba(255, 230, 130, ' + (0.35 * glow) + ')';
          ctx.beginPath(); ctx.arc(0, -R * 0.1, R * 0.11 * glow, 0, TAU); ctx.fill();
          ctx.fillStyle = k % 3 === 0 ? '#9dffc0' : '#f6efb0';
          ctx.beginPath(); ctx.arc(0, -R * 0.1, Math.max(2.2, R * 0.032), 0, TAU); ctx.fill();
        } else {
          ctx.fillStyle = '#4a4640';
          ctx.beginPath(); ctx.arc(0, -R * 0.1, Math.max(2, R * 0.03), 0, TAU); ctx.fill();
        }
        ctx.restore();
      }
    }
  }

  function drawEvtol(x, y, s, rot, alpha) {
    var arm = s * 0.42, disc = s * 0.16, i, ox, oy, pos;
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.globalAlpha = alpha;
    ctx.fillStyle = 'rgba(12, 20, 18, 0.28)';
    ellipsePath(0, s * 0.12, s * 0.55, s * 0.16); ctx.fill();
    pos = [[-arm, -arm * 0.35], [arm, -arm * 0.35], [-arm * 0.85, arm * 0.4], [arm * 0.85, arm * 0.4]];
    ctx.strokeStyle = '#1a2a30'; ctx.lineWidth = Math.max(1.4, s * 0.045); ctx.lineCap = 'round';
    for (i = 0; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(pos[i][0], pos[i][1]); ctx.stroke();
    }
    ctx.fillStyle = '#1a2e38';
    for (i = 0; i < 4; i++) {
      ox = pos[i][0]; oy = pos[i][1];
      ctx.beginPath(); ctx.ellipse(ox, oy, disc, disc * 0.28, 0, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#2c4a52'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(ox, oy, disc * 0.72, disc * 0.18, 0, 0, TAU); ctx.stroke();
    }
    ctx.fillStyle = '#14232c';
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.36, s * 0.13, 0, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.moveTo(s * 0.22, 0); ctx.lineTo(s * 0.48, -s * 0.04); ctx.lineTo(s * 0.5, s * 0.05); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c9a24a';
    ctx.fillRect(-s * 0.18, -s * 0.035, s * 0.36, Math.max(1.2, s * 0.03));
    ctx.fillStyle = '#1a2e38';
    ctx.beginPath(); ctx.moveTo(-s * 0.02, -s * 0.12); ctx.lineTo(s * 0.04, -s * 0.28); ctx.lineTo(s * 0.1, -s * 0.12); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function evtolPose(v, frozen, o) {
    var p = pad, u, e;
    if (frozen || v >= EV_B) {
      o.x = p.x; o.y = p.y - p.s * 0.02; o.s = p.s * 0.38; o.rot = 0; o.a = 1; return;
    }
    if (v < EV_A) { o.a = 0; return; }
    u = clamp((v - EV_A) / (EV_B - EV_A), 0, 1);
    e = 1 - Math.pow(1 - u, 2.2);
    o.x = lerp(p.x + w * 0.28, p.x, e);
    o.y = lerp(yH - h * 0.08, p.y - p.s * 0.04, e);
    o.s = lerp(p.s * 0.18, p.s * 0.38, e);
    o.rot = lerp(-0.28, 0, e);
    o.a = smooth(0, 0.12, u);
  }

  function drawFinaleCraft(v, tnow, frozen) {
    var o = { x: 0, y: 0, s: 10, rot: 0, a: 0 }, puff, i, an;
    evtolPose(v, frozen, o);
    if (o.a <= 0.01) return;
    if (!frozen && v > EV_B - 0.08 && v < EV_B + 0.08) {
      puff = 1 - Math.abs((v - EV_B) / 0.08);
      for (i = 0; i < 7; i++) {
        an = TAU * i / 7;
        ctx.globalAlpha = 0.28 * puff;
        ctx.fillStyle = '#d9c9a6';
        ctx.beginPath();
        ctx.arc(pad.x + Math.cos(an) * pad.s * 0.35 * (0.4 + 0.8 * (1 - puff)),
          pad.y + Math.sin(an) * pad.s * 0.14 * (0.4 + 0.8 * (1 - puff)),
          pad.s * 0.04 * puff, 0, TAU);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    drawEvtol(o.x, o.y, o.s, o.rot, o.a);
  }

  function delivPath(i, u, o) {
    var side = (i % 2 === 0) ? 1 : -1;
    var P0x = pad.x - side * w * 0.42, P0y = -0.18 * h;
    var P1x = pad.x, P1y = pad.y - pad.s * 0.15;
    var CAx = pad.x - side * w * 0.12, CAy = (P0y + P1y) * 0.45;
    var tau;
    if (u <= DEL_IMP) {
      tau = Math.pow(clamp(u / DEL_IMP, 0, 1), 1.35);
      qbez(P0x, P0y, CAx, CAy, P1x, P1y, tau, o);
    } else {
      tau = clamp((u - DEL_IMP) / (1 - DEL_IMP), 0, 1);
      tau = 1 - Math.pow(1 - tau, 1.65);
      qbez(P1x, P1y, P1x + side * w * 0.08, P1y - h * 0.2, pad.x + side * w * 0.62, -0.22 * h, tau, o);
    }
  }

  function drawCargo(kind, x, y, s, rot, alpha) {
    bctx.save(); bctx.translate(x, y); bctx.rotate(rot); bctx.globalAlpha = alpha;
    if (kind === 'pad') {
      bctx.fillStyle = '#c5c0b4';
      bctx.beginPath(); bctx.ellipse(0, 0, s * 0.55, s * 0.2, 0, 0, TAU); bctx.fill();
    } else if (kind === 'mark') {
      bctx.strokeStyle = '#e6c84a'; bctx.lineWidth = Math.max(2, s * 0.06);
      bctx.beginPath(); bctx.ellipse(0, 0, s * 0.4, s * 0.16, 0, 0, TAU); bctx.stroke();
      bctx.fillStyle = '#f7f3ea'; bctx.fillRect(-s * 0.12, -s * 0.08, s * 0.08, s * 0.16);
      bctx.fillRect(s * 0.04, -s * 0.08, s * 0.08, s * 0.16);
      bctx.fillRect(-s * 0.12, -s * 0.03, s * 0.24, s * 0.06);
    } else if (kind === 'lights') {
      var i;
      for (i = 0; i < 5; i++) {
        bctx.fillStyle = '#4a4640';
        bctx.beginPath(); bctx.arc((i - 2) * s * 0.16, 0, s * 0.07, 0, TAU); bctx.fill();
      }
    } else if (kind === 'sock') {
      bctx.strokeStyle = '#2a2418'; bctx.lineWidth = 2;
      bctx.beginPath(); bctx.moveTo(0, s * 0.25); bctx.lineTo(0, -s * 0.25); bctx.stroke();
      bctx.fillStyle = '#d4782a';
      bctx.beginPath(); bctx.moveTo(0, -s * 0.25); bctx.lineTo(s * 0.4, -s * 0.12); bctx.lineTo(s * 0.4, s * 0.02); bctx.lineTo(0, -s * 0.08);
      bctx.closePath(); bctx.fill();
    } else if (kind === 'canopy') {
      bctx.fillStyle = '#efe8d8'; bctx.fillRect(-s * 0.28, -s * 0.05, s * 0.56, s * 0.28);
      bctx.fillStyle = '#0f3d38';
      bctx.beginPath(); bctx.moveTo(-s * 0.34, -s * 0.05); bctx.lineTo(0, -s * 0.32); bctx.lineTo(s * 0.34, -s * 0.05);
      bctx.closePath(); bctx.fill();
    }
    bctx.restore();
  }

  function drawDeliveries(v, unit) {
    if (!bctx || !spriteReady || v <= 0) return false;
    var i, u, S, mirror, any = false, drop, kind;
    for (i = 0; i < VP.length; i++) {
      u = (v - VP[i].t0) / (VP[i].t1 - VP[i].t0);
      if (u <= 0 || u >= 1) continue;
      kind = VP[i].id;
      delivPath(i, u, pp);
      S = unit * 0.24;
      mirror = (i % 2 === 0);
      drawSprite(pp.x, pp.y, pp.a, S, mirror, 1);
      if (u < DEL_IMP + 0.04) {
        drop = pp.a + Math.PI * 0.8;
        drawCargo(kind, pp.x + Math.cos(drop) * S * 0.32, pp.y + Math.sin(drop) * S * 0.32, S * 0.7, u * 6, 1);
      }
      any = true;
    }
    return any;
  }

  function updateCaption() {
    var top, ft, foot, show;
    if (!capEl) return;
    show = reduce ? (finaleV > 0.15 ? 1 : 0) : smooth(0.78, 0.92, finaleV);
    capEl.style.opacity = String(show);
    if (show > 0.02 && pad.s) {
      capEl.style.position = 'fixed';
      capEl.style.left = '0';
      capEl.style.right = '0';
      capEl.style.bottom = 'auto';
      top = pad.y + pad.s * 0.52 + 22;
      foot = document.querySelector('footer');
      if (foot) {
        ft = foot.getBoundingClientRect().top;
        if (ft < h) top = Math.min(top, ft - 34);
      }
      capEl.style.top = Math.max(12, top) + 'px';
    } else {
      capEl.style.position = '';
      capEl.style.top = '';
    }
  }

  /* ---------- frame ---------- */
  function setSlot() {
    slotH = (h - yH) * 620 / 282;
    slotTop = yH - (338 / 620) * slotH;
  }
  function computeTargets() {
    var k, d, tc, tt;
    for (k = 0; k < K; k++) {
      d = dives[k];
      tc = tileCenter(Math.min(N - 1, Math.floor(d.row)), d.col, 0);
      tt = clamp((tc.y - yH) / (h + 12 - yH), 0, 1);
      tg[k].x = tc.x; tg[k].y = tc.y; tg[k].t = tt; tg[k].hw = tc.hw;
    }
  }
  function worldProgress() {
    var k, s = 0;
    for (k = 0; k < K; k++) s += clamp((U[k] - IMP) / (0.9 - IMP), 0, 1);
    return s / K;
  }
  function drawWorld(pw, mode, dt, intens) {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    setPad();
    drawSky(pw);
    drawLandscape(pw);
    drawRoad(mode, pw);
    drawForest(pw, false);
    drawGrass(pw);
    if (finaleV > 0) drawVertiport(finaleV, now, reduce);
    drawForest(pw, true);
    if (finaleV > 0) drawFinaleCraft(finaleV, now, reduce);
    if (mode === 2) drawRain(pw, dt, intens * (1 - smooth(0.05, 0.25, finaleV)));
  }

  function draw(dt) {
    var sy = scrollSmooth, k, tilt, unit = Math.min(w * 0.9, h * 0.55), intens = 0;
    tilt = smooth(0, 1, clamp(sy / (0.75 * h), 0, 1));
    yH = lerp(yH0, yH1, tilt);
    setSlot();
    geo(yH, Y, CX, HW);
    for (k = 0; k < K; k++) {
      var gp = gaps[k] ? gaps[k].top : 1e9;
      U[k] = (0.35 * h - (gp - sy)) / (1.05 * h);
      var b = smooth(IMP - 0.05, IMP + 0.1, U[k]) * (1 - smooth(0.7, 0.95, U[k]));
      if (b > intens) intens = b;
    }
    computeTargets();
    finaleV = finaleProgress(sy);
    var pw = worldProgress();
    drawWorld(pw, 2, dt, intens * 0.85);
    drawBirds(unit, 0);
  }

  function scrollProgress() {
    var max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    return clamp((window.pageYOffset || 0) / max, 0, 1);
  }
  function drawReduced() {
    var p = scrollProgress(), i, sy = window.pageYOffset || 0, saveV;
    finaleV = finaleProgress(sy);
    yH = finaleV > 0.15 ? yH1 : yH0;
    setSlot(); geo(yH, Y, CX, HW);
    if (finaleV > 0.15) {
      for (i = 0; i < tileG.length; i++) { tileG[i] = 1; tileE[i] = 1; }
      for (i = 0; i < K; i++) U[i] = 1;
      saveV = finaleV; finaleV = 1;
      drawWorld(1, 2, 16, 0);
      finaleV = saveV;
    } else {
      finaleV = 0;
      for (i = 0; i < tileG.length; i++) { tileG[i] = 0; tileE[i] = 0; }
      drawWorld(0, 1, 16, 0);
      if (p > 0.001) {
        for (i = 0; i < tileG.length; i++) { tileG[i] = 1; tileE[i] = 1; }
        ctx.save(); ctx.globalAlpha = smooth(0, 1, p);
        drawWorld(1, 0, 16, 0);
        ctx.restore();
      }
    }
  }

  function updateQuote() {
    if (!quoteEl) return;
    var sec = document.querySelector('.destination');
    if (!sec) return;
    var r = sec.getBoundingClientRect();
    var start = h * 0.92, end = h * 0.42;
    quoteEl.style.opacity = String(easeOut(clamp((start - r.top) / Math.max(1, start - end), 0, 1)));
    updateCaption();
  }

  function isActive() {
    var k, r;
    for (k = 0; k < K; k++) if (U[k] > -0.02 && U[k] < 1.0) return true;
    if (finaleV > 0.02 && finaleV < 0.98) return true;
    if (finaleV >= LIGHT_ON) {
      r = destTop - scrollSmooth;
      if (r < h && r + destH > 0) return true;
    }
    return false;
  }

  function frame(t) {
    var dt;
    if (!lastT) lastT = t;
    dt = Math.min(50, t - lastT); lastT = t; now = t;
    scrollTarget = window.pageYOffset || 0;
    if (noSmooth || reduce) scrollSmooth = scrollTarget;
    else {
      scrollSmooth += (scrollTarget - scrollSmooth) * (1 - Math.exp(-dt / 70));
      if (Math.abs(scrollTarget - scrollSmooth) < 0.3) scrollSmooth = scrollTarget;
    }
    if (reduce) drawReduced(); else draw(dt);
    updateQuote();
    var chasing = Math.abs(scrollTarget - scrollSmooth) > 0.3;
    if (!reduce && (chasing || isActive())) { running = true; requestAnimationFrame(frame); }
    else running = false;
  }
  function kick() {
    if (!h) return;
    if (!running) { running = true; lastT = 0; requestAnimationFrame(frame); }
  }
  var tick = false;
  function onScroll() {
    if (tick) return; tick = true;
    requestAnimationFrame(function () { tick = false; kick(); });
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', resize);
  window.addEventListener('load', function () { measure(); kick(); setTimeout(function () { measure(); kick(); }, 700); });
  if (window.ResizeObserver) {
    var roT = 0;
    new ResizeObserver(function () { clearTimeout(roT); roT = setTimeout(function () { measure(); kick(); }, 120); }).observe(document.body);
  }
  if (reduceMQ.addEventListener) reduceMQ.addEventListener('change', function () { reduce = reduceMQ.matches; kick(); });

  document.body.classList.add('js-scene');
  resize();
  scrollSmooth = scrollTarget = window.pageYOffset || 0;
  measure();
  kick();
})();
