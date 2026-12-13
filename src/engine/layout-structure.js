import { completeLayout, createSystems, separateCircles, SYSTEM_CLEARANCE } from "./layout.js";

export function layoutStructure(graph, systems = createSystems(graph)) {
  const { overviewTargets } = graph.data.layouts.structure;
  const landmarks = new Set(graph.data.layouts.history.landmarkIds);
  const anchors = new Map();
  const radii = new Map();

  for (const id of graph.systems.keys()) {
    anchors.set(id, overviewTargets[id]);
    radii.set(id, landmarks.has(id) ? 18 : 15);
  }

  // All targets can move to resolve overlaps, including landmarks.
  const overviewPositions = separateCircles(anchors, radii, SYSTEM_CLEARANCE, landmarks);
  return completeLayout(overviewPositions, systems, [], { landmarkIds: landmarks });
}
