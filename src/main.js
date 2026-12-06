import { bindCameraInput, centerOf, createCamera, semanticLevel, SYSTEM_ZOOM, SECTION_ZOOM, SYSTEM_FOCUS, MAX_ZOOM } from "./engine/camera.js";
import { createGraph } from "./engine/graph-model.js";
import { boundsOf, createSystems, mixPoint } from "./engine/layout.js";
import { layoutHistory } from "./engine/layout-history.js";
import { layoutStructure } from "./engine/layout-structure.js";
import { makeSnapshot, nodePosition, rootPosition } from "./engine/scene.js";
import { createState } from "./engine/state.js";
import { createRenderer } from "./ui/canvas-renderer.js";
import { createHud } from "./ui/hud.js";

const graph = createGraph(window.philosophyAtlasData);
const geometries = createSystems(graph);
const layouts = { history: layoutHistory(graph, geometries), structure: layoutStructure(graph, geometries) };
const landmarks = new Set(graph.data.layouts.history.landmarkIds);
const state = createState(graph);
const viewport = document.getElementById("viewport");
const navigation = document.querySelector(".map-navigation");
const footer = document.querySelector(".map-footer");
const sheet = document.getElementById("reading-panel");
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const layout = () => layouts[state.value.mode];

let frame = 0;
let transition = null;
let tracked = null;

function invalidate() {
  if (!frame) frame = requestAnimationFrame(draw);
}

const camera = createCamera(invalidate, { reducedMotion });

function positionRoot(id, zoom) {
  const target = rootPosition(layout(), id, zoom);
  return transition ? mixPoint(transition.origin(id, zoom), target, transition.mix) : target;
}

function draw(now) {
  frame = 0;
  const moving = camera.tick(now);
  if (transition && semanticLevel(camera.pose.zoom) === 0) {
    transition.start ??= now;
    const progress = Math.min(1, (now - transition.start) / 420);
    transition.mix = progress * progress * (3 - 2 * progress);
    if (progress === 1) transition = null;
  } else if (transition?.start != null || transition && !moving) {
    transition = null;
  }
  const snapshot = makeSnapshot({ graph, layout: layout(), state, camera, positionRoot, landmarks });
  renderer.draw(snapshot);
  hud.updateCamera(snapshot);
  if (moving || transition) invalidate();
}

function measure() {
  const width = viewport.clientWidth;
  const height = viewport.clientHeight;
  const y = navigation.getBoundingClientRect().bottom;
  const bottom = footer.getBoundingClientRect().top;
  const top = Math.min(y + 12, height - 1);
  const frame = { left: 18, top, right: width - 18, bottom: Math.max(top + 1, bottom - 20) };
  sheet.style.setProperty("--panel-top", Math.ceil(top + 2) + "px");
  sheet.style.setProperty("--panel-bottom", Math.ceil(Math.max(58, height - bottom + 12)) + "px");
  const obstruction = sheet.inert ? null : {
    left: sheet.offsetLeft, top: sheet.offsetTop, right: sheet.offsetLeft + sheet.offsetWidth,
    bottom: sheet.offsetTop + sheet.offsetHeight,
  };
  camera.measure({ width, height }, frame, obstruction);
}

function overviewBounds() {
  return boundsOf([...layout().overviewPositions.values()], 14);
}

function baseUnit() {
  return camera.fitUnit(overviewBounds());
}

function overviewUnit() {
  const bounds = overviewBounds();
  const unit = camera.fitUnit(bounds);
  const hasSidePanel = camera.area.right - camera.area.left < viewport.clientWidth - 70;
  return hasSidePanel ? camera.fitUnit(bounds, camera.area) : unit;
}

function locateHome(duration) {
  tracked = { kind: "home" };
  const bounds = overviewBounds();
  camera.locate(() => centerOf(bounds), 1, overviewUnit(), duration);
}

function home() {
  state.close();
  state.change({ selected: null, hovered: null });
  state.clearFilters();
  measure();
  locateHome();
}

