(() => {
  "use strict";

  const taxonomy = window.atlasTraditions;
  const learning = window.philosophyLearning;
  const { createChart, eras, eraById, lineStyles, nodeKindsByLevel } = window.philosophyAtlas;
  const world = learning.makeWorld(taxonomy);
  const structureLayout = window.philosophyStructureLayout;
  const structureScene = structureLayout.createScene(world, taxonomy);
  const historicalEdges = world.edges.filter(edge => edge.historical);
  const people = [...world.byId.values()];
  const related = new Map(people.map(person =>
    [person.id, historicalEdges.filter(edge => edge.a === person.id || edge.b === person.id)]));
  const $ = id => document.getElementById(id);
  const panel = $("reading-panel"), panelBody = $("panel-body"), panelTitle = $("panel-title");
  const atlas = $("atlas"), viewport = $("viewport");
  const state = { mode: "history", era: "", school: "", domain: "", all: false, node: null, edge: null,
    concept: null, conceptPerson: "", studyNode: null, comparison: null };
  const levels = ["图谱全景", "人物与主题", "作品", "分卷与章段"];
  const referenceTypes = { primary: "原著定位", secondary: "研究文献定位" };
  const evidenceTypes = { fragment: "传世残篇", testimony: "古代见证", excerpt: "所引原著片段" };
  const cameraTrail = [];
  let view = { level: 0 }, activePanel = null, trail = [], origin = null, contentAnimation;

  function el(tag, className, text = "") {
    const item = document.createElement(tag);
    if (className) item.className = className;
    item.textContent = text;
    return item;
  }
  function nodeSymbol(kind) {
    const mark = el("span", "node-symbol");
    mark.dataset.kind = kind;
    mark.setAttribute("aria-hidden", "true");
    return mark;
  }
  const levelGuide = $("level-guide"), levelIndicator = $("level-indicator");
  const layerPath = $("layer-path");
  function showCurrentCrumb() { layerPath.scrollLeft = layerPath.scrollWidth; }
  new ResizeObserver(showCurrentCrumb).observe(layerPath);
  const levelSteps = nodeKindsByLevel.map((kinds, depth) => {
    const step = el("li", "level-step");
    step.setAttribute("aria-label", "第 " + (depth + 1) + " 层 · " + kinds.map(([, label]) => label).join("、"));
    const number = el("span", "level-number", String(depth + 1));
    number.setAttribute("aria-hidden", "true");
    step.append(number);
    for (const [kind, label] of kinds) {
      const key = el("span", "level-key");
      key.append(nodeSymbol(kind), el("span", "", label));
      step.append(key);
    }
    levelGuide.append(step);
    return step;
  });
  function button(text, className, action) {
    const item = el("button", className, text);
    item.type = "button";
    item.addEventListener("click", action);
    return item;
  }
  function link(text, url) {
    const item = el("a", "detail-link", text);
    item.href = url;
    item.target = "_blank";
    item.rel = "noopener noreferrer";
    return item;
  }
  function row(label, description, action, type) {
    const item = button("", "result-row", action);
    item.append(el("strong", "", label));
    if (type) item.append(el("small", "row-kind", type));
    if (description) item.append(el("small", "subline", description));
    return item;
  }
  function group(title, items, className = "detail-section") {
    const node = el("section", className);
    node.append(el("h3", "", title), ...items);
    return node;
  }
  function normalized(value) {
    return value.normalize("NFD").toLowerCase().replace(/[\u0300-\u036f\s·.‘’'（）()《》–—-]/g, "");
  }

  const chart = createChart({
    viewport,
    sky: $("sky"),
    onNode: selectNode,
    onRegion: id => {
      if (state.mode === "structure" && id.startsWith("domain:")) {
        setDomain(state.domain === id.slice(7) ? "" : id.slice(7));
      } else if (state.mode === "structure" && id.startsWith("cluster:")) {
        setSchool(state.school === id.slice(8) ? "" : id.slice(8));
      } else setSchool(state.school === id ? "" : id);
    },
    onEdge: selectEdge,
    onView(next) {
      if (view.level < 2 && next.topicId && !state.studyNode) state.studyNode = next.topicId;
      view = next;
      renderMap();
      activePanel?.refreshScope?.();
    },
    onZoom(zoom) {
      $("zoom-value").value = zoom + "%";
      $("zoom-out").disabled = zoom <= 100;
      $("zoom-in").disabled = zoom >= 15000;
    },
    onHome: resetView,
    onBackground() { if (activePanel) dismissPanel(false); },
  });

  const eraButtons = new Map();
  for (const era of [{ id: "", title: "全景", color: "#e6cda0" }, ...eras]) {
    const item = button(era.title, "era-chip", () => setEra(era.id));
    item.dataset.era = era.id;
    item.style.setProperty("--tone", era.color);
    item.setAttribute("aria-pressed", "false");
    $("era-nav").append(item);
    eraButtons.set(era.id, item);
  }
  const structureButtons = new Map();
  const allDomains = button("全部领域", "era-chip", () => setDomain(""));
  allDomains.dataset.domain = "";
  allDomains.style.setProperty("--tone", "#d8c18e");
  allDomains.setAttribute("aria-pressed", "true");
  $("structure-nav").append(allDomains);
  structureButtons.set("", allDomains);
  for (const domain of structureLayout.domains) {
    const item = button(domain.title, "era-chip", () => setDomain(state.domain === domain.id ? "" : domain.id));
    item.dataset.domain = domain.id;
    item.style.setProperty("--tone", domain.tone);
    item.title = domain.description;
    item.setAttribute("aria-pressed", "false");
    $("structure-nav").append(item);
    structureButtons.set(domain.id, item);
  }

  function inScope(person) {
    return (!state.era || person.era === state.era) &&
      (!state.school || taxonomy.member(person.id, state.school)) &&
      (!state.domain || structureScene.personDomains.get(person.id) === state.domain);
  }
  function lightPath(bright, id) {
    for (let node = world.nodesById.get(id); node; node = world.nodesById.get(node.parentId)) bright.add(node.id);
  }
  function mapLens() {
    const filtered = Boolean(state.era || state.school || state.domain);
    const scoped = new Set(people.filter(inScope).map(person => person.id));
    const members = new Set(world.nodes.filter(node => scoped.has(node.authorId || node.id)).map(node => node.id));
    const edge = world.edgeById.get(state.edge);
    const comparison = world.edgeById.get(state.comparison);
    const node = world.nodesById.get(state.node);
    const focus = comparison || edge;
    const picked = new Set(focus ? [focus.a, focus.b] : []);
    if (node) picked.add(node.id);
    const bright = new Set();
    const edges = new Map();
    if (comparison) edges.set(comparison.id, "comparison");
    if (edge && edge.id !== comparison?.id) edges.set(edge.id, "focus");
    for (const id of picked) lightPath(bright, id);
    const activeBranch = view.level === 3 ? view.objectId : null;
    const selectedParent = node?.depth > 0 ? node.id : null;
    if (activeBranch) lightPath(bright, activeBranch);
    if (activeBranch || selectedParent) {
      for (const item of world.nodes) {
        if (item.parentId && (item.parentId === activeBranch || item.parentId === selectedParent)) bright.add(item.id);
      }
    }
    const local = historicalEdges.filter(edge => scoped.has(edge.a) && scoped.has(edge.b));
    if (!view.level && !comparison) {
      if (node?.depth === 0) {
        for (const connection of related.get(node.id)) {
          edges.set(connection.id, "focus");
          bright.add(connection.a);
          bright.add(connection.b);
        }
      } else if (!picked.size && !edges.size) {
        for (const connection of local) {
          if (connection.main || state.all || filtered) {
            edges.set(connection.id, state.all && !connection.main ? "all" : filtered ? "local" : "main");
          }
        }
      }
    }
    const activeDomain = state.domain || "";
    const regions = view.level ? [] : state.mode === "structure"
      ? structureScene.overviewRegions
          .filter(region => (!activeDomain || region.domainId === activeDomain) &&
            (!state.school || region.kind === "domain" || region.id === "cluster:" + state.school))
          .map(region => ({ id: region.id, rank: region.rank,
            members: region.ids.filter(id => scoped.has(id)) }))
      : world.regions
          .filter(region => region.labelOnMap !== false &&
            (state.school ? region.id === state.school : true))
          .map(region => ({ id: region.id, rank: state.school ? 100 : region.rank,
            members: (state.school ? region.ids : region.base).filter(id => scoped.has(id)) }));
    const endpoints = new Set();
    for (const id of edges.keys()) {
      const link = world.edgeById.get(id);
      if (!link.historical) {
        endpoints.add(link.a);
        endpoints.add(link.b);
      }
    }
    return { members, personCount: scoped.size, bright, picked, endpoints, edges, regions, filtered, concept: false, comparison,
      activeRegion: view.level ? view.topicId || view.authorId
        : state.mode === "structure" && state.school ? "cluster:" + state.school
          : state.domain ? "domain:" + state.domain : state.school,
      localCount: local.length };
  }

  function renderLegend(lens) {
    const activeTypes = [...lens.edges.keys()].map(id => world.edgeById.get(id).type);
    const baseline = view.level ? ["主题与作品"] : lens.endpoints.size ? [] : ["师承", "承接", "回应", "交往"];
    const names = [...new Set([...baseline, ...activeTypes])];
    const items = names.map(label => {
      const style = lineStyles.get(label), item = el("span", "legend-item");
      const line = el("i", [label === "交往" ? "dot" : style.dash ? "dash" : "",
        (["师承", "承接", "回应"].includes(label)) ? "arrow" : ""].filter(Boolean).join(" "));
      line.style.setProperty("--tone", style.color);
      item.append(line, document.createTextNode(label));
      return item;
    });
    if (state.mode === "structure") {
      const domain = el("span", "legend-item legend-domain");
      domain.append(el("i", "legend-domain-dot"), document.createTextNode("哲学领域"));
      const school = el("span", "legend-item legend-school");
      school.append(el("i", "legend-school-dot"), document.createTextNode("思想传统"));
      const note = el("span", "legend-note", "领域编号仅作索引 · 空间邻近不代表影响或价值排序");
      items.unshift(domain, school, note);
    }
    $("map-legend").replaceChildren(...items);
  }
  function renderPath() {
    const current = [view.authorId, view.topicId, view.objectId].filter(Boolean);
    const path = layerPath;
    path.replaceChildren(button(state.mode === "structure" ? "哲学结构" : "历史全景", "layer-crumb", () => {
      if (!view.level) return;
      rememberCamera();
      dismissPanel(false);
      state.studyNode = null;
      clearSelection();
      chart.goHome();
    }));
    current.forEach((id, index) => {
      const node = world.nodesById.get(id);
      const last = index === current.length - 1;
      path.append(el("span", "crumb-separator", "›"));
      const crumb = button("", "layer-crumb", () => last ? showNodeInfo(id) : jumpTo(id));
      crumb.append(nodeSymbol(node.depth ? node.kind : "author"), el("span", "crumb-label", node.label));
      crumb.title = last ? "查看" + node.title + "的索引与导读" : "回到" + node.title;
      if (last) crumb.setAttribute("aria-current", "location");
      path.append(crumb);
    });
    if (current.length === 0 && view.level && !state.comparison) path.append(el("span", "scope-tag", "附近暂无细分节点"));
    showCurrentCrumb();
  }
  function renderMap() {
    const lens = mapLens();
    chart.setLens(lens);
    atlas.dataset.level = String(view.level);
    atlas.dataset.mode = state.mode;
    atlas.dataset.concept = String(Boolean(state.concept));
    $("brand-scope").textContent = state.mode === "structure" ? "西方思想史 · 哲学结构" : "西方思想史 · 历史脉络";
    $("mode-history").setAttribute("aria-pressed", String(state.mode === "history"));
    $("mode-structure").setAttribute("aria-pressed", String(state.mode === "structure"));
    $("era-nav").hidden = state.mode !== "history";
    $("structure-nav").hidden = state.mode !== "structure";
    $("history-nav").hidden = state.mode === "history" && (view.level > 0 || Boolean(state.concept || state.comparison));
    $("reading-nav").hidden = view.level === 0 && !state.concept && !state.comparison;
    $("back-to-layer").hidden = !cameraTrail.length;
    $("line-switch").hidden = view.level > 0 || Boolean(state.era || state.school || state.domain || state.concept || state.comparison);
    const announcement = view.level ? "第 " + (view.level + 1) + " 层 · " + levels[view.level] : "";
    if (levelIndicator.textContent !== announcement) levelIndicator.textContent = announcement;
    levelIndicator.parentElement.hidden = !view.level && !state.concept;
    levelGuide.hidden = !view.level;
    levelSteps.forEach((step, depth) => {
      step.dataset.available = String(depth <= view.level);
      if (depth === view.level) step.setAttribute("aria-current", "step");
      else step.removeAttribute("aria-current");
    });
    for (const [key, item] of eraButtons) item.setAttribute("aria-pressed", String(key === state.era));
    for (const [key, item] of structureButtons) item.setAttribute("aria-pressed", String(key === state.domain));
    $("line-switch").setAttribute("aria-pressed", String(state.all));
    $("line-switch").textContent = state.all ? "全部连线" : "主线";
    $("line-switch").title = state.all ? "仅显示当前范围的主要连线" : "显示当前范围的全部连线";
    if (view.level) {
      const currentNodes = world.nodes.filter(item => item.depth === view.level);
      const count = view.level === 1
        ? currentNodes.filter(item => item.authorId === view.authorId).length
        : view.level === 2
          ? currentNodes.filter(item => item.parentId === view.topicId).length
          : currentNodes.filter(item => item.parentId === view.objectId).length;
      const unit = view.level === 1 ? "个主题" : view.level === 2 ? "部作品" : "个分卷或章段";
      $("map-count").textContent = count + " " + unit;
    } else if (state.mode === "structure") {
      const domainSummary = state.domain ? structureLayout.domainById.get(state.domain)?.title || "1 个领域" : structureLayout.domains.length + " 个领域";
      const traditionSummary = state.school ? state.school : state.domain
        ? structureScene.overviewRegions.filter(region => region.domainId === state.domain && region.kind === "school-cluster").length + " 个传统"
        : "46 个传统";
      $("map-count").textContent = lens.personCount + " 位人物 · " + domainSummary + " · " +
        traditionSummary + " · " + lens.localCount + " 条关系";
    } else {
      $("map-count").textContent = lens.personCount + " 位人物 · " + lens.localCount + " 条关系";
    }
    const chip = $("clear-school");
    const domainTitle = state.domain ? structureLayout.domainById.get(state.domain)?.title : "";
    chip.hidden = !state.school && !state.domain;
    chip.textContent = state.school ? state.school + " ×" : domainTitle ? domainTitle + " ×" : "";
    chip.setAttribute("aria-label", state.school ? "清除思想传统筛选" : "清除哲学领域筛选");
    $("map-empty").hidden = view.level > 0 || lens.members.size !== 0 || Boolean(state.concept);
    renderPath();
    renderComparison(lens.comparison);
    renderLegend(lens);
  }

  function renderComparison(edge) {
    const tools = $("comparison-tools");
    tools.hidden = !edge;
    if (tools.dataset.edge === (edge?.id || "")) return;
    tools.dataset.edge = edge?.id || "";
    if (!edge) return;
    tools.dataset.directed = String(Boolean(edge.arrow));
    tools.style.setProperty("--comparison-tone", lineStyles.get(edge.type).color);
    $("comparison-open").textContent = edge.name;
    $("comparison-open").title = edge.name;
    for (const [control, id] of [["comparison-from", edge.a], ["comparison-to", edge.b]]) {
      const node = world.nodesById.get(id);
      const author = world.nodesById.get(node.authorId).label;
      const endpoint = $(control);
      endpoint.textContent = author + " · " + node.label;
      endpoint.title = author + " · " + node.title;
      endpoint.setAttribute("aria-label", "定位 " + endpoint.title);
    }
  }

  function rememberCamera() {
    cameraTrail.push({ camera: chart.snapshot(), concept: state.concept, conceptPerson: state.conceptPerson,
      studyNode: state.studyNode });
    if (cameraTrail.length > 25) cameraTrail.shift();
  }
  function clearSelection() {
    state.node = null;
    state.edge = null;
    renderMap();
  }
  function backCamera() {
    const last = cameraTrail.pop();
    if (!last) return;
    dismissPanel(false);
    state.concept = last.concept;
    state.conceptPerson = last.conceptPerson;
    state.studyNode = last.studyNode;
    clearSelection();
    chart.restore(last.camera);
  }
  function setEra(id) {
    dismissPanel(false);
    cameraTrail.length = 0;
    state.domain = "";
    state.era = id === state.era ? "" : id;
    state.concept = null;
    state.conceptPerson = "";
    state.studyNode = null;
    clearSelection();
    chart.fit(people.filter(inScope).map(person => person.id));
  }
  function setSchool(id, global = false) {
    dismissPanel(false);
    cameraTrail.length = 0;
    state.domain = state.mode === "structure"
      ? (id ? structureLayout.schoolDomains.get(id) || "" : state.domain) : "";
    state.school = id;
    state.concept = null;
    state.conceptPerson = "";
    state.studyNode = null;
    if (global) state.era = "";
    clearSelection();
    chart.fit(people.filter(inScope).map(person => person.id));
  }
  function setDomain(id) {
    dismissPanel(false);
    cameraTrail.length = 0;
    Object.assign(state, { era: "", school: "", domain: id, concept: null, conceptPerson: "",
      studyNode: null, comparison: null, all: false });
    clearSelection();
    chart.fit(people.filter(inScope).map(person => person.id));
  }
  function setMode(mode) {
    if (mode === state.mode || !["history", "structure"].includes(mode)) return;
    dismissPanel(false);
    cameraTrail.length = 0;
    Object.assign(state, { mode, era: "", school: "", domain: "", all: false, node: null, edge: null,
      concept: null, conceptPerson: "", studyNode: null, comparison: null });
    view = { level: 0 };
    chart.assignScene(mode === "structure" ? structureScene : world);
    renderMap();
  }
  function resetView() {
    dismissPanel(false);
    cameraTrail.length = 0;
    Object.assign(state, { era: "", school: "", domain: "", all: false, concept: null, conceptPerson: "",
      studyNode: null, comparison: null });
    clearSelection();
    chart.goHome();
  }

  function jumpTo(id, focusTarget = true) {
    if (!world.nodesById.has(id)) return;
    rememberCamera();
    dismissPanel(false);
    state.studyNode = world.nodesById.get(id)?.topicId ? id : null;
    clearSelection();
    chart.locate(id, focusTarget);
  }
  function selectNode(id) {
    const node = world.nodesById.get(id);
    if (!node) return;
    if (!node.depth) {
      if (node.expandable && (!view.level || view.authorId !== id)) {
        jumpTo(id);
        selectPerson(id);
        return;
      }
      return selectPerson(id);
    }
    if (node.kind === "topic" && view.topicId !== id) {
      jumpTo(id);
      showNodeInfo(id);
      return;
    }
    if (node.depth === 2 && view.objectId !== id) {
      rememberCamera();
      chart.locate(id);
    } else if (node.depth === 3 && view.objectId !== node.parentId) {
      rememberCamera();
      chart.locate(id);
    }
    showNodeInfo(id);
  }
  function showNodeInfo(id, nested = false) {
    const author = learning.authors.get(id), topic = learning.topics.get(id);
    const work = learning.works.get(id), part = learning.parts.get(id);
    if (!author && !topic && !work && !part) return;
    if (author) return selectPerson(id, nested);
    state.node = id;
    state.studyNode = id;
    state.edge = null;
    renderMap();
    if (topic) showPanel({ kind: "theme", topic }, nested);
    else if (work) showPanel({ kind: "work", person: work.author.person, title: work.title, work }, nested);
    else if (part) showPanel({ kind: "part", part }, nested);
  }
  function selectPerson(id, nested = false) {
    const person = world.byId.get(id);
    if (!person) return;
    state.node = id;
    state.edge = null;
    state.studyNode = null;
    if (!view.level) chart.focus(id);
    renderMap();
    showPanel({ kind: "profile", person }, nested);
  }
  function selectEdge(id, nested = false) {
    const edge = world.edgeById.get(id);
    if (!edge || edge.structure) return;
    state.edge = id;
    state.node = null;
    renderMap();
    showPanel({ kind: "relation", edge }, nested);
  }
  function fitComparison() {
    const edge = world.edgeById.get(state.comparison);
    if (!edge) return;
    rememberCamera();
    dismissPanel(false);
    renderMap();
    chart.fit([edge.a, edge.b], true);
    $("comparison-fit").focus({ preventScroll: true });
  }
  function clearComparison() {
    const id = state.comparison;
    state.comparison = null;
    if (activePanel?.edge?.id === id) dismissPanel(false);
    if (state.edge === id) state.edge = null;
    renderMap();
    viewport.focus({ preventScroll: true });
  }
  function showPanel(next, nested = false) {
    if (!activePanel) origin = document.activeElement;
    if (nested && activePanel) trail.push({ ...activePanel, refreshScope: null });
    else if (!nested) trail = [];
    activePanel = next;
    renderPanel();
  }
  function dismissPanel(restoreFocus = true) {
    if (!activePanel) return;
    const comparisonOpen = activePanel.kind === "learningEdge" && activePanel.edge.id === state.comparison;
    const target = comparisonOpen ? $("comparison-open") : origin?.isConnected && !origin.hidden ? origin : viewport;
    origin = null;
    activePanel = null;
    trail = [];
    panel.dataset.open = "false";
    panel.inert = true;
    syncPanelButtons();
    clearSelection();
    if (restoreFocus) target.focus({ preventScroll: true });
  }
  function backPanel() {
    if (!trail.length) return dismissPanel();
    activePanel = trail.pop();
    state.node = activePanel.part?.id || activePanel.work?.id || activePanel.topic?.id || activePanel.person?.id || null;
    state.edge = activePanel.edge?.id || null;
    if (activePanel.kind === "learningEdge") state.comparison = state.edge;
    renderMap();
    renderPanel();
  }
  function syncPanelButtons() {
    for (const [id, kind] of [["open-search", "search"], ["index-tab", "index"], ["open-traditions", "traditions"]]) {
      $(id).setAttribute("aria-expanded", String(activePanel?.kind === kind));
    }
    $("comparison-open").setAttribute("aria-expanded", String(activePanel?.kind === "learningEdge" &&
      activePanel.edge.id === state.comparison));
  }
  function menu(kind) {
    if (activePanel?.kind === kind) return dismissPanel();
    dismissPanel(false);
    showPanel({ kind, query: "" });
  }
  function animateContent() {
    contentAnimation?.cancel();
    if (!panelBody.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    contentAnimation = panelBody.animate([{ opacity: .42, transform: "translateY(3px)" }, { opacity: 1, transform: "none" }],
      { duration: 175, easing: "ease-out" });
  }
  const presentations = {
    search: () => ({ title: "搜索", content: renderSearch }),
    index: () => ({ title: "图谱索引", content: renderIndex }),
    traditions: () => ({ title: "思想传统", content: renderTraditions }),
    profile: item => ({ title: item.person.name, kicker: eraById.get(item.person.era).title + " · " + item.person.dates,
      content: () => renderProfile(item.person) }),
    relation: item => ({ title: item.edge.name, kicker: item.edge.type, content: () => renderRelation(item.edge) }),
    work: item => ({ title: "《" + item.title + "》", kicker: item.person.name + " · 作品", content: () => renderWork(item) }),
    theme: item => ({ title: item.topic.title, kicker: item.topic.author.shortName + " · 主题", content: () => renderTheme(item.topic) }),
    part: item => ({ title: item.part.title, kicker: item.part.work.author.shortName,
      content: () => renderPart(item.part) }),
  };
  function renderPanel() {
    const current = activePanel;
    const { title, kicker, content } = presentations[current.kind](current);
    const menuPanel = ["search", "index", "traditions"].includes(current.kind);
    panel.dataset.kind = menuPanel ? current.kind : "reading";
    const id = current.person?.id || current.edge?.b || current.question?.id || current.topic?.id || current.part?.id;
    const at = id ? chart.point(id) : null;
    panel.dataset.side = !menuPanel && at && at.x > viewport.clientWidth * .63 ? "left" : "right";
    panelTitle.textContent = title;
    $("panel-kicker").hidden = !kicker;
    $("panel-kicker").textContent = kicker || "";
    $("panel-back").hidden = !trail.length;
    const close = $("close-panel");
    close.textContent = current.kind === "index" ? "返回星图" : "×";
    close.classList.toggle("label", current.kind === "index");
    close.setAttribute("aria-label", current.kind === "index" ? "返回星图" : "关闭面板");
    const wasOpen = panel.dataset.open === "true";
    panel.inert = false;
    panel.dataset.open = "true";
    panelBody.replaceChildren();
    content();
    panelBody.scrollTop = 0;
    if (wasOpen) animateContent();
    syncPanelButtons();
    requestAnimationFrame(() => {
      if (activePanel !== current) return;
      const input = current.kind === "search" ? panelBody.querySelector("input") : null;
      (input || panelTitle).focus({ preventScroll: true });
    });
  }

  function personRow(person, action = () => learning.authors.has(person.id) ? jumpTo(person.id) : selectPerson(person.id)) {
    const expanded = learning.authors.has(person.id);
    return row(person.name, [person.dates, taxonomy.label(person.id)].filter(Boolean).join(" · "), action, expanded ? "有主题图谱" : "");
  }
  function topicRow(topic, showAuthor = true) {
    const works = worksForTopic(topic);
    if (topic.author.mapTopics?.includes(topic)) return row(topic.title, topic.guide, () => {
      jumpTo(topic.id);
      showNodeInfo(topic.id);
    }, topic.archive ? "索引" : "主线");
    return row(topic.title, [showAuthor && topic.author.shortName, works.length + " 部作品"].filter(Boolean).join(" · "),
      () => selectNode(topic.id), "主题");
  }
  function workRow(work, showAuthor = false) {
    const detail = [showAuthor && work.author.shortName, work.attribution, work.volumes?.length && work.volumes.length + " 个分卷"].filter(Boolean).join(" · ");
    return row("《" + work.title + "》", detail || "作品与文本入口", () => selectNode(work.id), "作品");
  }
  function worksForTopic(topic) {
    return [...new Set([...topic.works, ...topic.relatedWorks])];
  }
  function partRow(part) {
    return row(part.name, part.location || part.title, () => selectNode(part.id), part.volume ? "分卷" : "章段");
  }
  function sectioned(target, entries, empty) {
    target.replaceChildren();
    let count = 0;
    for (const [title, items] of entries) {
      if (!items.length) continue;
      target.append(group(title, items, "panel-group"));
      count += items.length;
    }
    if (!count) target.append(el("p", "empty-text", empty));
  }
  function searchField(placeholder, value, change, target) {
    const wrap = el("label", "search-field");
    const icon = el("span", "glass");
    icon.setAttribute("aria-hidden", "true");
    const input = el("input");
    input.type = "search";
    input.placeholder = placeholder;
    input.value = value || "";
    input.autocomplete = "off";
    input.setAttribute("aria-label", placeholder);
    wrap.append(icon, input);
    input.addEventListener("input", () => change(input.value));
    input.addEventListener("keydown", event => {
      if (event.isComposing) return;
      const first = target.querySelector(".result-row");
      if (event.key === "ArrowDown" && first) { event.preventDefault(); first.focus(); }
      if (event.key === "Enter" && first) { event.preventDefault(); first.click(); }
    });
    target.addEventListener("keydown", event => {
      const rows = [...target.querySelectorAll(".result-row")];
      const index = rows.indexOf(document.activeElement);
      if (index < 0 || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const next = index + (event.key === "ArrowDown" ? 1 : -1);
      if (next < 0) input.focus();
      else rows[Math.min(rows.length - 1, next)].focus();
    });
    return wrap;
  }

  const searchIndex = {
    people: people.map(item => ({ item, text: [item.name, item.latin, taxonomy.label(item.id), ...(item.aliases || [])] })),
    topics: [...learning.topics.values()].filter(item => !item.author.mapTopics || item.author.mapTopics.includes(item))
      .map(item => ({ item, text: [item.title, item.author.shortName] })),
    works: [...learning.works.values()].map(item => ({ item, text: [item.title, ...(item.aliases || []), item.author.shortName] })),
    parts: [...learning.parts.values()].map(item => ({ item, text: [item.name, item.title] })),
  };

  function find(entries, term, max = Infinity) {
    return entries.map(({ item, text }) => {
      const weights = text.filter(Boolean).map(value => {
        const key = normalized(value);
        return key === term ? 5 : key.startsWith(term) ? 3 : key.includes(term) ? 1 : 0;
      });
      return { item, rank: Math.max(0, ...weights) };
    }).filter(match => match.rank > 0).sort((a, b) => b.rank - a.rank).slice(0, max).map(match => match.item);
  }
  function renderSearch() {
    const descriptor = activePanel, target = el("div");
    const draw = input => {
      descriptor.query = input;
      const term = normalized(input);
      if (!term) {
        sectioned(target, [
          ["已展开的人物", [...learning.authors.values()].map(author => personRow(author.person))],
        ], "");
        return;
      }
      const schoolMatches = [...taxonomy.schools.values()].filter(school =>
        [school.title, ...(school.aliases || [])].some(name => normalized(name).includes(term)));
      sectioned(target, [
        ["人物", find(searchIndex.people, term, 16).map(person => personRow(person))],
        ["主题", find(searchIndex.topics, term, 16).map(topic => topicRow(topic))],
        ["作品", find(searchIndex.works, term, 16).map(work => workRow(work, true))],
        ["分卷与章段", find(searchIndex.parts, term, 8).map(partRow)],
        ["思想传统", schoolMatches.map(school =>
          row(school.title, school.kind, () => setSchool(school.title, true)))],
      ], "没有找到匹配的节点。");
    };
    panelBody.append(searchField("搜索人物、主题、作品或章段", descriptor.query, draw, target), target);
    draw(descriptor.query || "");
  }

  function renderIndex() {
    const descriptor = activePanel;
    const target = el("div"), controls = el("div", "index-scope");
    const categories = el("div", "index-categories");
    categories.setAttribute("role", "group");
    categories.setAttribute("aria-label", "索引类别");
    const scope = el("select", "scope-select");
    scope.setAttribute("aria-label", "索引范围");
    controls.append(scope);
    const labels = new Map([["people", "人物"], ["topics", "人物主题"], ["works", "作品"], ["parts", "章段与分卷"]]);
    function localScope() {
      return view.objectId || view.topicId || view.authorId || "";
    }
    function localCategory() {
      return view.objectId ? "parts" : view.topicId ? "works" : view.authorId ? "topics" : "people";
    }
    function matching(category) {
      const records = searchIndex[category];
      const id = descriptor.scope;
      if (!id) return records;
      const topic = learning.topics.get(id);
      if (topic && category === "works") {
        const works = new Set(worksForTopic(topic));
        return records.filter(({ item }) => works.has(item));
      }
      const belongs = nodeId => {
        let node = world.nodesById.get(nodeId);
        while (node && node.id !== id) node = world.nodesById.get(node.parentId);
        return Boolean(node);
      };
      return records.filter(({ item }) => belongs(item.id));
    }
    if (descriptor.scope === undefined) descriptor.scope = localScope();
    if (descriptor.category === undefined) descriptor.category = localCategory();

    const categoryButtons = new Map();
    for (const [key, title] of labels) {
      const item = button(title, "index-category", () => { descriptor.category = key; draw(descriptor.query); });
      categoryButtons.set(key, item);
      categories.append(item);
    }
    const builders = { topics: item => topicRow(item, true), works: item => workRow(item, true), parts: partRow };
    function draw(value = "") {
      descriptor.query = value;
      const term = normalized(value);
      const category = descriptor.category;
      for (const [key, item] of categoryButtons) {
        const count = matching(key).length;
        item.disabled = !count;
        item.setAttribute("aria-pressed", String(category === key));
      }
      const entries = matching(category);
      const unfiltered = entries.map(entry => entry.item);
      const items = term ? find(entries, term) : unfiltered;
      const groups = new Map();
      for (const item of items) {
        const groupName = category === "people" ? eraById.get(item.era).title
          : category === "topics" ? item.author.shortName
          : category === "parts" ? world.nodesById.get(item.parentId).title
          : item.topic.title;
        if (!groups.has(groupName)) groups.set(groupName, []);
        groups.get(groupName).push(category === "people" ? personRow(item) : builders[category](item));
      }
      sectioned(target, groups, "当前范围没有匹配的节点。");
    }
    function options() {
      const previous = descriptor.scope || "";
      const current = [view.authorId, view.topicId, view.objectId].filter(Boolean);
      const ids = [...new Set([...current, previous, ...learning.authors.keys()].filter(Boolean))];
      scope.replaceChildren(el("option", "", "整张星图"), ...ids.map(id => {
        const item = el("option", "", world.nodesById.get(id).label);
        item.value = id;
        return item;
      }));
      scope.options[0].value = "";
      scope.value = previous;
    }
    function defaultCategory(id) {
      const node = world.nodesById.get(id);
      return !node ? "people" : node.depth === 0 ? "topics" : node.depth === 1 ? "works" : "parts";
    }
    scope.addEventListener("change", () => {
      descriptor.scope = scope.value;
      descriptor.followView = false;
      if (!matching(descriptor.category).length) descriptor.category = defaultCategory(descriptor.scope);
      draw(descriptor.query);
    });
    descriptor.refreshScope = () => {
      if (descriptor.followView !== false && descriptor.scope !== localScope()) {
        descriptor.scope = localScope();
        descriptor.category = localCategory();
        draw(descriptor.query);
      }
      options();
    };
    panelBody.append(controls, categories, searchField("筛选当前索引", descriptor.query, draw, target), target);
    options();
    draw(descriptor.query);
  }
  function renderTraditions() {
    const descriptor = activePanel, target = el("div");
    const options = [...taxonomy.schools.values()];
    const draw = input => {
      descriptor.query = input;
      const term = normalized(input), groups = new Map();
      for (const school of options) {
        if (![school.title, ...(school.aliases || [])].some(termOfSchool => normalized(termOfSchool).includes(term))) continue;
        if (!groups.has(school.group)) groups.set(school.group, []);
        const count = [...school.members.keys()].filter(id => !state.era || world.byId.get(id).era === state.era).length;
        const item = row(school.title, school.kind + " · " + count + " 位人物", () => setSchool(school.title));
        item.setAttribute("aria-pressed", String(school.title === state.school));
        groups.get(school.group).push(item);
      }
      sectioned(target, groups, "没有找到匹配的思想传统。");
    };
    panelBody.append(searchField("筛选传统、学派或主义", descriptor.query, draw, target), target);
    draw(descriptor.query || "");
  }

  function locateButton(id, text = "在星图中定位") {
    return button(text, "control reader-launch", () => jumpTo(id));
  }
  function refs(title, items) {
    const valid = items.filter(item => item?.url);
    return valid.length ? group(title, valid.map(({ label, url }) => link(label, url))) : el("div");
  }
  function readingNote(note) {
    if (!note) return null;
    const [title, explanation, location, closeReading, sources] = note;
    const callout = group(title, [el("p", "", explanation)], "detail-section reading-note");
    if (closeReading) {
      callout.append(el("h4", "", location || "细读"), el("p", "", closeReading));
    }
    for (const source of sources || []) callout.append(link(source.label, source.url));
    return callout;
  }
  function addReadingNote(note) {
    const item = readingNote(note);
    if (item) panelBody.append(item);
  }
  function showWork(person, title, nested = true) {
    const work = learning.authors.get(person.id)?.works.get(title);
    if (work) showNodeInfo(work.id, nested);
    else showPanel({ kind: "work", person, title }, nested);
  }
  function renderProfile(person) {
    panelBody.append(el("p", "scope-tag", person.latin));
    const author = learning.authors.get(person.id);
    if (author) {
      panelBody.append(el("p", "intro-text", author.mapGuide?.intro || author.description), locateButton(person.id, "定位到人物与主题"));
      if (author.mapGuide) panelBody.append(el("p", "intro-text", author.mapGuide.scope));
      panelBody.append(group(author.mapGuide ? "思想主线与原著研读" : "主题",
        (author.mapTopics || author.topics).map(topic => topicRow(topic, false))));
      if (author.corpus) panelBody.append(group("作品收录范围", [el("p", "intro-text", author.corpus.note),
        ...author.corpus.references.map(source => link(source.label, source.url))]));
      panelBody.append(group("作品目录", author.catalogue.map(work => workRow(work))));
    }
    const memberships = taxonomy.entries(person.id);
    if (memberships.length) {
      const chips = el("div", "chips");
      for (const { school, role } of memberships) {
        const item = button(school.title, "chip", () => setSchool(school.title, true));
        item.append(el("span", "", role));
        chips.append(item);
      }
      panelBody.append(group("思想传统", [chips]));
      const school = taxonomy.schools.get(state.school);
      if (school?.members.has(person.id)) {
        panelBody.append(el("p", "intro-text", school.description), link("查看传统分类依据", school.source));
      }
    }
    const connections = related.get(person.id);
    if (connections.length) panelBody.append(group("人物关系", connections.map(edge => {
      const opposite = world.byId.get(edge.a === person.id ? edge.b : edge.a);
      const cross = opposite.era !== person.era ? " · " + eraById.get(opposite.era).title : "";
      return row(edge.name, edge.type + cross, () => selectEdge(edge.id, true));
    })));
    panelBody.append(link("人物参考资料", person.source));
  }
  function renderRelation(edge) {
    const from = world.byId.get(edge.a), to = world.byId.get(edge.b);
    panelBody.append(el("p", "intro-text", edge.note),
      group("人物", [personRow(from, () => selectPerson(from.id, true)), personRow(to, () => selectPerson(to.id, true))]));
    if (edge.reference?.work && (learning.authors.get(to.id)?.works.has(edge.reference.work) || to.works.includes(edge.reference.work))) {
      panelBody.append(row("《" + edge.reference.work + "》", to.name, () => showWork(to, edge.reference.work)));
    }
    panelBody.append(group("关系依据", [link(edge.reference?.label || "关系参考资料", edge.source),
      ...(edge.additionalReference?.url ? [link(edge.additionalReference.label, edge.additionalReference.url)] : []),
      el("div", "source-line", referenceTypes[edge.reference?.kind] || "参考资料入口")]));
  }
  function renderWork({ person, title, work }) {
    if (work) {
      if (work.attribution) panelBody.append(el("p", "scope-tag", work.attribution));
      if (work.description) panelBody.append(el("p", "intro-text", work.description));
      addReadingNote(work.readingNote);
      const workParts = [...learning.parts.values()].filter(part => part.parentId === work.id);
      const volumes = workParts.filter(part => part.volume);
      const study = workParts.filter(part => !part.volume);
      if (volumes.length) panelBody.append(group("原著分卷", volumes.map(part =>
        row(part.name, part.readingNote?.[0] || part.note, () => showNodeInfo(part.id, true), "分卷"))));
      if (study.length) panelBody.append(group("章段导读", study.map(part =>
        row(part.name, part.location || part.title, () => showNodeInfo(part.id, true), "章段"))));
      panelBody.append(refs("作品来源", [
        { label: "原文或译本", url: work.source }, ...(work.additionalSources || []), { label: "版本和目录", url: work.catalog },
      ]));
      panelBody.append(locateButton(work.id));
    }
    const connections = related.get(person.id).filter(edge => edge.b === person.id && edge.reference?.work === title);
    if (connections.length) panelBody.append(group("作品中的人物关系", connections.map(edge =>
      row(edge.name, edge.type, () => selectEdge(edge.id, true)))));
  }
  function renderTheme(topic) {
    if (topic.guide) panelBody.append(el("p", "intro-text", topic.guide));
    panelBody.append(locateButton(topic.id));
    if (topic.author.mapTopics?.includes(topic)) {
      const neighbors = topic.author.mapGuide.relations.filter(([a,b]) => a === topic.key || b === topic.key);
      panelBody.append(group("关键著作", topic.works.map(work => row("《" + work.title + "》", work.description, () => {
        jumpTo(work.id);
        showNodeInfo(work.id);
      }, "作品"))));
      panelBody.append(group("与其他主线的关系", neighbors.map(([a,b,label,note]) => {
        const next = topic.author.mapTopics.find(item => item.key === (a === topic.key ? b : a));
        return row(label + " · " + next.title, note, () => showNodeInfo(next.id, true), "主线");
      })));
      return;
    }
    const topicWorks = worksForTopic(topic);
    if (topicWorks.length) panelBody.append(group("作品", topicWorks.map(work => workRow(work))));
  }
  function renderPart(part) {
    const work = part.work;
    if (part.volume) {
      if (part.readingNote) addReadingNote(part.readingNote);
      else if (work.description) if (work.description) panelBody.append(el("p", "intro-text", work.description));
    } else if (part.text) panelBody.append(el("p", "reading-answer", part.text));
    if (part.note) panelBody.append(el("p", "intro-text", part.note));
    const location = [work.edition, part.location].filter(Boolean).join(" · ");
    if (location) panelBody.append(group("原著定位 · 编者导读", [el("p", "", location)]));
    panelBody.append(refs("文本与版本", [
      {label: part.editorialPassage || part.volume ? "原文或译本" : "文本或版本入口", url: part.reference || work.source || work.catalog},
      ...(part.sources || []),
    ]), workRow(work));
  }

  $("mode-history").addEventListener("click", () => setMode("history"));
  $("mode-structure").addEventListener("click", () => setMode("structure"));
  $("open-search").addEventListener("click", () => menu("search"));
  $("index-tab").addEventListener("click", () => menu("index"));
  $("open-traditions").addEventListener("click", () => menu("traditions"));
  $("clear-school").addEventListener("click", () => state.school ? setSchool("") : setDomain(""));
  $("empty-reset").addEventListener("click", resetView);
  $("reset").addEventListener("click", resetView);
  $("zoom-out").addEventListener("click", () => chart.zoomBy(.8));
  $("zoom-in").addEventListener("click", () => chart.zoomBy(1.25));
  $("line-switch").addEventListener("click", () => {
    state.all = !state.all;
    clearSelection();
  });
  $("back-to-layer").addEventListener("click", backCamera);
  $("comparison-open").addEventListener("click", () => selectEdge(state.comparison));
  $("comparison-fit").addEventListener("click", fitComparison);
  $("comparison-clear").addEventListener("click", clearComparison);
  for (const [control, end] of [["comparison-from", "a"], ["comparison-to", "b"]]) {
    $(control).addEventListener("click", () => jumpTo(world.edgeById.get(state.comparison)[end]));
  }
  $("panel-back").addEventListener("click", backPanel);
  $("close-panel").addEventListener("click", () => dismissPanel());
  document.addEventListener("keydown", event => {
    if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Escape" && activePanel) {
      event.preventDefault();
      dismissPanel();
    } else if (event.key === "/" && !event.target.closest("input, select, textarea, [contenteditable]")) {
      event.preventDefault();
      menu("search");
    }
  });

  chart.assignScene(state.mode === "structure" ? structureScene : world);
  renderMap();
})();
