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
  "theme-work": { color: "#d6b57c" },
  "theme-relation": { color: "#b6aed8", dash: "4 5" },
  "work-section": { color: "#e8d2a2", dash: "1.5 4" },
};

const SVG_NS = "http://www.w3.org/2000/svg";
const svg = tag => document.createElementNS(SVG_NS, tag);
const dom = (tag, className) => Object.assign(document.createElement(tag), { className });
const setAttr = (element, attrs) => {
  for (const [key, value] of Object.entries(attrs)) element.setAttribute(key, String(value));
  return element;
};

function position(element, point) {
  element.style.setProperty("--x", point.x.toFixed(2) + "px");
  element.style.setProperty("--y", point.y.toFixed(2) + "px");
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

/* ==========================================================================
   Offscreen Baked Deep-Space Nebula & 2.5D Parallax Starfield
   ========================================================================== */

function createSkyLayer(canvas) {
  let baked = null;
  let stars = [];
  let bakedWidth = 0;
  let bakedHeight = 0;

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

    // Base deep Prussian night gradient
    const base = ctx.createRadialGradient(bw * 0.48, bh * 0.45, 40, bw * 0.5, bh * 0.5, Math.max(bw, bh) * 0.65);
    base.addColorStop(0, "#0b192c");
    base.addColorStop(0.52, "#060e1c");
    base.addColorStop(1, "#030710");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, bw, bh);

    // Subtle painterly cosmic dust clouds along a sweeping diagonal galactic band
    const clouds = [
      { x: 0.22, y: 0.34, rx: 0.28, ry: 0.16, rot: -0.35, color: [198, 154, 86], alpha: 0.085 },
      { x: 0.36, y: 0.44, rx: 0.32, ry: 0.18, rot: -0.25, color: [88, 140, 168], alpha: 0.075 },
      { x: 0.55, y: 0.50, rx: 0.34, ry: 0.20, rot: -0.18, color: [188, 146, 82], alpha: 0.095 },
      { x: 0.72, y: 0.58, rx: 0.30, ry: 0.18, rot: -0.28, color: [110, 128, 178], alpha: 0.07 },
      { x: 0.80, y: 0.34, rx: 0.24, ry: 0.15, rot: 0.22, color: [76, 134, 148], alpha: 0.065 },
      { x: 0.18, y: 0.72, rx: 0.25, ry: 0.14, rot: 0.18, color: [128, 104, 156], alpha: 0.055 },
    ];

    // Layer multiple softly jittered wisps to form organic nebula filaments (never cartoon circles)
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

    // Subtle dark dust lanes to give authentic depth to the Milky Way band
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

    // Fine background dust stars (power-law magnitude distribution)
    const dustCount = Math.round(Math.min(1300, Math.max(460, (bw * bh) / 1750)));
    for (let index = 0; index < dustCount; index++) {
      const x = rand() * bw;
      const y = rand() * bh;
      // Gently bias ~35% of stars toward the diagonal galactic plane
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

    // Whisper-thin Baroque celestial meridian arcs etched into the deep background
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

    // Foreground parallax micro-stars (lighter drift layer for 2.5D depth)
    const nearRand = seededRandom(193847);
    const nearCount = Math.round(Math.min(180, Math.max(70, (width * height) / 11000)));
    stars = Array.from({ length: nearCount }, (_, i) => ({
      x: nearRand(),
      y: nearRand(),
      r: 0.65 + nearRand() * 0.85,
      a: 0.18 + nearRand() * 0.36,
      tint: i % 4 === 0 ? "#f4d89b" : i % 3 === 0 ? "#b8dcef" : "#edf2fa",
    }));
  }

  function render({ width, height }, pose = { x: 0, y: 0, zoom: 1 }) {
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

    // Subtle bounded parallax offset driven by camera pose
    const px = Math.max(-135, Math.min(135, -pose.x * 0.14));
    const py = Math.max(-135, Math.min(135, -pose.y * 0.14));
    const ox = (width - bakedWidth) / 2 + px;
    const oy = (height - bakedHeight) / 2 + py;
    ctx.drawImage(baked, ox, oy);

    // Second closer star layer for gentle 2.5D depth when panning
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
  }

  return { render };
}

