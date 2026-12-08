import { completeLayout, createSystems, separateCircles } from "./layout.js";

const years = [
  [-650, 0], [-600, .036], [-300, .165], [1, .218], [400, .275], [1000, .326],
  [1400, .385], [1600, .495], [1700, .615], [1800, .75], [1900, .905], [1930, .970], [1960, 1],
];

const HISTORY_WIDTH = 1480;
const HISTORY_HEIGHT = 760;

function yearPosition(year) {
  let upper = years.findIndex(([value]) => value >= year);
  if (upper < 0) upper = years.length - 1;
  if (!upper) upper = 1;
  const [start, x] = years[upper - 1];
  const [end, next] = years[upper];
  return HISTORY_WIDTH * (x + (next - x) * (year - start) / (end - start));
}

export function layoutHistory(graph, systems = createSystems(graph)) {
  const { tracks, landmarkIds } = graph.data.layouts.history;
  const landmarks = new Set(landmarkIds);

  // Each historical era group spans the full vertical band independently
  // so people distribute cleanly across the entire cosmic chart instead of a single diagonal.
  const laneByTradition = new Map();
  const topPad = 42;
  const usableHeight = HISTORY_HEIGHT - topPad * 2;
  for (const track of tracks) {
    const count = track.traditionIds.length;
    track.traditionIds.forEach((id, index) => {
      const y = topPad + usableHeight * (index + 0.5) / count;
      laneByTradition.set(id, y);
    });
  }

  // Group peers within the same primary tradition to give gentle vertical stagger
  const peersByTradition = new Map();
  for (const { root, primaryId } of graph.systems.values()) {
    const list = peersByTradition.get(primaryId) || [];
    list.push(root);
    peersByTradition.set(primaryId, list);
  }
  for (const peers of peersByTradition.values()) {
    peers.sort((a, b) => a.record.born - b.record.born || a.id.localeCompare(b.id));
  }

  const anchors = new Map();
  const radii = new Map();
  for (const { root, primaryId } of graph.systems.values()) {
    const baseLane = laneByTradition.get(primaryId) ?? (HISTORY_HEIGHT * 0.5);
    const peers = peersByTradition.get(primaryId) || [root];
    const index = peers.indexOf(root);
    const spread = Math.min(26, Math.max(0, peers.length - 1) * 7);
    const stagger = peers.length > 1 ? ((index / (peers.length - 1)) - 0.5) * spread : 0;
    anchors.set(root.id, { x: yearPosition(root.record.born), y: baseLane + stagger });
    radii.set(root.id, landmarks.has(root.id) ? 16 : 13);
  }

  const overviewPositions = separateCircles(anchors, radii, 1.08, landmarks);
  const regions = Array.from(laneByTradition.keys(), id => ({
    id, kind: "tradition", label: graph.traditionById.get(id).title,
    personIds: Array.from(graph.systems.values()).filter(system => system.primaryId === id)
      .map(system => system.root.id),
  })).filter(region => region.personIds.length);
  const ticks = [-500, -300, 1, 600, 1000, 1400, 1500, 1600, 1700, 1800, 1900, 1950].map(year => ({
    x: yearPosition(year), label: year < 0 ? "前" + -year : String(year),
  }));
  return completeLayout(overviewPositions, systems, regions, { ticks, landmarkIds: landmarks });
}
