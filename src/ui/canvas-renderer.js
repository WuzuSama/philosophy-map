import { nodeLabels } from "../engine/graph-model.js";
import { inside } from "../engine/scene.js";

export const eras = [
  { id: "ancient", title: "古典时代", color: "#e6c18a" },
  { id: "medieval", title: "晚古与中世纪", color: "#db9f91" },
  { id: "renaissance", title: "文艺复兴", color: "#9fd1ae" },
  { id: "modern", title: "近代", color: "#91ccdf" },
  { id: "nineteenth", title: "十九世纪", color: "#ada8e8" },
  { id: "twentieth", title: "二十世纪", color: "#e3afd4" },
];
const colorByEra = new Map(eras.map(era => [era.id, era.color]));

export const lineStyles = {
  师承: { color: "#e4bb81" },
  承接: { color: "#b3c2ed" },
  回应: { color: "#8ed3db", dash: "4 5" },
  交往: { color: "#afd3a9", dash: "1 5" },
  "theme-work": { color: "#cbbacb" },
  "theme-relation": { color: "#b6bed6", dash: "4 5" },
  "work-section": { color: "#cbbacb", dash: "1 4" },
};

const svg = tag => document.createElementNS("http://www.w3.org/2000/svg", tag);
const dom = (tag, className) => Object.assign(document.createElement(tag), { className });
const svgClass = (element, value) => element.setAttribute("class", value);

function position(element, point) {
  element.style.setProperty("--x", point.x + "px");
  element.style.setProperty("--y", point.y + "px");
}

function sync(cache, items, key, create, update) {
  const remaining = new Set(cache.keys());
  for (const item of items) {
    const id = key(item);
    if (!cache.has(id)) cache.set(id, create(item));
    const element = cache.get(id);
    update(element, item);
    remaining.delete(id);
  }
  for (const id of remaining) {
    cache.get(id).remove();
    cache.delete(id);
  }
}

function drawSky(canvas, { width, height }) {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext("2d");
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  let seed = 61279;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const count = Math.max(110, Math.min(440, Math.round(width * height / 3150)));
  for (let index = 0; index < count; index++) {
    const x = random() * width;
    const y = random() * height;
    const strength = random();
    context.beginPath();
    context.fillStyle = "rgba(191,207,237," + (.11 + strength * .29) + ")";
    context.arc(x, y, strength > .96 ? 1.12 : .31 + strength * .51, 0, 2 * Math.PI);
    context.fill();
  }
}

