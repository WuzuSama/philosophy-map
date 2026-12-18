import {
  bindCameraInput, centerOf, createCamera, semanticLevel, systemReveal,
  SYSTEM_ZOOM, SECTION_ZOOM, SYSTEM_FOCUS, MAX_ZOOM,
} from "./engine/camera.js";
import { createEdgeRoutingMemory } from "./engine/edge-geometry.js";
import { createGraph } from "./engine/graph-model.js";
import { boundsOf, createSystems, mixPoint } from "./engine/layout.js";
import { layoutHistory } from "./engine/layout-history.js";
import { layoutStructure } from "./engine/layout-structure.js";
import { createOrbitController } from "./engine/orbit.js";
import { createNebulaFade, makeSnapshot, nodePosition, rootPosition } from "./engine/scene.js";
import { createState } from "./engine/state.js";
import { createRenderer } from "./ui/canvas-renderer.js";
import { createHud } from "./ui/hud.js";

const graph = createGraph(window.philosophyAtlasData);
const geometries = createSystems(graph);
const layouts = {
  history: layoutHistory(graph, geometries),
  structure: layoutStructure(graph, geometries),
};
const landmarks = new Set(graph.data.layouts.history.landmarkIds);
const state = createState(graph);
const viewport = document.getElementById("viewport");
const edgeNav = document.getElementById("edge-navigator");
const sheet = document.getElementById("reading-panel");
const reducedMotionQuery = typeof matchMedia === "function"
  ? matchMedia("(prefers-reduced-motion: reduce)")
  : null;
let isReducedMotion = Boolean(reducedMotionQuery?.matches);
reducedMotionQuery?.addEventListener?.("change", event => {
  isReducedMotion = event.matches;
  invalidate();
});
const reducedMotion = () => isReducedMotion;
const layout = () => layouts[state.value.mode];

const orbit = createOrbitController({ graph, reducedMotion });
const routingMemory = createEdgeRoutingMemory();
const fadeNebulae = createNebulaFade();

const INTRO_MS = 1100;
const MODE_TRANSITION_MS = 860;
const introStart = performance.now();

let frame = 0;
let dirtyTier = 0; // 0 = none, 1 = ambient (WebGL only), 2 = dynamic (WebGL + 2D), 3 = full
let lastNearStar = false;
let warmStarted = false;
let transition = null;
let tracked = null;
let lastVisibleSystems = [];
let lastSnapshot = null;
let keyboardFocusId = null;
let navEdgeId = null;
let resetPhasesAtHome = false;
let introDone = false;

function scheduleFrame(tier) {
  if (tier > dirtyTier) dirtyTier = tier;
  if (!frame) frame = requestAnimationFrame(tickFrame);
}

function invalidate() {
  scheduleFrame(3);
}

function invalidateDynamic() {
  scheduleFrame(2);
}

function invalidateAmbient() {
  scheduleFrame(1);
}

function tickFrame(now) {
  frame = 0;
  const tier = dirtyTier;
  dirtyTier = 0;
  if (document.hidden) return;
  if (tier >= 3 || !lastSnapshot) {
    draw(now);
    return;
  }
  const astrolabeActive = Boolean(state.value.orbitEnabled) && !isReducedMotion && !document.hidden;
  const explicitTarget = resolveAstrolabeTarget(lastSnapshot.level);
  const status = tier === 2
    ? renderer.redrawDynamic(now, { astrolabeActive, explicitTarget, introMix: 1 })
    : renderer.drawAmbient(now);
  if (status?.animating) {
    invalidateDynamic();
  } else if (!document.hidden && (!isReducedMotion || status?.pointerSettling)) {
    invalidateAmbient();
  }
}

const camera = createCamera(invalidate, { reducedMotion });

function curvedMix(a, b, t, seed) {
  const linear = mixPoint(a, b, t);
  if (t <= 0 || t >= 1) return linear;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 2) return linear;
  const swirl = Math.sin(Math.PI * t) * Math.min(82, len * 0.14) * (seed >= 0.5 ? 1 : -1);
  return {
    x: linear.x - (dy / len) * swirl,
    y: linear.y + (dx / len) * swirl,
  };
}

function positionRoot(id, zoom) {
  const target = rootPosition(layout(), id, zoom);
  if (!transition) return target;
  const from = transition.origin(id, zoom);
  const seed = transition.seeds.get(id) ?? 0.5;
  return curvedMix(from, target, transition.mix, seed);
}

