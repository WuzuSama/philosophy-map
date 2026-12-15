# 技术架构与数据契约

这份文档记录当前运行链路和数据约束。修改前先找出变化发生在哪一层，再确认下游索引、坐标、显示和校验是否都要调整。设计依据见[图谱设计](graph-design.md)，编辑判断见[内容规范](content-guidelines.md)。

## 从源码到网页

当前是静态网页，使用原生 JavaScript、WebGL2（带 2D Canvas 回退）、2D Canvas 和 DOM。数据和程序随仓库一起交付，读图不需要后端服务。

| 入口 | 负责的内容 |
| --- | --- |
| [data/people/](../data/people/) | 每人一份 `<id>.json`，含问题、著作、章段和人物内部关系 |
| [edges.json](../data/edges.json) | 跨人物的历史关系和问题对读 |
| [traditions.json](../data/traditions.json) | 思想传统、成员身份和主归属 |
| [layouts.json](../data/layouts.json) | 历史轨道、结构全景目标位置和索引排序 |
| [nebulae.json](../data/nebulae.json) | 结构模式的问题、配色、核心问题引用和分支路径 |
| [build-nebulae.mjs](../scripts/build-nebulae.mjs) | 从结构模式全景位置生成 12 条独立星云图层及物理密度合成的 `panorama` 全景图层，用 `sharp` 将原尺寸 RGB 分块编码为 WebP，用 `zlib.crc32` 计算图集版本 |
| [validate.mjs](../scripts/validate.mjs) | 读取数据、校验字段与引用。作为命令运行时还检查布局几何和端点解析 |
| [build-data.mjs](../scripts/build-data.mjs) | 构建浏览器数据包和应用包 |
| [index.html](../index.html) · [atlas.css](../styles/atlas.css) · [favicon.svg](../favicon.svg) | 页面骨架、样式和图标，直接供浏览器加载 |

在仓库根目录首次构建或 [package-lock.json](../package-lock.json) 变化后先运行 `npm ci`。编码器是构建依赖，浏览器直接读取成品。日常构建和校验按顺序运行以下命令。

```powershell
node scripts/build-data.mjs
node scripts/validate.mjs
```

1. `readAtlas()` 按文件名排序读取人物，合并为 `{ people, edges, traditions, layouts, nebulae }`，再调用 `validateAtlas()`。JSON 必须是无 BOM 的 UTF-8，文件名与人物 ID 相同。
2. 数据包将结果赋给 `window.philosophyAtlasData`。程序包从 [src/main.js](../src/main.js) 递归收集依赖，转成自执行脚本，用 `vm.Script` 检查语法。当前打包器支持相对路径的静态具名导入和具名导出，拒绝循环依赖。引入外部包、默认导入或新的模块语法前要处理打包兼容性。
3. 构建时将图集的世界范围、分块索引和版本写入数据包的 `nebulaAtlas`。页面按顺序以 `defer` 加载 [atlas-bundle.js](../generated/atlas-bundle.js) 和 [atlas-app.js](../generated/atlas-app.js)。[星云图集](../generated/atlas-nebulae.webp)采用质量 100 的有损 WebP。三份产物分别经临时文件替换写入，严禁手改。
4. 单独运行校验命令才会调用 `validateGeometry()`。校验从源码重建图，无法单靠这一命令证明浏览器加载了最新产物。网页验收方式见 [AGENTS.md](../AGENTS.md)。

## 数据字段

下表沿用代码字段名。`?` 表示字段可省略，`可空` 表示可以传 `null`，`[]` 表示数组。未注明可选的键必须存在，校验器拒绝未知字段。具体字符串可否为空及枚举范围以 [shape 定义](../scripts/validate.mjs) 为准。新增字段须同步考虑校验、构建和消费方。

### 人物文件

| 对象 | 字段 |
| --- | --- |
| 人物身份 | `id`、`name`、`shortName`、`latin`、`aliases[]`、`born`、`died`（可空）、`dates`、`era`、`color?` |
| 人物内容 | `summary`、`scopeNote?`、`maturity`、`source`、`additionalSources?[]`、`corpus?`、`keywords?[]`、`featuredWorkTitles?[]`、`themes[]`、`themeRelations[]`、`works[]` |
| `corpus` | `note?`、`references[]` |
| `themes[]` 项 | `id`、`title`、`guide`、`workIds[]`、`color?` |
| `themeRelations[]` 项 | `from`、`to`、`label`、`note` |
| `works[]` 项 | `id`、`title`、`aliases[]`、`year`、`maturity`、`description`、`attribution?`、`edition?`、`source?`、`catalog?`、`additionalSources?[]`、`readingNote`（可空）、`sections[]` |
| `sections[]` 项 | `id`、`kind`（`volume` 或 `chapter`）、`name`、`title`、`location`、`text`、`note?`、`reference?`、`editorialPassage`（布尔值）、`readingNote`（可空） |
| `readingNote` 对象 | `title`、`summary`、`location`、`closeReading`、`sources[]`。摘要或细读至少有一项非空 |
| 普通来源项 | `label`、`url`，用于 `sources`、`additionalSources` 和 `corpus.references` |