function positionNode(node, zoom) {
  return nodePosition(layout(), node, rootPosition(layout(), node.personId, zoom), zoom);
}

function clampZoom(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function focusTier(node) {
  if (node.depth === 0) return 0;
  if (node.depth === 2) return 3;
  return node.kind === "work" && node.record.sections.length ? 2 : 1;
}

function personSystemZoom(personId, safeSpan, unit) {
  const geometry = geometries.get(personId);
  const worldRadius = Math.max(9, geometry?.radius ?? 16);
  const desiredRadiusPx = safeSpan * 0.35;
  return clampZoom(desiredRadiusPx / Math.max(1e-4, worldRadius * unit), SYSTEM_FOCUS, 15.8);
}

function workSatelliteZoom(workNode, safeSpan, unit) {
  const geometry = geometries.get(workNode.personId);
  const orbit = geometry?.orbits.find(item => item.depth === 2 && item.nodeId === workNode.id);
  const satRadius = orbit?.radius ?? 3.4;
  const count = workNode.record.sections.length;
  // Scale ring radius to section count so multi-chapter works (e.g. 6 chapters) have clean label clearance.
  const desiredRingPx = Math.min(safeSpan * 0.34, Math.max(125, 100 + count * 22));
  return clampZoom(desiredRingPx / Math.max(1e-4, satRadius * unit), 28, 66);
}

function idealNodeZoom(node) {
  const unit = Math.max(1e-4, baseUnit());
  const safeW = Math.max(120, camera.area.right - camera.area.left);
  const safeH = Math.max(120, camera.area.bottom - camera.area.top);
  const safeSpan = Math.min(safeW, safeH);
  const systemZoom = personSystemZoom(node.personId, safeSpan, unit);

  if (node.depth === 0) return systemZoom;

  if (node.kind === "theme") {
    const geometry = geometries.get(node.personId);
    const origin = geometry?.points.get(node.id);
    let localSpan = 0;
    if (origin) {
      for (const workId of node.record.workIds) {
        const target = geometry.points.get(workId);
        if (target) localSpan = Math.max(localSpan, Math.hypot(target.x - origin.x, target.y - origin.y));
      }
    }
    const fit = localSpan > 0
      ? (safeSpan * 0.30) / (Math.max(5.5, localSpan + 2.2) * unit)
      : systemZoom * 1.32;
    return clampZoom(fit, Math.max(10.5, systemZoom * 1.18), 17.8);
  }

  if (node.kind === "work") {
    if (node.record.sections.length) return workSatelliteZoom(node, safeSpan, unit);
    return clampZoom(Math.max(systemZoom * 1.35, 14), 12.5, 19.5);
  }

  const parentWork = node.workId ? graph.nodes.get(node.workId) : null;
  const workZoom = parentWork ? workSatelliteZoom(parentWork, safeSpan, unit) : 44;
  return clampZoom(workZoom * 1.16, 34, Math.min(76, MAX_ZOOM));
}

function nodeZoom(node, preserveHigher = false) {
  const target = idealNodeZoom(node);
  return preserveHigher ? Math.max(camera.pose.zoom, target) : target;
}

function locateNode(id, duration, preserveHigher = false) {
  const node = graph.nodes.get(id);
  tracked = { kind: "node", id };
  // Use stable full-frame baseUnit so opening/closing the reading sheet never shrinks the cosmos.
  camera.locate(zoom => positionNode(node, zoom), nodeZoom(node, preserveHigher), baseUnit(), duration);
}

function filtersFor(ids) {
  const { filters } = state.value;
  const systems = ids.map(id => graph.systems.get(id));
  return {
    era: systems.every(system => system.root.record.era === filters.era) ? filters.era : "",
    domain: systems.every(system => system.domainId === filters.domain) ? filters.domain : "",
    tradition: systems.every(system => system.traditions.some(member => member.traditionId === filters.tradition))
      ? filters.tradition : "",
  };
}

function selectNode(id, nested = false) {
  const previous = state.value.selected ? graph.nodes.get(state.value.selected) : null;
  const node = graph.nodes.get(id);
  state.select(id, { kind: "node", id }, nested, filtersFor([node.personId]));
  measure();
  // Never zoom out when drilling deeper or clicking sibling nodes; re-frame cleanly when switching person or stepping up a tier.
  const preserveHigher = Boolean(
    !previous
    || (previous.personId === node.personId && focusTier(node) >= focusTier(previous)),
  );
  locateNode(id, undefined, preserveHigher);
}

function selectEdge(id, nested = false) {
  const edge = graph.edges.get(id);
  state.select(id, { kind: "relation", id }, nested);
  measure();
  const { from, to } = graph.resolveEdgeEndpoints(edge, semanticLevel(camera.pose.zoom));
  if (!tracked || tracked.kind !== "node" || ![from, to].includes(tracked.id)) {
    const a = camera.project(positionNode(graph.nodes.get(from), camera.pose.zoom));
    const b = camera.project(positionNode(graph.nodes.get(to), camera.pose.zoom));
    const center = centerOf(camera.area);
    const distance = point => Math.hypot(center.x - point.x, center.y - point.y);
    const target = graph.nodes.get(distance(a) < distance(b) ? from : to);
    tracked = { kind: "edge-end", id: target.id, zoom: camera.pose.zoom };
    camera.locate(zoom => positionNode(target, zoom), camera.pose.zoom);
  } else locateNode(tracked.id);
}

function fitEdge(edge, duration) {
  const filters = filtersFor([edge.fromPerson, edge.toPerson]);
  if (Object.keys(filters).some(key => filters[key] !== state.value.filters[key])) state.change({ filters });
  measure();
  const unit = overviewUnit();
  let fit;
  for (const level of [2, 1, 0]) {
    const { from, to } = graph.resolveEdgeEndpoints(edge, level);
    if (level > Math.max(graph.nodes.get(from).depth, graph.nodes.get(to).depth)) continue;
    const zoom = level === 0 ? 1 : level === 1 ? SYSTEM_ZOOM : SECTION_ZOOM;
    const points = [from, to].map(id => positionNode(graph.nodes.get(id), zoom));
    const box = boundsOf(points, 5);
    fit = { point: centerOf(box), zoom };
    if ((box.right - box.left) * zoom * unit <= camera.area.right - camera.area.left
      && (box.bottom - box.top) * zoom * unit <= camera.area.bottom - camera.area.top) break;
  }
  tracked = { kind: "edge", edge };
  camera.locate(() => fit.point, fit.zoom, unit, duration);
}

function fitPeople(ids, duration) {
  if (!ids.length) return locateHome(duration);
  const unit = overviewUnit();
  const positions = ids.map(id => layout().overviewPositions.get(id));
  const box = boundsOf(positions, 34);
  const zoom = Math.min(2.45, camera.fitUnit(box) / unit);
  tracked = { kind: "people", ids };
  camera.locate(() => centerOf(box), zoom, unit, duration);
}

function refocus(duration) {
  if (!tracked) return invalidate();
  if (tracked.kind === "node") return locateNode(tracked.id, duration, true);
  if (tracked.kind === "people") return fitPeople(tracked.ids, duration);
  if (tracked.kind === "edge") return fitEdge(tracked.edge, duration);
  if (tracked.kind === "edge-end") {
    const { id, zoom } = tracked;
    return camera.locate(value => positionNode(graph.nodes.get(id), value), zoom,
      baseUnit(), duration);
  }
  locateHome(duration);
}

function setEra(id) {
  state.change({ filters: { ...state.value.filters, era: id }, selected: null, hovered: null });
  measure();
  fitPeople(state.filterPeople().map(system => system.root.id));
}

function setDomain(id) {
  state.change({ region: id, filters: { ...state.value.filters, domain: "" }, selected: null, hovered: null });
  measure();
  if (!id) return locateHome();
  fitPeople(state.filterPeople().filter(system => system.domainId === id).map(system => system.root.id));
}

function toggleDomainFilter() {
  state.setFilter("domain", state.value.filters.domain ? "" : state.value.region);
}

function setTradition(id) {
  state.close();
  state.change({ filters: { ...state.value.filters, tradition: id }, hovered: null,
    selected: null, region: state.value.mode === "history" ? id : state.value.region });
  measure();
  if (id) fitPeople(state.filterPeople().map(system => system.root.id));
  else if (state.value.region) setDomain(state.value.region);
  else locateHome();
}

function setMode(mode) {
  if (mode === state.value.mode) return;
  if (!reducedMotion()) {
    const source = layout();
    const prior = transition;
    transition = {
      start: null,
      mix: 0,
      origin(id, zoom) {
        const position = rootPosition(source, id, zoom);
        return prior ? mixPoint(prior.origin(id, zoom), position, prior.mix) : position;
      },
    };
  }
  state.change({ mode, filters: { ...state.value.filters, era: "", domain: "" }, region: "", hovered: null });
  measure();
  if (state.value.filters.tradition) fitPeople(state.filterPeople().map(system => system.root.id));
  else locateHome();
}

function zoom(multiplier, screen = centerOf(camera.area), duration = 220) {
  tracked = null;
  camera.zoomBy(multiplier, screen, (world, before, after) => {
    let nearest;
    let distance = Infinity;
    for (const { root } of state.filterPeople()) {
      const point = positionRoot(root.id, before);
      const gap = Math.hypot(world.x - point.x, world.y - point.y);
      if (gap < distance) {
        distance = gap;
        nearest = { id: root.id, point };
      }
    }
    if (!nearest) return { x: 0, y: 0 };
    const next = positionRoot(nearest.id, after);
    return { x: next.x - nearest.point.x, y: next.y - nearest.point.y };
  }, duration);
}

function closePanel() {
  state.close();
  measure();
  refocus();
}

function backPanel() {
  state.back();
  const entry = state.value.panel.at(-1);
  measure();
  if (entry?.kind === "node") locateNode(entry.id);
  else if (entry?.kind === "relation") {
    const { from } = graph.resolveEdgeEndpoints(graph.edges.get(entry.id), semanticLevel(camera.pose.zoom));
    const target = graph.nodes.get(from);
    tracked = { kind: "edge-end", id: from, zoom: camera.pose.zoom };
    camera.locate(zoom => positionNode(target, zoom), camera.pose.zoom);
  } else refocus();
}

const hud = createHud({ graph, state, actions: {
  selectNode, selectEdge, locateNode, fitEdge, setEra, setDomain, toggleDomainFilter,
  setTradition, setMode, home, zoom, closePanel, backPanel,
} });
const renderer = createRenderer({
  graph, viewport, sky: document.getElementById("sky"),
  onNode: selectNode, onEdge: selectEdge,
  onRegion: (kind, id) => kind === "domain" ? setDomain(id) : setTradition(id),
  onHover: id => state.value.hovered !== id && state.change({ hovered: id }),
  onBackground: () => {
    tracked = null;
    state.change({ selected: null });
    state.close();
    measure();
  },
});

state.subscribe((next, before) => {
  hud.update(next, before);
  if (next.panel !== before.panel) measure();
  if (next.mode !== before.mode || next.filters !== before.filters || next.region !== before.region
    || next.selected !== before.selected || next.hovered !== before.hovered || next.mainOnly !== before.mainOnly
    || next.showDialogues !== before.showDialogues || next.panel !== before.panel) invalidate();
});
bindCameraInput(viewport, { zoom, home, pan(dx, dy) { tracked = null; camera.pan(dx, dy); } });
const resizing = new ResizeObserver(() => {
  measure();
  refocus(0);
});
resizing.observe(viewport);
resizing.observe(navigation);
resizing.observe(footer);
hud.update(state.value);
measure();
locateHome(0);