function positionNode(node, zoom) {
  return nodePosition(layout(), node, rootPosition(layout(), node.personId, zoom), zoom, orbit);
}

function resolveAstrolabeTarget(level) {
  for (const id of [keyboardFocusId, state.value.hovered, state.value.selected]) {
    if (!id) continue;
    if (graph.nodes.has(id)) return id;
    const edge = graph.edges.get(id);
    if (edge) {
      if (tracked?.kind === "edge-end" && graph.nodes.has(tracked.id)) return tracked.id;
      const { from } = graph.resolveEdgeEndpoints(edge, level);
      if (graph.nodes.has(from)) return from;
    }
  }
  return null;
}

function draw(now) {
  const wasMoving = camera.isMoving();
  const moving = camera.tick(now);
  if (wasMoving && !moving) {
    orbit.unlockTransient("flight");
  }

  let introMix = 1;
  if (!introDone) {
    if (reducedMotion()) {
      introDone = true;
    } else {
      const p = Math.min(1, Math.max(0, (now - introStart) / INTRO_MS));
      introMix = 1 - (1 - p) ** 3;
      if (p >= 1) introDone = true;
    }
  }

  if (transition && semanticLevel(camera.pose.zoom) === 0) {
    transition.start ??= now;
    const progress = Math.min(1, (now - transition.start) / MODE_TRANSITION_MS);
    transition.mix = progress < 0.5
      ? 4 * progress * progress * progress
      : 1 - (-2 * progress + 2) ** 3 / 2;
    if (progress === 1) transition = null;
  } else if (transition?.start != null || transition && !moving) {
    transition = null;
  }

  if (resetPhasesAtHome && systemReveal(camera.pose.zoom) <= 0.01) {
    orbit.resetPhases();
    resetPhasesAtHome = false;
  }

  const orbitStatus = orbit.step(now, {
    layout: layout(),
    state,
    camera,
    visibleSystems: lastVisibleSystems,
    activeHoveredEdge: state.value.hovered,
  });

  // Smoothly co-orbit with a tracked work or section while its host planet continues gliding around its star!
  if (!moving && !camera.isGestureActive() && orbitStatus.phaseChanged && tracked?.kind === "node") {
    const trackedNode = graph.nodes.get(tracked.id);
    if (trackedNode && trackedNode.depth >= 1) {
      camera.follow(framedPositionForNode(trackedNode, camera.pose.zoom));
    }
  }

  const nebulaBlend = fadeNebulae(state.value.activeNebulae, now, reducedMotion());
  const snapshot = makeSnapshot({
    nebulaBlend,
    graph,
    layout: layout(),
    state,
    camera,
    positionRoot,
    landmarks,
    orbit,
    routingMemory,
    now,
    transitionMix: transition ? transition.mix : 1,
  });
  lastVisibleSystems = snapshot.visibleSystems;
  lastSnapshot = snapshot;

  const astrolabeActive = Boolean(state.value.orbitEnabled) && !reducedMotion() && !document.hidden;
  const explicitTarget = resolveAstrolabeTarget(snapshot.level);
  const dynamicStatus = renderer.draw(snapshot, { now, astrolabeActive, explicitTarget, introMix });
  hud.updateCamera(snapshot);

  // Run full pipeline only while scene/orbit/labels/fades change; keep ambient cosmos at full native refresh rate when idle
  const needsFull = !introDone || moving || Boolean(transition) || nebulaBlend.animating
    || orbitStatus.animating || dynamicStatus.hasEdgeFade || dynamicStatus.labelsSettling || (wasMoving && !moving);
  if (needsFull) {
    invalidate();
  } else if (dynamicStatus.animating) {
    invalidateDynamic();
  } else if (!document.hidden && (!isReducedMotion || dynamicStatus.pointerSettling)) {
    invalidateAmbient();
  }

  if (introDone && !warmStarted) {
    warmStarted = true;
    renderer.scheduleWarmup(() => !camera.isMoving() && !transition && !document.hidden);
  }
}

function targetFolioObstruction(width, height) {
  if (sheet.dataset.open !== "true" || sheet.inert) return null;
  if (width <= 900) {
    if (sheet.dataset.kind === "menu") {
      return { left: 0, top: 86, right: width, bottom: height };
    }
    const h = Math.min(height * 0.46, 390);
    return { left: 0, top: Math.max(86, height - h), right: width, bottom: height };
  }
  const folioW = sheet.dataset.expanded === "true"
    ? Math.min(620, width * 0.5)
    : Math.min(416, width - 32);
  return {
    left: Math.max(0, width - folioW),
    top: 0,
    right: width,
    bottom: height,
  };
}

