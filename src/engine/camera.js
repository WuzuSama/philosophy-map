import { mixPoint } from "./layout.js";

export const SYSTEM_ZOOM = 5.4;
export const SECTION_ZOOM = 24;
export const SYSTEM_FOCUS = 6.2;
export const MAX_ZOOM = 90;
const MIN_ZOOM = 0.85;

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smooth = t => t * t * (3 - 2 * t);
const easeOutCubic = t => 1 - (1 - t) ** 3;
const easeInOutQuint = t => (t < 0.5 ? 16 * t ** 5 : 1 - (-2 * t + 2) ** 5 / 2);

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
    left: Math.max(frame.left, obstruction.left - 14),
    top: Math.max(frame.top, obstruction.top - 14),
    right: Math.min(frame.right, obstruction.right + 14),
    bottom: Math.min(frame.bottom, obstruction.bottom + 14),
  };
  if (overlap.right <= overlap.left || overlap.bottom <= overlap.top) return frame;
  const candidates = [
    { ...frame, right: overlap.left },
    { ...frame, left: overlap.right },
    { ...frame, bottom: overlap.top },
    { ...frame, top: overlap.bottom },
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
  let inertia = null;
  let gestureActive = false;

  function setGestureActive(active) {
    if (gestureActive === Boolean(active)) return;
    gestureActive = Boolean(active);
    if (gestureActive) {
      inertia = null;
    }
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

  function fly(next, duration = 680, easing = "quint", { arc = false } = {}) {
    inertia = null;
    if (!duration || reducedMotion()) {
      flight = null;
      pose = next;
    } else {
      let dipZoom = null;
      if (arc) {
        const startScale = pose.zoom * pose.unit;
        const endScale = next.zoom * next.unit;
        const worldDist = Math.hypot(next.x - pose.x, next.y - pose.y);
        const screenDist = worldDist * Math.min(startScale, endScale);
        // Gentle van Wijk & Nuij style parabolic zoom-dip when traveling across distant star systems
        if (screenDist > Math.max(size.width, size.height) * 0.65 && Math.min(pose.zoom, next.zoom) > 2.2) {
          const factor = clamp(1 / (1 + screenDist / (Math.max(size.width, size.height) * 1.45)), 0.28, 0.82);
          dipZoom = Math.max(1.25, Math.min(pose.zoom, next.zoom) * factor);
        }
      }
      flight = {
        from: { ...pose },
        to: next,
        start: performance.now(),
        duration,
        easing,
        dipZoom,
      };
    }
    invalidate();
  }

  function startInertia(vx, vy) {
    if (reducedMotion()) return;
    const speed = Math.hypot(vx, vy);
    if (speed < 45) return;
    flight = null;
    inertia = {
      vx: clamp(vx, -2400, 2400),
      vy: clamp(vy, -2400, 2400),
      last: performance.now(),
    };
    invalidate();
  }

  function stopMotion() {
    flight = null;
    inertia = null;
  }

  function tick(now) {
    if (flight) {
      const t = clamp((now - flight.start) / flight.duration, 0, 1);
      const fraction = flight.easing === "out"
        ? easeOutCubic(t)
        : flight.easing === "quint"
          ? easeInOutQuint(t)
          : smooth(t);
      const { from, to, dipZoom } = flight;
      const baseZoom = from.zoom * (to.zoom / from.zoom) ** fraction;
      let zoom = baseZoom;
      if (dipZoom !== null) {
        const bell = Math.sin(Math.PI * fraction);
        const logBase = Math.log(baseZoom);
        const logDip = Math.log(dipZoom);
        zoom = Math.exp(logBase + (logDip - logBase) * bell * bell * 0.72);
      }
      const unit = from.unit * (to.unit / from.unit) ** fraction;
      pose = { ...mixPoint(from, to, fraction), zoom, unit };
      if (t === 1) flight = null;
      return Boolean(flight);
    }

    if (inertia) {
      const dt = clamp((now - inertia.last) / 1000, 0, 0.05);
      inertia.last = now;
      const scale = pose.zoom * pose.unit;
      pose = {
        ...pose,
        x: pose.x - (inertia.vx * dt) / scale,
        y: pose.y - (inertia.vy * dt) / scale,
      };
      const damping = Math.exp(-dt * 5.8);
      inertia.vx *= damping;
      inertia.vy *= damping;
      if (Math.hypot(inertia.vx, inertia.vy) < 12) {
        inertia = null;
        return false;
      }
      return true;
    }

    return false;
  }

  function measure(dimensions, nextFrame, obstruction) {
    size = dimensions;
    frame = nextFrame;
    area = safeArea(frame, obstruction);
  }

  function fitUnit(bounds, box = frame) {
    return Math.min(
      Math.max(1, box.right - box.left - 56) / Math.max(1, bounds.right - bounds.left),
      Math.max(1, box.bottom - box.top - 56) / Math.max(1, bounds.bottom - bounds.top),
    );
  }

  function locate(positionAtZoom, zoom, unit = pose.unit, duration = 760, { arc = true } = {}) {
    const target = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    const dest = centered(positionAtZoom(target), target, unit);
    const travel = Math.hypot(dest.x - pose.x, dest.y - pose.y) * Math.min(pose.zoom, target) * unit;
    const zoomRatio = Math.abs(Math.log(Math.max(0.01, target / pose.zoom)));
    const adaptive = duration === 0
      ? 0
      : clamp(Math.round(460 + zoomRatio * 155 + Math.min(480, travel * 0.24)), 420, 1120);
    fly(dest, duration === undefined ? adaptive : duration, "quint", { arc });
  }

  function zoomBy(multiplier, screen, shiftAnchor, duration = 240) {
    inertia = null;
    const base = flight ? flight.to : pose;
    const targetZoom = clamp(base.zoom * multiplier, MIN_ZOOM, MAX_ZOOM);
    if (Math.abs(targetZoom - base.zoom) < 1e-4) return;
    const world = unproject(screen, base);
    const shift = shiftAnchor(world, base.zoom, targetZoom);
    const target = centered({ x: world.x + shift.x, y: world.y + shift.y }, targetZoom, base.unit, screen);
    fly(target, duration, "out", { arc: false });
  }

  function pan(dx, dy) {
    flight = null;
    inertia = null;
    const scale = pose.zoom * pose.unit;
    pose = { ...pose, x: pose.x - dx / scale, y: pose.y - dy / scale };
    invalidate();
  }

  function follow(worldPoint) {
    if (flight || inertia || gestureActive) return;
    pose = centered(worldPoint, pose.zoom, pose.unit);
  }

  function introSettle(bounds, unit) {
    if (reducedMotion()) {
      const dest = centered(centerOf(bounds), 1, unit);
      fly(dest, 0);
      return;
    }
    const start = centered(centerOf(bounds), 0.91, unit);
    pose = start;
    const dest = centered(centerOf(bounds), 1, unit);
    fly(dest, 1150, "out", { arc: false });
  }

  return {
    isMoving: () => Boolean(flight || inertia),
    isGestureActive: () => gestureActive,
    setGestureActive,
    startInertia,
    stopMotion,
    introSettle,
    measure,
    fitUnit,
    project,
    unproject,
    locate,
    follow,
    zoomBy,
    pan,
    tick,
    get pose() { return pose; },
    get size() { return size; },
    get area() { return area; },
  };
}

export function bindCameraInput(viewport, {
  zoom, pan, home, setGestureActive = () => {}, onDragRelease = () => {}, onInterrupt = () => {},
}) {
  const contacts = new Map();
  let suppressClick = false;
  let previous;
  let wheelTimer;
  let velX = 0;
  let velY = 0;
  let lastMoveTime = 0;

  function updateGesture() {
    setGestureActive(Boolean(wheelTimer || contacts.size && suppressClick));
  }

  function gesture() {
    const [a, b] = contacts.values();
    return b ? {
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
      gap: Math.hypot(a.x - b.x, a.y - b.y),
    } : a;
  }

  let viewportBox = null;
  function refreshViewportBox() {
    viewportBox = viewport.getBoundingClientRect();
  }
  if (typeof ResizeObserver !== "undefined") {
    const boxObserver = new ResizeObserver(refreshViewportBox);
    boxObserver.observe(viewport);
  }
  window.addEventListener("scroll", refreshViewportBox, { passive: true });
  window.addEventListener("resize", refreshViewportBox, { passive: true });

  function local(event) {
    if (!viewportBox) refreshViewportBox();
    return { x: event.clientX - viewportBox.left, y: event.clientY - viewportBox.top };
  }

  viewport.addEventListener("wheel", event => {
    event.preventDefault();
    onInterrupt();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(() => {
      wheelTimer = null;
      updateGesture();
    }, 170);
    updateGesture();
    const step = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? viewport.clientHeight : 1;
    const factor = Math.exp(clamp(-event.deltaY * step * 0.00155, -0.36, 0.36));
    zoom(factor, local(event), 230);
  }, { passive: false });

  viewport.addEventListener("pointerdown", event => {
    if (event.button !== 0) return;
    onInterrupt();
    if (!contacts.size) {
      suppressClick = false;
      velX = 0;
      velY = 0;
      lastMoveTime = performance.now();
    }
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
    const now = performance.now();
    const dt = Math.max(0.008, (now - lastMoveTime) / 1000);
    lastMoveTime = now;
    if (contacts.size === 1) {
      velX = velX * 0.55 + (dx / dt) * 0.45;
      velY = velY * 0.55 + (dy / dt) * 0.45;
    } else {
      velX = 0;
      velY = 0;
    }
    pan(dx, dy);
    if (next.gap && previous.gap) zoom(next.gap / previous.gap, next, 0);
    previous = next;
  });

  function release(event) {
    const wasDraggingSingle = suppressClick && contacts.size === 1 && (performance.now() - lastMoveTime < 90);
    contacts.delete(event.pointerId);
    updateGesture();
    if (wasDraggingSingle) {
      onDragRelease(velX, velY);
    }
    velX = 0;
    velY = 0;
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
    const arrows = { ArrowLeft: [72, 0], ArrowRight: [-72, 0], ArrowUp: [0, 72], ArrowDown: [0, -72] };
    if (Object.hasOwn(arrows, event.key)) pan(...arrows[event.key]);
    else if (event.key === "+" || event.key === "=") zoom(1.42, undefined, 280);
    else if (event.key === "-") zoom(1 / 1.42, undefined, 280);
    else if (event.key === "Home") home();
    else return;
    event.preventDefault();
  });
}
