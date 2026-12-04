// Stage 1 projection for the current renderer's single-parent orbits and tuple notes.
export function installAtlasData(data) {
  function freeze(value) {
    if (value && typeof value === "object" && !Object.isFrozen(value)) {
      for (const child of Object.values(value)) freeze(child);
      Object.freeze(value);
    }
    return value;
  }

  // Freezing a Map does not freeze its contents or disable set/delete/clear.
  function mapView(map) {
    return Object.freeze({
      size: map.size,
      get: map.get.bind(map),
      has: map.has.bind(map),
      keys: map.keys.bind(map),
      values: map.values.bind(map),
      entries: map.entries.bind(map),
      [Symbol.iterator]: map[Symbol.iterator].bind(map),
    });
  }

  function inOrder(people, ids) {
    const rank = new Map(ids.map((id, index) => [id, index]));
    return [...people].sort((a, b) => (rank.get(a.id) ?? rank.size) - (rank.get(b.id) ?? rank.size));
  }

  function tuple(note) {
    return note && [note.title, note.summary, note.location, note.closeReading, note.sources];
  }

  freeze(data);
  const { history, catalogue } = data.layouts;
  const legacyVolumes = new Set(catalogue.legacyVolumeIds);
  const people = inOrder(data.people, history.personOrder).map(person => ({
    id: person.id, name: person.name, latin: person.latin, aliases: person.aliases,
    born: person.born, died: person.died, dates: person.dates, era: person.era, source: person.source,
    works: person.featuredWorkTitles ?? person.works.map(work => work.title),
    atlasY: history.fallbackLanes[person.id],
  }));
  const authors = [];
  const topics = [];
  const works = [];
  const parts = [];
  for (const person of inOrder(data.people, catalogue.authorOrder)) {
    const themeIds = person.themes.map(theme => theme.id);
    const guided = person.scopeNote || person.themeRelations.length || person.themes.some(theme => theme.guide);
    const home = new Map(Object.entries(catalogue.preferredThemes));
    for (const theme of person.themes) {
      for (const id of theme.workIds) if (!home.has(id)) home.set(id, theme.id);
    }
    authors.push({
      id: person.id, shortName: person.shortName, color: person.color,
      description: person.summary, corpus: person.corpus,
      topicIds: guided ? [] : themeIds,
      mapTopicIds: guided ? themeIds : undefined,
      guide: guided ? {
        intro: person.summary, scope: person.scopeNote || "",
        relations: person.themeRelations.map(({ from, to, label, note }) => [from, to, label, note]),
      } : undefined,
      workIds: person.works.map(work => work.id),
    });
    for (const theme of person.themes) {
      topics.push({
        id: theme.id, key: theme.id, authorId: person.id, color: theme.color ?? person.color,
        title: theme.title, guide: theme.guide,
        workIds: person.works.filter(work => home.get(work.id) === theme.id).map(work => work.id),
        relatedWorkIds: theme.workIds.filter(id => home.get(id) !== theme.id),
      });
    }
    for (const { sections, readingNote, ...work } of person.works) {
      works.push({
        ...work, authorId: person.id, topicId: home.get(work.id), readingNote: tuple(readingNote),
        volumes: sections.filter(section => section.kind === "volume" || legacyVolumes.has(section.id))
          .map(({ name }) => ({ name })),
      });
      for (const { kind, readingNote, ...section } of sections) {
        parts.push({
          ...section, parentId: work.id, volume: kind === "volume" || legacyVolumes.has(section.id),
          readingNote: tuple(readingNote),
          sources: readingNote?.sources,
        });
      }
    }
  }
  const edges = data.edges.map(({ fromPerson, toPerson, ...edge }) => ({ ...edge, from: fromPerson, to: toPerson }));
  const schools = new Map();
  const memberships = new Map();
  for (const { members, ...tradition } of data.traditions) {
    const school = freeze({ ...tradition, members: mapView(new Map(members.map(({ personId, role }) => [personId, role]))) });
    schools.set(tradition.title, school);
    for (const { personId, role, primary } of members) {
      if (!memberships.has(personId)) memberships.set(personId, []);
      const entries = memberships.get(personId);
      const entry = freeze({ school, role });
      if (primary) entries.unshift(entry);
      else entries.push(entry);
    }
  }
  for (const entries of memberships.values()) freeze(entries);
  const empty = freeze([]);
  const entries = id => memberships.get(id) ?? empty;
  const atlasTraditions = freeze({
    schools: mapView(schools),
    entries,
    primary: id => entries(id)[0],
    member: (id, title) => schools.get(title)?.members.has(id) ?? false,
    label(id) {
      const membership = entries(id)[0];
      return membership ? membership.school.title + " · " + membership.role : "";
    },
  });

  Object.defineProperties(window, {
    philosophyAtlasData: { value: data },
    philosophyCatalogue: { value: freeze({ people, authors, topics, works, parts, edges }) },
    atlasTraditions: { value: atlasTraditions },
  });
}
