const TAU = Math.PI * 2;
const FLATNESS = 0.35;
const FLATNESS_SQ = FLATNESS * FLATNESS;
const FADE_MS = 220;

const line = (a, b) => ({ type: "line", x1: a.x, y1: a.y, x2: b.x, y2: b.y });
const inside = (p, box) => p.x >= box.left && p.x <= box.right && p.y >= box.top && p.y <= box.bottom;
const angleTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const polar = (o, r, t) => ({ x: o.x + r * Math.cos(t), y: o.y + r * Math.sin(t) });
const sweep = (start, end, side) => side * (((end - start) * side % TAU + TAU) % TAU);

function segmentDistanceSq(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / length2)) : 0;
  const rx = px - ax - dx * t;
  const ry = py - ay - dy * t;
  return rx * rx + ry * ry;
}

function sampleQuad(points, ax, ay, cx, cy, bx, by) {
  if (segmentDistanceSq(cx, cy, ax, ay, bx, by) <= FLATNESS_SQ) {
    points.push({ x: bx, y: by });
    return;
  }
  const lx = (ax + cx) * 0.5;
  const ly = (ay + cy) * 0.5;
  const rx = (cx + bx) * 0.5;
  const ry = (cy + by) * 0.5;
  const sx = (lx + rx) * 0.5;
  const sy = (ly + ry) * 0.5;
  sampleQuad(points, ax, ay, lx, ly, sx, sy);
  sampleQuad(points, sx, sy, rx, ry, bx, by);
}

function sample(segments, a) {
  const points = [a];
  for (let sIdx = 0; sIdx < segments.length; sIdx++) {
    const s = segments[sIdx];
    if (s.type === "quad") {
      const prev = points[points.length - 1];
      sampleQuad(points, prev.x, prev.y, s.cx, s.cy, s.x2, s.y2);
    } else if (s.type === "arc") {
      const delta = sweep(s.start, s.end, s.anticlockwise ? -1 : 1);
      const step = 2 * Math.acos(Math.max(-1, 1 - FLATNESS / s.r));
      const count = Math.max(1, Math.ceil(Math.abs(delta) / step));
      for (let i = 1; i <= count; i++) {
        const t = s.start + (delta * i) / count;
        points.push({ x: s.cx + s.r * Math.cos(t), y: s.cy + s.r * Math.sin(t) });
      }
    } else {
      points.push({ x: s.x2, y: s.y2 });
    }
  }
  return points;
}

function quadBounds(x1, y1, cx, cy, x2, y2) {
  let left = x1 < x2 ? x1 : x2;
  let right = x1 > x2 ? x1 : x2;
  const dx = x1 - 2 * cx + x2;
  if (dx) {
    const tx = (x1 - cx) / dx;
    if (tx > 0 && tx < 1) {
      const mt = 1 - tx;
      const ex = mt * mt * x1 + 2 * mt * tx * cx + tx * tx * x2;
      if (ex < left) left = ex;
      if (ex > right) right = ex;
    }
  }
  let top = y1 < y2 ? y1 : y2;
  let bottom = y1 > y2 ? y1 : y2;
  const dy = y1 - 2 * cy + y2;
  if (dy) {
    const ty = (y1 - cy) / dy;
    if (ty > 0 && ty < 1) {
      const mt = 1 - ty;
      const ey = mt * mt * y1 + 2 * mt * ty * cy + ty * ty * y2;
      if (ey < top) top = ey;
      if (ey > bottom) bottom = ey;
    }
  }
  return { left, top, right, bottom };
}

function polylineBounds(polyline) {
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (let i = 0; i < polyline.length; i++) {
    const p = polyline[i];
    if (p.x < left) left = p.x;
    if (p.y < top) top = p.y;
    if (p.x > right) right = p.x;
    if (p.y > bottom) bottom = p.y;
  }
  return { left: left - FLATNESS, top: top - FLATNESS, right: right + FLATNESS, bottom: bottom + FLATNESS };
}

export function ensurePolyline(item) {
  if (!item) return null;
  if (!item.polyline && item.segments?.length) {
    item.polyline = sample(item.segments, item.startPoint ?? { x: item.segments[0].x1, y: item.segments[0].y1 });
  }
  return item.polyline;
}

function firstExit(points, area) {
  if (!area) return null;
  const forward = inside(points[0], area);
  if (forward === inside(points[points.length - 1], area)) return null;
  const step = forward ? 1 : -1;
  let i = forward ? 0 : points.length - 1;
  let a = points[i];
  for (i += step; i >= 0 && i < points.length; i += step) {
    const b = points[i];
    if (!inside(b, area)) {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const tx = dx ? ((dx > 0 ? area.right : area.left) - a.x) / dx : Infinity;
      const ty = dy ? ((dy > 0 ? area.bottom : area.top) - a.y) / dy : Infinity;
      const t = Math.min(tx, ty);
      return { x: a.x + t * dx, y: a.y + t * dy };
    }
    a = b;
  }
  return null;
}

