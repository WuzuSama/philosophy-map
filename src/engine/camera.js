import { mixPoint } from "./layout.js";

export const SYSTEM_ZOOM = 5.4;
export const SECTION_ZOOM = 24;
export const SYSTEM_FOCUS = 6.2;
export const MAX_ZOOM = 90;
const MIN_ZOOM = 1;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = t => t * t * (3 - 2 * t);
const easeOutCubic = t => 1 - (1 - t) ** 3;

export function semanticLevel(zoom) {
  if (zoom >= SECTION_ZOOM) return 2;
  return zoom >= SYSTEM_ZOOM ? 1 : 0;
}

export function orbitHandoff(zoom) {
  return smooth(clamp((zoom - 18) / (SECTION_ZOOM - 18), 0, 1));
}

export function expandMix(zoom) {
  return smooth(clamp((zoom - 2.2) / (SYSTEM_ZOOM - 2.2), 0, 1));
}

// Continuous opacity/scale reveal curves so celestial tiers bloom smoothly instead of popping.
export function overviewFade(zoom) {
  return 1 - smooth(clamp((zoom - 2.4) / (4.8 - 2.4), 0, 1));
}

export function systemReveal(zoom) {
  return smooth(clamp((zoom - 3.0) / (5.6 - 3.0), 0, 1));
}

export function sectionReveal(zoom) {
  return smooth(clamp((zoom - 18.0) / (26.0 - 18.0), 0, 1));
}

export const centerOf = box => ({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 });

export function safeArea(frame, obstruction) {
  if (!obstruction) return frame;
  const overlap = {
    left: Math.max(frame.left, obstruction.left - 12),
    top: Math.max(frame.top, obstruction.top - 12),
    right: Math.min(frame.right, obstruction.right + 12),
    bottom: Math.min(frame.bottom, obstruction.bottom + 12),
  };
  if (overlap.right <= overlap.left || overlap.bottom <= overlap.top) return frame;
  const candidates = [
    { ...frame, right: overlap.left }, { ...frame, left: overlap.right },
    { ...frame, bottom: overlap.top }, { ...frame, top: overlap.bottom },
  ];
  return candidates.sort((a, b) =>
    (b.right - b.left) * (b.bottom - b.top) - (a.right - a.left) * (a.bottom - a.top))[0];
}

export function createCamera(invalidate, { reducedMotion = () => false } = {}) {
  let size = { width: 1, height: 1 };
  let area = { left: 0, top: 0, right: 1, bottom: 1 };
  let frame = area;
  let pose = { x: 0, y: 0, zoom: 1, unit: 1 };
  let flight = null;
  let gestureActive = false;

  function setGestureActive(active) {
    if (gestureActive === Boolean(active)) return;
    gestureActive = Boolean(active);
    invalidate();
  }

  const project = (point, view = pose) => ({
    x: (point.x - view.x) * view.zoom * view.unit + size.width / 2,
    y: (point.y - view.y) * view.zoom * view.unit + size.height / 2,
  });
  const unproject = (point, view = pose) => ({
    x: view.x + (point.x - size.width / 2) / (view.zoom * view.unit),
    y: view.y + (point.y - size.height / 2) / (view.zoom * view.unit),
  });

  function centered(world, zoom, unit, screen = centerOf(area)) {
    const offset = unproject(screen, { x: 0, y: 0, zoom, unit });
    return { x: world.x - offset.x, y: world.y - offset.y, zoom, unit };
  }

  function fly(next, duration = 420, easing = "smooth") {
    if (!duration || reducedMotion()) {
      flight = null;
      pose = next;
    } else {
      flight = { from: { ...pose }, to: next, start: performance.now(), duration, easing };
    }
    invalidate();
  }

  function tick(now) {
    if (!flight) return false;
    const t = clamp((now - flight.start) / flight.duration, 0, 1);
    const fraction = flight.easing === "out" ? easeOutCubic(t) : smooth(t);
    const { from, to } = flight;
    const between = key => from[key] * (to[key] / from[key]) ** fraction;
    pose = { ...mixPoint(from, to, fraction), zoom: between("zoom"), unit: between("unit") };
    if (t === 1) flight = null;
    return Boolean(flight);
  }

  function measure(dimensions, nextFrame, obstruction) {
    size = dimensions;
    frame = nextFrame;
    area = safeArea(frame, obstruction);
  }

  function fitUnit(bounds, box = frame) {
    return Math.min(
      Math.max(1, box.right - box.left - 36) / Math.max(1, bounds.right - bounds.left),
      Math.max(1, box.bottom - box.top - 36) / Math.max(1, bounds.bottom - bounds.top),
    );
  }

  function locate(positionAtZoom, zoom, unit = pose.unit, duration = 460) {
    const target = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    fly(centered(positionAtZoom(target), target, unit), duration, "smooth");
  }

  function zoomBy(multiplier, screen, shiftAnchor, duration = 220) {
    // Accumulate smoothly from active flight target so rapid wheel ticks feel fluid instead of jerky.
    const base = flight ? flight.to : pose;
    const targetZoom = clamp(base.zoom * multiplier, MIN_ZOOM, MAX_ZOOM);
    if (Math.abs(targetZoom - base.zoom) < 1e-4) return;
    const world = unproject(screen, base);
    const shift = shiftAnchor(world, base.zoom, targetZoom);
    const target = centered({ x: world.x + shift.x, y: world.y + shift.y }, targetZoom, base.unit, screen);
    fly(target, duration, "out");
  }

  function pan(dx, dy) {
    const scale = pose.zoom * pose.unit;
    fly({ ...pose, x: pose.x - dx / scale, y: pose.y - dy / scale }, 0);
  }

  return {
    isMoving: () => Boolean(flight), isGestureActive: () => gestureActive, setGestureActive,
    measure, fitUnit, project, unproject, locate, zoomBy, pan, tick,
    get pose() { return pose; },
    get size() { return size; },
    get area() { return area; },
  };
}