/* ==========================================================================
   Engraved Baroque Celestial Node Glyphs (Pure Vector, Zero Rectangles)
   ========================================================================== */

function createGlyphSvg(node) {
  const icon = svg("svg");
  setAttr(icon, { class: "star-glyph", viewBox: "-20 -20 40 40", "aria-hidden": "true" });

  if (node.kind === "person") {
    if (node.landmark) {
      // Engraved 8-point Baroque Gilded Star
      icon.append(
        setAttr(svg("circle"), { cx: 0, cy: 0, r: 15, fill: "var(--tone)", "fill-opacity": "0.14" }),
        setAttr(svg("polygon"), {
          points: "0,-15 2.4,-4.2 10.5,-10.5 4.2,-2.4 15,0 4.2,2.4 10.5,10.5 2.4,4.2 0,15 -2.4,4.2 -10.5,10.5 -4.2,2.4 -15,0 -4.2,-2.4 -10.5,-10.5 -2.4,-4.2",
          fill: "var(--tone)",
          stroke: "#fff7e2",
          "stroke-opacity": "0.55",
          "stroke-width": "0.6",
        }),
        setAttr(svg("circle"), { cx: 0, cy: 0, r: 2.8, fill: "#fffaf0" }),
      );
    } else {
      // Refined 4-point classical starlet
      icon.append(
        setAttr(svg("circle"), { cx: 0, cy: 0, r: 11, fill: "var(--tone)", "fill-opacity": "0.14" }),
        setAttr(svg("polygon"), {
          points: "0,-11 2.2,-2.2 11,0 2.2,2.2 0,11 -2.2,2.2 -11,0 -2.2,-2.2",
          fill: "var(--tone)",
        }),
        setAttr(svg("circle"), { cx: 0, cy: 0, r: 3.1, fill: "#fff8ea" }),
      );
    }
    return icon;
  }

  if (node.kind === "theme") {
    // Double engraved astrolabe diamond (Core Philosophical Question Star)
    icon.append(
      setAttr(svg("polygon"), {
        points: "0,-13 13,0 0,13 -13,0",
        fill: "#0b1524",
        "fill-opacity": "0.86",
        stroke: "var(--tone)",
        "stroke-width": "1.35",
      }),
      setAttr(svg("polygon"), {
        points: "0,-8.5 8.5,0 0,8.5 -8.5,0",
        fill: "none",
        stroke: "#f6dfb0",
        "stroke-opacity": "0.55",
        "stroke-width": "0.8",
      }),
      setAttr(svg("circle"), { cx: 0, cy: 0, r: 2.8, fill: "#f9e8c3" }),
    );
    return icon;
  }

  if (node.kind === "work") {
    if (node.maturity === "deep") {
      // Engraved Ringed Saturn-like Work Planet (has real chapters/volumes)
      icon.append(
        setAttr(svg("ellipse"), {
          cx: 0, cy: 0, rx: 17.5, ry: 5.5,
          transform: "rotate(-22)",
          fill: "none", stroke: "#e6c381", "stroke-width": "1.25", "stroke-opacity": "0.78",
        }),
        setAttr(svg("circle"), {
          cx: 0, cy: 0, r: 9.2,
          fill: "#0c192a", stroke: "#e6c381", "stroke-width": "1.35",
        }),
        setAttr(svg("path"), {
          d: "M -4 -7.8 A 8.8 8.8 0 0 1 5.5 6.8 A 6.4 8.5 0 0 0 -4 -7.8 Z",
          fill: "#d9ba7f", "fill-opacity": "0.55",
        }),
        setAttr(svg("ellipse"), {
          cx: 0, cy: 0, rx: 17.5, ry: 5.5,
          transform: "rotate(-22)",
          fill: "none", stroke: "#f8e2b2", "stroke-width": "1.1",
          "stroke-dasharray": "28 36", "stroke-dashoffset": "-2",
        }),
      );
    } else if (node.maturity === "guided") {
      // Classical Engraved Lunar-Phase Medallion (guided description/notes)
      icon.append(
        setAttr(svg("circle"), {
          cx: 0, cy: 0, r: 9.5,
          fill: "#0b1726", stroke: "#9ac9d8", "stroke-width": "1.3",
        }),
        setAttr(svg("path"), {
          d: "M 0 -9 A 9 9 0 1 1 0 9 A 4.8 9 0 1 0 0 -9 Z",
          fill: "#d7c39a", "fill-opacity": "0.72",
        }),
      );
    } else {
      // Honest Minimal Celestial Body (catalog entry)
      icon.append(
        setAttr(svg("circle"), {
          cx: 0, cy: 0, r: 7.5,
          fill: "#091321", stroke: "#8aa8bc", "stroke-width": "1.2", "stroke-opacity": "0.85",
        }),
        setAttr(svg("circle"), { cx: 0, cy: 0, r: 2.2, fill: "#b8ccd9" }),
      );
    }
    return icon;
  }

  // Volume & Chapter Satellites (Level 2)
  if (node.kind === "volume") {
    icon.append(
      setAttr(svg("circle"), { cx: 0, cy: 0, r: 7.2, fill: "#0a1626", stroke: "#f0d396", "stroke-width": "1.2" }),
      setAttr(svg("circle"), { cx: 0, cy: 0, r: 2.6, fill: "#f6e2b4" }),
    );
  } else {
    icon.append(
      setAttr(svg("polygon"), {
        points: "0,-7.5 7.5,0 0,7.5 -7.5,0",
        fill: "#0b1829", stroke: "#9ed2e0", "stroke-width": "1.25",
      }),
      setAttr(svg("circle"), { cx: 0, cy: 0, r: 2.1, fill: "#e6f5fa" }),
    );
  }
  return icon;
}

