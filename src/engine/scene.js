import { expandMix, overviewFade, sectionReveal, semanticLevel, systemReveal } from "./camera.js";
import { buildEdgeGeometry, clipPolyline, ensurePolyline } from "./edge-geometry.js";
import { centroid, mixPoint } from "./layout.js";

export function rootPosition(layout, id, zoom) {
  return mixPoint(layout.overviewPositions.get(id), layout.expandedPositions.get(id), expandMix(zoom));
}

function rotate(x, y, angle) {
  if (!angle) return { x, y };
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

export function nodePosition(layout, node, root, zoom, orbit) {
  if (!node.depth) return root;
  const points = layout.systems.get(node.personId).points;
  const offset = points.get(node.id);
  const theta = orbit?.getPersonAngle(node.personId) ?? 0;
  const parent = node.depth === 2 ? points.get(node.workId) : offset;
  const delta = rotate(parent.x, parent.y, theta);
  if (node.depth === 2) {
    const local = rotate(offset.localX, offset.localY, theta + (orbit?.getWorkAngle(node.workId) ?? 0));
    const reveal = 0.22 + 0.78 * sectionReveal(zoom);
    delta.x += local.x * reveal;
    delta.y += local.y * reveal;
  }
  const mix = expandMix(zoom);
  return { x: root.x + mix * delta.x, y: root.y + mix * delta.y };
}

export function inside(point, box, padding = 0) {
  return point.x >= box.left - padding && point.x <= box.right + padding
    && point.y >= box.top - padding && point.y <= box.bottom + padding;
}

function intersects(bounds, screen) {
  return bounds.right >= screen.left && bounds.left <= screen.right
    && bounds.bottom >= screen.top && bounds.top <= screen.bottom;
}

function mayCross(a, b, leftRadius, rightRadius, screen, curvature) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const pad = (leftRadius > rightRadius ? leftRadius : rightRadius) + curvature * Math.sqrt(dx * dx + dy * dy) + 1;
  const maxX = a.x > b.x ? a.x : b.x;
  if (maxX + pad < screen.left) return false;
  const minX = a.x < b.x ? a.x : b.x;
  if (minX - pad > screen.right) return false;
  const maxY = a.y > b.y ? a.y : b.y;
  if (maxY + pad < screen.top) return false;
  const minY = a.y < b.y ? a.y : b.y;
  return minY - pad <= screen.bottom;
}

export function createNebulaFade() {
  let current = { weights: {}, focus: 0, animating: false };
  let origin = current;
  let target = [];
  let start = 0;
  return (ids, now, reducedMotion) => {
    if (target !== ids) {
      origin = current;
      target = ids;
      start = now;
    } else if (!current.animating) {
      return current;
    }
    const t = reducedMotion ? 1 : Math.min(1, (now - start) / 560);
    const mix = t * t * (3 - 2 * t);
    const weights = {};
    for (const id of new Set([...Object.keys(origin.weights), ...ids])) {
      const weight = (origin.weights[id] ?? 0) * (1 - mix) + (ids.includes(id) ? mix : 0);
      if (weight > 0.001) weights[id] = weight;
    }
    const focus = origin.focus * (1 - mix) + (ids.length ? mix : 0);
    current = { weights, focus, animating: t < 1 && (origin.focus > 0 || ids.length > 0) };
    return current;
  };
}

