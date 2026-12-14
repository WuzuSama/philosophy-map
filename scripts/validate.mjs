import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createGraph } from "../src/engine/graph-model.js";
import { createSystems, SYSTEM_CLEARANCE } from "../src/engine/layout.js";
import { layoutHistory } from "../src/engine/layout-history.js";
import { layoutStructure } from "../src/engine/layout-structure.js";

const dataDirectory = new URL("../data/", import.meta.url);

async function readJson(path) {
  const bytes = await readFile(new URL(path, dataDirectory));
  assert(!bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])), `${path}: UTF-8 BOM`);
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (error) {
    throw new Error(`${path}: ${error.message}`, { cause: error });
  }
}

export async function readAtlas() {
  const files = (await readdir(new URL("people/", dataDirectory))).sort();
  const [people, edges, traditions, layouts, nebulae] = await Promise.all([
    Promise.all(files.map(async file => {
      assert.match(file, /^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/u, `Unexpected people file: ${file}`);
      const person = await readJson("people/" + file);
      assert.equal(person?.id + ".json", file, `Person id does not match filename: ${file}`);
      return person;
    })),
    readJson("edges.json"),
    readJson("traditions.json"),
    readJson("layouts.json"),
    readJson("nebulae.json"),
  ]);
  return { people, edges, traditions, layouts, nebulae };
}

const hasText = value => Boolean(value?.trim());
const normalizedTitle = value => value.normalize("NFKC").trim().replace(/^(?:《(.+)》|〈(.+)〉)$/u, "$1$2")
  .replace(/\s+/gu, "").replace(/[和与]/gu, "与").toLowerCase();

export function matchWork(works, title) {
  if (!title) return null;
  const key = normalizedTitle(title);
  const matches = works.filter(work => [work.title, ...work.aliases].some(name => normalizedTitle(name) === key));
  return matches.length === 1 ? matches[0] : null;
}

export function workMaturity({ sections, description, readingNote }) {
  if (sections.length) return "deep";
  return hasText(description) || readingNote ? "guided" : "catalog";
}

export function personMaturity({ summary, themes, works }) {
  if (!works.some(work => work.maturity === "deep")) return "catalog";
  return hasText(summary) && themes.every(theme => hasText(theme.guide)) ? "deep" : "guided";
}

