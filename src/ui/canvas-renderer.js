import { ensurePolyline, hitTestEdges } from "../engine/edge-geometry.js";
import { nodeLabels } from "../engine/graph-model.js";
import { inside } from "../engine/scene.js";
import {
  getHaloSprite,
  getPersonIdentity,
  getPlanetPhaseCanvas,
  getPlanetSurfaceCanvas,
  getVolumeMoonSprite,
  getWorkIdentity,
  hasPlanetSurfaceCanvas,
  PLANET_SPRITE_DRAW_SCALE,
  rgba,
  stableHash,
  VOLUME_MOON_DRAW_SCALE,
} from "./celestial-identity.js";
import { createCosmosWebGL, INSTANCE_STRIDE, MAX_STARS } from "./cosmos-webgl.js";

export const eras = [
  { id: "ancient", title: "古典时代", short: "古典", color: "#e8c682" },
  { id: "medieval", title: "晚古与中世纪", short: "中世纪", color: "#d8997e" },
  { id: "renaissance", title: "文艺复兴", short: "文艺复兴", color: "#89bfa4" },
  { id: "modern", title: "近代", short: "近代", color: "#82b8d6" },
  { id: "nineteenth", title: "十九世纪", short: "十九世纪", color: "#aba2dc" },
  { id: "twentieth", title: "二十世纪", short: "二十世纪", color: "#d499b8" },
];
const colorByEra = new Map(eras.map(era => [era.id, era.color]));

export const lineStyles = {
  师承: { color: "#e6c37c" },
  承接: { color: "#7eb5cf" },
  回应: { color: "#dc8568", dash: [5, 4.5] },
  交往: { color: "#8fc2a5", dash: [1.5, 4.5] },
  对读: { color: "#b99fe0", dash: [2, 5.5] },
  "theme-work": { color: "#d4b476" },
  "theme-relation": { color: "#b6a9d6", dash: [3.5, 4.5] },
  "work-section": { color: "#e2c996", dash: [1.5, 3.8] },
};

const NODE_CACHE_LIMIT = 280;
const GRID_CELL = 44;
const TAU = Math.PI * 2;
const RING_SHADOW_A0 = Math.asin(0.04);
const RING_SHADOW_A1 = Math.asin(0.16);
const dom = (tag, className) => Object.assign(document.createElement(tag), { className });

let sparkSprites = null;
function getSparkSprites() {
  if (sparkSprites) return sparkSprites;
  const size = 32;
  const half = size / 2;
  const steps = 5;
  sparkSprites = new Array(steps);
  for (let s = 0; s < steps; s++) {
    const frac = 1 - s / steps;
    const off = document.createElement("canvas");
    off.width = size;
    off.height = size;
    const octx = off.getContext("2d");
    const grad = octx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0, `rgba(255, 248, 234, ${(0.76 * frac * frac).toFixed(4)})`);
    grad.addColorStop(0.5, `rgba(240, 206, 142, ${(0.30 * frac).toFixed(4)})`);
    grad.addColorStop(1, "rgba(240, 206, 142, 0)");
    octx.fillStyle = grad;
    octx.fillRect(0, 0, size, size);
    sparkSprites[s] = off;
  }
  return sparkSprites;
}

let cumScratch = new Float32Array(256);
function ensureCumScratch(len) {
  if (cumScratch.length < len) {
    cumScratch = new Float32Array(Math.max(len, cumScratch.length * 2));
  }
  return cumScratch;
}

const edgeSeedCache = new WeakMap();
function getEdgeSeeds(edge) {
  let entry = edgeSeedCache.get(edge);
  if (!entry) {
    entry = { phase01: hash01(edge.id), motes: [] };
    edgeSeedCache.set(edge, entry);
  }
  return entry;
}

const curvedTextCache = new Map();
const CURVED_TEXT_CACHE_LIMIT = 24;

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

function hash01(str) {
  return (stableHash(str) % 10000) / 10000;
}

function compassArrow(dx, dy) {
  const angle = Math.atan2(dy, dx);
  const dirs = ["→", "↘", "↓", "↙", "←", "↖", "↑", "↗"];
  const idx = Math.round(((angle + TAU) % TAU) / (TAU / 8)) % 8;
  return dirs[idx];
}

/* ==========================================================================
   Exact Canvas Text Measurement & Chinese Semantic Line Breaking
   ========================================================================== */

const measureCanvas = document.createElement("canvas");
const measureCtx = measureCanvas.getContext("2d");
let lastMeasureFont = "";

function measureLinePx(text, font, letterSpacing = 0) {
  if (lastMeasureFont !== font) {
    measureCtx.font = font;
    lastMeasureFont = font;
  }
  const base = measureCtx.measureText(text).width;
  const count = Array.from(text).length;
  return base + Math.max(0, count - 1) * letterSpacing;
}

const BREAK_AFTER = new Set(["·", "、", "：", "，", "》", "”", "）", "—", " "]);
const BREAK_BEFORE = new Set(["与", "及", "《", "“", "（", "论"]);
const NO_LINE_START = new Set(["·", "、", "：", "，", "。", "》", "”", "）", "！", "？"]);

function breakChineseLines(rawText, maxPx, font, letterSpacing, maxLines = 2) {
  const text = String(rawText || "").trim();
  if (!text) return { lines: [""], width: 32 };
  const fullW = measureLinePx(text, font, letterSpacing);
  if (fullW <= maxPx || maxLines <= 1) {
    return { lines: [text], width: Math.ceil(fullW) };
  }

  const chars = Array.from(text);
  const n = chars.length;

  // Optimal balanced 2-line semantic split (prefers natural pauses & balanced visual widths)
  if (maxLines === 2 || fullW <= maxPx * 1.95) {
    let bestIdx = -1;
    let bestScore = Infinity;
    for (let i = 2; i <= n - 2; i++) {
      if (NO_LINE_START.has(chars[i])) continue;
      const left = chars.slice(0, i).join("");
      const right = chars.slice(i).join("");
      const lw = measureLinePx(left, font, letterSpacing);
      const rw = measureLinePx(right, font, letterSpacing);
      const overflow = Math.max(0, lw - maxPx) * 4 + Math.max(0, rw - maxPx) * 4;
      const balance = Math.abs(lw - rw) * 0.7;
      let semanticBonus = 0;
      if (BREAK_AFTER.has(chars[i - 1])) semanticBonus -= 36;
      else if (BREAK_BEFORE.has(chars[i])) semanticBonus -= 22;
      // Discourage tiny 1-2 char orphans
      const orphanPenalty = (i <= 2 || n - i <= 2) ? 28 : 0;
      const score = overflow + balance + semanticBonus + orphanPenalty;
      if (score < bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }
    if (bestIdx > 0) {
      const a = chars.slice(0, bestIdx).join("").trim();
      const b = chars.slice(bestIdx).join("").trim();
      const aw = measureLinePx(a, font, letterSpacing);
      const bw = measureLinePx(b, font, letterSpacing);
      if (Math.max(aw, bw) <= maxPx * 1.12 || maxLines === 2) {
        return { lines: [a, b], width: Math.ceil(Math.max(aw, bw)) };
      }
    }
  }

  // Greedy semantic wrap up to maxLines
  const lines = [];
  let start = 0;
  while (start < n && lines.length < maxLines) {
    if (lines.length === maxLines - 1) {
      lines.push(chars.slice(start).join("").trim());
      break;
    }
    let end = start + 1;
    let lastGood = -1;
    while (end < n) {
      const cand = chars.slice(start, end + 1).join("");
      if (measureLinePx(cand, font, letterSpacing) > maxPx) break;
      end++;
      if (end < n && !NO_LINE_START.has(chars[end])) {
        if (BREAK_AFTER.has(chars[end - 1]) || BREAK_BEFORE.has(chars[end])) lastGood = end;
      }
    }
    const cut = lastGood > start + 2 ? lastGood : end;
    lines.push(chars.slice(start, cut).join("").trim());
    start = cut;
  }
  const width = Math.ceil(Math.max(...lines.map(l => measureLinePx(l, font, letterSpacing))));
  return { lines, width };
}

/* ==========================================================================
   Precision Geometry & Celestial Drawing Primitives (HiDPI 2D Canvas)
   ========================================================================== */

function appendSegments(ctx, segments) {
  const first = segments[0];
  if (first.type === "arc") {
    ctx.moveTo(first.cx + first.r * Math.cos(first.start), first.cy + first.r * Math.sin(first.start));
  } else {
    ctx.moveTo(first.x1, first.y1);
  }
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (s.type === "quad") {
      ctx.quadraticCurveTo(s.cx, s.cy, s.x2, s.y2);
    } else if (s.type === "arc") {
      ctx.arc(s.cx, s.cy, s.r, s.start, s.end, Boolean(s.anticlockwise));
    } else {
      ctx.lineTo(s.x2, s.y2);
    }
  }
}

function traceSegments(ctx, segments) {
  if (!segments || !segments.length) return false;
  ctx.beginPath();
  appendSegments(ctx, segments);
  return true;
}

const sampleOut = { x: 0, y: 0 };
function samplePointAtDistance(polyline, cumLengths, totalLength, targetDist) {
  const len = polyline.length;
  if (!len) return null;
  if (targetDist <= 0) return polyline[0];
  if (targetDist >= totalLength) return polyline[len - 1];
  let lo = 0;
  let hi = len - 1;
  while (lo < hi - 1) {
    const mid = (lo + hi) >> 1;
    if (cumLengths[mid] <= targetDist) lo = mid;
    else hi = mid;
  }
  const segLen = Math.max(1e-5, cumLengths[hi] - cumLengths[lo]);
  const t = (targetDist - cumLengths[lo]) / segLen;
  const a = polyline[lo];
  const b = polyline[hi];
  sampleOut.x = a.x + (b.x - a.x) * t;
  sampleOut.y = a.y + (b.y - a.y) * t;
  return sampleOut;
}

function drawCurvedText(ctx, text, cx, cy, radius, centerAngle, spreadPerChar, alpha, colorRgb = [226, 198, 144]) {
  if (!text || radius < 66 || alpha <= 0.02) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const qRadius = Math.round(radius * 2) * 0.5;
  const qSpread = Math.round(spreadPerChar * 10000) / 10000;
  const key = `${text}|${qRadius}|${qSpread}|${centerAngle.toFixed(3)}|${colorRgb[0]},${colorRgb[1]},${colorRgb[2]}|${dpr}`;
  let cached = curvedTextCache.get(key);
  if (!cached) {
    const pad = 14;
    const half = Math.ceil(qRadius + pad);
    const size = half * 2;
    const off = document.createElement("canvas");
    off.width = Math.round(size * dpr);
    off.height = Math.round(size * dpr);
    const octx = off.getContext("2d");
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
    octx.fillStyle = rgba(colorRgb, 0.62);
    octx.font = `500 ${Math.min(10.5, Math.max(7.8, qRadius * 0.043)).toFixed(1)}px "Cormorant Garamond", Georgia, serif`;
    octx.textAlign = "center";
    octx.textBaseline = "middle";
    const chars = Array.from(text);
    const totalAngle = (chars.length - 1) * qSpread;
    const start = centerAngle + totalAngle / 2;
    for (let i = 0; i < chars.length; i++) {
      const a = start - i * qSpread;
      octx.save();
      octx.translate(half + Math.cos(a) * qRadius, half + Math.sin(a) * qRadius);
      octx.rotate(a - Math.PI / 2);
      octx.fillText(chars[i], 0, 0);
      octx.restore();
    }
    cached = { canvas: off, half, size };
    curvedTextCache.set(key, cached);
    if (curvedTextCache.size > CURVED_TEXT_CACHE_LIMIT) {
      curvedTextCache.delete(curvedTextCache.keys().next().value);
    }
  }
  const prevAlpha = ctx.globalAlpha;
  ctx.globalAlpha = prevAlpha * alpha;
  ctx.drawImage(cached.canvas, cx - cached.half, cy - cached.half, cached.size, cached.size);
  ctx.globalAlpha = prevAlpha;
}

function appendArrowhead(ctx, arrow) {
  const { tipX, tipY, angle } = arrow;
  const wing = 5.4;
  ctx.moveTo(tipX - wing * Math.cos(angle + 0.46), tipY - wing * Math.sin(angle + 0.46));
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(tipX - wing * Math.cos(angle - 0.46), tipY - wing * Math.sin(angle - 0.46));
}

function drawSolarPhotosphere(ctx, x, y, r, identity, alpha, time) {
  if (r < 6 || alpha <= 0.04) return;
  const { patina } = identity;
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;

  // Weightless astronomical eyepiece optical Airy arcs (replaces flat sun-disc cartoon!)
  ctx.strokeStyle = rgba(patina.bright, 0.24);
  ctx.lineWidth = 0.55;
  for (let i = 0; i < 4; i++) {
    const a0 = time * 0.05 + i * (Math.PI / 2) + 0.22;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.15, a0, a0 + 0.92);
    ctx.stroke();
  }

  // Whisper-thin cardinal optical hairlines fading cleanly into the void
  ctx.strokeStyle = rgba(patina.mid, 0.20);
  ctx.lineWidth = 0.45;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI / 2);
    ctx.moveTo(Math.cos(a) * (r * 0.95), Math.sin(a) * (r * 0.95));
    ctx.lineTo(Math.cos(a) * (r * 1.62), Math.sin(a) * (r * 1.62));
  }
  ctx.stroke();
  ctx.restore();
}

function drawFacetedThemeCrystal(ctx, x, y, r, color, patina, alpha, active) {
  // Unified "Light & Meridian" Optical Intersection Node (replaces bulky cartoon 4-point star sticker!)
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;

  const rad = r * (active ? 1.14 : 0.96);
  const tint = active ? "#fff8e8" : (color || rgba(patina.bright, 0.84));

  // 1. Ethereal soft photonic halo (cached per patina & active state)
  const halo = getHaloSprite(
    `theme:${patina.id}:${active ? 1 : 0}`,
    patina.bright, active ? 0.34 : 0.20,
    0.55, patina.mid, active ? 0.12 : 0.06,
  );
  const haloR = rad * 1.65;
  ctx.drawImage(halo, -haloR, -haloR, haloR * 2, haloR * 2);

  // 2. Razor-fine broken celestial coordinate crosshair filaments (sextant apsis intersection)
  const innerGap = Math.max(3.2, rad * 0.36);
  const armLen = rad * (active ? 1.18 : 1.02);
  ctx.strokeStyle = tint;
  ctx.globalAlpha = alpha * (active ? 0.84 : 0.56);
  ctx.lineWidth = active ? 0.78 : 0.60;
  ctx.beginPath();
  ctx.moveTo(0, -armLen);
  ctx.lineTo(0, -innerGap);
  ctx.moveTo(0, innerGap);
  ctx.lineTo(0, armLen);
  ctx.moveTo(-armLen, 0);
  ctx.lineTo(-innerGap, 0);
  ctx.moveTo(innerGap, 0);
  ctx.lineTo(armLen, 0);
  ctx.stroke();

  // 3. Whisper-fine concentric engraved apsis ring (open & weightless)
  ctx.strokeStyle = rgba(patina.bright, active ? 0.76 : 0.42);
  ctx.lineWidth = active ? 0.72 : 0.55;
  ctx.beginPath();
  ctx.arc(0, 0, rad * 0.62, 0, TAU);
  ctx.stroke();

  if (active) {
    ctx.strokeStyle = rgba(patina.mid, 0.44);
    ctx.lineWidth = 0.55;
    for (let q = 0; q < 4; q++) {
      const a0 = q * Math.PI * 0.5 + 0.32;
      ctx.beginPath();
      ctx.arc(0, 0, rad * 1.08, a0, a0 + 0.92);
      ctx.stroke();
    }
  }

  // 4. Tiny incandescent starlight pinpoint heart
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "#fffcf2";
  ctx.beginPath();
  ctx.arc(0, 0, active ? 2.2 : 1.75, 0, TAU);
  ctx.fill();

  ctx.restore();
}

