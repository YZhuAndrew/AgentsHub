# ISS-20261130-001: 内容型技能容器被写入权威树导致启动死锁

## 症状

2026-11-30 在 dev 启动时出现"可恢复数据"对话框，点击恢复报
"Canonical file authority does not require recovery"，无法关闭（10-12 恢复
死锁家族复发形态）。启动日志：

```json
{"event":"startup:canonical_storage_authority","status":"recovery-required",
 "reason":"invalid-canonical-storage","error":"resource bundle manifest is missing"}
```

## 根因

`data/skills/z-video-downloader/`（名字式裸目录，仅含 SKILL.md，无
manifest.json，mtime 2026-11-08 17:53）由**已安装的 0.8.5 正式应用**写入：
内容型（content-url/plain-container）技能的托管容器回退路径落在了权威树内
而不是 `cache/skill-containers/`。对照：同期的 yzhu-writer-gzh 走了 cache
回退，本例却落在 `data/skills/<name>`。

权威校验把 `data/skills/` 下每个子目录当 bundle 全量校验，缺 manifest 即
整个影子读取失败 → `recovery-required`；恢复流程又因文件权威拒绝执行，
形成死锁。安装版下次启动同样会触发；OS 元数据白名单（M0 已提交）只容忍
`.DS_Store` 类文件，不覆盖缺 manifest 的目录。

## 影响评估

数据无损：数据库行 `69f8ccb0` 的 `local_repo_path` 指向正常的 cache 工作区；
UUID bundle（69f8ccb0…）完整且 manifest 齐全，其 `files/SKILL.md` 与裸目录
内容逐字节一致（bundle 另含 evals/tests/README/scripts 四项，更完整）。
裸目录为冗余的部分副本，零独有数据。

## 处置

- 2026-11-30 将裸目录隔离到数据根之外：
  `~/prompthub-quarantine-20261130/z-video-downloader/`（保留观察，可删）。
- 隔离后只读探针验证 `readCanonicalStorageShadow` 通过：
  skills 294、rules 21，无错误。

## 后续

1. 定位并修复安装版内容型技能容器的落盘路径（`getPreferredLocalRepoPathForSkill`
   回退链在 canonical 模式下不应解析到 `data/skills/<name>`）。
2. 恢复对话框体验：权威校验失败但恢复流程明确不适用时，应提供"跳过并进入
   应用"出口，而不是死锁页（与 2026-10-12 恢复死锁同族）。
3. `childBundlePaths` 对"缺 manifest 的子目录"可考虑降级为有界诊断 +
   跳过，而非整个域失败；须与 fail-closed 语义权衡后定案。