const rule = (expected, test) => (value, path) => assert(test(value), `${path}: expected ${expected}`);
const string = rule("a string", value => typeof value === "string");
const text = rule("a nonempty string", value => typeof value === "string" && hasText(value));
const boolean = rule("a boolean", value => typeof value === "boolean");
const integer = rule("an integer", Number.isInteger);
const id = rule("a lowercase kebab-case id", value => typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(value));
const color = rule("a hex color", value => typeof value === "string" && /^#[\da-f]{6}$/iu.test(value));
const url = rule("an HTTP(S) URL", value => {
  if (typeof value !== "string" || !URL.canParse(value)) return false;
  return ["https:", "http:"].includes(new URL(value).protocol);
});
const oneOf = (...options) => rule(options.join(" or "), value => options.includes(value));
const optional = check => (value, path) => { if (value !== undefined) check(value, path); };
const nullable = check => (value, path) => { if (value !== null) check(value, path); };
const list = (check, { nonempty = false } = {}) => (value, path) => {
  assert(Array.isArray(value) && (!nonempty || value.length), `${path}: expected ${nonempty ? "a nonempty" : "an"} array`);
  value.forEach((item, index) => check(item, `${path}[${index}]`));
};
const object = rule("an object", value => value !== null && typeof value === "object" && !Array.isArray(value));
const shape = fields => (value, path) => {
  object(value, path);
  for (const key of Object.keys(value)) assert(Object.hasOwn(fields, key), `${path}.${key}: unexpected field`);
  for (const [key, check] of Object.entries(fields)) check(value[key], `${path}.${key}`);
};

const maturity = oneOf("catalog", "guided", "deep");
const sources = list(shape({ label: text, url }));
const readingNote = nullable(shape({ title: string, summary: string, location: string, closeReading: string, sources }));
const section = shape({
  id: text, kind: oneOf("volume", "chapter"), name: text, title: text, location: string, text: string,
  note: optional(string), reference: optional(url), editorialPassage: boolean, readingNote,
});
const work = shape({
  id: text, title: text, aliases: list(text), year: string, maturity, description: string,
  attribution: optional(string), edition: optional(string), source: optional(url), catalog: optional(url),
  additionalSources: optional(sources), readingNote, sections: list(section),
});
const person = shape({
  id, name: text, shortName: text, latin: text, aliases: list(text), born: integer, died: nullable(integer),
  dates: text, era: oneOf("ancient", "medieval", "renaissance", "modern", "nineteenth", "twentieth"),
  maturity, summary: string, scopeNote: optional(string), source: url, additionalSources: optional(sources),
  corpus: optional(shape({ note: optional(string), references: sources })),
  color: optional(color), keywords: optional(list(text)), featuredWorkTitles: optional(list(text)),
  themes: list(shape({ id: text, title: text, guide: string, workIds: list(text, { nonempty: true }), color: optional(color) })),
  themeRelations: list(shape({ from: text, to: text, label: text, note: string })),
  works: list(work),
});
const edgeReference = shape({ label: text, kind: oneOf("primary", "secondary"), work: optional(text), url: optional(url) });
const edge = shape({
  id: text, fromPerson: id, toPerson: id, fromNode: optional(nullable(text)), toNode: optional(nullable(text)),
  type: oneOf("师承", "承接", "回应", "交往", "对读"), note: text, main: boolean, source: url, reference: edgeReference,
  additionalReference: nullable(edgeReference), title: optional(text), label: optional(text),
});
const tradition = shape({
  id, title: text, group: text, kind: text, description: text, source: url, aliases: list(text),
  members: list(shape({ personId: id, role: text, primary: boolean }), { nonempty: true }),
});
const layoutPoint = shape({ x: integer, y: integer });
const layout = shape({
  history: shape({
    tracks: list(shape({ title: text, traditionIds: list(id, { nonempty: true }) }), { nonempty: true }),
    landmarkIds: list(id), overviewTraditionIds: list(id), compactTraditionIds: list(id),
  }),
  structure: shape({
    overviewTargets: object,
  }),
  catalogue: shape({ authorOrder: list(id) }),
});

function unique(values, path) {
  const seen = new Set();
  for (const value of values) {
    assert(!seen.has(value), `${path}: duplicate ${value}`);
    seen.add(value);
  }
  return seen;
}

function references(values, valid, path) {
  for (const value of unique(values, path)) assert(valid.has(value), `${path}: unknown id ${value}`);
}

function checkReadingNote(note, path) {
  assert(!note || hasText(note.summary) || hasText(note.closeReading), `${path}: empty reading note`);
}

const placeholderNames = new Set(["文本与阅读入口", "作品目录与版本", "文本入口", "版本与目录"]);

function validatePeople(people) {
  const ownerByNode = new Map();
  for (const person of people) {
    const { id, works, themes, themeRelations } = person;
    for (const node of [person, ...themes, ...works, ...works.flatMap(work => work.sections)]) {
      assert(!ownerByNode.has(node.id), `${id}: duplicate node id ${node.id}`);
      ownerByNode.set(node.id, id);
    }
    assert(person.died === null || person.born <= person.died, `${id}: invalid lifetime`);
    unique(person.aliases, id + ".aliases");
    unique(works.map(work => normalizedTitle(work.title)), id + ".works titles");
    unique(themeRelations.map(({ from, to, label }) => JSON.stringify([from, to, label])), id + ".themeRelations");
    const workIds = new Set(works.map(work => work.id));
    const themeIds = new Set(themes.map(theme => theme.id));
    const referencedWorks = new Set();
    for (const theme of themes) {
      references(theme.workIds, workIds, theme.id + ".workIds");
      for (const workId of theme.workIds) referencedWorks.add(workId);
    }
    for (const { from, to } of themeRelations) {
      assert(from !== to && themeIds.has(from) && themeIds.has(to), `${id}: invalid theme relation ${from} -> ${to}`);
    }
    for (const title of person.featuredWorkTitles || []) {
      assert(matchWork(works, title), `${id}: featured title has no unique work: ${title}`);
    }
    assert.equal(person.maturity, personMaturity(person), `${id}: person maturity`);
    for (const work of works) {
      assert(referencedWorks.has(work.id), `${work.id}: no theme association`);
      unique(work.aliases, work.id + ".aliases");
      assert.equal(work.maturity, workMaturity(work), `${work.id}: work maturity`);
      checkReadingNote(work.readingNote, work.id);
      for (const section of work.sections) {
        assert(!section.id.endsWith(":text") && !placeholderNames.has(section.name.trim()),
          `${section.id}: placeholder section`);
        checkReadingNote(section.readingNote, section.id);
        assert(hasText(section.text) || section.readingNote, `${section.id}: empty section`);
      }
    }
  }
  return ownerByNode;
}

function validateNebulae(nebulae, people, ownerByNode) {
  const width = rule("a positive width", value => Number.isFinite(value) && value > 0);
  const path = shape({ width, via: list(id, { nonempty: true }) });
  list(shape({
    id, title: text, color, paths: list(path, { nonempty: true }),
    themeIds: list(text, { nonempty: true }), coreIds: list(id, { nonempty: true }),
  }), { nonempty: true })(nebulae, "nebulae.json");
  unique(nebulae.map(band => band.id), "nebula ids");
  const themes = new Set(people.flatMap(person => person.themes.map(theme => theme.id)));
  const anchors = new Set();
  for (const band of nebulae) {
    references(band.themeIds, themes, band.id + ".themeIds");
    const members = new Set(band.themeIds.map(id => ownerByNode.get(id)));
    const onPath = new Set(band.paths.flatMap(path => path.via));
    references(band.coreIds, onPath, band.id + ".coreIds");
    for (const { via } of band.paths) {
      assert(via.length >= 2, band.id + ": a path needs two or more anchors");
      references(via, members, band.id + ".via");
      for (const id of via) anchors.add(id);
    }
  }
  assert.deepEqual(anchors, new Set(people.map(person => person.id)), "Missing nebula anchors");
  assert.deepEqual(new Set(nebulae.flatMap(band => band.themeIds)), themes, "Unmapped core questions");
}

export function validateAtlas({ people, edges, traditions, layouts, nebulae }) {
  list(person, { nonempty: true })(people, "people");
  list(edge)(edges, "edges.json");
  list(tradition, { nonempty: true })(traditions, "traditions.json");
  layout(layouts, "layouts.json");

  const ownerByNode = validatePeople(people);
  validateNebulae(nebulae, people, ownerByNode);
  const peopleIds = new Set(people.map(person => person.id));
  unique(edges.map(edge => edge.id), "edge ids");
  for (const edge of edges) {
    for (const [personId, nodeId] of [[edge.fromPerson, edge.fromNode], [edge.toPerson, edge.toNode]]) {
      assert(peopleIds.has(personId), `${edge.id}: unknown person ${personId}`);
      assert(!nodeId || ownerByNode.get(nodeId) === personId, `${edge.id}: ${nodeId} is not a node of ${personId}`);
    }
  }

  const traditionIds = unique(traditions.map(tradition => tradition.id), "tradition ids");
  unique(traditions.map(tradition => tradition.title), "tradition titles");
  const traditionById = new Map(traditions.map(tradition => [tradition.id, tradition]));
  const primaryIds = [];
  for (const tradition of traditions) {
    references(tradition.members.map(member => member.personId), peopleIds, tradition.id + ".members");
    for (const member of tradition.members) if (member.primary) primaryIds.push(member.personId);
  }
  assert.deepEqual(unique(primaryIds, "primary tradition members"), peopleIds, "Each person needs one primary tradition");

  const { history, structure, catalogue } = layouts;
  unique(history.tracks.map(track => track.title), "history track titles");
  assert.deepEqual(unique(history.tracks.flatMap(track => track.traditionIds), "history traditions"), traditionIds,
    "History must map each tradition exactly once");
  for (const track of history.tracks) {
    for (const traditionId of track.traditionIds) {
      assert.equal(traditionById.get(traditionId).group, track.title, `${traditionId}: history track group`);
    }
  }
  references(history.overviewTraditionIds, traditionIds, "history.overviewTraditionIds");
  references(history.compactTraditionIds, traditionIds, "history.compactTraditionIds");
  references(history.landmarkIds, peopleIds, "history.landmarkIds");
  assert.deepEqual(new Set(Object.keys(structure.overviewTargets)), peopleIds, "Structure overview needs one target per person");
  for (const [id, point] of Object.entries(structure.overviewTargets)) {
    layoutPoint(point, "structure.overviewTargets." + id);
  }
  references(catalogue.authorOrder, peopleIds, "catalogue.authorOrder");
}

function checkSpacing(positions, radii, factor, label) {
  const entries = [...positions];
  let smallest = Infinity;
  for (let i = 0; i < entries.length; i++) {
    const [a, p] = entries[i];
    assert(Number.isFinite(p.x) && Number.isFinite(p.y), `${label}: nonfinite position for ${a}`);
    for (let j = i + 1; j < entries.length; j++) {
      const [b, q] = entries[j];
      const distance = Math.hypot(p.x - q.x, p.y - q.y);
      const ratio = distance / (radii.get(a) + radii.get(b));
      assert(ratio >= factor, `${label}: ${a} and ${b} have clearance ${ratio}, need ${factor}`);
      smallest = Math.min(smallest, ratio);
    }
  }
  return smallest;
}

function validateGeometry(data) {
  const graph = createGraph(data);
  const systems = createSystems(graph);
  const radii = new Map();
  for (const [id, { points, radius, workMeta }] of systems) {
    radii.set(id, radius);
    const nodeRadii = new Map();
    for (const [nodeId, point] of points) {
      assert(Math.hypot(point.x, point.y) + point.radius <= radius, `${id}: incomplete envelope for ${nodeId}`);
      nodeRadii.set(nodeId, point.radius);
    }
    checkSpacing(points, nodeRadii, 1, id);
    const system = graph.systems.get(id);
    for (const work of system.works) {
      const sections = system.sectionsByWork.get(work.id);
      const meta = workMeta.get(work.id);
      assert.equal(meta.sectionCount, sections.length, work.id);
      const point = points.get(work.id);
      assert.equal(point.satelliteRadius, meta.satelliteRadius, work.id);
      assert.equal(point.maxSectionRadius, meta.maxSectionRadius, work.id);
      for (const section of sections) {
        const offset = points.get(section.id);
        assert(Math.hypot(offset.x - point.x - offset.localX, offset.y - point.y - offset.localY) <= 1e-9, section.id);
        assert(Math.abs(Math.hypot(offset.localX, offset.localY) - meta.satelliteRadius) <= 1e-9, section.id);
        assert(offset.radius <= meta.maxSectionRadius, section.id);
      }
      if (sections.length) {
        assert(Math.hypot(point.x, point.y) + meta.satelliteRadius + meta.maxSectionRadius <= radius + 1e-9,
          `${work.id}: satellite orbit exceeds system envelope`);
      }
      assert.deepEqual(sections.map(section => section.id), work.record.sections.map(section => section.id));
      assert(sections.every(section => section.depth === 2 && section.workId === work.id && points.has(section.id)));
    }
  }
  for (const [mode, layout] of [["history", layoutHistory], ["structure", layoutStructure]]) {
    const { overviewPositions, expandedPositions } = layout(graph, systems);
    for (const positions of [overviewPositions, expandedPositions]) {
      assert.deepEqual(new Set(positions.keys()), new Set(graph.systems.keys()), `${mode}: root coverage`);
    }
    const ratio = checkSpacing(expandedPositions, radii, SYSTEM_CLEARANCE, mode + " expanded");
    console.log(`${mode}: all expanded system pairs pass, minimum clearance ${ratio.toFixed(5)}×.`);
  }

  for (const edge of graph.historyEdges) {
    for (const level of [0, 1, 2]) {
      const { from, to } = graph.resolveEdgeEndpoints(edge, level);
      assert.equal(graph.nodes.get(from).personId, edge.fromPerson, edge.id);
      assert.equal(graph.nodes.get(to).personId, edge.toPerson, edge.id);
    }
  }
  for (const node of graph.nodes.values()) {
    const toPerson = node.personId;
    const edge = { fromPerson: node.personId, toPerson, fromNode: node.id };
    const expected = [
      node.personId,
      node.workId ?? node.id,
      node.id,
    ];
    expected.forEach((from, level) => {
      assert.deepEqual(graph.resolveEdgeEndpoints(edge, level), { from, to: toPerson },
        `${node.id}: relation endpoints at level ${level}`);
    });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = await readAtlas();
  validateAtlas(data);
  validateGeometry(data);
  console.log("Atlas data passed schema and invariant validation.");
}
