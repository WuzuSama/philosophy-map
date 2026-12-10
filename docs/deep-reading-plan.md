# 哲学地图 · 原著与 SEP 深度精读分批计划

本文件为 102 位哲学家内容骨架完成后的**深度精读扩写总规程与进度表**。任何新对话启动下一批次时，先阅读本文件与 [AGENTS.md](../AGENTS.md) 即可无缝接力，无需携带旧对话历史。

---

## 一、协同分工与省流工作流

1. **小步快跑，每批 5 人、新对话独立执行**：每批由干净的新 Hydrogen 对话直接负责 5 位哲学家，**无需刻意再拆分多层子代理**，直接以 `search_web` 核校 SEP 与原著标准页码/版本，既保持上下文轻盈、省去多代理启动开销，又确保前后文风与学术质量高度一致。
2. **主代理统一执笔中文精读正文**：
   - 负责最终写入 `data/people/<id>.json` 与升级 `data/edges.json`，并对本批新增/引用的外部 URL 做 HTTP 连通性核验。
   - 严格保证流畅准确的学术中文：**零翻译腔、零“试分别说明…”作业题腔、不造假占位、区分早晚期转向与合著/讲义/遗稿性质**。
3. **本地 `codex` CLI（用户已授权直接调用，限定工程与质检边界）**：
   - **仅用于**：需要改动引擎/布局/脚本代码，或每批完成后做一次独立的只读 Schema / 引用闭环 / 产物同构 / 空值安全交叉审阅（`codex exec -s read-only --ephemeral`）。
   - **严禁用于**：撰写或润色中文哲学正文、修改视觉配色与排版体系。
4. **后台对话预览验收方式**：后台新建对话未在 Hub 窗口打开时，直接复用本地无头 Edge + CDP 访问 `http://127.0.0.1:8765/index.html`（若端口已有当前仓库服务直接复用，否则临时启空闲端口用完即关），校验控制台 **0 报错**、新增章段与 `readingNote` 渲染及跨人物跳转正常。

---

## 二、单人深度精读达标标准

严格遵守 [scripts/validate.mjs](../scripts/validate.mjs) 的 Schema 校验规则：

1. **人物概览（`summary`）**：约 120–180 字，明确交代其改变了哪个核心问题、体系张力或早晚期演变，以及在思想史上的枢纽地位。
2. **核心问题与内部演进（`themes` & `themeRelations`）**：
   - 对照 SEP 条目核校核心面向（通常 3–5 个），每条 `guide` 约 100–160 字，讲清问题靶子与论证立场。
   - **必须补齐 `themeRelations`**：清晰标出该哲学家内部各问题之间的推导、深化、张力或转向关系。
3. **核心原著与章段细读（`works`、`sections` & `readingNote`）**：
   - 为每位哲学家最核心的 **2–4 部代表作**展开真实原著分卷或章段卫星（其余作品诚实维持 `guided`，严禁任何 `:text` 复读或空壳占位）。
   - 为核心著作补充 `edition`（权威标准版本或译本说明）与可核验的 `source` / `catalog` 链接。
   - 每个 `section` 应达到精读级信息密度：
     - `location`：写清标准页码、卷章或节号（供读者直接翻书复核）。
     - `text`：约 150–260 字，清晰展开问题背景、论证推进步骤与关键概念辨析。
     - `readingNote`（按 Schema 精确格式填写）：
       ```json
       {
         "title": "精读要点标题",
         "summary": "一句话概括核心论点与靶子",
         "location": "与原著对应的精确卷章/页码",
         "closeReading": "分步骤拆解论证结构、关键概念区分、常见误读或与他家对照（约 180–320 字）",
         "sources": [
           { "label": "SEP 或权威原著/注疏文献名", "url": "https://..." }
         ]
       }
       ```
     - `editorialPassage`：编者精读转述一律标 `true`；仅当直接摘录权威公共领域原著文本时标 `false`。
   - 著作级 `readingNote` 亦可酌情填写（概括全书结构、版本与阅读路径）。
