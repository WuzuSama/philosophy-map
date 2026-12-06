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
  回应: { color: "#d8846a", dash: "4 5" },
  交往: { color: "#9ac6a8", dash: "1.5 5" },
  对读: { color: "#c5a9e6", dash: "2 6" },
  "theme-work": { color: "#d6b57c" },
  "theme-relation": { color: "#b6aed8", dash: "4 5" },
  "work-section": { color: "#e8d2a2", dash: "1.5 4" },
};

const SVG_NS = "http://www.w3.org/2000/svg";
const GLYPH_BASE = 40; // Fixed DOM box size; scaled purely on GPU via transform: scale() — zero layout reflow!
const svg = tag => document.createElementNS(SVG_NS, tag);
const dom = (tag, className) => Object.assign(document.createElement(tag), { className });
const setAttr = (element, attrs) => {
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
};

function placeGpu(element, x, y) {
  element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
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

function hexToRgb(hex) {
  const clean = (hex || "#95adc9").replace("#", "");
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, "$1$1") : clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/* ==========================================================================
   Hardware-Accelerated Canvas Layer:
   Deep-Space Nebula + 2.5D Parallax Stars + Region Clouds + Orbits + Baroque Astrolabe Reticle
   (Zero SVG feGaussianBlur, zero per-frame DOM orbit churn!)
   ========================================================================== */

function createCosmosCanvas(canvas, domains) {
  let baked = null;
  let stars = [];
  let bakedWidth = 0;
  let bakedHeight = 0;
  let reticleAlpha = 0;
  let reticleState = null;

  function seededRandom(initial) {
    let seed = initial >>> 0;
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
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

    // Painterly cosmic dust filaments (baked once per resize!)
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
        ctx.arc(0, 0, radius, 0, Math.PI * 2);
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
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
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
      ctx.arc(x, py, radius, 0, Math.PI * 2);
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
      ctx.arc(cx, cy, unit * ratio, 0, Math.PI * 2);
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

  function drawAstrolabeReticle(ctx, x, y, radius, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;

    // Outer brass degree ring
    ctx.strokeStyle = "rgba(214, 178, 111, 0.45)";
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Inner dashed ecliptic ring
    ctx.strokeStyle = "rgba(244, 216, 155, 0.25)";
    ctx.lineWidth = 0.65;
    ctx.setLineDash([3, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, radius * 0.88, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 72 engraved degree ticks
    const tickShort = Math.max(3, radius * 0.036);
    const tickLong = Math.max(6, radius * 0.072);
    for (let i = 0; i < 72; i++) {
      const a = (i * Math.PI * 2) / 72;
      const major = i % 6 === 0;
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const r2 = radius + (major ? tickLong : tickShort);
      ctx.strokeStyle = major ? "rgba(244, 216, 155, 0.72)" : "rgba(214, 178, 111, 0.44)";
      ctx.lineWidth = major ? 1 : 0.7;
      ctx.beginPath();
      ctx.moveTo(cos * radius, sin * radius);
      ctx.lineTo(cos * r2, sin * r2);
      ctx.stroke();
    }

    // Classical cardinal Roman numerals when ring is large enough
    if (radius >= 52) {
      const nDist = radius + tickLong + 11;
      ctx.fillStyle = "rgba(236, 206, 148, 0.68)";
      ctx.font = `500 ${Math.min(13, Math.max(9.5, radius * 0.07))}px "Noto Serif SC", Georgia, serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("XII", 0, -nDist);
      ctx.fillText("III", nDist, 0);
      ctx.fillText("VI", 0, nDist);
      ctx.fillText("IX", -nDist, 0);
    }

    ctx.restore();
  }

  function render(snapshot) {
    const { width, height } = snapshot.size;
    const pose = snapshot.pose || { x: 0, y: 0, zoom: 1 };
    const ratio = Math.min(devicePixelRatio || 1, 2);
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
      ctx.arc(sx, sy, star.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 3. Soft hardware-accelerated domain/tradition nebula glows (replaces slow SVG feGaussianBlur!)
    if (snapshot.regions.length) {
      for (const region of snapshot.regions) {
        const reveal = region.reveal ?? 1;
        if (reveal <= 0.01) continue;
        const tone = domains.get(region.id)?.tone ?? "#9bb2cc";
        const [r, g, b] = hexToRgb(tone);
        const alpha = (region.active ? 0.22 : region.kind === "domain" ? 0.14 : 0.07) * reveal;
        ctx.save();
        ctx.translate(region.center.x, region.center.y);
        ctx.scale(1, Math.max(0.45, Math.min(2.2, region.ry / Math.max(1, region.rx))));
        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, region.rx);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(4)})`);
        grad.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, ${(alpha * 0.42).toFixed(4)})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(0, 0, region.rx, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Precision Hairline Orbits drawn directly on Canvas (zero SVG DOM elements!)
    if (snapshot.orbits.length) {
      const minThemeRadiusByOwner = new Map();
      for (const orbit of snapshot.orbits) {
        if (orbit.depth === 1) {
          const prev = minThemeRadiusByOwner.get(orbit.nodeId);
          if (prev === undefined || orbit.radius < prev) minThemeRadiusByOwner.set(orbit.nodeId, orbit.radius);
        }
      }
      for (const orbit of snapshot.orbits) {
        const reveal = orbit.reveal ?? 1;
        const screenR = orbit.radius * snapshot.scale;
        if (reveal <= 0.01 || screenR < 2) continue;
        ctx.save();
        if (orbit.depth === 1) {
          const isInner = Math.abs(orbit.radius - minThemeRadiusByOwner.get(orbit.nodeId)) < 0.01;
          ctx.strokeStyle = isInner
            ? `rgba(214, 178, 111, ${(0.24 * reveal).toFixed(3)})`
            : `rgba(138, 194, 207, ${(0.20 * reveal).toFixed(3)})`;
          ctx.lineWidth = isInner ? 0.8 : 0.75;
          if (isInner) ctx.setLineDash([2, 5]);
        } else {
          ctx.strokeStyle = `rgba(244, 216, 155, ${(0.25 * reveal).toFixed(3)})`;
          ctx.lineWidth = 0.7;
          ctx.setLineDash([1.5, 4]);
        }
        ctx.beginPath();
        ctx.arc(orbit.screen.x, orbit.screen.y, screenR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Baroque Astrolabe Focus Reticle around active/hovered philosopher system
    const activeNode = snapshot.nodes.find(node => node.selected)
      || snapshot.nodes.find(node => node.highlighted && node.kind === "person")
      || snapshot.nodes.find(node => node.highlighted);
    const personNode = activeNode ? snapshot.nodes.find(node => node.id === activeNode.personId) : null;

    if (personNode) {
      const sysOrbits = snapshot.orbits.filter(orbit => orbit.nodeId === personNode.id && orbit.depth === 1);
      const maxOrbit = sysOrbits.reduce((max, item) => Math.max(max, item.radius * snapshot.scale), 0);
      const radius = snapshot.sysAlpha > 0.25 && maxOrbit > 36 ? maxOrbit + 28 : 34;
      reticleState = { x: personNode.screen.x, y: personNode.screen.y, radius };
      reticleAlpha = 1;
    } else {
      reticleAlpha = 0;
    }
    if (reticleAlpha > 0.01 && reticleState) {
      drawAstrolabeReticle(ctx, reticleState.x, reticleState.y, reticleState.radius, reticleAlpha);
    }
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

  // Enlarged, clearly legible Volume & Chapter Satellites (Level 2)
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

export function createRenderer({ graph, viewport, sky, onNode, onEdge, onRegion, onHover, onBackground }) {
  const domains = new Map(graph.data.layouts.structure.domains.map(domain => [domain.id, domain]));
  const cosmosCanvas = createCosmosCanvas(sky, domains);

  const art = setAttr(svg("svg"), { class: "chart-art" });
  const wires = svg("g");
  art.append(wires);

  const zones = dom("div", "chart-zones");
  const stars = dom("div", "chart-stars");
  const beyond = dom("div", "chart-beyond");
  const time = dom("div", "chart-time");
  time.setAttribute("aria-hidden", "true");
  viewport.append(art, zones, stars, beyond, time);

  viewport.addEventListener("click", event => {
    if (!event.target.closest("button, .edge-group")) onBackground();
  });

  const nodeElements = new Map();
  const edgeElements = new Map();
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
    if (node.kind === "work") return `《${node.label}》`;
    if (node.depth === 2) {
      const raw = (node.record.name || node.label || "").trim();
      const workTitle = graph.nodes.get(node.workId)?.label;
      if (workTitle) {
        const stripped = raw.replace(new RegExp(`^《${workTitle.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}》\\s*[·：:\\-]?\\s*`, "u"), "");
        if (stripped) return stripped;
      }
      return raw;
    }
    return node.label;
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
    // Generous, crisp volume & chapter satellites
    return 24;
  }

  function makeNode(node) {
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
    caption.textContent = displayLabel(node);
    label.append(caption);

    button.append(visual, label);
    button.addEventListener("click", () => onNode(node.id));
    button.addEventListener("pointerenter", () => onHover(node.id));
    button.addEventListener("pointerleave", () => onHover(null));
    stars.append(button);
    return button;
  }

  function makeEdge({ edge }) {
    const group = setAttr(svg("g"), { class: "edge-group" });
    group.dataset.edgeId = edge.id;
    const style = lineStyles[edge.kind === "history" ? edge.type : edge.kind] ?? lineStyles.承接;

    const path = setAttr(svg("path"), { class: "connection", stroke: style.color });
    if (style.dash) path.setAttribute("stroke-dasharray", style.dash);
    const arrow = setAttr(svg("path"), { class: "connection-arrow", stroke: style.color });

    group.append(path, arrow);

    if (edge.kind !== "work-section") {
      const hit = setAttr(svg("path"), { class: "connection-hit" });
      group.append(hit);
      group.setAttribute("role", "button");
      group.setAttribute("tabindex", "0");
      const { from, to } = graph.resolveEdgeEndpoints(edge, edge.kind === "history" ? 2 : 1);
      const title = svg("title");
      title.textContent = edge.title ?? edge.label ?? [graph.nodes.get(from).label, edge.type ?? "关联", graph.nodes.get(to).label].join(" · ");
      group.append(title);
      group.setAttribute("aria-label", title.textContent);
      hit.addEventListener("click", event => {
        event.stopPropagation();
        onEdge(edge.id);
      });
      group.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onEdge(edge.id);
      });
      hit.addEventListener("pointerenter", () => onHover(edge.id));
      hit.addEventListener("pointerleave", () => onHover(null));
    }

    wires.append(group);
    return group;
  }

  function updateEdge(group, item) {
    const { a, b, edge } = item;
    group.dataset.strength = item.selected || item.highlighted ? "focus" : edge.kind === "history" ? "all" : "local";
    group.dataset.from = item.from;
    group.dataset.to = item.to;

    const curve = edge.kind === "history" ? 0.11 : edge.kind === "theme-work" ? 0.06 : 0.04;
    const c = { x: (a.x + b.x) / 2 - (b.y - a.y) * curve, y: (a.y + b.y) / 2 + (b.x - a.x) * curve };
    const d = `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${c.x.toFixed(1)} ${c.y.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
    group.style.opacity = (item.reveal ?? 1).toFixed(3);
    group.children[0].setAttribute("d", d);
    if (edge.kind === "work-section") return;

    const angle = Math.atan2(b.y - c.y, b.x - c.x);
    const directed = edge.kind === "history" && edge.type !== "对读" && edge.type !== "交往";
    const showArrow = directed && item.end === 1 && (item.highlighted || Math.hypot(b.x - a.x, b.y - a.y) > 36);
    const tip = { x: b.x - 10 * Math.cos(angle), y: b.y - 10 * Math.sin(angle) };
    const wing = offset => `${(tip.x - 5.5 * Math.cos(angle + offset)).toFixed(1)} ${(tip.y - 5.5 * Math.sin(angle + offset)).toFixed(1)}`;
    group.children[1].setAttribute("d", showArrow ? `M ${wing(0.52)} L ${tip.x.toFixed(1)} ${tip.y.toFixed(1)} L ${wing(-0.52)}` : "");
    group.children[2].setAttribute("d", d);
  }

  function labelNodes(snapshot, preOccupied) {
    const occupied = [...preOccupied];
    const labelBounds = {
      left: snapshot.area.left,
      right: snapshot.area.right,
      top: snapshot.area.top,
      bottom: snapshot.level === 0 ? Math.min(snapshot.area.bottom, snapshot.size.height - 96) : snapshot.area.bottom,
    };
    const priority = node => (node.selected ? 24 : 0) + (node.highlighted ? 12 : 0)
      + (node.kind === "person" ? (node.landmark ? 9 : 4) : node.depth === snapshot.level ? 6 : 2);
    const ordered = [...snapshot.nodes].sort((a, b) => priority(b) - priority(a));

    const overlaps = box => occupied.some(other =>
      other.left < box.right + 5 && other.right + 5 > box.left &&
      other.top < box.bottom + 4 && other.bottom + 4 > box.top);

    for (const node of ordered) {
      const button = nodeElements.get(node.id);
      if ((node.reveal ?? 1) < 0.48 && !node.selected) {
        button.classList.remove("has-label");
        continue;
      }
      const text = displayLabel(node);
      const width = Math.min(185, Math.max(30, Array.from(text).length * 12.6));
      const height = 18;
      const { x, y } = node.screen;
      const offset = Math.round(computeGlyphDiameter(node, snapshot) * 0.56) + 7;

      const candidates = [
        [0, offset],
        [0, -(offset + height)],
        [width / 2 + offset, -height / 2],
        [-(width / 2 + offset), -height / 2],
      ];

      let placed = null;
      for (const [lx, ly] of candidates) {
        const box = {
          left: x + lx - width / 2,
          right: x + lx + width / 2,
          top: y + ly,
          bottom: y + ly + height,
        };
        if (inside({ x: box.left, y: box.top }, labelBounds)
          && inside({ x: box.right, y: box.bottom }, labelBounds)
          && !overlaps(box)) {
          placed = { lx, ly, box };
          break;
        }
      }

      if (placed) {
        button.classList.add("has-label");
        button.style.setProperty("--lx", placed.lx.toFixed(1) + "px");
        button.style.setProperty("--ly", placed.ly.toFixed(1) + "px");
        occupied.push(placed.box);
      } else {
        button.classList.remove("has-label");
        button.style.setProperty("--lx", "0px");
        button.style.setProperty("--ly", offset + "px");
      }
    }
  }

  function draw(snapshot) {
    // 1. Single fast canvas pass: sky, parallax stars, domain clouds, orbits & astrolabe reticle
    cosmosCanvas.render(snapshot);

    // 2. Edges & Historical Hyperlanes
    sync(edgeElements, snapshot.edges, item => item.edge.id, makeEdge, updateEdge);

    // 3. Region / Domain Celestial Inscriptions
    const labelTraditions = snapshot.size.width < 840 ? compactTraditions : overviewTraditions;
    const shownRegions = snapshot.regions.filter(region => inside(region.center, snapshot.area, -28)
      && (region.kind === "domain" || region.active || labelTraditions.has(region.id)));
    const spreadLabels = [];
    for (const region of shownRegions) {
      const previous = spreadLabels.find(entry => Math.abs(entry.center.x - region.center.x) < 105
        && Math.abs(entry.center.y - region.center.y) < 30);
      if (!previous || region.kind === "domain" || region.active) spreadLabels.push(region);
    }

    const regionBoxes = [];
    sync(zoneElements, spreadLabels, region => region.id, region => {
      const button = dom("button", "zone-label" + (region.kind === "domain" ? " zone-domain" : ""));
      button.type = "button";
      button.textContent = region.label;
      button.addEventListener("click", () => onRegion(region.kind, region.id));
      zones.append(button);
      return button;
    }, (button, region) => {
      button.style.setProperty("--tone", domains.get(region.id)?.tone ?? "#d6b26f");
      button.style.opacity = (region.reveal ?? 1).toFixed(3);
      const y = Math.max(snapshot.area.top + 14, region.center.y - (region.kind === "domain" ? 36 : 28));
      placeGpu(button, region.center.x, y);
      button.setAttribute("aria-pressed", String(region.active));
      const w = Array.from(region.label).length * 13 + 12;
      regionBoxes.push({ left: region.center.x - w / 2, right: region.center.x + w / 2, top: y - 10, bottom: y + 10 });
    });

    // 4. Remote Off-Screen Relation Beacons
    const placedRemotes = [];
    const remoteBoxes = [];
    sync(remoteElements, snapshot.remotes, item => item.node.id, ({ node }) => {
      const button = dom("button", "beyond-node");
      button.type = "button";
      button.textContent = displayLabel(node);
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
      const w = Math.min(180, Array.from(displayLabel(item.node)).length * 12 + 34);
      remoteBoxes.push({ left: x - w / 2, right: x + w / 2, top: y - 14, bottom: y + 14 });
      placeGpu(button, x, y);
    });

    // 5. Pure Celestial Nodes — Zero width/height reflows! Pure GPU transform + scale!
    sync(nodeElements, snapshot.nodes, node => node.id, makeNode, (button, node) => {
      placeGpu(button, node.screen.x, node.screen.y);
      const reveal = node.reveal ?? 1;
      button.style.opacity = reveal.toFixed(3);
      button.style.pointerEvents = reveal > 0.35 ? "auto" : "none";
      button.classList.toggle("is-picked", node.selected);
      button.classList.toggle("is-link-endpoint", node.highlighted);
      button.classList.toggle("star-landmark", node.landmark && node.kind === "person");
      const diameter = computeGlyphDiameter(node, snapshot) * (0.65 + 0.35 * reveal);
      const scale = Math.max(0.28, diameter / GLYPH_BASE);
      button.firstElementChild.style.transform = `scale(${scale.toFixed(3)})`;
    });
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
  }

  return { draw };
}
