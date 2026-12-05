# 哲学地图重建架构与数据契约（Rebuild Spec v1）

本文档定义重建期的新目录结构、统一数据 Schema、布局与渲染解耦边界，以及分阶段迁移路径。所有工程任务必须严格遵守本契约。

---

## 1. 目标目录结构

重建完成后，项目依然保持**零前端打包工具、浏览器直读静态文件**的极简部署方式（Node 仅用于构建与校验脚本）：

```text
philosophy map/
├── index.html                  # 唯一页面入口
├── data/                       # 【唯一人工与协作编辑的数据源码】
│   ├── people/                 # 每位哲学家独立一个 JSON（如 kant.json、foucault.json）
│   ├── edges.json              # 全部有出处的历史关系（支持人物/著作/主题/章段级端点）
│   ├── traditions.json         # 思想传统多对多归属、分组与参考入口
│   └── layouts.json            # 历史轨道顺序、九大问题领域映射与地标星等配置
├── generated/                  # 【自动编译产物，严禁手改】
│   ├── atlas-bundle.js         # scripts/build-data.mjs 编译的数据加载包
│   └── atlas-app.js            # scripts/build-data.mjs 编译的离线静态应用包（支持 file:// 直开）
├── scripts/
│   ├── build-data.mjs          # 从 data/ 编译生成 generated/atlas-bundle.js
│   └── validate.mjs            # 数据、图模型与双布局几何不变量校验
├── src/
│   ├── main.js                 # 装配数据、引擎与浏览器界面
│   ├── engine/                 # 【严密工程区】纯数据图模型、无碰撞多尺度布局、相机与交互状态机
│   │   ├── graph-model.js      # 构建统一内存图（人物、主题、著作、章段、跨层连线索引）
│   │   ├── layout-history.js   # 历史模式全景坐标 + 恒星系/卫星无碰撞排布
│   │   ├── layout-structure.js # 结构模式人数加权星域 + 无碰撞多尺度排布
│   │   ├── layout.js           # 共用轨道与圆形碰撞消解
│   │   ├── scene.js            # 生成与 DOM 和样式解耦的渲染快照
│   │   ├── camera.js           # 平滑相机、语义缩放层级、Safe-Area 侧栏避让
│   │   └── state.js            # 统一应用状态（筛选、选中、悬浮窗栈、搜索索引）
│   └── ui/                     # 【视觉与交互呈现区】
│       ├── canvas-renderer.js  # 深空背景、星云、天体、细轨、巴洛克观测瞄准盘与跨星系航道
│       └── hud.js              # 顶部轻导航、搜索/索引与悬浮典籍阅读窗
├── styles/
│   └── atlas.css               # 唯一统一视觉样式文件（取代旧的 4 份叠加 CSS）
└── docs/
    ├── rebuild-architecture.md # 本架构契约
    ├── work-catalogue-baseline.md
    └── codex-prompts/          # 给 Codex 的分阶段任务提示词
```

---

## 2. 统一数据 Schema（彻底消除福柯特例与旧模型分裂）

人物、核心问题、著作和章段使用同一套数据模型：

### 2.1 `data/people/<id>.json`（每位哲学家一份）

