import { nodeLabels } from "../engine/graph-model.js";
import { categories } from "../engine/state.js";
import { eras, lineStyles } from "./canvas-renderer.js";

const get = id => document.getElementById(id);
const levelTitles = ["银河全景", "人物恒星系", "著作与章段"];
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
  if (researchHosts.has(host)) {
    return { kind: "research", label: researchHosts.get(host) };
  }
  if (editionHosts.has(host)) {
    return { kind: "edition", label: "版本与出版信息" };
  }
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
    if (match.index > last) {
      target.append(document.createTextNode(source.slice(last, match.index)));
    }
    target.append(element("strong", "", match[1]));
    last = match.index + match[0].length;
  }
  if (last < source.length) {
    target.append(document.createTextNode(source.slice(last)));
  }
}

function row(label, description, action, kind) {
  const item = button("", "result-row", action);
  item.append(element("strong", "", label));
  if (kind) item.append(element("small", "row-kind", kind));
  if (description) {
    const sub = element("small", "subline");
    appendInline(sub, description);
    item.append(sub);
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
  const label = element("label", "search-field");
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
  const menuButtons = { search: get("open-search"), index: get("index-tab"), traditions: get("open-traditions") };
  const legend = get("map-legend");
  let panelTrigger;
  let lastLevel;

  function nodeRow(node, owner = false) {
    const { record } = node;
    const sub = node.kind === "person" ? [record.latin, record.dates].join(" · ")
      : [owner ? graph.nodes.get(node.personId).label : "", record.year ?? record.location].filter(Boolean).join(" · ");
    const displayTitle = node.kind === "work" ? `《${node.label}》` : node.label;
    return row(displayTitle, sub, () => actions.selectNode(node.id, true), nodeLabels[node.kind]);
  }

  function displayNodeTitle(node) {
    if (!node) return "";
    return node.kind === "work" ? `《${node.label}》` : node.label;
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
    return row(edgeTitle(edge), edge.type, () => actions.selectEdge(edge.id, true));
  }

  function add(...items) {
    body.append(...items.filter(Boolean));
  }

  function locate(id, text = "在星图中定位") {
    return button(text, "control reader-launch", () => actions.locateNode(id));
  }

  function renderPerson(node) {
    const person = node.record;
    const system = graph.systems.get(node.id);
    const traditionChips = system.traditions.map(({ traditionId, role }) => {
      const tradition = graph.traditionById.get(traditionId);
      const item = button(tradition.title, "chip", () => actions.setTradition(traditionId));
      item.append(element("span", "", role));
      return item;
    });
    const related = graph.edgesByNode.get(node.id).filter(edge => edge.kind === "history");
    add(element("p", "scope-tag", [person.latin, person.dates].join(" · ")),
      ...paragraphs(person.summary, "intro-text"),
      ...paragraphs(person.scopeNote, "intro-text"),
      locate(node.id, "定位到人物恒星系"),
      system.themes.length && group("核心问题", system.themes.map(theme => nodeRow(theme))),
      system.works.length && group("作品目录", system.works.map(work => nodeRow(work))),
      person.corpus && group("作品收录范围", [
        ...paragraphs(person.corpus.note),
        ...person.corpus.references.map(({ label, url }) => link(label, url)),
      ]),
    );
    const chips = element("div", "chips");
    chips.append(...traditionChips);
    add(group("思想传统", [chips]));
    add(related.length && group("人物关系", related.map(edgeRow)),
      refs("人物资料", [{ label: "人物参考资料", url: person.source }, ...(person.additionalSources ?? [])]));
  }

  function renderTheme(node) {
    const { guide, workIds } = node.record;
    const neighbors = graph.edgesByNode.get(node.id).filter(edge => edge.kind === "theme-relation");
    add(...paragraphs(guide, "intro-text"), locate(node.id),
      group("关联著作", workIds.map(id => nodeRow(graph.nodes.get(id)))),
      neighbors.length && group("与其他核心问题的关系", neighbors.map(edge => {
        const next = graph.nodes.get(edge.from === node.id ? edge.to : edge.from);
        return row(edge.label + " · " + next.label, edge.note, () => actions.selectNode(next.id, true), "核心问题");
      })));
  }

  function renderWork(node) {
    const work = node.record;
    const sections = graph.systems.get(node.personId).sectionsByWork.get(node.id);
    const connected = graph.edgesByNode.get(node.id);
    const themeRows = connected.filter(edge => edge.kind === "theme-work").map(edge => nodeRow(graph.nodes.get(edge.from)));
    const history = connected.filter(edge => edge.kind === "history");
    const scope = [work.year, maturityLabels[work.maturity], work.attribution].filter(Boolean).join(" · ");
    add(element("p", "scope-tag", scope),
      ...paragraphs(work.description, "intro-text"),
      work.edition && element("p", "source-line", work.edition),
      readingNote(work.readingNote),
      locate(node.id, sections.length ? "定位到著作与章段" : "定位到著作"),
      themeRows.length && group("关联核心问题", themeRows));
    for (const kind of ["volume", "chapter"]) {
      const rows = sections.filter(section => section.kind === kind).map(section => nodeRow(section));
      if (rows.length) add(group(kind === "volume" ? "原著分卷" : "章段导读", rows));
    }
    const workSources = [
      work.source && { label: describeUrl(work.source, "原文或译本").label, url: work.source },
      ...(work.additionalSources ?? []),
      work.catalog && { label: catalogLabel(work.catalog), url: work.catalog },
    ];
    add(history.length && group("作品中的历史关系", history.map(edgeRow)), refs("作品来源", workSources));
  }

  function renderSection(node) {
    const section = node.record;
    const work = graph.nodes.get(node.workId);
    const location = [section.location, work.record.edition].filter(Boolean).join(" · ");
    const refUrl = section.reference || work.record.source || work.record.catalog;
    const refMeta = refUrl ? describeUrl(refUrl, "原文或译本") : null;
    add(location && group("原著定位", [element("p", "", location)]),
      section.text && group(section.editorialPassage ? "编者导读" : "", paragraphs(section.text)),
      readingNote(section.readingNote, section.location),
      ...paragraphs(section.note, "intro-text"), locate(node.id),
      refMeta && refs("文本与来源", [{ label: refMeta.label, url: refUrl }]),
      group("所属著作", [nodeRow(work)]));
  }

  function renderRelation(edge) {
    const { from, to } = graph.resolveEdgeEndpoints(edge, 2);
    const fromNode = graph.nodes.get(from);
    const toNode = graph.nodes.get(to);
    const endpoints = [fromNode, toNode].filter(Boolean).map(node => nodeRow(node, edge.kind === "history"));
    const internalSummary = edge.kind === "theme-work"
      ? (fromNode?.record?.guide || toNode?.record?.description || "核心问题与代表著作之间的多对多关联。")
      : "";
    add(...paragraphs(edge.note || internalSummary, "intro-text"),
      group("关系两端", endpoints),
      edge.kind === "history" && button("两端同屏", "control reader-launch", () => actions.fitEdge(edge)));
    if (edge.kind === "history") {
      const shownUrls = new Set();
      const items = [];
      const appendRef = ref => {
        if (!ref) return;
        if (ref.url) {
          shownUrls.add(ref.url);
          items.push(link(ref.label, ref.url));
        } else if (ref.label) {
          items.push(element("p", "", ref.label));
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

  function renderSearch() {
    const result = element("div");
    function draw(query) {
      const matches = query.trim() ? state.search(query) : [];
      const groups = categories.map(({ id, label }) => {
        const rows = matches.filter(node => (node.depth === 2 ? "section" : node.kind) === id).slice(0, 10);
        return rows.length ? group(label, rows.map(node => nodeRow(node, true)), "panel-group") : null;
      }).filter(Boolean);
      listResults(result, groups, query.trim() ? "没有找到匹配的条目。" : "输入姓名、别名、问题、著作或章段。");
    }
    body.append(field("搜索人物、问题、著作或章段", state.value.query, query => {
      state.change({ query });
      draw(query);
    }), result);
    draw(state.value.query);
  }

  function renderIndex() {
    const controls = element("div", "index-categories");
    const scope = element("select", "scope-select");
    scope.setAttribute("aria-label", "按作者筛选索引");
    const people = state.search("", "person");
    for (const [id, label] of [["", "全部作者"], ...people.map(node => [node.id, node.label])]) {
      const option = element("option", "", label);
      option.value = id;
      scope.append(option);
    }
    scope.value = state.value.indexPerson;
    const result = element("div");
    const tabs = categories.map(category => button(category.label, "index-category", () => {
      state.change({ category: category.id });
      draw();
    }));
    controls.append(...tabs);
    function draw() {
      const { category, indexPerson, indexQuery } = state.value;
      tabs.forEach((tab, i) => tab.setAttribute("aria-pressed", String(categories[i].id === category)));
      const rows = state.search(indexQuery, category, indexPerson).map(node => nodeRow(node, !indexPerson));
      listResults(result, rows, "没有符合条件的条目。");
    }
    scope.addEventListener("change", () => {
      state.change({ indexPerson: scope.value });
      draw();
    });
    add(controls, field("筛选索引", state.value.indexQuery, indexQuery => {
      state.change({ indexQuery });
      draw();
    }), scope, result);
    draw();
  }

  function renderTraditions() {
    const result = element("div");
    function draw(query) {
      const groups = new Map();
      for (const tradition of graph.traditionById.values()) {
        if (![tradition.title, ...tradition.aliases].some(label => label.toLowerCase().includes(query.trim().toLowerCase()))) continue;
        if (!groups.has(tradition.group)) groups.set(tradition.group, []);
        groups.get(tradition.group).push(row(tradition.title, tradition.kind + " · " + tradition.members.length + " 位人物",
          () => actions.setTradition(tradition.id)));
      }
      listResults(result, Array.from(groups, ([name, rows]) => group(name, rows, "panel-group")), "没有匹配的思想传统。");
    }
    add(field("筛选思想传统", state.value.traditionQuery, traditionQuery => {
      state.change({ traditionQuery });
      draw(traditionQuery);
    }), result);
    draw(state.value.traditionQuery);
  }

  function renderPanel(entry, before) {
    const hadFocus = panel.contains(document.activeElement);
    panel.dataset.open = String(Boolean(entry));
    panel.inert = !entry;
    for (const [kind, trigger] of Object.entries(menuButtons)) trigger.setAttribute("aria-expanded", String(entry?.kind === kind));
    if (!entry) {
      if (hadFocus) (panelTrigger?.isConnected ? panelTrigger : get("viewport")).focus({ preventScroll: true });
      return;
    }
    if (!before) panelTrigger = document.activeElement;
    panel.dataset.kind = entry.kind === "node" || entry.kind === "relation" ? "reading" : "menu";
    get("panel-back").hidden = state.value.panel.length < 2;
    const kicker = get("panel-kicker");
    kicker.hidden = true;
    body.replaceChildren();
    if (entry.kind === "node") {
      const node = graph.nodes.get(entry.id);
      title.textContent = node.kind === "work" ? `《${node.label}》` : node.label;
      kicker.textContent = [node.depth && graph.nodes.get(node.personId).label, nodeLabels[node.kind]].filter(Boolean).join(" · ");
      kicker.hidden = false;
      ({ person: renderPerson, theme: renderTheme, work: renderWork, volume: renderSection, chapter: renderSection })[node.kind](node);
    } else if (entry.kind === "relation") {
      const edge = graph.edges.get(entry.id);
      title.textContent = edgeTitle(edge);
      if (edge.kind === "history") {
        kicker.textContent = edge.type === "对读" ? "跨时代问题对读（非历史影响）" : `跨人物历史关系 · ${edge.type}`;
      } else {
        const owner = graph.nodes.get(graph.nodes.get(edge.from)?.personId)?.label;
        const kindLabel = edge.kind === "theme-work" ? "问题与著作关联" : "核心问题关联";
        kicker.textContent = [owner, kindLabel].filter(Boolean).join(" · ");
      }
      kicker.hidden = false;
      renderRelation(edge);
    } else {
      title.textContent = { search: "搜索", index: "图谱索引", traditions: "思想传统" }[entry.kind];
      ({ search: renderSearch, index: renderIndex, traditions: renderTraditions })[entry.kind]();
    }
    body.scrollTop = 0;
    (body.querySelector("input") ?? title).focus({ preventScroll: true });
  }

  function nav(container, items, handler) {
    const buttons = new Map();
    for (const { id, title, color, question } of items) {
      const control = button(title, "era-chip", () => handler(id));
      if (question) control.setAttribute("aria-description", question);
      if (color) control.style.setProperty("--era", color);
      buttons.set(id, control);
      container.append(control);
    }
    return buttons;
  }

  const eraButtons = nav(get("era-nav"), [{ id: "", title: "全部时代" }, ...eras], actions.setEra);
  const nebulaButtons = nav(get("nebula-nav"), [{ id: "", title: "全部星云" }, ...graph.data.nebulae], id => {
    const active = new Set(state.value.activeNebulae);
    if (!id) active.clear();
    else if (!active.delete(id)) active.add(id);
    state.change({ activeNebulae: [...active] });
  });

  get("mode-history").addEventListener("click", () => actions.setMode("history"));
  get("mode-structure").addEventListener("click", () => actions.setMode("structure"));
  get("clear-school").addEventListener("click", () => actions.setTradition(""));
  get("empty-reset").addEventListener("click", actions.home);
  get("reset").addEventListener("click", actions.home);
  get("zoom-in").addEventListener("click", () => actions.zoom(1.42));
  get("zoom-out").addEventListener("click", () => actions.zoom(1 / 1.42));
  get("line-switch").addEventListener("click", () => state.change({ mainOnly: !state.value.mainOnly }));
  const orbitSwitch = get("orbit-switch");
  if (orbitSwitch) {
    orbitSwitch.addEventListener("click", () => state.change({ orbitEnabled: !state.value.orbitEnabled }));
  }
  const dialogueSwitch = get("dialogue-switch");
  if (dialogueSwitch) {
    dialogueSwitch.addEventListener("click", () => state.change({ showDialogues: !state.value.showDialogues }));
  }
  get("close-panel").addEventListener("click", actions.closePanel);
  get("panel-back").addEventListener("click", actions.backPanel);

  // Reading sheet surface switcher (Classical Parchment / Night Ink)
  const surfaceButton = get("toggle-surface");
  function applySurface(surface) {
    panel.dataset.surface = surface;
    surfaceButton.textContent = surface === "night" ? "纸页" : "夜墨";
    try { localStorage.setItem("philosophy-atlas-surface", surface); } catch { /* ignore storage restrictions */ }
  }
  try {
    const saved = localStorage.getItem("philosophy-atlas-surface");
    if (saved === "night" || saved === "parchment") applySurface(saved);
  } catch { /* ignore storage restrictions */ }
  surfaceButton.addEventListener("click", () => {
    applySurface(panel.dataset.surface === "night" ? "parchment" : "night");
  });
  for (const [kind, trigger] of Object.entries(menuButtons)) {
    trigger.addEventListener("click", () => state.value.panel.at(-1)?.kind === kind ? actions.closePanel() : state.show({ kind }));
  }
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && state.value.panel.length) actions.closePanel();
    if (event.key === "/" && !event.ctrlKey && !event.metaKey && !event.target.closest?.("input,textarea,[contenteditable]")) {
      event.preventDefault();
      state.show({ kind: "search" });
    }
  });

  function update(next, before) {
    if (next.panel !== before?.panel) renderPanel(next.panel.at(-1), before?.panel.at(-1));
    if (next.mode === before?.mode && next.activeNebulae === before.activeNebulae && next.filters === before.filters
      && next.mainOnly === before.mainOnly && next.showDialogues === before.showDialogues
      && next.orbitEnabled === before.orbitEnabled) return;
    atlas.dataset.mode = next.mode;
    get("mode-history").setAttribute("aria-pressed", String(next.mode === "history"));
    get("mode-structure").setAttribute("aria-pressed", String(next.mode === "structure"));
    get("era-nav").hidden = next.mode !== "history";
    get("nebula-nav").hidden = next.mode !== "structure";
    for (const [id, item] of nebulaButtons) {
      const pressed = id ? next.activeNebulae.includes(id) : !next.activeNebulae.length;
      item.setAttribute("aria-pressed", String(pressed));
    }
    for (const [id, item] of eraButtons) item.setAttribute("aria-pressed", String(next.filters.era === id));
    const tradition = graph.traditionById.get(next.filters.tradition);
    const clearSchool = get("clear-school");
    clearSchool.hidden = !tradition;
    clearSchool.textContent = tradition ? tradition.title + " ×" : "";
    const count = state.filterPeople().length;
    get("map-count").textContent = count + " 位人物";
    get("map-empty").hidden = Boolean(count);
    get("line-switch").textContent = next.mainOnly ? "主线" : "全部关系";
    get("line-switch").setAttribute("aria-pressed", String(!next.mainOnly));
    if (dialogueSwitch) {
      dialogueSwitch.setAttribute("aria-pressed", String(Boolean(next.showDialogues)));
    }
    if (orbitSwitch) {
      const enabled = Boolean(next.orbitEnabled);
      orbitSwitch.setAttribute("aria-pressed", String(enabled));
      orbitSwitch.textContent = enabled ? "星仪运转" : "星仪静止";
    }
  }

  function updateCamera({ level, zoom }) {
    get("zoom-value").value = Math.round(zoom * 100) + "%";
    if (lastLevel === level) return;
    lastLevel = level;
    atlas.dataset.level = level;
    get("level-indicator").textContent = levelTitles[level];
    const scaleBadge = get("scale-badge");
    if (scaleBadge) scaleBadge.textContent = levelTitles[level];
    const keys = [["师承", "师承"], ["承接", "承接"], ["回应", "回应"], ["交往", "交往"], ["对读", "问题对读"]];
    if (level >= 1) keys.push(["theme-work", "问题与著作"], ["theme-relation", "相关问题"]);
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
