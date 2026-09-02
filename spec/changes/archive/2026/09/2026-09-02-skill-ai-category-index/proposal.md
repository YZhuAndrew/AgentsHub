# Proposal

## Phase And Status

- Phase: implement
- Status: in-progress
- Primary requirement: `FR-SA-001`
- Exit condition: 索引视图可用、AI 分析可全量/增量运行、类别可管理，全部验证通过并 converge。

## Why

技能库已积累 200+ 技能，用户无法快速回答"我有哪些写作类/排版类/生图配图类技能"。现有 `skills.category` 只是商店导入时写入的固定 10 分类枚举（通用/办公/开发/AI/数据/管理/部署/设计/安全/元），从未基于技能内容对已安装技能做分析归类。本次变更为桌面端新增"技能索引"能力：AI 阅读技能内容自动归纳自由类别并生成一句话用途摘要，形成可浏览、可管理的分类索引库。

决策记录（用户未及时应答澄清问题，按推荐项执行，后续可调整）：

- 分类体系：AI 自由归纳中文类别名，多标签（每技能 1–6 个），用户可重命名/合并/手动调整；不改商店用 `SkillCategory` 枚举。
- 分析触发：手动按钮（首次全量 / 之后增量只分析内容变更的技能）。
- AI 配置：复用安全扫描先例，renderer 选默认文本模型经 IPC 传入，不新增设置项场景路由。

## Scope

- In scope:
  - `skills` 表新增 `ai_categories` / `ai_analysis_summary` / `ai_analyzed_at` / `ai_analysis_content_hash` 4 列（schema + 幂等迁移）
  - 主进程批量分析服务（批处理、归一化、内容哈希增量、取消、进度）
  - 新 IPC 通道 + preload 方法 + shared 类型
  - Skills 模块新增"技能索引"子视图（统计、类别分组、未分析组、进度条、类别重命名/合并、单技能类别编辑）
- Out of scope:
  - 商店 `SkillCategory` 枚举及商店过滤行为
  - 嵌入向量/语义检索、定期自动分析、新装技能自动分析
  - CLI / Web / Worker 端同步
  - 把 AI 类别写回 SKILL.md frontmatter 或 canonical 文件

## Risks

- AI 调用成本：全量 200 技能约 20 请求、输入约 40 万 token；通过 content 截断（~2000 字/技能）与增量分析控制。
- AI 返回不合法 JSON / 越权字段：归一化层剥离与丢弃，单批失败不中断整体。
- 类别名泛滥（近义重复）：AI 提示词约束中文短标签 + 归一化（trim/长度/数量上限）；用户可重命名/合并收敛。
- `updated_at` 会被无条件刷新（已知坑），增量判据不能依赖时间戳比较，必须用内容哈希。

## Rollback Thinking

- 新列均为 nullable 附加列，旧代码忽略之；回滚代码后数据保留、无迁移回退需求。
- 分析结果为派生数据，可随时清空重析；不进 SKILL.md、不影响 canonical 文件同步。
- 索引视图独立于现有"我的 Skills"视图，不影响既有列表/过滤/商店行为。

## Related Records

- Issue: N/A（用户直接需求）
- ADR: 无需（复用既有 JSON 列与安全扫描模式）
- Stable workflow/knowledge docs: `spec/knowledge/behavior/`（converge 时增补技能索引行为）
