import { expandMix, semanticLevel } from "./camera.js";
import { centroid, mixPoint } from "./layout.js";

export function rootPosition(layout, id, zoom) {
  return mixPoint(layout.overviewPositions.get(id), layout.expandedPositions.get(id), expandMix(zoom));
}

export function nodePosition(layout, node, root, zoom) {
  const offset = layout.systems.get(node.personId).points.get(node.id);
  const mix = expandMix(zoom);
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
    if (level >= 1) candidates.push(...themes, ...works);
    if (level === 2) candidates.push(...Array.from(sectionsByWork.values()).flat());

    for (const node of candidates) {
      const world = nodePosition(layout, node, center, pose.zoom);
      const screenPosition = camera.project(world);
      const radius = geometry.points.get(node.id).radius;
      const visibleNode = {
        ...node, world, screen: screenPosition, radius, landmark: landmarks.has(node.personId),
        selected: selected === node.id, highlighted: nodeIds.has(node.id),
      };
      points.set(node.id, visibleNode);
      if (inside(screenPosition, screen, Math.min(12, radius * scale))) nodes.push(visibleNode);
    }

    for (const orbit of geometry.orbits) {
      if (orbit.depth > level) continue;
      const { screen: point } = points.get(orbit.nodeId);
      if (inside(point, screen, orbit.radius * scale)) orbits.push({ ...orbit, screen: point });
    }
  }

  const edges = [];
  const remotes = new Map();
  for (const edge of graph.edges.values()) {
    const highlighted = edgeIds.has(edge.id);
    if (edge.kind === "history" && mainOnly && !edge.main && !highlighted) continue;
    const { from, to } = graph.resolveEdgeEndpoints(edge, level);
    const a = points.get(from);
    const b = points.get(to);
    if (!a || !b) continue;
    if (edge.kind !== "history" && !highlighted && !inside(a.screen, screen) && !inside(b.screen, screen)) continue;
    const safeA = inside(a.screen, area);
    const safeB = inside(b.screen, area);
    const remote = edge.kind === "history" && highlighted && safeA !== safeB;
    const segment = clip(a.screen, b.screen, remote ? area : screen);
    if (!segment) continue;
    edges.push({ edge, from, to, ...segment, highlighted, selected: selected === edge.id });

    if (remote) {
      const node = safeA ? b : a;
      if (!remotes.has(node.id)) remotes.set(node.id, { node, screen: safeA ? segment.b : segment.a });
    }
  }

  const regions = [];
  if (level === 0) {
    for (const region of layout.regions) {
      const members = region.personIds.filter(id => included.has(id)).map(id => points.get(id).screen);
      if (!members.length) continue;
      const center = centroid(members);
      const padding = Math.max(12, Math.min(65, (region.radius || 22) * scale * .65));
      const samples = members.flatMap(p => Array.from({ length: 8 }, (_, index) => {
        const angle = index * Math.PI / 4;
        return { x: p.x + padding * Math.cos(angle), y: p.y + padding * Math.sin(angle) };
      }));
      regions.push({ ...region, center, outline: hull(samples), active: activeRegion === region.id });
    }
  }

  const ticks = level === 0 ? layout.ticks.map(tick => ({ ...tick, x: camera.project({ x: tick.x, y: 0 }).x }))
    .filter(tick => tick.x > 15 && tick.x < size.width - 15) : [];

  return { mode, level, zoom: pose.zoom, pose, scale, size, area, nodes, edges, regions, orbits, ticks,
    remotes: Array.from(remotes.values()) };
}
