// Deterministic Procedural Celestial Identity System — Celestia Codex
// Unified "Light · Meridian · Chiaroscuro" museum grammar:
// Real blackbody starlight + restrained nocturnal-mineral chiaroscuro globes + antique copperplate engraving.
// Zero cartoon colors, zero plastic icons, reproducible from stable IDs.

const TAU = Math.PI * 2;
const PLANET_SPRITE_LIMIT = 260;
const PLANET_CANVAS_SIZE = 196;
const PLANET_DISC_RADIUS = 96;
export const PLANET_SPRITE_DRAW_SCALE = PLANET_CANVAS_SIZE / (PLANET_DISC_RADIUS * 2);

export function stableHash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// 7 Authentic Blackbody Stellar Temperatures (Subtle Planckian Starlight — Never Neon)
const STAR_SPECTRA = [
  { id: "candlelight-gold", rgb: [0.98, 0.87, 0.66], hex: "#f5dfb0", corona: "rgba(246, 222, 168, 0.30)" },
  { id: "starlight-ivory", rgb: [0.97, 0.95, 0.90], hex: "#f6f0e4", corona: "rgba(244, 238, 224, 0.28)" },
  { id: "pale-rose-amber", rgb: [0.94, 0.76, 0.66], hex: "#e8bea8", corona: "rgba(234, 186, 162, 0.30)" },
  { id: "celadon-white", rgb: [0.78, 0.90, 0.88], hex: "#c2e0dc", corona: "rgba(186, 220, 214, 0.28)" },
  { id: "sirius-silver", rgb: [0.76, 0.88, 0.98], hex: "#bedaf6", corona: "rgba(184, 214, 244, 0.30)" },
  { id: "moonlit-lilac", rgb: [0.84, 0.80, 0.95], hex: "#d4caf0", corona: "rgba(206, 198, 238, 0.30)" },
  { id: "champagne-ochre", rgb: [0.95, 0.82, 0.65], hex: "#edd0a6", corona: "rgba(238, 206, 160, 0.30)" },
];

const ERA_SPECTRUM_BIAS = {
  ancient: [0, 6, 1],
  medieval: [2, 6, 0],
  renaissance: [3, 0, 1],
  modern: [4, 1, 0],
  nineteenth: [5, 4, 2],
  twentieth: [5, 2, 3],
};

// 4 Antique Instrument Metal Patinas
const METAL_PATINAS = [
  {
    id: "florentine-brass",
    bright: [246, 224, 174],
    mid: [208, 176, 118],
    deep: [146, 118, 72],
    accent: [164, 198, 212],
  },
  {
    id: "rose-bronze",
    bright: [242, 212, 184],
    mid: [204, 160, 128],
    deep: [144, 104, 78],
    accent: [216, 192, 144],
  },
  {
    id: "silvered-pewter",
    bright: [236, 240, 248],
    mid: [184, 194, 210],
    deep: [122, 134, 154],
    accent: [224, 198, 148],
  },
  {
    id: "verdigris-gold",
    bright: [236, 226, 184],
    mid: [184, 188, 154],
    deep: [120, 142, 128],
    accent: [162, 204, 190],
  },
];

