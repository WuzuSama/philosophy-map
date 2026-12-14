import { hitTestEdges } from "../engine/edge-geometry.js";
import { nodeLabels } from "../engine/graph-model.js";
import { inside } from "../engine/scene.js";

export const eras = [
  { id: "ancient", title: "古典时代", color: "#e5be7a" },
  { id: "medieval", title: "晚古与中世纪", color: "#d59684" },
  { id: "renaissance", title: "文艺复兴", color: "#90c4a2" },
  { id: "modern", title: "近代", color: "#80bfd1" },
  { id: "nineteenth", title: "十九世纪", color: "#a6a0df" },
  { id: "twentieth", title: "二十世纪", color: "#d69ec8" },
];
const colorByEra = new Map(eras.map(era => [era.id, era.color]));

export const lineStyles = {
  师承: { color: "#e6bf78" },
  承接: { color: "#84bbd1" },
  回应: { color: "#d8846a", dash: [4, 5] },
  交往: { color: "#9ac6a8", dash: [1.5, 5] },
  对读: { color: "#c5a9e6", dash: [2, 6] },
  "theme-work": { color: "#d6b57c" },
  "theme-relation": { color: "#b6aed8", dash: [4, 5] },
  "work-section": { color: "#e8d2a2", dash: [1.5, 4] },
};

const SVG_NS = "http://www.w3.org/2000/svg";
const GLYPH_BASE = 40;
const NODE_CACHE_LIMIT = 260;
const GRID_CELL = 48;
const TAU = Math.PI * 2;
const svg = tag => document.createElementNS(SVG_NS, tag);
const dom = (tag, className) => Object.assign(document.createElement(tag), { className });
const setAttr = (element, attrs) => {
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
};

function placeGpu(element, x, y) {
  element.style.transform = `translate3d(${x.toFixed(3)}px, ${y.toFixed(3)}px, 0) translate(-50%, -50%)`;
}

function sync(cache, items, key, create, update) {
  const remaining = new Set(cache.keys());
  for (const item of items) {
    const id = key(item);
    if (!cache.has(id)) cache.set(id, create(item));
    const element = cache.get(id);
    update(element, item);
    remaining.delete(id);
  }
  for (const id of remaining) {
    cache.get(id).remove();
    cache.delete(id);
  }
}

function shortestAngleDelta(from, to) {
  let diff = ((to - from) % TAU + TAU) % TAU;
  if (diff > Math.PI) diff -= TAU;
  return diff;
}

/* ==========================================================================
   Layer 1 — Static Sky Canvas (Zero Redraws During Steady Orbit!)
   Baked Deep-Space Prussian Nebula + 2.5D Parallax Micro-Stars + Tradition Clouds
   ========================================================================== */

function createNebulaLayer(atlas, redraw) {
  const image = new Image();
  image.decoding = "async";
  let scheduled = false;
  let paintObserver;
  let loadedAt = null;
  let lastMode;
  let composite;
  let focused;
  let lastBlend;

  function load(priority) {
    if (loadedAt !== null) return;
    if (priority === "high" || !image.src) image.fetchPriority = priority;
    if (!image.src || (image.complete && !image.naturalWidth)) {
      image.src = "generated/atlas-nebulae.webp?v=" + atlas.version;
    }
  }

  function preloadWhenIdle() {
    paintObserver?.disconnect();
    if (image.src) return;
    const preload = () => {
      if (!image.src) load("low");
    };
    if (window.requestIdleCallback) {
      window.requestIdleCallback(preload, { timeout: 1500 });
    } else {
      setTimeout(preload, 0);
    }
  }

  function prepare(mode) {
    if (mode === lastMode) return;
    lastMode = mode;
    if (mode === "structure") {
      paintObserver?.disconnect();
      load("high");
    } else if (!scheduled) {
      scheduled = true;
      // Idle callbacks alone can run before the browser presents its first frame.
      if (window.PerformanceObserver?.supportedEntryTypes?.includes("paint")) {
        paintObserver = new PerformanceObserver(entries => {
          if (entries.getEntriesByName("first-contentful-paint").length) preloadWhenIdle();
        });
        paintObserver.observe({ type: "paint", buffered: true });
      } else {
        requestAnimationFrame(preloadWhenIdle);
      }
    }
  }

  image.onload = () => {
    loadedAt = performance.now();
    if (lastMode === "structure") redraw();
  };

  function paint(canvas, weights) {
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = atlas.width;
      canvas.height = atlas.height;
    }
    const ctx = canvas.getContext("2d");
    const { tile, columns, sprites } = atlas;
    ctx.clearRect(0, 0, atlas.width, atlas.height);
    // Limit accumulated brightness in the panorama. A selection can still mix colors.
    ctx.globalCompositeOperation = weights ? "screen" : "lighten";
    for (const [id, { start, origins }] of Object.entries(sprites)) {
      if (weights && !weights[id]) continue;
      ctx.globalAlpha = weights ? weights[id] : 1;
      for (const [i, offset] of origins.entries()) {
        const sx = (start + i) % columns * tile;
        const sy = Math.floor((start + i) / columns) * tile;
        ctx.drawImage(image, sx, sy, tile, tile, offset % atlas.width, Math.floor(offset / atlas.width), tile, tile);
      }
    }
    return canvas;
  }
  function draw(ctx, { nebulaAlpha, nebulaBlend, scale, size, pose }) {
    if (loadedAt === null) return;
    // Only allocate the composited sky when it first becomes visible.
    composite ??= paint();
    const fade = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 1 : Math.min(1, (performance.now() - loadedAt) / 320);
    if (fade < 1) redraw();
    const opacity = nebulaAlpha * fade;
    ctx.save();
    ctx.translate(size.width / 2 + (atlas.left - pose.x) * scale, size.height / 2 + (atlas.top - pose.y) * scale);
    ctx.scale(scale / atlas.scale, scale / atlas.scale);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = (0.77 - 0.68 * nebulaBlend.focus) * opacity;
    ctx.drawImage(composite, 0, 0);
    if (nebulaBlend !== lastBlend) {
      lastBlend = nebulaBlend;
      focused = nebulaBlend.focus ? paint(focused, nebulaBlend.weights) : null;
    }
    if (focused) {
      ctx.globalAlpha = 0.94 * opacity;
      ctx.drawImage(focused, 0, 0);
    }
    ctx.restore();
  }

  return { prepare, draw };
}

