// Stable overview lanes for the historical star map.
// Horizontal position remains chronological; each primary tradition receives
// a stable vertical lane so its members form a recognizable constellation.
(() => {
  "use strict";

  const orders = {
    "古典世界": [
      "前苏格拉底哲学", "毕达哥拉斯传统", "埃利亚学派", "智者传统",
      "苏格拉底传统", "柏拉图传统", "亚里士多德传统", "古代原子论",
      "伊壁鸠鲁学派", "斯多葛学派", "皮浪主义",
    ],
    "晚期古代与中世纪": [
      "新柏拉图主义", "教父哲学", "晚古拉丁哲学", "阿拉伯语逍遥学传统",
      "伊斯兰凯拉姆", "中世纪犹太哲学", "经院哲学",
    ],
    "文艺复兴与近代": [
      "文艺复兴人文主义", "共和主义", "怀疑主义传统", "实验哲学传统",
      "理性主义", "经验主义", "社会契约传统", "启蒙思想",
      "近代身心论争", "法国近代宗教哲学",
    ],
    "近现代思想": [
      "康德与后康德哲学", "德国观念论", "哲学悲观主义", "马克思主义传统",
      "法兰克福学派与批判理论", "精神分析", "结构主义", "解构与后结构主义论争",
      "实用主义", "分析哲学", "现象学", "存在主义", "女性主义思想",
      "功利主义", "描述心理学", "二十世纪政治哲学",
      "法国历史认识论与谱系学", "科学哲学",
    ],
  };

  const schoolLanes = {};
  for (const names of Object.values(orders)) {
    names.forEach((name, index) => {
      schoolLanes[name] = .045 + .91 * (index + .5) / names.length;
    });
  }

  window.philosophyAtlasLayout = {
    version: 1,
    orders,
    schoolLanes,
    range: [.045, .955],
  };
})();