function measure() {
  const width = viewport.clientWidth;
  const height = viewport.clientHeight;
  const topPad = width < 840 ? 96 : 100;
  const bottomPad = width < 840 ? 82 : 88;
  const frameBox = {
    left: 28,
    top: topPad,
    right: Math.max(29, width - 28),
    bottom: Math.max(topPad + 1, height - bottomPad),
  };
  const obstruction = targetFolioObstruction(width, height);
  camera.measure({ width, height }, frameBox, obstruction);
}

function overviewBounds() {
  return boundsOf([...layout().overviewPositions.values()], 22);
}

function baseUnit() {
  return camera.fitUnit(overviewBounds());
}

function overviewUnit() {
  const bounds = overviewBounds();
  const unit = camera.fitUnit(bounds);
  const hasSidePanel = camera.area.right - camera.area.left < viewport.clientWidth - 90;
  return hasSidePanel ? camera.fitUnit(bounds, camera.area) : unit;
}

function locateHome(duration) {
  tracked = { kind: "home" };
  const bounds = overviewBounds();
  camera.locate(() => centerOf(bounds), 1, overviewUnit(), duration, { arc: false });
}

function home() {
  resetPhasesAtHome = true;
  state.close();
  state.change({ selected: null, hovered: null, activeNebulae: [] });
  state.clearFilters();
  measure();
  locateHome(740);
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
  const worldRadius = Math.max(9.5, geometry?.radius ?? 16);
  const desiredRadiusPx = safeSpan * 0.325;
  return clampZoom(desiredRadiusPx / Math.max(1e-4, worldRadius * unit), SYSTEM_FOCUS, 15.2);
}

function workSatelliteZoom(workNode, safeSpan, unit) {
  const geometry = geometries.get(workNode.personId);
  const orbitRing = geometry?.orbits.find(item => item.depth === 2 && item.nodeId === workNode.id);
  const satRadius = orbitRing?.radius ?? 3.4;
  const count = workNode.record.sections.length;
  const desiredRingPx = Math.min(safeSpan * 0.30, Math.max(118, 94 + count * 20));
  return clampZoom(desiredRingPx / Math.max(1e-4, satRadius * unit), 28, 62);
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

function lockFlightForNodes(nodes) {
  const personIds = [];
  const workIds = [];
  for (const node of nodes) {
    if (!node) continue;
    personIds.push(node.personId);
    if (node.kind === "work") workIds.push(node.id);
    if (node.workId) workIds.push(node.workId);
  }
  orbit.lockTransient("flight", personIds, workIds);
}

function framedPositionForNode(node, zoom) {
  const target = positionNode(node, zoom);
  // When focusing a section satellite, compose with subtle gravity toward its host work globe
  // so both the chosen section AND its parent work horological astrolabe remain balanced in view
  if (node.depth === 2 && node.workId) {
    const parentWork = graph.nodes.get(node.workId);
    if (parentWork) {
      return mixPoint(target, positionNode(parentWork, zoom), 0.36);
    }
  }
  return target;
}

function locateNode(id, duration, preserveHigher = false) {
  const node = graph.nodes.get(id);
  resetPhasesAtHome = false;
  lockFlightForNodes([node]);
  tracked = { kind: "node", id };
  camera.locate(zoom => framedPositionForNode(node, zoom), nodeZoom(node, preserveHigher), baseUnit(), duration, { arc: true });
}

function filtersFor(ids) {
  const { filters } = state.value;
  const systems = ids.map(id => graph.systems.get(id));
  return {
    era: systems.every(system => system.root.record.era === filters.era) ? filters.era : "",
    tradition: systems.every(system => system.traditions.some(member => member.traditionId === filters.tradition))
      ? filters.tradition : "",
  };
}

function selectNode(id, nested = false) {
  const previous = state.value.selected ? graph.nodes.get(state.value.selected) : null;
  const node = graph.nodes.get(id);
  lockFlightForNodes([node]);
  state.select(id, { kind: "node", id }, nested, filtersFor([node.personId]));
  measure();
  const preserveHigher = Boolean(
    previous
    && previous.personId === node.personId
    && focusTier(node) === focusTier(previous)
    && camera.pose.zoom <= idealNodeZoom(node) * 1.35,
  );
  locateNode(id, undefined, preserveHigher);
}

function selectEdge(id, nested = false) {
  const edge = graph.edges.get(id);
  const ep2 = graph.resolveEdgeEndpoints(edge, 2);
  lockFlightForNodes([graph.nodes.get(ep2.from), graph.nodes.get(ep2.to)]);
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
    camera.locate(zoom => positionNode(target, zoom), camera.pose.zoom, undefined, 580, { arc: false });
  } else {
    locateNode(tracked.id);
  }
}