4. **跨人物关系升级（`data/edges.json`）**：
   - 将涉及本批人物的历史影响边尽量精确锚定到新增的章段 ID，并补强原始引述/回应出处；
   - 保持“有向历史影响”与“无向 `对读`”的严格分离，不以编者比较冒充历史影响。

---

## 三、分批推进进度表

| 批次 | 主题与目标人物（5 人/批） | 状态 | 备注 |
|---|---|---|---|
| **Batch 1** | 古典轴心：`plato` 柏拉图、`aristotle` 亚里士多德、`epicurus` 伊壁鸠鲁、`epictetus` 爱比克泰德、`augustine` 奥古斯丁 | ✅ 已完成 | 5 人全数升至 `deep`，完成 16 部核心原著共 56 个章段、72 份 `readingNote` 及本批 44 条边（其中 29 条锚定至章段） |
| **Batch 2** | 中世纪与近代核心：`aquinas` 阿奎那、`descartes` 笛卡尔、`spinoza` 斯宾诺莎、`hume` 休谟、`rousseau` 卢梭 | ✅ 已完成 | 5 人全数升至 `deep`，完成 16 部核心原著共 57 个章段、73 份 `readingNote` 及本批 43 条边（其中 34 条锚定至章段） |
| **Batch 3** | 德意志观念论与 19 世纪：`kant` 康德、`hegel` 黑格尔、`marx` 马克思、`nietzsche` 尼采、`mill` 密尔 | ✅ 已完成 | 5 人全数升至 `deep`，完成 18 部核心原著共 58 个章段、76 份 `readingNote` 及本批 42 条边（其中 33 条锚定至章段） |
| **Batch 4** | 20 世纪主干：`husserl` 胡塞尔、`heidegger` 海德格尔、`wittgenstein` 维特根斯坦、`rawls` 罗尔斯、`habermas` 哈贝马斯 | ✅ 已完成 | 5 人全数升至 `deep`，完成 18 部核心原著共 50 个章段、68 份 `readingNote` 及本批 42 条边（其中 31 条锚定至章段） |
| **Batch 5** | 近代与启蒙深化：`hobbes` 霍布斯、`locke` 洛克、`leibniz` 莱布尼茨、`berkeley` 贝克莱、`pascal` 帕斯卡 | ✅ 已完成 | 5 人全数升至 `deep`，完成 15 部核心原著共 53 个章段、69 份 `readingNote` 及本批 41 条边（其中 40 条锚定至章段） |
| **Batch 6** | 19–20 世纪语言、科学、存在与批判：`frege` 弗雷格、`russell` 罗素、`quine` 蒯因、`kuhn` 库恩、`popper` 波普尔 | ✅ 已完成 | 5 人全数升至 `deep`，完成 17 部核心原著共 41 个章段、58 份 `readingNote` 及本批 30 条边（其中 26 条锚定至章段） |
| **Batch 7** | 欧陆现当代与实践哲学：`kierkegaard` 克尔凯郭尔、`sartre` 萨特、`beauvoir` 波伏娃、`arendt` 阿伦特、`merleau-ponty` 梅洛-庞蒂 | ✅ 已完成 | 5 人全数升至 `deep`，完成 17 部核心原著共 44 个章段、66 份 `readingNote` 及本批 26 条边（其中 21 条锚定至章段） |
| **Batch 8** | 当代批判与后结构深化：`adorno` 阿多诺、`gadamer` 伽达默尔、`foucault` 福柯、`deleuze` 德勒兹、`derrida` 德里达 | ✅ 已完成 | 5 人全数升至 `deep`，完成 23 部核心原著共 51 个章段、74 份 `readingNote` 及本批 34 条边（其中 30 条锚定至章段），并完成福柯旧外链核校与替代 |
| **Batch 9** | 后康德观念论与十九世纪转折：`fichte` 费希特、`schelling` 谢林、`schopenhauer` 叔本华、`comte` 孔德、`tocqueville` 托克维尔 | ✅ 已完成 | 5 人全数升至 `deep`，完成 13 部核心原著（+6 辅助）共 37 个章段、55 份 `readingNote` 及 12 条边升级 + 4 条新边，修复 `montesquieu-tocqueville` 失效 SEP 链接 |
| **Batch 10** | 心理学、实用主义与马克思主义：`brentano` 布伦塔诺、`peirce` 皮尔士、`james` 威廉·詹姆斯、`engels` 恩格斯、`lenin` 列宁 | ✅ 已完成 | 5 人全数升至 `deep`，完成 19 部核心原著（+6 辅助，含列宁 4 部主著 12 节）共 52 个章段、77 份 `readingNote` 及 9 条边升级 + 10 条新边 |
| **Batch 11** | 文艺复兴人文与近代开端：`machiavelli` 马基雅维利、`erasmus` 伊拉斯谟、`thomas-more` 托马斯·莫尔、`guicciardini` 圭恰迪尼、`bacon` 培根 | ✅ 已完成 | 5 人全数升至 `deep`，完成 13 部核心原著（+7 辅助）共 38 个章段、58 份 `readingNote` 及 10 条边升级 + 5 条新边，并与 Batch 9 双端合拢 `bacon-comte` 至章段级 |
| **Batch 12** | 近代自然法、心身问题与启蒙：`grotius` 格劳秀斯、`elisabeth` 波希米亚的伊丽莎白、`vico` 维柯、`montesquieu` 孟德斯鸠、`voltaire` 伏尔泰 | ✅ 已完成 | 5 人全数升至 `deep`，完成 12 部核心原著（+7 辅助）共 35 个章段、47 份 `readingNote` 及 11 条边升级 + 12 条新边（48/48 外链 HTTP 200） |
| **Batch 13** | 功利与早期女权 + 拉丁经院上：`bentham` 边沁、`wollstonecraft` 沃斯通克拉夫特、`boethius` 波爱修、`anselm` 安瑟伦、`abelard` 阿伯拉尔 | ✅ 已完成 | 5 人全数升至 `deep`，完成 14 部核心原著（+4 辅助）共 42 个章段、60 份 `readingNote` 及 12 条边升级 + 10 条新边（59/59 外链 HTTP 200，修复 2 处失效链接） |
| **Batch 14** | 经院晚期与伊斯兰哲学上：`scotus` 邓斯·司各脱、`ockham` 奥卡姆的威廉、`farabi` 法拉比、`avicenna` 伊本·西那、`ghazali` 安萨里 | ✅ 已完成 | 5 人全数升至 `deep`，完成 12 部核心原著（+8 辅助）共 38 个章段、58 份 `readingNote` 及 13 条边升级 + 9 条新边（44/44 外链 HTTP 200） |
| **Batch 15** | 伊斯兰—犹太下与晚古罗马：`averroes` 阿威罗伊、`maimonides` 迈蒙尼德、`plotinus` 普罗提诺、`sextus` 塞克斯都·恩披里柯、`cicero` 西塞罗 | ✅ 已完成 | 5 人全数升至 `deep`，完成 11 部核心原著（+7 辅助）共 35 个章段、53 份 `readingNote` 及 17 条边升级 + 8 条新边（59/59 外链 HTTP 200），并与 Batch 12/13/14 完成 7 条跨批边双端章段合拢 |
| **Batch 16** | 罗马斯多葛与雅典智者/苏格拉底：`seneca` 塞涅卡、`marcus-aurelius` 马可·奥勒留、`zeno-citium` 基提翁的芝诺、`socrates` 苏格拉底、`protagoras` 普罗泰戈拉 | ✅ 已完成 | 5 人全数升至 `deep`，完成 8 部核心原著（+3 辅助，含增补塞涅卡《论幸福生活》）共 26 个章段、34 份 `readingNote` 及 8 条边升级 + 14 条新边（48/48 外链 HTTP 200，补全 `seneca-elisabeth`） |
| **Batch 17** | 埃利亚存在论与前苏格拉底上：`parmenides` 巴门尼德、`zeno-elea` 埃利亚的芝诺、`heraclitus` 赫拉克利特、`democritus` 德谟克利特、`pythagoras` 毕达哥拉斯 | ✅ 已完成 | 5 人全数升至 `deep`（严分 DK B 原话残篇与 A 见证），完成 5 部核心残篇聚合共 20 个章段、25 份 `readingNote` 及 11 条边升级 + 13 条新边（40/40 外链 HTTP 200） |
| **Batch 18** | 前苏格拉底自然哲学收官：`thales` 泰勒斯、`anaximander` 阿那克西曼德、`anaxagoras` 阿那克萨戈拉、`empedocles` 恩培多克勒 | ✅ 已完成 | 4 人全数升至 `deep`（严分 DK B 原话与 A 见证），完成 4 部核心残篇聚合共 15 个章段、19 份 `readingNote` 及 3 条边升级 + 7 条新边（24/24 外链 HTTP 200），并与 Batch 16/17 双端合拢全部跨批边（至此 89 / 102 人完成高标准精读） |
| **Batch 19** | 遗漏补齐·西方马克思主义与批判理论：`lukacs` 卢卡奇、`gramsci` 葛兰西、`marcuse` 马尔库塞、`althusser` 阿尔都塞 | ✅ 已完成 | 4 人全数按 Batch 1–18 标准全面重写，完成 11 部核心原著（+9 部辅助）共 31 个章段、51 份 `readingNote`、16 条 `themeRelations` 与 28 个原子级 `keywords`，升级 10 条既有边 + 新增 11 条一手证据边（59/59 外链 HTTP 200），补齐葛兰西 Q 编号/Gerratana 版、卢卡奇 1967 再版序言与阿尔都塞论文集/合著性质脉络（至此 93 / 102 人完成高标准精读） |
| **Batch 20** | 遗漏补齐·精神分析、结构主义与女性主义：`freud` 弗洛伊德、`saussure` 索绪尔、`lacan` 拉康、`levi-strauss` 列维-斯特劳斯、`butler` 巴特勒 | ✅ 已完成 | 5 人全数按 Batch 1–18 标准全面重写，完成 16 部核心原著（+10 部辅助）共 39 个章段、65 份 `readingNote`、19 条 `themeRelations` 与 35 个原子级 `keywords`，升级 13 条既有边（全批 15 条既有边精确锚定至章段并补强页码）+ 新增 20 条一手证据边（43/43 外链 HTTP 200），修复 SEP `structuralism` 404 死链与 `freud` 待刊占位主源，写明索绪尔讲义整理与拉康《文集》/研讨班版次（至此 98 / 102 人完成高标准精读） |
| **Batch 21** | 遗漏补齐·古典/文艺复兴与分析/实用主义：`lucretius` 卢克莱修、`montaigne` 蒙田、`carnap` 卡尔纳普、`dewey` 杜威 | ⏳ 待补齐 | 4 人（原旧骨架已标 `deep` 但仅 1–3 节短文本、0 `readingNote`、0 `themeRelations`，收官即实现真正的 102 / 102 零缺口大满贯） |

---

## 四、每批完成必跑验收

```powershell
node "d:\philosophy map\scripts\build-data.mjs"
node "d:\philosophy map\scripts\validate.mjs"
```

1. 确认 `generated/atlas-bundle.js` 与 `generated/atlas-app.js` 重建成功，且 `validate.mjs` 全量 Schema、引用闭环与双模式展开态 `≥ 1.25×` 无碰撞全部通过。
2. 通过本地 HTTP（`http://127.0.0.1:8765/index.html`）抽检本批人物的星系展开、新增章段卫星、`readingNote` 排版与关联边跳转，确认控制台 **0 报错**。
3. 仓库零临时文件、零备份文件，更新本文件进度表后提交 Git。
