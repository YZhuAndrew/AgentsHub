# Implementation: skill-index-management-page

## Shipped

- 主从管理布局（`apps/desktop/src/renderer/components/skill/SkillIndexView.tsx` 重构）：
  - header 保留标题/增量与全量分析/取消、搜索、状态筛选、排序、统计 chip、模型 chip、进度条与失败提示；新增分析覆盖率进度条（`CoverageBar`）。
  - 主体 flex：左侧 `SkillIndexCategoryNav`（全部技能 / 各类别计数行 / 未分析行；类别行内 hover 操作：重析此类别、重命名合并（复用现有弹窗）、删除类别；底部 Top 6 类别分布条形图，纯宽度百分比实现）；右侧内容区为当前范围技能卡片网格（`xl:grid-cols-2 2xl:grid-cols-3`），默认选中「全部技能」。
  - 删除类别与重析类别共用 `CategoryActionConfirmModal` 确认（展示影响技能数；删除明示技能本体不受影响，重析明示消耗分析模型用量）；删除当前选中类别后导航回落「全部技能」。
- 批量管理：
  - `services/skill-category-batch.ts`（纯函数）：`applyCategoryTransformToSkills` 逐技能循环现有 `setSkillAnalysis`，独立成败、失败计数不中断；`addCategoryToCategories` 幂等（已含目标类别则原数组返回，不产生多余写入）；`removeCategoryFromCategories`。
  - `useSkillIndexManagement.ts` hook：批量加/移类别（toast 汇总 `已更新 {{count}} 个技能（，{{failed}} 个失败）`）、删除类别、定向重析 `startCategoryAnalysis({ skillIds, incremental: false, aiConfig })`；`batchBusy` 忙态。
  - `SkillIndexBatchBar.tsx`：选中 >0 出现；添加到类别（Input + datalist 既有类别提示，可新建）、从类别移除（Select 既有类别）、重新分析所选（确认弹窗）、全选（限当前网格可见集合）、清除选择。
  - `SkillIndexCard`：新增选择复选框与单卡「重新分析」按钮；选中态高亮。
- 运行中互斥：分析任务运行时禁用 nav 重析、批量重析、单卡重析（进度条/取消入口沿用现有实现）。
- i18n：`skill.analysis.*` 新增 25 键 × 7 locales，插在 `analysis.title` 后。

## 追加：左栏宽度可调（用户反馈标签栏窄）

- 复用 #119 的 `ColumnResizer`（拖拽/双击重置/键盘方向键），不做新轮子。
- `ui.store` 增 `skillIndexNavWidth`（默认 224 = 原 w-56，min 200 / max 480），走既有 `partialize`/`merge` clamp 持久化通道，`resetColumnWidths` 一并重置。
- `SkillIndexView` 左栏外包一层宽度容器：CSS 变量 `--skill-index-nav-width` + Tailwind 任意值 `w-[var(...)]`（与 `PromptWorkspaceCardRoute` 的 prompt-list-pane 同一模式），`ColumnResizer` 绝对定位在右缘；`SkillIndexCategoryNav` 根改为 `h-full w-full` 由容器控宽。
- 测试：拖拽加宽 224→324 且写入 `ui-storage` 持久化、双击重置默认值（组件用例 25 个全绿）。

### 追加修复：把手拖不动（用户实测反馈）

- 现象：装机后把手在无障碍树里存在（value 224）但真实拖拽无效，且交互一次后从 AX 树消失。
- 根因：把 `absolute inset-y-0 -right-1 z-10` 直接注入 `ColumnResizer` 根元素的 className，与其自带的 `relative` 类冲突——Tailwind 位置工具类按字母序出样式，`.relative` 在 `.absolute` 之后获胜 → 把手变为文档流内 relative 元素：`inset-y-0` 对 relative 只产生偏移不产生高度 → 实际渲染 8px×0px，不可见不可命中。
- jsdom 测试未拦截：事件直接派发到节点，无布局参与。
- 修复：照 `SidebarOverlays` / `PromptWorkspaceCardRoute` 的既有模式，把 ColumnResizer 包进外层 `absolute inset-y-0 -right-1 z-10 flex` 容器（组件自身的 relative 不再参与定位竞争）；组件测试加守卫断言（把手父元素 className 必须含 absolute+flex）。
- 验证：重建装机后用户实际拖拽生效（宽度 224→287，跨快照稳定）。

### 追加修复：标签显示不全（用户实测反馈）

- 根因：NavRow 行内三个操作按钮（重析/重命名/删除）用 `opacity-0` 隐藏——透明但占布局，每行固定预留 ~80px，标签可用宽度被长期挤占。
- 修复：操作按钮改为脱文档流悬浮层 `absolute inset-y-0 right-0 hidden group-hover/navrow:flex focus-within:flex`，配 `bg-gradient-to-l from-background via-background/95 to-transparent` 渐变底避免压住文字；标签用满整行宽度，键盘 focus-within 也能唤出。守卫断言 actions 层含 absolute+hidden。
- 验证：组件 25 用例全绿、全套 6021 通过、lint/typecheck 干净；真机截图确认四字类名完整显示、两层树与持久化宽度正常。

### 追加：树折叠交互（用户反馈）

- 「全部收起 / 全部展开」按钮：左栏顶部右侧一对图标按钮（ChevronsDownUp / ChevronsUpDown），仅当存在含子类的大类时渲染；一键折叠/展开全部子树。
- 点大类文字 = 切换子树折叠 + 选中该大类作用域（一次点击完成两件事，不必再点小箭头；箭头保留为纯视觉指示与无障碍切换点，aria-expanded 移至文字按钮）。平铺大类与小类行点击仍为纯选中（无子树可折叠）。
- 测试：26 用例全绿（含点文字切换折叠、批量收起/展开、既有作用域用例适配），lint/typecheck 干净。

## 未改动

- IPC 通道、共享类型、DB 字段零改动（复用 `skill:setSkillAnalysis` 与 `skill:analyzeCategories` 的 `skillIds` 参数）。
- 分析任务本身（模型路由、进度事件、增量逻辑）、详情页索引分析 Tab、`SkillCategoryEditModal` 均保持现状。

## 交互迁移说明

折叠类别列表 → 常驻左栏；「未分析分组」→ 左栏「未分析」项；`tests/unit/components/SkillIndexView.test.tsx` 已按新交互模型更新，既有行为断言（统计、搜索、状态筛选、排序、全量/增量分析、模型路由 chip、类别编辑、重命名合并）全部保留，并新增导航作用域、删除类别、批量加/移、批量/单卡重析、运行中禁用、全选作用域用例。

## Verification

- 单测（先写后实现）：`tests/unit/services/skill-category-batch.test.ts` 10 例（幂等/失败计数/未知技能/空集合）；`tests/unit/components/SkillIndexView.test.tsx` 18 例。
- 全量验证：desktop 全套 `pnpm test -- --run`、`pnpm lint`（0 警告）、`pnpm typecheck`、`spec:index:check`，结果见提交说明。

## Follow-ups

- 批量写入为逐技能 IPC 循环，数百条规模体验良好；若未来需要千级批量，可考虑契约层批量通道（需走 IPC checklist + change）。
- 「清除分析数据」一键重置未做（`setSkillAnalysis` 会标记 analyzed_at，语义易混淆），由「批量移出类别」覆盖主要场景。