function fitEdge(edge, duration) {
  const ep2 = graph.resolveEdgeEndpoints(edge, 2);
  lockFlightForNodes([graph.nodes.get(ep2.from), graph.nodes.get(ep2.to)]);
  const filters = filtersFor([edge.fromPerson, edge.toPerson]);
  if (Object.keys(filters).some(key => filters[key] !== state.value.filters[key])) state.change({ filters });
  measure();
  const unit = overviewUnit();
  let fit;
  for (const level of [2, 1, 0]) {
    const { from, to } = graph.resolveEdgeEndpoints(edge, level);
    if (level > Math.max(graph.nodes.get(from).depth, graph.nodes.get(to).depth)) continue;
    if (level === 0) {
      const points = [from, to].map(id => positionNode(graph.nodes.get(id), 1));
      const box = boundsOf(points, 28);
      const optimalZoom = clampZoom(camera.fitUnit(box, camera.area) / unit, 1.05, SYSTEM_ZOOM - 0.25);
      const zoomedPoints = [from, to].map(id => positionNode(graph.nodes.get(id), optimalZoom));
      fit = { point: centerOf(boundsOf(zoomedPoints, 16)), zoom: optimalZoom };
      break;
    }
    const zoom = level === 1 ? SYSTEM_ZOOM : SECTION_ZOOM;
    const points = [from, to].map(id => positionNode(graph.nodes.get(id), zoom));
    const box = boundsOf(points, 7);
    fit = { point: centerOf(box), zoom };
    if ((box.right - box.left) * zoom * unit <= camera.area.right - camera.area.left
      && (box.bottom - box.top) * zoom * unit <= camera.area.bottom - camera.area.top) break;
  }
  tracked = { kind: "edge", edge };
  camera.locate(() => fit.point, fit.zoom, unit, duration, { arc: true });
}

function fitPeople(ids, duration) {
  if (!ids.length) return locateHome(duration);
  const unit = overviewUnit();
  const positions = ids.map(id => layout().overviewPositions.get(id));
  const box = boundsOf(positions, 38);
  const zoom = Math.min(2.45, camera.fitUnit(box) / unit);
  tracked = { kind: "people", ids };
  camera.locate(() => centerOf(box), zoom, unit, duration, { arc: false });
}

function refocus(duration, { allowZoomAdapt = false } = {}) {
  if (!tracked) return invalidate();
  if (tracked.kind === "node") return locateNode(tracked.id, duration, !allowZoomAdapt);
  if (tracked.kind === "people") return fitPeople(tracked.ids, duration);
  if (tracked.kind === "edge") return fitEdge(tracked.edge, duration);
  if (tracked.kind === "edge-end") {
    const { id, zoom } = tracked;
    const target = graph.nodes.get(id);
    lockFlightForNodes([target]);
    return camera.locate(value => positionNode(target, value), zoom, baseUnit(), duration, { arc: false });
  }
  locateHome(duration);
}

function setEra(id) {
  state.change({ filters: { ...state.value.filters, era: id }, selected: null, hovered: null });
  measure();
  fitPeople(state.filterPeople().map(system => system.root.id));
}

function setTradition(id) {
  state.close();
  state.change({
    filters: { ...state.value.filters, tradition: id },
    hovered: null,
    selected: null,
  });
  measure();
  if (id) fitPeople(state.filterPeople().map(system => system.root.id));
  else locateHome();
}

function setMode(mode) {
  if (mode === state.value.mode) return;
  if (!reducedMotion()) {
    const source = layout();
    const prior = transition;
    const seeds = new Map();
    let idx = 0;
    for (const id of graph.systems.keys()) {
      seeds.set(id, ((idx * 37) % 100) / 100);
      idx++;
    }
    transition = {
      start: null,
      mix: 0,
      seeds,
      origin(id, zoom) {
        const position = rootPosition(source, id, zoom);
        if (!prior) return position;
        return curvedMix(prior.origin(id, zoom), position, prior.mix, prior.seeds.get(id) ?? 0.5);
      },
    };
  }
  state.change({ mode, activeNebulae: [], filters: { ...state.value.filters, era: "" }, hovered: null });
  measure();
  if (state.value.filters.tradition) fitPeople(state.filterPeople().map(system => system.root.id));
  else locateHome(840);
}