function createStaticSkyCanvas(canvas, atlas, invalidate) {
  let baked = null;
  let stardust = null;
  let stars = [];
  let bakedWidth = 0;
  let bakedHeight = 0;
  let lastKey = "";
  let lastRatio = 0;
  const nebulae = createNebulaLayer(atlas, () => {
    lastKey = "";
    invalidate();
  });

  function seededRandom(initial) {
    let seed = initial >>> 0;
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }

  function bakeStardust(width, height) {
    const layer = document.createElement("canvas");
    layer.width = width;
    layer.height = height;
    const ctx = layer.getContext("2d");
    const rand = seededRandom(74295);
    ctx.fillStyle = "rgba(1, 4, 13, 0.84)";
    ctx.fillRect(0, 0, width, height);
    const tones = ["#bedaee", "#91bcfa", "#ffdfb9", "#dcecff"];
    for (let i = 0; i < width * height / 104; i++) {
      const x = rand() * width;
      const y = rand() * height;
      const r = 0.25 + rand() ** 6;
      ctx.globalAlpha = 0.25 + rand() * 0.48;
      ctx.fillStyle = tones[i % tones.length];
      ctx.fillRect(x, y, r, r);
      if (i % 74 === 0) {
        const radius = 5 + 10 * rand() ** 3;
        const glow = ctx.createRadialGradient(x, y, 0, x, y, radius);
        const tint = i % 3 ? "166,206,255" : "255,215,161";
        glow.addColorStop(0, "#fff9ee");
        glow.addColorStop(0.14, "rgba(" + tint + ",0.36)");
        glow.addColorStop(0.45, "rgba(" + tint + ",0.10)");
        glow.addColorStop(1, "rgba(" + tint + ",0)");
        ctx.fillStyle = glow;
        ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      }
    }
    return layer;
  }

  function bake(width, height) {
    const margin = 160;
    const bw = Math.max(320, Math.round(width + margin * 2));
    const bh = Math.max(320, Math.round(height + margin * 2));
    bakedWidth = bw;
    bakedHeight = bh;

    const offscreen = document.createElement("canvas");
    offscreen.width = bw;
    offscreen.height = bh;
    const ctx = offscreen.getContext("2d");
    const rand = seededRandom(847291);

    const base = ctx.createRadialGradient(bw * 0.48, bh * 0.45, 40, bw * 0.5, bh * 0.5, Math.max(bw, bh) * 0.65);
    base.addColorStop(0, "#0b192c");
    base.addColorStop(0.52, "#060e1c");
    base.addColorStop(1, "#030710");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, bw, bh);

    // Painterly cosmic dust filaments (baked once per resize)
    const clouds = [
      { x: 0.22, y: 0.34, rx: 0.28, ry: 0.16, rot: -0.35, color: [198, 154, 86], alpha: 0.085 },
      { x: 0.36, y: 0.44, rx: 0.32, ry: 0.18, rot: -0.25, color: [88, 140, 168], alpha: 0.075 },
      { x: 0.55, y: 0.50, rx: 0.34, ry: 0.20, rot: -0.18, color: [188, 146, 82], alpha: 0.095 },
      { x: 0.72, y: 0.58, rx: 0.30, ry: 0.18, rot: -0.28, color: [110, 128, 178], alpha: 0.07 },
      { x: 0.80, y: 0.34, rx: 0.24, ry: 0.15, rot: 0.22, color: [76, 134, 148], alpha: 0.065 },
      { x: 0.18, y: 0.72, rx: 0.25, ry: 0.14, rot: 0.18, color: [128, 104, 156], alpha: 0.055 },
    ];

    for (const cloud of clouds) {
      const [r, g, b] = cloud.color;
      for (let wisp = 0; wisp < 7; wisp++) {
        const cx = bw * (cloud.x + (rand() - 0.5) * 0.14);
        const cy = bh * (cloud.y + (rand() - 0.5) * 0.12);
        const radius = Math.max(bw * cloud.rx, bh * cloud.ry) * (0.45 + rand() * 0.7);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(cloud.rot + (rand() - 0.5) * 0.55);
        ctx.scale(1, 0.48 + rand() * 0.38);
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${(cloud.alpha * (0.45 + rand() * 0.45)).toFixed(4)})`);
        grad.addColorStop(0.52, `rgba(${r}, ${g}, ${b}, ${(cloud.alpha * 0.24).toFixed(4)})`);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, radius, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }

    for (let lane = 0; lane < 5; lane++) {
      const cx = bw * (0.24 + lane * 0.14 + (rand() - 0.5) * 0.05);
      const cy = bh * (0.36 + lane * 0.06 + (rand() - 0.5) * 0.06);
      const radius = Math.min(bw, bh) * (0.14 + rand() * 0.12);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-0.28 + (rand() - 0.5) * 0.35);
      ctx.scale(1.6, 0.35);
      const dark = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
      dark.addColorStop(0, "rgba(2, 6, 13, 0.38)");
      dark.addColorStop(0.65, "rgba(2, 6, 13, 0.12)");
      dark.addColorStop(1, "rgba(2, 6, 13, 0)");
      ctx.fillStyle = dark;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    const dustCount = Math.round(Math.min(1250, Math.max(460, (bw * bh) / 1800)));
    for (let index = 0; index < dustCount; index++) {
      const x = rand() * bw;
      const y = rand() * bh;
      const bias = index % 3 === 0 ? 0.22 : 0;
      const py = bias ? y * (1 - bias) + (bh * (0.30 + 0.36 * (x / bw))) * bias : y;
      const mag = rand();
      const radius = mag > 0.985 ? 1.35 : mag > 0.92 ? 0.9 : 0.32 + mag * 0.45;
      const alpha = 0.10 + (mag ** 2) * 0.56;
      const tint = mag > 0.88 && index % 5 === 0
        ? `rgba(244, 218, 168, ${alpha.toFixed(3)})`
        : mag > 0.85 && index % 4 === 0
          ? `rgba(176, 214, 240, ${alpha.toFixed(3)})`
          : `rgba(226, 232, 242, ${alpha.toFixed(3)})`;
      ctx.fillStyle = tint;
      ctx.beginPath();
      ctx.arc(x, py, radius, 0, TAU);
      ctx.fill();
    }

    // Etched celestial meridian arcs
    ctx.save();
    ctx.strokeStyle = "rgba(214, 178, 111, 0.055)";
    ctx.lineWidth = 1;
    const cx = bw * 0.5;
    const cy = bh * 0.5;
    const unit = Math.min(bw, bh);
    for (const ratio of [0.22, 0.37, 0.52]) {
      ctx.beginPath();
      ctx.arc(cx, cy, unit * ratio, 0, TAU);
      ctx.stroke();
    }
    ctx.setLineDash([2, 8]);
    ctx.beginPath();
    ctx.moveTo(0, cy);
    ctx.lineTo(bw, cy);
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, bh);
    ctx.stroke();
    ctx.restore();

    baked = offscreen;
    stardust = null;

    const nearRand = seededRandom(193847);
    const nearCount = Math.round(Math.min(160, Math.max(60, (width * height) / 12000)));
    stars = Array.from({ length: nearCount }, (_, i) => ({
      x: nearRand(),
      y: nearRand(),
      r: 0.65 + nearRand() * 0.85,
      a: 0.18 + nearRand() * 0.36,
      tint: i % 4 === 0 ? "#f4d89b" : i % 3 === 0 ? "#b8dcef" : "#edf2fa",
    }));
  }

  function render(snapshot) {
    nebulae.prepare(snapshot.mode);
    const { width, height } = snapshot.size;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const key = snapshot.staticKey || "";
    if (baked && key && key === lastKey && ratio === lastRatio) return false;
    lastKey = key;
    lastRatio = ratio;

    const pose = snapshot.pose || { x: 0, y: 0, zoom: 1 };
    const targetW = Math.round(width * ratio);
    const targetH = Math.round(height * ratio);
    if (!baked || Math.abs(bakedWidth - (width + 320)) > 24 || Math.abs(bakedHeight - (height + 320)) > 24) {
      bake(width, height);
    }
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    // 1. Baked deep-space nebula + gentle 2.5D parallax
    const px = Math.max(-135, Math.min(135, -pose.x * 0.14));
    const py = Math.max(-135, Math.min(135, -pose.y * 0.14));
    ctx.drawImage(baked, (width - bakedWidth) / 2 + px, (height - bakedHeight) / 2 + py);
    if (snapshot.nebulaAlpha > 0.001) {
      stardust ??= bakeStardust(bakedWidth, bakedHeight);
      ctx.globalAlpha = snapshot.nebulaAlpha;
      ctx.drawImage(stardust, (width - bakedWidth) / 2 + px, (height - bakedHeight) / 2 + py);
      ctx.globalAlpha = 1;
      nebulae.draw(ctx, snapshot);
    }

    // 2. Closer parallax micro-stars
    const wrap = (value, max) => ((value % max) + max) % max;
    const shiftX = -pose.x * 0.32;
    const shiftY = -pose.y * 0.32;
    for (const star of stars) {
      const sx = wrap(star.x * width + shiftX, width);
      const sy = wrap(star.y * height + shiftY, height);
      ctx.fillStyle = star.tint;
      ctx.globalAlpha = star.a;
      ctx.beginPath();
      ctx.arc(sx, sy, star.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 3. Tradition glows in history mode
    if (snapshot.regions.length) {
      for (const region of snapshot.regions) {
        const reveal = region.reveal ?? 1;
        if (reveal <= 0.01) continue;
        const [r, g, b] = [155, 178, 204];
        const alpha = (region.active ? 0.22 : 0.07) * reveal;
        ctx.save();
        ctx.translate(region.center.x, region.center.y);
        ctx.scale(1, Math.max(0.45, Math.min(2.2, region.ry / Math.max(1, region.rx))));
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, region.rx);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`);
        grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.42).toFixed(4)})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, region.rx, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
    return true;
  }

  return { render };
}