export function bindCameraInput(viewport, { zoom, pan, home, setGestureActive = () => {} }) {
  const contacts = new Map();
  let suppressClick = false;
  let previous;
  let wheelTimer;

  function updateGesture() {
    setGestureActive(Boolean(wheelTimer || contacts.size && suppressClick));
  }

  function gesture() {
    const [a, b] = contacts.values();
    return b ? {
      x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, gap: Math.hypot(a.x - b.x, a.y - b.y),
    } : a;
  }

  function local(event) {
    const box = viewport.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  viewport.addEventListener("wheel", event => {
    event.preventDefault();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      wheelTimer = null;
      updateGesture();
    }, 160);
    updateGesture();
    const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    // Gentle logarithmic wheel factor with smooth eased glide
    const factor = Math.exp(clamp(-event.deltaY * step * .00165, -.38, .38));
    zoom(factor, local(event), 210);
  }, { passive: false });

  viewport.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    if (!contacts.size) suppressClick = false;
    contacts.set(event.pointerId, local(event));
    if (contacts.size > 1) suppressClick = true;
    updateGesture();
    previous = gesture();
  });

  viewport.addEventListener("pointermove", event => {
    const contact = contacts.get(event.pointerId);
    if (!contact) return;
    contacts.set(event.pointerId, local(event));
    const next = gesture();
    const dx = next.x - previous.x;
    const dy = next.y - previous.y;
    if (!suppressClick && Math.hypot(dx, dy) < 5) return;
    suppressClick = true;
    updateGesture();
    if (!viewport.hasPointerCapture(event.pointerId)) viewport.setPointerCapture(event.pointerId);
    pan(dx, dy);
    if (next.gap && previous.gap) zoom(next.gap / previous.gap, next, 0);
    previous = next;
  });

  function release(event) {
    contacts.delete(event.pointerId);
    updateGesture();
    previous = gesture();
  }

  viewport.addEventListener("pointerup", release);
  viewport.addEventListener("pointercancel", release);
  viewport.addEventListener("lostpointercapture", release);
  viewport.addEventListener("pointerleave", event => {
    if (!viewport.hasPointerCapture(event.pointerId)) release(event);
  });
  viewport.addEventListener("click", event => {
    if (!suppressClick || event.detail === 0 && !event.pointerType) return;
    suppressClick = false;
    event.stopImmediatePropagation();
  }, true);

  viewport.addEventListener("keydown", event => {
    const arrows = { ArrowLeft: [65, 0], ArrowRight: [-65, 0], ArrowUp: [0, 65], ArrowDown: [0, -65] };
    if (Object.hasOwn(arrows, event.key)) pan(...arrows[event.key]);
    else if (event.key === "+" || event.key === "=") zoom(1.42, undefined, 260);
    else if (event.key === "-") zoom(1 / 1.42, undefined, 260);
    else if (event.key === "Home") home();
    else return;
    event.preventDefault();
  });
}
