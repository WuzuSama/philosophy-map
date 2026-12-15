import { crc32 } from "node:zlib";
import sharp from "sharp";
import { createGraph } from "../src/engine/graph-model.js";
import { layoutStructure } from "../src/engine/layout-structure.js";

const segmentKey = (a, b) => (a < b ? a + ":" + b : b + ":" + a);

function indexSegments(bands) {
  const segments = new Map();
  for (const band of bands) {
    for (const { via } of band.paths) {
      for (let i = 1; i < via.length; i++) {
        const key = segmentKey(via[i - 1], via[i]);
        if (!segments.has(key)) segments.set(key, []);
        const ids = segments.get(key);
        if (!ids.includes(band.id)) ids.push(band.id);
      }
    }
  }
  return segments;
}

// Sculpt directional nebula rivers: luminous ionized clouds around core convergence hubs,
// slender gossamer tendrils along outer bridges, and sweeping plumes bleeding off screen.
function pathsFor(band, positions, segments, hubMass) {
  const core = new Set(band.coreIds);
  const visits = new Map();
  for (const { via } of band.paths) {
    for (const id of via) visits.set(id, (visits.get(id) ?? 0) + 1);
  }

  function knot(id, width) {
    const { x, y } = positions.get(id);
    let localMass = 0;
    for (const other of core) {
      const p = positions.get(other);
      localMass += Math.exp(-(square(x - p.x) + square(y - p.y)) / 21000);
    }
    const isCore = core.has(id);
    const convergence = hubMass.get(id) ?? 0;
    const density = 1 - Math.exp(-localMass * 0.52);
    // Dramatic contrast between dense luminous core hearts and slender delicate filaments
    const radius = width * (isCore ? 17 + 26 * density : 10.5 + 15 * density);
    const glow = Math.sqrt(width) * ((isCore ? 0.56 : 0.28) + 0.54 * density + 0.14 * Math.min(2, convergence));
    return [x, y, radius, glow];
  }

  function tail([x, y, r], [a, b], id) {
    const distance = Math.max(1, Math.hypot(x - a, y - b));
    // Longer gossamer wisps extending organically toward infinite space outside the core cluster
    const length = visits.get(id) > 1 ? 34 : 135 + 2.4 * r;
    const dx = (x - a) / distance;
    const dy = (y - b) / distance;
    // Slight celestial sweep curve on outer plumes so they flow rather than ending abruptly
    const curve = 0.16;
    return [
      x + (dx - dy * curve) * length,
      y + (dy + dx * curve) * length,
      r * 0.34,
      0,
    ];
  }

  return band.paths.map(({ via, width }) => {
    const points = via.map((id, i) => {
      const point = knot(id, width);
      if (!i || i === via.length - 1 || core.has(id) || visits.get(id) > 1) return point;
      const a = positions.get(via[i - 1]);
      const b = positions.get(via[i + 1]);
      const dx = (a.x + b.x) / 2 - point[0];
      const dy = (a.y + b.y) / 2 - point[1];
      const pull = Math.min(0.68, 0.74 * point[2] / Math.max(1, Math.hypot(dx, dy)));
      point[0] += pull * dx;
      point[1] += pull * dy;
      return point;
    });

    const curve = [tail(points[0], points[1], via[0])];
    for (const [i, point] of points.entries()) {
      const [x, y, r, g] = point;
      if (i > 0) {
        const [a, b, s, f] = points[i - 1];
        const length = Math.hypot(x - a, y - b);
        const ids = segments.get(segmentKey(via[i - 1], via[i]));
        if (ids.length > 1 || length > 165) {
          const side = via[i - 1] < via[i] ? 1 : -1;
          const bend = ids.length > 1
            ? side * (2 * ids.indexOf(band.id) / (ids.length - 1) - 1) * Math.min(0.18, 28 / length)
            : 0.11 * Math.sin(x * 0.02 + y * 0.02);
          // Pinched slender waist between distant hubs to carve generous dark negative space!
          const waist = length > 180 ? 0.24 : 0.38;
          curve.push([
            (x + a) / 2 + (y - b) * bend,
            (y + b) / 2 - (x - a) * bend,
            (r + s) * waist,
            (g + f) * (length > 180 ? 0.28 : 0.36),
          ]);
        }
      }
      curve.push(point);
    }
    curve.push(tail(points.at(-1), points.at(-2), via.at(-1)));
    return curve;
  });
}