/* ==========================================================================
   Layer 2 — Dynamic Astrolabe & Unified Canvas Edges Layer
   Hairline Orbits + Museum-Grade 3-Piece Baroque Astrolabe + Unified Paths
   ========================================================================== */

function traceSegments(ctx, segments) {
  if (!segments || !segments.length) return false;
  ctx.beginPath();
  const first = segments[0];
  if (first.type === "arc") {
    ctx.moveTo(first.cx + first.r * Math.cos(first.start), first.cy + first.r * Math.sin(first.start));
  } else {
    ctx.moveTo(first.x1, first.y1);
  }
  for (const s of segments) {
    if (s.type === "quad") {
      ctx.quadraticCurveTo(s.cx, s.cy, s.x2, s.y2);
    } else if (s.type === "arc") {
      ctx.arc(s.cx, s.cy, s.r, s.start, s.end, Boolean(s.anticlockwise));
    } else {
      ctx.lineTo(s.x2, s.y2);
    }
  }
  return true;
}

function drawArrowhead(ctx, arrow, color, alpha, width) {
  if (!arrow?.show) return;
  const { tipX, tipY, angle } = arrow;
  const wing = 5.8;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(tipX - wing * Math.cos(angle + 0.52), tipY - wing * Math.sin(angle + 0.52));
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(tipX - wing * Math.cos(angle - 0.52), tipY - wing * Math.sin(angle - 0.52));
  ctx.stroke();
  ctx.restore();
}

