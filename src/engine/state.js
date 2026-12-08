export const categories = [
  { id: "person", label: "人物" },
  { id: "theme", label: "核心问题" },
  { id: "work", label: "著作" },
  { id: "section", label: "分卷与章段" },
];

const normalize = value => value.normalize("NFKC").toLowerCase().replace(/[\s·《》〈〉]/gu, "");
const fields = (...values) => values.flat().filter(Boolean).map(normalize);

export function createState(graph) {
  const order = new Map(graph.data.layouts.catalogue.authorOrder.map((id, index) => [id, index]));
  const entries = Array.from(graph.nodes.values()).sort((a, b) =>
    (order.get(a.personId) ?? Infinity) - (order.get(b.personId) ?? Infinity)
    || graph.nodes.get(a.personId).record.born - graph.nodes.get(b.personId).record.born);
  const searchIndex = entries.map(node => {
    const person = graph.nodes.get(node.personId).record;
    return {
      node, category: node.depth === 2 ? "section" : node.kind,
      title: fields(node.label, node.record.aliases, node.record.shortName, node.record.latin),
      context: fields(person.name, person.aliases, person.latin, node.record.location, node.record.keywords,
        graph.nodes.get(node.workId)?.label),
    };
  });

  const listeners = new Set();
  let value = {
    mode: "history", filters: { era: "", domain: "", tradition: "" }, region: "",
    selected: null, hovered: null, panel: [], query: "", category: "person", indexPerson: "",
    indexQuery: "", traditionQuery: "",
    orbitEnabled: true, mainOnly: true, showDialogues: false,
  };

  function change(next) {
    const before = value;
    value = { ...value, ...next };
    for (const listener of listeners) listener(value, before);
  }

  const filtered = new WeakMap();
  let lastHighlight;

  function filterPeople(filters = value.filters) {
    if (filtered.has(filters)) return filtered.get(filters);
    const systems = Array.from(graph.systems.values()).filter(system =>
      (!filters.era || system.root.record.era === filters.era)
      && (!filters.domain || system.domainId === filters.domain)
      && (!filters.tradition || system.traditions.some(member => member.traditionId === filters.tradition)));
    filtered.set(filters, systems);
    return systems;
  }

  function search(query, category, personId) {
    const terms = query.trim().split(/\s+/u).map(normalize).filter(Boolean);
    const ranked = [];
    for (const { node, title, context, category: kind } of searchIndex) {
      if (category && kind !== category || personId && node.personId !== personId) continue;
      let score = 0;
      for (const term of terms) {
        if (title.some(part => part === term)) score += 5;
        else if (title.some(part => part.includes(term))) score += 3;
        else if (context.some(part => part.includes(term))) score += 1;
        else {
          score = -1;
          break;
        }
      }
      if (score >= 0) ranked.push({ node, score });
    }
    return ranked.sort((a, b) => b.score - a.score).map(({ node }) => node);
  }

  function highlight(level) {
    const { selected, hovered } = value;
    if (lastHighlight && lastHighlight.selected === selected && lastHighlight.hovered === hovered
      && lastHighlight.level === level) return lastHighlight.result;
    const nodeIds = new Set();
    const edgeIds = new Set();
    for (const id of [value.selected, value.hovered]) {
      const active = graph.nodes.get(id);
      if (active) nodeIds.add(id);
      const edges = active ? graph.edgesByNode.get(id) : [graph.edges.get(id)].filter(Boolean);
      for (const edge of edges) {
        const { from, to } = graph.resolveEdgeEndpoints(edge, level);
        const throughWork = active?.kind === "work"
          && [from, to].some(endpoint => graph.nodes.get(endpoint).workId === id);
        if (active && from !== id && to !== id && !throughWork) continue;
        edgeIds.add(edge.id);
        nodeIds.add(from);
        nodeIds.add(to);
      }
    }
    const result = { nodeIds, edgeIds };
    lastHighlight = { selected, hovered, level, result };
    return result;
  }

  return {
    get value() { return value; },
    subscribe(listener) { listeners.add(listener); },
    change, filterPeople, highlight, search,
    setFilter(key, id) { change({ filters: { ...value.filters, [key]: id } }); },
    clearFilters() { change({ filters: { era: "", domain: "", tradition: "" }, region: "" }); },
    select(id, panel, nested = false, filters = value.filters) {
      change({ selected: id, filters, panel: nested ? [...value.panel, panel] : [panel] });
    },
    show(panel, nested = false) { change({ panel: nested ? [...value.panel, panel] : [panel] }); },
    back() {
      const panel = value.panel.slice(0, -1);
      const entry = panel.at(-1);
      change({ panel, selected: ["node", "relation"].includes(entry?.kind) ? entry.id : null });
    },
    close() { change({ panel: [] }); },
  };
}
