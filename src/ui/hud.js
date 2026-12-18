import { nodeLabels } from "../engine/graph-model.js";
import { categories } from "../engine/state.js";
import { eras, lineStyles } from "./canvas-renderer.js";

const get = id => document.getElementById(id);
const levelTitles = ["I · 银河全景", "II · 人物星仪", "III · 原著章段"];
const eraLabelById = new Map(eras.map(e => [e.id, e.title]));
const maturityLabels = { catalog: "目录", guided: "导读", deep: "细读" };

const researchHosts = new Map([
  ["plato.stanford.edu", "研究资料（SEP）"],
  ["iep.utm.edu", "研究资料（IEP）"],
  ["projectvox.org", "研究资料"],
  ["mathshistory.st-andrews.ac.uk", "研究资料"],
  ["www.treccani.it", "研究资料"],
  ["oyc.yale.edu", "研究资料"],
  ["www.college-de-france.fr", "研究资料"],
  ["www.academie-francaise.fr", "研究资料"],
  ["www.cercleferdinanddesaussure.org", "研究资料"],
  ["www.bge-geneve.ch", "研究资料"],
  ["rhetoric.berkeley.edu", "研究资料"],
]);

const editionHosts = new Set([
  "cup.columbia.edu",
  "hackettpublishing.com",
  "link.springer.com",
  "mitpress.mit.edu",
  "nupress.northwestern.edu",
  "press.uchicago.edu",
  "teol.ku.dk",
  "www.cornellpress.cornell.edu",
  "www.fischerverlage.de",
  "www.frommann-holzboog.de",
  "www.klostermann.de",
  "www.leseditionsdeminuit.fr",
  "www.mohrsiebeck.com",
  "www.seuil.com",
  "www.suhrkamp.de",
  "www.ucpress.edu",
  "www.wiley.com",
  "yalebooks.yale.edu",
]);

function describeUrl(url, primaryLabel = "原文或译本") {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return { kind: "primary", label: primaryLabel };
  }
  if (researchHosts.has(host)) return { kind: "research", label: researchHosts.get(host) };
  if (editionHosts.has(host)) return { kind: "edition", label: "版本与出版信息" };
  return { kind: "primary", label: primaryLabel };
}

function catalogLabel(url) {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "版本和目录";
  }
  if (host === "plato.stanford.edu") return "条目与目录（SEP）";
  if (host === "iep.utm.edu") return "条目与目录（IEP）";
  return "版本和目录";
}

function element(tag, className, text) {
  const item = document.createElement(tag);
  if (className) item.className = className;
  if (text) item.textContent = text;
  return item;
}

function button(text, className, action) {
  const item = element("button", className, text);
  item.type = "button";
  item.addEventListener("click", action);
  return item;
}

function link(label, url) {
  const item = element("a", "detail-link", label);
  item.href = url;
  item.target = "_blank";
  item.rel = "noopener noreferrer";
  return item;
}

function appendInline(target, text) {
  const source = String(text || "");
  const pattern = /\*\*([^*\n]+?)\*\*/gu;
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    if (match.index > last) target.append(document.createTextNode(source.slice(last, match.index)));
    target.append(element("strong", "", match[1]));
    last = match.index + match[0].length;
  }
  if (last < source.length) target.append(document.createTextNode(source.slice(last)));
}

function row(label, description, action, meta, onHover) {
  const item = button("", "folio-row", action);
  const head = element("span", "folio-row-head");
  head.append(element("strong", "", label));
  if (meta) head.append(element("small", "folio-row-meta", meta));
  item.append(head);
  if (description) {
    const sub = element("small", "folio-row-sub");
    appendInline(sub, description);
    item.append(sub);
  }
  if (onHover) {
    item.addEventListener("pointerenter", () => onHover(true));
    item.addEventListener("pointerleave", () => onHover(false));
    item.addEventListener("focus", () => onHover(true));
    item.addEventListener("blur", () => onHover(false));
  }
  return item;
}

function group(title, items, className = "detail-section") {
  const section = element("section", className);
  if (title) section.append(element("h3", "", title));
  section.append(...items);
  return section;
}

function refs(title, sources) {
  const seen = new Set();
  const links = [];
  for (const source of sources) {
    if (!source?.url || seen.has(source.url)) continue;
    seen.add(source.url);
    links.push(link(source.label, source.url));
  }
  return links.length ? group(title, links) : null;
}

function paragraphs(text, className = "") {
  return (text || "").split(/\r?\n\s*\r?\n/u)
    .filter(part => part.trim())
    .map(part => {
      const node = element("p", className);
      appendInline(node, part);
      return node;
    });
}

function readingNote(note, sectionLocation) {
  if (!note) return null;
  const content = paragraphs(note.summary);
  if (note.location && note.location !== sectionLocation) {
    content.push(element("h4", "", note.location));
  }
  content.push(...paragraphs(note.closeReading));
  content.push(...note.sources.map(source => link(source.label, source.url)));
  return group(note.title || "阅读说明", content, "detail-section reading-note");
}

function field(placeholder, value, onInput) {
  const label = element("label", "folio-search-field");
  const input = element("input");
  input.type = "search";
  input.placeholder = placeholder;
  input.setAttribute("aria-label", placeholder);
  input.value = value;
  input.addEventListener("input", () => onInput(input.value));
  label.append(input);
  return label;
}

