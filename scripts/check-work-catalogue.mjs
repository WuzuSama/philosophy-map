import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

function load(directory) {
  const read = name => readFileSync(path.join(directory, name), "utf8");
  const context = vm.createContext({ console, URL, structuredClone });
  context.window = context;
  const scripts = [...read("index.html").matchAll(/<script\b[^>]*\bsrc=["']([^"']+)/g)]
    .map(([, src])=>src.split("?")[0]);
  for (const name of scripts) {
    if(name === "app.js") break;
    vm.runInContext(read(name), context, {filename:name});
  }
  const model = context.philosophyLearning;
  const world = model.makeWorld(context.atlasTraditions);
  return { context, model, world, scripts };
}
const { context, model, world, scripts } = load(process.cwd());
const retiredArchivePath = path.resolve(process.cwd(), "..", "philosophy map offline 2026-12-03", "retired-public", "retired-foucault-duplicate-nodes-2026-12-03.json");
const retiredArchive = JSON.parse(readFileSync(retiredArchivePath, "utf8"));
const retiredTopicIds = new Set(retiredArchive.topics.map(item => item.id));
const retiredWorkIds = new Set(retiredArchive.works.map(item => item.id));
const retiredPartIds = new Set(retiredArchive.parts.map(item => item.id));
assert.deepEqual(scripts,["work-catalogue.js","traditions.js","atlas-layout.js","structure-layout.js","history-atlas.js","work-map.js","app.js"]);
assert.equal(context.philosophyReadingExpansion,undefined);
assert.equal(context.philosophyArgumentReconstructions,undefined);
assert.equal(model.questions,undefined);
assert.equal(model.relations,undefined);
assert.equal(model.concepts,undefined);
const kinds = new Set(["author","topic","work","chapter","volume","landmark"]);
assert(world.nodes.every(node=>kinds.has(node.kind)),JSON.stringify([...new Set(world.nodes.map(n=>n.kind))]));
assert(world.edges.every(edge=>edge.historical||edge.structure));
assert(world.edges.every(edge=>!edge.readingRelationId&&!edge.argumentRelation));
for(const edge of world.edges) assert(context.philosophyAtlas.lineStyles.has(edge.type),edge.id);
for(const [id,work] of model.works) {
  assert.equal(world.nodesById.get(id)?.parentId,work.topic.id,id);
  assert(work.author.catalogue.includes(work),id);
  assert([...model.parts.values()].some(part=>part.parentId===id),id);
}
for(const [id,part] of model.parts) {
  assert.equal(world.nodesById.get(id)?.parentId,part.work.id,id);
  assert(!part.question&&!part.stepNumber&&!part.argumentStep,id);
}
const structure=context.philosophyStructureLayout.createScene(world,context.atlasTraditions);
assert.equal(structure.nodes.length,world.nodes.length);
assert.equal(world.edges.filter(edge=>edge.historical).length,104);
assert.equal(context.atlasTraditions.schools.size,46);
const foucault=model.authors.get("foucault");
assert.equal(foucault.mapTopics.length,6);
assert.equal(foucault.topics.length,0);
assert.equal(foucault.catalogue.length,8);
assert.equal(world.edges.filter(e=>e.guideRelation).length,7);
for(const id of retiredTopicIds) assert(!world.nodesById.has(id),id);
for(const id of retiredWorkIds) assert(!world.nodesById.has(id),id);
for(const id of retiredPartIds) assert(!world.nodesById.has(id),id);
assert.equal(new Set(foucault.catalogue.map(work=>work.title)).size,foucault.catalogue.length);
assert(![...model.topics.values()].some(topic=>Object.hasOwn(topic,"references")));
const app=readFileSync("app.js","utf8");
assert(!/learning\.(questions|relations|concepts)|questionRow|readingRelationId/.test(app));
for (const title of ["记下学生的分数","为什么承认不知道反而是一种智慧"])
  assert(!readFileSync("work-catalogue.js","utf8").includes(title),title);
const snapshot=process.argv[2];
if(snapshot) {
  const before=load(snapshot);
  for(const [id,author] of before.model.authors) {
    const current=model.authors.get(id);
    assert(current?.catalogue.length,id);
    const oldWorks=[...before.model.works.values()].filter(work=>work.author===author);
    for(const old of oldWorks) {
      if(retiredWorkIds.has(old.id)) {
        const archived=retiredArchive.works.find(item=>item.id===old.id);
        assert(archived && archived.title===old.title && archived.source===old.source,old.id);
        assert(!model.works.has(old.id),old.id);
        continue;
      }
      const found=model.works.get(old.id);
      assert(found?.author===current && found.title===old.title && found.source===old.source,old.id);
      assert.equal(JSON.stringify(found.readingNote),JSON.stringify(old.readingNote),old.id);
    }
    for(const topic of author.topics) {
      if(retiredTopicIds.has(topic.id)) {
        const archived=retiredArchive.topics.find(item=>item.id===topic.id);
        assert(archived && archived.title===topic.title,topic.id);
        assert(!model.topics.has(topic.id),topic.id);
        continue;
      }
      assert.equal(model.topics.get(topic.id)?.author,current,topic.id);
    }
    for(const title of author.person.works) assert(current.catalogue.some(w=>w.title===title||w.aliases?.includes(title)),id+":"+title);
  }
  for(const old of before.model.parts.values()) {
    if(old.question) {assert(!model.parts.has(old.id),old.id);continue;}
    if(retiredPartIds.has(old.id)) {
      const archived=retiredArchive.parts.find(item=>item.id===old.id);
      assert(archived && archived.name===old.name && archived.text===old.text && archived.reference===old.reference,old.id);
      assert(!model.parts.has(old.id),old.id);
      continue;
    }
    const found=model.parts.get(old.id);
    assert(found && found.name===old.name && found.text===old.text && found.reference===old.reference, old.id);
  }
  const originals=before.world.edges.filter(edge=>edge.historical);
  for(const old of originals) {
    const edge=world.edgeById.get(old.id);
    assert(edge?.historical && edge.a===old.a && edge.b===old.b && edge.type===old.type && edge.source===old.source,old.id);
  }
  for(const id of before.model.questions.keys()) assert(!world.nodesById.has(id),id);
  console.log("Offline comparison: all active works, independent sections and historical links are retained; superseded Foucault duplicates are absent from the active graph and preserved in the retirement archive.");
}
console.log(JSON.stringify({people:model.authors.size,topics:model.topics.size,works:model.works.size,sections:model.parts.size,
 historical:104,questionsInGraph:0,argumentsInGraph:0,questionsInSearch:0,argumentsInSearch:0},null,2));
