export const SYSTEM_CLEARANCE = 1.25;
const TAU = 2 * Math.PI;
const glyphRadii = { person: 2.1, theme: 1.35, work: 1.3, volume: .85, chapter: .85 };

export const mixPoint = (a, b, mix) => ({
  x: a.x + (b.x - a.x) * mix,
  y: a.y + (b.y - a.y) * mix,
});

const polar = (radius, angle) => ({ x: radius * Math.cos(angle), y: radius * Math.sin(angle) });
const angleOf = point => Math.atan2(point.y, point.x);
const normalizeAngle = angle => (angle + TAU) % TAU;

function ring(items, minimumRadius, startAngle = 0) {
  if (!items.length) return { radius: 0, points: [] };
  let radius = Math.max(minimumRadius, ...items.map(item => item.clearance));
  const width = item => 2 * Math.asin(item.clearance / radius);
  const totalWidth = () => items.reduce((sum, item) => sum + width(item), 0);
  while (totalWidth() > TAU) radius *= 1.04;
  const extra = (TAU - totalWidth()) / items.length;
  let angle = startAngle;
  const angles = items.map(item => {
    const slot = width(item) + extra;
    const center = angle + slot / 2;
    angle += slot;
    return center;
  });

  // Rotate the ordered slots together toward the works' associated themes.
  const rotation = items.reduce((mean, item, index) => {
    if (item.angle === undefined) return mean;
    const difference = polar(1, item.angle - angles[index]);
    return { x: mean.x + difference.x, y: mean.y + difference.y };
  }, { x: 0, y: 0 });

  const offset = rotation.x || rotation.y ? angleOf(rotation) : 0;
  return { radius, points: angles.map(angle => polar(radius, angle + offset)) };
}

export function createSystems(graph) {
  const geometries = new Map();
  for (const system of graph.systems.values()) {
    const { root, themes, works, sectionsByWork } = system;
    const points = new Map();
    const orbits = [];
    const workMeta = new Map();
    let radius = 0;

    function place(node, point) {
      const glyphRadius = glyphRadii[node.kind];
      points.set(node.id, { ...point, radius: glyphRadius });
      radius = Math.max(radius, Math.hypot(point.x, point.y) + glyphRadius);
    }

    place(root, { x: 0, y: 0 });
    const minThemeR = themes.length >= 5 ? 10.6 : 9.4;
    const themeRing = ring(themes.map(() => ({ clearance: 2.35 })), minThemeR);
    if (themes.length) orbits.push({ nodeId: root.id, depth: 1, radius: themeRing.radius });
    themes.forEach((theme, index) => place(theme, themeRing.points[index]));

    const planets = works.map(work => {
      const sections = sectionsByWork.get(work.id);
      const satellites = ring(sections.map(() => ({ clearance: 1.2 })), 3.4, sections.length % 2 === 0 ? -Math.PI / 2 : 0);
      const associations = themes.filter(theme => theme.record.workIds.includes(work.id));
      const mean = associations.reduce((sum, theme) => {
        const p = points.get(theme.id);
        return { x: sum.x + p.x, y: sum.y + p.y };
      }, { x: 0, y: 0 });
      return { work, sections, satellites, angle: normalizeAngle(angleOf(mean)),
        clearance: sections.length ? satellites.radius + glyphRadii.chapter + .6 : glyphRadii.work + .55 };
    }).sort((a, b) => a.angle - b.angle);

    const outerRing = ring(planets, themeRing.radius + Math.max(0, ...planets.map(item => item.clearance)) + 2.2);
    if (works.length) orbits.push({ nodeId: root.id, depth: 1, radius: outerRing.radius });
    planets.forEach(({ work, sections, satellites }, index) => {
      const point = outerRing.points[index];
      const satelliteRadius = sections.length ? satellites.radius : 0;
      const maxSectionRadius = sections.length ? glyphRadii.chapter : 0;
      workMeta.set(work.id, { satelliteRadius, maxSectionRadius, sectionCount: sections.length });
      place(work, { ...point, satelliteRadius, maxSectionRadius });
      if (sections.length) {
        radius = Math.max(radius, Math.hypot(point.x, point.y) + satelliteRadius + maxSectionRadius);
        orbits.push({ nodeId: work.id, depth: 2, radius: satelliteRadius });
      }
      sections.forEach((section, sectionIndex) => {
        const offset = satellites.points[sectionIndex];
        place(section, { x: point.x + offset.x, y: point.y + offset.y, localX: offset.x, localY: offset.y });
      });
    });

    geometries.set(root.id, {
      points, orbits, radius, workMeta, themeOrbitRadius: themeRing.radius, workOrbitRadius: outerRing.radius,
    });
  }
  return geometries;
}

