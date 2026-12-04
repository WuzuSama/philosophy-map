// Structural philosophy map: a second spatial projection over the same people,
// works, questions and historically evidenced relations used by the timeline view.
(() => {
  "use strict";

  const domains = [
    {
      id: "existence", number: "01", title: "存在与世界", subtitle: "ONTOLOGY · METAPHYSICS",
      description: "关于存在、实体、自然、因果与世界基本结构的讨论。这里是问题空间中的一个聚落，不代表人物只属于形而上学。",
      tone: "#d9b77e", center: { x: 0.47, y: 0.49 },
      schools: ["前苏格拉底哲学", "毕达哥拉斯传统", "埃利亚学派", "古代原子论", "柏拉图传统", "亚里士多德传统", "新柏拉图主义", "理性主义", "康德与后康德哲学", "德国观念论", "哲学悲观主义", "阿拉伯语逍遥学传统", "法国近代宗教哲学"]
    },
    {
      id: "theology", number: "02", title: "神学与信仰", subtitle: "THEOLOGY · FAITH",
      description: "神、创造、信仰、理性证明与宗教传统之间的哲学论辩。",
      tone: "#b8a0cf", center: { x: 0.19, y: 0.24 },
      schools: ["教父哲学", "晚古拉丁哲学", "伊斯兰凯拉姆", "中世纪犹太哲学", "经院哲学"]
    },
    {
      id: "knowledge", number: "03", title: "认识与科学", subtitle: "EPISTEMOLOGY · SCIENCE",
      description: "经验、怀疑、先天知识、认识限度、科学方法与解释。",
      tone: "#83bdc5", center: { x: 0.45, y: 0.17 },
      schools: ["智者传统", "皮浪主义", "怀疑主义传统", "实验哲学传统", "经验主义", "启蒙思想", "科学哲学", "描述心理学"]
    },
    {
      id: "language", number: "04", title: "逻辑与语言", subtitle: "LOGIC · LANGUAGE",
      description: "逻辑形式、意义、指称、符号系统、语言结构及其解构。",
      tone: "#9faee0", center: { x: 0.77, y: 0.19 },
      schools: ["分析哲学", "结构主义", "解构与后结构主义论争"]
    },
    {
      id: "mind", number: "05", title: "心灵与意识", subtitle: "MIND · CONSCIOUSNESS",
      description: "意识、身体、经验、主体、无意识与人的处境。",
      tone: "#d4a2a4", center: { x: 0.89, y: 0.44 },
      schools: ["近代身心论争", "精神分析", "现象学", "存在主义"]
    },
    {
      id: "ethics", number: "06", title: "伦理与价值", subtitle: "ETHICS · VALUE",
      description: "德性、幸福、义务、价值、生活方式与性别平等。",
      tone: "#b6c38f", center: { x: 0.69, y: 0.84 },
      schools: ["苏格拉底传统", "伊壁鸠鲁学派", "斯多葛学派", "功利主义", "女性主义思想"]
    },
    {
      id: "politics", number: "07", title: "政治与共同体", subtitle: "POLITICS · SOCIETY",
      description: "权力、自由、国家、正义、资本、制度与共同生活。",
      tone: "#d29b76", center: { x: 0.24, y: 0.78 },
      schools: ["共和主义", "社会契约传统", "二十世纪政治哲学", "马克思主义传统", "法兰克福学派与批判理论"]
    },
    {
      id: "history", number: "08", title: "历史与批判", subtitle: "HISTORY · CRITIQUE",
      description: "历史理解、知识形成、谱系研究与社会变迁。",
      tone: "#a9b9ad", center: { x: 0.10, y: 0.52 },
      schools: ["文艺复兴人文主义", "法国历史认识论与谱系学"]
    },
    {
      id: "practice", number: "09", title: "实践与探究", subtitle: "PRACTICE · INQUIRY",
      description: "从行动、实验和探究过程理解概念、知识及其实际后果。",
      tone: "#c9b27c", center: { x: 0.86, y: 0.70 },
      schools: ["实用主义"]
    }
  ];

  const domainById = new Map(domains.map(domain => [domain.id, domain]));
  const schoolDomains = new Map();
  for (const domain of domains) {
    for (const school of domain.schools) {
      if (schoolDomains.has(school)) throw new Error("思想传统被重复分区：" + school);
      schoolDomains.set(school, domain.id);
    }
  }

  function createScene(world, taxonomy) {
    const missing = [...taxonomy.schools.keys()].filter(title => !schoolDomains.has(title));
    const unknown = [...schoolDomains.keys()].filter(title => !taxonomy.schools.has(title));
    if (missing.length || unknown.length) {
      throw new Error("结构模式分区与思想传统目录不一致。未分区：" + missing.join("、") + "；目录中不存在：" + unknown.join("、"));
    }

    const schoolPeople = new Map();
    const personDomains = new Map();
    for (const [title, school] of taxonomy.schools) {
      const ids = [...school.members.keys()].filter(id => taxonomy.primary(id)?.school.title === title);
      schoolPeople.set(title, ids);
      for (const id of ids) personDomains.set(id, schoolDomains.get(title));
    }
    for (const node of world.nodes) {
      if (node.depth !== 0) continue;
      if (!personDomains.has(node.id)) {
        const primary = taxonomy.primary(node.id)?.school.title;
        throw new Error("人物缺少结构领域归属：" + node.label + "（" + (primary || "无主要传统") + "）");
      }
    }

    const clusterPositions = new Map();
    for (const domain of domains) {
      const activeSchools = domain.schools.filter(title => (schoolPeople.get(title) || []).length);
      if (!activeSchools.length) continue;
      const count = activeSchools.length;
      const population = activeSchools.reduce((sum, title) => sum + schoolPeople.get(title).length, 0);
      const span = Math.sqrt(population / 22);
      activeSchools.forEach((title, index) => {
        const radius = count === 1 ? 0 : Math.sqrt((index + .5) / count);
        const angle = index * 2.399963229728653 + Number(domain.number) * .37;
        const x = domain.center.x + Math.cos(angle) * .13 * span * radius;
        const y = domain.center.y + Math.sin(angle) * .22 * span * radius;
        clusterPositions.set(title, { x, y });
      });
    }

    function memberOffset(index, count) {
      if (count <= 1) return { x: 0, y: 0 };
      const angle = -Math.PI / 2 + Math.PI * 2 * index / count;
      const radius = .019 + .004 * Math.sqrt(count);
      return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius * 2.0 };
    }

    const rootTargets = new Map();
    for (const node of world.nodes.filter(item => item.depth === 0)) {
      const primary = taxonomy.primary(node.id);
      const schoolTitle = primary.school.title;
      const domain = domainById.get(personDomains.get(node.id));
      const center = clusterPositions.get(schoolTitle);
      const peers = schoolPeople.get(schoolTitle) || [node.id];
      const offset = memberOffset(peers.indexOf(node.id), peers.length);
      rootTargets.set(node.id, {
        x: center.x + offset.x, y: center.y + offset.y, domain, schoolTitle
      });
    }
    // Deterministic compact terrain: screen-space repulsion, tradition anchors,
    // and a weak pull along documented historical relationships.
    const packed = [...rootTargets.entries()].map(([id, target]) => ({ id, target, ax:target.x, ay:target.y }));
    const byPerson = new Map(packed.map(p => [p.id,p]));
    const ties = world.edges.filter(e=>e.historical && byPerson.has(e.a) && byPerson.has(e.b));
    for (let iter=0; iter<180; iter++) {
      for (const p of packed) {
        p.target.x+=(p.ax-p.target.x)*.025; p.target.y+=(p.ay-p.target.y)*.025;
      }
      for (const e of ties) {
        const a=byPerson.get(e.a).target,b=byPerson.get(e.b).target;
        const dx=b.x-a.x,dy=b.y-a.y;
        a.x+=dx*.0016;a.y+=dy*.0016;b.x-=dx*.0016;b.y-=dy*.0016;
      }
      for (let i=0;i<packed.length;i++) for(let j=i+1;j<packed.length;j++) {
        const a=packed[i].target,b=packed[j].target;
        let dx=(b.x-a.x)*1.8,dy=b.y-a.y;
        if(Math.abs(dx)+Math.abs(dy)<1e-8){dx=.0001;dy=.0001;}
        const aName=world.nodesById.get(packed[i].id).label.length;
        const bName=world.nodesById.get(packed[j].id).label.length;
        const d=Math.hypot(dx,dy), desired=.058+Math.min(.028,(aName+bName)*.0012);
        if(d>=desired)continue;
        const push=(desired-d)*.43/d;
        a.x-=dx*push/1.8;b.x+=dx*push/1.8;a.y-=dy*push;b.y+=dy*push;
      }
      for(const {target:p} of packed){p.x=Math.max(.07,Math.min(.93,p.x));p.y=Math.max(.09,Math.min(.91,p.y));}
    }
    const left=Math.min(...packed.map(p=>p.target.x)),right=Math.max(...packed.map(p=>p.target.x));
    const top=Math.min(...packed.map(p=>p.target.y)),bottom=Math.max(...packed.map(p=>p.target.y));
    for(const {target:p} of packed){
      p.x=.065+.87*(p.x-left)/Math.max(.01,right-left);
      p.y=.09+.82*(p.y-top)/Math.max(.01,bottom-top);
    }
    const shifts = new Map();
    for (const [id, target] of rootTargets) {
      const original = world.nodesById.get(id);
      shifts.set(id, { x: target.x - original.x, y: target.y - original.y });
    }
    function rootIdFor(node) {
      let current = node;
      while (current.parentId) current = world.nodesById.get(current.parentId);
      return current.id;
    }
    const nodes = world.nodes.map(node => {
      const rootId = rootIdFor(node);
      const shift = shifts.get(rootId);
      const target = rootTargets.get(rootId);
      if (!shift || !target) return { ...node, mobile: null };
      if (node.depth !== 0) {
        return { ...node, x: node.x + shift.x, y: node.y + shift.y, mobile: null };
      }
      return {
        ...node,
        x: target.x,
        y: target.y,
        tone: target.domain.tone,
        sub: "",
        title: [node.label, target.schoolTitle, target.domain.title].join(" · "),
        structureDomain: target.domain.id,
        structureSchool: target.schoolTitle,
        mobile: null
      };
    });
    const nodesById = new Map(nodes.map(node => [node.id, node]));

    const domainRegions = domains.map(domain => {
      const ids = [...personDomains].filter(([, domainId]) => domainId === domain.id).map(([id]) => id);
      return {
        id: "domain:" + domain.id,
        domainId: domain.id,
        label: domain.number + "  " + domain.title,
        ids, base: ids,
        kind: "domain",
        shape: "hull",
        group: "哲学问题域",
        description: domain.description + " 这是用于浏览的编辑性分区，不是唯一或排他的哲学分类。",
        tone: domain.tone,
        rank: 100 - Number(domain.number),
        labelOnMap: true
      };
    });

    const schoolRegions = [];
    for (const [title, ids] of schoolPeople) {
      if (!ids.length) continue;
      const domain = domainById.get(schoolDomains.get(title));
      schoolRegions.push({
        id: "cluster:" + title,
        domainId: domain.id,
        label: title,
        ids, base: ids,
        kind: "school-cluster",
        shape: "hull",
        group: domain.title,
        description: taxonomy.schools.get(title).description,
        tone: domain.tone,
        rank: 20,
        labelOnMap: true
      });
    }

    // Keep the author/topic reading halos from the original world for all zoomed-in views.
    const detailRegions = world.regions.filter(region => region.labelOnMap === false);
    const overviewRegions = [...domainRegions, ...schoolRegions];
    return {
      ...world,
      mode: "structure",
      nodes,
      nodesById,
      regions: [...overviewRegions, ...detailRegions],
      overviewRegions,
      domains,
      domainById,
      schoolDomains,
      personDomains
    };
  }

  window.philosophyStructureLayout = { domains, domainById, schoolDomains, createScene };
})();