export function createRenderer({ graph, viewport, sky, onNode, onEdge, onRegion, onHover, onBackground }) {
  const art = svg("svg");
  svgClass(art, "chart-art");
  const defs = svg("defs");
  const cloud = svg("radialGradient");
  cloud.id = "atlas-cloud";
  for (const [offset, opacity] of [["0%", ".16"], ["100%", "0"]]) {
    const stop = svg("stop");
    stop.setAttribute("offset", offset);
    stop.setAttribute("stop-color", "#acb9cf");
    stop.setAttribute("stop-opacity", opacity);
    cloud.append(stop);
  }
  defs.append(cloud);
  const clouds = svg("g");
  const wires = svg("g");
  const tracks = svg("g");
  art.append(defs, clouds, tracks, wires);
  const zones = dom("div", "chart-zones");
  const stars = dom("div", "chart-stars");
  const beyond = dom("div", "chart-beyond");
  const time = dom("div", "chart-time");
  time.setAttribute("aria-hidden", "true");
  viewport.append(art, zones, stars, beyond, time);
  viewport.addEventListener("click", event => {
    if (!event.target.closest("button,.edge-group")) onBackground();
  });

  const nodeElements = new Map();
  const edgeElements = new Map();
  const trackElements = new Map();
  const cloudElements = new Map();
  const zoneElements = new Map();
  const timeElements = new Map();
  const remoteElements = new Map();
  const domains = new Map(graph.data.layouts.structure.domains.map(domain => [domain.id, domain]));
  const overviewTraditions = new Set(graph.data.layouts.history.overviewTraditionIds);
  const compactTraditions = new Set(graph.data.layouts.history.compactTraditionIds);
  let lastSize = "";

  function nodeColor(node) {
    return node.record.color ?? colorByEra.get(graph.nodes.get(node.personId).record.era);
  }

  function makeNode(node) {
    const button = dom("button", "star-node star-" + node.kind);
    button.type = "button";
    button.dataset.nodeId = node.id;
    button.dataset.depth = node.depth;
    button.dataset.kind = node.kind;
    const owner = graph.nodes.get(node.personId).label;
    button.setAttribute("aria-label", node.depth ? owner + " · " + nodeLabels[node.kind] + " · " + node.label : node.label);
    button.style.setProperty("--tone", nodeColor(node));
    const visual = dom("span", "star-visual");
    const dot = dom("span", "star-dot node-symbol");
    dot.dataset.kind = node.kind;
    visual.append(dot);
    const label = dom("span", "star-label");
    label.setAttribute("aria-hidden", "true");
    const caption = dom("span", "star-name");
    caption.textContent = node.label;
    label.append(caption);
    button.append(visual, label);
    button.addEventListener("click", () => onNode(node.id));
    button.addEventListener("pointerenter", () => onHover(node.id));
    button.addEventListener("pointerleave", () => onHover(null));
    stars.append(button);
    return button;
  }

  function makeEdge({ edge }) {
    const group = svg("g");
    svgClass(group, "edge-group");
    group.dataset.edgeId = edge.id;
    const path = svg("path");
    svgClass(path, "connection");
    const hit = svg("path");
    svgClass(hit, "connection-hit");
    hit.setAttribute("stroke", "transparent");
    hit.setAttribute("stroke-width", "10");
    const arrow = svg("path");
    svgClass(arrow, "connection");
    const style = lineStyles[edge.kind === "history" ? edge.type : edge.kind];
    for (const item of [path, hit, arrow]) item.setAttribute("fill", "none");
    for (const item of [path, arrow]) item.setAttribute("stroke", style.color);
    if (style.dash) path.setAttribute("stroke-dasharray", style.dash);
    group.append(path, hit, arrow);
    if (edge.kind !== "work-section") {
      group.setAttribute("role", "button");
      group.setAttribute("tabindex", "0");
      const { from, to } = graph.resolveEdgeEndpoints(edge, edge.kind === "history" ? 2 : 1);
      const title = svg("title");
      title.textContent = edge.title ?? edge.label ?? [graph.nodes.get(from).label, edge.type ?? "关联", graph.nodes.get(to).label].join(" · ");
      group.append(title);
      group.setAttribute("aria-label", title.textContent);
      group.addEventListener("click", () => onEdge(edge.id));
      group.addEventListener("keydown", event => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        onEdge(edge.id);
      });
      group.addEventListener("pointerenter", () => onHover(edge.id));
      group.addEventListener("pointerleave", () => onHover(null));
    } else hit.remove();
    wires.append(group);
    return group;
  }

  function updateEdge(group, item) {
    const { a, b, edge } = item;
    group.dataset.strength = item.selected || item.highlighted ? "focus" : edge.kind === "history" ? "all" : "local";
    group.dataset.from = item.from;
    group.dataset.to = item.to;
    const curve = edge.kind === "history" ? .095 : .04;
    const c = { x: (a.x + b.x) / 2 - (b.y - a.y) * curve, y: (a.y + b.y) / 2 + (b.x - a.x) * curve };
    const path = `M ${a.x} ${a.y} Q ${c.x} ${c.y} ${b.x} ${b.y}`;
    group.children[0].setAttribute("d", path);
    if (edge.kind === "work-section") return;
    group.children[1].setAttribute("d", path);
    const angle = Math.atan2(b.y - c.y, b.x - c.x);
    const arrow = edge.kind === "history" && item.end === 1 && (item.highlighted || Math.hypot(b.x - a.x, b.y - a.y) > 32);
    const tip = { x: b.x - 7 * Math.cos(angle), y: b.y - 7 * Math.sin(angle) };
    const tail = offset => [tip.x - 5 * Math.cos(angle + offset), tip.y - 5 * Math.sin(angle + offset)].join(" ");
    group.children[2].setAttribute("d", arrow ? `M ${tail(.55)} L ${tip.x} ${tip.y} L ${tail(-.55)}` : "");
  }

  function labelNodes(snapshot) {
    const occupied = [];
    const priority = node => (node.selected ? 12 : 0) + (node.highlighted ? 8 : 0)
      + (node.kind === "person" ? node.landmark ? 6 : 3 : node.depth === snapshot.level ? 3 : 0);
    const ordered = [...snapshot.nodes].sort((a, b) => priority(b) - priority(a));
    for (const node of ordered) {
      const button = nodeElements.get(node.id);
      const width = Math.min(220, Math.max(28, Array.from(node.label).length * 13));
      const { x, y } = node.screen;
      const box = { left: x - width / 2, right: x + width / 2, top: y + 8, bottom: y + 24 };
      const show = inside({ x: box.left, y: box.top }, snapshot.area)
        && inside({ x: box.right, y: box.bottom }, snapshot.area)
        && !occupied.some(other => other.left < box.right && other.right > box.left
          && other.top < box.bottom && other.bottom > box.top);
      button.classList.toggle("has-label", show);
      if (show) occupied.push(box);
    }
  }

  function draw(snapshot) {
    const sizeKey = snapshot.size.width + "x" + snapshot.size.height;
    if (sizeKey !== lastSize) {
      drawSky(sky, snapshot.size);
      lastSize = sizeKey;
    }
    sync(nodeElements, snapshot.nodes, node => node.id, makeNode, (button, node) => {
      position(button, node.screen);
      button.classList.toggle("is-picked", node.selected);
      button.classList.toggle("is-link-endpoint", node.highlighted);
      button.classList.toggle("star-landmark", node.landmark && node.kind === "person");
      const limit = node.kind === "person" && !node.landmark ? 8 : 11;
      const footprint = node.kind === "work" ? Math.SQRT2 : 1;
      const diameter = Math.min(node.radius * 2 * snapshot.scale / footprint, limit);
      button.querySelector(".star-dot").style.setProperty("--symbol-size", Math.max(2, diameter) + "px");
      button.style.width = button.style.height = Math.max(10, diameter + 8) + "px";
    });
    labelNodes(snapshot);

    sync(edgeElements, snapshot.edges, item => item.edge.id, makeEdge, updateEdge);
    sync(trackElements, snapshot.orbits, item => item.nodeId + ":" + item.radius, () => {
      const orbit = svg("circle");
      orbit.setAttribute("fill", "none");
      orbit.setAttribute("stroke", "#b6bed6");
      orbit.setAttribute("stroke-opacity", ".15");
      tracks.append(orbit);
      return orbit;
    }, (orbit, item) => {
      orbit.setAttribute("cx", item.screen.x);
      orbit.setAttribute("cy", item.screen.y);
      orbit.setAttribute("r", item.radius * snapshot.scale);
    });

    sync(cloudElements, snapshot.regions, region => region.id, () => {
      const polygon = svg("polygon");
      svgClass(polygon, "region-cloud");
      polygon.setAttribute("fill", "url(#atlas-cloud)");
      clouds.append(polygon);
      return polygon;
    }, (polygon, region) => polygon.setAttribute("points", region.outline.map(p => p.x + "," + p.y).join(" ")));

    const labelTraditions = snapshot.size.width < 800 ? compactTraditions : overviewTraditions;
    const shownRegions = snapshot.regions.filter(region => inside(region.center, snapshot.area, -24)
      && (region.kind === "domain" || region.active || labelTraditions.has(region.id)));
    const spreadLabels = [];
    for (const region of shownRegions) {
      const previous = spreadLabels.find(entry => Math.abs(entry.center.x - region.center.x) < 82
        && Math.abs(entry.center.y - region.center.y) < 24);
      if (!previous || region.kind === "domain" || region.active) spreadLabels.push(region);
    }
    sync(zoneElements, spreadLabels, region => region.id, region => {
      const button = dom("button", "zone-label");
      button.type = "button";
      button.textContent = region.label;
      button.addEventListener("click", () => onRegion(region.kind, region.id));
      zones.append(button);
      return button;
    }, (button, region) => {
      button.style.setProperty("--tone", domains.get(region.id)?.tone ?? "#d9b77e");
      position(button, { x: region.center.x, y: region.center.y - 29 });
      button.setAttribute("aria-pressed", String(region.active));
    });

    time.style.setProperty("--time-y", snapshot.size.height - 70 + "px");
    time.hidden = !snapshot.ticks.length;
    let lastX = -Infinity;
    const ticks = snapshot.ticks.filter(tick => {
      if (tick.x - lastX < 47) return false;
      lastX = tick.x;
      return true;
    });
    sync(timeElements, ticks, tick => tick.label, tick => {
      const mark = dom("span", "year-mark");
      mark.textContent = tick.label;
      time.append(mark);
      return mark;
    }, (mark, tick) => position(mark, { x: tick.x, y: snapshot.size.height - 70 }));

    sync(remoteElements, snapshot.remotes, item => item.node.id, ({ node }) => {
      const button = dom("button", "beyond-node");
      button.type = "button";
      button.textContent = node.label;
      button.title = graph.nodes.get(node.personId).label + " · " + node.label;
      button.style.setProperty("--tone", nodeColor(node));
      button.addEventListener("click", () => onNode(node.id));
      beyond.append(button);
      return button;
    }, (button, item) => {
      const x = Math.max(snapshot.area.left + 45, Math.min(snapshot.area.right - 45, item.screen.x));
      position(button, { x, y: item.screen.y });
    });
  }

  return { draw };
}