export function createHud({ graph, state, actions }) {
  const atlas = get("atlas");
  const panel = get("reading-panel");
  const body = get("panel-body");
  const title = get("panel-title");
  const subtitle = get("panel-subtitle");
  const crumbs = get("panel-crumbs");
  const menuButtons = { index: get("index-tab"), traditions: get("open-traditions") };
  const legend = get("map-legend");
  const rulerYears = get("ruler-years");
  const searchModal = get("search-modal");
  const searchInput = get("search-input");
  const searchResults = get("search-results");
  const openSearchBtn = get("open-search");
  const instrumentsPopover = get("instruments-popover");
  const instrumentsToggle = get("instruments-toggle");
  const folioProgressBar = get("folio-progress-bar");
  const zenToggle = get("zen-toggle");
  const zenExit = get("zen-exit");

  const zoomValueEl = get("zoom-value");
  const levelIndicatorEl = get("level-indicator");
  const scaleBadgeEl = get("scale-badge");
  const panelBackEl = get("panel-back");
  const panelKickerEl = get("panel-kicker");
  const modeHistoryEl = get("mode-history");
  const modeStructureEl = get("mode-structure");
  const historyRulerEl = get("history-ruler");
  const nebulaNavEl = get("nebula-nav");
  const clearSchoolEl = get("clear-school");
  const mapCountEl = get("map-count");
  const mapEmptyEl = get("map-empty");
  const lineSwitchEl = get("line-switch");
  const dialogueSwitchEl = get("dialogue-switch");
  const orbitSwitchEl = get("orbit-switch");

  let panelTrigger;
  let lastLevel = -1;
  let lastZoomDisplay = "";
  let searchOpen = false;
  let searchActiveIndex = -1;
  let searchActionList = [];
  let lastTicksKey = "";
  let rulerBox = { left: 0, width: 0 };
  let folioMaxScroll = -1;
  const tickPool = [];

  function measureRuler() {
    if (!rulerYears) return;
    const rect = rulerYears.getBoundingClientRect();
    rulerBox = { left: rect.left, width: rect.width };
  }
  function measureFolioScroll() {
    folioMaxScroll = Math.max(0, body.scrollHeight - body.clientHeight);
  }
  if (typeof ResizeObserver !== "undefined") {
    if (rulerYears) new ResizeObserver(measureRuler).observe(rulerYears);
    new ResizeObserver(measureFolioScroll).observe(body);
  }
  window.addEventListener("resize", measureRuler, { passive: true });
  measureRuler();

  function displayNodeTitle(node) {
    if (!node) return "";
    return node.kind === "work" ? `《${node.label}》` : node.label;
  }

  function nodeRow(node, owner = false) {
    const { record } = node;
    const sub = node.kind === "person"
      ? [record.latin, record.dates].filter(Boolean).join(" · ")
      : [owner ? graph.nodes.get(node.personId).label : "", record.location || ""].filter(Boolean).join(" · ");
    const rightMeta = node.kind === "work"
      ? (record.year || maturityLabels[record.maturity] || "")
      : nodeLabels[node.kind];
    return row(
      displayNodeTitle(node),
      sub,
      () => actions.selectNode(node.id, true),
      rightMeta,
      active => actions.onPreviewHover?.(active ? node.id : null),
    );
  }

  function edgeTitle(edge) {
    if (edge.title) return edge.title;
    if (edge.kind !== "history") {
      const a = displayNodeTitle(graph.nodes.get(edge.from));
      const b = displayNodeTitle(graph.nodes.get(edge.to));
      if (edge.kind === "theme-relation" && edge.label) return `${a} · ${edge.label} · ${b}`;
      return `${a} → ${b}`;
    }
    if (edge.label) return edge.label;
    const a = graph.nodes.get(edge.fromPerson).label;
    const b = graph.nodes.get(edge.toPerson).label;
    if (edge.type === "师承") return b + "师从" + a;
    if (edge.type === "交往") return a + "与" + b + "的交往";
    if (edge.type === "对读") return a + " ↔ " + b + " · 问题对读";
    return b + edge.type + a;
  }

  function edgeRow(edge) {
    return row(
      edgeTitle(edge),
      "",
      () => actions.selectEdge(edge.id, true),
      edge.type,
      active => actions.onPreviewHover?.(active ? edge.id : null),
    );
  }

  function add(...items) {
    body.append(...items.filter(Boolean));
  }

  function actionBar(...buttons) {
    const bar = element("div", "folio-actions");
    bar.append(...buttons.filter(Boolean));
    return bar;
  }

  function locateBtn(id, text = "在星图中定位") {
    return button(text, "editorial-action", () => actions.locateNode(id));
  }

  function renderCrumbs(node) {
    crumbs.replaceChildren();
    if (!node || !node.depth) return;
    const person = graph.nodes.get(node.personId);
    const items = [person];
    if (node.depth === 2 && node.workId) {
      const work = graph.nodes.get(node.workId);
      if (work) items.push(work);
    }
    items.forEach((item, idx) => {
      if (idx > 0) crumbs.append(element("span", "crumb-sep", "›"));
      crumbs.append(button(displayNodeTitle(item), "crumb-link", () => actions.selectNode(item.id, true)));
    });
  }

  function renderPerson(node) {
    const person = node.record;
    const system = graph.systems.get(node.id);
    const traditionLinks = system.traditions.map(({ traditionId, role }) => {
      const tradition = graph.traditionById.get(traditionId);
      const item = button("", "tradition-link", () => actions.setTradition(traditionId));
      item.append(element("span", "tradition-title", tradition.title));
      if (role) item.append(element("small", "tradition-role", role));
      return item;
    });
    const related = graph.edgesByNode.get(node.id).filter(edge => edge.kind === "history");
    add(
      ...paragraphs(person.summary, "prose"),
      ...paragraphs(person.scopeNote, "prose prose-muted"),
      actionBar(locateBtn(node.id, "定位星仪")),
      system.themes.length && group("核心问题", system.themes.map(theme => nodeRow(theme))),
      system.works.length && group("代表著作", system.works.map(work => nodeRow(work))),
      person.corpus && group("典籍版本与收录", [
        ...paragraphs(person.corpus.note, "prose-small"),
        ...person.corpus.references.map(({ label, url }) => link(label, url)),
      ]),
    );
    const tradWrap = element("div", "tradition-list");
    tradWrap.append(...traditionLinks);
    add(
      group("思想传统", [tradWrap]),
      related.length && group("思想脉络与争论", related.map(edgeRow)),
      refs("参考资料", [{ label: "人物条目与文献", url: person.source }, ...(person.additionalSources ?? [])]),
    );
  }

  function renderTheme(node) {
    const { guide, workIds } = node.record;
    const neighbors = graph.edgesByNode.get(node.id).filter(edge => edge.kind === "theme-relation");
    add(
      ...paragraphs(guide, "prose"),
      actionBar(locateBtn(node.id, "定位问题星核")),
      group("关联著作", workIds.map(id => nodeRow(graph.nodes.get(id)))),
      neighbors.length && group("内在问题张力", neighbors.map(edge => {
        const next = graph.nodes.get(edge.from === node.id ? edge.to : edge.from);
        return row(next.label, edge.note, () => actions.selectNode(next.id, true), edge.label);
      })),
    );
  }

  function renderWork(node) {
    const work = node.record;
    const sections = graph.systems.get(node.personId).sectionsByWork.get(node.id);
    const connected = graph.edgesByNode.get(node.id);
    const themeRows = connected.filter(edge => edge.kind === "theme-work").map(edge => nodeRow(graph.nodes.get(edge.from)));
    const history = connected.filter(edge => edge.kind === "history");
    add(
      ...paragraphs(work.description, "prose"),
      work.edition && element("p", "source-line", work.edition),
      readingNote(work.readingNote),
      actionBar(locateBtn(node.id, sections.length ? "展开著作与章段星仪" : "定位著作行星")),
      themeRows.length && group("关联核心问题", themeRows),
    );
    for (const kind of ["volume", "chapter"]) {
      const rows = sections.filter(section => section.kind === kind).map(section => nodeRow(section));
      if (rows.length) add(group(kind === "volume" ? "原著分卷" : "原著章段", rows));
    }
    const workSources = [
      work.source && { label: describeUrl(work.source, "原文或译本").label, url: work.source },
      ...(work.additionalSources ?? []),
      work.catalog && { label: catalogLabel(work.catalog), url: work.catalog },
    ];
    add(history.length && group("著作中的历史对话", history.map(edgeRow)), refs("版本与来源", workSources));
  }

  function renderSection(node) {
    const section = node.record;
    const work = graph.nodes.get(node.workId);
    const location = [section.location, work.record.edition].filter(Boolean).join(" · ");
    const refUrl = section.reference || work.record.source || work.record.catalog;
    const refMeta = refUrl ? describeUrl(refUrl, "原文或译本") : null;
    add(
      location && group("原著定位", [element("p", "location-line", location)]),
      section.text && group(section.editorialPassage ? "文本导读" : "原著节选", paragraphs(section.text, "prose")),
      readingNote(section.readingNote, section.location),
      ...paragraphs(section.note, "prose prose-muted"),
      actionBar(locateBtn(node.id, "定位章段卫星")),
      refMeta && refs("文本与来源", [{ label: refMeta.label, url: refUrl }]),
      group("所属著作", [nodeRow(work)]),
    );
  }

  function renderRelation(edge) {
    const { from, to } = graph.resolveEdgeEndpoints(edge, 2);
    const fromNode = graph.nodes.get(from);
    const toNode = graph.nodes.get(to);
    const endpoints = [fromNode, toNode].filter(Boolean).map(node => nodeRow(node, edge.kind === "history"));
    const internalSummary = edge.kind === "theme-work"
      ? (fromNode?.record?.guide || toNode?.record?.description || "核心问题与代表著作之间的多对多关联。")
      : "";
    add(
      ...paragraphs(edge.note || internalSummary, "prose"),
      edge.kind === "history" && actionBar(button("两端同屏观照", "editorial-action", () => actions.fitEdge(edge))),
      group("关系两端", endpoints),
    );
    if (edge.kind === "history") {
      const shownUrls = new Set();
      const items = [];
      const appendRef = ref => {
        if (!ref) return;
        if (ref.url) {
          shownUrls.add(ref.url);
          items.push(link(ref.label, ref.url));
        } else if (ref.label) {
          items.push(element("p", "prose-small", ref.label));
        }
      };
      appendRef(edge.reference);
      appendRef(edge.additionalReference);
      let sourceMeta = null;
      if (edge.source && !shownUrls.has(edge.source)) {
        sourceMeta = describeUrl(edge.source, "原文或译本");
        items.push(link(sourceMeta.label, edge.source));
      }
      const primaryRef = edge.reference.kind === "primary";
      let kindLine = primaryRef ? "所引文献：原始文献" : "所引文献：研究文献";
      if (primaryRef && !edge.reference.url && sourceMeta && sourceMeta.kind !== "primary") {
        kindLine += "（当前外链为研究资料）";
      } else if (primaryRef && edge.reference.url && describeUrl(edge.reference.url).kind !== "primary") {
        kindLine += "（当前外链为研究资料）";
      }
      add(items.length && group("关系依据", items), element("p", "source-line", kindLine));
    }
  }

  function listResults(target, rows, empty) {
    target.replaceChildren(...(rows.length ? rows : [element("p", "empty-text", empty)]));
  }

  function renderIndex() {
    const controls = element("div", "index-categories");
    const scope = element("select", "scope-select");
    scope.setAttribute("aria-label", "按作者筛选索引");
    const people = state.search("", "person");
    const optFrag = document.createDocumentFragment();
    for (const [id, label] of [["", "全部哲学家"], ...people.map(node => [node.id, node.label])]) {
      const option = element("option", "", label);
      option.value = id;
      optFrag.append(option);
    }
    scope.append(optFrag);
    scope.value = state.value.indexPerson;
    const result = element("div", "index-list");
    let currentNodes = [];
    let hoveredIdx = -1;
    let drawRaf = 0;

    function rowIndex(event) {
      const btn = event.target?.closest?.(".folio-row");
      if (!btn || !result.contains(btn)) return -1;
      const idx = Number(btn.dataset.idx);
      return Number.isInteger(idx) ? idx : -1;
    }

    result.addEventListener("click", event => {
      const idx = rowIndex(event);
      if (idx >= 0 && currentNodes[idx]) actions.selectNode(currentNodes[idx].id, true);
    });
    result.addEventListener("pointerover", event => {
      const idx = rowIndex(event);
      if (idx === hoveredIdx) return;
      hoveredIdx = idx;
      actions.onPreviewHover?.(idx >= 0 && currentNodes[idx] ? currentNodes[idx].id : null);
    });
    result.addEventListener("pointerout", event => {
      if (hoveredIdx < 0) return;
      const next = event.relatedTarget?.closest?.(".folio-row");
      if (next && result.contains(next)) return;
      hoveredIdx = -1;
      actions.onPreviewHover?.(null);
    });
    result.addEventListener("focusin", event => {
      const idx = rowIndex(event);
      if (idx >= 0 && currentNodes[idx]) actions.onPreviewHover?.(currentNodes[idx].id);
    });
    result.addEventListener("focusout", event => {
      const next = event.relatedTarget?.closest?.(".folio-row");
      if (!next || !result.contains(next)) actions.onPreviewHover?.(null);
    });

    const tabs = categories.map(category => button(category.label, "index-category", () => {
      state.change({ category: category.id });
      draw();
    }));
    controls.append(...tabs);

    function draw() {
      drawRaf = 0;
      const { category, indexPerson, indexQuery } = state.value;
      tabs.forEach((tab, i) => tab.setAttribute("aria-pressed", String(categories[i].id === category)));
      currentNodes = state.search(indexQuery, category, indexPerson);
      hoveredIdx = -1;
      if (!currentNodes.length) {
        result.replaceChildren(element("p", "empty-text", "没有符合条件的条目。"));
        return;
      }
      const showOwner = !indexPerson;
      const frag = document.createDocumentFragment();
      for (let i = 0; i < currentNodes.length; i++) {
        const node = currentNodes[i];
        const { record } = node;
        const item = document.createElement("button");
        item.type = "button";
        item.className = "folio-row";
        item.dataset.idx = String(i);
        const head = element("span", "folio-row-head");
        head.append(element("strong", "", displayNodeTitle(node)));
        const rightMeta = node.kind === "work"
          ? (record.year || maturityLabels[record.maturity] || "")
          : nodeLabels[node.kind];
        if (rightMeta) head.append(element("small", "folio-row-meta", rightMeta));
        item.append(head);
        const subText = node.kind === "person"
          ? (record.latin && record.dates ? `${record.latin} · ${record.dates}` : (record.latin || record.dates || ""))
          : (showOwner
            ? (record.location ? `${graph.nodes.get(node.personId).label} · ${record.location}` : graph.nodes.get(node.personId).label)
            : (record.location || ""));
        if (subText) {
          const sub = element("small", "folio-row-sub");
          appendInline(sub, subText);
          item.append(sub);
        }
        frag.append(item);
      }
      result.replaceChildren(frag);
      folioMaxScroll = -1;
    }

    function scheduleDraw() {
      if (!drawRaf) drawRaf = requestAnimationFrame(draw);
    }

    scope.addEventListener("change", () => {
      state.change({ indexPerson: scope.value });
      draw();
    });
    add(
      controls,
      field("筛选索引条目…", state.value.indexQuery, indexQuery => {
        state.change({ indexQuery });
        scheduleDraw();
      }),
      scope,
      result,
    );
    draw();
  }

  function renderTraditions() {
    const result = element("div", "index-list");
    function draw(query) {
      const groups = new Map();
      for (const tradition of graph.traditionById.values()) {
        if (![tradition.title, ...tradition.aliases].some(label => label.toLowerCase().includes(query.trim().toLowerCase()))) continue;
        if (!groups.has(tradition.group)) groups.set(tradition.group, []);
        groups.get(tradition.group).push(row(
          tradition.title,
          tradition.kind,
          () => actions.setTradition(tradition.id),
          tradition.members.length + " 人",
        ));
      }
      listResults(result, Array.from(groups, ([name, rows]) => group(name, rows, "detail-section")), "没有匹配的思想传统。");
    }
    add(field("筛选思想传统或学派…", state.value.traditionQuery, traditionQuery => {
      state.change({ traditionQuery });
      draw(traditionQuery);
    }), result);
    draw(state.value.traditionQuery);
  }

  function renderPanel(entry, before) {
    const hadFocus = panel.contains(document.activeElement);
    const isOpen = Boolean(entry);
    panel.dataset.open = String(isOpen);
    atlas.dataset.folio = String(isOpen);
    atlas.dataset.folioExpanded = String(isOpen && panel.dataset.expanded === "true");
    panel.inert = !isOpen;
    for (const [kind, trigger] of Object.entries(menuButtons)) {
      trigger.setAttribute("aria-expanded", String(entry?.kind === kind));
    }
    if (!entry) {
      crumbs.replaceChildren();
      if (hadFocus) (panelTrigger?.isConnected ? panelTrigger : get("viewport")).focus({ preventScroll: true });
      return;
    }
    if (!before) panelTrigger = document.activeElement;
    panel.dataset.kind = entry.kind === "node" || entry.kind === "relation" ? "reading" : "menu";
    panelBackEl.hidden = state.value.panel.length < 2;
    const kicker = panelKickerEl;
    kicker.hidden = true;
    subtitle.hidden = true;
    crumbs.replaceChildren();
    body.replaceChildren();
    folioMaxScroll = -1;

    if (entry.kind === "node") {
      const node = graph.nodes.get(entry.id);
      renderCrumbs(node);
      title.textContent = displayNodeTitle(node);
      if (node.kind === "person") {
        kicker.textContent = ["人物", eraLabelById.get(node.record.era)].filter(Boolean).join(" · ");
        subtitle.textContent = [node.record.latin, node.record.dates].filter(Boolean).join(" · ");
        subtitle.hidden = !subtitle.textContent;
      } else if (node.kind === "work") {
        kicker.textContent = [graph.nodes.get(node.personId).label, "著作"].join(" · ");
        subtitle.textContent = [node.record.year, maturityLabels[node.record.maturity], node.record.attribution].filter(Boolean).join(" · ");
        subtitle.hidden = !subtitle.textContent;
      } else {
        kicker.textContent = [graph.nodes.get(node.personId).label, nodeLabels[node.kind]].filter(Boolean).join(" · ");
      }
      kicker.hidden = false;
      ({ person: renderPerson, theme: renderTheme, work: renderWork, volume: renderSection, chapter: renderSection })[node.kind](node);
    } else if (entry.kind === "relation") {
      const edge = graph.edges.get(entry.id);
      title.textContent = edgeTitle(edge);
      if (edge.kind === "history") {
        kicker.textContent = edge.type === "对读" ? "跨时代问题对读（非历史影响）" : `跨人物思想脉络 · ${edge.type}`;
      } else {
        const owner = graph.nodes.get(graph.nodes.get(edge.from)?.personId)?.label;
        const kindLabel = edge.kind === "theme-work" ? "问题与著作关联" : "核心问题关联";
        kicker.textContent = [owner, kindLabel].filter(Boolean).join(" · ");
      }
      kicker.hidden = false;
      renderRelation(edge);
    } else {
      title.textContent = { index: "图谱索引", traditions: "思想传统" }[entry.kind] || "";
      kicker.textContent = entry.kind === "index" ? "INDEX CATALOGUE" : "TRADITIONS & SCHOOLS";
      kicker.hidden = false;
      ({ index: renderIndex, traditions: renderTraditions })[entry.kind]?.();
    }
    body.scrollTop = 0;
    if (folioProgressBar) folioProgressBar.style.transform = "scaleX(0)";
    (body.querySelector("input") ?? title).focus({ preventScroll: true });
  }

  body.addEventListener("scroll", () => {
    if (!folioProgressBar) return;
    if (folioMaxScroll < 0) measureFolioScroll();
    const progress = folioMaxScroll > 8 ? Math.min(1, Math.max(0, body.scrollTop / folioMaxScroll)) : 0;
    folioProgressBar.style.transform = `scaleX(${progress.toFixed(4)})`;
  }, { passive: true });

  /* ==========================================================================
     Centered Library Command-Palette Search
     ========================================================================== */

  function setSearchOpen(open) {
    searchOpen = Boolean(open);
    searchModal.dataset.open = String(searchOpen);
    searchModal.inert = !searchOpen;
    openSearchBtn.setAttribute("aria-expanded", String(searchOpen));
    if (searchOpen) {
      closeInstruments();
      searchInput.value = "";
      state.change({ query: "" });
      renderSearchResults("");
      requestAnimationFrame(() => searchInput.focus());
    } else {
      get("viewport").focus({ preventScroll: true });
    }
  }

  function updateActiveSearchItem(nextIdx) {
    const items = searchResults.querySelectorAll(".search-item");
    if (!items.length) {
      searchActiveIndex = -1;
      return;
    }
    searchActiveIndex = ((nextIdx % items.length) + items.length) % items.length;
    items.forEach((el, idx) => {
      el.classList.toggle("is-active", idx === searchActiveIndex);
      if (idx === searchActiveIndex) el.scrollIntoView({ block: "nearest" });
    });
  }

  function renderSearchResults(query) {
    searchResults.replaceChildren();
    searchActionList = [];
    searchActiveIndex = -1;
    const trimmed = query.trim();

    if (!trimmed) {
      const featuredPeople = ["augustine", "kant", "hume", "plato", "descartes", "nietzsche"]
        .map(id => graph.nodes.get(id))
        .filter(Boolean);
      const featuredSection = element("div", "search-group");
      featuredSection.append(element("div", "search-group-title", "推荐星仪入口"));
      for (const node of featuredPeople) {
        const idx = searchActionList.length;
        const act = () => { setSearchOpen(false); actions.selectNode(node.id); };
        searchActionList.push(act);
        const btn = button("", "search-item", act);
        btn.append(
          element("span", "search-item-title", node.label),
          element("span", "search-item-meta", `${node.record.latin} · ${node.record.dates}`),
        );
        btn.addEventListener("pointerenter", () => updateActiveSearchItem(idx));
        featuredSection.append(btn);
      }

      const humeKant = graph.edges.get("hume-kant");
      if (humeKant) {
        const relSection = element("div", "search-group");
        relSection.append(element("div", "search-group-title", "经典思想争论"));
        const idx = searchActionList.length;
        const act = () => {
          setSearchOpen(false);
          actions.selectEdge(humeKant.id);
          actions.fitEdge(humeKant);
        };
        searchActionList.push(act);
        const btn = button("", "search-item", act);
        btn.append(
          element("span", "search-item-title", edgeTitle(humeKant)),
          element("span", "search-item-meta", "休谟《人类理解研究》→ 康德《纯粹理性批判》"),
        );
        btn.addEventListener("pointerenter", () => updateActiveSearchItem(idx));
        relSection.append(btn);
        searchResults.append(featuredSection, relSection);
      } else {
        searchResults.append(featuredSection);
      }
      updateActiveSearchItem(0);
      return;
    }

    const matches = state.search(trimmed);
    let total = 0;
    for (const { id, label } of categories) {
      const list = matches.filter(node => (node.depth === 2 ? "section" : node.kind) === id).slice(0, 7);
      if (!list.length) continue;
      total += list.length;
      const sec = element("div", "search-group");
      sec.append(element("div", "search-group-title", label));
      for (const node of list) {
        const idx = searchActionList.length;
        const act = () => { setSearchOpen(false); actions.selectNode(node.id); };
        searchActionList.push(act);
        const meta = node.kind === "person"
          ? [node.record.latin, node.record.dates].filter(Boolean).join(" · ")
          : [graph.nodes.get(node.personId).label, node.record.year ?? node.record.location].filter(Boolean).join(" · ");
        const btn = button("", "search-item", act);
        btn.append(
          element("span", "search-item-title", displayNodeTitle(node)),
          element("span", "search-item-meta", meta),
        );
        btn.addEventListener("pointerenter", () => updateActiveSearchItem(idx));
        sec.append(btn);
      }
      searchResults.append(sec);
    }

    if (!total) {
      searchResults.append(element("p", "empty-text", "未在星图中找到匹配的哲学家、问题、著作或章段。"));
    } else {
      updateActiveSearchItem(0);
    }
  }

  searchInput.addEventListener("input", () => {
    state.change({ query: searchInput.value });
    renderSearchResults(searchInput.value);
  });

  searchInput.addEventListener("keydown", event => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      updateActiveSearchItem(searchActiveIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      updateActiveSearchItem(searchActiveIndex - 1);
    } else if (event.key === "Enter" && searchActiveIndex >= 0 && searchActionList[searchActiveIndex]) {
      event.preventDefault();
      searchActionList[searchActiveIndex]();
    } else if (event.key === "Escape") {
      event.preventDefault();
      setSearchOpen(false);
    }
  });

  openSearchBtn.addEventListener("click", () => setSearchOpen(!searchOpen));
  get("search-close").addEventListener("click", () => setSearchOpen(false));
  searchModal.addEventListener("click", event => {
    if (event.target === searchModal) setSearchOpen(false);
  });

  /* ==========================================================================
     Instruments Drawer & Zen Contemplation Mode
     ========================================================================== */

  function closeInstruments() {
    if (!instrumentsPopover.hidden) {
      instrumentsPopover.hidden = true;
      instrumentsToggle.setAttribute("aria-expanded", "false");
    }
  }

  instrumentsToggle.addEventListener("click", event => {
    event.stopPropagation();
    const nextOpen = instrumentsPopover.hidden;
    instrumentsPopover.hidden = !nextOpen;
    instrumentsToggle.setAttribute("aria-expanded", String(nextOpen));
  });

  document.addEventListener("pointerdown", event => {
    if (!instrumentsPopover.hidden && !event.target.closest("#micrometer")) {
      closeInstruments();
    }
  });

  function setZen(enabled) {
    const value = Boolean(enabled);
    atlas.dataset.zen = String(value);
    zenToggle.setAttribute("aria-pressed", String(value));
    if (value) {
      closeInstruments();
      if (searchOpen) setSearchOpen(false);
      if (state.value.panel.length) actions.closePanel();
    }
  }

  zenToggle.addEventListener("click", () => setZen(atlas.dataset.zen !== "true"));
  zenExit.addEventListener("click", () => setZen(false));

  /* ==========================================================================
     Bottom Frameless Vernier Era Strip & Problem Constellation Index
     ========================================================================== */

  const eraButtons = new Map();
  const eraItems = [{ id: "", title: "全部", color: "#e8c682" }, ...eras.map(e => ({ id: e.id, title: e.short, color: e.color }))];
  const eraNav = get("era-nav");
  eraItems.forEach((item, idx) => {
    if (idx > 0) eraNav.append(element("span", "strip-dot", "·"));
    const btn = button(item.title, "strip-btn", () => actions.setEra(item.id));
    btn.style.setProperty("--accent", item.color);
    eraButtons.set(item.id, btn);
    eraNav.append(btn);
  });

  const nebulaButtons = new Map();
  const nebulaItems = [{ id: "", title: "全部", color: "#e8cf9d" }, ...graph.data.nebulae];
  const nebulaNav = get("nebula-nav");
  nebulaItems.forEach((item, idx) => {
    if (idx > 0) nebulaNav.append(element("span", "strip-dot", "·"));
    const btn = button(item.title, "strip-btn nebula-btn", () => {
      const active = new Set(state.value.activeNebulae);
      if (!item.id) active.clear();
      else if (!active.delete(item.id)) active.add(item.id);
      state.change({ activeNebulae: [...active] });
    });
    btn.style.setProperty("--accent", item.color);
    nebulaButtons.set(item.id, btn);
    nebulaNav.append(btn);
  });

  /* ==========================================================================
     Wire Controls, Surface Toggle, Expandable Folio & Global Shortcuts
     ========================================================================== */

  get("brand-home").addEventListener("click", actions.home);
  get("mode-history").addEventListener("click", () => actions.setMode("history"));
  get("mode-structure").addEventListener("click", () => actions.setMode("structure"));
  get("clear-school").addEventListener("click", () => actions.setTradition(""));
  get("empty-reset").addEventListener("click", actions.home);
  get("reset").addEventListener("click", actions.home);
  get("zoom-in").addEventListener("click", () => actions.zoom(1.45));
  get("zoom-out").addEventListener("click", () => actions.zoom(1 / 1.45));
  get("line-switch").addEventListener("click", () => state.change({ mainOnly: !state.value.mainOnly }));
  get("orbit-switch").addEventListener("click", () => state.change({ orbitEnabled: !state.value.orbitEnabled }));
  get("dialogue-switch").addEventListener("click", () => state.change({ showDialogues: !state.value.showDialogues }));
  get("close-panel").addEventListener("click", actions.closePanel);
  get("panel-back").addEventListener("click", actions.backPanel);

  // Obsidian Folio (default) / Archival Vellum surface toggle
  const surfaceButton = get("toggle-surface");
  function applySurface(surface) {
    panel.dataset.surface = surface;
    surfaceButton.textContent = surface === "parchment" ? "夜墨" : "宣纸";
    try { localStorage.setItem("celestia-codex-surface", surface); } catch { /* ignore */ }
  }
  try {
    const saved = localStorage.getItem("celestia-codex-surface");
    if (saved === "parchment" || saved === "night") applySurface(saved);
  } catch { /* ignore */ }
  surfaceButton.addEventListener("click", () => {
    applySurface(panel.dataset.surface === "parchment" ? "night" : "parchment");
  });

  // Expandable reading folio width ("展卷" / "收卷")
  const expandButton = get("toggle-expand");
  expandButton.addEventListener("click", () => {
    const next = panel.dataset.expanded !== "true";
    panel.dataset.expanded = String(next);
    atlas.dataset.folioExpanded = String(panel.dataset.open === "true" && next);
    expandButton.textContent = next ? "收卷" : "展卷";
    folioMaxScroll = -1;
    actions.onLayoutChange?.();
  });

  for (const [kind, trigger] of Object.entries(menuButtons)) {
    trigger.addEventListener("click", () => {
      closeInstruments();
      if (state.value.panel.at(-1)?.kind === kind) actions.closePanel();
      else state.show({ kind });
    });
  }

  document.addEventListener("keydown", event => {
    const inField = Boolean(event.target.closest?.("input,textarea,select,[contenteditable]"));
    if (event.key === "Escape") {
      if (searchOpen) setSearchOpen(false);
      else if (atlas.dataset.zen === "true") setZen(false);
      else if (!instrumentsPopover.hidden) closeInstruments();
      else if (state.value.panel.length) actions.closePanel();
      return;
    }
    if (inField || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "/") {
      event.preventDefault();
      setSearchOpen(true);
    } else if (event.key === "h" || event.key === "H") {
      event.preventDefault();
      setZen(atlas.dataset.zen !== "true");
    }
  });

  function update(next, before) {
    if (next.panel !== before?.panel) {
      if (next.panel.length && atlas.dataset.zen === "true") setZen(false);
      renderPanel(next.panel.at(-1), before?.panel.at(-1));
    }
    if (next.mode === before?.mode
      && next.activeNebulae === before.activeNebulae
      && next.filters === before.filters
      && next.mainOnly === before.mainOnly
      && next.showDialogues === before.showDialogues
      && next.orbitEnabled === before.orbitEnabled) return;

    atlas.dataset.mode = next.mode;
    modeHistoryEl.setAttribute("aria-pressed", String(next.mode === "history"));
    modeStructureEl.setAttribute("aria-pressed", String(next.mode === "structure"));
    historyRulerEl.hidden = next.mode !== "history";
    nebulaNavEl.hidden = next.mode !== "structure";
    if (next.mode === "history") requestAnimationFrame(measureRuler);

    for (const [id, item] of nebulaButtons) {
      const pressed = id ? next.activeNebulae.includes(id) : !next.activeNebulae.length;
      item.setAttribute("aria-pressed", String(pressed));
    }
    for (const [id, item] of eraButtons) {
      item.setAttribute("aria-pressed", String(next.filters.era === id));
    }

    const tradition = graph.traditionById.get(next.filters.tradition);
    clearSchoolEl.hidden = !tradition;
    clearSchoolEl.textContent = tradition ? `× ${tradition.title}` : "";

    const count = state.filterPeople().length;
    mapCountEl.textContent = `收录 ${count} 位哲学家`;
    mapEmptyEl.hidden = Boolean(count);

    lineSwitchEl.textContent = next.mainOnly ? "主线脉络" : "全部关系";
    lineSwitchEl.setAttribute("aria-pressed", String(!next.mainOnly));

    dialogueSwitchEl.setAttribute("aria-pressed", String(Boolean(next.showDialogues)));

    orbitSwitchEl.setAttribute("aria-pressed", String(Boolean(next.orbitEnabled)));
    orbitSwitchEl.textContent = next.orbitEnabled ? "星仪公转 · 开" : "星仪公转 · 静";
  }

  function updateCamera(snapshot) {
    const { level, zoom, ticks, ovAlpha, mode } = snapshot;
    const zoomDisplay = zoom < 10 ? zoom.toFixed(1) + "×" : Math.round(zoom) + "×";
    if (zoomDisplay !== lastZoomDisplay) {
      lastZoomDisplay = zoomDisplay;
      zoomValueEl.value = zoomDisplay;
    }

    // Update live projected century year ticks using pooled spans & compositor-only transforms
    if (mode === "history" && ovAlpha > 0.02 && ticks.length) {
      if (rulerBox.width <= 40) measureRuler();
      if (rulerBox.width > 40) {
        let lastX = -Infinity;
        let used = 0;
        let key = "";
        for (let i = 0; i < ticks.length; i++) {
          const tick = ticks[i];
          const localX = tick.x - rulerBox.left;
          if (localX < 24 || localX > rulerBox.width - 24) continue;
          if (localX - lastX < 82) continue;
          lastX = localX;
          key += `${tick.label}:${localX.toFixed(1)}|`;
          let entry = tickPool[used];
          if (!entry) {
            const span = element("span", "vernier-year", "");
            rulerYears.append(span);
            entry = { span, text: "", x: "", hidden: false };
            tickPool.push(entry);
          }
          if (entry.hidden) {
            entry.span.style.display = "";
            entry.hidden = false;
          }
          if (entry.text !== tick.label) {
            entry.span.textContent = tick.label;
            entry.text = tick.label;
          }
          const xStr = localX.toFixed(1);
          if (entry.x !== xStr) {
            entry.span.style.transform = `translate3d(${xStr}px, 0, 0) translateX(-50%)`;
            entry.x = xStr;
          }
          used++;
        }
        if (key !== lastTicksKey) {
          lastTicksKey = key;
          for (let i = used; i < tickPool.length; i++) {
            const entry = tickPool[i];
            if (!entry.hidden) {
              entry.span.style.display = "none";
              entry.hidden = true;
            }
          }
        }
      }
    } else if (lastTicksKey) {
      lastTicksKey = "";
      for (let i = 0; i < tickPool.length; i++) {
        const entry = tickPool[i];
        if (!entry.hidden) {
          entry.span.style.display = "none";
          entry.hidden = true;
        }
      }
    }

    if (lastLevel === level) return;
    lastLevel = level;
    atlas.dataset.level = level;
    levelIndicatorEl.textContent = levelTitles[level];
    scaleBadgeEl.textContent = levelTitles[level];

    const keys = [
      ["师承", "师承"],
      ["承接", "承接"],
      ["回应", "回应"],
      ["交往", "交往"],
      ["对读", "问题对读"],
    ];
    if (level >= 1) keys.push(["theme-work", "问题与著作"], ["theme-relation", "问题张力"]);
    if (level === 2) keys.push(["work-section", "原著章段"]);
    legend.replaceChildren(...keys.map(([key, label]) => {
      const item = element("span", "legend-item");
      const sample = element("i", lineStyles[key].dash ? "dash" : "");
      sample.style.setProperty("--tone", lineStyles[key].color);
      item.append(sample, document.createTextNode(label));
      return item;
    }));
  }

  return { update, updateCamera };
}
