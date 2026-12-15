import { completeLayout, createSystems, separateCircles } from "./layout.js";

const years = [
  [-650, 0], [-600, 0.032], [-300, 0.162], [1, 0.228], [400, 0.288], [1000, 0.348],
  [1400, 0.412], [1600, 0.520], [1700, 0.635], [1800, 0.762], [1900, 0.900], [1930, 0.966], [1960, 1],
];

const HISTORY_WIDTH = 1620;
const HISTORY_HEIGHT = 820;

function yearPosition(year) {
  let upper = years.findIndex(([value]) => value >= year);
  if (upper < 0) upper = years.length - 1;
  if (!upper) upper = 1;
  const [start, x] = years[upper - 1];
  const [end, next] = years[upper];
  return HISTORY_WIDTH * (x + (next - x) * (year - start) / (end - start));
}

function stableHash(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 10000) / 10000;
}

export function layoutHistory(graph, systems = createSystems(graph)) {
  const { tracks, landmarkIds } = graph.data.layouts.history;
  const landmarks = new Set(landmarkIds);

  const laneByTradition = new Map();
  const topPad = 68;
  const usableHeight = HISTORY_HEIGHT - topPad * 2;
  for (const track of tracks) {
    const count = track.traditionIds.length;
    track.traditionIds.forEach((id, index) => {
      const normalized = (index + 0.5) / count;
      const y = topPad + usableHeight * normalized;
      laneByTradition.set(id, y);
    });
  }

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
    const x = yearPosition(root.record.born);
    const t = x / HISTORY_WIDTH;
    // Sculpt a sweeping galactic river: golden ancient cluster rises softly from left-lower,
    // arches through classical/modern rationalism, and opens into a dramatic fan on the modern wing.
    const riverWave = Math.sin(t * Math.PI * 1.8 - 0.65) * 58 - (t - 0.5) * 34;
    const envelope = 0.70 + 0.30 * Math.sin(t * Math.PI * 0.92 + 0.08);
    const baseLane = laneByTradition.get(primaryId) ?? (HISTORY_HEIGHT * 0.5);
    const centerY = HISTORY_HEIGHT * 0.5;
    const sculptedY = centerY + (baseLane - centerY) * envelope + riverWave;

    const peers = peersByTradition.get(primaryId) || [root];
    const index = peers.indexOf(root);
    const spread = Math.min(34, Math.max(0, peers.length - 1) * 9.5);
    const stagger = peers.length > 1 ? ((index / (peers.length - 1)) - 0.5) * spread : 0;
    // Micro organic offset so contemporary thinkers form natural star clusters instead of straight vertical columns
    const organicJitter = (stableHash(root.id) - 0.5) * 14;
    anchors.set(root.id, { x: x + organicJitter * 0.4, y: sculptedY + stagger + organicJitter });
    radii.set(root.id, landmarks.has(root.id) ? 20 : 15.5);
  }

  const overviewPositions = separateCircles(anchors, radii, 1.14, landmarks);
  const regions = Array.from(laneByTradition.keys(), id => ({
    id,
    label: graph.traditionById.get(id).title,
    personIds: Array.from(graph.systems.values())
      .filter(system => system.primaryId === id)
      .map(system => system.root.id),
  })).filter(region => region.personIds.length);
  const ticks = [-500, -300, 1, 600, 1000, 1400, 1500, 1600, 1700, 1800, 1900, 1950].map(year => ({
    x: yearPosition(year),
    label: year < 0 ? "前 " + -year : String(year),
  }));
  return completeLayout(overviewPositions, systems, regions, { ticks, landmarkIds: landmarks });
}
