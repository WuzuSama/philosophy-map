// Historical affiliations are many-to-many. The role names distinguish membership, reception and criticism.
(() => {
  const definitions = [
    ["前苏格拉底哲学","古典世界","历史语境","早期希腊思想家用不同方式追问世界的秩序、变化与基本成分。这个名称约定了讨论范围，几位作者之间并无统一教义。","presocratics","heraclitus:代表,democritus:代表"],
    ["苏格拉底传统","古典世界","思想传统","以苏格拉底的诘问、对德性的考察和哲学生活为参照。柏拉图与爱比克泰德以不同体裁继承他的实践。","socrates","socrates:奠基,plato:承接,epictetus:承接"],
    ["古代原子论","古典世界","理论传统","以原子和虚空说明自然变化。伊壁鸠鲁修改早期原子论，卢克莱修又将伊壁鸠鲁的自然学写入诗中。","atomism-ancient","democritus:奠基,epicurus:发展,lucretius:承接"],
    ["柏拉图传统","古典世界","思想传统","围绕柏拉图的对话与理念问题形成多条解释路线。普罗提诺把柏拉图与后来的形而上学问题联系起来。","plato","plato:奠基,plotinus:发展"],
    ["亚里士多德传统","古典世界","思想传统","逻辑、自然哲学、灵魂与形而上学的著作，经希腊语、阿拉伯语和拉丁语的注释与重写，形成相互争论的传统。","medieval-philosophy","aristotle:奠基,avicenna:发展,averroes:注释与发展,aquinas:承接与改造"],
    ["伊壁鸠鲁学派","古典世界","学派","围绕伊壁鸠鲁的伦理与自然学展开。原子论在这里还承担治疗恐惧、说明快乐生活的任务。","epicurus","epicurus:创立,lucretius:承接"],
    ["斯多葛学派","古典世界","学派","将伦理生活与关于自然和判断的理论连在一起。爱比克泰德尤其强调对自身判断的训练。","stoicism","epictetus:代表"],
    ["新柏拉图主义","晚期古代与中世纪","思想传统","普罗提诺以太一、理智和灵魂说明实在的层次。奥古斯丁吸收这种思想资源，并在基督教语境中重新解释它。","neoplatonism","plotinus:奠基,augustine:接受与改造"],
    ["教父哲学","晚期古代与中世纪","思想传统","早期基督教作者借古代哲学的概念讨论创造、恶、灵魂与上帝。奥古斯丁是拉丁传统中的核心人物。","augustine","augustine:代表"],
    ["阿拉伯语逍遥学传统","晚期古代与中世纪","思想传统","以阿拉伯语研习亚里士多德的自然学和形而上学。伊本·西那建立自己的体系，阿威罗伊则以评注著称，两者在许多问题上有分歧。","ibn-rushd","avicenna:发展,averroes:注释与发展"],
    ["经院哲学","晚期古代与中世纪","思想传统","中世纪学校与大学的注疏、问题讨论和争辩构成共同的工作方式。阿奎那在这种制度与写作传统中开展研究。","medieval-philosophy","aquinas:代表"],
    ["文艺复兴人文主义","文艺复兴与近代","历史思潮","重读古典文献改变了人们研究历史、政治与自我的方式。伊拉斯谟与莫尔交流古典读写和公共生活的问题，蒙田把重读古人引向对个人判断的考察。","montaigne","machiavelli:历史语境,montaigne:代表,erasmus:代表,thomas-more:代表"],
    ["共和主义","文艺复兴与近代","政治思想传统","围绕自由、公民身份和共和国的制度展开讨论。马基雅维利借罗马史考察共和国的自由，圭恰迪尼用具体历史情境检验他的结论。","republicanism","machiavelli:代表,guicciardini:回应与发展,rousseau:发展"],
    ["怀疑主义传统","文艺复兴与近代","思想传统","重考人的判断能力与知识的限度。蒙田对古代怀疑论的接受，与休谟所说的缓和的怀疑论，需要分别理解。","skepticism","montaigne:承接,hume:发展"],
    ["实验哲学传统","文艺复兴与近代","方法传统","培根倡导有组织的观察、实验和归纳。伏尔泰后来在《哲学通信》中向法语读者推介这种研究理想。","francis-bacon","bacon:倡导,voltaire:传播"],
    ["理性主义","文艺复兴与近代","认识论传统","笛卡尔、斯宾诺莎与莱布尼茨通常被放在一起讨论理性、必然真理与先天知识。三人对于实体和观念的主张各不相同。","rationalism-empiricism","descartes:代表,spinoza:代表,leibniz:代表"],
    ["经验主义","文艺复兴与近代","认识论传统","洛克、贝克莱与休谟都重视经验在认识中的作用。他们对抽象观念、物质及因果知识的不同判断，构成这条脉络内部的争论。","rationalism-empiricism","locke:代表,berkeley:代表,hume:代表"],
    ["社会契约传统","文艺复兴与近代","政治思想传统","从同意、契约或公意追问政治权威的正当性。霍布斯、洛克和卢梭对自然状态、主权与自由给出不同答案。","contractarianism","hobbes:代表,locke:代表,rousseau:代表"],
    ["启蒙思想","文艺复兴与近代","历史思潮","十八世纪的启蒙在多个地区展开。名单包括法国与苏格兰的不同脉络，也标出对启蒙时代进步观提出内部批评的人物。","enlightenment","voltaire:法国启蒙,hume:苏格兰启蒙,rousseau:参与及批判,kant:德意志启蒙,wollstonecraft:权利论辩"],
    ["康德与后康德哲学","近现代思想","问题传统","围绕康德对经验条件、物自身与自由的区分，后继者走向不同方向。叔本华从表象与意志重写这些问题，黑格尔则以体系哲学展开回应。","schopenhauer","kant:起点,fichte:承接与改造,schelling:承接与改造,schopenhauer:承接与改造,hegel:体系性回应"],
    ["德国观念论","近现代思想","历史思潮","康德的批判哲学引发费希特、谢林、黑格尔等人的体系尝试。这里标出康德的奠基位置以及黑格尔的体系。","hegel","kant:奠基,fichte:代表,schelling:代表,hegel:代表"],
    ["哲学悲观主义","近现代思想","思想传统","叔本华以不断求取的意志解释欲求与痛苦。尼采早年深受他影响，后来重新审视生命肯定与禁欲理想。","schopenhauer","schopenhauer:代表,nietzsche:批判性回应"],
    ["马克思主义传统","近现代思想","思想传统","从合作写作到对国家、商品形式、领导权和意识形态的争论，各条路线采用不同的分析尺度。","marx","marx:奠基,engels:合作写作,lenin:国家理论,lukacs:物化批判,gramsci:领导权研究,althusser:重读马克思"],
    ["法兰克福学派与批判理论","近现代思想","思想传统","从资本主义社会的生产关系追问需要、支配和改变生活方式的条件。","critical-theory","marcuse:第一代批判理论"],
    ["精神分析","近现代思想","思想传统","从症状、梦与移情研究无意识，拉康借语言和认同问题重读弗洛伊德。","lacan","freud:创立,lacan:重读弗洛伊德,marcuse:社会批判中的接受"],
    ["结构主义","近现代思想","方法传统","从符号在系统中的差异，读到亲属关系和神话结构，再看精神分析如何借用和改变这些方法。","lacan","saussure:语言学来源,levi-strauss:人类学,lacan:借鉴语言学"],
    ["解构与后结构主义论争","近现代思想","思想语境","围绕结构的中心、意义的差异和主体的形成展开争论。此处区分作者的具体工作及后来的接受。","derrida","derrida:解构,foucault:谱系学,butler:规范与主体化"],
    ["实用主义","近现代思想","思想传统","以探究、行动和实践后果理解概念与知识。皮尔士、詹姆斯和杜威对于真理与经验的论述各有侧重。","pragmatism","peirce:奠基,james:发展,dewey:发展"],
    ["分析哲学","近现代思想","思想传统","早期的重要线索包括逻辑分析、数学基础及语言的意义。弗雷格、罗素和维特根斯坦在这些问题上既有继承，也有争论。","analysis","frege:奠基,russell:代表,wittgenstein:发展"],
    ["现象学","近现代思想","思想传统","胡塞尔以对意识与意向性的描述建立现象学。海德格尔、萨特和波伏瓦以不同方式将它引向存在、自由和处境。","phenomenology","husserl:奠基,heidegger:改造,sartre:发展,beauvoir:承接与发展"],
    ["存在主义","近现代思想","历史思潮","十九世纪的克尔凯郭尔与尼采构成后来运动的思想先声。海德格尔提供重要思想资源。萨特和波伏瓦则是法国存在主义的代表。","existentialism","kierkegaard:先驱,nietzsche:先驱,heidegger:思想资源,sartre:代表,beauvoir:代表"],
    ["女性主义思想","近现代思想","思想传统","沃斯通克拉夫特从教育和权利切入，波伏瓦从处境与他者问题切入。这条跨时代的线索也标明现代命名与较早作者之间的距离。","beauvoir","wollstonecraft:早期权利思想,beauvoir:代表"],
    ["毕达哥拉斯传统","古典世界","思想传统","围绕毕达哥拉斯及其追随者形成的生活方式、灵魂观与数的秩序。早期材料多由后世作者传述，须区分人物证词与后来的学派归说。","pythagoras","pythagoras:早期人物"],
    ["埃利亚学派","古典世界","思想传统","以巴门尼德关于存在的论证为中心，芝诺通过悖论回应运动与多的难题。两人的论证相互关联，但不应被压缩成同一套论题。","parmenides","parmenides:代表,zeno-elea:辩护与发展"],
    ["智者传统","古典世界","思想传统","五世纪雅典的言说、教育与公共生活中出现多种智者实践。普罗泰戈拉是现有图谱中的入口；高尔吉亚、希庇阿斯等仍是待补分支。","sophists","protagoras:代表"],
    ["皮浪主义","古典世界","怀疑主义传统","从皮浪与蒂蒙的早期形象，到埃奈西德穆、阿格里帕的论式，再到塞克斯都的系统记述。悬置判断与依照显现生活是这条传统的关键问题。","skepticism-ancient","sextus:系统记述"],
    ["晚古拉丁哲学","晚期古代与中世纪","历史语境","晚期古代拉丁语世界在基督教思想、希腊哲学与罗马教育传统之间进行转译和重组。波爱修是现有图谱的代表入口。","boethius","boethius:代表"],
    ["伊斯兰凯拉姆","晚期古代与中世纪","神学论辩传统","伊斯兰教义论辩发展出关于神、世界、因果、自由与理性证明的复杂讨论。安萨里既批判部分哲学命题，也吸收并运用论证方法。","al-ghazali","ghazali:代表"],
    ["中世纪犹太哲学","晚期古代与中世纪","思想传统","犹太哲学家在希腊哲学、阿拉伯语学术环境、希伯来释经与宗教实践之间展开论证。迈蒙尼德是现有图谱的代表入口。","maimonides","maimonides:代表"],
    ["近代身心论争","文艺复兴与近代","问题传统","围绕心灵与身体如何区分、结合并发生因果作用的通信和论辩。波希米亚的伊丽莎白不仅提出反例，也发展了自己的伦理与政治判断。","elisabeth-bohemia","elisabeth:通信与批评"],
    ["法国近代宗教哲学","文艺复兴与近代","思想传统","在科学、怀疑、信仰与人的有限性之间考察理性的权限。帕斯卡的论证既不等同于纯粹反理性主义，也不只是护教修辞。","pascal","pascal:代表"],
    ["功利主义","近现代思想","伦理学传统","以相关者的福祉及行动后果为道德评价的核心尺度。边沁建立系统方案，密尔修订其价值理论与政治含义；两人之间也有重要差异。","utilitarianism-history","bentham:系统阐述,mill:发展与修订"],
    ["描述心理学","近现代思想","心理学传统","以对心理现象的描述和分类为起点，关注意向性、表象与心理活动的结构。布伦塔诺的工作也影响了现象学和分析哲学的若干路线。","brentano","brentano:代表"],
    ["二十世纪政治哲学","近现代思想","政治哲学传统","围绕极权主义、公共行动、制度正义、自由与政治共同体展开讨论。阿伦特与罗尔斯代表了不同的问题意识和方法。","arendt","arendt:行动与公共领域,rawls:正义理论"],
    ["法国历史认识论与谱系学","近现代思想","方法传统","通过知识实践、制度、分类和权力关系的历史调查，追问现代主体与知识对象如何形成。福柯的研究不能简单等同于一套固定的后结构主义教义。","foucault","foucault:历史研究"],
    ["科学哲学","近现代思想","学科传统","研究科学知识的证据、方法、解释、理论结构及其历史和社会条件。波普尔的可证伪性只是其中一条重要路线，而不是整个领域的唯一标准。","scientific-method","popper:批判理性主义"]
  ];
  const topics = {
    heraclitus: ["变化","逻各斯"],
    socrates: ["德性","诘问"],
    democritus: ["原子与虚空","自然"],
    plato: ["理念","正义"],
    aristotle: ["实体","德性","形式与质料"],
    epicurus: ["快乐","死亡","自然"],
    lucretius: ["自然","死亡恐惧"],
    epictetus: ["判断","意志","自由"],
    plotinus: ["太一","理智","灵魂"],
    augustine: ["意志","时间","恶"],
    avicenna: ["本质与存在","灵魂"],
    averroes: ["理智","注疏"],
    aquinas: ["自然法","意志","信仰与理性"],
    machiavelli: ["自由","权力","政体"],
    erasmus: ["讽刺","教育","自由意志"],
    "thomas-more": ["政体","公共善","良心"],
    guicciardini: ["政体","历史判断"],
    montaigne: ["自我","判断","习俗"],
    bacon: ["归纳","实验"],
    hobbes: ["主权","自然状态","唯物论"],
    descartes: ["怀疑","心身","知识的根据"],
    spinoza: ["实体","情感","自由"],
    locke: ["观念","同意","财产"],
    leibniz: ["单子","先天观念"],
    berkeley: ["知觉","非物质论"],
    voltaire: ["宗教宽容","实验"],
    hume: ["因果","习惯","情感"],
    rousseau: ["公意","自由","不平等"],
    kant: ["先验观念论","义务","认识的条件"],
    wollstonecraft: ["教育","性别平等","权利"],
    hegel: ["精神","承认","自由"],
    fichte: ["自我","知识的根据","自由"],
    schelling: ["自然","自由","主体与客体"],
    schopenhauer: ["意志","表象","痛苦"],
    kierkegaard: ["生存","信仰","焦虑"],
    marx: ["历史唯物主义","资本","生产关系"],
    peirce: ["符号","探究"],
    james: ["经验","真理"],
    nietzsche: ["道德谱系","价值","禁欲理想"],
    frege: ["意义与指称","逻辑主义"],
    dewey: ["经验","教育","民主"],
    husserl: ["意向性","还原"],
    russell: ["摹状词","逻辑主义"],
    wittgenstein: ["意义","语言游戏"],
    heidegger: ["此在","存在","时间"],
    sartre: ["自由","意识","处境"],
    beauvoir: ["他者","自由","处境"]
  };
  const first = {
    heraclitus: "前苏格拉底哲学",
    socrates: "苏格拉底传统",
    democritus: "古代原子论",
    plato: "柏拉图传统",
    aristotle: "亚里士多德传统",
    epicurus: "伊壁鸠鲁学派",
    lucretius: "伊壁鸠鲁学派",
    epictetus: "斯多葛学派",
    plotinus: "新柏拉图主义",
    augustine: "教父哲学",
    avicenna: "阿拉伯语逍遥学传统",
    averroes: "阿拉伯语逍遥学传统",
    aquinas: "经院哲学",
    machiavelli: "共和主义",
    erasmus: "文艺复兴人文主义",
    "thomas-more": "文艺复兴人文主义",
    guicciardini: "共和主义",
    montaigne: "文艺复兴人文主义",
    bacon: "实验哲学传统",
    hobbes: "社会契约传统",
    descartes: "理性主义",
    spinoza: "理性主义",
    leibniz: "理性主义",
    locke: "经验主义",
    berkeley: "经验主义",
    hume: "经验主义",
    voltaire: "启蒙思想",
    rousseau: "社会契约传统",
    wollstonecraft: "女性主义思想",
    kant: "康德与后康德哲学",
    hegel: "德国观念论",
    fichte: "德国观念论",
    schelling: "德国观念论",
    schopenhauer: "哲学悲观主义",
    kierkegaard: "存在主义",
    marx: "马克思主义传统",
    peirce: "实用主义",
    james: "实用主义",
    dewey: "实用主义",
    nietzsche: "存在主义",
    frege: "分析哲学",
    russell: "分析哲学",
    wittgenstein: "分析哲学",
    husserl: "现象学",
    heidegger: "现象学",
    sartre: "存在主义",
    beauvoir: "存在主义"
  };
  const aliases = { "理性主义": ["近代理性主义"], "经验主义": ["英国经验主义"], "存在主义": ["存在与生存问题"], "古代原子论": ["原子论"] };
  const schools = new Map();
  const byPerson = new Map();
  for (const [title, group, kind, description, slug, entries] of definitions) {
    const members = new Map(entries.split(",").map(pair => pair.split(":")));
    const school = {title, group, kind, description, members, aliases:aliases[title] || [], source:"https://plato.stanford.edu/entries/"+slug+"/"};
    schools.set(title,school);
    for (const [id,role] of members) {
      if (!byPerson.has(id)) byPerson.set(id,[]);
      byPerson.get(id).push({school,role});
    }
  }
  for (const person of window.philosophyCatalogue.people) {
    if (!person.traditionName) continue;
    const title = person.traditionName;
    if (!schools.has(title)) {
      schools.set(title, { title, description: window.philosophySurveyTraditions[title],
        source: person.source, aliases: [], members: new Map() });
    }
    const school = schools.get(title);
    if (school.members instanceof Set) school.members.add(person.id);
    else school.members.set(person.id, person.traditionRole);
    first[person.id] = title;
    byPerson.set(person.id, [{ school, role: person.traditionRole },
      ...(byPerson.get(person.id) || []).filter(entry => entry.school !== school)]);
  }
  const entries = id => [...(byPerson.get(id)||[])].sort((a,b)=>Number(b.school.title===first[id])-Number(a.school.title===first[id]));
  window.atlasTraditions = {schools, entries, topics,
    member:(id,title)=>schools.get(title)?.members.has(id)??false,
    primary:id=>entries(id)[0],
    label(id){const a=this.primary(id);return a ? a.school.title+" · "+a.role : "";}
  };
})();