export function separateCircles(anchors, radii, clearance = 1, landmarkIds = new Set()) {
  const circles = Array.from(anchors, ([id, point]) => ({ id, ...point, radius: radii.get(id), mobility: landmarkIds.has(id) ? .12 : 1 }));
  const targetGap = (a, b) => (a.radius + b.radius) * clearance;

  // Landmarks move less while still participating in every pair constraint.
  // The spring decays to zero so the final passes can enforce spacing.
  for (let pass = 0; pass < 180; pass++) {
    const spring = .065 * Math.max(0, 1 - pass / 80);
    let largest = 0;
    for (const a of circles) {
      const anchor = anchors.get(a.id);
      a.x += (anchor.x - a.x) * spring;
      a.y += (anchor.y - a.y) * spring;
    }
    for (let i = 0; i < circles.length; i++) {
      const a = circles[i];
      for (let j = i + 1; j < circles.length; j++) {
        const b = circles[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy);
        const overlap = targetGap(a, b) + .001 - distance;
        if (overlap <= 0) continue;
        largest = Math.max(largest, overlap);
        const direction = distance ? { x: dx / distance, y: dy / distance } : polar(1, (i + j) * 2.399963);
        const pushA = overlap * a.mobility / (a.mobility + b.mobility);
        const pushB = overlap - pushA;
        a.x -= direction.x * pushA;
        a.y -= direction.y * pushA;
        b.x += direction.x * pushB;
        b.y += direction.y * pushB;
      }
    }
    if (!largest && !spring) break;
  }

  // A uniform dilation resolves any residual constraints without changing
  // bearings. The extra gap also protects against floating-point rounding.
  let dilation = 1;
  for (let i = 0; i < circles.length; i++) {
    for (let j = i + 1; j < circles.length; j++) {
      const a = circles[i];
      const b = circles[j];
      const distance = Math.hypot(b.x - a.x, b.y - a.y);
      dilation = Math.max(dilation, (targetGap(a, b) + .0001) / distance);
    }
  }
  const center = centroid(circles);
  return new Map(circles.map(({ id, x, y }) => [id, {
    x: center.x + (x - center.x) * dilation,
    y: center.y + (y - center.y) * dilation,
  }]));
}

export function centroid(points) {
  return points.reduce((sum, p) => ({
    x: sum.x + p.x / points.length,
    y: sum.y + p.y / points.length,
  }), { x: 0, y: 0 });
}

export function boundsOf(points, padding = 0) {
  const distances = points.map(({ x, y, radius = 0 }) => ({ x, y, radius: radius + padding }));
  return {
    left: Math.min(...distances.map(p => p.x - p.radius)),
    top: Math.min(...distances.map(p => p.y - p.radius)),
    right: Math.max(...distances.map(p => p.x + p.radius)),
    bottom: Math.max(...distances.map(p => p.y + p.radius)),
  };
}

export function completeLayout(overviewPositions, systems, regions, { ticks = [], landmarkIds } = {}) {
  const radii = new Map(Array.from(systems, ([id, system]) => [id, system.radius]));
  const expandedPositions = separateCircles(overviewPositions, radii, SYSTEM_CLEARANCE, landmarkIds);
  return { overviewPositions, expandedPositions, systems, regions, ticks };
}
