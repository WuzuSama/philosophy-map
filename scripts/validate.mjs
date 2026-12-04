import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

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
  const [people, edges, traditions, layouts] = await Promise.all([
    Promise.all(files.map(async file => {
      assert.match(file, /^[a-z0-9]+(?:-[a-z0-9]+)*\.json$/u, `Unexpected people file: ${file}`);
      const person = await readJson("people/" + file);
      assert.equal(person?.id + ".json", file, `Person id does not match filename: ${file}`);
      return person;
    })),
    readJson("edges.json"),
    readJson("traditions.json"),
    readJson("layouts.json"),
  ]);
  return { people, edges, traditions, layouts };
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
const fraction = rule("a number from 0 to 1", value => Number.isFinite(value) && value >= 0 && value <= 1);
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
  type: oneOf("师承", "承接", "回应", "交往"), note: text, main: boolean, source: url, reference: edgeReference,
  additionalReference: nullable(edgeReference), title: optional(text), label: optional(text),
});
const tradition = shape({
  id, title: text, group: text, kind: text, description: text, source: url, aliases: list(text),
  members: list(shape({ personId: id, role: text, primary: boolean }), { nonempty: true }),
});
const layout = shape({
  history: shape({
    tracks: list(shape({ title: text, traditionIds: list(id, { nonempty: true }) }), { nonempty: true }),
    landmarkIds: list(id), overviewTraditionIds: list(id), compactTraditionIds: list(id),
    personOrder: list(id), fallbackLanes: object,
  }),
  structure: shape({
    domains: list(shape({
      id, number: text, title: text, subtitle: text, description: text, tone: color,
      center: shape({ x: fraction, y: fraction }), traditionIds: list(id, { nonempty: true }),
    }), { nonempty: true }),
  }),
  catalogue: shape({ authorOrder: list(id), preferredThemes: object, legacyVolumeIds: optional(list(text)) }),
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
  const worksById = new Map();
  const themesById = new Map();
  const chapterIds = new Set();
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
      themesById.set(theme.id, theme);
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
      worksById.set(work.id, work);
      assert(referencedWorks.has(work.id), `${work.id}: no theme association`);
      unique(work.aliases, work.id + ".aliases");
      assert.equal(work.maturity, workMaturity(work), `${work.id}: work maturity`);
      checkReadingNote(work.readingNote, work.id);
      for (const section of work.sections) {
        if (section.kind === "chapter") chapterIds.add(section.id);
        assert(!section.id.endsWith(":text") && !placeholderNames.has(section.name.trim()),
          `${section.id}: placeholder section`);
        checkReadingNote(section.readingNote, section.id);
        assert(hasText(section.text) || section.readingNote, `${section.id}: empty section`);
      }
    }
  }
  return { ownerByNode, worksById, themesById, chapterIds };
}

export function validateAtlas({ people, edges, traditions, layouts }) {
  list(person, { nonempty: true })(people, "people");
  list(edge)(edges, "edges.json");
  list(tradition, { nonempty: true })(traditions, "traditions.json");
  layout(layouts, "layouts.json");

  const { ownerByNode, worksById, themesById, chapterIds } = validatePeople(people);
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
  unique(structure.domains.map(domain => domain.id), "structure domain ids");
  unique(structure.domains.map(domain => domain.number), "structure domain numbers");
  for (const [name, groups] of [["history", history.tracks], ["structure", structure.domains]]) {
    assert.deepEqual(unique(groups.flatMap(group => group.traditionIds), name + " traditions"), traditionIds,
      name + " must map each tradition exactly once");
  }
  for (const track of history.tracks) {
    for (const traditionId of track.traditionIds) {
      assert.equal(traditionById.get(traditionId).group, track.title, `${traditionId}: history track group`);
    }
  }
  references(history.overviewTraditionIds, traditionIds, "history.overviewTraditionIds");
  references(history.compactTraditionIds, traditionIds, "history.compactTraditionIds");
  references(history.landmarkIds, peopleIds, "history.landmarkIds");
  references(history.personOrder, peopleIds, "history.personOrder");
  references(catalogue.authorOrder, peopleIds, "catalogue.authorOrder");
  references(catalogue.legacyVolumeIds || [], chapterIds, "catalogue.legacyVolumeIds");
  for (const [personId, lane] of Object.entries(history.fallbackLanes)) {
    assert(peopleIds.has(personId), `history.fallbackLanes: unknown person ${personId}`);
    fraction(lane, "history.fallbackLanes." + personId);
  }
  for (const [workId, themeId] of Object.entries(catalogue.preferredThemes)) {
    assert(worksById.has(workId) && themesById.get(themeId)?.workIds.includes(workId),
      `catalogue.preferredThemes: ${workId} has no association with ${themeId}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  validateAtlas(await readAtlas());
  console.log("Atlas data passed schema and invariant validation.");
}