/* ==========================================================================
   Baroque Astrolabe Focus Reticle (Floats Elegantly Around Active System)
   ========================================================================== */

function createAstrolabeReticle() {
  const group = setAttr(svg("g"), { class: "astrolabe-reticle", "aria-hidden": "true" });
  const outer = setAttr(svg("circle"), { class: "astrolabe-ring-outer", cx: 0, cy: 0, r: 100 });
  const inner = setAttr(svg("circle"), { class: "astrolabe-ring-inner", cx: 0, cy: 0, r: 88 });
  const ticks = svg("g");
  for (let i = 0; i < 72; i++) {
    const angle = (i * Math.PI * 2) / 72;
    const major = i % 6 === 0;
    const r1 = 100;
    const r2 = major ? 108 : 104;
    ticks.append(setAttr(svg("line"), {
      class: major ? "astrolabe-tick astrolabe-tick--major" : "astrolabe-tick",
      x1: (Math.cos(angle) * r1).toFixed(2),
      y1: (Math.sin(angle) * r1).toFixed(2),
      x2: (Math.cos(angle) * r2).toFixed(2),
      y2: (Math.sin(angle) * r2).toFixed(2),
    }));
  }
  const numerals = svg("g");
  const marks = [
    ["XII", 0, -114],
    ["III", 114, 0],
    ["VI", 0, 114],
    ["IX", -114, 0],
  ];
  for (const [text, x, y] of marks) {
    const label = setAttr(svg("text"), { class: "astrolabe-numeral", x, y });
    label.textContent = text;
    numerals.append(label);
  }
  group.append(outer, inner, ticks, numerals);
  return group;
}

/* ==========================================================================
   Main Renderer Factory
   ========================================================================== */

