# 阶段 1 提示词：模块化数据拆解、统一 Schema 与不变量校验流水线

> **使用方式**：在 Codex 中新建一个对话（工作目录为 `d:\philosophy map`），把下方 `---` 之间的全部内容原样复制发送。

---

请先通读根目录 `AGENTS.md` 与 `docs/rebuild-architecture.md`，严格遵守其中所有硬红线。

你的本次任务是**仅完成阶段 1（数据源码模块化、Schema 统一、清理假占位节点与重复作品、建立构建与不变量校验流水线）**，严禁提前修改布局数学或视觉 CSS 风格。

### 必达目标

1. **建立模块化源码目录 `data/`**：
   - 编写并执行一次性迁移逻辑，从现有的 `work-catalogue.js`、`traditions.js`、`atlas-layout.js`、`structure-layout.js` 无损抽取并规范化生成：
     - `data/people/<id>.json`（88 位哲学家，每人一份格式化 JSON，2 空格缩进，UTF-8 无 BOM）；
     - `data/edges.json`（全部历史关系，迁移为 `docs/rebuild-architecture.md` 2.2 节定义的新 Schema，并自动将已明确指明 `reference.work` 且能唯一匹配目标作者作品的关系填充 `toNode`）；
     - `data/traditions.json`（全部思想传统及成员的 `role` 与 `primary` 标记）；
     - `data/layouts.json`（历史模式各时代传统轨道顺序、结构模式九大问题领域与传统唯一映射、地标人物列表）。
   - 迁移验证无损后，**删除一次性迁移脚本**，禁止在仓库里留临时脚本或 `.bak` 文件。

2. **数据清洗与统一 Schema（禁止偷懒！）**：
   - **统一福柯与其余 87 人的结构**：全部使用 `themes`、`themeRelations`、`works`、`sections`（不再保留 `mapTopics`/`mapGuide`/`relatedWorkIds` 分裂结构）；将旧主题原本指向的 `workIds` 与 `relatedWorkIds` 合并去重为多对多 `theme.workIds`，确保迁移后不存在 `workIds` 为空的无效光杆主题。
   - **彻底清除全部 `:text` 自动生成的占位假章段**（约 274 个“文本与阅读入口 / 作品目录与版本”节点）。如果旧占位节点里包含作品本身未保存的唯一文字信息，合并回对应 `work.description` 或 `work.readingNote`，确保零有效信息丢失；没有真实分卷或章段细读的作品，`sections` 必须为空数组 `[]`。
   - **规范 `readingNote`**：全部从旧版 5 元组数组转为具名对象 `{ title, summary, location, closeReading, sources }`。
   - **诚实标注 `maturity`**：
     - 作品层：`sections.length > 0` 标为 `"deep"`，有较完整 `description` 或 `readingNote` 标为 `"guided"`，其余标为 `"catalog"`；
     - 人物层：具备完整 `summary`、全主题 `guide` 且含 `deep` 作品者（如福柯）标为 `"deep"`，有至少 1 部 `deep` 作品者标为 `"guided"`，其余标为 `"catalog"`。
   - **修复已知脏数据**：
     - 合并贝克莱的重复作品（`《海拉斯和斐洛诺斯的三篇对话》` 与 `《海拉斯与斐洛诺斯的三篇对话》` 合并为一条，旧标题收入 `aliases`）；
     - 清理 5 个因旧投影兜底产生的名为 `作品目录` 的临时主题（将其作品归入该作者合理主题，若确实无合适主题则清晰命名并确保不重复）。

3. **建立构建与不变量校验脚本**：
   - `scripts/build-data.mjs`：读取 `data/`，编译输出 `generated/atlas-bundle.js`（同时导出干净的 `window.philosophyAtlasData` 供阶段 2 新引擎使用，并暂时提供只读兼容视图维持当前网页不崩，待阶段 2 移除兼容层）。
   - `scripts/validate.mjs`：检验所有**结构不变量**——
     - 所有 `data/people/*.json`、`edges.json`、`traditions.json`、`layouts.json` Schema 字段类型与必填项合法；
     - 所有引用 ID 闭环（`theme.workIds`、`themeRelations`、`edges.fromPerson/toPerson/fromNode/toNode`、`traditions.members`、`layouts` 传统覆盖）；
     - 同一作者下无重复或仅“和/与”差异的近似重名作品；
     - 每位人物有且仅有一个 `primary: true` 思想传统；
     - **零占位章段校验**：断言不存在 `id` 以 `:text` 结尾或 `name` 为“文本与阅读入口”“作品目录与版本”的假章段；
     - **严禁**写死 88、104、46 等具体业务数量常量，**严禁**读取项目根目录以外的离线归档路径。
   - 删除过时的 `scripts/project-work-catalogue.mjs` 和旧版硬编码脚本 `scripts/check-work-catalogue.mjs`；更新 `index.html` 加载 `generated/atlas-bundle.js` 并删除过时的手写大单文件 `work-catalogue.js`（前提是所有原始信息已完整迁入 `data/` 且通过校验）。

### 硬约束

- **禁止修改任何 CSS 文件或新增样式文件**。
- **先输出 3 行计划清单**（① 修改/新增文件、② 删除的过时文件、③ 验收命令），然后执行。
- 完成后运行 `node scripts/build-data.mjs` 与 `node scripts/validate.mjs`，并在本地 `http://127.0.0.1:8765/index.html` 验证页面可正常加载、历史与结构模式可切换、控制台 0 报错。
- 最后用清晰的 commit message 提交本次阶段 1 的全部更改（不要执行 `git push`）。

---