let seed = 8393;
const rnd = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
const unit = t => Math.max(0, Math.min(1, t));
const smooth = t => t * t * (3 - 2 * t);
const square = x => x * x;
const mix = (a, b, t) => a + (b - a) * t;
const src = Float32Array.from({ length: 65536 }, () => rnd() * 2 - 1);

function noise(x, y) {
  const u = Math.floor(x);
  const v = Math.floor(y);
  const s = smooth(x - u);
  const t = smooth(y - v);
  const a = ((v & 255) << 8) + (u & 255);
  const b = (a + 256) & 65535;
  return mix(mix(src[a], src[(a + 1) & 65535], s), mix(src[b], src[(b + 1) & 65535], s), t);
}

function field(x, y, r, n, decay) {
  let out = 0;
  let g = 1;
  x /= r;
  y /= r;
  for (let i = 0; i < n; i++) {
    out += g * noise(x, y);
    const m = x * 1.69 - y * 1.17 + 8.4;
    y = x * 1.17 + y * 1.69 + 27.3;
    x = m;
    g *= decay;
  }
  return out;
}

// Shared, warped astrophotography dust & absorption-rift field so all 12 bands feel carved from one cosmos.
function paintLayers(bands, positions, frame) {
  const segments = indexSegments(bands);
  const { left, top, width: W, height: H, scale } = frame;
  const N = W * H;

  // Measure multi-band core convergence mass per philosopher
  const hubMass = new Map();
  for (const band of bands) {
    for (const id of band.coreIds) hubMass.set(id, (hubMass.get(id) ?? 0) + 1);
  }

  const influence = new Float32Array(N);
  const radius = 44 * scale;
  for (const id of hubMass.keys()) {
    const { x, y } = positions.get(id);
    const cx = (x - left) * scale;
    const cy = (y - top) * scale;
    const weight = 0.65 + 0.25 * Math.min(3, hubMass.get(id));
    for (let row = Math.max(0, Math.floor(cy - radius)); row <= Math.min(H - 1, cy + radius); row++) {
      for (let col = Math.max(0, Math.floor(cx - radius)); col <= Math.min(W - 1, cx + radius); col++) {
        const t = (square(col - cx) + square(row - cy)) / square(radius);
        const i = row * W + col;
        influence[i] = Math.max(influence[i], square(Math.max(0, 1 - t)) * weight);
      }
    }
  }

  const step = 3;
  const pad = 96;
  const gw = Math.ceil((W / scale + 2 * pad) / step);
  const gh = Math.ceil((H / scale + 2 * pad) / step);
  const tx = new Float32Array(N);
  const ty = new Float32Array(N);
  const light = new Float32Array(N);
  const dust = new Float32Array(N);
  const tracer = new Float32Array(N);
  const canyon = new Float32Array(N);

  for (let row = 0, j = 0; row < H; row++) {
    for (let col = 0; col < W; col++, j++) {
      const x = left + col / scale + 60;
      const y = top + row / scale + 100;
      // Anisotropic diagonal cosmic flow shear (southwest -> northeast sweep)
      const sx = x * 0.92 + y * 0.34;
      const sy = y * 0.96 - x * 0.28;

      const ax = field(sx + 241, sy + 96, 118, 6, 0.52);
      const ay = field(sy + 779, sx + 881, 130, 6, 0.53);
      const u = x + 28 * ax;
      const v = y + 26 * ay;
      const a = field(u + 458, v, 52, 5, 0.56);
      const b = field(v, u + 987, 56, 5, 0.56);
      const f = field(u + 16 * a, v + 17 * b, 86, 7, 0.63);
      const g = field(y + 461 + 28 * b, x - 413 + 26 * a, 46, 6, 0.58);
      const h = field(sx - 136 + 18 * a, sy + 485 - 14 * b, 195, 4, 0.56);
      const fine = noise(x * 0.52, y * 0.52);

      // Dramatic sinuous dark Bok-globule / molecular dust absorption canyons
      const canyonNoise = field(sx * 0.85 + 310 + 32 * a, sy * 1.15 - 220 + 28 * b, 138, 5, 0.55);
      canyon[j] = Math.exp(-square((canyonNoise - 0.04) * 5.8)) * 0.72 + Math.exp(-square((canyonNoise + 0.42) * 7.2)) * 0.45;

      const warp = 1 - 0.46 * Math.min(1, influence[j]);
      tx[j] = (col / scale + pad + (16 * ax + a * 9.5) * warp + fine * 0.45) / step;
      ty[j] = (row / scale + pad + (15 * ay + b * 9.5) * warp + noise(x * 0.6 + 86, y * 0.6) * 0.48) / step;
      light[j] = 0.95 * f + 0.64 * g + 0.16 * fine;
      dust[j] = 0.56 * h + 0.58 * g + 0.25 * b;
      tracer[j] = 0.74 * field(u + 12 * b, v + 15 * a, 26, 5, 0.56) + 0.44 * a + 0.10 * fine;
    }
  }

  const bandData = bands.map((band, idx) => computeBand(band, idx));
  const layers = bandData.map(item => paintSingleBand(item));
  const panoramaLayer = paintPanorama(bandData);
  return { layers, panoramaLayer };

  function spline(a, b, c, d, t) {
    const p = (c - a) / 2;
    const q = (d - b) / 2;
    return b + t * (p + t * (3 * (c - b) - 2 * p - q + t * (2 * (b - c) + p + q)));
  }

  function sample(poly) {
    let len = 0;
    const pts = [];
    for (let k = 0; k < poly.length - 1; k++) {
      const A = poly[Math.max(0, k - 1)];
      const B = poly[k];
      const C = poly[k + 1];
      const D = poly[Math.min(k + 2, poly.length - 1)];
      const n = Math.ceil(Math.hypot(C[0] - B[0], C[1] - B[1]) / 4);
      for (let i = 0; i < n; i++) {
        const pt = B.map((v, j) => spline(A[j], v, C[j], D[j], i / n));
        if (pts.length) len += Math.hypot(pt[0] - pts.at(-1)[0], pt[1] - pts.at(-1)[1]);
        pts.push([...pt, len]);
      }
    }
    return pts.map(([x, y, r, g, t]) => [x, y, Math.max(3, r), Math.max(0, g), t / Math.max(1e-4, len)]);
  }

  function computeBand(band, idx) {
    const buf = new Float32Array(gw * gh);
    const phase = new Float32Array(gw * gh);
    let minX = gw;
    let maxX = 0;
    let minY = gh;
    let maxY = 0;

    for (const [ix, poly] of pathsFor(band, positions, segments, hubMass).entries()) {
      for (let [x, y, r, g, t] of sample(poly)) {
        const u = (x - left + pad) / step;
        const v = (y - top + pad) / step;
        r = (r / step) * (0.94 + 0.24 * Math.sin(11 * t + idx * 1.7) + 0.11 * Math.sin(27 * t + ix));
        const h = 2.6 * r;
        const x0 = Math.max(0, Math.floor(u - h));
        const x1 = Math.min(gw, Math.ceil(u + h));
        const y0 = Math.max(0, Math.floor(v - h));
        const y1 = Math.min(gh, Math.ceil(v + h));
        minX = Math.min(minX, x0);
        maxX = Math.max(maxX, x1);
        minY = Math.min(minY, y0);
        maxY = Math.max(maxY, y1);
        const k = 1 / (r * r);
        for (let a = y0; a < y1; a++) {
          const l = square(a - v);
          for (let b = x0; b < x1; b++) {
            const di = (square(b - u) + l) * k;
            if (di > 6.6) continue;
            const s = g * (0.88 / (1 + di * 1.85 + di * di * 3.3) + 0.12 * Math.max(0, 1 - di * 0.155) ** 3);
            const pos = a * gw + b;
            if (s > buf[pos]) {
              buf[pos] = s;
              phase[pos] = t;
            }
          }
        }
      }
    }

    const color = [1, 3, 5].map(i => (parseInt(band.color.slice(i, i + 2), 16) / 255) ** 2);
    const x0 = Math.max(0, Math.floor((minX * step - 2 * pad) * scale));
    const x1 = Math.min(W, Math.ceil(maxX * step * scale));
    const y0 = Math.max(0, Math.floor((minY * step - 2 * pad) * scale));
    const y1 = Math.min(H, Math.ceil(maxY * step * scale));
    const offx = Math.sin(idx * 12.14 + 1.3) * 1.8;
    const offy = Math.cos(idx * 3.07) * 2.0;
    return { band, idx, buf, phase, color, minX, maxX, minY, maxY, x0, x1, y0, y1, offx, offy };
  }

  function paintSingleBand({ band, idx, buf, phase, color, minX, maxX, minY, maxY, x0, x1, y0, y1, offx, offy }) {
    const width = x1 - x0;
    const height = y1 - y0;
    const pixels = Buffer.alloc(width * height * 3);

    for (let row = y0; row < y1; row++) {
      for (let col = x0; col < x1; col++) {
        const j = row * W + col;
        const u = tx[j] + offx;
        const v = ty[j] + offy;
        if (u < minX || v < minY || u >= maxX - 1 || v >= maxY - 1) continue;
        const x = Math.floor(u);
        const y = Math.floor(v);
        const i = y * gw + x;
        const br = mix(mix(buf[i], buf[i + 1], u - x), mix(buf[i + gw], buf[i + gw + 1], u - x), v - y);
        if (br < 0.022) continue;

        const p = phase[i];
        const z = light[j];
        const d = dust[j];
        const fl = tracer[j];
        const angle = idx * 2.33 + 19 * p;
        const d2 = br * (1 + 0.34 * z + 0.20 * d);
        const front = d2 - 0.42 - 0.08 * Math.sin(angle) - 0.105 * fl;
        const ridge = Math.exp(-square(15.5 * front)) + 0.46 * Math.exp(-square(32 * (front - 0.115)));
        const face = smooth(unit(br * 5.8)) * (0.42 + 0.52 * smooth(unit(0.58 + fl + 0.38 * z)));
        const rift = fl + 0.78 * d + 0.36 * z + 0.16 * Math.cos(angle * 0.5);
        const rim = Math.exp(-square(7.2 * (rift + 0.20)));

        const darkOcclusion = 1 - Math.min(0.76, canyon[j] * (1 - 0.58 * Math.min(1, influence[j])));
        const scatter =
          (0.28 + 0.72 * smooth(unit(1.12 + d * 1.18 + 0.16 * z))) *
          (0.38 + 0.62 * smooth(unit(1.15 + rift * 1.65))) *
          darkOcclusion;

        const glow = br * (0.50 + 0.56 * Math.exp(z * 0.96) + 0.34 * rim) + 0.42 * ridge * face;
        const signal = glow * Math.max(scatter, 0.38 * Math.min(1, influence[j]))
          * (0.96 + 0.20 * Math.sin(p * 17 + idx * 14) + 0.08 * Math.cos(p * 44));
        const falloff = smooth(unit(Math.min(col - x0, x1 - col - 1, row - y0, y1 - row - 1) / (scale * 55)));
        const l = Math.min(255, signal * 106) * falloff * smooth(unit((br - 0.022) / 0.115));
        const grain = 1 + (rnd() - 0.5) * 0.10;
        const speck = rnd() < l * 0.00022 ? rnd() * Math.min(170, 1.45 * l) : 0;
        const white = Math.max(0, l / 106 - 0.92) * 0.24;
        const offset = ((row - y0) * width + col - x0) * 3;
        for (let c = 0; c < 3; c++) {
          const power = l * (color[c] + white) * grain;
          pixels[offset + c] = Math.min(255, Math.round(246 * (1 - Math.exp(-power / 198)) + speck));
        }
      }
    }
    return { id: band.id, x: x0, y: y0, width, height, pixels };
  }

  // Synthesize a unified JWST/Hubble-grade 12-band panoramic nebula directly from physical density fields:
  // 1) Analogous deep-space emission palette + smooth exponent-2.2 gaseous blending (zero rainbow blocks, zero gray mud!)
  // 2) Crisp cosmic silence floor + organic dark dust gulfs carve deep black voids between flowing rivers!
  // 3) Sweeping diagonal galactic luminance & luminous ionization cliffs create poster-grade visual depth!
  function paintPanorama(allBands) {
    // Curated JWST Carina / Hubble Orion Deep-Space Emission Palette for the 12-band Panorama:
    // Warm bands use glowing coral-apricot & honey-gold (avoiding muddy khaki/olive brown in mid-shadows!),
    // while cool bands flow seamlessly across Aegean teal, glacier cyan, astronomical sapphire, and royal violet.
    const PANO_HEX = {
      language: "#4fd8ec",       // Ionized O-III glacier cyan
      knowledge: "#5b8ef8",      // Deep astronomical sapphire
      nature: "#45c9b8",         // Luminous Aegean sea-teal
      transcendence: "#a07cf8",  // Royal starlit amethyst
      being: "#f4aa66",          // Glowing Carina honey-gold (zero khaki-olive cast!)
      freedom: "#ffbc76",        // Radiant solar champagne-apricot
      consciousness: "#ef6c96",  // Luminous H-alpha rose-crimson
      self: "#7a7ef8",           // Electric nocturnal indigo-violet
      good: "#ef8266",           // Warm glowing coral-amber (zero muddy rust-brown!)
      justice: "#5eaef8",        // Celestial cobalt blue
      power: "#cc6ed8",          // Twilight imperial orchid-plum
      history: "#54c2d0",        // Deep pelagic cyan-teal
    };
    const panoColors = allBands.map(item => {
      const hex = PANO_HEX[item.band.id] || item.band.color;
      return [1, 3, 5].map(i => (parseInt(hex.slice(i, i + 2), 16) / 255) ** 2);
    });
    const pixels = Buffer.alloc(W * H * 3);
    const bandCount = allBands.length;

    for (let row = 0; row < H; row++) {
      const ny = (row / H - 0.5) * 2;
      for (let col = 0; col < W; col++) {
        const j = row * W + col;
        const baseTx = tx[j];
        const baseTy = ty[j];

        let peak1 = 0;
        let peak2 = 0;
        let sumBr = 0;
        let domIdx = 0;
        let domPhase = 0;
        let rAcc = 0;
        let gAcc = 0;
        let bAcc = 0;
        let wSum = 0;

        for (let k = 0; k < bandCount; k++) {
          const item = allBands[k];
          if (row < item.y0 || row >= item.y1 || col < item.x0 || col >= item.x1) continue;
          const u = baseTx + item.offx;
          const v = baseTy + item.offy;
          if (u < item.minX || v < item.minY || u >= item.maxX - 1 || v >= item.maxY - 1) continue;
          const x = Math.floor(u);
          const y = Math.floor(v);
          const i = y * gw + x;
          const bBuf = item.buf;
          const br = mix(mix(bBuf[i], bBuf[i + 1], u - x), mix(bBuf[i + gw], bBuf[i + gw + 1], u - x), v - y);
          if (br <= 0.018) continue;

          sumBr += br;
          if (br > peak1) {
            peak2 = peak1;
            peak1 = br;
            domIdx = item.idx;
            domPhase = item.phase[i];
          } else if (br > peak2) {
            peak2 = br;
          }

          // Smooth gaseous exponent 2.15 creates silky continuous multi-gas transitions
          const w = br * br * Math.pow(br, 0.15);
          const pc = panoColors[k];
          rAcc += w * pc[0];
          gAcc += w * pc[1];
          bAcc += w * pc[2];
          wSum += w;
        }

        const nx = (col / W - 0.5) * 2;
        const z = light[j];
        const d = dust[j];
        const fl = tracer[j];
        const infl = Math.min(1, influence[j]);
        const can = canyon[j];

        // Delicate sweeping off-edge cosmic tidal veil along the grand diagonal axis
        const tidalAxis = ny + nx * 0.28 - 0.15 * Math.sin(nx * 2.1 + 0.3);
        const tidalEnv = Math.exp(-square(tidalAxis * 2.0)) * Math.max(0, Math.min(1, (Math.hypot(nx * 0.88, ny * 1.12) - 0.42) * 1.3));
        const tidalDust = tidalEnv * smooth(unit(0.44 + 0.52 * z + 0.42 * fl)) * (1 - 0.70 * can) * 0.22;

        if (peak1 < 0.032 && tidalDust < 0.015) continue;

        const rawD = peak1 + 0.22 * peak2 + 0.04 * Math.max(0, sumBr - peak1 - peak2);
        // Sculpted dark cosmic gulfs (northern & southern negative space bays)
        const northGulf = Math.exp(-square((nx + 0.18) * 3.0) - square((ny + 0.62) * 3.2)) * 0.13;
        const southGulf = Math.exp(-square((nx + 0.16) * 3.2) - square((ny - 0.76) * 3.6)) * 0.11;
        const cut = 0.105 - 0.045 * infl + 0.060 * can + northGulf + southGulf - 0.020 * Math.max(0, z);

        // Silky, wide-feathered atmospheric onset (zero hard cutout cloud edges!)
        const softRamp = rawD > cut * 0.55 ? smooth(unit((rawD - cut * 0.55) / 0.34)) : 0;
        const coreRamp = rawD > cut ? smooth(unit((rawD - cut) / 0.24)) : 0;
        const onset = 0.28 * softRamp * softRamp + 0.72 * coreRamp;
        const br = rawD * onset + tidalDust * 0.40;
        if (br < 0.010) continue;

        let cr;
        let cg;
        let cb;
        if (wSum > 0 && onset > 0.008) {
          cr = rAcc / wSum;
          cg = gAcc / wSum;
          cb = bAcc / wSum;
          const cMean = (cr + cg + cb) / 3;
          cr = Math.max(0, cMean + (cr - cMean) * 1.16);
          cg = Math.max(0, cMean + (cg - cMean) * 1.16);
          cb = Math.max(0, cMean + (cb - cMean) * 1.16);
          // Cool deep-indigo shadow falloff on wispy outer skirts (eliminates brown/khaki fringes around warm clouds!)
          const wispCool = (1 - smooth(unit(br * 2.6))) * 0.42;
          cr = mix(cr, 0.12, wispCool);
          cg = mix(cg, 0.20, wispCool);
          cb = mix(cb, 0.46, wispCool);
        } else {
          const warmSide = smooth(unit((nx + 0.3) * 0.8));
          cr = mix(0.10, 0.28, warmSide);
          cg = mix(0.22, 0.18, warmSide);
          cb = mix(0.46, 0.30, warmSide);
        }

        // High-contrast JWST Carina-style ionization front cliffs & luminous silk tendrils
        const angle = domIdx * 2.33 + 19 * domPhase;
        const d2 = br * (1 + 0.40 * z + 0.22 * d);
        const front = d2 - 0.38 - 0.07 * Math.sin(angle) - 0.115 * fl;
        const ridge = Math.exp(-square(15.5 * front)) + 0.46 * Math.exp(-square(32 * (front - 0.11)));
        const face = smooth(unit(br * 4.6)) * (0.38 + 0.56 * smooth(unit(0.56 + fl + 0.40 * z)));
        const rift = fl + 0.78 * d + 0.36 * z + 0.14 * Math.cos(angle * 0.5);
        const rim = Math.exp(-square(7.4 * (rift + 0.22)));

        // Deep obsidian molecular dust pillars framing bright ionized rims
        const darkOcclusion = 1 - Math.min(0.82, can * (1 - 0.54 * infl));
        const scatter =
          (0.24 + 0.76 * smooth(unit(1.06 + d * 1.18 + 0.18 * z))) *
          (0.34 + 0.66 * smooth(unit(1.08 + rift * 1.66))) *
          darkOcclusion;

        // Grand diagonal luminous focal hierarchy with gentle peripheral breathing
        const spine = Math.exp(-square((ny + nx * 0.24 - 0.13 * Math.sin(nx * 2.2)) * 1.32));
        const heart = Math.exp(-square((nx + 0.04) * 1.60) - square((ny - 0.05) * 1.95));
        const radialCalm = 1 - 0.20 * smooth(unit((Math.hypot(nx * 0.92, ny * 1.08) - 0.62) * 1.6));
        const macroFlow = (0.66 + 0.34 * spine + 0.24 * heart) * radialCalm;

        const glow = br * (0.48 + 0.58 * Math.exp(z * 0.92) + 0.36 * rim) + 0.46 * ridge * face;
        const signal = glow * Math.max(scatter, 0.36 * infl) * macroFlow
          * (0.96 + 0.15 * Math.sin(domPhase * 17 + domIdx * 14));

        const edgeFade = smooth(unit(Math.min(col, W - col - 1, row, H - row - 1) / (scale * 48)));
        const l = Math.min(255, signal * 108) * edgeFade * Math.max(onset, tidalDust * 1.5);
        if (l < 0.6) continue;

        const grain = 1 + (rnd() - 0.5) * 0.08;
        const speck = rnd() < l * 0.00028 ? rnd() * Math.min(200, 1.65 * l) : 0;
        // Luminous champagne starlight on bright ionization cliffs & multi-band star-forming crossroads
        const hotPeak = Math.max(0, l / 100 - 0.74) * (0.26 + 0.16 * smooth(unit(peak2 * 2.4)));
        const offset = j * 3;
        const pR = l * (cr + hotPeak * 1.14) * grain;
        const pG = l * (cg + hotPeak * 0.98) * grain;
        const pB = l * (cb + hotPeak * 0.82) * grain;

        pixels[offset] = Math.min(255, Math.round(248 * (1 - Math.exp(-pR / 202)) + speck));
        pixels[offset + 1] = Math.min(255, Math.round(248 * (1 - Math.exp(-pG / 202)) + speck));
        pixels[offset + 2] = Math.min(255, Math.round(248 * (1 - Math.exp(-pB / 202)) + speck));
      }
    }

    return { id: "__panorama__", x: 0, y: 0, width: W, height: H, pixels };
  }
}