- 人物 ID 采用小写字母、数字与连字符。人物、问题、作品和章段的节点 ID 全局唯一。既有 ID 被关系引用，改名时优先保留 ID。
- `born` 和非空的 `died` 是整数，`dates` 是显示文本，作品 `year` 为字符串。`era` 可取 `ancient`、`medieval`、`renaissance`、`modern`、`nineteenth`、`twentieth`。
- 每个问题至少关联一部本人的著作，每部著作至少属于一个问题。问题之间的关系限于本人，不能自指或重复同一组起点、终点、标签。同作者作品按规范化标题去重，精选书名必须能经标题或别名唯一匹配。
- 章段必须有正文或有效读书笔记，禁止占位。`editorialPassage` 标记编者转述。数据格式通过校验并不能证明引文或版本正确。

### 成熟度怎么算

`maturity` 由数据文件显式保存，校验时按以下顺序重算并比较。

| 对象 | 判定顺序 |
| --- | --- |
| 作品 | 有章段为 `deep`。否则有非空简介或读书笔记为 `guided`。其余为 `catalog` |
| 人物 | 没有任何 `deep` 作品时为 `catalog`。有此类作品且人物摘要和各问题导读均非空时为 `deep`。其余为 `guided` |

一个只有一处章段的人物也可能满足 `deep`。精读是否完成另看[编辑进度](roadmap.md)。

### 跨人物关系

每条记录含 `id`、`fromPerson`、`toPerson`、`fromNode?` 和 `toNode?`（均可空）、`type`、`note`、`main`、`source`、`reference`、`additionalReference`（可空）、`title?`、`label?`。关系 ID 唯一。两端人物必须存在，细粒度节点必须属于相应人物。

- `type` 为师承、承接、回应、交往或对读。`main` 决定主线显示资格。运行时把这些记录统一放进 `historyEdges`，其中的「对读」仍是无向比较。
- `reference` 与非空的 `additionalReference` 包含 `label`、`kind`（`primary` 或 `secondary`）、`work?`、`url?`。来源分类描述所引材料。链接实际落点要单独检查。
- 以 `hume-kant` 为例，从休谟《人类理解研究》第四至五节连到康德《纯粹理性批判》第二类比。缩远后同一条关系连在两部书之间，再缩远连到两位人物。若一端只知道人物，保留该端的实际精度。

### 传统和布局

| 对象 | 字段与约束 |
| --- | --- |
| 传统 | `id`、`title`、`group`、`kind`、`description`、`source`、`aliases[]`、`members[]`。成员含 `personId`、`role`、`primary`。一个人可属于多个传统，恰有一个主传统 |
| `history` | `tracks[]` 的每项有 `title` 与 `traditionIds[]`。轨道名与所含传统的 `group` 一致。另有 `landmarkIds[]`、`overviewTraditionIds[]`、`compactTraditionIds[]` |
| `structure` | `overviewTargets` 以人物 ID 为键，须覆盖全部人物且无多余键。目标位置采用世界坐标，`x`、`y` 为整数 |
| 问题星云 | 每条含 `id`、`title`、`color`、`themeIds[]`、`coreIds[]`、`paths[]`。`coreIds` 非空，列出本带路径上的核心人物，不能重复。每段路径含正数 `width` 和按走向排列的 `via[]`，至少两位不同的人物 |
| `catalogue` | `authorOrder[]` 引用人物 ID，供索引排序 |

历史布局把每个传统一次且仅一次映射到一条轨道。两种模式都支持按思想传统筛选，时代筛选仅用于历史模式。

结构全景按共同问题逐人编排。新增人物时，结合已有的问题、作品和争论，在 `overviewTargets` 中为其选择位置。所有人物均从目标位置参与全景避让，随后按星系实际包络计算展开位置。地标的位移权重较低，仍参与两次分离。

