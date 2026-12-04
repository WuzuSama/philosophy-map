import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import assert from "node:assert/strict";

const [snapshot, output] = process.argv.slice(2);
assert(snapshot && output, "Pass the offline snapshot and output file.");
const read = file => fs.readFileSync(path.join(snapshot, file), "utf8");
const ctx = vm.createContext({console, URL, structuredClone});
ctx.window = ctx;
for (const [, src] of read("index.html").matchAll(/<script\b[^>]*\bsrc=["']([^"']+)/g)) {
  const file = src.split("?")[0];
  if (file === "app.js") break;
  vm.runInContext(read(file), ctx, {filename:file});
}
const data = ctx.philosophyMapData;
const learning = ctx.philosophyLearning;
const originalWorld = learning.makeWorld(ctx.atlasTraditions);
// Keep the historical edges generated from original-source citations, but use their
// bibliographic evidence directly. Question endpoints and cross-reading links stay offline.
const edges = data.edges.map(({readingRelationId, conceptId, ...edge}) => edge);
const byPair = new Map(edges.map(edge => [edge.from + "|" + edge.to, edge]));
for (const relation of learning.relations.values()) {
  if (!relation.history) continue;
  const from = learning.questions.get(relation.a).topic.author.person.id;
  const target = learning.questions.get(relation.b);
  const to = target.topic.author.person.id;
  const passage = relation.references.at(-1);
  const reference = {label:passage.label, kind:"primary", work:target.workTitle};
  const key = from + "|" + to;
  const old = byPair.get(key);
  if (old) {
    if (passage.url) old.additionalReference = {...reference, url:passage.url};
    continue;
  }
  const edge = {from, to, type: relation.type, note: relation.note, source:passage.url, reference};
  edges.push(edge);
  byPair.set(key, edge);
}
const authors = [...learning.authors.values()].map(author => ({
  id:author.person.id, shortName:author.shortName, color:author.color,
  description:author.mapGuide?.intro || author.person.description || "",
  source:author.source, sourceLabel:author.sourceLabel, corpus:author.corpus,
  guide:author.mapGuide && {intro:author.mapGuide.intro, scope:author.mapGuide.scope, relations:author.mapGuide.relations},
  topicIds:author.topics.map(topic => topic.id),
  mapTopicIds:author.mapTopics?.filter(topic=>!topic.archive).map(topic=>topic.id),
  workIds:[...learning.works.values()].filter(work=>work.author===author).map(work=>work.id),
}));
const topics = [...learning.topics.values()].filter(topic=>!topic.archive).map(topic=>({
  id:topic.id, key:topic.key, title:topic.title, color:topic.color, authorId:topic.author.person.id,
  guide:topic.author.mapTopics?.includes(topic) ? topic.guide : undefined,
  workIds:topic.works.map(work=>work.id),
  relatedWorkIds:[...new Set(topic.questions.map(q=>topic.author.works.get(q.workTitle)?.id).filter(Boolean))],
}));
const works = [...learning.works.values()].map(work=>({
  id:work.id, title:work.title, topicId:work.topic.id, authorId:work.author.person.id,
  aliases:work.aliases, description:work.description, attribution:work.attribution, catalog:work.catalog,
  source:work.source, additionalSources:work.additionalSources, readingNote:work.readingNote, edition:work.edition,
  volumes:work.volumes?.map(volume=>({name:volume.name})),
}));
const parts = [...learning.parts.values()].filter(part=>part.work && !part.question).map(part=>({
  id:part.id, parentId:part.parentId, name:part.name, title:part.title, text:part.text, location:part.location,
  note:part.note, reference:part.reference, readingNote:part.readingNote, volume:part.volume,
  editorialPassage:part.editorialPassage, chapter:true,
}));
const aliases = {
  "plato:斐多":"斐多篇","plato:会饮":"会饮篇","plato:克拉底鲁":"克拉底鲁篇",
  "averroes:对《论灵魂》的大注疏":"〈论灵魂〉大注疏",
  "berkeley:海拉斯和斐洛诺斯的三篇对话":"海拉斯和斐洛诺斯的三篇对话",
};
const fallbacks=[];
for (const author of authors) {
  const person=data.people.find(person=>person.id===author.id);
  for (const title of person.works) {
    const work=works.find(work=>work.authorId===author.id &&
      (work.title===title || work.title===aliases[author.id+":"+title] || (work.aliases||[]).includes(title)));
    if (work) {
      if (work.title!==title) work.aliases=[...new Set([...(work.aliases||[]),title])];
      continue;
    }
    const id=author.id+":catalog:"+encodeURIComponent(title);
    const topicId=author.id+":catalog";
    let topic=topics.find(topic=>topic.id===topicId);
    if (!topic) {
      topic={id:topicId,key:"catalog",title:"作品目录",color:author.color,authorId:author.id,workIds:[],relatedWorkIds:[]};
      topics.push(topic);
      author.topicIds.push(topicId);
    }
    works.push({id,title,topicId,authorId:author.id,catalog:author.source||person.source});
    author.workIds.push(id);
    topic.workIds.push(id);
    fallbacks.push(id);
  }
}
const partParents = new Set(parts.map(part=>part.parentId));
for(const work of works) {
  if(partParents.has(work.id)) continue;
  const [name, text, location, detail, sources]=work.readingNote||[];
  parts.push({id:work.id+":text",parentId:work.id,chapter:true,
    name:location || (work.source ? "文本与阅读入口" : "作品目录与版本"),
    title:location || "《"+work.title+"》",text:detail||text||work.description,
    note:name, reference:work.source||work.catalog, sources});
}
const historic = originalWorld.edges.filter(edge=>edge.historical);
assert.equal(edges.length,historic.length);
assert([...learning.works.keys()].every(id=>works.some(work=>work.id===id)));
assert.equal(learning.questions.size,1009);
assert(parts.every(part=>!part.id.includes(":step:")));
const projection={people:data.people,edges,authors,topics,works,parts};
fs.writeFileSync(output,"// Published work catalogue generated from the offline snapshot.\nwindow.philosophyCatalogue = "+JSON.stringify(projection,null,2)+";\n",{flag:"wx"});
console.log(JSON.stringify({authors:authors.length,topics:topics.length,works:works.length,parts:parts.length,edges:edges.length,fallbacks},null,2));
