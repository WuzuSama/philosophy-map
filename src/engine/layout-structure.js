import { completeLayout, createSystems, separateCircles } from "./layout.js";

const FIELD_WIDTH = 1160;
const FIELD_HEIGHT = 660;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

function placeTraditionMembers(members, center, spread) {
  return members.map(({ root }, index) => {
    const angle = index * GOLDEN_ANGLE;
    const radius = spread * Math.sqrt(index);
    return [root.id, { x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle) }];
  });
}

export function layoutStructure(graph, systems = createSystems(graph)) {
  const { domains, landmarkAnchors } = graph.data.layouts.structure;
  const landmarks = new Set(graph.data.layouts.history.landmarkIds);
  const membersByTradition = new Map(Array.from(graph.traditionById.keys(), id => [id, []]));
  for (const system of graph.systems.values()) membersByTradition.get(system.primaryId).push(system);
  const domainAnchors = new Map();
  const domainRadii = new Map();
  const regions = [];
  const traditionAnchors = new Map();
  const centralDomain = domains.reduce((largest, domain) => {
    const count = domain.traditionIds.reduce((sum, id) => sum + membersByTradition.get(id).length, 0);
    return count > largest.count ? { domain, count } : largest;
  }, { domain: domains[0], count: 0 });

  for (const domain of domains) {
    const traditions = domain.traditionIds.map(id => ({ id, members: membersByTradition.get(id) }))
      .filter(tradition => tradition.members.length);
    const people = traditions.flatMap(tradition => tradition.members);
    domainAnchors.set(domain.id, { x: FIELD_WIDTH * domain.center.x, y: FIELD_HEIGHT * domain.center.y });
    const radius = 24 * Math.sqrt(Math.max(1, people.length));
    domainRadii.set(domain.id, radius);

    const centers = new Map();
    const radii = new Map();
    const inward = Math.atan2(centralDomain.domain.center.y - domain.center.y,
      centralDomain.domain.center.x - domain.center.x);
    traditions.sort((a, b) => Number(b.members.some(system => landmarks.has(system.root.id)))
      - Number(a.members.some(system => landmarks.has(system.root.id))));
    traditions.forEach(({ id, members }, index) => {
      const angle = inward + index * GOLDEN_ANGLE;
      const distance = radius * .67 * Math.sqrt(index / traditions.length);
      centers.set(id, { x: Math.cos(angle) * distance, y: Math.sin(angle) * distance });
      radii.set(id, 11 * Math.sqrt(members.length));
    });
    traditionAnchors.set(domain.id, separateCircles(centers, radii));

    regions.push({
      id: domain.id, kind: "domain", label: domain.title,
      personIds: people.map(system => system.root.id), radius,
    });
  }

  const centers = separateCircles(domainAnchors, domainRadii, 1.12);
  const anchors = new Map();
  const radii = new Map();
  for (const domain of domains) {
    const center = centers.get(domain.id);
    for (const [id, offset] of traditionAnchors.get(domain.id)) {
      const members = membersByTradition.get(id);
      members.sort((a, b) => Number(landmarks.has(b.root.id)) - Number(landmarks.has(a.root.id))
        || a.root.record.born - b.root.record.born);
      const points = placeTraditionMembers(members, { x: center.x + offset.x, y: center.y + offset.y }, 13);
      for (const [personId, point] of points) {
        anchors.set(personId, point);
        radii.set(personId, 7);
      }
    }
  }

  const landmarkIds = new Set(Object.keys(landmarkAnchors));
  for (const [id, { x, y }] of Object.entries(landmarkAnchors)) {
    anchors.set(id, { x: x * FIELD_WIDTH, y: y * FIELD_HEIGHT });
  }
  const overviewPositions = separateCircles(anchors, radii, 1, landmarkIds);
  return completeLayout(overviewPositions, systems, regions, { landmarkIds });
}