// 8 Restrained Nocturnal-Mineral & Copperplate Celestial Globe Archetypes
// Every archetype lives in one museum-harmonized low-saturation mineral gamut (zero plastic candy hues)
const PLANET_ARCHETYPES = [
  {
    id: "lunar-ivory",
    label: "月白象牙天球",
    lit: ["#ebe3d4", "#b8ae9c", "#4d4946", "#0b0e16"],
    maria: "rgba(38, 36, 42, 0.20)",
    highlight: "rgba(255, 250, 240, 0.16)",
    rimRgb: [242, 232, 210],
    aura: [0.86, 0.80, 0.68],
    engrave: "meridian-fine",
    ringStyle: "gossamer-twin",
  },
  {
    id: "prussian-atlas",
    label: "普鲁士经纬球",
    lit: ["#c8dae6", "#64829c", "#203248", "#070c16"],
    maria: "rgba(18, 34, 56, 0.24)",
    highlight: "rgba(218, 234, 248, 0.16)",
    rimRgb: [192, 216, 236],
    aura: [0.58, 0.72, 0.88],
    engrave: "ecliptic-lattice",
    ringStyle: "none",
  },
  {
    id: "obsidian-brass",
    label: "玄曜金丝天球",
    lit: ["#9ea4b0", "#4b515e", "#1b202b", "#060911"],
    maria: "rgba(10, 14, 22, 0.30)",
    highlight: "rgba(236, 208, 148, 0.42)",
    rimRgb: [234, 206, 150],
    aura: [0.82, 0.70, 0.48],
    engrave: "gold-filaments",
    ringStyle: "armillary-hoop",
  },
  {
    id: "pewter-lunar",
    label: "古锡月海天球",
    lit: ["#e4e4e2", "#9c9ea4", "#444854", "#0a0d16"],
    maria: "rgba(42, 46, 58, 0.22)",
    highlight: "rgba(246, 248, 252, 0.16)",
    rimRgb: [226, 230, 240],
    aura: [0.76, 0.80, 0.86],
    engrave: "stipple-lunar",
    ringStyle: "none",
  },
  {
    id: "celadon-slate",
    label: "青瓷烟岚天球",
    lit: ["#d6e6e2", "#749894", "#284048", "#070f16"],
    maria: "rgba(22, 46, 54, 0.22)",
    highlight: "rgba(224, 244, 240, 0.15)",
    rimRgb: [196, 228, 222],
    aura: [0.58, 0.80, 0.78],
    engrave: "mist-strata",
    ringStyle: "steep-gossamer",
  },
  {
    id: "antique-ochre",
    label: "古铜羊皮天球",
    lit: ["#e8d8be", "#a88864", "#48362a", "#0d0b10"],
    maria: "rgba(56, 36, 26, 0.22)",
    highlight: "rgba(250, 236, 208, 0.16)",
    rimRgb: [236, 212, 174],
    aura: [0.86, 0.74, 0.56],
    engrave: "mist-strata",
    ringStyle: "gossamer-single",
  },
  {
    id: "twilight-amethyst",
    label: "烟紫石青天球",
    lit: ["#dcd6ea", "#82789e", "#322e4a", "#090916"],
    maria: "rgba(32, 26, 54, 0.24)",
    highlight: "rgba(232, 224, 250, 0.16)",
    rimRgb: [212, 204, 238],
    aura: [0.72, 0.66, 0.88],
    engrave: "meridian-fine",
    ringStyle: "crossed-armillary",
  },
  {
    id: "roman-bronze",
    label: "赭铜星蚀天球",
    lit: ["#e4cbb8", "#9c6e58", "#442c28", "#0e0a0e"],
    maria: "rgba(54, 28, 24, 0.22)",
    highlight: "rgba(246, 222, 202, 0.15)",
    rimRgb: [232, 196, 172],
    aura: [0.84, 0.64, 0.52],
    engrave: "stipple-lunar",
    ringStyle: "dust-veil",
  },
];

const personIdentityCache = new Map();
const workIdentityCache = new Map();
const planetTextureCache = new Map();
const planetPhaseCache = new Map();
const haloSpriteCache = new Map();
const volumeMoonCache = new Map();
const rgbaCache = new Map();

export function getPersonIdentity(person, system) {
  let cached = personIdentityCache.get(person.id);
  if (cached) return cached;

  const h = stableHash(person.id);
  const rng = makeRng(h);

  const eraChoices = ERA_SPECTRUM_BIAS[person.era] || [0, 1, 4];
  const specIdx = rng() < 0.72
    ? eraChoices[Math.floor(rng() * eraChoices.length)]
    : Math.floor(rng() * STAR_SPECTRA.length);
  const spectrum = STAR_SPECTRA[specIdx];

  // Optical diffraction archetype: 0.0 (4-ray), 0.25 (8-ray), 0.5 (6-ray), 0.75 (Airy double-ring)
  const spikeKinds = [0.0, 0.25, 0.5, 0.75];
  const starKind = spikeKinds[h % 4];

  const eraPatinaMap = {
    ancient: [0, 1],
    medieval: [1, 0],
    renaissance: [3, 0],
    modern: [0, 2],
    nineteenth: [2, 1],
    twentieth: [2, 3],
  };
  const patinaChoices = eraPatinaMap[person.era] || [0, 2];
  const patina = METAL_PATINAS[patinaChoices[(h >>> 4) % patinaChoices.length]];

  const dialStyles = ["roman-classic", "degree-vernier", "equatorial-armillary", "octagonal-compass", "chronometer-eccentric"];
  const dialStyle = dialStyles[(h >>> 8) % dialStyles.length];

  const ornamentByEra = {
    ancient: "ptolemaic-chords",
    medieval: "octagram-rose",
    renaissance: "vitruvian-arcs",
    modern: "kepler-ellipse",
    nineteenth: "meridian-grid",
    twentieth: "vernier-crosshair",
  };

  cached = {
    hash: h,
    spectrum,
    starKind,
    patina,
    dialStyle,
    ornament: ornamentByEra[person.era] || "kepler-ellipse",
    tickCount: dialStyle === "degree-vernier" ? 96 : dialStyle === "chronometer-eccentric" ? 60 : 72,
    eccentricity: 0.64 + rng() * 0.14,
    reteTilt: (rng() - 0.5) * 0.9,
    coronaRays: 8 + (h % 5) * 2,
    workCount: system?.works?.length ?? 0,
  };
  personIdentityCache.set(person.id, cached);
  return cached;
}

