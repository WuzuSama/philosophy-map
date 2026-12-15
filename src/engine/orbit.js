import { expandMix, orbitHandoff, sectionReveal, semanticLevel, systemReveal } from "./camera.js";
import { inside } from "./scene.js";

const TAU = 2 * Math.PI;
const DAMPING_SECONDS = 0.095;
const STOP_THRESHOLD = 0.004;

export function createOrbitController({ graph, reducedMotion = () => false }) {
  const personAngles = new Map();
  const workAngles = new Map();
  const personSpeedFactor = new Map();
  const workSpeedFactor = new Map();
  const transient = new Map();
  const hardPeople = new Set();
  const hardWorks = new Set();
  const hoverPeople = new Set();
  const hoverWorks = new Set();
  const seenPeople = new Set();
  const seenWorks = new Set();
  let keyboardFocus = null;
  let hidden = false;
  let previous = null;

  function stop() {
    personSpeedFactor.clear();
    workSpeedFactor.clear();
    previous = null;
  }

  function resetPhases() {
    stop();
    personAngles.clear();
    workAngles.clear();
  }

  function lockNode(id, { allowPersonOrbit = false, allowWorkSatOrbit = false } = {}) {
    const node = graph.nodes.get(id);
    if (!node) return;
    if (node.depth === 0 && allowPersonOrbit) return;
    // Allow works & expanded sections to keep moving smoothly along their parent person's orbit
    // (the camera seamlessly co-orbits tracked works/sections, while hover immediately brakes for clicking!)
    if (node.kind === "work" && allowWorkSatOrbit) {
      if (!node.record.sections?.length) hardWorks.add(node.id);
      return;
    }
    if (node.depth === 2 && allowWorkSatOrbit) {
      return;
    }
    hardPeople.add(node.personId);
    if (node.kind === "work") hardWorks.add(node.id);
    if (node.workId) hardWorks.add(node.workId);
  }

  function lockTarget(id, options) {
    const edge = graph.edges.get(id);
    if (edge) {
      const endpoints = edge.endpoints?.[2] ?? edge;
      lockNode(endpoints.from);
      lockNode(endpoints.to);
    } else {
      lockNode(id, options);
    }
  }

  function step(now, { layout, state, camera, visibleSystems, activeHoveredEdge }) {
    const { zoom, unit } = camera.pose;
    const value = state.value;
    if (!value.orbitEnabled || reducedMotion() || hidden || systemReveal(zoom) <= 0.05
      || camera.isMoving() || camera.isGestureActive()) {
      stop();
      return { phaseChanged: false, animating: false };
    }
    const dt = previous === null ? 0 : Math.min(0.05, Math.max(0, (now - previous) / 1000));
    previous = now;
    const decay = Math.exp(-dt / DAMPING_SECONDS);
    const q = orbitHandoff(zoom);
    const level = semanticLevel(zoom);
    const scale = expandMix(zoom) * zoom * unit;
    const sectionScale = scale * (0.25 + 0.75 * sectionReveal(zoom));
    const screen = { left: 0, top: 0, right: camera.size.width, bottom: camera.size.height };
    let animating = false;
    let phaseChanged = false;
    hardPeople.clear();
    hardWorks.clear();
    hoverPeople.clear();
    hoverWorks.clear();
    seenPeople.clear();
    seenWorks.clear();

    // Clicking a philosopher star lets their themes & works keep orbiting;
    // clicking a deep work lets its chapter satellites keep orbiting in Level 2.
    // Specific themes, chapters, edges, and keyboard-focused targets lock cleanly.
    const panel = value.panel.at(-1);
    if (panel?.kind === "node" || panel?.kind === "relation") {
      lockTarget(panel.id, { allowPersonOrbit: true, allowWorkSatOrbit: true });
    } else if (graph.edges.has(value.selected)) {
      lockTarget(value.selected);
    }
    lockTarget(keyboardFocus, { allowPersonOrbit: true, allowWorkSatOrbit: true });
    for (const { personIds, workIds } of transient.values()) {
      for (const id of personIds) hardPeople.add(id);
      for (const id of workIds) lockNode(id);
    }

    // Hovering any orbiting node (theme/work/section) or any edge smoothly brakes its system
    const hovered = activeHoveredEdge?.edge ?? activeHoveredEdge ?? value.hovered;
    const hoveredEdge = typeof hovered === "string" ? graph.edges.get(hovered) : hovered;
    if (hoveredEdge) {
      const { from, to } = hoveredEdge.endpoints?.[level] ?? hoveredEdge;
      for (const id of [from, to]) {
        const node = graph.nodes.get(id);
        if (!node) continue;
        hoverPeople.add(node.personId);
        if (node.kind === "work") hoverWorks.add(node.id);
        if (node.workId) hoverWorks.add(node.workId);
      }
    } else if (typeof hovered === "string") {
      const hoveredNode = graph.nodes.get(hovered);
      if (hoveredNode && hoveredNode.depth >= 1) {
        hoverPeople.add(hoveredNode.personId);
        if (hoveredNode.kind === "work") hoverWorks.add(hoveredNode.id);
        if (hoveredNode.workId) hoverWorks.add(hoveredNode.workId);
      }
    }

    const reading = hardPeople.size > 0 || hoverPeople.size > 0;

    function advance(id, angles, factors, target, omega, locked) {
      if (locked || omega === 0) {
        factors.delete(id);
        return;
      }
      const before = factors.get(id) ?? 0;
      const after = target + (before - target) * decay;
      if (!target && after < STOP_THRESHOLD) {
        factors.delete(id);
        return;
      }
      factors.set(id, after);
      animating = true;
      const elapsed = target * dt + (before - target) * DAMPING_SECONDS * (1 - decay);
      if (elapsed > 0) {
        angles.set(id, ((angles.get(id) ?? 0) + omega * elapsed) % TAU);
        phaseChanged = true;
      }
    }

    for (const system of visibleSystems) {
      const { personId, screen: center, radius, works } = system;
      const anyWorkOnScreen = works.some(w => inside(w.screen, screen, 160));
      if (!inside(center, screen, radius + 96) && !anyWorkOnScreen) continue;
      seenPeople.add(personId);
      const geometry = layout.systems.get(personId);
      const worldR = geometry.workOrbitRadius || geometry.themeOrbitRadius || 10;
      // Continuous Keplerian motion across ALL zoom scales:
      // smoothly transitions from 9.2 px/s at Level 1 to a dignified 5.0 px/s at Level 2 so works NEVER freeze when sections expand!
      const targetPxPerSec = 9.2 * (1 - q) + 7.2 * q;
      const personOmega = Math.min(0.068, targetPxPerSec / Math.max(1, worldR * scale));
      const hover = hoverPeople.has(personId);
      const factor = reading && !hardPeople.has(personId) && !hover ? 0.55 : 1;
      advance(personId, personAngles, personSpeedFactor, hover ? 0 : factor,
        personOmega, hardPeople.has(personId));

      for (const work of works) {
        const { workId } = work;
        seenWorks.add(workId);
        const satelliteR = geometry.workMeta.get(workId).satelliteRadius * sectionScale;
        const omega = Math.min(0.075, 5.5 / Math.max(1, satelliteR)) * q;
        const workHover = hover || hoverWorks.has(workId);
        // Gentle calm pace (0.45x) when reading a specific chapter so epicycles stay alive without distracting
        const readingChild = panel?.kind === "node" && graph.nodes.get(panel.id)?.workId === workId;
        const satFactor = workHover ? 0 : (readingChild ? 0.45 : factor);
        advance(workId, workAngles, workSpeedFactor, satFactor,
          omega, hardWorks.has(workId));
      }
    }

    function forgetInvisible(ids, visible) {
      for (const id of ids.keys()) {
        if (!visible.has(id)) ids.delete(id);
      }
    }
    forgetInvisible(personSpeedFactor, seenPeople);
    forgetInvisible(workSpeedFactor, seenWorks);
    return { phaseChanged, animating };
  }

  return {
    getPersonAngle: id => personAngles.get(id) ?? 0,
    getWorkAngle: id => workAngles.get(id) ?? 0,
    getPersonSpeed: id => personSpeedFactor.get(id) ?? 0,
    setPointer() {},
    setHidden(value) {
      hidden = Boolean(value);
      if (hidden) stop();
    },
    setKeyboardFocus(id) {
      keyboardFocus = id;
    },
    lockTransient(reason, personIds = [], workIds = []) {
      const people = new Set(personIds);
      const works = new Set(workIds);
      for (const id of works) {
        const node = graph.nodes.get(id);
        if (node) people.add(node.personId);
        workSpeedFactor.delete(id);
      }
      for (const id of people) personSpeedFactor.delete(id);
      transient.set(reason, { personIds: people, workIds: works });
    },
    unlockTransient(reason) {
      transient.delete(reason);
    },
    resetPhases, step,
  };
}