```json
{
  "id": "kant",
  "name": "康德",
  "shortName": "康德",
  "latin": "Immanuel Kant",
  "aliases": ["伊曼努尔·康德"],
  "born": 1724,
  "died": 1804,
  "dates": "1724–1804",
  "era": "modern",
  "maturity": "guided",
  "summary": "简明人物思想总览（可为空字符串，绝不填充假话）",
  "scopeNote": "可选：收录范围说明（如全集与选目边界）",
  "source": "https://plato.stanford.edu/entries/kant/",
  "corpus": {
    "note": "可选：全集/作品收录说明",
    "references": [{ "label": "来源名", "url": "https://..." }]
  },
  "themes": [
    {
      "id": "kant:theme:causality",
      "title": "知性范畴与因果",
      "guide": "核心问题导读（可为空）",
      "workIds": ["kant:work:cpr", "kant:work:prolegomena"]
    }
  ],
  "themeRelations": [
    {
      "from": "kant:theme:sensibility",
      "to": "kant:theme:causality",
      "label": "推进",
      "note": "从感性直观形式进入知性范畴综合"
    }
  ],
  "works": [
    {
      "id": "kant:work:cpr",
      "title": "纯粹理性批判",
      "aliases": [],
      "year": "1781/1787",
      "maturity": "deep",
      "description": "作品简述",
      "attribution": "可选：合著/讲义整理/托名说明",
      "edition": "A/B 版标准页码说明",
      "source": "可选：权威原文或译本链接",
      "catalog": "可选：目录/版本链接",
      "additionalSources": [{ "label": "来源名", "url": "https://..." }],
      "readingNote": {
        "title": "可选：阅读说明标题",
        "summary": "说明正文",
        "location": "可选：定位",
        "closeReading": "可选：细读",
        "sources": [{ "label": "来源名", "url": "https://..." }]
      },
      "sections": [
        {
          "id": "kant:work:cpr:sec:1",
          "kind": "volume",
          "name": "先验感性论",
          "title": "先验感性论",
          "location": "A19–49 / B33–73",
          "text": "真实章段导读正文（无真实内容时不得创建本节）",
          "note": "可选：编者按/版本说明",
          "reference": "可选：出处链接",
          "editorialPassage": false,
          "readingNote": null
        }
      ]
    }
  ]
}
```

**Schema 硬规则：**
1. **多对多核心关系**：`theme.workIds` 指向本作者的 `works[].id`；一部作品可以被多条 `themes` 同时引用，一条 `theme` 也可以引用多部作品；**禁止重复创建同名作品**，也**禁止出现 `workIds` 为空的光杆主题**（除非显式标注为待补书目的问题，但迁移阶段必须先合并或补齐已有作品关联）。
2. **零占位章段**：`work.sections` 仅存放**真实分卷（`kind: "volume"`）或真实章段细读（`kind: "chapter"`）**。如果一部作品只有简介和链接、没有真实分卷或章段，`sections` 必须为空数组 `[]`，其 `maturity` 标为 `"catalog"` 或 `"guided"`。
3. **统一 `readingNote` 对象**：将旧版 5 元组数组 `[title, explanation, location, closeReading, sources]` 规范转换为具名字段对象，不再使用位置下标取值。

阶段 1 也保留人物的 `keywords`、`featuredWorkTitles` 和 `additionalSources`（如有），以及人物和主题的既有色值。基线未单列的作品年份以空字符串表示。分卷和章段可用 `readingNote` 承载已有导读正文。编者按原著章段选编的细读标为 `chapter`。

### 2.2 `data/edges.json`（历史关系与跨星系细粒度连线）

```json
[
  {
    "id": "hume->kant:causality",
    "fromPerson": "hume",
    "toPerson": "kant",
    "fromNode": "hume:work:enquiry",
    "toNode": "kant:work:cpr",
    "type": "回应",
    "note": "康德在《未来形而上学导论》序言中明确指出，休谟对因果必然性的质疑打断了他的独断论迷梦。",
    "main": true,
    "source": "https://...",
    "reference": {
      "label": "康德《未来形而上学导论》序言",
      "kind": "primary",
      "work": "未来形而上学导论"
    },
    "additionalReference": null
  }
]
```

**连线渲染规则（跨尺度自动降级/精确落点）：**
- **第 0 层（银河全景）**：始终连接 `fromPerson` ↔ `toPerson`；
- **第 1 层（恒星系同级展开）**：若关系提供了 `fromNode` / `toNode`（指向某部著作或核心问题），连线自动精准落到具体著作行星或问题星核上；未精确到子节点的旧关系仍连向人物主星；
- **第 2 层（章段卫星同级展开）**：若 `fromNode` / `toNode` 精确到章段 ID，连线直接贯通双方章段卫星。