function zoom(multiplier, screen = centerOf(camera.area), duration = 230) {
  resetPhasesAtHome = false;
  tracked = null;
  camera.zoomBy(multiplier, screen, (world, before, after) => {
    let nearest;
    let distanceSq = Infinity;
    const people = state.filterPeople();
    for (let i = 0; i < people.length; i++) {
      const { root } = people[i];
      const point = positionRoot(root.id, before);
      const dx = world.x - point.x;
      const dy = world.y - point.y;
      const gapSq = dx * dx + dy * dy;
      if (gapSq < distanceSq) {
        distanceSq = gapSq;
        nearest = { id: root.id, point };
      }
    }
    if (!nearest) return { x: 0, y: 0 };
    const next = positionRoot(nearest.id, after);
    return { x: next.x - nearest.point.x, y: next.y - nearest.point.y };
  }, duration);
}

function reflowForSafeArea(duration = 460) {
  const prevArea = camera.area;
  const prevCenter = centerOf(prevArea);
  const prevSpan = Math.max(120, Math.min(prevArea.right - prevArea.left, prevArea.bottom - prevArea.top));
  const worldFocus = camera.unproject(prevCenter);

  measure();

  if (tracked) {
    refocus(duration, { allowZoomAdapt: true });
    return;
  }

  const nextArea = camera.area;
  const nextCenter = centerOf(nextArea);
  const nextSpan = Math.max(120, Math.min(nextArea.right - nextArea.left, nextArea.bottom - nextArea.top));
  const spanRatio = Math.max(0.74, Math.min(1.32, nextSpan / prevSpan));
  const shifted = Math.hypot(nextCenter.x - prevCenter.x, nextCenter.y - prevCenter.y) > 4
    || Math.abs(spanRatio - 1) > 0.04;
  if (shifted) {
    const nextZoom = clampZoom(camera.pose.zoom * Math.pow(spanRatio, 0.72), 0.9, MAX_ZOOM);
    camera.locate(() => worldFocus, nextZoom, camera.pose.unit, duration, { arc: false });
  } else {
    invalidate();
  }
}

function closePanel() {
  state.close();
  reflowForSafeArea(520);
}

function backPanel() {
  state.back();
  const entry = state.value.panel.at(-1);
  measure();
  if (entry?.kind === "node") locateNode(entry.id);
  else if (entry?.kind === "relation") {
    const edge = graph.edges.get(entry.id);
    const { from } = graph.resolveEdgeEndpoints(edge, semanticLevel(camera.pose.zoom));
    const target = graph.nodes.get(from);
    lockFlightForNodes([target]);
    tracked = { kind: "edge-end", id: from, zoom: camera.pose.zoom };
    camera.locate(zoom => positionNode(target, zoom), camera.pose.zoom, undefined, 580, { arc: false });
  } else reflowForSafeArea(520);
}

function onLayoutChange() {
  // Deterministic target safe-area computation lets the map smoothly glide and adapt zoom
  // in parallel with the CSS folio width transition (no waiting for transition end!)
  reflowForSafeArea(460);
}

/* ==========================================================================
   Keyboard-Accessible Visible Edge Navigator
   ========================================================================== */

function interactiveVisibleEdges() {
  if (!lastSnapshot) return [];
  return lastSnapshot.edges
    .filter(item => item.edge.kind !== "work-section" && (item.reveal ?? 1) > 0.15)
    .sort((a, b) => a.edge.id.localeCompare(b.edge.id));
}

function describeEdge(item) {
  const { edge, from, to } = item;
  const a = graph.nodes.get(from)?.label ?? "";
  const b = graph.nodes.get(to)?.label ?? "";
  const type = edge.type ?? (edge.kind === "theme-work" ? "问题与著作" : edge.label || "关联");
  return `${a} · ${type} · ${b}`;
}

