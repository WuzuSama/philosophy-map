export const nodeLabels = {
  person: "人物",
  theme: "核心问题",
  work: "著作",
  volume: "分卷",
  chapter: "章段",
};

export function createGraph(data) {
  const nodes = new Map();
  const systems = new Map();
  const edges = new Map();
  const edgesByNode = new Map();
  const traditionById = new Map(data.traditions.map(tradition => [tradition.id, tradition]));
  const domainByTradition = new Map(data.layouts.structure.domains.flatMap(domain =>
    domain.traditionIds.map(id => [id, domain.id])));
  const validDomains = new Set(data.layouts.structure.domains.map(domain => domain.id));
  const memberships = new Map(data.people.map(person => [person.id, []]));

  for (const tradition of data.traditions) {
    for (const member of tradition.members) {
      memberships.get(member.personId).push({ ...member, traditionId: tradition.id });
    }
  }

  function addNode(record, kind, depth, personId, workId = null) {
    const node = {
      id: record.id, kind, depth, personId, workId, record,
      label: record.title ?? record.name,
      maturity: record.maturity ?? (depth === 2 ? "deep" : null),
    };
    nodes.set(node.id, node);
    edgesByNode.set(node.id, []);
    return node;
  }

  function addEdge(edge, endpointIds) {
    edges.set(edge.id, edge);
    for (const id of new Set(endpointIds)) edgesByNode.get(id).push(edge);
  }

  for (const person of data.people) {
    const root = addNode(person, "person", 0, person.id);
    const themes = person.themes.map(theme => addNode(theme, "theme", 1, person.id));
    const works = person.works.map(work => addNode(work, "work", 1, person.id));
    const sectionsByWork = new Map(works.map(work => [work.id, work.record.sections.map(section =>
      addNode(section, section.kind, 2, person.id, work.id))]));
    const traditions = memberships.get(person.id);
    const primaryId = traditions.find(member => member.primary).traditionId;

    const domainId = (person.domain && validDomains.has(person.domain))
      ? person.domain
      : domainByTradition.get(primaryId);
    const internalEdges = [];
    function addInternalEdge(edge) {
      internalEdges.push(edge);
      addEdge(edge, [edge.from, edge.to]);
    }

    systems.set(person.id, {
      root, themes, works, sectionsByWork, traditions, primaryId,
      domainId, internalEdges, sections: Array.from(sectionsByWork.values()).flat(),
    });

    for (const theme of themes) {
      for (const workId of theme.record.workIds) {
        addInternalEdge({ id: JSON.stringify(["theme-work", theme.id, workId]), kind: "theme-work",
          from: theme.id, to: workId });
      }
    }
    for (const { from, to, label, note } of person.themeRelations) {
      addInternalEdge({ id: JSON.stringify(["theme-relation", from, to, label]), kind: "theme-relation",
        from, to, label, note });
    }
    for (const [workId, sections] of sectionsByWork) {
      for (const section of sections) {
        addInternalEdge({ id: JSON.stringify(["work-section", workId, section.id]), kind: "work-section",
          from: workId, to: section.id });
      }
    }
  }

  function resolveEndpoint(personId, nodeId, level) {
    const node = nodes.get(nodeId);
    if (level === 0 || !node) return personId;
    if (node.depth === 2 && level === 1) return node.workId;
    return node.id;
  }

  function resolveEdgeEndpoints(edge, level) {
    if (!Object.hasOwn(edge, "fromPerson")) {
      return { from: edge.from, to: edge.to };
    }
    if (edge.endpoints?.[level]) return edge.endpoints[level];
    return {
      from: resolveEndpoint(edge.fromPerson, edge.fromNode, level),
      to: resolveEndpoint(edge.toPerson, edge.toNode, level),
    };
  }

  const historyEdges = data.edges.map(record => ({ ...record, kind: "history" }));
  for (const edge of historyEdges) {
    edge.endpoints = [0, 1, 2].map(level => resolveEdgeEndpoints(edge, level));
    addEdge(edge, edge.endpoints.flatMap(({ from, to }) => [from, to]));
  }

  return { data, nodes, systems, edges, historyEdges, edgesByNode, traditionById, resolveEdgeEndpoints };
}