export function getWorkIdentity(work, person, workIndex = 0) {
  let cached = workIdentityCache.get(work.id);
  if (cached) return cached;

  const h = stableHash(work.id);
  const personHash = stableHash(person?.id || "atlas");
  const rng = makeRng(h ^ Math.imul(personHash, 2654435761));

  // Spread archetypes cleanly across sibling works of the same author
  const archetypeIdx = ((personHash % PLANET_ARCHETYPES.length) + workIndex * 3 + (h % 2)) % PLANET_ARCHETYPES.length;
  const archetype = PLANET_ARCHETYPES[archetypeIdx];

  let ringStyle = archetype.ringStyle;
  if (work.maturity === "catalog") {
    ringStyle = "none";
  } else if (work.maturity === "guided" && (ringStyle === "gossamer-twin" || ringStyle === "crossed-armillary")) {
    ringStyle = rng() < 0.45 ? "dust-veil" : "none";
  } else if (work.maturity === "deep" && ringStyle === "none" && rng() < 0.35) {
    ringStyle = "armillary-hoop";
  }

  cached = {
    hash: h,
    archetype,
    ringStyle,
    tilt: ringStyle === "steep-gossamer"
      ? (rng() < 0.5 ? 1.12 : -1.12) + (rng() - 0.5) * 0.22
      : -0.34 + (rng() - 0.5) * 0.42,
    axialAngle: (rng() - 0.5) * 0.52,
    meridianCount: 3 + (h % 3),
    seed: rng(),
    phaseOffset: rng() * TAU,
    workDialStyle: ["micrometer-roman", "degree-quadrant", "double-epicycle", "compass-bezel"][h % 4],
  };
  workIdentityCache.set(work.id, cached);
  return cached;
}

export function hasPlanetSurfaceCanvas(workId) {
  return planetTextureCache.has(workId);
}