async function pack({ layers, panoramaLayer }, frame) {
  const tile = 96;
  const pieces = [];
  const sprites = {};
  let panorama = null;

  const packOne = ({ id, x, y, width, height, pixels }) => {
    const origins = [];
    const start = pieces.length;
    for (let row = 0; row < height; row += tile) {
      for (let col = 0; col < width; col += tile) {
        const block = Buffer.alloc(tile * tile * 3);
        const bytes = Math.min(tile, width - col) * 3;
        for (let i = 0; i < tile && row + i < height; i++) {
          const from = ((row + i) * width + col) * 3;
          pixels.copy(block, i * tile * 3, from, from + bytes);
        }
        if (!block.some(value => value)) continue;
        pieces.push(block);
        origins.push((y + row) * frame.width + x + col);
      }
    }
    return { start, origins };
  };

  for (const layer of layers.sort((a, b) => b.height - a.height)) {
    sprites[layer.id] = packOne(layer);
  }
  panorama = packOne(panoramaLayer);

  const columns = Math.ceil(Math.sqrt(pieces.length));
  const width = columns * tile;
  const height = Math.ceil(pieces.length / columns) * tile;
  const stride = width * 3;
  const rows = Buffer.alloc(height * stride);
  for (const [index, pixels] of pieces.entries()) {
    const offset = Math.floor(index / columns) * tile * stride + index % columns * tile * 3;
    for (let row = 0; row < tile; row++) {
      pixels.copy(rows, offset + row * stride, row * tile * 3, (row + 1) * tile * 3);
    }
  }
  const webp = await sharp(rows, { raw: { width, height, channels: 3 } })
    .webp({ quality: 100, effort: 5, smartSubsample: true })
    .toBuffer();
  return { webp, atlas: { ...frame, tile, columns, sprites, panorama, version: crc32(webp).toString(16) } };
}

export function buildNebulae(data) {
  seed = 542531;
  const graph = createGraph(data);
  const positions = layoutStructure(graph).overviewPositions;
  const xs = Array.from(positions.values(), p => p.x);
  const ys = Array.from(positions.values(), p => p.y);
  // Generous 320-unit bleed margin so sweeping nebula plumes extend naturally beyond the viewport edge!
  const left = Math.floor(Math.min(...xs)) - 320;
  const top = Math.floor(Math.min(...ys)) - 320;
  const scale = 1.45;
  const width = Math.ceil((Math.max(...xs) + 320 - left) * scale);
  const height = Math.ceil((Math.max(...ys) + 320 - top) * scale);
  const frame = { left, top, width, height, scale };
  return pack(paintLayers(data.nebulae, positions, frame), frame);
}
