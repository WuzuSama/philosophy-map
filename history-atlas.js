(() => {
  "use strict";

  const SVG = "http://www.w3.org/2000/svg";
  const eras = [
    { id: "ancient", title: "古典时代", color: "#e6c18a" },
    { id: "medieval", title: "晚古与中世纪", color: "#db9f91" },
    { id: "renaissance", title: "文艺复兴", color: "#9fd1ae" },
    { id: "modern", title: "近代", color: "#91ccdf" },
    { id: "nineteenth", title: "十九世纪", color: "#ada8e8" },
    { id: "twentieth", title: "二十世纪", color: "#e3afd4" },
  ];
  const eraById = new Map(eras.map(era => [era.id, era]));
  const lineStyles = new Map([
    ["师承", { color: "#e4bb81", name: "teacher" }],
    ["承接", { color: "#b3c2ed", name: "inherit" }],
    ["回应", { color: "#8ed3db", name: "reply", dash: "4 5" }],
    ["交往", { color: "#afd3a9", name: "exchange", dash: "1 5" }],
    ["主题与作品", { color: "#cbbacb", name: "branch" }],
    ["相关问题", { color: "#b6bed6", name: "related", dash: "4 5" }],
    ["同题对读", { color: "#b9b5da", name: "compare", dash: "4 5" }],
  ]);
  const years = [[-650, 0], [-600, .036], [-300, .165], [1, .218], [400, .275], [1000, .326],
    [1400, .385], [1600, .495], [1700, .615], [1800, .75], [1900, .91], [1930, .964], [1960, 1]];
  const yearMarks = [-500, -300, 1, 600, 1000, 1400, 1500, 1600, 1700, 1800, 1900, 1950];
  const altYearMarks = [-500, 1, 1000, 1500, 1700, 1900];
  const atlasLayout = window.philosophyAtlasLayout || { schoolLanes: {} };
  const landmarkIds = new Set(("socrates plato aristotle epicurus augustine aquinas machiavelli erasmus " +
    "descartes locke hume kant hegel marx nietzsche frege husserl wittgenstein heidegger sartre beauvoir").split(" "));
  const overviewSchools = [
    "前苏格拉底哲学", "毕达哥拉斯传统", "埃利亚学派", "智者传统",
    "苏格拉底传统", "柏拉图传统", "亚里士多德传统", "古代原子论",
    "伊壁鸠鲁学派", "斯多葛学派", "皮浪主义", "新柏拉图主义",
    "教父哲学", "阿拉伯语逍遥学传统", "伊斯兰凯拉姆", "中世纪犹太哲学", "经院哲学",
    "文艺复兴人文主义", "共和主义", "怀疑主义传统", "理性主义", "经验主义",
    "社会契约传统", "启蒙思想", "德国观念论", "马克思主义传统",
    "分析哲学", "现象学", "存在主义", "实用主义", "精神分析", "女性主义思想",
  ];
  const compactSchools = [
    "柏拉图传统", "亚里士多德传统", "经院哲学", "理性主义",
    "经验主义", "分析哲学", "现象学", "存在主义",
  ];
  const overviewEdges = new Set(("socrates:plato plato:aristotle democritus:epicurus epicurus:lucretius " +
    "plotinus:augustine avicenna:aquinas erasmus:thomas-more machiavelli:guicciardini descartes:spinoza " +
    "locke:berkeley berkeley:hume hume:kant kant:fichte fichte:schelling kant:hegel hegel:marx " +
    "schopenhauer:nietzsche frege:russell russell:wittgenstein husserl:heidegger heidegger:sartre " +
    "peirce:james james:dewey leibniz:nietzsche nietzsche:foucault marx:engels marx:lukacs " +
    "engels:lenin freud:lacan saussure:lacan levi-strauss:derrida freud:marcuse foucault:butler").split(" "));
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const home = () => ({ x: .5, y: .5, z: 1, v: 1 });
  const zoomLimits = [5.3, 17.5, 52];
  const detailScales = [1, 6.7, 23, 78];
  const nodeKindsByLevel = [
    [["author", "人物"]],
    [["topic", "主题"]],
    [["work", "作品"]],
    [["volume", "分卷"], ["chapter", "章段"]],
  ];
  const kindLabels = new Map(nodeKindsByLevel.flat());
  const maxZoom = 150;
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  const nodeClearance = [[.0095, .012], [.0085, .011], [.0024, .0035], [.001, .00145]];

  function shiftBox(box, x, y) {
    return { left: box.left + x, right: box.right + x, top: box.top + y, bottom: box.bottom + y };
  }

  function extentOf(points) {
    const xs = points.map(point => point.x), ys = points.map(point => point.y);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }

  function placeGroup(anchor, box, neighbors, horizontalWeight = 1) {
    // Each neighbor excludes a rectangle of positions for this group's anchor.
    const blocked = neighbors.map(other => ({
      left: other.left - box.right, right: other.right - box.left,
      top: other.top - box.bottom, bottom: other.bottom - box.top,
    }));
    const free = (x, y) => blocked.every(other => x <= other.left + 1e-9 || x >= other.right - 1e-9 ||
      y <= other.top + 1e-9 || y >= other.bottom - 1e-9);
    if (free(anchor.x, anchor.y)) return anchor;

    // A nearest free position lies at an edge or a corner of an excluded rectangle.
    const xs = [anchor.x, ...blocked.flatMap(other => [other.left, other.right])];
    const ys = [anchor.y, ...blocked.flatMap(other => [other.top, other.bottom])];
    let best, nearest = Infinity;
    for (const x of xs) {
      for (const y of ys) {
        const distance = ((x - anchor.x) * horizontalWeight) ** 2 + (y - anchor.y) ** 2;
        if (distance >= nearest || !free(x, y)) continue;
        best = { x, y };
        nearest = distance;
      }
    }
    return best;
  }

  function studyLayout(roots, byParent, preserveRootPositions = false) {
    function family(node) {
      const [x, y] = nodeClearance[node.depth];
      const bounds = { left: -x, right: x, top: -y, bottom: y };
      const neighbors = [{ ...bounds }];
      const positions = new Map([[node.id, { x: 0, y: 0 }]]);
      for (const child of byParent.get(node.id) || []) {
        const group = family(child);
        const at = placeGroup({ x: child.x - node.x, y: child.y - node.y }, group.bounds, neighbors);
        const extent = shiftBox(group.bounds, at.x, at.y);
        neighbors.push(extent);
        bounds.left = Math.min(bounds.left, extent.left);
        bounds.right = Math.max(bounds.right, extent.right);
        bounds.top = Math.min(bounds.top, extent.top);
        bounds.bottom = Math.max(bounds.bottom, extent.bottom);
        for (const [id, point] of group.positions) positions.set(id, { x: point.x + at.x, y: point.y + at.y });
      }
      return { positions, bounds };
    }

    const positions = new Map(), neighbors = [];
    if (preserveRootPositions) {
      for (const root of roots) {
        const group = family(root);
        for (const [id, point] of group.positions) {
          positions.set(id, { x: point.x + root.x, y: point.y + root.y });
        }
      }
      return positions;
    }
    for (const root of [...roots].sort((a, b) => b.rank - a.rank)) {
      const group = family(root);
      const at = placeGroup(root, group.bounds, neighbors, 1.35);
      neighbors.push(shiftBox(group.bounds, at.x, at.y));
      for (const [id, point] of group.positions) positions.set(id, { x: point.x + at.x, y: point.y + at.y });
    }
    return positions;
  }

  function studyMix(pose) {
    const start = 3.7, end = zoomLimits[0] * .965;
    const t = clamp((Math.min(pose.z, pose.v) - start) / (end - start), 0, 1);
    return t * t * (3 - 2 * t);
  }

  function clipLine(a, b, box) {
    const dx = b.x - a.x, dy = b.y - a.y;
    let first = 0, last = 1;
    for (const [start, delta, min, max] of [[a.x, dx, box.left, box.right], [a.y, dy, box.top, box.bottom]]) {
      if (!delta) {
        if (start < min || start > max) return null;
        continue;
      }
      const entry = (min - start) / delta, exit = (max - start) / delta;
      first = Math.max(first, Math.min(entry, exit));
      last = Math.min(last, Math.max(entry, exit));
      if (first > last) return null;
    }
    return { a: { x: a.x + dx * first, y: a.y + dy * first }, b: { x: a.x + dx * last, y: a.y + dy * last } };
  }

  function layoutScales(pose) {
    const { z, v } = pose;
    const shorter = Math.min(z, v);
    if (shorter >= 1) return pose;

    // Ease out the fitted aspect ratio as the shorter axis approaches overview spacing.
    const zoom = Math.max(z, v);
    const start = Math.max(1.25, .9 * zoom / shorter);
    const progress = clamp((zoom - 1) / (start - 1), 0, 1);
    const remaining = progress * progress * (3 - 2 * progress);
    const restored = 1 - (1 - shorter) * remaining;
    return { z: Math.max(z, restored), v: Math.max(v, restored) };
  }

  const html = (tag, name, text) => {
    const item = document.createElement(tag);
    if (name) item.className = name;
    if (text) item.textContent = text;
    return item;
  };
  function svg(tag, attributes = {}) {
    const item = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(attributes)) item.setAttribute(key, value);
    return item;
  }
  function yearPosition(year) {
    const upper = years.findIndex(([value]) => value >= year);
    if (upper < 0) return 1;
    if (upper === 0) return 0;
    const [start, x] = years[upper - 1];
    const [end, next] = years[upper];
    return x + (next - x) * (year - start) / (end - start);
  }
  function edgeLabel(edge, byId) {
    const a = byId.get(edge.from).name;
    const b = byId.get(edge.to).name;
    if (edge.type === "师承") return b + "师从" + a;
    if (edge.type === "回应") return b + "回应" + a;
    if (edge.type === "承接") return b + "承接" + a;
    return a + "与" + b + "的交往";
  }
  function historicalScene(data, taxonomy) {
    const people = [...data.people].sort((a, b) => a.born - b.born || a.id.localeCompare(b.id));
    const byId = new Map(people.map(person => [person.id, person]));
    const schoolPeers = new Map();
    for (const [title, school] of taxonomy.schools) {
      const primaryIds = [...school.members.keys()].filter(id => taxonomy.primary(id)?.school.title === title);
      const peerIds = primaryIds.length ? primaryIds : [...school.members.keys()];
      schoolPeers.set(title, peerIds.map(id => byId.get(id)).filter(Boolean)
        .sort((a, b) => a.born - b.born || a.id.localeCompare(b.id)));
    }
    function traditionLane(person) {
      const school = taxonomy.primary(person.id)?.school;
      const lane = atlasLayout.schoolLanes[school?.title];
      if (lane === undefined) return person.atlasY ?? .24 + (Math.abs(person.born) % 7) * .095;
      const peers = schoolPeers.get(school.title) || [];
      const index = peers.findIndex(peer => peer.id === person.id);
      const spread = Math.min(.024, Math.max(0, peers.length - 1) * .004);
      const offset = peers.length > 1 && index >= 0 ? (index / (peers.length - 1) - .5) * spread : 0;
      return clamp(lane + offset, .025, .975);
    }
    const nodes = people.map(person => ({
      id: person.id, label: person.name, sub: person.dates,
      title: [person.name, person.dates, taxonomy.label(person.id)].filter(Boolean).join(" · "),
      x: yearPosition(person.born), y: traditionLane(person),
      kind: landmarkIds.has(person.id) ? "landmark" : "person",
      tone: eraById.get(person.era).color,
      rank: landmarkIds.has(person.id) ? 9 : 1,
      era: person.era,
    }));
    const edges = data.edges.map((edge, index) => ({
      ...edge, id: edge.from + ":" + edge.to, a: edge.from, b: edge.to,
      name: edgeLabel(edge, byId), arrow: true,
      curve: edge.type === "回应" ? -.16 : (index % 2 === 0 ? .10 : -.10),
      main: overviewEdges.has(edge.from + ":" + edge.to),
    }));
    const regions = Array.from(taxonomy.schools.values(), (school, i) => {
      const ids = [...school.members.keys()];
      const primary = ids.filter(id => taxonomy.primary(id)?.school.title === school.title);
      const base = primary.length ? primary : ids;
      const overviewRank = overviewSchools.indexOf(school.title);
      return {
        id: school.title, label: school.title, ids, base,
        group: school.group, kind: school.kind, description: school.description, source: school.source,
        tone: eraById.get(byId.get(base[0]).era).color,
        rank: overviewRank >= 0 ? 50 - overviewRank : i % 7,
      };
    });
    return { id: "history", nodes, edges, regions, byId };
  }

  function drawSky(canvas, width, height) {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    let seed = 61279;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0, count = Math.round(clamp(width * height / 3150, 110, 440)); i < count; i++) {
      const x = random() * width, y = random() * height;
      const strength = random();
      const size = strength > .96 ? 1.12 : .31 + strength * .51;
      context.beginPath();
      context.fillStyle = "rgba(191,207,237," + (.11 + strength * .29) + ")";
      context.arc(x, y, size, 0, 2 * Math.PI);
      context.fill();
    }
  }

  function createChart({ viewport, sky, onNode, onRegion, onEdge, onZoom, onHome, onBackground, onView }) {
    const layers = svg("svg", { class: "chart-art" });
    const defs = svg("defs");
    const markerBase = svg("defs");
    const halos = svg("g", { "aria-hidden": "true" });
    const wires = svg("g");
    layers.append(markerBase, defs, halos, wires);
    const zoneLabels = html("div", "chart-zones");
    const stars = html("div", "chart-stars");
    const pointers = html("div", "chart-beyond");
    const time = html("div", "chart-time");
    time.hidden = true;
    const yearBadge = html("span", "year-caption", "生年 · 分段刻度");
    const tickMarks = new Map(yearMarks.map(year => {
      const mark = html("span", "year-mark", year < 0 ? "前" + -year : String(year));
      mark.hidden = true;
      time.append(mark);
      return [year, mark];
    }));
    time.append(yearBadge);
    viewport.replaceChildren(layers, zoneLabels, stars, pointers, time);
    for (const style of lineStyles.values()) {
      const marker = svg("marker", {
        id: "arrow-" + style.name, viewBox: "0 0 8 8", refX: "7", refY: "4",
        markerWidth: "8", markerHeight: "8", orient: "auto", markerUnits: "userSpaceOnUse",
      });
      marker.append(svg("path", { d: "M 0 1 L 7 4 L 0 7 L 1.5 4 Z", fill: style.color }));
      markerBase.append(marker);
    }
    const measure = document.createElement("canvas").getContext("2d");
    const metrics = new Map();
    const nodeParts = new Map(), regionParts = new Map(), edgeParts = new Map();
    const held = new Map();
    const transitions = new Map();
    let presented = new WeakSet(), lastRegionLabels = new Set();
    let frameTime = 0, hasDrawn = false, animate = false, redraw = false;
    let scene, sceneExtent, studyPositions;
    let lens = { members: new Set(), bright: new Set(), picked: new Set(), endpoints: new Set(), edges: new Map(), regions: [] };
    let frame = null, pose = home(), motion = null, gesture = null;
    let request = 0, settleTimer = 0, labelsDirty = true, lastZoom = 0, suppressClick = false;
    let view = { level: 0, authorId: null, topicId: null, objectId: null }, viewKey = "";
    let hierarchy, pendingFocus, locatedId, zoomAnchor;
    let lastVisible = new Set(), lastWires = new Set(), lastBeacons = new Set();
    let lastRegions = new Set();

    function bounds() {
      return { left: 12, right: frame.width - 12, top: frame.top, bottom: frame.axis - 21 };
    }
    function inside(point, pad = 0) {
      const b = bounds();
      return point && point.x >= b.left - pad && point.x <= b.right + pad
        && point.y >= b.top - pad && point.y <= b.bottom + pad;
    }
    function worldPosition(node, camera, mix = studyMix(camera)) {
      const base = frame?.compact && node.mobile ? node.mobile : node;
      const study = studyPositions.get(node.id);
      if (!study || !mix) return base;
      return { x: base.x + (study.x - base.x) * mix, y: base.y + (study.y - base.y) * mix };
    }
    function position(node, camera = pose, mix = studyMix(camera)) {
      const p = worldPosition(node, camera, mix);
      const { z, v } = layoutScales(camera);
      return {
        x: frame.left + frame.w * (.5 + (p.x - camera.x) * z),
        y: frame.top + frame.h * (.5 + (p.y - camera.y) * v),
      };
    }
    function place(node, x, y) {
      node.style.setProperty("--x", x.toFixed(2) + "px");
      node.style.setProperty("--y", y.toFixed(2) + "px");
    }
    function setDisplayed(element, shown) {
      if (element.namespaceURI !== SVG) element.hidden = !shown;
      else if (shown) element.removeAttribute("display");
      else element.setAttribute("display", "none");
    }
    function appearance(transition) {
      const t = clamp((frameTime - transition.start) / transition.duration, 0, 1);
      return transition.from + (transition.to - transition.from) * t * t * (3 - 2 * t);
    }
    function show(element, shown) {
      if (presented.has(element) === shown) return;
      if (shown) presented.add(element);
      else presented.delete(element);
      if (!shown && document.activeElement === element) viewport.focus({ preventScroll: true });
      element.toggleAttribute("data-leaving", !shown);
      if (element.namespaceURI !== SVG) element.inert = !shown;
      else if (element.getAttribute("role") === "button") element.setAttribute("aria-hidden", String(!shown));

      const prior = transitions.get(element);
      const from = prior ? appearance(prior) : Number(!shown);
      const to = Number(shown);
      if (!animate || Math.abs(to - from) < .01) {
        transitions.delete(element);
        element.style.removeProperty("--appearance");
        setDisplayed(element, shown);
        return;
      }
      setDisplayed(element, true);
      element.style.setProperty("--appearance", from);
      transitions.set(element, { from, to, start: frameTime, duration: Math.max(55, (shown ? 210 : 165) * Math.abs(to - from)) });
    }
    function updateTransitions(plotMoved) {
      for (const [element, transition] of transitions) {
        if (!animate || frameTime >= transition.start + transition.duration) {
          element.style.removeProperty("--appearance");
          setDisplayed(element, Boolean(transition.to));
          transitions.delete(element);
          continue;
        }
        element.style.setProperty("--appearance", appearance(transition).toFixed(3));
        if (!plotMoved || transition.to) continue;
        if (element.parentNode === stars) {
          const point = position(nodeParts.get(element.dataset.node).node);
          place(element, point.x, point.y);
        } else if (element.parentNode === wires) {
          const part = edgeParts.get(element.dataset.edge);
          const a = position(scene.nodesById.get(part.edge.a));
          const b = position(scene.nodesById.get(part.edge.b));
          const segment = clipLine(a, b, bounds());
          setDisplayed(element, Boolean(segment && traceWire(part, segment.a, segment.b, !inside(a), !inside(b))));
        }
      }
    }
    function textSize(text, font) {
      const key = font + "|" + text;
      if (!metrics.has(key)) {
        if (measure) measure.font = font + ' "Microsoft YaHei", "PingFang SC", sans-serif';
        metrics.set(key, Math.ceil((measure?.measureText(text).width ?? text.length * 14) + 10));
      }
      return metrics.get(key);
    }
    function assignScene(next) {
      const animateSwitch = hasDrawn && !reduced();
      const previousPose = animateSwitch ? { ...pose } : home();
      scene = next;
      const levels = [0, 1, 2, 3].map(depth => scene.nodes.filter(node => node.depth === depth));
      const byParent = new Map();
      for (const node of scene.nodes) {
        if (!node.parentId) continue;
        if (!byParent.has(node.parentId)) byParent.set(node.parentId, []);
        byParent.get(node.parentId).push(node);
      }
      hierarchy = { levels, byParent, roots: levels[0].filter(node => node.expandable) };
      studyPositions = studyLayout(levels[0], byParent, scene.mode === "structure");
      sceneExtent = { left: 0, right: 1, top: 0, bottom: 1 };
      transitions.clear();
      presented = new WeakSet();
      lastVisible = new Set();
      lastWires = new Set();
      lastBeacons = new Set();
      lastRegions = new Set();
      lastRegionLabels = new Set();
      hasDrawn = false;
      time.hidden = true;
      [...tickMarks.values()].forEach(mark => { mark.hidden = true; });
      time.style.removeProperty("--appearance");
      locatedId = null;
      motion = null;
      clearTimeout(settleTimer);
      pose = previousPose;
      for (const collection of [nodeParts, regionParts, edgeParts]) collection.clear();
      for (const layer of [defs, halos, wires, zoneLabels, stars, pointers]) layer.replaceChildren();
      for (const node of scene.nodes) {
        const study = studyPositions.get(node.id) || node;
        sceneExtent.left = Math.min(sceneExtent.left, node.x, study.x);
        sceneExtent.right = Math.max(sceneExtent.right, node.x, study.x);
        sceneExtent.top = Math.min(sceneExtent.top, node.y, study.y);
        sceneExtent.bottom = Math.max(sceneExtent.bottom, node.y, study.y);
        const button = html("button", "star-node star-" + node.kind);
        button.type = "button";
        button.dataset.node = node.id;
        button.dataset.depth = node.depth;
        if (node.depth === 0) button.dataset.person = node.id;
        button.hidden = true;
        const kind = node.depth ? node.kind : "author";
        const kindLabel = kindLabels.get(kind);
        const stepLabel = node.stepNumber ? "第 " + node.stepNumber + " 步" : "";
        const parent = scene.nodesById.get(node.parentId);
        const level = ["第 " + (node.depth + 1) + " 层", kindLabel, stepLabel, parent && "属于" + parent.label]
          .filter(Boolean).join(" · ");
        button.title = [node.title, level, node.hoverPreview || node.preview].filter(Boolean).join("\n");
        button.setAttribute("aria-label", node.title);
        button.setAttribute("aria-description", [level, node.hoverPreview || node.preview].filter(Boolean).join("。"));
        button.setAttribute("aria-pressed", "false");
        button.style.setProperty("--tone", node.tone);
        const name = html("span", "star-name", node.label);
        const date = html("small", "star-date", node.sub);
        const caption = html("span", "star-caption");
        if (node.depth) caption.append(html("span", "star-type", stepLabel || kindLabel));
        caption.append(name);
        const label = html("span", "star-label");
        label.append(caption, date);
        const visual = html("span", "star-visual");
        const dot = html("span", "node-symbol star-dot");
        dot.dataset.kind = kind;
        visual.append(dot, label);
        button.append(visual);
        button.addEventListener("click", () => onNode(node.id));
        stars.append(button);
        nodeParts.set(node.id, { node, button, label, date });
        const beyond = html("button", "beyond-node", node.label);
        beyond.type = "button";
        beyond.hidden = true;
        beyond.dataset.node = node.id;
        const beyondLabel = node.depth ? scene.nodesById.get(node.authorId).label + " · " + node.title : node.title;
        beyond.title = [beyondLabel, node.hoverPreview || node.preview].filter(Boolean).join("\n");
        beyond.setAttribute("aria-label", "定位 " + beyondLabel);
        beyond.style.setProperty("--tone", node.tone);
        beyond.addEventListener("click", () => onNode(node.id));
        pointers.append(beyond);
        nodeParts.get(node.id).beyond = beyond;
      }
      for (const [i, region] of scene.regions.entries()) {
        const id = "halo-" + i;
        const fade = svg("radialGradient", { id });
        fade.append(svg("stop", { offset: 0, "stop-color": region.tone, "stop-opacity": .17 }),
          svg("stop", { offset: .48, "stop-color": region.tone, "stop-opacity": .075 }),
          svg("stop", { offset: 1, "stop-color": region.tone, "stop-opacity": 0 }));
        defs.append(fade);
        const studyRegion = region.labelOnMap === false;
        const shape = region.shape === "hull" ? "path" : studyRegion ? "ellipse" : "rect";
        const cloud = svg(shape, { fill: "url(#" + id + ")", class: "region-cloud" });
        const rim = svg(shape, { stroke: region.tone, class: "region-rim", fill: "none" });
        const group = svg("g", { class: "region-group", display: "none" });
        if (studyRegion) group.classList.add("study-region");
        if (region.kind) group.classList.add(region.kind);
        if (region.kind === "domain") group.classList.add("domain-region");
        group.append(cloud, rim);
        halos.append(group);
        const label = html("button", "zone-label", region.label);
        label.type = "button";
        label.hidden = true;
        label.dataset.region = region.id;
        label.style.setProperty("--tone", region.tone);
        label.title = [region.group, region.kind, region.description].filter(Boolean).join(" · ");
        label.addEventListener("click", () => onRegion(region.id));
        zoneLabels.append(label);
        regionParts.set(region.id, { region, group, cloud, rim, label });
      }
      for (const edge of scene.edges) {
        const style = lineStyles.get(edge.type);
        const group = svg("g", { class: "edge-group", display: "none" });
        if (!edge.structure) {
          group.setAttribute("role", "button");
          group.setAttribute("tabindex", "-1");
          group.setAttribute("aria-label", edge.name);
        } else group.setAttribute("aria-hidden", "true");
        group.dataset.edge = edge.id;
        const path = svg("path", { class: "connection", stroke: edge.tone || style.color, fill: "none" });
        if (style.dash) path.setAttribute("stroke-dasharray", style.dash);
        const hit = svg("path", { class: "connection-hit", fill: "none", stroke: "transparent", "stroke-width": 14 });
        const title = svg("title");
        title.textContent = edge.name;
        group.append(title, path);
        if (!edge.structure) group.append(hit);
        group.addEventListener("click", () => onEdge(edge.id));
        group.addEventListener("keydown", event => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          event.stopPropagation();
          onEdge(edge.id);
        });
        wires.append(group);
        edgeParts.set(edge.id, { edge, group, path, hit, style });
      }
      resize();
      if (animateSwitch) flight(home(), 440);
      else paintSoon(true);
    }
    function setLens(value) {
      const toolbarChanged = Boolean(lens.comparison) !== Boolean(value.comparison);
      lens = value;
      for (const [id, part] of nodeParts) {
        part.button.classList.toggle("is-context", !lens.members.has(id) && !lens.bright.has(id));
        part.button.classList.toggle("is-muted", lens.picked.size > 0 && !lens.bright.has(id));
        part.button.classList.toggle("is-picked", lens.picked.has(id));
        part.button.setAttribute("aria-pressed", String(lens.picked.has(id)));
      }
      for (const [id, part] of regionParts) part.label.setAttribute("aria-pressed", String(id === lens.activeRegion));
      if (toolbarChanged) resize();
      paintSoon(true);
    }
    function resize() {
      if (!scene) return;
      const width = viewport.clientWidth, height = viewport.clientHeight;
      if (!width || !height) return;
      if (frame?.width !== width || frame?.height !== height) {
        drawSky(sky, width, height);
        layers.setAttribute("viewBox", "0 0 " + width + " " + height);
      }
      const compact = width <= 760;
      const hasTimeline = scene?.mode !== "structure";
      const axis = height - (compact ? (hasTimeline ? 69 : 43) : (hasTimeline ? 82 : 55));
      const toolbar = lens.comparison ? (compact ? 49 : 58) : 0;
      const mapNavigation = document.querySelector(".map-navigation");
      const navBottom = mapNavigation ? Math.ceil(mapNavigation.getBoundingClientRect().bottom + 20) : 152;
      const header = Math.max(compact ? (width <= 380 ? 178 : 154) : 152, navBottom);
      const top = Math.min(header + toolbar, height * (toolbar ? .43 : .36));
      const bottom = axis - 31;
      const left = compact ? 24 : Math.max(47, width * .048);
      frame = { width, height, compact, axis,
        left, top, w: Math.max(35, width - 2 * left), h: Math.max(55, bottom - top) };
      viewport.style.setProperty("--time-y", axis + "px");
      paintSoon(true);
    }
    function paintSoon(layout = false) {
      labelsDirty ||= layout;
      redraw = true;
      queueFrame();
    }
    function queueFrame() {
      if (!request) request = requestAnimationFrame(renderFrame);
    }
    function constrain(next) {
      const { z, v } = next;
      const { left, right, top, bottom } = sceneExtent;
      function center(value, scale, min, max) {
        // Keep the overview framed and let detail views center on nodes at the edges.
        const detail = clamp((scale - 1) / (zoomLimits[0] - 1), 0, 1);
        const inset = Math.min(.5, .5 / scale) * (1 - detail);
        return clamp(value, inset + min * detail, 1 - inset + (max - 1) * detail);
      }
      return { z, v, x: center(next.x, z, left, right), y: center(next.y, v, top, bottom) };
    }
    function flight(next, duration = 390) {
      const target = constrain(next);
      locatedId = next.locatedId;
      pendingFocus = null;
      zoomAnchor = null;
      clearTimeout(settleTimer);
      if (reduced() || !duration) {
        pose = target;
        motion = null;
        paintSoon(true);
        return;
      }
      motion = { from: { ...pose }, target, start: performance.now(), duration };
      paintSoon();
    }
    function renderFrame(now) {
      request = 0;
      frameTime = now;
      const motionDisabled = reduced();
      animate = hasDrawn && !motionDisabled;
      const plotMoved = redraw || Boolean(motion);
      redraw = false;
      if (motion) {
        const { from, target, start, duration } = motion;
        const t = motionDisabled ? 1 : clamp((now - start) / duration, 0, 1);
        const easing = 1 - Math.pow(1 - t, 3);
        for (const key of ["x", "y", "z", "v"]) pose[key] = from[key] + (target[key] - from[key]) * easing;
        if (t === 1) {
          motion = null;
          labelsDirty = true;
        }
      }
      if (plotMoved && frame && scene) {
        const reflowLabels = labelsDirty;
        labelsDirty = false;
        draw(reflowLabels);
        hasDrawn = true;
      }
      updateTransitions(plotMoved);
      if (motion || transitions.size) queueFrame();
    }
    function nearest(nodes, points, previous) {
      const located = points.get(locatedId);
      const anchor = inside(located) ? located : zoomAnchor || { x: frame.left + frame.w / 2, y: frame.top + frame.h / 2 };
      let best, distance = Infinity;
      for (const node of nodes || []) {
        const at = points.get(node.id) || position(node);
        if (!inside(at, 31)) continue;
        const dx = (at.x - anchor.x) / frame.w, dy = (at.y - anchor.y) / frame.h;
        const score = Math.hypot(dx, dy) - (node.id === previous ? .025 : 0);
        if (score < distance) {
          best = node;
          distance = score;
        }
      }
      return best;
    }
    function expand(points) {
      const scale = Math.min(pose.z, pose.v);
      let level = 0;
      for (const [index, limit] of zoomLimits.entries()) {
        if (scale >= limit * (view.level > index ? .965 : 1)) level = index + 1;
      }
      const { levels, roots } = hierarchy;
      const mix = studyMix(pose);
      for (let depth = 0; depth <= level; depth++) {
        for (const node of levels[depth]) {
              points.set(node.id, position(node, pose, mix));
        }
      }
      // Resolve branches from their visible descendants when the parent is past the viewport.
      const atObject = level === 3 ? nearest([...levels[2], ...levels[3]], points, view.objectId) : null;
      const objectId = atObject?.depth === 3 ? atObject.parentId : atObject?.id;
      const atTopic = !objectId && level >= 2 ? nearest([...levels[1], ...levels[2]], points, view.topicId) : null;
      const topicId = atObject?.topicId || atTopic?.topicId;
      const atAuthor = !topicId && level > 0 ? nearest([...roots, ...levels[1]], points, view.authorId) : null;
      const authorId = atObject?.authorId || atTopic?.authorId || atAuthor?.authorId;
      const target = scene.mode === "structure" && locatedId && scene.nodesById.get(locatedId);
      const next = target && level && Math.min(target.depth + 1, 3) === level
        ? { level, authorId: target.authorId || target.id,
            topicId: level >= 2 ? target.topicId || (target.depth === 1 ? target.id : undefined) : undefined,
            objectId: level === 3 ? target.id : undefined }
        : { level, authorId, topicId, objectId };
      const key = [level, next.authorId, next.topicId, next.objectId].join("|");
      const changed = key !== viewKey;
      if (changed) {
        view = next;
        viewKey = key;
        onView?.(view);
      }
      const eligible = new Set(points.keys());
      for (const id of lens.endpoints) {
        if (!eligible.has(id)) points.set(id, position(scene.nodesById.get(id), pose, mix));
      }
      return { eligible, changed };
    }
    function draw(reflowLabels) {
      const points = new Map();
      const { eligible, changed } = expand(points);
      const visible = new Set();
      for (const [id, at] of points) {
        if (!inside(at, 2)) continue;
        const part = nodeParts.get(id);
        visible.add(id);
        show(part.button, true);
        part.button.classList.toggle("is-link-endpoint", lens.endpoints.has(id));
        place(part.button, at.x, at.y);
      }
      let membershipChanged = visible.size !== lastVisible.size;
      for (const id of lastVisible) {
        if (visible.has(id)) continue;
        show(nodeParts.get(id).button, false);
        membershipChanged = true;
      }
      lastVisible = visible;
      const activeRegions = drawRegions(points);
      const beacons = drawConnections(points, eligible, visible);
      show(time, !view.level && scene?.mode !== "structure");
      if (!view.level && scene?.mode !== "structure") drawTime();
      if (reflowLabels || changed || membershipChanged) placeLabels(points, activeRegions, beacons);
      if (!motion && pendingFocus) {
        if (visible.has(pendingFocus)) nodeParts.get(pendingFocus).button.focus({ preventScroll: true });
        pendingFocus = null;
      }
      const zoom = Math.round(Math.max(pose.z, pose.v) * 100);
      if (zoom !== lastZoom) {
        onZoom(zoom);
        lastZoom = zoom;
      }
    }
    function roundedHullPath(points, padding) {
      const sorted = [...new Map(points.map(point => [
        point.x.toFixed(1) + ":" + point.y.toFixed(1), { x: point.x, y: point.y }
      ])).values()].sort((a, b) => a.x - b.x || a.y - b.y);
      if (sorted.length === 1) {
        const p = sorted[0], rx = padding * 1.35, ry = padding;
        return "M " + (p.x - rx) + " " + p.y + " A " + rx + " " + ry + " 0 1 0 " +
          (p.x + rx) + " " + p.y + " A " + rx + " " + ry + " 0 1 0 " + (p.x - rx) + " " + p.y + " Z";
      }
      if (sorted.length === 2) {
        const [a, b] = sorted, dx = b.x - a.x, dy = b.y - a.y;
        const length = Math.max(1, Math.hypot(dx, dy)), ux = dx / length, uy = dy / length;
        const nx = -uy * padding, ny = ux * padding;
        return "M " + (a.x + nx) + " " + (a.y + ny) + " L " + (b.x + nx) + " " + (b.y + ny) +
          " Q " + (b.x + ux * padding) + " " + (b.y + uy * padding) + " " + (b.x - nx) + " " + (b.y - ny) +
          " L " + (a.x - nx) + " " + (a.y - ny) + " Q " + (a.x - ux * padding) + " " + (a.y - uy * padding) +
          " " + (a.x + nx) + " " + (a.y + ny) + " Z";
      }
      const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
      const lower = [], upper = [];
      for (const point of sorted) {
        while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop();
        lower.push(point);
      }
      for (const point of [...sorted].reverse()) {
        while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop();
        upper.push(point);
      }
      const hull = lower.slice(0, -1).concat(upper.slice(0, -1));
      const center = {
        x: hull.reduce((sum, point) => sum + point.x, 0) / hull.length,
        y: hull.reduce((sum, point) => sum + point.y, 0) / hull.length
      };
      const expanded = hull.map(point => {
        const dx = point.x - center.x, dy = point.y - center.y, length = Math.max(1, Math.hypot(dx, dy));
        return { x: point.x + dx / length * padding, y: point.y + dy / length * padding };
      });
      const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      const start = mid(expanded[expanded.length - 1], expanded[0]);
      let path = "M " + start.x.toFixed(1) + " " + start.y.toFixed(1);
      for (let i = 0; i < expanded.length; i++) {
        const point = expanded[i], next = mid(point, expanded[(i + 1) % expanded.length]);
        path += " Q " + point.x.toFixed(1) + " " + point.y.toFixed(1) + " " +
          next.x.toFixed(1) + " " + next.y.toFixed(1);
      }
      return path + " Z";
    }
    function drawRegions(points) {
      const active = view.level ? (view.level < 3 ? hierarchy.levels[view.level - 1]
        .filter(node => hierarchy.byParent.has(node.id))
        .map(node => ({ id: node.id, members: [node.id, ...hierarchy.byParent.get(node.id).map(child => child.id)] })) : []) : lens.regions;
      const labels = [];
      const shown = new Set();
      for (const region of active) {
        const { id } = region;
        const part = regionParts.get(id);
        const members = region.members.map(id => points.get(id)).filter(Boolean);
        if (!part || !members.length || !members.some(point => inside(point, 65))) continue;
        shown.add(id);
        show(part.group, true);
        let at;
        if (part.region.shape === "hull") {
          const left = Math.min(...members.map(point => point.x));
          const right = Math.max(...members.map(point => point.x));
          const top = Math.min(...members.map(point => point.y));
          part.cloud.setAttribute("d", roundedHullPath(members, 35));
          part.rim.setAttribute("d", roundedHullPath(members, 27));
          at = { x: left + Math.min(88, Math.max(42, (right - left) * .22)), y: top - 8 };
        } else if (part.region.labelOnMap === false) {
          const x = members.reduce((sum, p) => sum + p.x, 0) / members.length;
          const y = members.reduce((sum, p) => sum + p.y, 0) / members.length;
          const dx = Math.max(...members.map(p => Math.abs(p.x - x)));
          const dy = Math.max(...members.map(p => Math.abs(p.y - y)));
          const cluster = part.region.kind === "school-cluster";
          const rx = clamp(dx + (cluster ? 12 : 22), cluster ? 16 : 32, frame.w * .29 + 32);
          const ry = clamp(dy + (cluster ? 10 : 20), cluster ? 13 : 30, frame.h * .29 + 30);
          for (const [shape, factor] of [[part.cloud, 1.08], [part.rim, 1]]) {
            shape.setAttribute("cx", x);
            shape.setAttribute("cy", y);
            shape.setAttribute("rx", rx * factor);
            shape.setAttribute("ry", ry * factor);
          }
          at = { x, y: y - Math.min(ry * .53, 49) };
        } else {
          const left = Math.min(...members.map(point => point.x));
          const right = Math.max(...members.map(point => point.x));
          const top = Math.min(...members.map(point => point.y));
          const bottom = Math.max(...members.map(point => point.y));
          const compact = frame.w < 620;
          const padX = view.level ? 18 : compact ? 9 : 22;
          const padY = view.level ? 7 : compact ? 4 : 8;
          const width = Math.max(view.level ? 58 : compact ? 50 : 74, right - left + padX * 2);
          const height = Math.max(compact ? 28 : 34, bottom - top + padY * 2);
          const x = (left + right - width) / 2;
          const y = (top + bottom - height) / 2;
          part.cloud.setAttribute("x", x - (compact ? 2 : 4));
          part.cloud.setAttribute("y", y - (compact ? 2 : 3));
          part.cloud.setAttribute("width", width + (compact ? 4 : 8));
          part.cloud.setAttribute("height", height + (compact ? 4 : 6));
          part.cloud.setAttribute("rx", compact ? 13 : 18);
          part.cloud.setAttribute("ry", compact ? 10 : 15);
          part.rim.setAttribute("x", x);
          part.rim.setAttribute("y", y);
          part.rim.setAttribute("width", width);
          part.rim.setAttribute("height", height);
          part.rim.setAttribute("rx", compact ? 10 : 14);
          part.rim.setAttribute("ry", compact ? 8 : 12);
          at = { x: left + Math.min(compact ? 60 : 88, width * .22), y: y + (compact ? 19 : 24) };
        }
        part.group.classList.toggle("is-active", id === lens.activeRegion);
        part.group.classList.toggle("is-quiet", lens.picked.size > 0 && id !== lens.activeRegion);
        if (part.region.labelOnMap === false || !inside(at, 8)) show(part.label, false);
        else {
          place(part.label, at.x, at.y);
          labels.push({ part, at, rank: region.rank });
        }
      }
      for (const id of lastRegions) {
        if (shown.has(id)) continue;
        const part = regionParts.get(id);
        show(part.group, false);
        show(part.label, false);
      }
      lastRegions = shown;
      return labels;
    }
    function remotePoints(points, active, visible) {
      const candidates = new Map();
      const b = bounds();
      const labelBox = { left: b.left + 56, right: b.right - 56, top: b.top + 14, bottom: b.bottom - 14 };
      const center = { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
      for (const { a, b: target, strength } of active.values()) {
        const comparison = strength === "comparison";
        if (!comparison && strength !== "focus") continue;
        const pa = points.get(a), pb = points.get(target);
        const aVisible = inside(pa), bVisible = inside(pb);
        if (aVisible && bVisible) continue;
        const crossing = lens.endpoints.has(a) && lens.endpoints.has(target) && clipLine(pa, pb, b);
        if (!comparison && !aVisible && !bVisible && !crossing) continue;
        const segment = clipLine(pa, pb, labelBox);
        for (const [id, point, onScreen, entry] of [[a, pa, aVisible, segment?.a], [target, pb, bVisible, segment?.b]]) {
          if (onScreen || candidates.has(id)) continue;
          const at = entry || clipLine(center, point, labelBox)?.b;
          if (at) candidates.set(id, { ...at, comparison });
        }
      }
      const dots = [...visible].map(id => points.get(id));
      const placed = [];
      for (const [id, entry] of candidates) {
        const y = [0, 26, -26, 52, -52, 78, -78].map(offset => entry.y + offset).find(value =>
          value >= labelBox.top && value <= labelBox.bottom &&
          dots.every(dot => Math.abs(dot.x - entry.x) >= 61 || Math.abs(dot.y - value) >= 19) &&
          placed.every(other => Math.abs(other.x - entry.x) >= 110 || Math.abs(other.y - value) >= 26));
        if (y === undefined && !entry.comparison) { candidates.delete(id); continue; }
        entry.y = y ?? entry.y;
        placed.push(entry);
      }
      return candidates;
    }
    function nodeRadius(id) {
      const kind = nodeParts.get(id).node.kind;
      return { author: 10, topic: 7, work: 6, question: 5, landmark: 5.5 }[kind] ?? 4;
    }
    function visibleEdges(points, eligible, visible) {
      const active = new Map();
      for (const [id, strength] of lens.edges) {
        const { edge } = edgeParts.get(id);
        const { a, b } = edge;
        if (a === b || !points.has(a) || !points.has(b)) continue;
        active.set(id, { a, b, strength });
      }
      for (const id of visible) {
        if (!eligible.has(id)) continue;
        const { parentId, depth } = scene.nodesById.get(id);
        if (parentId && visible.has(parentId)) {
          const emphasized = lens.bright.has(id) || (!lens.picked.size && depth === view.level);
          const strength = emphasized ? "branch" : "branch-dim";
          active.set(parentId + "→" + id, { a: parentId, b: id, strength });
        }
      }
      // Display logical links only when their two step nodes are visible.
      for (const edge of scene.edges) if (edge.guideRelation && visible.has(edge.a) && visible.has(edge.b)) {
        active.set(edge.id,{a:edge.a,b:edge.b,strength:"branch"});
      }
      return active;
    }
    function traceWire(part, a, b, fromClipped, toClipped) {
      const { edge, style } = part;
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy);
      if (length < 8) return false;
      const u = dx / length, v = dy / length;
      const pad = fromClipped ? 6 : nodeRadius(edge.a) + 2;
      const tip = toClipped ? 6 : nodeRadius(edge.b) + (edge.arrow ? 4 : 2);
      const start = { x: a.x + u * Math.min(pad, length * .23), y: a.y + v * Math.min(pad, length * .23) };
      const end = { x: b.x - u * Math.min(tip, length * .28), y: b.y - v * Math.min(tip, length * .28) };
      const bend = edge.structure ? 0 : clamp(length * edge.curve, -44, 44);
      const middle = { x: (start.x + end.x) / 2 - v * bend, y: (start.y + end.y) / 2 + u * bend };
      const path = "M" + start.x.toFixed(2) + "," + start.y.toFixed(2) + " Q" +
        middle.x.toFixed(2) + "," + middle.y.toFixed(2) + " " + end.x.toFixed(2) + "," + end.y.toFixed(2);
      part.path.setAttribute("d", path);
      if (!edge.structure) part.hit.setAttribute("d", path);
      if (edge.arrow && length >= 21) part.path.setAttribute("marker-end", "url(#arrow-" + style.name + ")");
      else if (edge.arrow) part.path.removeAttribute("marker-end");
      return true;
    }
    function drawConnections(points, eligible, visible) {
      const active = visibleEdges(points, eligible, visible);
      const remotes = remotePoints(points, active, visible);
      for (const [id, remote] of remotes) {
        const part = nodeParts.get(id);
        show(part.beyond, true);
        part.beyond.classList.toggle("is-comparison-endpoint", remote.comparison);
        place(part.beyond, remote.x, remote.y);
      }
      for (const id of lastBeacons) if (!remotes.has(id)) show(nodeParts.get(id).beyond, false);
      lastBeacons = new Set(remotes.keys());
      const shown = new Set();
      for (const [id, { a: from, b: to, strength }] of active) {
        const part = edgeParts.get(id), edge = part.edge;
        const fromAt = points.get(from), toAt = points.get(to);
        const onScreen = inside(fromAt) || inside(toAt);
        const learning = !edge.historical && !edge.structure;
        const segment = learning ? clipLine(fromAt, toAt, bounds()) : null;
        if (!onScreen && !segment) continue;
        if (!onScreen && strength !== "comparison" && (!remotes.has(from) || !remotes.has(to))) continue;
        const a = remotes.get(from) || segment?.a || fromAt;
        const b = remotes.get(to) || segment?.b || toAt;
        if (!inside(a, 2) || !inside(b, 2)) continue;
        if (!traceWire(part, a, b, remotes.has(from), remotes.has(to))) continue;
        shown.add(id);
        show(part.group, true);
        if (part.group.dataset.strength !== strength) part.group.dataset.strength = strength;
        if (!edge.structure) part.group.setAttribute("tabindex", ["focus", "comparison"].includes(strength) ? "0" : "-1");
      }
      for (const id of lastWires) {
        if (shown.has(id)) continue;
        const part = edgeParts.get(id);
        show(part.group, false);
        if (!part.edge.structure) part.group.setAttribute("tabindex", "-1");
      }
      lastWires = shown;
      return remotes;
    }
    function drawTime() {
      const { z } = layoutScales(pose);
      const compact = frame.width <= 810 && z < 1.22;
      let right = 26;
      for (const [year, mark] of tickMarks) {
        const x = frame.left + frame.w * (.5 + (yearPosition(year) - pose.x) * z);
        const w = year < 0 ? 42 : 31;
        const shown = (!compact || altYearMarks.includes(year)) && x - w / 2 >= right && x + w / 2 <= frame.width - 7;
        show(mark, shown);
        if (!mark.hidden) place(mark, x, frame.axis);
        if (shown) {
          right = x + w / 2 + 13;
        }
      }
    }
    function placeLabels(points, regions, remotes) {
      const b = bounds();
      const small = frame.compact;
      const filtered = lens.filtered;
      const nodes = [...lastVisible].filter(id => lens.members.has(id) || lens.bright.has(id)).map(id => nodeParts.get(id));
      const nearby = [...nodes.map(p => {
        const at = points.get(p.node.id);
        return { id: p.node.id, x: at.x - 6, y: at.y - 6, w: 12, h: 12 };
      }), ...Array.from(remotes.values(), at => ({ x: at.x - 47, y: at.y - 10, w: 94, h: 20 }))];
      const used = [];
      function choose(at, options, w, h, id) {
        for (const [dx, dy] of options) {
          const x = at.x + dx - w / 2, y = at.y + dy;
          const box = { x, y, w, h };
          if (x < b.left || x + w > b.right || y < b.top - 3 || y + h > b.bottom + 5) continue;
          const overlap = other => box.x < other.x + other.w + 2 && box.x + box.w + 2 > other.x
            && box.y < other.y + other.h + 2 && box.y + box.h + 2 > other.y;
          if (used.some(overlap) || nearby.some(other => other.id !== id && overlap(other))) continue;
          used.push(box);
          return [dx, dy];
        }
        return null;
      }
      const spotlightRank = part => (lens.picked.has(part.node.id) ? 200 : 0) +
        (lens.endpoints.has(part.node.id) ? 70 : 0) +
        (lens.picked.size && lens.bright.has(part.node.id) ? 50 : 0) +
        (view.level && part.node.depth === view.level - 1 ? 42 : 0) + part.node.rank;
      nodes.sort((a, b) => spotlightRank(b) - spotlightRank(a));
      if (scene?.mode === "structure" && !view.level) {
        const priority = nodes.filter(part => spotlightRank(part) >= 25);
        const buckets = new Map();
        for (const part of nodes.filter(part => spotlightRank(part) < 25)) {
          const domain = part.node.structureDomain || "other";
          if (!buckets.has(domain)) buckets.set(domain, []);
          buckets.get(domain).push(part);
        }
        const balanced = [];
        let depth = 0, remaining = true;
        while (remaining) {
          remaining = false;
          for (const bucket of buckets.values()) {
            if (bucket[depth]) { balanced.push(bucket[depth]); remaining = true; }
          }
          depth++;
        }
        nodes.splice(0, nodes.length, ...priority, ...balanced);
      }
      let count = 0, zoneCount = 0;
      const maxLabels = view.level ? (small ? 22 : 32)
        : scene?.mode === "structure" ? (small ? 14 : 88)
          : (small ? (filtered || pose.z > 1.35 ? 16 : 13) : Math.max(19, Math.min(42, Math.floor(frame.w / 35))));
      for (const id of lastVisible) nodeParts.get(id).button.classList.remove("has-label");
      const chosenRegions = new Set();
      if (scene?.mode === "structure") {
        for (const { part, at } of regions) {
          if (part.region.kind !== "domain") continue;
          const font = small ? 10 : 12;
          const w = textSize(part.region.label, "600 " + font + "px") + 9;
          const offsetY = small ? -12 : -24;
          const x = at.x - w / 2, y = at.y + offsetY;
          const box = { x, y, w, h: 20 };
          const overlap = other => box.x < other.x + other.w + 3 && box.x + box.w + 3 > other.x
            && box.y < other.y + other.h + 3 && box.y + box.h + 3 > other.y;
          if (x < b.left || x + w > b.right || y < b.top - 3 || y + 20 > b.bottom + 5 || used.some(overlap)) continue;
          used.push(box);
          chosenRegions.add(part.label);
          show(part.label, true);
          part.label.style.setProperty("--zone-x", "0px");
          part.label.style.setProperty("--zone-y", offsetY + "px");
          zoneCount++;
        }
      }
      function labelStar(part) {
        if (count >= maxLabels) return;
        const { node } = part;
        const at = points.get(node.id);
        const title = node.kind === "author" && view.level === 1;
        const size = title ? (small ? 15 : 19) : (small ? 12 : 14);
        const date = node.depth === 0 && !small && !view.level && (pose.z > 2.3 || lens.picked.has(node.id));
        const comparison = lens.comparison && (node.id === lens.comparison.a || node.id === lens.comparison.b);
        const parentOutside = view.level && node.parentId && !lastVisible.has(node.parentId);
        const hint = comparison ? scene.nodesById.get(node.authorId).label
          : date ? node.sub : parentOutside ? scene.nodesById.get(node.parentId).label : "";
        const typeWidth = node.stepNumber ? 36 : node.depth ? 29 : 0;
        const w = Math.min(Math.min(frame.width * .43, 240) + 10,
          Math.max(textSize(node.label, "600 " + size + "px") + typeWidth, hint ? textSize(hint, "400 11px") : 0));
        const h = size + 6 + (hint ? 16 : 0);
        const offset = nodeRadius(node.id) + 7;
        const fit = choose(at, [[0, offset], [0, -h - offset], [w / 2 + offset, -h / 2],
          [-w / 2 - offset, -h / 2], [w / 3, offset + 6], [-w / 3, -h - offset - 5]], w, h, node.id);
        if (!fit) return;
        part.label.style.setProperty("--label-x", fit[0] + "px");
        part.label.style.setProperty("--label-y", fit[1] + "px");
        part.date.textContent = hint;
        part.date.hidden = !hint;
        part.button.classList.add("has-label");
        count++;
      }
      const front = nodes.filter(part => spotlightRank(part) >= 25);
      front.forEach(labelStar);
      const room = scene?.mode === "structure" ? (filtered ? 14 : 9) : small ? (filtered ? 8 : 6) : (filtered ? 20 : 18);
      const zoneRank = item => item.rank + (small && !filtered && compactSchools.includes(item.part.region.id)
        ? 30 - compactSchools.indexOf(item.part.region.id) : 0);
      for (const { part, at } of regions.sort((a, b) => zoneRank(b) - zoneRank(a))) {
        if (chosenRegions.has(part.label)) continue;
        if (zoneCount >= room) break;
        const font = small ? 11 : 12;
        const w = textSize(part.region.label, "600 " + font + "px") + 9;
        const fit = choose(at, [[0, -17], [0, -39], [0, 42], [w / 2 + 11, 5], [-w / 2 - 11, 5]], w, 20);
        if (fit) {
          chosenRegions.add(part.label);
          show(part.label, true);
          part.label.style.setProperty("--zone-x", fit[0] + "px");
          part.label.style.setProperty("--zone-y", fit[1] + "px");
          zoneCount++;
        }
      }
      for (const label of lastRegionLabels) if (!chosenRegions.has(label)) show(label, false);
      lastRegionLabels = chosenRegions;
      nodes.filter(part => spotlightRank(part) < 25).forEach(labelStar);
    }

    function fit(ids, comparison = false) {
      const nodes = [...ids].map(id => nodeParts.get(id)?.node).filter(Boolean);
      if (!nodes.length || !frame) return flight(home());
      if (comparison) {
        const { left, right, top, bottom } = extentOf(nodes.map(node => studyPositions.get(node.id)));
        const scale = Math.min(.72 / (right - left), .66 / (bottom - top), detailScales[2]);
        if (scale >= zoomLimits[0]) {
          return flight({ x: (left + right) / 2, y: (top + bottom) / 2, z: scale, v: scale });
        }
      }
      const positions = nodes.map(node => frame.compact && node.mobile ? node.mobile : node);
      const { left, right, top, bottom } = extentOf(positions);
      return flight({
        x: (left + right) / 2, y: (top + bottom) / 2,
        z: clamp(.77 / Math.max(.14, right - left), 1, 5.5),
        v: clamp(.76 / Math.max(.30, bottom - top), 1, comparison ? 3.4 : 2.6),
      });
    }
    function focus(id) {
      const node = nodeParts.get(id)?.node;
      if (!node || !frame) return;
      const at = position(node);
      if (inside(at, -22)) return;
      const target = { z: Math.max(1.35, pose.z), v: Math.max(1.15, pose.v) };
      const p = worldPosition(node, target);
      flight({ x: p.x, y: p.y, ...target }, 280);
    }
    function locate(id, focusTarget = false) {
      const node = scene.nodesById.get(id);
      if (!node) return;
      const anchor = node.depth === 3 ? scene.nodesById.get(node.parentId) : node;
      const level = node.depth === 0 ? (node.expandable ? 1 : 0) : Math.min(node.depth + 1, 3);
      let scale = detailScales[level];
      const point = worldPosition(anchor, { z: scale, v: scale });
      let { x, y } = point;
      const children = hierarchy.byParent.get(anchor.id);
      if (level && children?.length) {
        const { left, right, top, bottom } = extentOf([point, ...children.map(child => studyPositions.get(child.id))]);
        scale = clamp(Math.min(.92 / (right - left), .88 / (bottom - top)), zoomLimits[level - 1], scale);
        const centered = (at, start, end, half) =>
          end - start <= 2 * half ? clamp(at, end - half, start + half) : (start + end) / 2;
        x = centered(x, left, right, .46 / scale);
        y = centered(y, top, bottom, .44 / scale);
      }
      flight({ x, y, z: scale, v: scale, locatedId: anchor.id }, 480);
      if (focusTarget) pendingFocus = id;
    }
    function zoomPose(base, multiplier, x, y) {
      const fx = (x - frame.left) / frame.w - .5;
      const fy = (y - frame.top) / frame.h - .5;
      // A fitted range can have different scales. Its largest axis sets the zoom-out limit.
      const factor = Math.max(multiplier, 1 / Math.max(base.z, base.v));
      const z = Math.min(base.z * factor, maxZoom), v = Math.min(base.v * factor, maxZoom);
      const before = layoutScales(base);
      const after = layoutScales({ z, v });
      return { z, v, x: base.x + fx * (1 / before.z - 1 / after.z), y: base.y + fy * (1 / before.v - 1 / after.v) };
    }
    function zoomBy(multiplier) {
      if (!frame) return;
      flight(zoomPose(motion?.target || pose, multiplier, frame.left + frame.w / 2, frame.top + frame.h / 2), 270);
    }
    function manual(next, anchor) {
      motion = null;
      locatedId = null;
      pendingFocus = null;
      zoomAnchor = anchor;
      pose = constrain(next);
      paintSoon();
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => paintSoon(true), 95);
    }
    function local(event) {
      const rect = viewport.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }
    function beginGesture() {
      const list = [...held.values()];
      if (list.length === 1) gesture = { at: list[0], pose: { ...pose } };
      else if (list.length === 2) {
        const [a, b] = list;
        gesture = { gap: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), pose: { ...pose },
          x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, moved: true };
      } else gesture = null;
    }
    viewport.addEventListener("wheel", event => {
      if (!frame) return;
      event.preventDefault();
      const here = local(event);
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? frame.height : 1);
      const base = motion && zoomAnchor ? motion.target : pose;
      flight(zoomPose(base, Math.exp(-clamp(delta, -125, 125) * .0024), here.x, here.y), 145);
      zoomAnchor = here;
    }, { passive: false });
    viewport.addEventListener("pointerdown", event => {
      if (!frame || event.button !== 0) return;
      held.set(event.pointerId, local(event));
      if (held.size > 1) {
        for (const pointer of held.keys()) viewport.setPointerCapture(pointer);
      } else if (!event.target.closest("button, .edge-group")) {
        viewport.setPointerCapture(event.pointerId);
      }
      beginGesture();
    });
    viewport.addEventListener("pointermove", event => {
      if (!gesture || !held.has(event.pointerId)) return;
      const at = local(event);
      held.set(event.pointerId, at);
      if (held.size === 1 && gesture.at) {
        const dx = at.x - gesture.at.x, dy = at.y - gesture.at.y;
        if (!gesture.moved && Math.hypot(dx, dy) < 4) return;
        gesture.moved = true;
        if (!viewport.hasPointerCapture(event.pointerId)) viewport.setPointerCapture(event.pointerId);
        const { z, v } = layoutScales(gesture.pose);
        manual({ ...gesture.pose, x: gesture.pose.x - dx / (frame.w * z),
          y: gesture.pose.y - dy / (frame.h * v) });
      } else if (held.size === 2 && gesture.gap) {
        const [a, b] = [...held.values()];
        const poseTo = zoomPose(gesture.pose, Math.hypot(a.x - b.x, a.y - b.y) / gesture.gap, gesture.x, gesture.y);
        const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const dx = center.x - gesture.x, dy = center.y - gesture.y;
        const { z, v } = layoutScales(poseTo);
        manual({ ...poseTo, x: poseTo.x - dx / (frame.w * z), y: poseTo.y - dy / (frame.h * v) }, center);
      }
    });
    function stopGesture(event) {
      if (!held.delete(event.pointerId)) return;
      if (gesture?.moved) {
        suppressClick = true;
        setTimeout(() => { suppressClick = false; }, 0);
      }
      beginGesture();
    }
    viewport.addEventListener("lostpointercapture", stopGesture);
    for (const name of ["pointerup", "pointercancel"]) window.addEventListener(name, stopGesture);
    viewport.addEventListener("click", event => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    viewport.addEventListener("click", event => {
      if (!event.target.closest("button, .edge-group")) onBackground();
    });
    viewport.addEventListener("keydown", event => {
      const key = event.key;
      if (key === "Home") {
        event.preventDefault();
        onHome();
      } else if (["+", "=", "-"].includes(key)) {
        event.preventDefault();
        zoomBy(key === "-" ? .8 : 1.25);
      } else {
        const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
        if (!delta) return;
        event.preventDefault();
        const { z, v } = layoutScales(pose);
        flight({ ...pose, x: pose.x + delta[0] * .13 / z, y: pose.y + delta[1] * .14 / v }, 190);
      }
    });
    new ResizeObserver(resize).observe(viewport);
    const mapNavigation = document.querySelector(".map-navigation");
    if (mapNavigation) new ResizeObserver(resize).observe(mapNavigation);
    document.fonts?.ready.then(() => { metrics.clear(); paintSoon(true); });

    return {
      assignScene, setLens, fit, focus, locate, zoomBy,
      goHome: () => flight(home(), 450),
      snapshot: () => ({ ...(motion?.target || pose), locatedId }),
      restore: (camera, animate = true) => flight(camera, animate ? 390 : 0),
      point: id => frame && nodeParts.has(id) ? position(nodeParts.get(id).node) : null,
      node: id => nodeParts.get(id)?.button,
    };
  }
  window.philosophyAtlas = { createChart, historicalScene, eras, eraById, lineStyles, nodeKindsByLevel };
})();
