import { completeLayout, createSystems, separateCircles } from "./layout.js";

const FIELD_WIDTH = 1220;
const FIELD_HEIGHT = 700;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function placeTraditionMembers(members, center, spread) {
  return members.map(({ root }, index) => {
    const angle = index * GOLDEN_ANGLE;
    const radius = spread * Math.sqrt(index);
    return [root.id, { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) }];
  });
}

export function layoutStructure(graph, systems = createSystems(graph)) {
  const { domains, landmarkAnchors = {} } = graph.data.layouts.structure;
  const landmarks = new Set(graph.data.layouts.history.landmarkIds);

  // Group people directly by their resolved domainId, then cluster by primary tradition inside each domain.
  const membersByDomain = new Map(domains.map(domain => [domain.id, []]));
  for (const system of graph.systems.values()) {
    const bucket = membersByDomain.get(system.domainId);
    if (bucket) bucket.push(system);
  }

  const domainAnchors = new Map();
  const domainRadii = new Map();
  const regions = [];
  const subClusters = new Map();

  const centralDomain = domains.reduce((largest, domain) => {
    const count = membersByDomain.get(domain.id).length;
    return count > largest.count ? { domain, count } : largest;
  }, { domain: domains[0], count: 0 });

  for (const domain of domains) {
    const people = membersByDomain.get(domain.id);
    const byTradition = new Map();
    for (const system of people) {
      const list = byTradition.get(system.primaryId) || [];
      list.push(system);
      byTradition.set(system.primaryId, list);
    }
    const traditions = Array.from(byTradition.entries(), ([id, members]) => ({ id, members }));
    domainAnchors.set(domain.id, { x: FIELD_WIDTH * domain.center.x, y: FIELD_HEIGHT * domain.center.y });
    const radius = 26 * Math.sqrt(Math.max(1, people.length));
    domainRadii.set(domain.id, radius);

    const centers = new Map();
    const radii = new Map();
    const inward = Math.atan2(centralDomain.domain.center.y - domain.center.y,
      centralDomain.domain.center.x - domain.center.x);
    traditions.sort((a, b) => Number(b.members.some(system => landmarks.has(system.root.id)))
      - Number(a.members.some(system => landmarks.has(system.root.id)))
      || b.members.length - a.members.length);
    traditions.forEach(({ id, members }, index) => {
      const angle = inward + index * GOLDEN_ANGLE;
      const distance = traditions.length <= 1 ? 0 : radius * 0.64 * Math.sqrt((index + 0.35) / traditions.length);
      centers.set(id, { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance });
      radii.set(id, 13 * Math.sqrt(members.length));
    });
    const separated = separateCircles(centers, radii);
    subClusters.set(domain.id, { separated, byTradition });

    regions.push({
      id: domain.id, kind: "domain", label: domain.title,
      personIds: people.map(system => system.root.id), radius,
    });
  }

  const centers = separateCircles(domainAnchors, domainRadii, 1.15);
  const anchors = new Map();
  const radii = new Map();
  for (const domain of domains) {
    const center = centers.get(domain.id);
    const { separated, byTradition } = subClusters.get(domain.id);
    for (const [id, offset] of separated) {
      const members = byTradition.get(id);
      members.sort((a, b) => Number(landmarks.has(b.root.id)) - Number(landmarks.has(a.root.id))
        || a.root.record.born - b.root.record.born);
      const wider = (domain.id === "metaphysics" || domain.id === "politics") && members.length >= 5;
      const points = placeTraditionMembers(members, { x: center.x + offset.x, y: center.y + offset.y }, wider ? 17 : 15);
      for (const [personId, point] of points) {
        anchors.set(personId, point);
        radii.set(personId, landmarks.has(personId) ? 14 : 11);
      }
    }
  }

  const anchorIds = new Set(Object.keys(landmarkAnchors).filter(id => anchors.has(id)));
  for (const id of anchorIds) {
    const { x, y } = landmarkAnchors[id];
    anchors.set(id, { x: x * FIELD_WIDTH, y: y * FIELD_HEIGHT });
  }
  const overviewPositions = separateCircles(anchors, radii, 1.06, anchorIds);
  return completeLayout(overviewPositions, systems, regions, { landmarkIds: landmarks });
}