// Lazily paint and cache a refined 192x192 (padded to 196x196 for crisp AA) nocturnal-mineral & copperplate globe texture (LRU bounded)
export function getPlanetSurfaceCanvas(workId, identity) {
  const existing = planetTextureCache.get(workId);
  if (existing) {
    planetTextureCache.delete(workId);
    planetTextureCache.set(workId, existing);
    return existing;
  }

  const size = PLANET_CANVAS_SIZE;
  const cx = size / 2;
  const cy = size / 2;
  const r = PLANET_DISC_RADIUS * 0.96;
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const ctx = off.getContext("2d");
  const rng = makeRng(identity.hash ^ 0x9e3779b9);
  const { archetype } = identity;

  // Deep space dark base disc so the 0.96..1.0 rim matches original without per-frame ctx.clip()
  ctx.fillStyle = "#050811";
  ctx.beginPath();
  ctx.arc(cx, cy, PLANET_DISC_RADIUS, 0, TAU);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.clip();

  // 1. Soft spherical mineral base wash (zero flat paint look)
  const baseGrad = ctx.createRadialGradient(cx - r * 0.14, cy - r * 0.14, r * 0.06, cx, cy, r * 1.06);
  baseGrad.addColorStop(0, archetype.lit[0]);
  baseGrad.addColorStop(0.45, archetype.lit[1]);
  baseGrad.addColorStop(0.84, archetype.lit[2]);
  baseGrad.addColorStop(1, archetype.lit[3]);
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(identity.axialAngle);

  // 2. Subtle organic lunar maria / misty strata (soft radial feathered clouds — never hard cartoon blobs or stripes!)
  if (archetype.engrave === "mist-strata") {
    for (let i = 0; i < 8; i++) {
      const y0 = -r * 0.85 + (i / 7) * r * 1.7;
      const g = ctx.createLinearGradient(0, y0 - r * 0.14, 0, y0 + r * 0.14);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(0.5, i % 2 === 0 ? archetype.highlight : archetype.maria);
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(-r, y0 - r * 0.14, r * 2, r * 0.28);
    }
  } else {
    for (let i = 0; i < 11; i++) {
      const bx = (rng() - 0.5) * r * 1.35;
      const by = (rng() - 0.5) * r * 1.35;
      const br = r * (0.20 + rng() * 0.36);
      const mg = ctx.createRadialGradient(bx, by, 0, bx, by, br);
      mg.addColorStop(0, i % 3 === 0 ? archetype.highlight : archetype.maria);
      mg.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, TAU);
      ctx.fill();
    }
  }

  // 3. Archetype-specific antique astronomical texture detail
  if (archetype.engrave === "gold-filaments") {
    ctx.strokeStyle = "rgba(242, 212, 148, 0.44)";
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    for (let v = 0; v < 5; v++) {
      let vx = (rng() - 0.5) * r * 1.2;
      let vy = (rng() - 0.5) * r * 1.2;
      ctx.moveTo(vx, vy);
      for (let seg = 0; seg < 4; seg++) {
        vx += (rng() - 0.48) * r * 0.42;
        vy += (rng() - 0.48) * r * 0.42;
        ctx.lineTo(vx, vy);
      }
    }
    ctx.stroke();
  } else if (archetype.engrave === "stipple-lunar") {
    const light = [];
    const dark = [];
    for (let d = 0; d < 160; d++) {
      const a = rng() * TAU;
      const dist = Math.sqrt(rng()) * r * 0.96;
      const px = Math.cos(a) * dist;
      const py = Math.sin(a) * dist;
      const pr = 0.5 + rng() * 1.1;
      (d % 3 === 0 ? light : dark).push(px, py, pr);
    }
    const drawDots = (list, style) => {
      ctx.fillStyle = style;
      ctx.beginPath();
      for (let i = 0; i < list.length; i += 3) {
        const px = list[i];
        const py = list[i + 1];
        const pr = list[i + 2];
        ctx.moveTo(px + pr, py);
        ctx.arc(px, py, pr, 0, TAU);
      }
      ctx.fill();
    };
    drawDots(dark, "rgba(12, 16, 26, 0.18)");
    drawDots(light, "rgba(255, 250, 240, 0.14)");
  }

  // 4. Antique Copperplate Curved Spherical Meridians & Equator (batched into one stroke)
  const meridianAlpha = archetype.engrave === "ecliptic-lattice" ? 0.28 : 0.18;
  ctx.strokeStyle = `rgba(${archetype.rimRgb[0]}, ${archetype.rimRgb[1]}, ${archetype.rimRgb[2]}, ${meridianAlpha})`;
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  const count = identity.meridianCount;
  for (let m = 0; m < count; m++) {
    const frac = (m + 0.5) / count;
    const rx = Math.max(4, r * Math.sin(frac * Math.PI * 0.86));
    ctx.moveTo(rx, 0);
    ctx.ellipse(0, 0, rx, r, 0, 0, TAU);
  }
  const lats = [-0.46, 0, 0.46];
  for (let i = 0; i < lats.length; i++) {
    const yLat = lats[i] * r;
    const chord = Math.sqrt(Math.max(1, r * r - yLat * yLat));
    ctx.moveTo(chord, yLat);
    ctx.ellipse(0, yLat, chord, chord * 0.18, 0, 0, TAU);
  }
  ctx.stroke();

  if (archetype.engrave === "ecliptic-lattice") {
    ctx.save();
    ctx.rotate(0.41);
    ctx.strokeStyle = "rgba(246, 220, 164, 0.26)";
    ctx.lineWidth = 0.95;
    ctx.beginPath();
    ctx.ellipse(0, 0, r, r * 0.28, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  // Subtle fine paper/mineral micro-grain across entire globe (batched into 2 fillStyle states)
  const grainLight = [];
  const grainDark = [];
  for (let g = 0; g < 90; g++) {
    const a = rng() * TAU;
    const dist = Math.sqrt(rng()) * r * 0.98;
    (g % 2 ? grainLight : grainDark).push(Math.cos(a) * dist, Math.sin(a) * dist);
  }
  ctx.fillStyle = "rgba(6, 10, 18, 0.12)";
  for (let i = 0; i < grainDark.length; i += 2) ctx.fillRect(grainDark[i], grainDark[i + 1], 1.1, 1.1);
  ctx.fillStyle = "rgba(255, 250, 240, 0.08)";
  for (let i = 0; i < grainLight.length; i += 2) ctx.fillRect(grainLight[i], grainLight[i + 1], 1.1, 1.1);

  ctx.restore();
  ctx.restore();

  planetTextureCache.set(workId, off);
  if (planetTextureCache.size > PLANET_SPRITE_LIMIT) {
    const oldest = planetTextureCache.keys().next().value;
    planetTextureCache.delete(oldest);
  }
  return off;
}

// Per-archetype pre-baked chiaroscuro phase shading + exact archetype.rimRgb Fresnel limb (lit from angle 0, rotated at draw time)
export function getPlanetPhaseCanvas(archetype) {
  const cached = planetPhaseCache.get(archetype.id);
  if (cached) return cached;

  const size = PLANET_CANVAS_SIZE;
  const cx = size / 2;
  const cy = size / 2;
  const radius = PLANET_DISC_RADIUS;
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const ctx = off.getContext("2d");

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, TAU);
  ctx.clip();

  const sunX = radius * 0.56;
  const shadowGrad = ctx.createRadialGradient(cx + sunX, cy, radius * 0.18, cx, cy, radius * 1.32);
  shadowGrad.addColorStop(0, "rgba(255, 250, 238, 0.16)");
  shadowGrad.addColorStop(0.42, "rgba(0, 0, 0, 0)");
  shadowGrad.addColorStop(0.72, "rgba(3, 5, 12, 0.72)");
  shadowGrad.addColorStop(1, "rgba(2, 4, 10, 0.94)");
  ctx.fillStyle = shadowGrad;
  ctx.fillRect(0, 0, size, size);

  const limbGrad = ctx.createRadialGradient(cx + sunX * 1.38, cy, radius * 0.04, cx + sunX * 0.5, cy, radius * 0.85);
  limbGrad.addColorStop(0, `rgba(${archetype.rimRgb[0]}, ${archetype.rimRgb[1]}, ${archetype.rimRgb[2]}, 0.42)`);
  limbGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = limbGrad;
  ctx.fillRect(0, 0, size, size);

  ctx.restore();
  planetPhaseCache.set(archetype.id, off);
  return off;
}

