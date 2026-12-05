# 哲学地图 · Philosophy Map

用中文浏览西方思想史。历史模式按时代组织人物，结构模式按哲学领域和思想传统组织人物，两种模式使用同一份作品目录。

## 浏览

可直接双击项目目录中的 `index.html` 离线浏览，或打开 [本地网页](http://127.0.0.1:8765/index.html)。从全景点人物，再从人物侧栏的作品目录进入作品，也可先选主题。有原著分卷或章段细读的作品可继续展开。阅读说明和版本入口可在作品面板中查看。核心问题和著作在同一缩放层级共存。历史关系面板提供两端的定位和出处。

搜索和图谱索引提供人物、主题、作品和分卷章段。节点面板以哲学内容为主体，不自动附加 SEP 或原文链接。

## 本地验收

在 `data/` 中编辑人物、历史关系、思想传统和布局配置，在 `src/` 中模块化维护引擎与界面源码。运行 `node scripts/build-data.mjs` 编译生成 `generated/atlas-bundle.js` 与 `generated/atlas-app.js`，并用 `node scripts/validate.mjs` 检查 Schema、引用和两种布局的展开态几何间距。

从项目根目录运行 `python -m http.server 8765 --bind 127.0.0.1`。若已有服务，先确认它返回当前项目的页面。另见 [重建架构与数据契约](docs/rebuild-architecture.md) 和 [迁移前的作品基线](docs/work-catalogue-baseline.md)。
