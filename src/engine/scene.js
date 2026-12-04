import { expandMix, overviewFade, sectionReveal, semanticLevel, systemReveal } from "./camera.js";
import { centroid, mixPoint } from "./layout.js";

export function rootPosition(layout, id, zoom) {
  return mixPoint(layout.overviewPositions.get(id), layout.expandedPositions.get(id), expandMix(zoom));
}

export function nodePosition(layout, node, root, zoom) {
  const geometry = layout.systems.get(node.personId);
  const offset = geometry.points.get(node.id);
  const mix = expandMix(zoom);
  if (node.depth === 2 && node.workId) {
    // Sections gently unfurl outward from their parent work planet as zoom approaches Level 2
    const workOffset = geometry.points.get(node.workId);
    const secMix = sectionReveal(zoom);
    const localDx = (offset.x - workOffset.x) * (0.25 + 0.75 * secMix);
    const localDy = (offset.y - workOffset.y) * (0.25 + 0.75 * secMix);
    return {
      x: root.x + (workOffset.x + localDx) * mix,
      y: root.y + (workOffset.y + localDy) * mix,
    };
  }
  return { x: root.x + offset.x * mix, y: root.y + offset.y * mix };
}

export function inside(point, box, padding = 0) {
  return point.x >= box.left - padding && point.x <= box.right + padding
    && point.y >= box.top - padding && point.y <= box.bottom + padding;
}

function clip(a, b, box) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  let start = 0;
  let end = 1;
  for (const [origin, delta, min, max] of [[a.x, dx, box.left, box.right], [a.y, dy, box.top, box.bottom]]) {
    if (!delta) {
      if (origin < min || origin > max) return null;
      continue;
    }
    const enter = (min - origin) / delta;
    const exit = (max - origin) / delta;
    start = Math.max(start, Math.min(enter, exit));
    end = Math.min(end, Math.max(enter, exit));
    if (end <= start) return null;
  }
  return { a: mixPoint(a, b, start), b: mixPoint(a, b, end), start, end };
}

function hull(points) {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  function half(path) {
    const result = [];
    for (const p of path) {
      while (result.length > 1) {
        const [a, b] = result.slice(-2);
        if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
        result.pop();
      }
      result.push(p);
    }
    return result.slice(0, -1);
  }
  return [...half(sorted), ...half(sorted.reverse())];
}

