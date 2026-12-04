(() => {
  "use strict";

  const data = window.philosophyCatalogue;
  const { historicalScene } = window.philosophyAtlas;
  const people = new Map(data.people.map(person => [person.id, person]));
  const topics = new Map(data.topics.map(topic => [topic.id, { ...topic }]));
  const works = new Map(data.works.map(work => [work.id, { ...work }]));
  const parts = new Map(data.parts.map(part => [part.id, { ...part, work: works.get(part.parentId) }]));
  const authors = new Map(data.authors.map(record => {
    const author = { ...record, person: people.get(record.id), mapGuide: record.guide,
      topics: record.topicIds.map(id => topics.get(id)),
      mapTopics: record.mapTopicIds?.map(id => topics.get(id)),
      works: new Map(record.workIds.map(id => works.get(id)).map(work => [work.title, work])),
      catalogue: record.workIds.map(id => works.get(id)) };
    return [record.id, author];
  }));
  for (const topic of topics.values()) {
    topic.author = authors.get(topic.authorId);
    topic.works = topic.workIds.map(id => works.get(id));
    topic.relatedWorks = topic.relatedWorkIds.map(id => works.get(id));
  }
  for (const work of works.values()) {
    work.author = authors.get(work.authorId);
    work.topic = topics.get(work.topicId);
  }
  function orbit(parent, i, count, rx, ry, start = -Math.PI / 2) {
    const angle = start + Math.PI * 2 * i / count;
    return { x: parent.x + rx * Math.cos(angle), y: parent.y + ry * Math.sin(angle) };
  }
  function makeWorld(taxonomy) {
    const world = historicalScene(data, taxonomy);
    const nodes = new Map(world.nodes.map(node => [node.id, { ...node, depth: 0, authorId: node.id,
      expandable: authors.has(node.id), kind: authors.has(node.id) ? "author" : node.kind,
    }]));
    const edges = world.edges.map(edge => ({ ...edge, historical: true }));
    const regions = [...world.regions];
    function add(id, parent, depth, kind, label, title, tone, position, rank, preview, stepNumber) {
      const node = { id, parentId: parent.id, authorId: parent.authorId, preview,
        topicId: depth === 1 ? id : parent.topicId, depth, kind, label, title, tone, ...position, rank, stepNumber };
      nodes.set(id, node);
      edges.push({ id: parent.id + "→" + id, a: parent.id, b: id, name: title,
        type: "主题与作品", structure: true, tone, curve: depth === 1 ? .10 : -.09 });
      return node;
    }
    const authorRoots = [...authors.keys()].map(id => nodes.get(id));
    for (const author of authors.values()) {
      const root = nodes.get(author.person.id);
      // Keep the outer edge of a person's neighborhood in the chart's coordinate range.
      const gap = Math.min(...authorRoots.filter(other => other !== root)
        .map(other => Math.hypot((other.x - root.x) / .047, (other.y - root.y) / .061)));
      const spacing = Math.max(.68, Math.min(1, gap / 2.35));
      const radiusX = Math.min(.047 * spacing, root.x - .011, 1 - root.x - .011);
      const radiusY = Math.min(.061 * spacing, root.y - .014, 1 - root.y - .014);
      const activeTopics = author.mapTopics?.length ? author.mapTopics : author.topics;
      regions.push({ id: root.id, label: author.shortName, tone: author.color,
        ids: [root.id, ...activeTopics.map(topic => topic.id)], labelOnMap: false, rank: 0 });
      for (const [i, topic] of activeTopics.entries()) {
        const at = orbit(root, i, activeTopics.length, radiusX, radiusY);
        const hub = add(topic.id, root, 1, "topic", topic.title, topic.title, topic.color, at, 45, topic.guide);
        regions.push({ id: topic.id, label: topic.title, tone: topic.color,
          ids: [topic.id, ...topic.works.map(w => w.id)], labelOnMap: false, rank: 0 });
        for (const [j, work] of topic.works.entries()) {
          const point = orbit(hub, j, topic.works.length, .014, .017, .27);
          add(work.id, hub, 2, "work", work.title, "《" + work.title + "》", topic.color, point,
            26, work.description);
        }
      }
    }
    const byParent = new Map();
    for (const part of parts.values()) {
      if (!byParent.has(part.parentId)) byParent.set(part.parentId, []);
      byParent.get(part.parentId).push(part);
    }
    for (const [id, objects] of byParent) {
      const parent = nodes.get(id);
      if (!parent) continue;
      const volumes = objects.filter(part => part.volume);
      const readings = objects.filter(part => !part.volume);
      const hasVolumes = volumes.length > 0;
      for (const [i, part] of readings.entries()) {
        const anchor = orbit(parent, i, readings.length, hasVolumes ? .0021 : .0033, hasVolumes ? .00265 : .0042, -.40);
        add(part.id, parent, 3, "chapter", part.name, part.title, parent.tone, anchor, 31, part.text || part.note);
      }
      for (const [i, part] of volumes.entries()) {
        const anchor = orbit(parent, i, volumes.length, .0046, .0054, -Math.PI / 2);
        add(part.id, parent, 3, "volume", part.name, part.title, parent.tone, anchor, 28);
      }
    }
    for (const author of authors.values()) {
      for (const [a, b, label, note] of author.mapGuide?.relations || []) {
        const prefix = author.person.id + ":map:";
        edges.push({ id: prefix + a + "|" + b, a: prefix + a, b: prefix + b,
          type: "主题与作品", name: label + " · " + note, structure: true, guideRelation: true, curve: 0 });
      }
    }
    return { ...world, nodes: [...nodes.values()], nodesById: nodes, edges, regions,
      edgeById: new Map(edges.map(edge => [edge.id, edge])),
    };
  }

  window.philosophyLearning = { authors, topics, works, parts, makeWorld };
})();