export function createRenderer({ graph, viewport, sky, onNode, onEdge, onRegion, onHover, onBackground }) {
  const skyLayer = createSkyLayer(sky);

  const art = setAttr(svg("svg"), { class: "chart-art" });
  const defs = svg("defs");

  // Soft Gaussian blur filter for genuine nebulous domain/tradition clouds
  const blurFilter = setAttr(svg("filter"), { id: "nebula-soft", x: "-30%", y: "-30%", width: "160%", height: "160%" });
  blurFilter.append(setAttr(svg("feGaussianBlur"), { stdDeviation: "24" }));
  defs.append(blurFilter);

  const clouds = svg("g");
  const tracks = svg("g");
  const reticleLayer = svg("g");
  const astrolabeReticle = createAstrolabeReticle();
  reticleLayer.append(astrolabeReticle);
  const wires = svg("g");
  art.append(defs, clouds, tracks, reticleLayer, wires);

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
  const trackElements = new Map();
  const cloudElements = new Map();
  const zoneElements = new Map();
  const timeElements = new Map();
  const remoteElements = new Map();

  const domains = new Map(graph.data.layouts.structure.domains.map(domain => [domain.id, domain]));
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

    const visual = dom("span", "star-visual");
    visual.append(createGlyphSvg(node));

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
    const showArrow = edge.kind === "history" && item.end === 1 && (item.highlighted || Math.hypot(b.x - a.x, b.y - a.y) > 36);
    const tip = { x: b.x - 9 * Math.cos(angle), y: b.y - 9 * Math.sin(angle) };
    const wing = offset => `${(tip.x - 5.5 * Math.cos(angle + offset)).toFixed(1)} ${(tip.y - 5.5 * Math.sin(angle + offset)).toFixed(1)}`;
    group.children[1].setAttribute("d", showArrow ? `M ${wing(0.52)} L ${tip.x.toFixed(1)} ${tip.y.toFixed(1)} L ${wing(-0.52)}` : "");
    group.children[2].setAttribute("d", d);
  }

  function computeGlyphDiameter(node, snapshot) {
    if (node.kind === "person") {
      if (snapshot.level >= 1) return node.landmark ? 30 : 24;
      return node.landmark ? 18 : 12;
    }
    if (node.kind === "theme") return snapshot.level === 2 ? 15 : 18;
    if (node.kind === "work") {
      const base = node.maturity === "deep" ? 24 : node.maturity === "guided" ? 18 : 14;
      return snapshot.level === 2 ? base * 1.18 : base;
    }
    return 12;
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
      const offset = Math.round(computeGlyphDiameter(node, snapshot) * 0.56) + 6;

      // 4-directional label placement: below, above, right, left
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

  function updateAstrolabeReticle(snapshot) {
    // Identify active philosopher system (hovered or selected)
    const activeNode = snapshot.nodes.find(node => node.selected)
      || snapshot.nodes.find(node => node.highlighted && node.kind === "person")
      || snapshot.nodes.find(node => node.highlighted);

    if (!activeNode) {
      astrolabeReticle.classList.remove("is-visible");
      return;
    }

    const personNode = snapshot.nodes.find(node => node.id === activeNode.personId);
    if (!personNode) {
      astrolabeReticle.classList.remove("is-visible");
      return;
    }

    const systemOrbits = snapshot.orbits.filter(orbit => orbit.nodeId === personNode.id && orbit.depth === 1);
    const maxOrbit = systemOrbits.reduce((max, item) => Math.max(max, item.radius * snapshot.scale), 0);
    const radius = snapshot.level >= 1 && maxOrbit > 36 ? maxOrbit + 26 : 34;
    const scaleFactor = radius / 100;

    astrolabeReticle.setAttribute(
      "transform",
      `translate(${personNode.screen.x.toFixed(1)}, ${personNode.screen.y.toFixed(1)}) scale(${scaleFactor.toFixed(3)})`,
    );
    astrolabeReticle.classList.add("is-visible");
  }

  function draw(snapshot) {
    skyLayer.render(snapshot.size, snapshot.pose);

    // 1. Nebulous region clouds (with soft blur filter)
    sync(cloudElements, snapshot.regions, region => region.id, region => {
      const polygon = setAttr(svg("polygon"), { class: "region-cloud", filter: "url(#nebula-soft)" });
      const tone = domains.get(region.id)?.tone ?? "#95adc9";
      polygon.setAttribute("fill", tone);
      polygon.setAttribute("fill-opacity", region.kind === "domain" ? "0.11" : "0.08");
      clouds.append(polygon);
      return polygon;
    }, (polygon, region) => {
      polygon.setAttribute("points", region.outline.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" "));
      polygon.classList.toggle("is-active", region.active);
      const baseAlpha = region.active ? 0.18 : region.kind === "domain" ? 0.10 : 0.075;
      polygon.setAttribute("fill-opacity", (baseAlpha * (region.reveal ?? 1)).toFixed(4));
    });

    // 2. Precision Hairline Orbits (distinct styling for theme inner ring, work outer ring, section ring)
    const orbitsByOwner = new Map();
    for (const orbit of snapshot.orbits) {
      if (orbit.depth === 1) {
        const list = orbitsByOwner.get(orbit.nodeId) || [];
        list.push(orbit.radius);
        orbitsByOwner.set(orbit.nodeId, list);
      }
    }

    sync(trackElements, snapshot.orbits, item => `${item.nodeId}:${item.depth}:${item.radius}`, item => {
      const orbit = svg("circle");
      tracks.append(orbit);
      return orbit;
    }, (orbit, item) => {
      let variant = "orbit-track--section";
      if (item.depth === 1) {
        const radii = orbitsByOwner.get(item.nodeId) || [item.radius];
        variant = radii.length > 1 && item.radius === Math.min(...radii) ? "orbit-track--theme" : "orbit-track--work";
      }
      orbit.setAttribute("class", "orbit-track " + variant);
      orbit.setAttribute("cx", item.screen.x.toFixed(1));
      orbit.setAttribute("cy", item.screen.y.toFixed(1));
      orbit.setAttribute("r", (item.radius * snapshot.scale).toFixed(1));
      orbit.style.opacity = (item.reveal ?? 1).toFixed(3);
    });

    // 3. Baroque Astrolabe Focus Reticle
    updateAstrolabeReticle(snapshot);

    // 4. Edges & Historical Hyperlanes
    sync(edgeElements, snapshot.edges, item => item.edge.id, makeEdge, updateEdge);

    // 5. Region / Domain Celestial Inscriptions (placed first so node labels avoid them!)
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
      position(button, { x: region.center.x, y });
      button.setAttribute("aria-pressed", String(region.active));
      const w = Array.from(region.label).length * 13 + 12;
      regionBoxes.push({ left: region.center.x - w / 2, right: region.center.x + w / 2, top: y - 10, bottom: y + 10 });
    });

    // 6. Remote Off-Screen Relation Beacons (placed with vertical de-collision so labels avoid them too)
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
      position(button, { x, y });
    });

    // 7. Pure Celestial Nodes (Zero Rectangles)
    sync(nodeElements, snapshot.nodes, node => node.id, makeNode, (button, node) => {
      position(button, node.screen);
      const reveal = node.reveal ?? 1;
      button.style.opacity = reveal.toFixed(3);
      button.style.pointerEvents = reveal > 0.35 ? "auto" : "none";
      button.classList.toggle("is-picked", node.selected);
      button.classList.toggle("is-link-endpoint", node.highlighted);
      button.classList.toggle("star-landmark", node.landmark && node.kind === "person");
      const diameter = computeGlyphDiameter(node, snapshot) * (0.62 + 0.38 * reveal);
      const glyph = button.querySelector(".star-glyph");
      glyph.style.width = diameter.toFixed(1) + "px";
      glyph.style.height = diameter.toFixed(1) + "px";
      const hitSize = Math.max(20, diameter + 10);
      button.style.width = hitSize.toFixed(1) + "px";
      button.style.height = hitSize.toFixed(1) + "px";
    });
    labelNodes(snapshot, [...regionBoxes, ...remoteBoxes]);

    // 8. Chronological Hairline Ticks (kept safely above bottom controls!)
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
    }, (mark, tick) => position(mark, { x: tick.x, y: timeY }));
  }

  return { draw };
}