export function makeSnapshot({
  nebulaBlend,
  graph,
  layout,
  state,
  camera,
  positionRoot,
  landmarks,
  orbit,
  routingMemory,
  now = performance.now(),
  transitionMix = state.value.transitionMix ?? 1,
}) {
  const { pose, size, area } = camera;
  const { mode, selected, hovered, filters, mainOnly, showDialogues } = state.value;
  const level = semanticLevel(pose.zoom);
  const sysAlpha = systemReveal(pose.zoom);
  const secAlpha = sectionReveal(pose.zoom);
  const ovAlpha = overviewFade(pose.zoom);
  const nebulaAlpha = ovAlpha * (mode === "structure" ? transitionMix : 1 - transitionMix);
  const scale = pose.zoom * pose.unit;
  const mixScale = expandMix(pose.zoom) * scale;
  const screen = { left: 0, top: 0, right: size.width, bottom: size.height };
  const scopedSystems = state.filterPeople();
  const { nodeIds, edgeIds } = state.highlight(level);
  const hasFocus = Boolean(selected || hovered);
  const highlightedPeople = new Set();
  for (const id of nodeIds) highlightedPeople.add(graph.nodes.get(id).personId);
  const roots = new Map();
  const points = new Map();
  const visibleNodeById = new Map();
  const nodes = [];
  const orbits = [];
  const visibleSystems = [];
  const edges = [];
  const remotes = new Map();
  const panel = state.value.panel.at(-1);
  const chaseId = graph.edges.has(selected) ? selected : panel?.kind === "relation" ? panel.id : null;

  function pointFor(node) {
    if (points.has(node.id)) return points.get(node.id);
    const root = roots.get(node.personId);
    const world = nodePosition(layout, node, root.world, pose.zoom, orbit);
    const point = {
      ...node,
      world,
      screen: node.depth ? camera.project(world) : root.screen,
      rootScreen: root.screen,
      systemRadius: root.radius,
      radius: root.geometry.points.get(node.id).radius,
      reveal: node.depth === 0 ? 1 : node.depth === 1 ? sysAlpha : secAlpha,
      landmark: landmarks.has(node.personId),
      selected: selected === node.id,
      hovered: hovered === node.id,
      highlighted: nodeIds.has(node.id),
    };
    points.set(node.id, point);
    return point;
  }

  for (const system of scopedSystems) {
    const id = system.root.id;
    const geometry = layout.systems.get(id);
    const world = positionRoot(id, pose.zoom);
    const center = camera.project(world);
    const radius = geometry.radius * mixScale;
    roots.set(id, { world, screen: center, geometry, radius });
    const dx = Math.max(screen.left - center.x, 0, center.x - screen.right);
    const dy = Math.max(screen.top - center.y, 0, center.y - screen.bottom);
    const reach = radius + 72;
    if (dx * dx + dy * dy > reach * reach && !highlightedPeople.has(id)) continue;

    const view = { personId: id, screen: center, radius, works: [], hasVisibleChildren: false };
    visibleSystems.push(view);
    function visit(node) {
      const point = pointFor(node);
      if (inside(point.screen, screen, Math.min(36, point.radius * scale + 24))) {
        nodes.push(point);
        visibleNodeById.set(node.id, point);
        if (node.kind === "work" || node.depth === 2) view.hasVisibleChildren = true;
      }
    }
    visit(system.root);
    if (sysAlpha > 0.01) {
      for (const node of system.themes) visit(node);
      for (const node of system.works) visit(node);
    }
    if (secAlpha > 0.01) {
      for (const node of system.sections) visit(node);
    }

    for (const ring of geometry.orbits) {
      const reveal = ring.depth === 1 ? sysAlpha : secAlpha;
      if (reveal <= 0.01) continue;
      const anchor = points.get(ring.nodeId);
      const radius = ring.radius * expandMix(pose.zoom) * (ring.depth === 1 ? 1 : 0.22 + 0.78 * secAlpha);
      if (!inside(anchor.screen, screen, radius * scale + 24)) continue;
      orbits.push({ ...ring, radius, reveal, screen: anchor.screen, personId: id });
      if (ring.depth === 2) view.works.push({ workId: ring.nodeId, screen: anchor.screen, radius: radius * scale });
    }
  }

  function historyPoint(edge, key) {
    const [ep0, ep1, ep2] = edge.endpoints;
    const a = pointFor(graph.nodes.get(ep0[key])).screen;
    if (!sysAlpha) return a;
    const b = pointFor(graph.nodes.get(ep1[key])).screen;
    const ab = sysAlpha === 1 ? b : mixPoint(a, b, sysAlpha);
    if (!secAlpha || ep1[key] === ep2[key]) return ab;
    return mixPoint(ab, pointFor(graph.nodes.get(ep2[key])).screen, secAlpha);
  }

  function guard(root, personId, endpoint) {
    if (endpoint === personId) return null;
    return {
      ...root.screen,
      personId,
      r: root.geometry.points.get(personId).radius * scale + 10,
      outerRingRadius: (root.geometry.workOrbitRadius || root.geometry.themeOrbitRadius) * mixScale,
    };
  }

  function addEdge(edge) {
    const history = edge.kind === "history";
    const highlighted = edgeIds.has(edge.id);
    const reveal = history ? 1 : edge.kind === "work-section" ? secAlpha : sysAlpha;
    if (reveal <= 0.01) return;
    const { from, to } = history ? edge.endpoints[level] : edge;
    let a;
    let b;
    let fromGuard;
    let toGuard;
    if (history) {
      if (!highlighted && (edge.type === "对读" ? !showDialogues : mainOnly && !edge.main)) return;
      const left = roots.get(edge.fromPerson);
      const right = roots.get(edge.toPerson);
      if (!left || !right) return;
      if (!mayCross(left.screen, right.screen, left.radius * 1.25, right.radius * 1.25, screen, 0.11)) return;
      a = historyPoint(edge, "from");
      b = historyPoint(edge, "to");
      fromGuard = guard(left, edge.fromPerson, from);
      toGuard = guard(right, edge.toPerson, to);
    } else {
      a = points.get(from)?.screen;
      b = points.get(to)?.screen;
      if (!a || !b || !mayCross(a, b, 0, 0, screen, 0.06)) return;
    }
    const geometry = buildEdgeGeometry({
      edge,
      a,
      b,
      area,
      fromGuard,
      toGuard,
      highlighted,
      chaseMode: chaseId === edge.id,
      routingMemory,
      now,
    });
    if (!intersects(geometry.bounds, screen)) return;
    const remote = history && highlighted && geometry.remotePoint;
    const safeA = inside(a, area);
    const box = remote ? area : screen;
    const clipped = inside(a, box) && inside(b, box) ? { a, b, start: 0, end: 1 }
      : clipPolyline(ensurePolyline(geometry), box);
    if (!clipped) return;
    const item = {
      edge,
      from,
      to,
      ...geometry,
      reveal,
      highlighted,
      selected: selected === edge.id,
      hovered: hovered === edge.id,
      ...clipped,
    };
    edges.push(item);
    if (remote) {
      const id = safeA ? to : from;
      if (!remotes.has(id)) remotes.set(id, { node: pointFor(graph.nodes.get(id)), screen: remote });
    }
  }

  for (const view of visibleSystems) {
    if (sysAlpha <= 0.01) break;
    for (const edge of graph.systems.get(view.personId).internalEdges) addEdge(edge);
  }
  for (const edge of graph.historyEdges) addEdge(edge);

  const regions = [];
  if (ovAlpha > 0.01) {
    for (const region of layout.regions) {
      const members = region.personIds.filter(id => roots.has(id)).map(id => roots.get(id).screen);
      if (!members.length) continue;
      const center = centroid(members);
      let maxDx = 38;
      let maxDy = 32;
      for (const m of members) {
        const dx = Math.abs(m.x - center.x);
        const dy = Math.abs(m.y - center.y);
        if (dx > maxDx) maxDx = dx;
        if (dy > maxDy) maxDy = dy;
      }
      const pad = Math.max(28, Math.min(82, (region.radius || 24) * scale * 0.72));
      regions.push({
        ...region,
        center,
        rx: maxDx + pad,
        ry: maxDy + pad * 0.85,
        reveal: ovAlpha,
        active: filters.tradition === region.id,
      });
    }
  }

  const ticks = mode === "history" && ovAlpha > 0.01
    ? layout.ticks.map(tick => ({ ...tick, reveal: ovAlpha, x: camera.project({ x: tick.x, y: 0 }).x }))
      .filter(tick => tick.x > 24 && tick.x < size.width - 24)
    : [];

  return {
    mode,
    level,
    zoom: pose.zoom,
    pose,
    scale,
    size,
    area,
    ovAlpha,
    sysAlpha,
    secAlpha,
    nebulaBlend,
    nebulaAlpha,
    hasFocus,
    selected,
    hovered,
    transitionMix,
    now,
    nodes,
    nodeById: visibleNodeById,
    edges,
    regions,
    orbits,
    ticks,
    visibleSystems,
    remotes: Array.from(remotes.values()),
  };
}