// Clip sampled chords in traversal order. Parameters use the polyline's segment index.
export function clipPolyline(points, box) {
  let first = null;
  let last = null;
  const count = points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if ((!dx && (a.x < box.left || a.x > box.right)) || (!dy && (a.y < box.top || a.y > box.bottom))) continue;
    const tx1 = dx ? (box.left - a.x) / dx : -Infinity;
    const tx2 = dx ? (box.right - a.x) / dx : Infinity;
    const ty1 = dy ? (box.top - a.y) / dy : -Infinity;
    const ty2 = dy ? (box.bottom - a.y) / dy : Infinity;
    const start = Math.max(0, Math.min(tx1, tx2), Math.min(ty1, ty2));
    const end = Math.min(1, Math.max(tx1, tx2), Math.max(ty1, ty2));
    if (start > end) continue;
    first ??= { point: { x: a.x + start * dx, y: a.y + start * dy }, t: (i + start) / count };
    last = { point: { x: a.x + end * dx, y: a.y + end * dy }, t: (i + end) / count };
  }
  return first && { a: first.point, b: last.point, start: first.t, end: last.t };
}

export function createEdgeRoutingMemory() {
  return new Map();
}

// Guards are screen-space { personId, x, y, r, outerRingRadius }. Root endpoints omit the guard.
function obstacle(point, other, guard, sides, chase, bounds, getPolyline) {
  if (!guard || !(guard.r > 0)) return null;
  const pdx = point.x - guard.x;
  const pdy = point.y - guard.y;
  const d2 = pdx * pdx + pdy * pdy;
  if (d2 <= guard.r * guard.r) return null;
  let side = sides.get(guard.personId);
  const threshold = guard.r + (side ? 10 : 0);
  if (guard.x + threshold < bounds.left || guard.x - threshold > bounds.right
    || guard.y + threshold < bounds.top || guard.y - threshold > bounds.bottom) {
    return null;
  }
  const thresholdSq = threshold * threshold;
  let distSq = segmentDistanceSq(guard.x, guard.y, point.x, point.y, other.x, other.y);
  if (distSq >= thresholdSq) {
    const polyline = getPolyline();
    for (let i = 1; distSq >= thresholdSq && i < polyline.length; i++) {
      const p0 = polyline[i - 1];
      const p1 = polyline[i];
      const cur = segmentDistanceSq(guard.x, guard.y, p0.x, p0.y, p1.x, p1.y);
      if (cur < distSq) distSq = cur;
    }
  }
  if (distSq >= thresholdSq) return null;
  const d = Math.sqrt(d2);
  const start = Math.atan2(pdy, pdx);
  const toward = angleTo(guard, other);
  side ??= Math.sin(toward - start) >= 0 ? 1 : -1;
  sides.set(guard.personId, side);
  const r = chase ? Math.max(guard.r, guard.outerRingRadius || 0) : guard.r;
  const entry = chase ? start : start + side * Math.acos(guard.r / d);
  return { center: guard, r, entry, side, radial: chase };
}

function appendBend(segments, point, bend, exit, reverse) {
  const { center, r, entry, side } = bend;
  const touch = polar(center, r, entry);
  const arc = {
    type: "arc", cx: center.x, cy: center.y, r,
    start: reverse ? exit : entry, end: reverse ? entry : exit,
    anticlockwise: reverse ? side > 0 : side < 0,
  };
  if (reverse) segments.push(arc, line(touch, point));
  else segments.push(line(point, touch), arc);
}

// A shared signed tangent joins the two detours. A free endpoint is a zero-radius circle.
function routed(a, b, left, right) {
  const u = left?.center ?? a;
  const v = right?.center ?? b;
  const d = Math.hypot(v.x - u.x, v.y - u.y);
  const sr1 = left ? left.side * left.r : 0;
  const sr2 = right ? -right.side * right.r : 0;
  const bearing = angleTo(u, v);
  const direction = bearing - Math.asin(Math.max(-1, Math.min(1, (sr2 - sr1) / (d || 1))));
  const exit1 = direction - (left?.side ?? 0) * Math.PI / 2;
  const exit2 = direction + (right?.side ?? 0) * Math.PI / 2;
  // In the release band the two tangencies can pass each other. The limiting
  // path is straight there, not an almost complete revolution of the circle.
  function passedTangent(point, bend, exit, otherPoint) {
    return bend && !bend.radial && Math.abs(sweep(bend.entry, exit, bend.side)) > Math.PI
      && segmentDistanceSq(bend.center.x, bend.center.y, point.x, point.y, otherPoint.x, otherPoint.y) >= bend.r * bend.r;
  }
  const end1 = left ? polar(u, left.r, exit1) : a;
  const end2 = right ? polar(v, right.r, exit2) : b;
  if (passedTangent(a, left, exit1, end2)) return routed(a, b, null, right);
  if (passedTangent(b, right, exit2, end1)) return routed(a, b, left, null);
  const segments = [];
  if (left) appendBend(segments, a, left, exit1, false);
  segments.push(line(end1, end2));
  if (right) appendBend(segments, b, right, exit2, true);
  return segments;
}