export function getHaloSprite(key, innerRgb, innerAlpha, midStop, midRgb, midAlpha) {
  const cached = haloSpriteCache.get(key);
  if (cached) return cached;
  const size = 96;
  const half = size / 2;
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const ctx = off.getContext("2d");
  const grad = ctx.createRadialGradient(half, half, 0.5, half, half, half);
  grad.addColorStop(0, rgba(innerRgb, innerAlpha));
  grad.addColorStop(midStop, rgba(midRgb, midAlpha));
  grad.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  haloSpriteCache.set(key, off);
  return off;
}

export function getVolumeMoonSprite(patina) {
  const cached = volumeMoonCache.get(patina.id);
  if (cached) return cached;
  const size = 64;
  const cx = size / 2;
  const cy = size / 2;
  const rad = 28;
  const off = document.createElement("canvas");
  off.width = size;
  off.height = size;
  const ctx = off.getContext("2d");
  const grad = ctx.createRadialGradient(cx + rad * 0.48, cy, 0.4, cx, cy, rad * 1.25);
  grad.addColorStop(0, "#fdf6e8");
  grad.addColorStop(0.40, rgba(patina.mid, 0.86));
  grad.addColorStop(0.76, "#161b2a");
  grad.addColorStop(1, "#050811");
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, rad, 0, TAU);
  ctx.fill();
  volumeMoonCache.set(patina.id, off);
  return off;
}

export const VOLUME_MOON_DRAW_SCALE = 64 / 56;

export function rgba(rgb, alpha) {
  const q = alpha <= 0 ? 0 : alpha >= 1 ? 1000 : Math.round(alpha * 1000);
  const key = ((rgb[0] * 256 + rgb[1]) * 256 + rgb[2]) * 1024 + q;
  let str = rgbaCache.get(key);
  if (str === undefined) {
    if (rgbaCache.size > 4096) rgbaCache.clear();
    str = `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${(q * 0.001).toFixed(3)})`;
    rgbaCache.set(key, str);
  }
  return str;
}