export function makeSnapshot({ graph, layout, state, camera, positionRoot, landmarks }) {
  const { pose, size, area } = camera;
  const { mode, selected, region: activeRegion, mainOnly } = state.value;
  const level = semanticLevel(pose.zoom);
  const sysAlpha = systemReveal(pose.zoom);
  const secAlpha = sectionReveal(pose.zoom);
  const ovAlpha = overviewFade(pose.zoom);
  const scale = pose.zoom * pose.unit;
  const screen = { left: 0, top: 0, right: size.width, bottom: size.height };
  const scopedSystems = state.filterPeople();
  const included = new Set(scopedSystems.map(system => system.root.id));
  const { nodeIds, edgeIds } = state.highlight(level);
  const points = new Map();
  const nodes = [];
  const orbits = [];

  for (const system of scopedSystems) {
    const { root, themes, works, sectionsByWork } = system;
    const center = positionRoot(root.id, pose.zoom);
    const geometry = layout.systems.get(root.id);
    const candidates = [root];
    if (sysAlpha > 0.01) candidates.push(...themes, ...works);
    if (secAlpha > 0.01) candidates.push(...Array.from(sectionsByWork.values()).flat());

    for (const node of candidates) {
      const world = nodePosition(layout, node, center, pose.zoom);
      const screenPosition = camera.project(world);
      const radius = geometry.points.get(node.id).radius;
      const reveal = node.depth === 0 ? 1 : node.depth === 1 ? sysAlpha : secAlpha;
      const visibleNode = {
        ...node, world, screen: screenPosition, radius, reveal,
        landmark: landmarks.has(node.personId),
        selected: selected === node.id, highlighted: nodeIds.has(node.id),
      };
      points.set(node.id, visibleNode);
      if (inside(screenPosition, screen, Math.min(28, radius * scale + 16))) nodes.push(visibleNode);
    }

    for (const orbit of geometry.orbits) {
      const reveal = orbit.depth === 1 ? sysAlpha : secAlpha;
      if (reveal <= 0.01) continue;
      const anchor = points.get(orbit.nodeId);
      if (!anchor) continue;
      const scaledRadius = orbit.radius * (orbit.depth === 1 ? expandMix(pose.zoom) : (0.25 + 0.75 * secAlpha) * expandMix(pose.zoom));
      if (inside(anchor.screen, screen, scaledRadius * scale + 16)) {
        orbits.push({ ...orbit, radius: scaledRadius, reveal, screen: anchor.screen });
      }
    }
  }

  const edges = [];
  const remotes = new Map();
  for (const edge of graph.edges.values()) {
    const highlighted = edgeIds.has(edge.id);
    if (edge.kind === "history" && mainOnly && !edge.main && !highlighted) continue;

    let reveal = 1;
    if (edge.kind === "theme-work" || edge.kind === "theme-relation") reveal = sysAlpha;
    else if (edge.kind === "work-section") reveal = secAlpha;
    if (reveal <= 0.01) continue;

    // For historical edges, interpolate endpoints smoothly across semantic scales so wires glide instead of snapping
    let aScreen;
    let bScreen;
    let from;
    let to;
    if (edge.kind === "history") {
      const ep0 = graph.resolveEdgeEndpoints(edge, 0);
      const ep1 = graph.resolveEdgeEndpoints(edge, 1);
      const ep2 = graph.resolveEdgeEndpoints(edge, 2);
      const p0a = points.get(ep0.from);
      const p0b = points.get(ep0.to);
      if (!p0a || !p0b) continue;
      const p1a = points.get(ep1.from) || p0a;
      const p1b = points.get(ep1.to) || p0b;
      const p2a = points.get(ep2.from) || p1a;
      const p2b = points.get(ep2.to) || p1b;
      const a01 = mixPoint(p0a.screen, p1a.screen, sysAlpha);
      const b01 = mixPoint(p0b.screen, p1b.screen, sysAlpha);
      aScreen = mixPoint(a01, p2a.screen, secAlpha);
      bScreen = mixPoint(b01, p2b.screen, secAlpha);
      const activeEp = level === 0 ? ep0 : level === 1 ? ep1 : ep2;
      from = activeEp.from;
      to = activeEp.to;
    } else {
      const ep = graph.resolveEdgeEndpoints(edge, level);
      from = ep.from;
      to = ep.to;
      const a = points.get(from);
      const b = points.get(to);
      if (!a || !b) continue;
      aScreen = a.screen;
      bScreen = b.screen;
    }

    if (edge.kind !== "history" && !highlighted && !inside(aScreen, screen) && !inside(bScreen, screen)) continue;
    const safeA = inside(aScreen, area);
    const safeB = inside(bScreen, area);
    const remote = edge.kind === "history" && highlighted && safeA !== safeB;
    const segment = clip(aScreen, bScreen, remote ? area : screen);
    if (!segment) continue;
    edges.push({ edge, from, to, ...segment, reveal, highlighted, selected: selected === edge.id });

    if (remote) {
      const node = points.get(safeA ? to : from);
      if (node && !remotes.has(node.id)) remotes.set(node.id, { node, screen: safeA ? segment.b : segment.a });
    }
  }

  const regions = [];
  if (ovAlpha > 0.01) {
    for (const region of layout.regions) {
      const members = region.personIds.filter(id => included.has(id)).map(id => points.get(id).screen);
      if (!members.length) continue;
      const center = centroid(members);
      const padding = Math.max(16, Math.min(72, (region.radius || 24) * scale * .68));
      const samples = members.flatMap(p => Array.from({ length: 8 }, (_, index) => {
        const angle = index * Math.PI / 4;
        return { x: p.x + padding * Math.cos(angle), y: p.y + padding * Math.sin(angle) };
      }));
      regions.push({ ...region, center, outline: hull(samples), reveal: ovAlpha, active: activeRegion === region.id });
    }
  }

  const ticks = ovAlpha > 0.01 ? layout.ticks.map(tick => ({ ...tick, reveal: ovAlpha, x: camera.project({ x: tick.x, y: 0 }).x }))
    .filter(tick => tick.x > 15 && tick.x < size.width - 15) : [];

  return { mode, level, zoom: pose.zoom, pose, scale, size, area, ovAlpha, sysAlpha, secAlpha,
    nodes, edges, regions, orbits, ticks, remotes: Array.from(remotes.values()) };
}