export function buildEdgeGeometry({
  edge, a, b, area, fromGuard, toGuard, highlighted = false, chaseMode = false, routingMemory, now = performance.now(),
}) {
  const history = edge.kind === "history";
  const curve = history ? 0.11 : edge.kind === "theme-work" ? 0.06 : 0.04;
  const cx = (a.x + b.x) * 0.5 - (b.y - a.y) * curve;
  const cy = (a.y + b.y) * 0.5 + (b.x - a.x) * curve;
  let segments = [{ type: "quad", x1: a.x, y1: a.y, cx, cy, x2: b.x, y2: b.y }];
  let bounds = quadBounds(a.x, a.y, cx, cy, b.x, b.y);
  let polyline = null;
  const getPolyline = () => (polyline ??= sample(segments, a));
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  let fadeSegments = null;
  let fadeAlpha = 0;
  let memory = routingMemory?.get(edge.id);
  if (history && (fromGuard || toGuard || memory)) {
    memory ??= { sides: new Map() };
    const sides = memory.sides;
    const left = lengthSq > 1296 && obstacle(a, b, fromGuard, sides, chaseMode, bounds, getPolyline);
    const right = lengthSq > 1296 && obstacle(b, a, toGuard, sides, chaseMode, bounds, getPolyline);
    if (left || right) {
      segments = routed(a, b, left, right);
      polyline = sample(segments, a);
      bounds = polylineBounds(polyline);
    }
    const active = new Set();
    if (left) active.add(fromGuard.personId);
    if (right) active.add(toGuard.personId);
    for (const id of memory.active ?? []) {
      if (active.has(id)) continue;
      memory.fadeStart = now;
      memory.fadeSegments = memory.segments;
    }
    if (memory.fadeSegments) {
      fadeAlpha = Math.max(0, 1 - (now - memory.fadeStart) / FADE_MS);
      if (fadeAlpha > 0) fadeSegments = memory.fadeSegments;
      else memory.fadeSegments = null;
    }
    if (!fadeSegments && !chaseMode) {
      for (const id of sides.keys()) {
        if (!active.has(id)) sides.delete(id);
      }
    }
    memory.active = active;
    memory.segments = segments;
    if (sides.size || fadeSegments) routingMemory?.set(edge.id, memory);
    else routingMemory?.delete(edge.id);
  }
  const last = segments[segments.length - 1];
  const tailX = last.type === "quad" ? last.cx : last.x1;
  const tailY = last.type === "quad" ? last.cy : last.y1;
  const previousArc = segments.length >= 2 ? segments[segments.length - 2] : null;
  const rdx = tailX - b.x;
  const rdy = tailY - b.y;
  const angle = previousArc?.type === "arc" && (rdx * rdx + rdy * rdy) < 1e-16
    ? previousArc.end + (previousArc.anticlockwise ? -1 : 1) * Math.PI / 2
    : Math.atan2(b.y - tailY, b.x - tailX);
  const arrow = {
    show: history && edge.type !== "对读" && edge.type !== "交往" && (!area || inside(b, area)) && (highlighted || lengthSq > 1296),
    tipX: b.x - 10 * Math.cos(angle),
    tipY: b.y - 10 * Math.sin(angle),
    angle,
  };
  const crossesArea = Boolean(area) && inside(a, area) !== inside(b, area);
  const remotePoint = crossesArea ? firstExit(getPolyline(), area) : null;
  return { segments, startPoint: a, bounds, polyline, arrow, remotePoint, fadeSegments, fadeAlpha };
}

export function hitTestEdges(edges, x, y, tolerance = 7) {
  let best = null;
  let nearestSq = Infinity;
  const tolSq = tolerance * tolerance;
  for (let e = 0; e < edges.length; e++) {
    const item = edges[e];
    if (item.edge.kind === "work-section" || item.reveal <= 0.15 || (best?.highlighted && !item.highlighted)) continue;
    const { bounds } = item;
    if (x < bounds.left - tolerance || x > bounds.right + tolerance
      || y < bounds.top - tolerance || y > bounds.bottom + tolerance) continue;
    const polyline = ensurePolyline(item);
    for (let i = 1; i < polyline.length; i++) {
      const p0 = polyline[i - 1];
      const p1 = polyline[i];
      const distSq = segmentDistanceSq(x, y, p0.x, p0.y, p1.x, p1.y);
      if (distSq <= tolSq && (distSq < nearestSq || (item.highlighted && !best?.highlighted))) {
        best = item;
        nearestSq = distSq;
      }
    }
  }
  return best;
}
