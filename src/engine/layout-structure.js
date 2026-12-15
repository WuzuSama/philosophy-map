import { completeLayout, createSystems, separateCircles, SYSTEM_CLEARANCE } from "./layout.js";

export function layoutStructure(graph, systems = createSystems(graph)) {
  const { overviewTargets } = graph.data.layouts.structure;
  const landmarks = new Set(graph.data.layouts.history.landmarkIds);

  // Preserve 100% of neighbor topology while subtly sculpting the rectangular bounds into
  // an organic sweeping cosmic silhouette with natural breathing space at the four corners.
  const entries = Array.from(graph.systems.keys(), id => [id, overviewTargets[id]]);
  const xs = entries.map(([, p]) => p.x);
  const ys = entries.map(([, p]) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const spanX = Math.max(1, (maxX - minX) * 0.5);
  const spanY = Math.max(1, (maxY - minY) * 0.5);

  const anchors = new Map();
  const radii = new Map();

  for (const [id, target] of entries) {
    const nx = (target.x - cx) / spanX; // -1 .. 1
    const ny = (target.y - cy) / spanY; // -1 .. 1
    // Gentle diagonal galactic arch + soft corner rounding so the panorama reads as an organic nebula stream
    const cornerPull = 1 - 0.14 * (nx * nx * ny * ny);
    const waveY = Math.sin(nx * 1.45 - 0.32) * 52;
    const archX = ny * 26;
    const sx = cx + nx * spanX * cornerPull + archX;
    const sy = cy + ny * spanY * (0.94 * cornerPull) + waveY;
    anchors.set(id, { x: sx, y: sy });
    radii.set(id, landmarks.has(id) ? 19 : 15.5);
  }

  const overviewPositions = separateCircles(anchors, radii, SYSTEM_CLEARANCE, landmarks);
  return completeLayout(overviewPositions, systems, [], { landmarkIds: landmarks });
}
