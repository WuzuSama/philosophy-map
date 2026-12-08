const TAU = Math.PI * 2;
const FLATNESS = 0.35;
const FADE_MS = 220;

const line = (a, b) => ({ type: "line", x1: a.x, y1: a.y, x2: b.x, y2: b.y });
const inside = (p, box) => p.x >= box.left && p.x <= box.right && p.y >= box.top && p.y <= box.bottom;
const angleTo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const polar = (o, r, t) => ({ x: o.x + r * Math.cos(t), y: o.y + r * Math.sin(t) });
const sweep = (start, end, side) => side * (((end - start) * side % TAU + TAU) % TAU);

function segmentDistance(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  const t = length2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2)) : 0;
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
}

function sampleQuad(points, a, c, b) {
  if (segmentDistance(c, a, b) <= FLATNESS) {
    points.push(b);
    return;
  }
  const left = middle(a, c);
  const right = middle(c, b);
  const split = middle(left, right);
  sampleQuad(points, a, left, split);
  sampleQuad(points, split, right, b);
}

function sample(segments, a) {
  const points = [a];
  for (const s of segments) {
    if (s.type === "quad") {
      sampleQuad(points, points.at(-1), { x: s.cx, y: s.cy }, { x: s.x2, y: s.y2 });
    } else if (s.type === "arc") {
      const delta = sweep(s.start, s.end, s.anticlockwise ? -1 : 1);
      const step = 2 * Math.acos(Math.max(-1, 1 - FLATNESS / s.r));
      const count = Math.max(1, Math.ceil(Math.abs(delta) / step));
      for (let i = 1; i <= count; i++) {
        const t = s.start + delta * i / count;
        points.push({ x: s.cx + s.r * Math.cos(t), y: s.cy + s.r * Math.sin(t) });
      }
    } else {
      points.push({ x: s.x2, y: s.y2 });
    }
  }
  return points;
}

function firstExit(points, area) {
  if (!area) return null;
  const forward = inside(points[0], area);
  if (forward === inside(points.at(-1), area)) return null;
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
function obstacle(point, other, guard, sides, chase, polyline) {
  if (!guard || !(guard.r > 0)) return null;
  const d = Math.hypot(point.x - guard.x, point.y - guard.y);
  if (d <= guard.r) return null;
  let side = sides.get(guard.personId);
  const threshold = guard.r + (side ? 10 : 0);
  let distance = segmentDistance(guard, point, other);
  for (let i = 1; distance >= threshold && i < polyline.length; i++) {
    distance = Math.min(distance, segmentDistance(guard, polyline[i - 1], polyline[i]));
  }
  if (distance >= threshold) return null;
  const start = angleTo(guard, point);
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
      && segmentDistance(bend.center, point, otherPoint) >= bend.r;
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
  const cx = (a.x + b.x) / 2 - (b.y - a.y) * curve;
  const cy = (a.y + b.y) / 2 + (b.x - a.x) * curve;
  let segments = [{ type: "quad", x1: a.x, y1: a.y, cx, cy, x2: b.x, y2: b.y }];
  let polyline = sample(segments, a);
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  let fadeSegments = null;
  let fadeAlpha = 0;
  let memory = routingMemory?.get(edge.id);
  if (history && (fromGuard || toGuard || memory)) {
    memory ??= { sides: new Map() };
    const sides = memory.sides;
    const left = length > 36 && obstacle(a, b, fromGuard, sides, chaseMode, polyline);
    const right = length > 36 && obstacle(b, a, toGuard, sides, chaseMode, polyline);
    if (left || right) {
      segments = routed(a, b, left, right);
      polyline = sample(segments, a);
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
  // The true curve is within FLATNESS of these chords.
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const p of polyline) {
    bounds.left = Math.min(bounds.left, p.x - FLATNESS);
    bounds.top = Math.min(bounds.top, p.y - FLATNESS);
    bounds.right = Math.max(bounds.right, p.x + FLATNESS);
    bounds.bottom = Math.max(bounds.bottom, p.y + FLATNESS);
  }
  const last = segments.at(-1);
  const tail = last.type === "quad" ? { x: last.cx, y: last.cy } : { x: last.x1, y: last.y1 };
  const previousArc = segments.at(-2);
  const radialLength = Math.hypot(tail.x - b.x, tail.y - b.y);
  const angle = previousArc?.type === "arc" && radialLength < 1e-8
    ? previousArc.end + (previousArc.anticlockwise ? -1 : 1) * Math.PI / 2
    : angleTo(tail, b);
  const arrow = {
    show: history && !["对读", "交往"].includes(edge.type) && (!area || inside(b, area)) && (highlighted || length > 36),
    tipX: b.x - 10 * Math.cos(angle), tipY: b.y - 10 * Math.sin(angle), angle,
  };
  return { segments, bounds, polyline, arrow, remotePoint: firstExit(polyline, area), fadeSegments, fadeAlpha };
}

export function hitTestEdges(edges, x, y, tolerance = 7) {
  const p = { x, y };
  let best = null;
  let nearest = Infinity;
  for (const item of edges) {
    if (item.edge.kind === "work-section" || item.reveal <= 0.15 || (best?.highlighted && !item.highlighted)) continue;
    const { bounds, polyline } = item;
    if (x < bounds.left - tolerance || x > bounds.right + tolerance
      || y < bounds.top - tolerance || y > bounds.bottom + tolerance) continue;
    for (let i = 1; i < polyline.length; i++) {
      const distance = segmentDistance(p, polyline[i - 1], polyline[i]);
      if (distance <= tolerance && (distance < nearest || (item.highlighted && !best?.highlighted))) {
        best = item;
        nearest = distance;
      }
    }
  }
  return best;
}