每个核心问题至少被一条星云引用，也可以跨带复用。例如 `descartes:theme:doubt-cogito` 同时进入「认识」「存在」「自我」。每个人至少位于一条路径上。路径上的人物须有核心问题被该带引用，带内其余相关人物只参与点亮。

同一条带可有多条路径，共用锚点可形成分叉。构建以全景避让后的位置为准。核心人物、分叉点和路径首尾保留原位，其余中间控制点可向两侧邻居的中点偏移，偏移受局部带宽限制。局部宽度和亮度随本带核心人物的聚集程度变化。多条带经过同一对相邻人物时，按无向端点对识别共用段，让各色弧线在两人之间分开。星云按世界坐标投影，星尘使用远景视差。

`activeNebulae` 存放点亮的星云 ID，空数组显示全部星云。全开态直接加载构建期物理合成的 `nebulaAtlas.panorama` 全景图层，点亮单条或多条星云时用 `screen` 叠加对应 `sprites` 图层。高亮取所选各带 `themeIds` 对应的人物并集，光晕按本带核心人物、其他路径人物、路径外相关人物分别加权。问题节点直接按标签点亮。场景按当前亮度向新选择渐变，标签连点时从上一帧接续，系统开启减少动态效果时直接切换。交汇人物的光晕按各带亮度混色，星云随全景淡出，展开后仍为选中的核心问题标色。

历史模式首次绘制内容后，渲染器在浏览器空闲时低优先级预载图集。缺少绘制通知时从下一帧调度。提前进入结构模式会直接发起或复用请求。仅在星云可见时合成图层，图集晚于视图到达时逐渐显现。

## 从数据到一帧画面

| 模块 | 职责 |
| --- | --- |
| [graph-model.js](../src/engine/graph-model.js) | `createGraph` 建立节点、人物星系、关系和反向索引。生成问题与著作、问题之间、著作与章段三种内部边，预计算跨人物关系的三级端点 |
| [layout.js](../src/engine/layout.js) | 计算星系内相对位置、轨道和包络半径，分离根节点，返回全景及展开坐标 |
| [layout-history.js](../src/engine/layout-history.js) · [layout-structure.js](../src/engine/layout-structure.js) | 历史按时间与传统排布，结构读取人物全景目标位置。两者复用星系内部几何与根节点分离 |
| [state.js](../src/engine/state.js) | 管理筛选、选中、悬停、读本栈、检索和关系高亮 |
| [camera.js](../src/engine/camera.js) · [orbit.js](../src/engine/orbit.js) | 管理视野、安全区、运动插值、语义层级、全层级连续公转与聚焦随动 |
| [scene.js](../src/engine/scene.js) · [edge-geometry.js](../src/engine/edge-geometry.js) | `makeSnapshot` 将空间坐标投影到屏幕，结合当前层级、可见性和路径计算产生一帧场景 |
| [cosmos-webgl.js](../src/ui/cosmos-webgl.js) · [celestial-identity.js](../src/ui/celestial-identity.js) · [canvas-renderer.js](../src/ui/canvas-renderer.js) | 分别负责 WebGL2 深空星海/星云/光学恒星渲染、确定性程序化星系视觉身份与月相天球贴图、以及 2D 精密星仪/连线/动态文字避让与 DOM 命中层 |
| [hud.js](../src/ui/hud.js) · [main.js](../src/main.js) | 前者呈现导航、索引和读本，后者连接事件、相机、布局切换和渲染调度 |

**端点与索引。** `resolveEdgeEndpoints` 对跨人物关系两端分别处理。第 0 层取人物，第 1 层把章段折回所属作品，其余保留，第 2 层取已知的最细节点。缺失端点回到人物。`edgesByNode` 索引各层端点。新增阅读入口时应复用索引，别复制关系记录。

**搜索。** 标题侧匹配标签、别名、简称和外文名，上下文侧匹配作者姓名及别名、外文名、位置、当前记录的关键词和所属书名。查询经过规范化，多个词需全部命中，标题全等优先。快捷搜索每类最多展示十条，图谱索引按类别和人物列出匹配项。当前没有正文全文索引或独立概念实体。

**校验边界。** 校验器检查星系内部节点间距、轨道与包络、两套展开布局的根间距和关系端点。当前展开态要求中心距离至少为两星系半径之和的 `SYSTEM_CLEARANCE` 倍（现为 1.25）。中间帧、实际文字宽度、按钮命中区和读本遮挡还要到浏览器检查。
