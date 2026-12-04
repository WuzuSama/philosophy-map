import { completeLayout, createSystems, separateCircles } from "./layout.js";

const years = [
  [-650, 0], [-600, .036], [-300, .165], [1, .218], [400, .275], [1000, .326],
  [1400, .385], [1600, .495], [1700, .615], [1800, .75], [1900, .91], [1930, .964], [1960, 1],
];

function yearPosition(year) {
  let upper = years.findIndex(([value]) => value >= year);
  if (upper < 0) upper = years.length - 1;
  if (!upper) upper = 1;
  const [start, x] = years[upper - 1];
  const [end, next] = years[upper];
  return 1450 * (x + (next - x) * (year - start) / (end - start));
}

export function layoutHistory(graph, systems = createSystems(graph)) {
  const { tracks } = graph.data.layouts.history;
  const laneByTradition = new Map();
  let lane = 0;
  for (const track of tracks) {
    for (const id of track.traditionIds) {
      laneByTradition.set(id, lane);
      lane += 13;
    }
    lane += 25;
  }

  const anchors = new Map();
  const radii = new Map();
  for (const { root, primaryId } of graph.systems.values()) {
    anchors.set(root.id, { x: yearPosition(root.record.born), y: laneByTradition.get(primaryId) });
    radii.set(root.id, 6.5);
  }
  const overviewPositions = separateCircles(anchors, radii);
  const regions = Array.from(laneByTradition.keys(), id => ({
    id, kind: "tradition", label: graph.traditionById.get(id).title,
    personIds: Array.from(graph.systems.values()).filter(system => system.primaryId === id)
      .map(system => system.root.id),
  })).filter(region => region.personIds.length);
  const ticks = [-500, -300, 1, 600, 1000, 1400, 1500, 1600, 1700, 1800, 1900, 1950].map(year => ({
    x: yearPosition(year), label: year < 0 ? "前" + -year : String(year),
  }));
  return completeLayout(overviewPositions, systems, regions, { ticks });
}