function createDynamicCanvas(canvas) {
  let dialAngle = 0;
  let reteAngle = 0;
  let subDialAngle = 0;
  let lastClock = null;
  let alidadeOwner = null;
  let alidadeAngle = 0;

  function drawBatchedTicks(ctx, radius, count, majorStep, shortLen, longLen, rotation, alpha) {
    // Major ticks (12 or 4)
    ctx.strokeStyle = `rgba(244, 216, 155, ${(0.76 * alpha).toFixed(3)})`;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    for (let i = 0; i < count; i += majorStep) {
      const a = rotation + (i * TAU) / count;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      ctx.moveTo(cos * radius, sin * radius);
      ctx.lineTo(cos * (radius + longLen), sin * (radius + longLen));
    }
    ctx.stroke();

    // Minor ticks (60 or 20)
    ctx.strokeStyle = `rgba(214, 178, 111, ${(0.42 * alpha).toFixed(3)})`;
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (let i = 0; i < count; i++) {
      if (i % majorStep === 0) continue;
      const a = rotation + (i * TAU) / count;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      ctx.moveTo(cos * radius, sin * radius);
      ctx.lineTo(cos * (radius + shortLen), sin * (radius + shortLen));
    }
    ctx.stroke();
  }

  function drawHeroAstrolabe(ctx, x, y, radius, alpha, pointerTargetAngle) {
    ctx.save();
    ctx.translate(x, y);

    // 1. Engraved Double Brass Bezel + Rotating 72-Tick Degree Scale
    ctx.strokeStyle = `rgba(214, 178, 111, ${(0.48 * alpha).toFixed(3)})`;
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.stroke();

    if (radius >= 44) {
      ctx.strokeStyle = `rgba(244, 216, 155, ${(0.20 * alpha).toFixed(3)})`;
      ctx.lineWidth = 0.6;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 2.8, 0, TAU);
      ctx.stroke();
    }

    // Strictly capped tick lengths so deep zoom stays fine brass engraving, never a picket fence
    const tickShort = Math.min(4.2, Math.max(2.6, radius * 0.022));
    const tickLong = Math.min(9.2, Math.max(5.2, radius * 0.048));
    drawBatchedTicks(ctx, radius, 72, 6, tickShort, tickLong, dialAngle, alpha);

    // Stationary upright Roman numerals (fixed classical reference frame as degree ticks glide past)
    if (radius >= 54) {
      const nDist = radius + tickLong + 12;
      ctx.fillStyle = `rgba(236, 206, 148, ${(0.70 * alpha).toFixed(3)})`;
      ctx.font = `500 ${Math.min(12.5, Math.max(9.5, radius * 0.055)).toFixed(1)}px "Noto Serif SC", Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("XII", 0, -nDist);
      ctx.fillText("III", nDist, 0);
      ctx.fillText("VI", 0, nDist);
      ctx.fillText("IX", -nDist, 0);
    }

    // 2. Counter-Rotating Eccentric Ecliptic Ring (Rete) with Gilded Index Jewel
    if (radius >= 48) {
      const ecc = Math.min(13, radius * 0.072);
      const reteR = radius * 0.855;
      const ex = Math.cos(reteAngle) * ecc;
      const ey = Math.sin(reteAngle) * ecc;

      ctx.strokeStyle = `rgba(244, 216, 155, ${(0.28 * alpha).toFixed(3)})`;
      ctx.lineWidth = 0.78;
      ctx.beginPath();
      ctx.arc(ex, ey, reteR, 0, TAU);
      ctx.stroke();

      // Delicate inner counter-horizon dashed arc when dial is spacious
      if (radius >= 92) {
        ctx.save();
        ctx.strokeStyle = `rgba(138, 194, 207, ${(0.18 * alpha).toFixed(3)})`;
        ctx.lineWidth = 0.6;
        ctx.setLineDash([2, 6]);
        ctx.beginPath();
        ctx.arc(ex, ey, reteR - 4.5, 0, TAU);
        ctx.stroke();
        ctx.restore();
      }

      // Gilded index jewel riding the eccentric apogee
      const jx = ex + Math.cos(reteAngle) * reteR;
      const jy = ey + Math.sin(reteAngle) * reteR;
      ctx.fillStyle = `rgba(244, 216, 155, ${(0.24 * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(jx, jy, 4.4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 246, 222, ${(0.88 * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(jx, jy, 1.55, 0, TAU);
      ctx.fill();
    }

    // 3. Shortened Gilded Alidade Pointer (confined strictly inside outer bezel — never slices text!)
    if (pointerTargetAngle !== null && radius >= 46) {
      ctx.save();
      ctx.rotate(pointerTargetAngle);
      const innerR = Math.max(radius - 13, radius * 0.82);
      const outerR = radius + tickLong + 3;
      ctx.strokeStyle = `rgba(252, 232, 184, ${(0.90 * alpha).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(innerR, 0);
      ctx.lineTo(outerR, 0);
      ctx.stroke();

      // Miniature brass sighting diamond seated on the bezel
      ctx.fillStyle = `rgba(252, 234, 188, ${(0.92 * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(radius - 4.2, 0);
      ctx.lineTo(radius, -2.6);
      ctx.lineTo(radius + 4.2, 0);
      ctx.lineTo(radius, 2.6);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawWorkSubAstrolabe(ctx, x, y, radius, alpha, satPointerAngle) {
    ctx.save();
    ctx.translate(x, y);

    ctx.strokeStyle = `rgba(244, 216, 155, ${(0.44 * alpha).toFixed(3)})`;
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.stroke();

    ctx.save();
    ctx.strokeStyle = `rgba(138, 194, 207, ${(0.26 * alpha).toFixed(3)})`;
    ctx.lineWidth = 0.65;
    ctx.setLineDash([2, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.89, subDialAngle, subDialAngle + TAU);
    ctx.stroke();
    ctx.restore();

    const count = radius >= 48 ? 24 : 12;
    const majorStep = radius >= 48 ? 6 : 3;
    const tickShort = Math.min(3.5, Math.max(2.2, radius * 0.032));
    const tickLong = Math.min(6.8, Math.max(4.4, radius * 0.062));
    drawBatchedTicks(ctx, radius, count, majorStep, tickShort, tickLong, -subDialAngle * 0.7, alpha);

    if (satPointerAngle !== null) {
      ctx.save();
      ctx.rotate(satPointerAngle);
      ctx.fillStyle = `rgba(252, 234, 188, ${(0.90 * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(radius - 5.5, 0);
      ctx.lineTo(radius + 1.5, -2.4);
      ctx.lineTo(radius + 1.5, 2.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawEdgePath(ctx, segments, style, alpha, lineWidth, glow) {
    if (!traceSegments(ctx, segments)) return;
    if (glow) {
      ctx.save();
      ctx.strokeStyle = "#f4d89b";
      ctx.globalAlpha = Math.min(0.28, alpha * 0.28);
      ctx.lineWidth = lineWidth + 3.2;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
      ctx.restore();
    }
    ctx.save();
    ctx.strokeStyle = style.color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = lineWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (style.dash) ctx.setLineDash(style.dash);
    ctx.stroke();
    ctx.restore();
  }

  function render(snapshot, { now = performance.now(), astrolabeActive = false, explicitTarget = null } = {}) {
    const { width, height } = snapshot.size;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const targetW = Math.round(width * ratio);
    const targetH = Math.round(height * ratio);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const dt = astrolabeActive && lastClock !== null
      ? Math.min(0.05, Math.max(0, (now - lastClock) / 1000))
      : 0;
    lastClock = astrolabeActive ? now : null;

    if (astrolabeActive && dt > 0) {
      dialAngle = (dialAngle + 0.052 * dt) % TAU;
      reteAngle = (reteAngle - 0.082 * dt) % TAU;
      subDialAngle = (subDialAngle - 0.075 * dt) % TAU;
    }

    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // 1. Hairline Orbits + Whisper-Thin 4-Cardinal Compass Marks on Expanded Ambient Systems
    if (snapshot.orbits.length) {
      const minThemeRadiusByOwner = new Map();
      const maxOuterRadiusByOwner = new Map();
      for (const orbit of snapshot.orbits) {
        if (orbit.depth === 1) {
          const prevMin = minThemeRadiusByOwner.get(orbit.nodeId);
          if (prevMin === undefined || orbit.radius < prevMin) minThemeRadiusByOwner.set(orbit.nodeId, orbit.radius);
          const prevMax = maxOuterRadiusByOwner.get(orbit.nodeId);
          if (prevMax === undefined || orbit.radius > prevMax) maxOuterRadiusByOwner.set(orbit.nodeId, orbit.radius);
        }
      }
      for (const orbit of snapshot.orbits) {
        const reveal = orbit.reveal ?? 1;
        const screenR = orbit.radius * snapshot.scale;
        if (reveal <= 0.01 || screenR < 2) continue;
        ctx.save();
        if (orbit.depth === 1) {
          const isInner = Math.abs(orbit.radius - minThemeRadiusByOwner.get(orbit.nodeId)) < 0.01;
          const isOuter = Math.abs(orbit.radius - maxOuterRadiusByOwner.get(orbit.nodeId)) < 0.01;
          ctx.strokeStyle = isInner
            ? `rgba(214, 178, 111, ${(0.24 * reveal).toFixed(3)})`
            : `rgba(138, 194, 207, ${(0.21 * reveal).toFixed(3)})`;
          ctx.lineWidth = isInner ? 0.8 : 0.78;
          if (isInner) ctx.setLineDash([2, 5]);
          ctx.beginPath();
          ctx.arc(orbit.screen.x, orbit.screen.y, screenR, 0, TAU);
          ctx.stroke();

          // Subtle 4-cardinal compass micro-ticks on ambient expanded outer orbits
          if (isOuter && reveal > 0.35 && screenR >= 30) {
            ctx.setLineDash([]);
            ctx.strokeStyle = `rgba(214, 178, 111, ${(0.24 * reveal).toFixed(3)})`;
            ctx.lineWidth = 0.75;
            const mark = 4;
            const ox = orbit.screen.x;
            const oy = orbit.screen.y;
            ctx.beginPath();
            ctx.moveTo(ox, oy - screenR - mark);
            ctx.lineTo(ox, oy - screenR + 1.5);
            ctx.moveTo(ox, oy + screenR - 1.5);
            ctx.lineTo(ox, oy + screenR + mark);
            ctx.moveTo(ox - screenR - mark, oy);
            ctx.lineTo(ox - screenR + 1.5, oy);
            ctx.moveTo(ox + screenR - 1.5, oy);
            ctx.lineTo(ox + screenR + mark, oy);
            ctx.stroke();
          }
        } else {
          ctx.strokeStyle = `rgba(244, 216, 155, ${(0.26 * reveal).toFixed(3)})`;
          ctx.lineWidth = 0.72;
          ctx.setLineDash([1.5, 4]);
          ctx.beginPath();
          ctx.arc(orbit.screen.x, orbit.screen.y, screenR, 0, TAU);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 2. Museum-Grade Baroque Astrolabe (Only on Explicit Focus/Hover/Selection!)
    let reticleVisible = false;
    let alidadeSettling = false;
    const nodeById = new Map(snapshot.nodes.map(node => [node.id, node]));
    const activeNode = explicitTarget ? nodeById.get(explicitTarget) : null;

    if (activeNode) {
      const workId = activeNode.depth === 2 ? activeNode.workId : activeNode.kind === "work" ? activeNode.id : null;
      const workOrbit = workId && snapshot.secAlpha > 0.45
        ? snapshot.orbits.find(orbit => orbit.depth === 2 && orbit.nodeId === workId)
        : null;

      if (workOrbit) {
        const satR = workOrbit.radius * snapshot.scale;
        const subRadius = Math.max(30, satR + 20);
        const satAngle = activeNode.depth === 2
          ? Math.atan2(activeNode.screen.y - workOrbit.screen.y, activeNode.screen.x - workOrbit.screen.x)
          : null;
        drawWorkSubAstrolabe(ctx, workOrbit.screen.x, workOrbit.screen.y, subRadius, snapshot.secAlpha, satAngle);
        reticleVisible = true;
      } else {
        const personNode = nodeById.get(activeNode.personId);
        if (personNode) {
          const sysOrbits = snapshot.orbits.filter(orbit => orbit.nodeId === personNode.id && orbit.depth === 1);
          const maxOrbit = sysOrbits.reduce((max, item) => Math.max(max, item.radius * snapshot.scale), 0);
          const radius = snapshot.sysAlpha > 0.25 && maxOrbit > 36 ? maxOrbit + 26 : 34;

          let pointerAngle = null;
          if (activeNode.id !== personNode.id && radius >= 46) {
            const desired = Math.atan2(
              activeNode.screen.y - personNode.screen.y,
              activeNode.screen.x - personNode.screen.x,
            );
            if (alidadeOwner !== personNode.id || !astrolabeActive) {
              alidadeOwner = personNode.id;
              alidadeAngle = desired;
            } else {
              const diff = shortestAngleDelta(alidadeAngle, desired);
              if (Math.abs(diff) > 0.004) {
                const step = 1 - Math.exp(-(dt || 0.016) / 0.095);
                alidadeAngle = (alidadeAngle + diff * step + TAU) % TAU;
                alidadeSettling = true;
              } else {
                alidadeAngle = desired;
              }
            }
            pointerAngle = alidadeAngle;
          } else {
            alidadeOwner = null;
          }

          drawHeroAstrolabe(ctx, personNode.screen.x, personNode.screen.y, radius, 1, pointerAngle);
          reticleVisible = true;
        }
      }
    } else {
      alidadeOwner = null;
    }

    // 3. Unified Canvas Edges (Pass A: Ambient, Pass B: Release Cross-Fade, Pass C: Focused Glow)
    let hasEdgeFade = false;
    const focusedEdges = [];
    for (const item of snapshot.edges) {
      if (item.fadeSegments && item.fadeAlpha > 0.01) hasEdgeFade = true;
      if (item.selected || item.highlighted) {
        focusedEdges.push(item);
        continue;
      }
      const style = lineStyles[item.edge.kind === "history" ? item.edge.type : item.edge.kind] ?? lineStyles.承接;
      const baseAlpha = (item.edge.kind === "history" ? 0.28 : 0.34) * (item.reveal ?? 1);
      if (item.fadeSegments && item.fadeAlpha > 0.01) {
        drawEdgePath(ctx, item.fadeSegments, style, baseAlpha * item.fadeAlpha, 0.85, false);
        drawEdgePath(ctx, item.segments, style, baseAlpha * (1 - item.fadeAlpha * 0.5), 0.85, false);
      } else {
        drawEdgePath(ctx, item.segments, style, baseAlpha, 0.85, false);
      }
      drawArrowhead(ctx, item.arrow, style.color, baseAlpha, 0.9);
    }

    for (const item of focusedEdges) {
      const style = lineStyles[item.edge.kind === "history" ? item.edge.type : item.edge.kind] ?? lineStyles.承接;
      const alpha = 0.96 * (item.reveal ?? 1);
      if (item.fadeSegments && item.fadeAlpha > 0.01) {
        drawEdgePath(ctx, item.fadeSegments, style, alpha * item.fadeAlpha * 0.65, 1.35, false);
      }
      drawEdgePath(ctx, item.segments, style, alpha, 1.75, true);
      drawArrowhead(ctx, item.arrow, style.color, alpha, 1.65);
    }

    return {
      animating: (astrolabeActive && reticleVisible) || alidadeSettling || hasEdgeFade,
    };
  }

  return { render };
}

/* ==========================================================================
   Engraved Baroque Celestial Node Glyphs (Bold, Crisp, Generous Proportions)
   ========================================================================== */

function createGlyphSvg(node) {
  const icon = svg("svg");
  setAttr(icon, { class: "star-glyph", viewBox: "-20 -20 40 40", "aria-hidden": "true" });

  if (node.kind === "person") {
    if (node.landmark) {
      icon.append(
        setAttr(svg("circle"), { cx: 0, cy: 0, r: 17, fill: "var(--tone)", "fill-opacity": "0.18" }),
        setAttr(svg("polygon"), {
          points: "0,-17 2.8,-4.8 12,-12 4.8,-2.8 17,0 4.8,2.8 12,12 2.8,4.8 0,17 -2.8,4.8 -12,12 -4.8,2.8 -17,0 -4.8,-2.8 -12,-12 -2.8,-4.8",
          fill: "var(--tone)",
          stroke: "#fff7e2",
          "stroke-opacity": "0.62",
          "stroke-width": "0.65",
        }),
        setAttr(svg("circle"), { cx: 0, cy: 0, r: 3.4, fill: "#fffaf0" }),
      );
    } else {
      icon.append(
        setAttr(svg("circle"), { cx: 0, cy: 0, r: 14, fill: "var(--tone)", "fill-opacity": "0.16" }),
        setAttr(svg("polygon"), {
          points: "0,-14.5 3.0,-3.0 14.5,0 3.0,3.0 0,14.5 -3.0,3.0 -14.5,0 -3.0,-3.0",
          fill: "var(--tone)",
        }),
        setAttr(svg("circle"), { cx: 0, cy: 0, r: 3.8, fill: "#fff8ea" }),
      );
    }
    return icon;
  }

  if (node.kind === "theme") {
    icon.append(
      setAttr(svg("polygon"), {
        points: "0,-15.5 15.5,0 0,15.5 -15.5,0",
        fill: "#0b1524",
        "fill-opacity": "0.9",
        stroke: "var(--tone)",
        "stroke-width": "1.6",
      }),
      setAttr(svg("polygon"), {
        points: "0,-10 10,0 0,10 -10,0",
        fill: "none",
        stroke: "#f6dfb0",
        "stroke-opacity": "0.62",
        "stroke-width": "0.95",
      }),
      setAttr(svg("circle"), { cx: 0, cy: 0, r: 3.6, fill: "#f9e8c3" }),
    );
    return icon;
  }

  if (node.kind === "work") {
    if (node.maturity === "deep") {
      icon.append(
        setAttr(svg("ellipse"), {
          cx: 0, cy: 0, rx: 18.5, ry: 6.2,
          transform: "rotate(-22)",
          fill: "none", stroke: "#e6c381", "stroke-width": "1.45", "stroke-opacity": "0.84",
        }),
        setAttr(svg("circle"), {
          cx: 0, cy: 0, r: 10.6,
          fill: "#0c192a", stroke: "#e6c381", "stroke-width": "1.55",
        }),
        setAttr(svg("path"), {
          d: "M -4.5 -8.8 A 10 10 0 0 1 6.4 7.8 A 7.2 9.6 0 0 0 -4.5 -8.8 Z",
          fill: "#dfbe82", "fill-opacity": "0.62",
        }),
        setAttr(svg("ellipse"), {
          cx: 0, cy: 0, rx: 18.5, ry: 6.2,
          transform: "rotate(-22)",
          fill: "none", stroke: "#f8e2b2", "stroke-width": "1.25",
          "stroke-dasharray": "30 38", "stroke-dashoffset": "-2",
        }),
      );
    } else if (node.maturity === "guided") {
      icon.append(
        setAttr(svg("circle"), {
          cx: 0, cy: 0, r: 11.5,
          fill: "#0b1726", stroke: "#9ac9d8", "stroke-width": "1.5",
        }),
        setAttr(svg("path"), {
          d: "M 0 -10.8 A 10.8 10.8 0 1 1 0 10.8 A 5.6 10.8 0 1 0 0 -10.8 Z",
          fill: "#dec99e", "fill-opacity": "0.78",
        }),
      );
    } else {
      icon.append(
        setAttr(svg("circle"), {
          cx: 0, cy: 0, r: 9.8,
          fill: "#091321", stroke: "#91b2c8", "stroke-width": "1.5", "stroke-opacity": "0.9",
        }),
        setAttr(svg("circle"), { cx: 0, cy: 0, r: 3.4, fill: "#c8dce8" }),
      );
    }
    return icon;
  }

  if (node.kind === "volume") {
    icon.append(
      setAttr(svg("circle"), { cx: 0, cy: 0, r: 14.5, fill: "#f0d396", "fill-opacity": "0.14" }),
      setAttr(svg("circle"), { cx: 0, cy: 0, r: 10.5, fill: "#0a1626", stroke: "#f2d699", "stroke-width": "1.7" }),
      setAttr(svg("circle"), { cx: 0, cy: 0, r: 4.2, fill: "#faebc4" }),
    );
  } else {
    icon.append(
      setAttr(svg("circle"), { cx: 0, cy: 0, r: 14, fill: "#9ed2e0", "fill-opacity": "0.14" }),
      setAttr(svg("polygon"), {
        points: "0,-11.5 11.5,0 0,11.5 -11.5,0",
        fill: "#0b1829", stroke: "#a8dbe8", "stroke-width": "1.7",
      }),
      setAttr(svg("circle"), { cx: 0, cy: 0, r: 3.6, fill: "#edf8fc" }),
    );
  }
  return icon;
}

/* ==========================================================================
   Main Renderer Factory
   ========================================================================== */

export function createRenderer({
  graph, viewport, skyStatic, skyDynamic, invalidate, onNode, onEdge, onRegion, onHover, onPointer, onFocusNode, onBackground,
}) {
  const staticLayer = createStaticSkyCanvas(skyStatic, graph.data.nebulaAtlas, invalidate);
  const participants = new Map(graph.data.nebulae.map(band => {
    const rgb = [1, 3, 5].map(i => parseInt(band.color.slice(i, i + 2), 16));
    const nodes = new Map();
    for (const id of band.themeIds) {
      nodes.set(id, 1);
      nodes.set(graph.nodes.get(id).personId, 0.54);
    }
    for (const path of band.paths) {
      for (const id of path.via) nodes.set(id, 0.84);
    }
    for (const id of band.coreIds) nodes.set(id, 1.25);
    return [band.id, { rgb, nodes }];
  }));
  const accents = new Map();
  let lastWeights;

  // Shade shared stars with all their selected colors, independent of click order.
  function updateAccents(weights) {
    if (lastWeights === weights) return;
    lastWeights = weights;
    accents.clear();
    for (const [id, { rgb, nodes }] of participants) {
      if (!weights[id]) continue;
      for (const [nodeId, emphasis] of nodes) {
        const weight = weights[id] * emphasis;
        const accent = accents.get(nodeId) ?? { rgb: [0, 0, 0], total: 0 };
        accent.total += weight;
        for (let i = 0; i < 3; i++) accent.rgb[i] += rgb[i] * weight;
        accents.set(nodeId, accent);
      }
    }
    for (const accent of accents.values()) {
      accent.color = "rgb(" + accent.rgb.map(c => Math.round(c / accent.total)).join(",") + ")";
    }
  }
  const dynamicLayer = createDynamicCanvas(skyDynamic);

  const zones = dom("div", "chart-zones");
  const stars = dom("div", "chart-stars");
  const beyond = dom("div", "chart-beyond");
  const time = dom("div", "chart-time");
  time.setAttribute("aria-hidden", "true");
  viewport.append(zones, stars, beyond, time);

  let lastSnapshot = null;
  let hoveredEdgeId = null;

  function localPoint(event) {
    const box = viewport.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  viewport.addEventListener("pointermove", event => {
    const point = localPoint(event);
    onPointer?.(event.pointerType === "touch" ? null : point);
    if (event.target.closest("button")) {
      if (hoveredEdgeId) {
        hoveredEdgeId = null;
        viewport.classList.remove("is-edge-hover");
      }
      return;
    }
    if (!lastSnapshot) return;
    const hit = hitTestEdges(lastSnapshot.edges, point.x, point.y, 7);
    const nextId = hit ? hit.edge.id : null;
    if (nextId !== hoveredEdgeId) {
      hoveredEdgeId = nextId;
      viewport.classList.toggle("is-edge-hover", Boolean(nextId));
      onHover(nextId);
    }
  });

  viewport.addEventListener("pointerleave", () => {
    onPointer?.(null);
    if (hoveredEdgeId) {
      hoveredEdgeId = null;
      viewport.classList.remove("is-edge-hover");
      onHover(null);
    }
  });

  viewport.addEventListener("click", event => {
    if (event.target.closest("button")) return;
    if (lastSnapshot) {
      const point = localPoint(event);
      const hit = hitTestEdges(lastSnapshot.edges, point.x, point.y, 7);
      if (hit) {
        onEdge(hit.edge.id);
        return;
      }
    }
    onBackground();
  });

  // Bounded ID-keyed off-screen DOM cache (preserves closures, SVG glyphs & keyboard focus!)
  const nodePool = new Map();
  const labelCache = new Map();
  const labelQuadrant = new Map();
  const zoneElements = new Map();
  const timeElements = new Map();
  const remoteElements = new Map();

  const overviewTraditions = new Set(graph.data.layouts.history.overviewTraditionIds);
  const compactTraditions = new Set(graph.data.layouts.history.compactTraditionIds);

  function nodeColor(node) {
    if (node.kind === "theme") return node.record.color ?? "#e6c381";
    return node.record.color ?? colorByEra.get(graph.nodes.get(node.personId).record.era) ?? "#e6c381";
  }

  function displayLabel(node) {
    let cached = labelCache.get(node.id);
    if (cached) return cached;
    let text = node.label;
    if (node.kind === "work") {
      text = `《${node.label}》`;
    } else if (node.depth === 2) {
      const raw = (node.record.name || node.label || "").trim();
      const workTitle = graph.nodes.get(node.workId)?.label;
      if (workTitle) {
        const stripped = raw.replace(new RegExp(`^《${workTitle.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}》\\s*[·：:\\-]?\\s*`, "u"), "");
        text = stripped || raw;
      } else {
        text = raw;
      }
    }
    cached = { text, width: Math.min(185, Math.max(30, Array.from(text).length * 12.6)) };
    labelCache.set(node.id, cached);
    return cached;
  }

  function computeGlyphDiameter(node, snapshot) {
    if (node.kind === "person") {
      const sysBoost = snapshot.sysAlpha ?? 0;
      const base = node.landmark ? 24 : 16;
      const expanded = node.landmark ? 38 : 29;
      return base + (expanded - base) * sysBoost;
    }
    if (node.kind === "theme") return 26;
    if (node.kind === "work") {
      const secBoost = snapshot.secAlpha ?? 0;
      const base = node.maturity === "deep" ? 34 : node.maturity === "guided" ? 26 : 22;
      return base + (node.maturity === "deep" ? 8 : 3) * secBoost;
    }
    return 24;
  }

  function makeNodeEntry(node) {
    const button = dom("button", "star-node star-" + node.kind);
    button.type = "button";
    button.dataset.nodeId = node.id;
    button.dataset.depth = node.depth;
    button.dataset.kind = node.kind;
    if (node.maturity) button.dataset.maturity = node.maturity;

    const owner = graph.nodes.get(node.personId).label;
    button.setAttribute("aria-label", node.depth ? `${owner} · ${nodeLabels[node.kind]} · ${node.label}` : node.label);
    const tone = nodeColor(node);
    button.style.setProperty("--tone", tone);
    button.style.setProperty("--raw-tone", tone);
    button.style.width = GLYPH_BASE + "px";
    button.style.height = GLYPH_BASE + "px";

    const visual = dom("span", "star-visual");
    const glyph = createGlyphSvg(node);
    glyph.style.width = GLYPH_BASE + "px";
    glyph.style.height = GLYPH_BASE + "px";
    visual.append(glyph);

    const label = dom("span", "star-label");
    label.setAttribute("aria-hidden", "true");
    const caption = dom("span", "star-name");
    caption.textContent = displayLabel(node).text;
    label.append(caption);

    button.append(visual, label);
    button.addEventListener("click", () => onNode(node.id));
    button.addEventListener("pointerenter", () => {
      if (hoveredEdgeId) {
        hoveredEdgeId = null;
        viewport.classList.remove("is-edge-hover");
      }
      onHover(node.id);
    });
    button.addEventListener("pointerleave", () => onHover(null));
    button.addEventListener("focus", () => onFocusNode?.(node.id));
    button.addEventListener("blur", () => onFocusNode?.(null));
    stars.append(button);
    return {
      button, visual, visible: true, lastTransform: "", lastScale: "", lastOpacity: "",
      lastPointer: "", lastPicked: false, lastHighlighted: false, lastLandmark: false,
      lastHasLabel: false, lastLx: "", lastLy: "",
    };
  }

  function syncNodes(snapshot) {
    const activeIds = new Set();
    const { weights, focus } = snapshot.nebulaBlend;
    updateAccents(weights);
    for (const node of snapshot.nodes) {
      activeIds.add(node.id);
      let entry = nodePool.get(node.id);
      if (!entry) {
        entry = makeNodeEntry(node);
      } else {
        // LRU touch
        nodePool.delete(node.id);
      }
      nodePool.set(node.id, entry);

      const { button, visual } = entry;
      if (!entry.visible) {
        button.hidden = false;
        button.style.display = "";
        entry.visible = true;
      }

      const transform = `translate3d(${node.screen.x.toFixed(3)}px, ${node.screen.y.toFixed(3)}px, 0) translate(-50%, -50%)`;
      if (transform !== entry.lastTransform) {
        button.style.transform = transform;
        entry.lastTransform = transform;
      }

      const reveal = node.reveal ?? 1;
      const accent = accents.get(node.id);
      const intensity = node.kind === "person" ? snapshot.nebulaAlpha : 1;
      const glow = accent && intensity > 0 ? accent.color : "";
      if (entry.lastGlow !== glow) {
        button.style.setProperty("--nebula", glow);
        button.classList.toggle("in-nebula", Boolean(glow));
        entry.lastGlow = glow;
      }
      const strength = accent ? Math.min(0.8, 0.44 * accent.total) * intensity : 0;
      if (entry.lastStrength !== strength) {
        button.style.setProperty("--nebula-strength", strength.toFixed(3));
        entry.lastStrength = strength;
      }
      const related = accents.get(node.personId)?.total ?? 0;
      const dim = node.highlighted || node.selected ? 0 : Math.max(0, focus - related);
      const opacity = (reveal * (1 - 0.72 * snapshot.nebulaAlpha * dim)).toFixed(3);
      if (opacity !== entry.lastOpacity) {
        button.style.opacity = opacity;
        entry.lastOpacity = opacity;
      }

      const pointer = reveal > 0.35 ? "auto" : "none";
      if (pointer !== entry.lastPointer) {
        button.style.pointerEvents = pointer;
        entry.lastPointer = pointer;
      }

      if (node.selected !== entry.lastPicked) {
        button.classList.toggle("is-picked", node.selected);
        entry.lastPicked = node.selected;
      }
      if (node.highlighted !== entry.lastHighlighted) {
        button.classList.toggle("is-link-endpoint", node.highlighted);
        entry.lastHighlighted = node.highlighted;
      }
      const isLandmark = node.landmark && node.kind === "person";
      if (isLandmark !== entry.lastLandmark) {
        button.classList.toggle("star-landmark", isLandmark);
        entry.lastLandmark = isLandmark;
      }

      const diameter = computeGlyphDiameter(node, snapshot) * (0.65 + 0.35 * reveal);
      const scale = `scale(${Math.max(0.28, diameter / GLYPH_BASE).toFixed(3)})`;
      if (scale !== entry.lastScale) {
        visual.style.transform = scale;
        entry.lastScale = scale;
      }
    }

    // Hide off-screen cached nodes and evict oldest hidden non-focused nodes beyond limit
    for (const [id, entry] of nodePool) {
      if (activeIds.has(id)) continue;
      if (entry.visible) {
        if (document.activeElement === entry.button) entry.button.blur();
        entry.button.hidden = true;
        entry.button.style.display = "none";
        if (entry.lastHasLabel) {
          entry.button.classList.remove("has-label");
          entry.lastHasLabel = false;
        }
        entry.visible = false;
      }
    }
    if (nodePool.size > NODE_CACHE_LIMIT) {
      for (const [id, entry] of nodePool) {
        if (nodePool.size <= NODE_CACHE_LIMIT) break;
        if (activeIds.has(id) || document.activeElement === entry.button) continue;
        entry.button.remove();
        nodePool.delete(id);
        labelQuadrant.delete(id);
      }
    }
  }

  function labelNodes(snapshot, preOccupied) {
    const grid = new Map();
    function insertBox(box) {
      const minX = Math.floor((box.left - 5) / GRID_CELL);
      const maxX = Math.floor((box.right + 5) / GRID_CELL);
      const minY = Math.floor((box.top - 4) / GRID_CELL);
      const maxY = Math.floor((box.bottom + 4) / GRID_CELL);
      for (let gx = minX; gx <= maxX; gx++) {
        for (let gy = minY; gy <= maxY; gy++) {
          const key = gx * 65536 + gy;
          let bucket = grid.get(key);
          if (!bucket) {
            bucket = [];
            grid.set(key, bucket);
          }
          bucket.push(box);
        }
      }
    }

    function overlaps(box) {
      const minX = Math.floor((box.left - 5) / GRID_CELL);
      const maxX = Math.floor((box.right + 5) / GRID_CELL);
      const minY = Math.floor((box.top - 4) / GRID_CELL);
      const maxY = Math.floor((box.bottom + 4) / GRID_CELL);
      for (let gx = minX; gx <= maxX; gx++) {
        for (let gy = minY; gy <= maxY; gy++) {
          const bucket = grid.get(gx * 65536 + gy);
          if (!bucket) continue;
          for (const other of bucket) {
            if (other.left < box.right + 5 && other.right + 5 > box.left
              && other.top < box.bottom + 4 && other.bottom + 4 > box.top) return true;
          }
        }
      }
      return false;
    }

    for (const box of preOccupied) insertBox(box);
    const structureOverview = snapshot.mode === "structure" && snapshot.level === 0;
    if (structureOverview) {
      // Keep captions clear of nearby stars, including those labelled later.
      for (const node of snapshot.nodes) {
        if (node.depth) continue;
        const { x, y } = node.screen;
        const radius = node.landmark ? 10 : 6;
        insertBox({ left: x - radius, right: x + radius, top: y - radius, bottom: y + radius });
      }
    }

    const labelBounds = {
      left: snapshot.area.left,
      right: snapshot.area.right,
      top: snapshot.area.top,
      bottom: snapshot.level === 0 && !structureOverview
        ? Math.min(snapshot.area.bottom, snapshot.size.height - 96)
        : snapshot.area.bottom,
    };
    const priority = node => (node.selected ? 24 : 0) + (node.highlighted ? 12 : 0)
      + (node.kind === "person" ? (node.landmark ? 9 : 4) : node.depth === snapshot.level ? 6 : 2);
    const ordered = [...snapshot.nodes].sort((a, b) => priority(b) - priority(a));

    for (const node of ordered) {
      const entry = nodePool.get(node.id);
      if (!entry) continue;
      const { button } = entry;
      if ((node.reveal ?? 1) < 0.48 && !node.selected) {
        if (entry.lastHasLabel) {
          button.classList.remove("has-label");
          entry.lastHasLabel = false;
        }
        continue;
      }

      const { width } = displayLabel(node);
      const height = 18;
      const { x, y } = node.screen;
      const offset = Math.round(computeGlyphDiameter(node, snapshot) * 0.56) + 7;

      const candidates = [
        [0, offset],
        [0, -(offset + height)],
        [width / 2 + offset, -height / 2],
        [-(width / 2 + offset), -height / 2],
      ];

      if (structureOverview && !node.depth) {
        for (const shift of [width * 0.16, -width * 0.16, width * 0.36, -width * 0.36]) {
          candidates.push([shift, offset], [shift, -(offset + height)]);
        }
      }

      // A diagonal placement may no longer exist after a level or mode change.
      const prevIdx = labelQuadrant.get(node.id) ?? 0;
      const order = candidates.map((_, idx) => idx);
      if (prevIdx > 0 && prevIdx < order.length) order.unshift(...order.splice(prevIdx, 1));

      let placed = null;
      for (const idx of order) {
        const [lx, ly] = candidates[idx];
        const box = {
          left: x + lx - width / 2,
          right: x + lx + width / 2,
          top: y + ly,
          bottom: y + ly + height,
        };
        if (inside({ x: box.left, y: box.top }, labelBounds)
          && inside({ x: box.right, y: box.bottom }, labelBounds)
          && !overlaps(box)) {
          placed = { idx, lx, ly, box };
          break;
        }
      }

      if (placed) {
        labelQuadrant.set(node.id, placed.idx);
        if (!entry.lastHasLabel) {
          button.classList.add("has-label");
          entry.lastHasLabel = true;
        }
        const lxStr = placed.lx.toFixed(1) + "px";
        const lyStr = placed.ly.toFixed(1) + "px";
        if (lxStr !== entry.lastLx) {
          button.style.setProperty("--lx", lxStr);
          entry.lastLx = lxStr;
        }
        if (lyStr !== entry.lastLy) {
          button.style.setProperty("--ly", lyStr);
          entry.lastLy = lyStr;
        }
        insertBox(placed.box);
      } else {
        if (entry.lastHasLabel) {
          button.classList.remove("has-label");
          entry.lastHasLabel = false;
        }
      }
    }
  }

  function draw(snapshot, options = {}) {
    lastSnapshot = snapshot;

    // 1. Static Sky Layer — 0 redraws during steady orbit!
    staticLayer.render(snapshot);

    // 2. Dynamic Astrolabe + Unified Canvas Edges Layer
    const dynamicStatus = dynamicLayer.render(snapshot, options);

    // 3. Tradition labels
    const labelTraditions = snapshot.size.width < 840 ? compactTraditions : overviewTraditions;
    const shownRegions = snapshot.regions.filter(region => inside(region.center, snapshot.area, -28)
      && (region.active || labelTraditions.has(region.id)));
    const spreadLabels = [];
    for (const region of shownRegions) {
      const previous = spreadLabels.find(entry => Math.abs(entry.center.x - region.center.x) < 105
        && Math.abs(entry.center.y - region.center.y) < 30);
      if (!previous || region.active) spreadLabels.push(region);
    }

    const regionBoxes = [];
    sync(zoneElements, spreadLabels, region => region.id, region => {
      const button = dom("button", "zone-label");
      button.type = "button";
      button.textContent = region.label;
      button.addEventListener("click", () => onRegion(region.id));
      zones.append(button);
      return button;
    }, (button, region) => {
      button.style.opacity = (region.reveal ?? 1).toFixed(3);
      const y = Math.max(snapshot.area.top + 14, region.center.y - 28);
      placeGpu(button, region.center.x, y);
      button.setAttribute("aria-pressed", String(region.active));
      const w = Array.from(region.label).length * 13 + 12;
      regionBoxes.push({ left: region.center.x - w / 2, right: region.center.x + w / 2, top: y - 10, bottom: y + 10 });
    });

    // 4. Remote Off-Screen Relation Beacons (on True Curve Intersections!)
    const placedRemotes = [];
    const remoteBoxes = [];
    sync(remoteElements, snapshot.remotes, item => item.node.id, ({ node }) => {
      const button = dom("button", "beyond-node");
      button.type = "button";
      button.textContent = displayLabel(node).text;
      button.title = graph.nodes.get(node.personId).label + " · " + node.label;
      button.style.setProperty("--tone", nodeColor(node));
      button.addEventListener("click", () => onNode(node.id));
      beyond.append(button);
      return button;
    }, (button, item) => {
      const x = Math.max(snapshot.area.left + 64, Math.min(snapshot.area.right - 64, item.screen.x));
      let y = Math.max(snapshot.area.top + 20, Math.min(snapshot.area.bottom - 20, item.screen.y));
      for (const offset of [0, 30, -30, 60, -60, 90, -90]) {
        const candidate = y + offset;
        if (candidate < snapshot.area.top + 18 || candidate > snapshot.area.bottom - 18) continue;
        if (placedRemotes.every(other => Math.abs(other.x - x) > 120 || Math.abs(other.y - candidate) >= 28)) {
          y = candidate;
          break;
        }
      }
      placedRemotes.push({ x, y });
      const w = Math.min(180, Array.from(displayLabel(item.node).text).length * 12 + 34);
      remoteBoxes.push({ left: x - w / 2, right: x + w / 2, top: y - 14, bottom: y + 14 });
      placeGpu(button, x, y);
    });

    // 5. Pure Celestial Nodes + Spatial-Grid Hysteresis Labels
    syncNodes(snapshot);
    labelNodes(snapshot, [...regionBoxes, ...remoteBoxes]);

    // 6. Chronological Hairline Ticks
    const timeY = snapshot.size.height - 72;
    time.style.setProperty("--time-y", timeY + "px");
    time.style.opacity = (snapshot.ovAlpha ?? 1).toFixed(3);
    time.hidden = !snapshot.ticks.length;
    let lastX = -Infinity;
    const ticks = snapshot.ticks.filter(tick => {
      if (tick.x < 36 || tick.x > snapshot.size.width - 36) return false;
      if (tick.x - lastX < 62) return false;
      lastX = tick.x;
      return true;
    });
    sync(timeElements, ticks, tick => tick.label, tick => {
      const mark = dom("span", "year-mark");
      mark.textContent = tick.label;
      time.append(mark);
      return mark;
    }, (mark, tick) => placeGpu(mark, tick.x, timeY - 10));

    return dynamicStatus;
  }

  return { draw };
}