function drawPlanetRings(ctx, radius, ringStyle, tilt, patina, active, backHalf, secAlpha) {
  if (ringStyle === "none") return;
  const start = backHalf ? Math.PI : 0;
  const end = backHalf ? TAU : Math.PI;
  const backDim = backHalf ? 0.48 : 1.0;
  const boost = active ? 1.25 : 1.0;

  ctx.save();
  ctx.rotate(tilt);

  if (ringStyle === "gossamer-twin") {
    // Soft translucent dust veil between twin razor hairlines (never a thick opaque white ring!)
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.94, radius * 0.52, 0, start, end);
    ctx.strokeStyle = rgba(patina.mid, 0.14 * backDim * boost);
    ctx.lineWidth = Math.max(2.0, radius * 0.22);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 2.06, radius * 0.55, 0, start, end);
    ctx.strokeStyle = rgba(patina.bright, 0.52 * backDim * boost);
    ctx.lineWidth = 0.68;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.66, radius * 0.44, 0, start, end);
    ctx.strokeStyle = rgba(patina.bright, (0.34 + 0.16 * secAlpha) * backDim * boost);
    ctx.lineWidth = 0.52;
    ctx.stroke();
  } else if (ringStyle === "gossamer-single") {
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.84, radius * 0.48, 0, start, end);
    ctx.strokeStyle = rgba(patina.mid, 0.12 * backDim * boost);
    ctx.lineWidth = Math.max(1.6, radius * 0.16);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.84, radius * 0.48, 0, start, end);
    ctx.strokeStyle = rgba(patina.bright, 0.48 * backDim * boost);
    ctx.lineWidth = 0.64;
    ctx.stroke();
  } else if (ringStyle === "dust-veil") {
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.88, radius * 0.46, 0, start, end);
    ctx.strokeStyle = rgba(patina.mid, 0.36 * backDim * boost);
    ctx.lineWidth = 0.55;
    ctx.stroke();
    if (radius >= 14) {
      ctx.beginPath();
      ctx.ellipse(0, 0, radius * 1.56, radius * 0.38, 0, start, end);
      ctx.setLineDash([1.5, 3.5]);
      ctx.strokeStyle = rgba(patina.bright, 0.28 * backDim);
      ctx.lineWidth = 0.48;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  } else if (ringStyle === "steep-gossamer") {
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.82, radius * 0.38, 0, start, end);
    ctx.strokeStyle = rgba(patina.accent, 0.12 * backDim * boost);
    ctx.lineWidth = Math.max(1.5, radius * 0.14);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.82, radius * 0.38, 0, start, end);
    ctx.strokeStyle = rgba(patina.accent, 0.52 * backDim * boost);
    ctx.lineWidth = 0.62;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.52, radius * 0.31, 0, start, end);
    ctx.strokeStyle = rgba(patina.bright, 0.26 * backDim);
    ctx.lineWidth = 0.45;
    ctx.stroke();
  } else if (ringStyle === "armillary-hoop") {
    // Single finely engraved brass armillary meridian hoop surrounding the codex sphere
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.72, radius * 0.46, 0, start, end);
    ctx.strokeStyle = rgba(patina.bright, 0.56 * backDim * boost);
    ctx.lineWidth = 0.68;
    ctx.stroke();
  } else if (ringStyle === "crossed-armillary") {
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.78, radius * 0.48, 0, start, end);
    ctx.strokeStyle = rgba(patina.bright, 0.48 * backDim * boost);
    ctx.lineWidth = 0.62;
    ctx.stroke();

    ctx.rotate(0.76);
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 1.58, radius * 0.40, 0, start, end);
    ctx.strokeStyle = rgba(patina.mid, 0.36 * backDim * boost);
    ctx.lineWidth = 0.52;
    ctx.stroke();
  }

  ctx.restore();
}