function updateEdgeNavigator(step = 0) {
  if (!edgeNav) return;
  const list = interactiveVisibleEdges();
  if (!list.length) {
    navEdgeId = null;
    edgeNav.textContent = "当前视野暂无可交互关系连线";
    edgeNav.setAttribute("aria-label", edgeNav.textContent);
    return;
  }
  let idx = list.findIndex(item => item.edge.id === (navEdgeId || state.value.selected || state.value.hovered));
  if (idx < 0) idx = 0;
  else if (step) idx = (idx + step + list.length) % list.length;
  const chosen = list[idx];
  navEdgeId = chosen.edge.id;
  keyboardFocusId = navEdgeId;
  orbit.setKeyboardFocus(navEdgeId);
  if (state.value.hovered !== navEdgeId) state.change({ hovered: navEdgeId });
  const text = `可见关系 (${idx + 1}/${list.length})：${describeEdge(chosen)}`;
  edgeNav.textContent = text;
  edgeNav.setAttribute("aria-label", `${text}。按左右方向键切换，回车打开详情。`);
}

if (edgeNav) {
  edgeNav.addEventListener("focus", () => updateEdgeNavigator(0));
  edgeNav.addEventListener("blur", () => {
    if (keyboardFocusId === navEdgeId) {
      keyboardFocusId = null;
      orbit.setKeyboardFocus(null);
    }
    if (state.value.hovered === navEdgeId) state.change({ hovered: null });
    navEdgeId = null;
  });
  edgeNav.addEventListener("keydown", event => {
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      event.stopPropagation();
      updateEdgeNavigator(1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      updateEdgeNavigator(-1);
    } else if ((event.key === "Enter" || event.key === " ") && navEdgeId) {
      event.preventDefault();
      event.stopPropagation();
      selectEdge(navEdgeId);
    }
  });
}

const hud = createHud({
  graph,
  state,
  actions: {
    selectNode,
    selectEdge,
    locateNode,
    fitEdge,
    setEra,
    setTradition,
    setMode,
    home,
    zoom,
    closePanel,
    backPanel,
    onLayoutChange,
    onPreviewHover: id => {
      if (state.value.hovered !== id) state.change({ hovered: id });
    },
  },
});

const renderer = createRenderer({
  graph,
  viewport,
  invalidate,
  reducedMotion,
  skyStatic: document.getElementById("sky-static"),
  skyDynamic: document.getElementById("sky-dynamic"),
  onNode: id => selectNode(id),
  onEdge: id => selectEdge(id),
  onRegion: id => setTradition(id),
  onHover: id => {
    if (state.value.hovered !== id) state.change({ hovered: id });
  },
  onPointer: point => {
    orbit.setPointer(point);
    if (systemReveal(camera.pose.zoom) > 0.05 && state.value.orbitEnabled) {
      invalidate();
      return;
    }
    if (lastSnapshot && lastSnapshot.level === 0) {
      const nearStar = renderer.isNearLevel0Star(point);
      if (nearStar || lastNearStar) {
        lastNearStar = nearStar;
        invalidateDynamic();
      } else {
        invalidateAmbient();
      }
    }
  },
  onFocusNode: id => {
    keyboardFocusId = id;
    orbit.setKeyboardFocus(id);
    invalidate();
  },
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
  if (next.mode !== before.mode || next.activeNebulae !== before.activeNebulae || next.filters !== before.filters
    || next.selected !== before.selected || next.hovered !== before.hovered || next.mainOnly !== before.mainOnly
    || next.showDialogues !== before.showDialogues || next.orbitEnabled !== before.orbitEnabled
    || next.panel !== before.panel) invalidate();
});

document.addEventListener("visibilitychange", () => {
  orbit.setHidden(document.hidden);
  if (document.hidden) {
    if (frame) {
      cancelAnimationFrame(frame);
      frame = 0;
    }
    dirtyTier = 0;
  } else {
    invalidate();
  }
});

bindCameraInput(viewport, {
  zoom,
  home,
  setGestureActive: camera.setGestureActive,
  onInterrupt: () => {
    introDone = true;
    camera.stopMotion();
  },
  onDragRelease: (vx, vy) => {
    camera.startInertia(vx, vy);
  },
  pan(dx, dy) {
    resetPhasesAtHome = false;
    tracked = null;
    camera.pan(dx, dy);
  },
});

const resizing = new ResizeObserver(() => {
  measure();
  refocus(0, { allowZoomAdapt: true });
});
resizing.observe(viewport);

hud.update(state.value);
measure();
tracked = { kind: "home" };
camera.introSettle(overviewBounds(), overviewUnit());