### 2.3 `data/traditions.json` 与 `data/layouts.json`
- `traditions.json`：结构化保存全部思想传统（`id`, `title`, `group`, `kind`, `description`, `source`, `aliases`, `members: [{ personId, role, primary }]`）。每人必须有且仅有一个 `primary: true` 传统。
- `layouts.json`：保存历史模式各时代传统轨道顺序、结构模式九大问题领域与传统的唯一映射、地标人物列表与结构星图中的地标方位。

双布局通过传统 ID 引用同一份传统目录。`layouts.catalogue.authorOrder` 提供索引的作者顺序。完整多对多关联和章段类别分别由 `theme.workIds` 与 `section.kind` 定义。

---

## 3. 多尺度无碰撞布局契约（Engine Spec）

1. **三层宇宙尺度**：
   - `depth = 0`：人物恒星（`person`）
   - `depth = 1`：人物恒星系同层节点——核心问题星核（`theme`）与代表著作行星（`work`），以及两者之间的多对多关联边（`theme-work`）和主题间推演边（`theme-relation`）
   - `depth = 2`：真实章段/分卷卫星（`volume` / `chapter`），仅当 `work.sections.length > 0` 时生成
2. **全员同级可见 + 双模式无碰撞分离**：
   - **全景坐标**（`overviewPos`）：
     - 历史模式：横轴为分段生年时间轴，纵轴为主要传统轨道 + 同轨最小间距松弛；
     - 结构模式：九大领域按**实际人物数量开方加权**分配画布区域，领域内按传统聚落排布并执行带最小间距约束的力导向松弛，彻底消除中心拥挤。
   - **展开坐标**（`expandedPos`）：
     - **历史模式与结构模式统一执行无碰撞膨胀算法**：为每位人物计算其完整恒星系（包含 `themes`、`works` 及 `sections`）的包围半径 `R_i`，若任意两位人物距离小于 `(R_i + R_j) * 1.25`，在保持相对方向和领域归属的前提下平滑推开，直到**全局任意两个恒星系严格零重叠**。
     - 相机在从第 0 层平滑放大至第 1 层的区间内，按平滑插值因子 `expandMix(zoom)` 在 `overviewPos` 与 `expandedPos` 之间无缝过渡。
3. **视图与渲染解耦接口**：
   - 引擎层只输出标准化的渲染快照（节点世界坐标、屏幕坐标、所属层级、节点类型、成熟度、可见边清单、远端屏幕外锚点、领域星云多边形/质心），不硬编码具体 CSS 颜色或 DOM 卡片结构，以便视觉层自由采用高精度的 Canvas/SVG 巴洛克鎏金星盘渲染。

---

## 4. 分阶段实施顺序

1. **阶段 1（Codex 执行）**：无损数据迁移与工程地基建设（`work-catalogue.js` + `traditions.js` + 布局 → `data/` 模块化 JSON、`scripts/build-data.mjs`、`scripts/validate.mjs`；清除 274 个假 `:text` 占位节点、修复贝克莱重复作品、把 `readingNote` 数组转为对象、统一福柯与其他 87 人的 Schema，同时保证现有页面仍可无错运行）。
2. **阶段 2（Codex 执行）**：重构引擎层（`src/engine/*`）实现 3 级多对多人物星系模型、双模式统一无碰撞膨胀、跨人物同级精确连线落点、清理全部旧版死代码（`concept` / `comparison` / `learningEdge` / `aquinas.css` 遗留引用），并通过浏览器 0 报错功能验收。
3. **阶段 3（视觉主责完成）**：废除旧的四层叠加 CSS，基于纯净引擎接口全面重做「巴洛克鎏金星盘 × 细腻深空暗尘星云 × 暖羊皮纸典籍悬浮窗」视觉渲染层与交互细节。
4. **阶段 4（持续内容重建）**：基于 `data/people/<id>.json`，按统一学术标准逐批精修核心思想脉络的哲学家、原著章段与跨人物精确出处连线。