function drawTexturedWorkPlanet(ctx, node, x, y, r, identity, patina, alpha, active, lightAngle, secAlpha, sectionCount, time) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;

  const radius = r * (active ? 1.08 : 1);
  const { archetype, ringStyle, tilt, phaseOffset } = identity;

  // 1. Back half of whisper-thin translucent rings / armillary hoops
  drawPlanetRings(ctx, radius, ringStyle, tilt, patina, active, true, secAlpha);

  // 2. Cached nocturnal-mineral sphere + exact per-archetype rotated chiaroscuro sprite (zero per-frame clip/gradients)
  const sprite = getPlanetSurfaceCanvas(node.id, identity);
  const drawSize = radius * 2 * PLANET_SPRITE_DRAW_SCALE;
  const drawHalf = drawSize * 0.5;
  ctx.drawImage(sprite, -drawHalf, -drawHalf, drawSize, drawSize);

  // Subtle translucent ring shadow cast across planet surface at high magnification (exact circle-chord strip, no clip)
  if (ringStyle !== "none" && radius >= 15) {
    ctx.save();
    ctx.rotate(tilt);
    ctx.fillStyle = "rgba(3, 5, 12, 0.28)";
    ctx.beginPath();
    ctx.arc(0, 0, radius, RING_SHADOW_A0, RING_SHADOW_A1);
    ctx.arc(0, 0, radius, Math.PI - RING_SHADOW_A1, Math.PI - RING_SHADOW_A0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  ctx.rotate(lightAngle);
  ctx.drawImage(getPlanetPhaseCanvas(archetype), -drawHalf, -drawHalf, drawSize, drawSize);
  ctx.restore();

  // 3. Directional sunlit crescent rim arc (NEVER a cartoon 360° opaque white border around the night side!)
  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, radius, lightAngle - 1.38, lightAngle + 1.38);
  ctx.strokeStyle = active ? "#fff9ec" : rgba(archetype.rimRgb, 0.68);
  ctx.lineWidth = active ? 1.15 : 0.82;
  ctx.lineCap = "round";
  ctx.stroke();

  // Barely-perceptible dark-limb horizon echo so spherical geometry stays legible even against pure void
  ctx.beginPath();
  ctx.arc(0, 0, radius, lightAngle + 1.38, lightAngle - 1.38 + TAU);
  ctx.strokeStyle = rgba(archetype.rimRgb, active ? 0.24 : 0.11);
  ctx.lineWidth = 0.5;
  ctx.stroke();
  ctx.restore();

  // 4. Front half of translucent rings / armillary hoops passing across globe
  drawPlanetRings(ctx, radius, ringStyle, tilt, patina, active, false, secAlpha);

  // 5. For `deep` works at Level 1: whisper-fine orbiting pinpoint chapter satellites (subtle discovery cue)
  if (node.maturity === "deep" && sectionCount > 0 && secAlpha < 0.45 && radius >= 8) {
    const cueAlpha = (1 - secAlpha / 0.45) * 0.72;
    const moonR = radius * (ringStyle === "none" ? 1.50 : 1.72);
    ctx.save();
    ctx.strokeStyle = rgba(patina.bright, 0.16 * cueAlpha);
    ctx.lineWidth = 0.45;
    ctx.setLineDash([1.2, 3.6]);
    ctx.beginPath();
    ctx.arc(0, 0, moonR, 0, TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    const dots = Math.min(6, sectionCount);
    for (let i = 0; i < dots; i++) {
      const a = phaseOffset + time * 0.14 + (i * TAU) / dots;
      const mx = Math.cos(a) * moonR;
      const my = Math.sin(a) * moonR;
      ctx.fillStyle = rgba(patina.bright, 0.86 * cueAlpha);
      ctx.beginPath();
      ctx.arc(mx, my, 1.05, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();
}

function drawSectionMoon(ctx, x, y, r, kind, patina, alpha, active, lightAngle, secAlpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  const rad = r * (active ? 1.16 : 0.96);

  if (kind === "volume") {
    // Miniature Chiaroscuro Lunar Satellite (cached per patina, rotated to face parent Work globe)
    const moon = getVolumeMoonSprite(patina);
    const drawHalf = rad * VOLUME_MOON_DRAW_SCALE;
    ctx.save();
    ctx.rotate(lightAngle);
    ctx.drawImage(moon, -drawHalf, -drawHalf, drawHalf * 2, drawHalf * 2);
    ctx.restore();

    // Directional crescent lit edge facing the parent Work globe
    ctx.strokeStyle = active ? "#fff9ec" : rgba(patina.bright, 0.72);
    ctx.lineWidth = active ? 1.05 : 0.72;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(0, 0, rad, lightAngle - 1.32, lightAngle + 1.32);
    ctx.stroke();

    // Whisper-thin faint lunar orbital halo at close zoom
    if (secAlpha > 0.45 && rad >= 5.5) {
      ctx.strokeStyle = rgba(patina.mid, active ? 0.38 : 0.20);
      ctx.lineWidth = 0.48;
      ctx.beginPath();
      ctx.arc(0, 0, rad + 4.2, 0, TAU);
      ctx.stroke();
    }
  } else {
    // Precision Astronomical Star-Sight Node (cached halo sprite per patina & active state)
    const halo = getHaloSprite(
      `sec:${patina.id}:${active ? 1 : 0}`,
      patina.bright, active ? 0.36 : 0.20,
      0.6, patina.accent, active ? 0.14 : 0.06,
    );
    const haloR = rad * 1.55;
    ctx.drawImage(halo, -haloR, -haloR, haloR * 2, haloR * 2);

    // Broken precision concentric sighting ring + 4 diagonal engraved micrometer ticks
    const ringR = rad * 0.88;
    ctx.strokeStyle = active ? "#fff9ec" : rgba(patina.accent, 0.72);
    ctx.lineWidth = active ? 0.85 : 0.62;
    for (let q = 0; q < 4; q++) {
      const a0 = q * Math.PI * 0.5 + 0.24;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, a0, a0 + 1.08);
      ctx.stroke();
    }

    ctx.strokeStyle = rgba(patina.bright, active ? 0.86 : 0.46);
    ctx.lineWidth = 0.55;
    ctx.beginPath();
    for (let q = 0; q < 4; q++) {
      const a = q * Math.PI * 0.5 + Math.PI * 0.25;
      ctx.moveTo(Math.cos(a) * (ringR - 1.6), Math.sin(a) * (ringR - 1.6));
      ctx.lineTo(Math.cos(a) * (ringR + 2.2), Math.sin(a) * (ringR + 2.2));
    }
    ctx.stroke();

    // Crisp luminous pinpoint star-heart
    ctx.fillStyle = "#fffcf4";
    ctx.beginPath();
    ctx.arc(0, 0, active ? 2.25 : 1.75, 0, TAU);
    ctx.fill();
  }

  // Focused/hovered precision observatory sighting brackets around the section moon/sight
  if (active && secAlpha > 0.35) {
    const br = rad + 8.5;
    ctx.strokeStyle = rgba(patina.bright, 0.84);
    ctx.lineWidth = 0.78;
    for (let q = 0; q < 4; q++) {
      const a0 = q * Math.PI * 0.5 + 0.28;
      ctx.beginPath();
      ctx.arc(0, 0, br, a0, a0 + 0.40);
      ctx.stroke();
    }
  }

  ctx.restore();
}

/* ==========================================================================
   Dynamic Precision Canvas — Graticule, Unique Astrolabes, Level-2 Micro-Universe & Refined Edges
   ========================================================================== */

function createDynamicCanvas(canvas) {
  const ctx = canvas.getContext("2d");
  const edgeBatches = new Map();
  const arrowBatches = new Map();
  const minThemeRadiusByOwner = new Map();
  const maxOuterRadiusByOwner = new Map();
  let dialAngle = 0;
  let reteAngle = 0;
  let subDialAngle = 0;
  let lastClock = null;
  let alidadeOwner = null;
  let alidadeAngle = 0;

  function isNearCardinal(angle, margin) {
    const norm = ((angle % TAU) + TAU) % TAU;
    for (const c of [0, Math.PI * 0.5, Math.PI, Math.PI * 1.5, TAU]) {
      if (Math.abs(norm - c) < margin) return true;
    }
    return false;
  }

  function drawCelestialGraticule(ctx, snapshot) {
    const alpha = snapshot.ovAlpha * (1 - 0.62 * snapshot.nebulaAlpha);
    if (alpha <= 0.015) return;

    const { width, height } = snapshot.size;
    const cx = width * 0.5 - snapshot.pose.x * 0.04;
    const cy = height * 0.5 - snapshot.pose.y * 0.04;
    const minDim = Math.min(width, height);
    const maxDim = Math.max(width, height);

    ctx.save();
    ctx.strokeStyle = `rgba(214, 182, 122, ${(0.095 * alpha).toFixed(4)})`;
    ctx.lineWidth = 0.78;
    for (const ratio of [0.22, 0.38, 0.54, 0.72]) {
      ctx.beginPath();
      ctx.arc(cx, cy, minDim * ratio, 0, TAU);
      ctx.stroke();
    }

    ctx.strokeStyle = `rgba(214, 182, 122, ${(0.052 * alpha).toFixed(4)})`;
    ctx.lineWidth = 0.6;
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * minDim * 0.14, cy + Math.sin(a) * minDim * 0.14);
      ctx.lineTo(cx + Math.cos(a) * maxDim * 0.85, cy + Math.sin(a) * maxDim * 0.85);
      ctx.stroke();
    }

    if (snapshot.mode === "history" && snapshot.ticks.length) {
      ctx.strokeStyle = `rgba(214, 182, 122, ${(0.042 * alpha).toFixed(4)})`;
      ctx.setLineDash([2, 8]);
      for (const tick of snapshot.ticks) {
        ctx.beginPath();
        ctx.moveTo(tick.x, 76);
        ctx.lineTo(tick.x, height - 66);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    if (snapshot.regions.length) {
      for (const region of snapshot.regions) {
        if (!region.active) continue;
        ctx.save();
        ctx.translate(region.center.x, region.center.y);
        ctx.scale(1, Math.max(0.45, Math.min(2.0, region.ry / Math.max(1, region.rx))));
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, region.rx * 1.15);
        grad.addColorStop(0, `rgba(226, 194, 132, ${(0.14 * alpha).toFixed(4)})`);
        grad.addColorStop(0.6, `rgba(146, 182, 210, ${(0.05 * alpha).toFixed(4)})`);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, region.rx * 1.15, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function drawHeroAstrolabe(ctx, x, y, radius, alpha, pointerTargetAngle, personRecord, identity) {
    ctx.save();
    ctx.translate(x, y);

    const { patina, dialStyle, ornament, tickCount, eccentricity, reteTilt } = identity;
    const bezelW = Math.min(15.5, Math.max(8, radius * 0.086));
    const innerR = radius;
    const outerR = radius + bezelW;

    // 1. Subtle recessed metal bezel band
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, outerR, 0, TAU);
    ctx.arc(0, 0, innerR, 0, TAU, true);
    ctx.fillStyle = rgba(patina.mid, 0.052 * alpha);
    ctx.fill();
    ctx.restore();

    const metalGrad = ctx.createLinearGradient(-outerR, -outerR, outerR, outerR);
    metalGrad.addColorStop(0, rgba(patina.bright, 0.74 * alpha));
    metalGrad.addColorStop(0.5, rgba(patina.deep, 0.46 * alpha));
    metalGrad.addColorStop(1, rgba(patina.bright, 0.68 * alpha));

    ctx.strokeStyle = metalGrad;
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.arc(0, 0, outerR, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = rgba(patina.mid, 0.56 * alpha);
    ctx.lineWidth = 0.82;
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, TAU);
    ctx.stroke();

    // Unique outer architectural detail per dialStyle
    if (radius >= 68) {
      if (dialStyle === "octagonal-compass") {
        ctx.strokeStyle = rgba(patina.bright, 0.24 * alpha);
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i * TAU) / 8 + Math.PI / 8;
          const ox = Math.cos(a) * (outerR + 5);
          const oy = Math.sin(a) * (outerR + 5);
          ctx.moveTo(Math.cos(a) * outerR, Math.sin(a) * outerR);
          ctx.lineTo(ox, oy);
        }
        ctx.stroke();
      } else if (dialStyle === "equatorial-armillary") {
        ctx.strokeStyle = rgba(patina.accent, 0.24 * alpha);
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.ellipse(0, 0, outerR + 4.5, innerR * 0.42, reteTilt, 0, TAU);
        ctx.stroke();
      } else {
        ctx.strokeStyle = rgba(patina.bright, 0.20 * alpha);
        ctx.lineWidth = 0.55;
        ctx.beginPath();
        ctx.arc(0, 0, outerR + 3.4, 0, TAU);
        ctx.stroke();
      }
    }

    // 2. Recessed vernier ticks nested cleanly between innerR and outerR
    const hasNumerals = radius >= 66;
    const tickBase = innerR + 1.1;
    const shortEnd = innerR + bezelW * 0.42;
    const medEnd = innerR + bezelW * 0.65;
    const longEnd = outerR - 1.1;
    const majorDiv = tickCount / 12;
    const medDiv = Math.max(2, Math.round(majorDiv / 2));

    ctx.strokeStyle = rgba(patina.mid, 0.42 * alpha);
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    for (let i = 0; i < tickCount; i++) {
      if (i % medDiv === 0) continue;
      const a = dialAngle + (i * TAU) / tickCount;
      if (hasNumerals && isNearCardinal(a, 0.09)) continue;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      ctx.moveTo(cos * tickBase, sin * tickBase);
      ctx.lineTo(cos * shortEnd, sin * shortEnd);
    }
    ctx.stroke();

    ctx.strokeStyle = rgba(patina.bright, 0.76 * alpha);
    ctx.lineWidth = 0.92;
    ctx.beginPath();
    for (let i = 0; i < tickCount; i += medDiv) {
      const a = dialAngle + (i * TAU) / tickCount;
      if (hasNumerals && isNearCardinal(a, 0.10)) continue;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const end = i % majorDiv === 0 ? longEnd : medEnd;
      ctx.moveTo(cos * tickBase, sin * tickBase);
      ctx.lineTo(cos * end, sin * end);
    }
    ctx.stroke();

    // 3. Stationary upright cardinal markings (varies cleanly by dialStyle)
    const cardinalBoxes = [];
    if (hasNumerals) {
      const midR = innerR + bezelW * 0.52;
      const labels = dialStyle === "degree-vernier"
        ? ["0°", "90°", "180°", "270°"]
        : dialStyle === "chronometer-eccentric"
          ? ["N", "E", "S", "W"]
          : ["XII", "III", "VI", "IX"];
      const fontSize = Math.min(11.2, Math.max(8.2, bezelW * 0.74));
      ctx.fillStyle = rgba(patina.bright, 0.88 * alpha);
      ctx.font = `600 ${fontSize.toFixed(1)}px "Cormorant Garamond", Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(labels[0], 0, -midR + 0.5);
      ctx.fillText(labels[1], midR, 0.5);
      ctx.fillText(labels[2], 0, midR + 0.5);
      ctx.fillText(labels[3], -midR, 0.5);
      cardinalBoxes.push(
        { left: x - 22, right: x + 22, top: y - midR - 12, bottom: y - midR + 12 },
        { left: x + midR - 18, right: x + midR + 18, top: y - 12, bottom: y + 12 },
        { left: x - 18, right: x + 18, top: y + midR - 12, bottom: y + midR + 12 },
        { left: x - midR - 18, right: x - midR + 18, top: y - 12, bottom: y + 12 },
      );
    }

    // 4. Era-harmonized counter-rotating Rete & internal celestial engraving
    if (radius >= 54) {
      ctx.save();
      ctx.rotate(reteAngle * 0.52 + reteTilt);
      const rx = innerR * 0.90;
      const ry = innerR * eccentricity;
      ctx.strokeStyle = rgba(patina.bright, 0.28 * alpha);
      ctx.lineWidth = 0.72;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, TAU);
      ctx.stroke();

      if (radius >= 95) {
        if (ornament === "octagram-rose") {
          ctx.strokeStyle = rgba(patina.mid, 0.14 * alpha);
          ctx.lineWidth = 0.55;
          const sr = innerR * 0.62;
          ctx.beginPath();
          for (let q = 0; q < 2; q++) {
            const rot = q * Math.PI / 4;
            for (let k = 0; k < 4; k++) {
              const a = rot + k * Math.PI / 2;
              const px = Math.cos(a) * sr;
              const py = Math.sin(a) * sr;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
          }
          ctx.stroke();
        } else if (ornament === "meridian-grid" || ornament === "vernier-crosshair") {
          ctx.strokeStyle = rgba(patina.accent, 0.16 * alpha);
          ctx.lineWidth = 0.55;
          ctx.setLineDash([2, 6]);
          ctx.beginPath();
          ctx.arc(0, 0, innerR * 0.72, 0, TAU);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.strokeStyle = rgba(patina.accent, 0.18 * alpha);
          ctx.lineWidth = 0.56;
          ctx.setLineDash([2, 6]);
          ctx.beginPath();
          ctx.ellipse(0, 0, rx - 4.5, ry - 3.5, 0, 0, TAU);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      // Gilded apogee jewel gliding along ecliptic
      const jx = Math.cos(reteAngle * 1.35) * rx;
      const jy = Math.sin(reteAngle * 1.35) * ry;
      ctx.fillStyle = rgba(patina.bright, 0.26 * alpha);
      ctx.beginPath();
      ctx.arc(jx, jy, 4.4, 0, TAU);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 248, 230, ${(0.92 * alpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(jx, jy, 1.45, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    // 5. Curved engraved Latin inscription along lower inner bezel arc
    if (personRecord && radius >= 114) {
      const inscription = `${(personRecord.latin || "").toUpperCase()}  ·  ${personRecord.dates || ""}`;
      drawCurvedText(ctx, inscription, 0, 0, innerR - 9.5, Math.PI / 2, 0.035 * (140 / Math.min(260, radius)), alpha * 0.74, patina.bright);
    }

    // 6. Smooth damped brass alidade sighting needle
    if (pointerTargetAngle !== null && radius >= 48) {
      ctx.save();
      ctx.rotate(pointerTargetAngle);
      const startR = Math.max(innerR - 14, innerR * 0.84);
      const endR = outerR + 5.5;
      ctx.strokeStyle = rgba(patina.bright, 0.94 * alpha);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(startR, 0);
      ctx.lineTo(endR, 0);
      ctx.stroke();

      const mid = (innerR + outerR) * 0.5;
      ctx.fillStyle = rgba(patina.bright, 0.96 * alpha);
      ctx.beginPath();
      ctx.moveTo(mid - 4.4, 0);
      ctx.lineTo(mid, -2.7);
      ctx.lineTo(mid + 4.4, 0);
      ctx.lineTo(mid, 2.7);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
    return { cardinalBoxes, bezelOuterR: outerR, center: { x, y } };
  }

  /* ==========================================================================
     Level-2 Horological Work & Section Micro-Universe Instrument
     "The Deeper You Go, The More Exquisite Details Unfold"
     ========================================================================== */

  function drawWorkMicroUniverse(ctx, workNode, x, y, satR, alpha, satPointerAngle, workIdObj, personIdentity, satellites) {
    ctx.save();
    ctx.translate(x, y);

    const { patina } = personIdentity;
    const { workDialStyle } = workIdObj;
    const innerBezelR = Math.max(44, satR + 26);
    const bezelW = Math.min(13, Math.max(7.5, innerBezelR * 0.068));
    const outerBezelR = innerBezelR + bezelW;

    // 1. Faint extended observatory equatorial coordinate web so deep space feels rich and intentional!
    ctx.save();
    ctx.strokeStyle = rgba(patina.mid, 0.095 * alpha);
    ctx.lineWidth = 0.65;
    for (const mult of [1.46, 2.02]) {
      ctx.beginPath();
      ctx.arc(0, 0, outerBezelR * mult, 0, TAU);
      ctx.stroke();
    }
    ctx.strokeStyle = rgba(patina.mid, 0.065 * alpha);
    ctx.lineWidth = 0.55;
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * (outerBezelR + 8), Math.sin(a) * (outerBezelR + 8));
      ctx.lineTo(Math.cos(a) * (outerBezelR * 2.45), Math.sin(a) * (outerBezelR * 2.45));
      ctx.stroke();
    }
    ctx.restore();

    // 2. Subtle orbital wake arcs trailing behind each orbiting chapter/volume satellite
    if (satellites.length) {
      for (const sat of satellites) {
        const ang = Math.atan2(sat.screen.y - y, sat.screen.x - x);
        ctx.save();
        const wakeGrad = ctx.createLinearGradient(
          Math.cos(ang) * satR, Math.sin(ang) * satR,
          Math.cos(ang - 0.55) * satR, Math.sin(ang - 0.55) * satR,
        );
        wakeGrad.addColorStop(0, rgba(patina.bright, 0.42 * alpha));
        wakeGrad.addColorStop(1, rgba(patina.bright, 0));
        ctx.strokeStyle = wakeGrad;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.arc(0, 0, satR, ang - 0.55, ang);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 3. Delicate inner reading epicycle & equatorial ellipse
    ctx.save();
    ctx.strokeStyle = rgba(patina.accent, 0.24 * alpha);
    ctx.lineWidth = 0.62;
    ctx.setLineDash([2, 5]);
    ctx.beginPath();
    ctx.arc(0, 0, satR * 0.66, subDialAngle, subDialAngle + TAU);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.rotate(-subDialAngle * 0.45 + 0.25);
    ctx.strokeStyle = rgba(patina.mid, 0.22 * alpha);
    ctx.lineWidth = 0.62;
    ctx.beginPath();
    ctx.ellipse(0, 0, innerBezelR * 0.92, innerBezelR * 0.62, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();

    // 4. Recessed Twin-Ring Work Micrometer Bezel
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, outerBezelR, 0, TAU);
    ctx.arc(0, 0, innerBezelR, 0, TAU, true);
    ctx.fillStyle = rgba(patina.mid, 0.048 * alpha);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = rgba(patina.bright, 0.62 * alpha);
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.arc(0, 0, outerBezelR, 0, TAU);
    ctx.stroke();

    ctx.strokeStyle = rgba(patina.mid, 0.48 * alpha);
    ctx.lineWidth = 0.78;
    ctx.beginPath();
    ctx.arc(0, 0, innerBezelR, 0, TAU);
    ctx.stroke();

    // 48 recessed micrometer ticks
    const tickCount = innerBezelR >= 80 ? 48 : 24;
    const majorEvery = tickCount / 4;
    ctx.strokeStyle = rgba(patina.mid, 0.42 * alpha);
    ctx.lineWidth = 0.58;
    ctx.beginPath();
    for (let i = 0; i < tickCount; i++) {
      if (i % (majorEvery / 2) === 0) continue;
      const a = -subDialAngle * 0.55 + (i * TAU) / tickCount;
      if (isNearCardinal(a, 0.11)) continue;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      ctx.moveTo(cos * (innerBezelR + 1), sin * (innerBezelR + 1));
      ctx.lineTo(cos * (innerBezelR + bezelW * 0.48), sin * (innerBezelR + bezelW * 0.48));
    }
    ctx.stroke();

    ctx.strokeStyle = rgba(patina.bright, 0.74 * alpha);
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (let i = 0; i < tickCount; i += Math.max(1, majorEvery / 2)) {
      const a = -subDialAngle * 0.55 + (i * TAU) / tickCount;
      if (isNearCardinal(a, 0.12)) continue;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      ctx.moveTo(cos * (innerBezelR + 1), sin * (innerBezelR + 1));
      ctx.lineTo(cos * (outerBezelR - 1), sin * (outerBezelR - 1));
    }
    ctx.stroke();

    // Cardinal micro-inscriptions on the work micrometer
    const cardinalBoxes = [];
    if (innerBezelR >= 74) {
      const midR = innerBezelR + bezelW * 0.52;
      const marks = workDialStyle === "degree-quadrant" ? ["0°", "90°", "180°", "270°"] : ["I", "II", "III", "IV"];
      ctx.fillStyle = rgba(patina.bright, 0.82 * alpha);
      ctx.font = `600 ${Math.min(10.5, bezelW * 0.82).toFixed(1)}px "Cormorant Garamond", Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(marks[0], 0, -midR + 0.5);
      ctx.fillText(marks[1], midR, 0.5);
      ctx.fillText(marks[2], 0, midR + 0.5);
      ctx.fillText(marks[3], -midR, 0.5);
      cardinalBoxes.push(
        { left: x - 16, right: x + 16, top: y - midR - 10, bottom: y - midR + 10 },
        { left: x + midR - 14, right: x + midR + 14, top: y - 10, bottom: y + 10 },
        { left: x - 14, right: x + 14, top: y + midR - 10, bottom: y + midR + 10 },
        { left: x - midR - 14, right: x - midR + 14, top: y - 10, bottom: y + 10 },
      );
    }

    // 5. Curved Engraved Original-Title & Year Cartouche along the lower inner rim!
    if (innerBezelR >= 105) {
      const latinAlias = (workNode.record.aliases || []).find(a => /^[A-Za-z0-9\s\-:'’.,]+$/u.test(a));
      const raw = [latinAlias ? latinAlias.toUpperCase() : "", workNode.record.year || ""].filter(Boolean).join("  ·  ");
      if (raw && raw.length <= 44) {
        drawCurvedText(ctx, raw, 0, 0, innerBezelR - 9.5, Math.PI / 2, 0.032 * (145 / Math.min(260, innerBezelR)), alpha * 0.70, patina.bright);
      }
    }

    // 6. Sighting pointer diamond on work bezel toward hovered/focused section
    if (satPointerAngle !== null) {
      ctx.save();
      ctx.rotate(satPointerAngle);
      const mid = (innerBezelR + outerBezelR) * 0.5;
      ctx.strokeStyle = rgba(patina.bright, 0.90 * alpha);
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.moveTo(innerBezelR - 10, 0);
      ctx.lineTo(outerBezelR + 4, 0);
      ctx.stroke();

      ctx.fillStyle = rgba(patina.bright, 0.94 * alpha);
      ctx.beginPath();
      ctx.moveTo(mid - 3.8, 0);
      ctx.lineTo(mid, -2.4);
      ctx.lineTo(mid + 3.8, 0);
      ctx.lineTo(mid, 2.4);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
    return { cardinalBoxes, bezelOuterR: outerBezelR, center: { x, y } };
  }

  /* ==========================================================================
     Restrained, Scale-Aware Precision Relation Lines & Stardust Pulses
     ========================================================================== */

  function drawEdgePath(segments, style, alpha, lineWidth, haloAlpha, haloWidth, useCoreIvory, dashState) {
    if (!traceSegments(ctx, segments)) return;
    if (haloAlpha > 0.005) {
      if (dashState.current !== null) {
        ctx.setLineDash([]);
        dashState.current = null;
      }
      ctx.strokeStyle = style.color;
      ctx.globalAlpha = haloAlpha;
      ctx.lineWidth = haloWidth;
      ctx.stroke();
    }
    const nextDash = style.dash || null;
    if (dashState.current !== nextDash) {
      ctx.setLineDash(nextDash || []);
      dashState.current = nextDash;
    }
    ctx.strokeStyle = useCoreIvory ? "#f8ebd0" : style.color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }

  function drawStardustPulses(item, style, now, reducedMotion, scaleDamp) {
    if (reducedMotion) return;
    const pts = ensurePolyline(item);
    if (!pts || pts.length < 2) return;
    const cum = ensureCumScratch(pts.length);
    cum[0] = 0;
    let total = 0;
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x;
      const dy = pts[i].y - pts[i - 1].y;
      total += Math.sqrt(dx * dx + dy * dy);
      cum[i] = total;
    }
    if (total < 32) return;

    const isSpoke = item.edge.kind === "work-section";
    const alpha = Math.max(0, Math.min(1, (item.reveal ?? 1) * scaleDamp));
    const speed = isSpoke ? 46 : 68;
    const spacing = Math.max(170, Math.min(320, total * 0.65));
    const count = isSpoke ? 1 : Math.max(1, Math.min(2, Math.ceil(total / spacing)));
    const seeds = getEdgeSeeds(item.edge);
    const phaseOffset = seeds.phase01 * spacing;
    const baseDist = ((now * 0.001 * speed + phaseOffset) % spacing);
    const sprites = getSparkSprites();

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = alpha;

    for (let k = 0; k < count; k++) {
      const head = baseDist + k * spacing;
      if (head > total) continue;
      const tailLen = Math.min(isSpoke ? 24 : 36, total * 0.24);
      const steps = 5;
      for (let s = steps - 1; s >= 0; s--) {
        const d = head - (s / steps) * tailLen;
        if (d < 0) continue;
        const pos = samplePointAtDistance(pts, cum, total, d);
        if (!pos) continue;
        const frac = 1 - s / steps;
        const drawR = ((isSpoke ? 0.85 : 1.0) + frac * (isSpoke ? 1.2 : 1.7)) * 2.2;
        ctx.drawImage(sprites[s], pos.x - drawR, pos.y - drawR, drawR * 2, drawR * 2);
      }
    }

    // Subtle delicate sparkling dust motes only on focused cross-person history arcs
    if (item.edge.kind === "history" && scaleDamp > 0.55) {
      const moteCount = Math.min(12, Math.floor(total / 48));
      ctx.fillStyle = style.color;
      for (let m = 0; m < moteCount; m++) {
        let seed = seeds.motes[m];
        if (seed === undefined) {
          seed = hash01(item.edge.id + ":" + m);
          seeds.motes[m] = seed;
        }
        const dist = ((seed * total + now * 0.009) % total);
        const pos = samplePointAtDistance(pts, cum, total, dist);
        if (!pos) continue;
        const jitter = (seed - 0.5) * 6.5;
        const twinkle = 0.35 + 0.65 * Math.sin(now * 0.0035 + seed * 31.4);
        ctx.globalAlpha = 0.40 * twinkle * alpha;
        ctx.beginPath();
        ctx.arc(pos.x + jitter * 0.55, pos.y - jitter * 0.45, 0.7 + seed * 0.65, 0, TAU);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function render(snapshot, {
    now = performance.now(),
    astrolabeActive = false,
    explicitTarget = null,
    reducedMotion = false,
    accents = new Map(),
    pointer = null,
    graph,
    workIndexById,
    leaderLines = [],
  } = {}) {
    const { width, height } = snapshot.size;
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(width * ratio));
    const targetH = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const dt = astrolabeActive && lastClock !== null
      ? Math.min(0.05, Math.max(0, (now - lastClock) / 1000))
      : 0;
    lastClock = astrolabeActive ? now : null;

    if (astrolabeActive && dt > 0) {
      dialAngle = (dialAngle + 0.040 * dt) % TAU;
      reteAngle = (reteAngle - 0.062 * dt) % TAU;
      subDialAngle = (subDialAngle - 0.058 * dt) % TAU;
    }

    const timeSec = reducedMotion ? 0 : now * 0.001;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);

    // 1. Etched Celestial Graticule
    drawCelestialGraticule(ctx, snapshot);

    // 2. Hairline Orbits + 4-Cardinal Compass Ticks (Patina-matched per philosopher!)
    if (snapshot.orbits.length) {
      minThemeRadiusByOwner.clear();
      maxOuterRadiusByOwner.clear();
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
        const personNode = graph.nodes.get(orbit.personId);
        const identity = getPersonIdentity(personNode.record, graph.systems.get(orbit.personId));
        const { patina } = identity;

        ctx.save();
        if (orbit.depth === 1) {
          const isInner = Math.abs(orbit.radius - minThemeRadiusByOwner.get(orbit.nodeId)) < 0.01;
          const isOuter = Math.abs(orbit.radius - maxOuterRadiusByOwner.get(orbit.nodeId)) < 0.01;
          ctx.strokeStyle = isInner
            ? rgba(patina.mid, 0.28 * reveal)
            : rgba(patina.accent, 0.22 * reveal);
          ctx.lineWidth = isInner ? 0.82 : 0.74;
          if (isInner) ctx.setLineDash([2.2, 5.2]);
          ctx.beginPath();
          ctx.arc(orbit.screen.x, orbit.screen.y, screenR, 0, TAU);
          ctx.stroke();

          if (isOuter && reveal > 0.35 && screenR >= 32) {
            ctx.setLineDash([]);
            ctx.strokeStyle = rgba(patina.mid, 0.26 * reveal);
            ctx.lineWidth = 0.75;
            const mark = 4.5;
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
          ctx.strokeStyle = rgba(patina.bright, 0.28 * reveal);
          ctx.lineWidth = 0.75;
          ctx.setLineDash([1.6, 4.4]);
          ctx.beginPath();
          ctx.arc(orbit.screen.x, orbit.screen.y, screenR, 0, TAU);
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // 3. Unique Hero Astrolabe OR Level-2 Horological Work Micro-Universe
    let reticleVisible = false;
    let alidadeSettling = false;
    let activeInstrument = null;
    const nodeById = snapshot.nodeById ?? new Map(snapshot.nodes.map(node => [node.id, node]));
    let activeNode = explicitTarget ? nodeById.get(explicitTarget) : null;

    if (!activeNode && snapshot.sysAlpha > 0.45 && snapshot.visibleSystems.length) {
      const centerX = (snapshot.area.left + snapshot.area.right) * 0.5;
      const centerY = (snapshot.area.top + snapshot.area.bottom) * 0.5;
      let nearest = null;
      let bestDist = Infinity;
      if (snapshot.secAlpha > 0.45) {
        // When zoomed deep into Level 2, automatically focus the nearest work with satellites!
        for (const orbit of snapshot.orbits) {
          if (orbit.depth !== 2) continue;
          const dist = Math.hypot(orbit.screen.x - centerX, orbit.screen.y - centerY);
          if (dist < bestDist) {
            bestDist = dist;
            nearest = nodeById.get(orbit.nodeId);
          }
        }
      }
      if (!nearest) {
        for (const sys of snapshot.visibleSystems) {
          if (sys.radius < 68) continue;
          const dist = Math.hypot(sys.screen.x - centerX, sys.screen.y - centerY);
          if (dist < bestDist && dist < Math.min(snapshot.size.width, snapshot.size.height) * 0.44) {
            bestDist = dist;
            nearest = nodeById.get(sys.personId);
          }
        }
      }
      activeNode = nearest;
    }

    if (activeNode) {
      const workId = activeNode.depth === 2 ? activeNode.workId : activeNode.kind === "work" ? activeNode.id : null;
      const workOrbit = workId && snapshot.secAlpha > 0.42
        ? snapshot.orbits.find(orbit => orbit.depth === 2 && orbit.nodeId === workId)
        : null;

      if (workOrbit) {
        const workNode = graph.nodes.get(workId);
        const personNode = graph.nodes.get(workNode.personId);
        const system = graph.systems.get(workNode.personId);
        const workIndex = workIndexById.get(workId) ?? 0;
        const personIdentity = getPersonIdentity(personNode.record, system);
        const workIdentity = getWorkIdentity(workNode.record, personNode.record, Math.max(0, workIndex));
        const satR = workOrbit.radius * snapshot.scale;
        const satAngle = activeNode.depth === 2
          ? Math.atan2(activeNode.screen.y - workOrbit.screen.y, activeNode.screen.x - workOrbit.screen.x)
          : null;
        const visibleSats = snapshot.nodes.filter(n => n.depth === 2 && n.workId === workId);
        const meta = drawWorkMicroUniverse(
          ctx, workNode, workOrbit.screen.x, workOrbit.screen.y, satR,
          snapshot.secAlpha, satAngle, workIdentity, personIdentity, visibleSats,
        );
        activeInstrument = { kind: "work", ownerId: workId, ...meta };
        reticleVisible = true;
      } else if (snapshot.sysAlpha > 0.14) {
        const personNode = nodeById.get(activeNode.personId);
        if (personNode) {
          const system = graph.systems.get(personNode.id);
          const identity = getPersonIdentity(personNode.record, system);
          const sysOrbits = snapshot.orbits.filter(orbit => orbit.nodeId === personNode.id && orbit.depth === 1);
          const maxOrbit = sysOrbits.reduce((max, item) => Math.max(max, item.radius * snapshot.scale), 0);
          if (maxOrbit > 28) {
            const radius = maxOrbit + 36;

            let pointerAngle = null;
            if (activeNode.id !== personNode.id && radius >= 48) {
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

            const dialAlpha = Math.min(1, (snapshot.sysAlpha - 0.14) / 0.24);
            const meta = drawHeroAstrolabe(ctx, personNode.screen.x, personNode.screen.y, radius, dialAlpha, pointerAngle, personNode.record, identity);
            activeInstrument = { kind: "person", ownerId: personNode.id, ...meta };
            reticleVisible = true;
          }
        }
      }
    } else {
      alidadeOwner = null;
    }

    // 4. Restrained, Scale-Aware Precision Edges (Style-batched ambient strokes + single save/restore!)
    let hasEdgeFade = false;
    const focusedEdges = [];
    const dimAmbient = snapshot.hasFocus ? 0.42 : 1.0;

    edgeBatches.clear();
    arrowBatches.clear();
    ctx.save();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const dashState = { current: null };

    for (let i = 0; i < snapshot.edges.length; i++) {
      const item = snapshot.edges[i];
      if (item.fadeSegments && item.fadeAlpha > 0.01) hasEdgeFade = true;
      if (item.selected || item.highlighted) {
        focusedEdges.push(item);
        continue;
      }
      const style = lineStyles[item.edge.kind === "history" ? item.edge.type : item.edge.kind] ?? lineStyles.承接;
      const isSpoke = item.edge.kind === "work-section";
      const isHistory = item.edge.kind === "history";
      const baseAlpha = (isSpoke ? 0.28 : isHistory ? 0.19 : 0.24) * (item.reveal ?? 1) * dimAmbient;
      const lw = isSpoke ? 0.62 : isHistory ? 0.72 : 0.68;
      if (baseAlpha <= 0.01) continue;
      if (item.fadeSegments && item.fadeAlpha > 0.01) {
        drawEdgePath(item.fadeSegments, style, baseAlpha * item.fadeAlpha, lw, 0, 0, false, dashState);
        drawEdgePath(item.segments, style, baseAlpha * (1 - item.fadeAlpha * 0.5), lw, 0, 0, false, dashState);
      } else if (item.segments && item.segments.length) {
        const qa = Math.round(baseAlpha * 200);
        const key = `${style.color}|${lw}|${style.dash ? style.dash[0] : 0}|${qa}`;
        let batch = edgeBatches.get(key);
        if (!batch) {
          batch = { color: style.color, lw, dash: style.dash || null, alpha: qa / 200, list: [] };
          edgeBatches.set(key, batch);
        }
        batch.list.push(item.segments);
      }
      if (item.arrow?.show) {
        const qa = Math.round(baseAlpha * 200);
        const aKey = `${style.color}|${qa}`;
        let aBatch = arrowBatches.get(aKey);
        if (!aBatch) {
          aBatch = { color: style.color, alpha: qa / 200, list: [] };
          arrowBatches.set(aKey, aBatch);
        }
        aBatch.list.push(item.arrow);
      }
    }

    for (const batch of edgeBatches.values()) {
      if (dashState.current !== batch.dash) {
        ctx.setLineDash(batch.dash || []);
        dashState.current = batch.dash;
      }
      ctx.strokeStyle = batch.color;
      ctx.globalAlpha = batch.alpha;
      ctx.lineWidth = batch.lw;
      ctx.beginPath();
      for (let i = 0; i < batch.list.length; i++) {
        appendSegments(ctx, batch.list[i]);
      }
      ctx.stroke();
    }

    if (arrowBatches.size) {
      if (dashState.current !== null) {
        ctx.setLineDash([]);
        dashState.current = null;
      }
      ctx.lineWidth = 0.8;
      for (const aBatch of arrowBatches.values()) {
        ctx.strokeStyle = aBatch.color;
        ctx.globalAlpha = aBatch.alpha;
        ctx.beginPath();
        for (let i = 0; i < aBatch.list.length; i++) {
          appendArrowhead(ctx, aBatch.list[i]);
        }
        ctx.stroke();
      }
    }

    // Focused edges: disciplined, crisp optical hierarchy by kind & zoom level
    const deepCalm = 1 - 0.30 * (snapshot.secAlpha ?? 0);
    for (let i = 0; i < focusedEdges.length; i++) {
      const item = focusedEdges[i];
      const style = lineStyles[item.edge.kind === "history" ? item.edge.type : item.edge.kind] ?? lineStyles.承接;
      const rev = item.reveal ?? 1;
      const isSpoke = item.edge.kind === "work-section";
      const isHistory = item.edge.kind === "history";
      const isExplicit = item.selected || item.hovered;

      let lineW;
      let alpha;
      let haloAlpha;
      let haloW;
      let useIvory;

      if (isSpoke) {
        lineW = isExplicit ? 1.05 : 0.78;
        alpha = (isExplicit ? 0.78 : 0.44) * rev;
        haloAlpha = (isExplicit ? 0.14 : 0.05) * rev;
        haloW = isExplicit ? 2.8 : 1.8;
        useIvory = false;
      } else if (isHistory) {
        lineW = isExplicit ? 1.38 : 1.15;
        alpha = (isExplicit ? 0.92 : 0.76) * rev * (isExplicit ? 1 : deepCalm);
        haloAlpha = (isExplicit ? 0.18 : 0.12) * rev * deepCalm;
        haloW = isExplicit ? 4.0 : 3.0;
        useIvory = isExplicit;
      } else {
        lineW = isExplicit ? 1.15 : 0.92;
        alpha = (isExplicit ? 0.78 : 0.56) * rev * deepCalm;
        haloAlpha = (isExplicit ? 0.12 : 0.07) * rev * deepCalm;
        haloW = 2.6;
        useIvory = false;
      }

      if (item.fadeSegments && item.fadeAlpha > 0.01) {
        drawEdgePath(item.fadeSegments, style, alpha * item.fadeAlpha * 0.5, lineW * 0.85, 0, 0, false, dashState);
      }
      drawEdgePath(item.segments, style, alpha, lineW, haloAlpha, haloW, useIvory, dashState);
      if (item.arrow?.show) {
        if (dashState.current !== null) {
          ctx.setLineDash([]);
          dashState.current = null;
        }
        ctx.strokeStyle = useIvory ? "#f8ebd0" : style.color;
        ctx.globalAlpha = alpha;
        ctx.lineWidth = Math.max(1.0, lineW);
        ctx.beginPath();
        appendArrowhead(ctx, item.arrow);
        ctx.stroke();
      }
    }
    ctx.restore();

    let hasActivePulses = false;
    if (!reducedMotion && focusedEdges.length) {
      for (let i = 0; i < focusedEdges.length; i++) {
        const item = focusedEdges[i];
        const isSpoke = item.edge.kind === "work-section";
        const isHistory = item.edge.kind === "history";
        const isExplicit = item.selected || item.hovered;
        if (isHistory || (isSpoke && isExplicit)) {
          hasActivePulses = true;
          const style = lineStyles[isHistory ? item.edge.type : item.edge.kind] ?? lineStyles.承接;
          drawStardustPulses(item, style, now, reducedMotion, isHistory ? deepCalm : 0.72);
        }
      }
    }

    // 5. Delicate Brass Hairline Leader Ticks (connecting displaced labels cleanly to their host planet/bezel)
    if (leaderLines.length) {
      ctx.save();
      ctx.lineWidth = 0.6;
      for (const line of leaderLines) {
        ctx.strokeStyle = `rgba(226, 198, 144, ${(0.38 * line.alpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.moveTo(line.x1, line.y1);
        ctx.lineTo(line.x2, line.y2);
        ctx.stroke();
        ctx.fillStyle = `rgba(244, 218, 164, ${(0.62 * line.alpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(line.x2, line.y2, 1.15, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }

    // 6. Unique Material Celestial Bodies (Solar Photosphere, Patina Problem Crystals, 8-Archetype Textured Planets & Moons)
    const { focus } = snapshot.nebulaBlend;
    for (const node of snapshot.nodes) {
      const reveal = node.reveal ?? 1;
      if (reveal <= 0.02) continue;
      const active = node.selected || node.hovered || node.highlighted;
      const related = accents.get(node.personId)?.total ?? 0;
      const nebDim = active ? 0 : Math.max(0, focus - related);
      const focusDim = snapshot.hasFocus && !active && snapshot.level === 0 ? 0.42 : 1;
      const alpha = reveal * (1 - 0.72 * snapshot.nebulaAlpha * nebDim) * focusDim;
      if (alpha <= 0.02) continue;

      const { x, y } = node.screen;
      const personNode = graph.nodes.get(node.personId);
      const system = graph.systems.get(node.personId);
      const personIdentity = getPersonIdentity(personNode.record, system);

      if (node.kind === "person") {
        // Close-up engraved solar corona photosphere detail
        if (snapshot.sysAlpha > 0.35 && node.systemRadius >= 95) {
          drawSolarPhotosphere(ctx, x, y, 10 + 4 * snapshot.sysAlpha, personIdentity, alpha * snapshot.sysAlpha * 0.85, timeSec);
        }
        if (node.selected || node.hovered) {
          const r = (node.landmark ? 14 : 11) + (snapshot.sysAlpha * 9);
          ctx.save();
          ctx.strokeStyle = rgba(personIdentity.patina.bright, node.selected ? 0.80 : 0.56);
          ctx.lineWidth = 0.85;
          ctx.beginPath();
          ctx.arc(x, y, r, 0, TAU);
          ctx.stroke();
          ctx.strokeStyle = rgba(personIdentity.patina.mid, 0.36);
          ctx.setLineDash([2, 4]);
          ctx.beginPath();
          ctx.arc(x, y, r + 4.5, 0, TAU);
          ctx.stroke();
          ctx.restore();
        } else if (pointer && snapshot.level === 0) {
          const dist = Math.hypot(pointer.x - x, pointer.y - y);
          if (dist < 68 && dist > 12) {
            const prox = (1 - dist / 68) * 0.45;
            const ang = Math.atan2(pointer.y - y, pointer.x - x);
            const r = node.landmark ? 15 : 11;
            ctx.save();
            ctx.strokeStyle = rgba(personIdentity.patina.bright, prox);
            ctx.lineWidth = 0.75;
            ctx.beginPath();
            ctx.arc(x, y, r, ang - 0.75, ang + 0.75);
            ctx.stroke();
            ctx.restore();
          }
        }
      } else if (node.kind === "theme") {
        const accent = accents.get(node.id);
        const compact = node.systemRadius < 110 ? Math.max(0.56, node.systemRadius / 110) : 1;
        const r = (9.2 + 2.6 * snapshot.sysAlpha) * (0.68 + 0.32 * reveal) * compact;
        drawFacetedThemeCrystal(ctx, x, y, r, accent?.color ?? node.record.color, personIdentity.patina, alpha, active);
      } else if (node.kind === "work") {
        const workIndex = workIndexById.get(node.id) ?? 0;
        const workIdentity = getWorkIdentity(node.record, personNode.record, workIndex);
        const sections = system.sectionsByWork.get(node.id);
        const compact = node.systemRadius < 110 ? Math.max(0.54, node.systemRadius / 110) : 1;
        const baseR = node.maturity === "deep" ? 11.4 : node.maturity === "guided" ? 9.0 : 7.4;
        // Progressive Level-2 magnification: diving into a deep work blooms a lush 26-34px museum globe!
        const secZoomBoost = (node.maturity === "deep" ? 17.5 : 4.5) * (snapshot.secAlpha ?? 0);
        const r = (baseR + secZoomBoost) * (0.68 + 0.32 * reveal) * compact;
        const lightAngle = Math.atan2(node.rootScreen.y - y, node.rootScreen.x - x);
        drawTexturedWorkPlanet(
          ctx, node, x, y, r, workIdentity, personIdentity.patina, alpha, active,
          lightAngle, snapshot.secAlpha ?? 0, sections?.length ?? 0, timeSec,
        );
      } else {
        const parentWork = nodeById.get(node.workId);
        const lightAngle = parentWork
          ? Math.atan2(parentWork.screen.y - y, parentWork.screen.x - x)
          : -2.3;
        const r = (node.kind === "volume" ? 8.2 : 7.0) * (0.68 + 0.32 * reveal);
        drawSectionMoon(ctx, x, y, r, node.kind, personIdentity.patina, alpha, active, lightAngle, snapshot.secAlpha ?? 0);
      }
    }

    return {
      animating: (astrolabeActive && reticleVisible) || alidadeSettling || hasEdgeFade || hasActivePulses,
      hasEdgeFade,
      activeInstrument,
    };
  }

  return { render };
}

/* ==========================================================================
   Main Unified Renderer (WebGL2 Deep Cosmos + Unique Identities + Exact Dynamic Typography)
   ========================================================================== */

export function createRenderer({
  graph, viewport, skyStatic, skyDynamic, invalidate,
  onNode, onEdge, onRegion, onHover, onPointer, onFocusNode, onBackground,
  reducedMotion = () => false,
}) {
  const cosmosWebGL = createCosmosWebGL(skyStatic, graph.data.nebulaAtlas, invalidate);
  const dynamicLayer = createDynamicCanvas(skyDynamic);
  const starBuffer = new Float32Array(MAX_STARS * INSTANCE_STRIDE);

  const workIndexById = new Map();
  const warmupQueue = [];
  const labelWarmupQueue = [];
  const landmarkSet = new Set(graph.data.layouts.history.landmarkIds);
  for (const system of graph.systems.values()) {
    const priority = landmarkSet.has(system.root.id) ? 0 : 1;
    for (let i = 0; i < system.works.length; i++) {
      const workNode = system.works[i];
      workIndexById.set(workNode.id, i);
      warmupQueue.push({ work: workNode.record, person: system.root.record, index: i, priority });
      labelWarmupQueue.push({ node: workNode, priority });
    }
    for (let i = 0; i < system.themes.length; i++) {
      labelWarmupQueue.push({ node: system.themes[i], priority });
    }
  }
  warmupQueue.sort((a, b) => a.priority - b.priority);
  labelWarmupQueue.sort((a, b) => a.priority - b.priority);

  const participants = new Map(graph.data.nebulae.map(band => {
    const rgb = [1, 3, 5].map(i => parseInt(band.color.slice(i, i + 2), 16));
    const nodes = new Map();
    for (const id of band.themeIds) {
      nodes.set(id, 1);
      nodes.set(graph.nodes.get(id).personId, 0.56);
    }
    for (const path of band.paths) {
      for (const id of path.via) nodes.set(id, 0.88);
    }
    for (const id of band.coreIds) nodes.set(id, 1.32);
    return [band.id, { rgb, nodes }];
  }));

  const accents = new Map();
  let lastWeights = null;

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
      const r = Math.round(accent.rgb[0] / accent.total);
      const g = Math.round(accent.rgb[1] / accent.total);
      const b = Math.round(accent.rgb[2] / accent.total);
      accent.color = `rgb(${r},${g},${b})`;
      accent.rgb01 = [r / 255, g / 255, b / 255];
    }
  }

  const zones = dom("div", "chart-zones");
  const stars = dom("div", "chart-stars");
  const beyond = dom("div", "chart-beyond");
  const whisper = dom("div", "sky-whisper");
  whisper.setAttribute("aria-hidden", "true");
  const whisperMeta = dom("div", "whisper-meta");
  const whisperTitle = dom("div", "whisper-title");
  const whisperExcerpt = dom("p", "whisper-excerpt");
  whisper.append(whisperMeta, whisperTitle, whisperExcerpt);
  viewport.append(zones, stars, beyond, whisper);

  let lastSnapshot = null;
  let lastDrawOptions = null;
  let hoveredEdgeId = null;
  let pointerPos = null;
  let lastLeaderLines = [];
  let syncFrameId = 0;
  let viewportBox = null;
  const phaseById = new Map();

  function refreshViewportBox() {
    viewportBox = viewport.getBoundingClientRect();
  }
  if (typeof ResizeObserver !== "undefined") {
    new ResizeObserver(refreshViewportBox).observe(viewport);
  }
  window.addEventListener("scroll", refreshViewportBox, { passive: true });
  window.addEventListener("resize", refreshViewportBox, { passive: true });

  function phaseFor(id) {
    let p = phaseById.get(id);
    if (p === undefined) {
      p = hash01(id) * TAU;
      phaseById.set(id, p);
    }
    return p;
  }

  function localPoint(event) {
    if (!viewportBox) refreshViewportBox();
    return { x: event.clientX - viewportBox.left, y: event.clientY - viewportBox.top };
  }

  let pointerRaf = 0;
  let pendingPointer = null;

  function flushPointerMove() {
    pointerRaf = 0;
    const queued = pendingPointer;
    pendingPointer = null;
    if (!queued) return;
    const { point, pointerType, onButton, dragging } = queued;
    pointerPos = pointerType === "touch" ? null : point;
    onPointer?.(pointerPos);
    if (dragging) return;
    if (onButton) {
      if (hoveredEdgeId) {
        hoveredEdgeId = null;
        viewport.classList.remove("is-edge-hover");
      }
      return;
    }
    if (!lastSnapshot) return;
    const hit = hitTestEdges(lastSnapshot.edges, point.x, point.y, 8);
    const nextId = hit ? hit.edge.id : null;
    if (nextId !== hoveredEdgeId) {
      hoveredEdgeId = nextId;
      viewport.classList.toggle("is-edge-hover", Boolean(nextId));
      onHover(nextId);
    }
  }

  viewport.addEventListener("pointermove", event => {
    pendingPointer = {
      point: localPoint(event),
      pointerType: event.pointerType,
      onButton: Boolean(event.target.closest("button")),
      dragging: Boolean(event.buttons & 1),
    };
    if (!pointerRaf) pointerRaf = requestAnimationFrame(flushPointerMove);
  });

  viewport.addEventListener("pointerleave", () => {
    pendingPointer = null;
    if (pointerRaf) {
      cancelAnimationFrame(pointerRaf);
      pointerRaf = 0;
    }
    pointerPos = null;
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
      const hit = hitTestEdges(lastSnapshot.edges, point.x, point.y, 8);
      if (hit) {
        onEdge(hit.edge.id);
        return;
      }
    }
    onBackground();
  });

  const nodePool = new Map();
  const labelCache = new Map();
  const labelMemory = new Map(); // { slotKey, lx, ly, switchedAt } for smooth temporal hysteresis
  const zoneElements = new Map();
  const remoteElements = new Map();

  // Re-measure all label widths & cached curved inscriptions once webfonts finish loading!
  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      labelCache.clear();
      curvedTextCache.clear();
      for (const entry of nodePool.values()) entry.subWidth = null;
      invalidate();
    });
  }

  const overviewTraditions = new Set(graph.data.layouts.history.overviewTraditionIds);
  const compactTraditions = new Set(graph.data.layouts.history.compactTraditionIds);

  function nodeColor(node) {
    if (node.kind === "theme") return node.record.color ?? "#e8c882";
    const person = graph.nodes.get(node.personId);
    const identity = getPersonIdentity(person.record, graph.systems.get(node.personId));
    return node.record.color ?? identity.spectrum.hex ?? colorByEra.get(person.record.era) ?? "#e8c882";
  }

  function displayLabel(node, level = 0) {
    const bucket = node.kind === "person" ? (level >= 1 ? 1 : 0) : node.kind === "work" ? (level === 2 ? 2 : 0) : 0;
    const cacheKey = `${node.id}:${bucket}`;
    let cached = labelCache.get(cacheKey);
    if (cached) return cached;

    let raw = node.label;
    if (node.kind === "work") {
      raw = `《${node.label}》`;
    } else if (node.depth === 2) {
      const base = (node.record.name || node.label || "").trim();
      const workTitle = graph.nodes.get(node.workId)?.label;
      if (workTitle) {
        const stripped = base.replace(new RegExp(`^《${workTitle.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}》\\s*[·：:\\-]?\\s*`, "u"), "");
        raw = stripped || base;
      } else {
        raw = base;
      }
    }

    const serif = '"Noto Serif SC", "Source Han Serif SC", "Songti SC", "STSong", Georgia, serif';
    let font;
    let maxPx;
    let maxLines;
    let letterSpacing;
    let lineH;

    if (node.kind === "person") {
      const size = level >= 1 ? 17 : (node.landmark ? 14 : 12.5);
      const weight = level >= 1 ? 600 : (node.landmark ? 500 : 400);
      letterSpacing = level >= 1 ? 2.1 : 0.9;
      font = `${weight} ${size}px ${serif}`;
      maxPx = 220;
      maxLines = 1;
      lineH = size * 1.32;
    } else if (node.kind === "theme") {
      font = `400 11.5px ${serif}`;
      letterSpacing = 0.4;
      maxPx = 128;
      maxLines = 2;
      lineH = 15.8;
    } else if (node.kind === "work") {
      const size = level === 2 ? 15 : 13;
      font = `500 ${size}px ${serif}`;
      letterSpacing = 0.55;
      maxPx = 196;
      maxLines = 1;
      lineH = size * 1.35;
    } else {
      font = `400 12px ${serif}`;
      letterSpacing = 0.35;
      maxPx = 166;
      maxLines = 2;
      lineH = 16.6;
    }

    const broken = breakChineseLines(raw, maxPx, font, letterSpacing, maxLines);
    const width = Math.max(40, broken.width + 14);
    const height = Math.ceil(broken.lines.length * lineH + 2);
    cached = {
      text: broken.lines.join("\n"),
      lines: broken.lines,
      width,
      height,
    };
    labelCache.set(cacheKey, cached);
    return cached;
  }

  function computeHitDiameter(node, snapshot) {
    if (node.kind === "person") {
      const base = node.landmark ? 26 : 18;
      const expanded = node.landmark ? 40 : 32;
      return base + (expanded - base) * (snapshot.sysAlpha ?? 0);
    }
    if (node.kind === "theme") return 28;
    if (node.kind === "work") {
      const base = node.maturity === "deep" ? 36 : 26;
      return base + (node.maturity === "deep" ? 26 : 6) * (snapshot.secAlpha ?? 0);
    }
    return 26;
  }

  function packStarInstances(snapshot) {
    let count = 0;
    const { focus } = snapshot.nebulaBlend;
    const push = (x, y, rad, r, g, b, intensity, spikes, phase, kind) => {
      if (count >= MAX_STARS) return;
      const o = count * INSTANCE_STRIDE;
      starBuffer[o] = x;
      starBuffer[o + 1] = y;
      starBuffer[o + 2] = rad;
      starBuffer[o + 3] = r;
      starBuffer[o + 4] = g;
      starBuffer[o + 5] = b;
      starBuffer[o + 6] = intensity;
      starBuffer[o + 7] = spikes;
      starBuffer[o + 8] = phase;
      starBuffer[o + 9] = kind;
      count++;
    };

    for (const node of snapshot.nodes) {
      const reveal = node.reveal ?? 1;
      if (reveal <= 0.02) continue;

      const active = node.selected || node.hovered || node.highlighted;
      const accent = accents.get(node.id);
      const related = accents.get(node.personId)?.total ?? 0;
      const nebDim = active ? 0 : Math.max(0, focus - related);
      const focusDim = snapshot.hasFocus && !active && snapshot.level === 0 ? 0.36 : 1;
      const vis = reveal * (1 - 0.72 * snapshot.nebulaAlpha * nebDim) * focusDim;
      if (vis <= 0.02) continue;

      const { x, y } = node.screen;
      const phase = phaseFor(node.id);
      const personNode = graph.nodes.get(node.personId);
      const system = graph.systems.get(node.personId);
      const personIdentity = getPersonIdentity(personNode.record, system);

      if (node.kind === "person") {
        // Volumetric nebula convergence aura around participating stars in Structure Mode
        if (accent && snapshot.nebulaAlpha > 0.02) {
          const [ar, ag, ab] = accent.rgb01;
          const auraStrength = Math.min(0.76, 0.36 * accent.total) * snapshot.nebulaAlpha;
          const auraRadius = (42 + 20 * Math.min(1.4, accent.total)) * (node.landmark ? 1.12 : 0.92);
          push(x, y, auraRadius, ar, ag, ab, auraStrength * 0.62, 0, phase, 1.0);
        }

        const [sr, sg, sb] = personIdentity.spectrum.rgb;
        const sysBoost = snapshot.sysAlpha ?? 0;
        let radius = (node.landmark ? 33 : 19) + sysBoost * (node.landmark ? 26 : 18);
        let intensity = (node.landmark ? 0.98 : 0.70) * vis;
        let spikes = (node.landmark ? 0.84 : 0.36) + sysBoost * 0.14;

        if (node.selected || node.hovered) {
          radius *= 1.38;
          intensity *= 1.24;
          spikes = 1.05;
        } else if (node.highlighted) {
          radius *= 1.18;
          intensity *= 1.10;
          spikes = Math.max(spikes, 0.76);
        }

        push(x, y, radius, sr, sg, sb, intensity, spikes, phase, personIdentity.starKind);
      } else if (node.kind === "theme") {
        const rgb = accent ? accent.rgb01 : personIdentity.spectrum.rgb;
        const rad = active ? 25 : 17;
        push(x, y, rad, rgb[0], rgb[1], rgb[2], (active ? 0.64 : 0.34) * vis, 0, phase, 2.0);
      } else if (node.kind === "work") {
        const workIndex = workIndexById.get(node.id) ?? 0;
        const workIdentity = getWorkIdentity(node.record, personNode.record, workIndex);
        const [ar, ag, ab] = workIdentity.archetype.aura;
        const isDeep = node.maturity === "deep";
        const secBoost = snapshot.secAlpha ?? 0;

        // Level-2 intimate local planetary aureole veil softly illuminating deep work zoom!
        if (isDeep && secBoost > 0.15) {
          push(x, y, 160 + 120 * secBoost, ar, ag, ab, 0.24 * secBoost * vis, 0, phase, 3.0);
        }
        const rad = (isDeep ? 28 : 19) * (1 + secBoost * 0.85) * (active ? 1.22 : 1);
        push(x, y, rad, ar, ag, ab, (isDeep ? 0.42 : 0.26) * vis * (active ? 1.4 : 1), 0, phase, 2.0);
      } else {
        const [pr, pg, pb] = personIdentity.spectrum.rgb;
        push(x, y, active ? 22 : 13, pr, pg, pb, (active ? 0.56 : 0.26) * vis, 0, phase, 2.0);
      }
    }
    return count;
  }

  function makeNodeEntry(node, level, deferLabel, fragment) {
    const button = dom("button", "star-node star-" + node.kind);
    button.type = "button";
    button.dataset.nodeId = node.id;
    button.dataset.depth = node.depth;
    button.dataset.kind = node.kind;
    if (node.maturity) button.dataset.maturity = node.maturity;

    const owner = graph.nodes.get(node.personId).label;
    button.setAttribute("aria-label", node.depth ? `${owner} · ${nodeLabels[node.kind]} · ${node.label}` : node.label);
    button.style.setProperty("--tone", nodeColor(node));

    const label = dom("span", "star-label");
    label.setAttribute("aria-hidden", "true");
    const caption = dom("span", "star-name");
    let initialText = "";
    if (!deferLabel) {
      initialText = displayLabel(node, level).text;
      caption.textContent = initialText;
    }
    label.append(caption);

    let sub = null;
    if (node.kind === "person" && (node.record.latin || node.record.dates)) {
      sub = dom("span", "star-sub");
      let latin = node.record.latin || "";
      if (latin.length > 20) {
        const parts = latin.trim().split(/\s+/u);
        if (parts.length >= 3) {
          const surname = parts.pop();
          latin = parts.map(p => (/^[A-Za-zÀ-ÖØ-öø-ÿ]/u.test(p) ? p[0] + "." : p)).join(" ") + " " + surname;
        }
      }
      sub.textContent = [latin, node.record.dates].filter(Boolean).join(" · ");
      label.append(sub);
    } else if (node.kind === "work" && node.record.year) {
      sub = dom("span", "star-sub star-work-sub");
      sub.textContent = node.record.year;
      label.append(sub);
    } else if (node.depth === 2 && node.record.location) {
      sub = dom("span", "star-sub star-sec-sub");
      const concise = String(node.record.location).split(/[；;，,]/u)[0].trim();
      const chars = Array.from(concise);
      sub.textContent = chars.length > 22 ? chars.slice(0, 21).join("") + "…" : concise;
      label.append(sub);
    }

    button.append(label);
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
    fragment.append(button);
    return {
      button,
      label,
      caption,
      sub,
      subWidth: null,
      visible: true,
      lastSeen: 0,
      lastText: initialText,
      lastTransform: "",
      lastDiameter: 0,
      lastOpacity: "",
      lastPointer: "",
      lastPicked: false,
      lastHighlighted: false,
      lastLandmark: false,
      lastHasLabel: false,
      lastShowSub: false,
      lastGlow: "",
      lastLabelTransform: "",
    };
  }

  function syncNodes(snapshot) {
    syncFrameId++;
    const { focus } = snapshot.nebulaBlend;
    const showPersonSubScale = snapshot.sysAlpha > 0.55;
    const showWorkSubScale = snapshot.secAlpha > 0.52;
    let newFragment = null;

    for (let i = 0; i < snapshot.nodes.length; i++) {
      const node = snapshot.nodes[i];
      const reveal = node.reveal ?? 1;
      const active = node.selected || node.hovered || node.highlighted;
      const deferLabel = reveal < 0.45 && !active;

      let entry = nodePool.get(node.id);
      if (!entry) {
        if (!newFragment) newFragment = document.createDocumentFragment();
        entry = makeNodeEntry(node, snapshot.level, deferLabel, newFragment);
        nodePool.set(node.id, entry);
      }
      entry.lastSeen = syncFrameId;

      const { button, caption } = entry;
      if (!entry.visible) {
        button.hidden = false;
        button.style.display = "";
        entry.visible = true;
      }

      if (!deferLabel) {
        const meta = displayLabel(node, snapshot.level);
        if (meta.text !== entry.lastText) {
          caption.textContent = meta.text;
          entry.lastText = meta.text;
        }
      }

      const rawDiameter = Math.round(computeHitDiameter(node, snapshot));
      const inTransition = (snapshot.sysAlpha > 0.01 && snapshot.sysAlpha < 0.99)
        || (snapshot.secAlpha > 0.01 && snapshot.secAlpha < 0.99);
      const diameter = !entry.lastDiameter || !inTransition || Math.abs(rawDiameter - entry.lastDiameter) >= 4
        ? rawDiameter
        : entry.lastDiameter;
      if (diameter !== entry.lastDiameter) {
        const sizeStr = diameter + "px";
        button.style.width = sizeStr;
        button.style.height = sizeStr;
        entry.lastDiameter = diameter;
      }

      const half = diameter * 0.5;
      const transform = `translate3d(${(node.screen.x - half).toFixed(2)}px, ${(node.screen.y - half).toFixed(2)}px, 0)`;
      if (transform !== entry.lastTransform) {
        button.style.transform = transform;
        entry.lastTransform = transform;
      }

      const accent = accents.get(node.id);
      const glow = node.kind === "theme" && accent ? accent.color : "";
      if (entry.lastGlow !== glow) {
        button.style.setProperty("--nebula", glow);
        button.classList.toggle("in-nebula", Boolean(glow));
        entry.lastGlow = glow;
      }

      const related = accents.get(node.personId)?.total ?? 0;
      const nebDim = active ? 0 : Math.max(0, focus - related);
      const focusDim = snapshot.hasFocus && !active && snapshot.level === 0 ? 0.34 : 1;
      const opacity = (reveal * (1 - 0.72 * snapshot.nebulaAlpha * nebDim) * focusDim).toFixed(3);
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

      let showSub = false;
      if (entry.sub) {
        if (node.kind === "person") {
          showSub = showPersonSubScale && (node.systemRadius >= 115 || node.selected || node.hovered);
        } else if (node.kind === "work") {
          showSub = showWorkSubScale && node.maturity === "deep";
        } else if (node.depth === 2) {
          showSub = showWorkSubScale && (node.selected || node.hovered);
        }
      }
      if (showSub !== entry.lastShowSub) {
        button.classList.toggle("show-sub", showSub);
        entry.lastShowSub = showSub;
      }
    }

    if (newFragment) stars.append(newFragment);

    for (const entry of nodePool.values()) {
      if (entry.lastSeen === syncFrameId) continue;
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
      const stale = [];
      for (const [id, entry] of nodePool) {
        if (entry.lastSeen === syncFrameId || document.activeElement === entry.button) continue;
        stale.push([id, entry]);
      }
      stale.sort((a, b) => a[1].lastSeen - b[1].lastSeen);
      const excess = nodePool.size - NODE_CACHE_LIMIT;
      for (let i = 0; i < excess && i < stale.length; i++) {
        const [id, entry] = stale[i];
        entry.button.remove();
        nodePool.delete(id);
        labelMemory.delete(id);
      }
    }
  }

  const grid = new Map();
  function labelNodes(snapshot, preOccupied, activeInstrument) {
    grid.clear();
    const leaders = [];
    const now = snapshot.now ?? performance.now();
    let labelsSettling = false;

    function insertRect(left, right, top, bottom) {
      const box = { left, right, top, bottom };
      const minX = Math.floor((left - 5) / GRID_CELL);
      const maxX = Math.floor((right + 5) / GRID_CELL);
      const minY = Math.floor((top - 4) / GRID_CELL);
      const maxY = Math.floor((bottom + 4) / GRID_CELL);
      for (let gx = minX; gx <= maxX; gx++) {
        const base = gx * 65536;
        for (let gy = minY; gy <= maxY; gy++) {
          const key = base + gy;
          let bucket = grid.get(key);
          if (!bucket) {
            bucket = [];
            grid.set(key, bucket);
          }
          bucket.push(box);
        }
      }
    }

    function overlapsRect(left, right, top, bottom) {
      const rPad = right + 5;
      const bPad = bottom + 4;
      const minX = Math.floor((left - 5) / GRID_CELL);
      const maxX = Math.floor(rPad / GRID_CELL);
      const minY = Math.floor((top - 4) / GRID_CELL);
      const maxY = Math.floor(bPad / GRID_CELL);
      for (let gx = minX; gx <= maxX; gx++) {
        const base = gx * 65536;
        for (let gy = minY; gy <= maxY; gy++) {
          const bucket = grid.get(base + gy);
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const other = bucket[i];
            if (other.left < rPad && other.right + 5 > left
              && other.top < bPad && other.bottom + 4 > top) return true;
          }
        }
      }
      return false;
    }

    for (let i = 0; i < preOccupied.length; i++) {
      const box = preOccupied[i];
      insertRect(box.left, box.right, box.top, box.bottom);
    }

    // Reserve celestial cores (including planetary ring extents & Level-2 moons) so captions NEVER overlap bodies!
    for (let i = 0; i < snapshot.nodes.length; i++) {
      const node = snapshot.nodes[i];
      if ((node.reveal ?? 1) < 0.35) continue;
      const { x, y } = node.screen;
      let rx;
      let ry;
      if (node.kind === "person") {
        const r = (node.landmark ? 13 : 9) + snapshot.sysAlpha * 8;
        rx = r;
        ry = r;
      } else if (node.kind === "work") {
        const secBoost = (node.maturity === "deep" ? 18 : 4) * (snapshot.secAlpha ?? 0);
        const r = (node.maturity === "deep" ? 14 : 10) + secBoost;
        rx = r * 1.45;
        ry = r * 1.05;
      } else if (node.kind === "theme") {
        rx = 11.5;
        ry = 11.5;
      } else {
        rx = 12;
        ry = 12;
      }
      insertRect(x - rx, x + rx, y - ry, y + ry);
    }

    // Reserve focused history edge middle corridor so work titles stay clear of glowing stardust beams
    for (let e = 0; e < snapshot.edges.length; e++) {
      const item = snapshot.edges[e];
      if ((item.selected || item.highlighted) && item.edge.kind === "history") {
        const pts = ensurePolyline(item);
        if (pts && pts.length >= 5) {
          const start = Math.floor(pts.length * 0.26);
          const end = Math.ceil(pts.length * 0.74);
          const step = Math.max(1, Math.floor((end - start) / 5));
          for (let i = start; i <= end; i += step) {
            const p = pts[i];
            insertRect(p.x - 8, p.x + 8, p.y - 7, p.y + 7);
          }
        }
      }
    }

    const boundLeft = snapshot.area.left + 8;
    const boundRight = snapshot.area.right - 8;
    const boundTop = snapshot.area.top + 6;
    const boundBottom = snapshot.area.bottom - (snapshot.level === 0 ? 18 : 8);

    const nodeById = snapshot.nodeById ?? new Map(snapshot.nodes.map(n => [n.id, n]));

    const ranked = snapshot.nodes.map(node => ({
      node,
      score: (node.selected ? 56 : 0)
        + (node.hovered ? 48 : 0)
        + (node.highlighted && node.kind === "person" ? 44 : 0)
        + (node.kind === "person" && snapshot.level >= 1 ? 38 : 0)
        + (node.kind === "work" && snapshot.level === 2 && activeInstrument?.ownerId === node.id ? 46 : 0)
        + (node.highlighted ? 22 : 0)
        + (node.kind === "person" ? (node.landmark ? 12 : 5) : node.depth === snapshot.level ? 9 : 3),
    }));
    ranked.sort((a, b) => b.score - a.score);

    for (let rIdx = 0; rIdx < ranked.length; rIdx++) {
      const node = ranked[rIdx].node;
      const entry = nodePool.get(node.id);
      if (!entry) continue;
      const { button } = entry;
      const active = node.selected || node.hovered || node.highlighted;

      const gatedOut = (node.reveal ?? 1) < 0.48 && !active
        || (node.depth === 1 && !active && node.systemRadius < 118)
        || (node.depth === 2 && !active && snapshot.secAlpha < 0.56);

      if (gatedOut) {
        if (entry.lastHasLabel) {
          button.classList.remove("has-label");
          entry.lastHasLabel = false;
        }
        continue;
      }

      const meta = displayLabel(node, snapshot.level);
      if (meta.text !== entry.lastText) {
        entry.caption.textContent = meta.text;
        entry.lastText = meta.text;
      }
      const hasSub = entry.lastShowSub;
      let subW = 0;
      if (hasSub && entry.sub) {
        if (entry.subWidth === null) {
          const subFont = node.depth === 2
            ? '400 10.5px "Noto Serif SC", "Source Han Serif SC", Georgia, serif'
            : 'italic 10.5px "Cormorant Garamond", Georgia, serif';
          entry.subWidth = measureLinePx(entry.sub.textContent, subFont, 0.45) + 12;
        }
        subW = entry.subWidth;
      }
      const width = Math.max(meta.width, subW);
      const height = meta.height + (hasSub ? 15 : 0);
      const { x, y } = node.screen;
      const hitD = computeHitDiameter(node, snapshot);
      const offset = Math.round(hitD * 0.54) + 9;

      const isExpandedHeroPerson = node.kind === "person" && snapshot.sysAlpha > 0.45 && node.systemRadius >= 118;
      const isCompactPerson = node.kind === "person" && snapshot.sysAlpha > 0.45 && node.systemRadius > 32 && node.systemRadius < 118;
      const isHeroWork = node.kind === "work" && snapshot.secAlpha > 0.5 && activeInstrument?.kind === "work" && activeInstrument.ownerId === node.id;

      let candidates; // each item: [slotKey, lx, ly, needsLeader]
      if (isHeroWork) {
        // Level-2 focused work globe: place authoritative titleplate directly beneath (or above) the central globe!
        const globePad = Math.round(hitD * 0.56) + 12;
        candidates = [
          ["work-bottom", 0, globePad, false],
          ["work-top", 0, -(globePad + height), false],
          ["work-right", width / 2 + globePad + 6, -height / 2, false],
          ["work-left", -(width / 2 + globePad + 6), -height / 2, false],
        ];
      } else if (node.depth >= 1) {
        const parent = node.depth === 2 ? nodeById.get(node.workId) : null;
        const anchor = parent ? parent.screen : node.rootScreen;
        const dx = x - anchor.x;
        const dy = y - anchor.y;
        const len = Math.max(1, Math.hypot(dx, dy));
        const ux = dx / len;
        const uy = dy / len;

        // Push work labels outside a hero person astrolabe bezel AND push Level-2 section labels
        // cleanly outside the active work horological micrometer bezel so text NEVER slices dial arcs!
        const wearingPersonBezel = node.kind === "work"
          && activeInstrument?.kind === "person"
          && activeInstrument.ownerId === node.personId
          && activeInstrument.bezelOuterR > len;
        const wearingWorkBezel = node.depth === 2
          && activeInstrument?.kind === "work"
          && activeInstrument.ownerId === node.workId
          && activeInstrument.bezelOuterR > len;
        const wearingBezel = wearingPersonBezel || wearingWorkBezel;

        const bezelExtra = wearingBezel ? Math.max(14, activeInstrument.bezelOuterR - len + 13) : 0;
        const pad = node.kind === "work" ? offset + 5 : offset;

        const outwardX = ux * (bezelExtra + width * 0.46 + 8);
        const outwardY = uy * (bezelExtra + height * 0.48 + 9) - height * 0.5;
        const radialBezelOut = ["bezel-out", outwardX, outwardY, wearingBezel];
        const radialRight = ["right", width / 2 + pad + (ux > 0.2 ? bezelExtra * 0.72 : 0), -height / 2, wearingBezel && ux > 0.2];
        const radialLeft = ["left", -(width / 2 + pad + (ux < -0.2 ? bezelExtra * 0.72 : 0)), -height / 2, wearingBezel && ux < -0.2];
        const radialBottom = ["bottom", ux * width * 0.14, pad + (uy > 0.2 ? bezelExtra * 0.84 : 0), wearingBezel && uy > 0.2];
        const radialTop = ["top", ux * width * 0.14, -(pad + height + (uy < -0.2 ? bezelExtra * 0.84 : 0)), wearingBezel && uy < -0.2];
        const radialDiag = ["diag", ux * (pad + width * 0.44), uy * (pad + height * 0.48) - height * 0.5, false];

        if (wearingBezel) {
          candidates = Math.abs(ux) > Math.abs(uy) * 1.05
            ? [radialBezelOut, ux >= 0 ? radialRight : radialLeft, uy >= 0 ? radialBottom : radialTop, uy >= 0 ? radialTop : radialBottom]
            : [radialBezelOut, uy >= 0 ? radialBottom : radialTop, ux >= 0 ? radialRight : radialLeft, ux >= 0 ? radialLeft : radialRight];
        } else if (Math.abs(ux) > Math.abs(uy) * 1.1) {
          candidates = ux >= 0
            ? [radialRight, radialDiag, uy >= 0 ? radialBottom : radialTop, uy >= 0 ? radialTop : radialBottom, radialLeft]
            : [radialLeft, radialDiag, uy >= 0 ? radialBottom : radialTop, uy >= 0 ? radialTop : radialBottom, radialRight];
        } else {
          candidates = uy >= 0
            ? [radialBottom, radialDiag, ux >= 0 ? radialRight : radialLeft, ux >= 0 ? radialLeft : radialRight, radialTop]
            : [radialTop, radialDiag, ux >= 0 ? radialRight : radialLeft, ux >= 0 ? radialLeft : radialRight, radialBottom];
        }
      } else if (isExpandedHeroPerson) {
        candidates = [
          ["hero-bottom", 0, 16, false],
          ["hero-top", 0, -(16 + height), false],
          ["hero-right", width / 2 + 22, -height / 2, false],
          ["hero-left", -(width / 2 + 22), -height / 2, false],
        ];
      } else if (isCompactPerson) {
        const hasOwnBezel = activeInstrument?.kind === "person" && activeInstrument.ownerId === node.id;
        const outer = hasOwnBezel
          ? Math.round(activeInstrument.bezelOuterR) + 12
          : Math.round(node.systemRadius) + 14;
        const far = outer + 20;
        candidates = [
          ["compact-top", 0, -(outer + height), true],
          ["compact-bottom", 0, outer, true],
          ["compact-top-far", 0, -(far + height), true],
          ["compact-right", outer + width / 2, -height / 2, true],
          ["compact-left", -(outer + width / 2), -height / 2, true],
        ];
      } else {
        candidates = [
          ["p-bottom", 0, offset, false],
          ["p-top", 0, -(offset + height), false],
          ["p-right", width / 2 + offset, -height / 2, false],
          ["p-left", -(width / 2 + offset), -height / 2, false],
        ];
        if (snapshot.level === 0) {
          candidates.push(
            ["p-br", width * 0.22, offset, false],
            ["p-bl", -width * 0.22, offset, false],
            ["p-tr", width * 0.22, -(offset + height), false],
            ["p-tl", -width * 0.22, -(offset + height), false],
          );
        }
      }

      // Smooth temporal hysteresis: keep previous slot sticky during slow orbit if still valid!
      const mem = labelMemory.get(node.id);
      const halfW = width * 0.5;
      let stickyIdx = -1;
      if (mem) {
        for (let c = 0; c < candidates.length; c++) {
          if (candidates[c][0] === mem.slotKey) {
            stickyIdx = c;
            break;
          }
        }
      }

      let placed = null;
      const tryCandidate = cand => {
        const lx = cand[1];
        const ly = cand[2];
        const left = x + lx - halfW;
        const right = x + lx + halfW;
        const top = y + ly;
        const bottom = top + height;
        if (left >= boundLeft && right <= boundRight && top >= boundTop && bottom <= boundBottom
          && !overlapsRect(left, right, top, bottom)) {
          placed = { slotKey: cand[0], lx, ly, left, right, top, bottom, needsLeader: cand[3] };
          return true;
        }
        return false;
      };

      if (stickyIdx >= 0) tryCandidate(candidates[stickyIdx]);
      if (!placed) {
        for (let c = 0; c < candidates.length; c++) {
          if (c === stickyIdx) continue;
          if (tryCandidate(candidates[c])) break;
        }
      }

      if (!placed && (isExpandedHeroPerson || isHeroWork || (node.highlighted && node.kind === "person") || (node.highlighted && node.kind === "work" && snapshot.level === 1))) {
        const cand = candidates[0];
        const lx = cand[1];
        const ly = cand[2];
        placed = {
          slotKey: cand[0],
          lx,
          ly,
          left: x + lx - halfW,
          right: x + lx + halfW,
          top: y + ly,
          bottom: y + ly + height,
          needsLeader: cand[3],
        };
      }

      if (placed) {
        // Gentle lerp on lx/ly when transitioning slots during continuous orbit to eliminate visual snapping!
        let finalLx = placed.lx;
        let finalLy = placed.ly;
        if (mem && mem.slotKey === placed.slotKey) {
          finalLx = mem.lx + (placed.lx - mem.lx) * 0.35;
          finalLy = mem.ly + (placed.ly - mem.ly) * 0.35;
          if (Math.abs(placed.lx - finalLx) > 0.05 || Math.abs(placed.ly - finalLy) > 0.05) {
            labelsSettling = true;
          } else {
            finalLx = placed.lx;
            finalLy = placed.ly;
          }
          mem.lx = finalLx;
          mem.ly = finalLy;
          mem.switchedAt = now;
        } else if (mem) {
          mem.slotKey = placed.slotKey;
          mem.lx = finalLx;
          mem.ly = finalLy;
          mem.switchedAt = now;
        } else {
          labelMemory.set(node.id, { slotKey: placed.slotKey, lx: finalLx, ly: finalLy, switchedAt: now });
        }

        if (!entry.lastHasLabel) {
          button.classList.add("has-label");
          entry.lastHasLabel = true;
        }
        const labelTransform = `translate(calc(-50% + ${finalLx.toFixed(1)}px), ${finalLy.toFixed(1)}px)`;
        if (labelTransform !== entry.lastLabelTransform) {
          entry.label.style.transform = labelTransform;
          entry.lastLabelTransform = labelTransform;
        }
        insertRect(placed.left, placed.right, placed.top, placed.bottom);

        // Emit whisper-thin leader line anchored precisely to the nearest point on the label's bounding box!
        if (placed.needsLeader) {
          const bLeft = x + finalLx - width * 0.5;
          const bRight = x + finalLx + width * 0.5;
          const bTop = y + finalLy;
          const bBottom = y + finalLy + height;
          const anchorX = Math.max(bLeft + 4, Math.min(bRight - 4, x));
          const anchorY = Math.max(bTop + 2, Math.min(bBottom - 2, y));
          const dist = Math.hypot(anchorX - x, anchorY - y);
          const minGap = isCompactPerson ? (node.systemRadius + 6) : 13;
          if (dist > minGap + 8) {
            const ux = (anchorX - x) / dist;
            const uy = (anchorY - y) / dist;
            leaders.push({
              x1: x + ux * minGap,
              y1: y + uy * minGap,
              x2: anchorX - ux * 5,
              y2: anchorY - uy * 5,
              alpha: node.reveal ?? 1,
            });
          }
        }
      } else {
        if (entry.lastHasLabel) {
          button.classList.remove("has-label");
          entry.lastHasLabel = false;
        }
        if (node.selected || node.hovered) {
          const [, fallbackLx, fallbackLy] = candidates[0];
          const labelTransform = `translate(calc(-50% + ${fallbackLx.toFixed(1)}px), ${fallbackLy.toFixed(1)}px)`;
          if (labelTransform !== entry.lastLabelTransform) {
            entry.label.style.transform = labelTransform;
            entry.lastLabelTransform = labelTransform;
          }
        }
      }
    }

    lastLeaderLines = leaders;
    return labelsSettling;
  }

  let lastWhisperKey = "";
  let lastWhisperTransform = "";
  function updateWhisper(snapshot) {
    const hoveredId = snapshot.hovered;
    if (!hoveredId || !pointerPos || hoveredId === snapshot.selected) {
      if (lastWhisperKey) {
        whisper.dataset.visible = "false";
        lastWhisperKey = "";
      }
      return;
    }

    let title = "";
    let meta = "";
    let excerpt = "";
    let anchor = null;

    const node = graph.nodes.get(hoveredId);
    if (node) {
      const snapNode = snapshot.nodeById ? snapshot.nodeById.get(hoveredId) : snapshot.nodes.find(n => n.id === hoveredId);
      if (!snapNode) {
        if (lastWhisperKey) {
          whisper.dataset.visible = "false";
          lastWhisperKey = "";
        }
        return;
      }
      anchor = { x: snapNode.screen.x, y: snapNode.screen.y };
      if (node.kind === "person") {
        title = node.label;
        meta = [node.record.latin, node.record.dates].filter(Boolean).join(" · ");
        excerpt = (node.record.summary || "").split(/[。\n]/u)[0] + "。";
      } else if (node.kind === "theme") {
        title = node.label;
        meta = `${graph.nodes.get(node.personId).label} · 核心问题`;
        excerpt = (node.record.guide || "").split(/[。\n]/u)[0] + "。";
      } else if (node.kind === "work") {
        title = `《${node.label}》`;
        const secCount = graph.systems.get(node.personId).sectionsByWork.get(node.id).length;
        meta = [graph.nodes.get(node.personId).label, node.record.year, secCount ? `${secCount} 处章段` : ""].filter(Boolean).join(" · ");
        excerpt = (node.record.description || "").split(/[。\n]/u)[0] + "。";
      } else {
        title = node.label;
        meta = [graph.nodes.get(node.workId)?.label ? `《${graph.nodes.get(node.workId).label}》` : "", node.record.location].filter(Boolean).join(" · ");
        excerpt = (node.record.readingNote?.summary || node.record.text || "").split(/[。\n]/u)[0] + "。";
      }
    } else {
      const edge = graph.edges.get(hoveredId);
      if (!edge || !pointerPos) {
        whisper.dataset.visible = "false";
        lastWhisperKey = "";
        return;
      }
      anchor = pointerPos;
      const a = graph.nodes.get(edge.fromPerson || edge.from)?.label || "";
      const b = graph.nodes.get(edge.toPerson || edge.to)?.label || "";
      title = edge.title || edge.label || `${a} → ${b}`;
      meta = edge.kind === "history" ? `${edge.type} · 点击追索论证脉络` : "思想内部关联";
      excerpt = (edge.note || "").split(/[。\n]/u)[0];
      if (excerpt && !/[。！？]$/u.test(excerpt)) excerpt += "。";
    }

    if (excerpt.length > 68) excerpt = excerpt.slice(0, 66) + "…";

    if (hoveredId !== lastWhisperKey) {
      lastWhisperKey = hoveredId;
      whisperMeta.textContent = meta;
      whisperTitle.textContent = title;
      const hasExcerpt = Boolean(excerpt && excerpt !== "。");
      if (hasExcerpt) whisperExcerpt.textContent = excerpt;
      whisperExcerpt.hidden = !hasExcerpt;
    }

    const boxW = 264;
    const boxH = 104;
    let wx = anchor.x + 24;
    let wy = anchor.y - 16;
    if (wx + boxW > snapshot.area.right - 12) wx = anchor.x - boxW - 24;
    if (wx < snapshot.area.left + 12) wx = snapshot.area.left + 12;
    if (wy + boxH > snapshot.area.bottom - 14) wy = snapshot.area.bottom - boxH - 14;
    if (wy < snapshot.area.top + 12) wy = snapshot.area.top + 12;

    const transform = `translate3d(${wx.toFixed(1)}px, ${wy.toFixed(1)}px, 0)`;
    if (transform !== lastWhisperTransform) {
      whisper.style.transform = transform;
      lastWhisperTransform = transform;
    }
    if (whisper.dataset.visible !== "true") whisper.dataset.visible = "true";
  }

  function draw(snapshot, options = {}) {
    lastSnapshot = snapshot;
    lastDrawOptions = {
      astrolabeActive: options.astrolabeActive,
      explicitTarget: options.explicitTarget,
      introMix: options.introMix ?? 1,
    };
    const isReduced = reducedMotion();
    const { weights } = snapshot.nebulaBlend;
    updateAccents(weights);

    // 1. Pack & Render WebGL2 Deep Cosmos + Harmonized Nebulae + Unique Optical Stars + Level-2 Planetary Aureoles
    const starCount = packStarInstances(snapshot);
    const glStatus = cosmosWebGL.render(snapshot, starBuffer, starCount, {
      now: options.now,
      reducedMotion: isReduced,
      introMix: lastDrawOptions.introMix,
      pointer: pointerPos,
    });

    // 2. Render HiDPI Unique Astrolabe / Level-2 Work Micro-Universe, 8-Archetype Textured Planets & Refined Edges
    const dynamicStatus = dynamicLayer.render(snapshot, {
      ...options,
      reducedMotion: isReduced,
      accents,
      pointer: pointerPos,
      graph,
      workIndexById,
      leaderLines: lastLeaderLines,
    });

    // 3. Restrained Cartographic Tradition Watermarks (History Mode — step aside for focused relation endpoints!)
    const focusedEndpoints = snapshot.nodes.filter(n => n.selected || n.highlighted);
    const labelTraditions = snapshot.size.width < 900 ? compactTraditions : overviewTraditions;
    const shownRegions = snapshot.regions.filter(region => {
      if (!inside(region.center, snapshot.area, -36)) return false;
      if (!region.active && !labelTraditions.has(region.id)) return false;
      if (!region.active && focusedEndpoints.length) {
        const y = Math.max(snapshot.area.top + 18, region.center.y - 32);
        if (focusedEndpoints.some(n => Math.hypot(n.screen.x - region.center.x, n.screen.y - y) < 88)) {
          return false;
        }
      }
      return true;
    });
    const spreadLabels = [];
    for (const region of shownRegions) {
      const previous = spreadLabels.find(entry => Math.abs(entry.center.x - region.center.x) < 130
        && Math.abs(entry.center.y - region.center.y) < 38);
      if (!previous || region.active) spreadLabels.push(region);
    }

    const regionBoxes = [];
    sync(zoneElements, spreadLabels, region => region.id, region => {
      const button = dom("button", "zone-label");
      button.type = "button";
      button.textContent = region.label;
      button.addEventListener("click", () => onRegion(region.id));
      zones.append(button);
      return { button, lastOpacity: "", lastTransform: "", lastActive: null, remove: () => button.remove() };
    }, (entry, region) => {
      const { button } = entry;
      const fade = ((region.reveal ?? 1) * (snapshot.hasFocus && !region.active ? 0.34 : 0.82)).toFixed(3);
      if (fade !== entry.lastOpacity) {
        button.style.opacity = fade;
        entry.lastOpacity = fade;
      }
      const y = Math.max(snapshot.area.top + 18, region.center.y - 32);
      const transform = `translate3d(${region.center.x.toFixed(2)}px, ${y.toFixed(2)}px, 0) translate(-50%, -50%)`;
      if (transform !== entry.lastTransform) {
        button.style.transform = transform;
        entry.lastTransform = transform;
      }
      if (region.active !== entry.lastActive) {
        button.setAttribute("aria-pressed", String(region.active));
        entry.lastActive = region.active;
      }
      const w = Array.from(region.label).length * 14 + 14;
      regionBoxes.push({ left: region.center.x - w / 2, right: region.center.x + w / 2, top: y - 10, bottom: y + 10 });
    });

    // 4. Redesigned Marginal Astrolabe Edge Compass Pointers (Zero-Overlap Perimeter Packing!)
    const areaCenterX = (snapshot.area.left + snapshot.area.right) * 0.5;
    const areaCenterY = (snapshot.area.top + snapshot.area.bottom) * 0.5;
    const placedRemotes = [];
    const remoteBoxes = [];
    const safeLeft = snapshot.area.left + 92;
    const safeRight = snapshot.area.right - 92;
    const safeTop = snapshot.area.top + 30;
    const safeBottom = snapshot.area.bottom - 38;
    const microLeft = snapshot.area.right - 310;
    const microTop = snapshot.area.bottom - 52;
    const mastRight = snapshot.area.left + 296;
    const mastBottom = snapshot.area.top + 52;

    const ptrFree = (cx, cy) => {
      if (cx < safeLeft - 2 || cx > safeRight + 2 || cy < safeTop - 2 || cy > safeBottom + 2) return false;
      if (cy < mastBottom && cx < mastRight) return false;
      if (cy > microTop && cx > microLeft) return false;
      return placedRemotes.every(other => Math.abs(other.x - cx) >= 186 || Math.abs(other.y - cy) >= 46);
    };

    const cappedRemotes = snapshot.remotes.slice(0, 7);
    sync(remoteElements, cappedRemotes, item => item.node.id, ({ node }) => {
      const button = dom("button", "beyond-node");
      button.type = "button";
      const owner = graph.nodes.get(node.personId).label;
      const shortTitle = displayLabel(node, 1).text.replace(/\n/gu, "");
      const clampedTitle = Array.from(shortTitle).length > 14
        ? Array.from(shortTitle).slice(0, 13).join("") + "…"
        : shortTitle;

      const dir = dom("span", "beyond-dir");
      const meta = dom("span", "beyond-body");
      const ownerEl = dom("span", "beyond-owner");
      ownerEl.textContent = owner;
      const titleEl = dom("span", "beyond-title");
      titleEl.textContent = clampedTitle;
      meta.append(ownerEl, titleEl);
      button.append(dir, meta);

      button.title = `${owner} · ${node.label}`;
      button.style.setProperty("--tone", nodeColor(node));
      button.addEventListener("click", () => onNode(node.id));
      beyond.append(button);
      return { button, dirEl: dir, lastDir: "", lastDisplay: "", lastTransform: "", remove: () => button.remove() };
    }, (entry, item) => {
      const { button, dirEl } = entry;
      const nextDir = compassArrow(item.screen.x - areaCenterX, item.screen.y - areaCenterY);
      if (nextDir !== entry.lastDir) {
        dirEl.textContent = nextDir;
        entry.lastDir = nextDir;
      }

      const rawX = Math.max(safeLeft, Math.min(safeRight, item.screen.x));
      const rawY = Math.max(safeTop, Math.min(safeBottom, item.screen.y));
      const horiz = Math.abs(rawY - safeTop) < 14 || Math.abs(rawY - safeBottom) < 14;

      let chosen = null;
      const steps = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5];
      for (const s of steps) {
        const cx = horiz ? rawX + s * 190 : rawX;
        const cy = horiz ? rawY : rawY + s * 48;
        if (ptrFree(cx, cy)) {
          chosen = { x: cx, y: cy };
          break;
        }
      }
      if (!chosen) {
        // Overflow gracefully onto nearest vertical side edge if horizontal edge is full
        const sideX = rawX < areaCenterX ? safeLeft : safeRight;
        for (const s of [0, -1, 1, -2, 2, -3, 3, -4, 4]) {
          const cy = Math.max(safeTop + 26, Math.min(safeBottom - 26, rawY + s * 48));
          if (ptrFree(sideX, cy)) {
            chosen = { x: sideX, y: cy };
            break;
          }
        }
      }

      if (!chosen) {
        if (entry.lastDisplay !== "none") {
          button.style.display = "none";
          entry.lastDisplay = "none";
        }
        return;
      }
      if (entry.lastDisplay !== "") {
        button.style.display = "";
        entry.lastDisplay = "";
      }
      placedRemotes.push(chosen);
      remoteBoxes.push({ left: chosen.x - 90, right: chosen.x + 90, top: chosen.y - 22, bottom: chosen.y + 22 });
      const transform = `translate3d(${chosen.x.toFixed(2)}px, ${chosen.y.toFixed(2)}px, 0) translate(-50%, -50%)`;
      if (transform !== entry.lastTransform) {
        button.style.transform = transform;
        entry.lastTransform = transform;
      }
    });

    // 5. Accessible Star Targets + Exact Measured Semantic Typography & Full All-Object Collision Grid
    syncNodes(snapshot);
    const instrumentBoxes = dynamicStatus.activeInstrument?.cardinalBoxes || [];
    const labelsSettling = labelNodes(snapshot, [...regionBoxes, ...remoteBoxes, ...instrumentBoxes], dynamicStatus.activeInstrument);

    // 6. Spatial Hover Whisper
    updateWhisper(snapshot);

    return {
      animating: dynamicStatus.animating || glStatus.animating,
      hasEdgeFade: Boolean(dynamicStatus.hasEdgeFade),
      labelsSettling,
      pointerSettling: Boolean(glStatus.pointerSettling),
    };
  }

  function redrawDynamic(now, options = {}) {
    if (!lastSnapshot) return { animating: false, pointerSettling: false };
    const isReduced = reducedMotion();
    const glStatus = cosmosWebGL.renderAmbient(now, { reducedMotion: isReduced, pointer: pointerPos });
    const dynamicStatus = dynamicLayer.render(lastSnapshot, {
      ...lastDrawOptions,
      ...options,
      now,
      reducedMotion: isReduced,
      accents,
      pointer: pointerPos,
      graph,
      workIndexById,
      leaderLines: lastLeaderLines,
    });
    return {
      animating: dynamicStatus.animating || glStatus.animating,
      pointerSettling: Boolean(glStatus.pointerSettling),
    };
  }

  function drawAmbient(now) {
    return cosmosWebGL.renderAmbient(now, {
      reducedMotion: reducedMotion(),
      pointer: pointerPos,
    });
  }

  function isNearLevel0Star(point) {
    if (!point || !lastSnapshot || lastSnapshot.level !== 0) return false;
    const nodes = lastSnapshot.nodes;
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (node.kind !== "person" || node.selected || node.hovered) continue;
      const dx = point.x - node.screen.x;
      const dy = point.y - node.screen.y;
      if (dx * dx + dy * dy < 4900) return true;
    }
    return false;
  }

  function scheduleWarmup(canRun) {
    let planetCursor = 0;
    let labelCursor = 0;
    const step = deadline => {
      if (planetCursor >= warmupQueue.length && labelCursor >= labelWarmupQueue.length) return;
      if (canRun()) {
        const start = performance.now();
        while (performance.now() - start < 2.2) {
          if (deadline && deadline.timeRemaining() < 2) break;
          if (labelCursor < labelWarmupQueue.length) {
            const node = labelWarmupQueue[labelCursor++].node;
            displayLabel(node, 0);
            if (node.kind === "work") displayLabel(node, 2);
            continue;
          }
          if (planetCursor < warmupQueue.length) {
            const item = warmupQueue[planetCursor++];
            if (!hasPlanetSurfaceCanvas(item.work.id)) {
              const identity = getWorkIdentity(item.work, item.person, item.index);
              getPlanetSurfaceCanvas(item.work.id, identity);
            }
            continue;
          }
          break;
        }
      }
      if (planetCursor < warmupQueue.length || labelCursor < labelWarmupQueue.length) {
        if (window.requestIdleCallback) window.requestIdleCallback(step, { timeout: 2500 });
        else setTimeout(() => step(null), 50);
      }
    };
    if (window.requestIdleCallback) window.requestIdleCallback(step, { timeout: 2500 });
    else setTimeout(() => step(null), 120);
  }

  return { draw, redrawDynamic, drawAmbient, isNearLevel0Star, scheduleWarmup };
}
