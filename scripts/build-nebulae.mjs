import { crc32 } from "node:zlib";
import sharp from "sharp";
import { createGraph } from "../src/engine/graph-model.js";
import { layoutStructure } from "../src/engine/layout-structure.js";

const segmentKey = (a, b) => a < b ? a + ":" + b : b + ":" + a;

// Shared spans can run in opposite directions in different question paths.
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

// Let the cloud widen around the people central to this question.
function pathsFor(band, positions, segments) {
  const core = new Set(band.coreIds);
  const visits = new Map();
  for (const { via } of band.paths) {
    for (const id of via) visits.set(id, (visits.get(id) ?? 0) + 1);
  }
  function knot(id, width) {
    const { x, y } = positions.get(id);
    let mass = 0;
    for (const other of core) {
      const p = positions.get(other);
      mass += Math.exp(-(square(x - p.x) + square(y - p.y)) / 23000);
    }
    const density = 1 - Math.exp(-mass * 0.6);
    return [x, y, width * (18 + 28 * density), Math.sqrt(width) * (0.47 + 0.57 * density)];
  }
  function tail([x, y, r], [a, b], id) {
    const distance = Math.max(1, Math.hypot(x - a, y - b));
    const length = visits.get(id) > 1 ? 28 : 74 + 1.5 * r;
    return [x + ((x - a) * length) / distance, y + ((y - b) * length) / distance, r * 0.21, 0];
  }
  return band.paths.map(({ via, width }) => {
    const points = via.map((id, i) => {
      const point = knot(id, width);
      if (!i || i === via.length - 1 || core.has(id) || visits.get(id) > 1) return point;
      // Pull secondary bends toward the chord, keeping the star inside its cloud.
      const a = positions.get(via[i - 1]);
      const b = positions.get(via[i + 1]);
      const dx = (a.x + b.x) / 2 - point[0];
      const dy = (a.y + b.y) / 2 - point[1];
      const pull = Math.min(0.65, 0.72 * point[2] / Math.max(1, Math.hypot(dx, dy)));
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
        if (ids.length > 1 || length > 190) {
          const side = via[i - 1] < via[i] ? 1 : -1;
          const bend = ids.length > 1
            ? side * (2 * ids.indexOf(band.id) / (ids.length - 1) - 1) * Math.min(0.15, 24 / length)
            : 0.09 * Math.sin(x + y);
          curve.push([(x + a) / 2 + (y - b) * bend, (y + b) / 2 - (x - a) * bend,
            (r + s) * (length > 190 ? 0.32 : 0.46), (g + f) * 0.42]);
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
const unit = (t) => Math.max(0, Math.min(1, t));
const smooth = (t) => t * t * (3 - 2 * t);
const square = (x) => x * x;
const mix = (a, b, t) => a + (b - a) * t;
const src = Float32Array.from({ length: 65536 }, () => rnd() * 2 - 1);
function noise(x, y) {
  const u = Math.floor(x),
    v = Math.floor(y),
    s = smooth(x - u),
    t = smooth(y - v);
  const a = ((v & 255) << 8) + (u & 255),
    b = (a + 256) & 65535;
  return mix(mix(src[a], src[(a + 1) & 65535], s), mix(src[b], src[(b + 1) & 65535], s), t);
}
function field(x, y, r, n, decay) {
  let out = 0,
    g = 1;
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
// A shared, warped dust field gives different branches the same fine texture.
function paintLayers(bands, positions, frame) {
  const segments = indexSegments(bands);
  const { left, top, width: W, height: H, scale } = frame;
  const N = W * H;
  // Preserve the turbulent margins, but keep the dust centered at each meeting.
  const influence = new Float32Array(N);
  const radius = 38 * scale;
  for (const id of new Set(bands.flatMap(band => band.coreIds))) {
    const { x, y } = positions.get(id);
    const cx = (x - left) * scale;
    const cy = (y - top) * scale;
    for (let row = Math.floor(cy - radius); row <= cy + radius; row++) {
      for (let col = Math.floor(cx - radius); col <= cx + radius; col++) {
        const t = (square(col - cx) + square(row - cy)) / square(radius);
        const i = row * W + col;
        influence[i] = Math.max(influence[i], square(Math.max(0, 1 - t)));
      }
    }
  }
  const step = 3,
    pad = 70,
    gw = Math.ceil((W / scale + 2 * pad) / step),
    gh = Math.ceil((H / scale + 2 * pad) / step);
  const tx = new Float32Array(N),
    ty = new Float32Array(N),
    light = new Float32Array(N),
    dust = new Float32Array(N),
    tracer = new Float32Array(N);
  for (let row = 0, j = 0; row < H; row++)
    for (let col = 0; col < W; col++, j++) {
      const x = left + col / scale + 60,
        y = top + row / scale + 100;
      const ax = field(x + 241, y + 96, 108, 6, 0.51),
        ay = field(y + 779, x + 881, 122, 6, 0.53);
      const u = x + 23 * ax,
        v = y + 22 * ay;
      const a = field(u + 458, v, 48, 5, 0.57),
        b = field(v, u + 987, 53, 5, 0.57);
      const f = field(u + 14 * a, v + 15 * b, 83, 7, 0.64);
      const g = field(y + 461 + 26 * b, x - 413 + 24 * a, 50, 6, 0.57);
      const h = field(u - 136, v + 485, 216, 4, 0.57);
      const fine = noise(x * 0.49, y * 0.49);
      const warp = 1 - 0.48 * influence[j];
      tx[j] = (col / scale + pad + (13 * ax + a * 8) * warp + fine * 0.4) / step;
      ty[j] = (row / scale + pad + (12 * ay + b * 8) * warp + noise(x * 0.6 + 86, y * 0.6) * 0.46) / step;
      light[j] = 0.98 * f + 0.62 * g + 0.15 * fine;
      dust[j] = 0.53 * h + 0.57 * g + 0.24 * b;
      tracer[j] = 0.71 * field(u + 11 * b, v + 14 * a, 28, 5, 0.55) + 0.46 * a + 0.09 * fine;
    }
  return bands.map((band, idx) => nebula(band, idx));
  function spline(a, b, c, d, t) {
    const p = (c - a) / 2,
      q = (d - b) / 2;
    return b + t * (p + t * (3 * (c - b) - 2 * p - q + t * (2 * (b - c) + p + q)));
  }
  function sample(poly) {
    let len = 0,
      pts = [];
    for (let k = 0; k < poly.length - 1; k++) {
      const A = poly[Math.max(0, k - 1)],
        B = poly[k],
        C = poly[k + 1],
        D = poly[Math.min(k + 2, poly.length - 1)];
      const n = Math.ceil(Math.hypot(C[0] - B[0], C[1] - B[1]) / 4);
      for (let i = 0; i < n; i++) {
        const pt = B.map((v, j) => spline(A[j], v, C[j], D[j], i / n));
        if (pts.length) len += Math.hypot(pt[0] - pts.at(-1)[0], pt[1] - pts.at(-1)[1]);
        pts.push([...pt, len]);
      }
    }
    return pts.map(([x, y, r, g, t]) => [x, y, Math.max(3, r), Math.max(0, g), t / len]);
  }
  function nebula(band, idx) {
    const buf = new Float32Array(gw * gh),
      phase = new Float32Array(gw * gh);
    let minX = gw,
      maxX = 0,
      minY = gh,
      maxY = 0;
    for (const [ix, poly] of pathsFor(band, positions, segments).entries()) {
      for (let [x, y, r, g, t] of sample(poly)) {
        const u = (x - left + pad) / step,
          v = (y - top + pad) / step;
        r = (r / step) * (0.96 + 0.21 * Math.sin(13 * t + idx) + 0.09 * Math.sin(29 * t + ix));
        const h = 2.65 * r;
        const x0 = Math.max(0, Math.floor(u - h)),
          x1 = Math.min(gw, Math.ceil(u + h));
        const y0 = Math.max(0, Math.floor(v - h)),
          y1 = Math.min(gh, Math.ceil(v + h));
        minX = Math.min(minX, x0);
        maxX = Math.max(maxX, x1);
        minY = Math.min(minY, y0);
        maxY = Math.max(maxY, y1);
        const k = 1 / (r * r);
        for (let a = y0; a < y1; a++) {
          const l = square(a - v);
          for (let b = x0; b < x1; b++) {
            const di = (square(b - u) + l) * k;
            if (di > 6.9) continue;
            const s = g * (0.86 / (1 + di * 1.65 + di * di * 2.9) + 0.14 * Math.max(0, 1 - di * 0.15) ** 3);
            const pos = a * gw + b;
            if (s > buf[pos]) {
              buf[pos] = s;
              phase[pos] = t;
            }
          }
        }
      }
    }
    const color = [1, 3, 5].map((i) => (parseInt(band.color.slice(i, i + 2), 16) / 255) ** 2);
    const x0 = Math.max(0, Math.floor((minX * step - 2 * pad) * scale)),
      x1 = Math.min(W, Math.ceil(maxX * step * scale));
    const y0 = Math.max(0, Math.floor((minY * step - 2 * pad) * scale)),
      y1 = Math.min(H, Math.ceil(maxY * step * scale));
    const width = x1 - x0,
      height = y1 - y0;
    const pixels = Buffer.alloc(width * height * 3);
    const offx = Math.sin(idx * 12.14 + 1.3) * 1.5,
      offy = Math.cos(idx * 3.07) * 1.7;
    for (let row = y0; row < y1; row++)
      for (let col = x0; col < x1; col++) {
        const j = row * W + col;
        const u = tx[j] + offx,
          v = ty[j] + offy;
        if (u < minX || v < minY || u >= maxX - 1 || v >= maxY - 1) continue;
        const x = Math.floor(u),
          y = Math.floor(v),
          i = y * gw + x;
        const br = mix(mix(buf[i], buf[i + 1], u - x), mix(buf[i + gw], buf[i + gw + 1], u - x), v - y);
        if (br < 0.018) continue;
        const p = phase[i];
        const z = light[j],
          d = dust[j];
        const fl = tracer[j],
          angle = idx * 2.33 + 21 * p;
        const d2 = br * (1 + 0.32 * z + 0.18 * d);
        const front = d2 - 0.43 - 0.08 * Math.sin(angle) - 0.096 * fl;
        const ridge = Math.exp(-square(13.5 * front)) + 0.43 * Math.exp(-square(30 * (front - 0.123)));
        const face = smooth(unit(br * 6)) * (0.46 + 0.47 * smooth(unit(0.6 + fl + 0.37 * z)));
        const rift = fl + 0.75 * d + 0.35 * z + 0.16 * Math.cos(angle * 0.5);
        const rim = Math.exp(-square(6.5 * (rift + 0.21)));
        const scatter =
          (0.33 + 0.67 * smooth(unit(1.16 + d * 1.12 + 0.15 * z))) *
          (0.45 + 0.55 * smooth(unit(1.21 + rift * 1.58)));
        const glow = br * (0.56 + 0.51 * Math.exp(z * 0.94) + 0.29 * rim) + 0.36 * ridge * face;
        const signal = glow * Math.max(scatter, 0.48 * influence[j])
          * (0.97 + 0.18 * Math.sin(p * 19 + idx * 14) + 0.08 * Math.cos(p * 48));
        const falloff = smooth(unit(Math.min(col - x0, x1 - col - 1, row - y0, y1 - row - 1) / (scale * 45)));
        // Fade out the low-contrast skirt before encoding fine grain and stars.
        const l = Math.min(255, signal * 104) * falloff * smooth(unit((br - 0.018) / 0.105));
        const grain = 1 + (rnd() - 0.5) * 0.12;
        const speck = rnd() < l * 0.00024 ? rnd() * Math.min(180, 1.5 * l) : 0;
        const white = Math.max(0, l / 103 - 0.96) * 0.21;
        const offset = ((row - y0) * width + col - x0) * 3;
        for (let c = 0; c < 3; c++) {
          const power = l * (color[c] + white) * grain;
          pixels[offset + c] = Math.min(255, Math.round(245 * (1 - Math.exp(-power / 203)) + speck));
        }
      }
    return { id: band.id, x: x0, y: y0, width, height, pixels };
  }
}

async function pack(layers, frame) {
  // Disconnected branches can span most of the map. Skip empty tiles so that
  // neither the downloaded sheet nor its decoded bitmap pays for those gaps.
  const tile = 96;
  const pieces = [];
  const sprites = {};
  for (const { id, x, y, width, height, pixels } of layers.sort((a, b) => b.height - a.height)) {
    const origins = [];
    sprites[id] = { start: pieces.length, origins };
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
  }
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
  // Keep the original sampling grid and favor the faint filaments over further compression.
  const webp = await sharp(rows, { raw: { width, height, channels: 3 } })
    .webp({ quality: 100, effort: 5, smartSubsample: true })
    .toBuffer();
  return { webp, atlas: { ...frame, tile, columns, sprites, version: crc32(webp).toString(16) } };
}

export function buildNebulae(data) {
  seed = 542531;
  const graph = createGraph(data);
  const positions = layoutStructure(graph).overviewPositions;
  const xs = Array.from(positions.values(), (p) => p.x),
    ys = Array.from(positions.values(), (p) => p.y);
  const left = Math.floor(Math.min(...xs)) - 200,
    top = Math.floor(Math.min(...ys)) - 200;
  const scale = 1.5;
  const width = Math.ceil((Math.max(...xs) + 200 - left) * scale);
  const height = Math.ceil((Math.max(...ys) + 200 - top) * scale);
  const frame = { left, top, width, height, scale };
  return pack(paintLayers(data.nebulae, positions, frame), frame);
}
