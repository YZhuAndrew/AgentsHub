<div align="center">
  <img src="../assets/readme/hero.png" width="100%" alt="AgentsHub — 本機優先的 Prompt、Skill 與 AI 程式設計資產工作台" />

# AgentsHub

本機優先的 Prompt、Skill 與 AI 程式設計資產工作台。

  <br/>

[![GitHub Stars](https://img.shields.io/github/stars/YZhuAndrew/AgentsHub?style=for-the-badge&logo=github&color=yellow)](https://github.com/YZhuAndrew/AgentsHub/stargazers)
[![Downloads](https://img.shields.io/github/downloads/YZhuAndrew/AgentsHub/total?style=for-the-badge&logo=github&color=blue)](https://github.com/YZhuAndrew/AgentsHub/releases)
[![Version](https://img.shields.io/badge/release-v0.8.5_stable-22C55E?style=for-the-badge)](https://github.com/YZhuAndrew/AgentsHub/releases/latest)
[![License](https://img.shields.io/badge/license-AGPL--3.0-blue?style=for-the-badge)](../LICENSE)

  <br/>

![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Electron](https://img.shields.io/badge/Electron-47848F?style=flat-square&logo=electron&logoColor=white)
![React](https://img.shields.io/badge/React-61DAFB?style=flat-square&logo=react&logoColor=black)
![TailwindCSS](https://img.shields.io/badge/Tailwind-38B2AC?style=flat-square&logo=tailwind-css&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?style=flat-square&logo=sqlite&logoColor=white)

  <br/>

![macOS](https://img.shields.io/badge/macOS-000000?style=flat-square&logo=apple&logoColor=white)
![Windows](https://img.shields.io/badge/Windows-0078D6?style=flat-square&logo=windows&logoColor=white)
![Linux](https://img.shields.io/badge/Linux-FCC624?style=flat-square&logo=linux&logoColor=black)

  <br/>

[简体中文](../README.md) · [繁體中文](./README.zh-TW.md) · [English](./README.en.md) · [日本語](./README.ja.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Français](./README.fr.md)

  <br/>

  <a href="https://github.com/YZhuAndrew/AgentsHub/releases/latest">
    <img src="https://img.shields.io/badge/📥_下載桌面版-Releases-blue?style=for-the-badge&logo=github" alt="Download"/>
  </a>
</div>

<br/>

AgentsHub 把你的 Prompt、SKILL.md 和專案級 AI 編程資產放進一個本機工作區。它能把同一份 Skill 一鍵安裝到 Claude Code、Cursor、Codex、Windsurf、Antigravity 等十幾個工具，給 Prompt 提供版本管理與多模型測試，透過 WebDAV 同步到其他裝置，並把完整快照備份到自部署 Web。

資料預設存在你自己的電腦上。

---

## 目錄

- [桌面版下載](#install)
- [螢幕截圖](#screenshots)
- [核心能力](#features)
- [快速上手](#quick-start)
- [自部署網頁版](#self-hosted-web)
- [命令列 CLI](#cli)
- [更新日誌](#changelog)
- [路線圖](#roadmap)
- [從原始碼執行](#dev)
- [儲存庫結構](#project-structure)
- [貢獻與文件](#contributing)
- [授權 / 回饋 / 致謝](#meta)

---

| 模型服务合作伙伴                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| :--------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **AgentsHub × infistar.cc 无限星河｜全模型 API · 高效管理与测试 AI 资产**<br><br>[![Infistar.cc 一站式全球大模型 API 服务平台](./imgs/sponsors/infistar-banner.png)](https://infistar.cc/register?aff=RX9CVLVQ&ref_source=link)<br><br>感谢 Infistar.ai 无限星河 赞助并为 AgentsHub 提供模型服务支持！<br><br>⚡ 稳定支持多模型测试：提供企业级高并发通道与多节点冗余，价格低至官方渠道 1 折，满足 Prompt 测试、AI生成、翻译润色及多模型并行对比等场景。<br><br>🧠 一个 API Key 接入主流模型：全面支持 ChatGPT、Claude、Gemini、Kimi、GLM、DeepSeek 等模型，兼容 OpenAI 标准接口，可在 AgentsHub 中快速完成Provider与模型配置。<br><br>🛠️ 赋能Prompt与Skill工作流：适用于Prompt优化、Skill生成、图片Prompt反推及不同模型效果对比，帮助用户更高效地管理和复用AI编程资产。<br><br>🎁 AgentsHub用户专属福利：通过 [专属推广链接](https://infistar.cc/register?aff=RX9CVLVQ&ref_source=link) 注册并完成首次调用，即可领取 [5美元等值测试额度 / 首充专属优惠]！ |

---

<div id="install"></div>

## 📥 桌面版下載

桌面版建構發布在 GitHub Releases，支援 macOS / Windows / Linux。

| 平台 | 安裝包 |
| ---- | ------ |
| macOS（Apple Silicon） | [arm64 DMG](https://github.com/YZhuAndrew/AgentsHub/releases/latest) |
| macOS（Apple Silicon） | [zip 可攜版](https://github.com/YZhuAndrew/AgentsHub/releases/latest) |
| Windows（x64） | [x64 Setup](https://github.com/YZhuAndrew/AgentsHub/releases/latest) |
| Linux | 前往 [Releases 頁](https://github.com/YZhuAndrew/AgentsHub/releases) 查看 |

> **macOS 選哪個？** 僅提供 Apple Silicon（M1/M2/M3/M4）`arm64` 建構。

### macOS 安全驗證

AgentsHub 是社群維護的 fork 建置，未配置 Apple Developer 簽章。請從 GitHub Release 下載；首次啟動時 macOS Gatekeeper 可能攔截。

如果系統提示「已損壞」或「無法驗證開發者」，可以在終端機執行：

```bash
sudo xattr -rd com.apple.quarantine /Applications/AgentsHub.app
```

接著重新打開應用。如果應用安裝在其他位置，把路徑替換成實際安裝路徑。

<div align="center">
  <img src="./imgs/install.png" width="60%" alt="macOS 安裝提示"/>
</div>

### 預覽通道

如果你想體驗下一版的開發預覽版，可以在「設定 → 關於」打開「預覽版通道」開關，應用會從 GitHub Prereleases 拉取建置。一旦關掉這個開關，更新會回到穩定版，並且不會從較新的預覽版自動降級到較舊的穩定版。

<div id="screenshots"></div>

## 螢幕截圖

> 以下截圖涵蓋桌面端主要工作區：Prompt、Skill、MCP、Plugin 與 Rules。

<div align="center">
  <p><strong>主介面（雙欄首頁）</strong></p>
  <img src="./imgs/1-index.png" width="80%" alt="主介面"/>
  <br/><br/>
  <p><strong>Skill 商店</strong></p>
  <img src="./imgs/10-skill-store.png" width="80%" alt="Skill 商店"/>
  <br/><br/>
  <p><strong>Skill 詳情與一鍵安裝到平台</strong></p>
  <img src="./imgs/11-skill-platform-install.png" width="80%" alt="Skill 平台安裝"/>
  <br/><br/>
  <p><strong>MCP 工作區</strong></p>
  <img src="./imgs/18-mcp-workspace.png" width="80%" alt="MCP 工作區"/>
  <br/><br/>
  <p><strong>Plugin 工作區</strong></p>
  <img src="./imgs/19-plugin-workspace.png" width="80%" alt="Plugin 工作區"/>
  <br/><br/>
  <p><strong>Rules 工作區</strong></p>
  <img src="./imgs/13-rules-workspace.png" width="80%" alt="Rules 工作區"/>
  <br/><br/>
  <p><strong>專案級 Skill 工作區</strong></p>
  <img src="./imgs/14-skill-projects.png" width="80%" alt="專案級 Skill 工作區"/>
  <br/><br/>
  <p><strong>Quick Add 多入口（手動 / 分析 / AI 生成）</strong></p>
  <img src="./imgs/15-quick-add-ai.png" width="80%" alt="Quick Add"/>
  <br/><br/>
  <p><strong>外觀與動畫偏好</strong></p>
  <img src="./imgs/17-appearance-motion.png" width="80%" alt="外觀設定"/>
</div>

<div id="features"></div>

## 核心能力

### 📝 Prompt 管理

- 資料夾、標籤、收藏三層組織，可拖曳排序，CRUD 全覆蓋
- 範本變數 `{{variable}}`，複製 / 測試 / 分發時跳出表單填值
- 全文搜尋（FTS5），Markdown 渲染與程式碼高亮，附件 / 多媒體預覽
- 桌面卡片支援雙擊進入 inline 編輯使用者 Prompt 和 System Prompt

### 🧩 Skill 商店與一鍵分發

- **技能商店**：內建 20+ 精選技能（來自 Anthropic、OpenAI 等），可疊加自訂商店來源（GitHub / skills.sh / 本機目錄）
- **一鍵安裝到平台**：Claude Code、Cursor、Windsurf、Codex、Antigravity、Kiro、Kilo Code、Qoder、QoderWork、CodeBuddy、Trae、OpenCode 等 15+ 平台；Gemini 僅保留企業與付費 API 相容目標
- **本機掃描**：自動發現本機已有的 SKILL.md，預覽選擇後匯入，不必在多個工具目錄間複製貼上
- **Symlink / Copy 雙模式**：選 symlink 共享編輯，選 copy 各平台保留獨立副本
- **平台目標目錄可覆寫**：為每個平台單獨設定 Skills 目錄，掃描和分發保持一致
- **AI 翻譯與潤色**：以完整 SKILL.md 為單位產生 sidecar 譯文，支援沉浸式對照和全文翻譯
- **安全策略**：安裝/更新前的內容與 AI 掃描可依全域、來源管道和指定商店精細開關；關閉掃描仍會強制執行路徑、壓縮檔、符號連結、大小、必要檔案與指紋驗證
- **GitHub Token**：商店與儲存庫匯入支援驗證，減少匿名限流失敗
- **標籤篩選**：依標籤快速篩選已安裝與商店技能

### 📐 Rules（AI 編程規則）

- 集中管理 `.cursor/rules`、`.claude/CLAUDE.md`、AGENTS.md 等規則檔案
- 支援手動新增專案級 Rules，依目錄分組瀏覽
- 與 ZIP 匯出、WebDAV、自託管備份還原、Web 匯入匯出全鏈路打通

### 🤖 專案與 Agent 資產工作區

- 掃描專案中的 `.claude/skills`、`.agents/skills`、`skills`、`.gemini` 等常見目錄
- 為單個專案建立獨立 Skill 工作區，不污染全域庫
- 個人庫、本機儲存庫、專案資產同一介面切換，不必在多個工具目錄之間切來切去
- 全域 Prompt 標籤管理：集中搜尋、重新命名、合併、刪除標籤，資料庫與工作區檔案一併同步

### 🧪 AI 測試與生成

- 內建 AI 測試，主流國內外服務商都能設定（OpenAI、Anthropic、Gemini、Azure、自訂 endpoint 等）
- 同一 Prompt 多模型並行對比，文字和圖像模型都支援
- AI 產生技能、AI 潤色技能、Quick Add AI 直接產生結構化 Prompt 草稿
- 統一的端點管理與連線測試，錯誤訊息精確到 504 / 逾時 / 未設定

### 🕒 版本控制與歷史

- 每次儲存 Prompt 自動寫入歷史版本，支援版本對比、差異高亮、一鍵回滾
- Skill 同樣維護版本歷史，可建立命名版本、查看差異、依版本回滾
- Rules 歷史快照可預覽、還原到草稿
- 商店 Skill 安裝時記錄內容雜湊，遠端 SKILL.md 變更可偵測，本機修改有衝突保護

### 💾 資料、同步與備份

- 本機優先：所有資料預設存在你自己的電腦上
- 全量備份 / 還原使用 `.phub.gz` 壓縮格式
- WebDAV 同步（堅果雲、Nextcloud 等）
- WebDAV / S3 線上同步只使用一個已選取來源，避免多來源衝突寫入
- 自部署 AgentsHub Web 獨立保存不可變快照；啟動與定時任務只上傳，絕不會自動拉取或覆蓋本機資料
- 桌面版與 Web 版必須完全同版本才會備份；還原由使用者明確觸發，並先建立本機安全快照

### 🔐 隱私與安全

- 主密碼保護應用入口，AES-256-GCM 加密
- 私密資料夾內容加密儲存（Beta）
- 跨平台離線執行：macOS / Windows / Linux
- 7 種介面語言：簡體中文、繁體中文、English、日本語、Deutsch、Español、Français

<div id="quick-start"></div>

## 快速上手

1. **新建第一個 Prompt。** 點「+ 新建」，填標題、描述、System Prompt 和 User Prompt。`{{變數名稱}}` 會變成一個變數，複製或測試時會跳出表單讓你填。

2. **把 Skills 納入工作區。** 開啟「Skills」頁籤，從商店選幾個，或點「掃描本機」讓 AgentsHub 自動找你電腦上已有的 SKILL.md。

3. **一鍵安裝到 AI 工具。** 在 Skill 詳情頁選擇目標平台。AgentsHub 會依平台規範把 SKILL.md 安裝到對應目錄。可以選 symlink（同步編輯）或獨立副本。

4. **設定同步或備份（可選）。**「設定 → 資料」裡設定 WebDAV / S3 線上同步，或自部署一份 AgentsHub Web 保存獨立還原快照。

<div id="self-hosted-web"></div>

## 自部署網頁版

AgentsHub Web 是一個輕量的瀏覽器版工作區，你可以用 Docker 把它跑在 NAS、VPS 或區網裡。它**不是**官方雲端服務，主要用途是：

- 在瀏覽器裡存取自己的 AgentsHub 資料
- 給桌面版保存不改動線上工作區的不可變還原快照
- 不想讓資料離開本機區網

```bash
cd apps/web
cp .env.example .env
docker compose up -d --build
```

`.env` 裡有幾個必須改的：

- `JWT_SECRET`：≥ 32 位隨機字元
- `ALLOW_REGISTRATION=false`：建議保持關閉，第一個使用者初始化完之後就不要再開公開註冊
- `DATA_ROOT`：資料根目錄，會在下面建立 `data/`、`config/`、`logs/`、`backups/`

預設在 `http://localhost:3871`。第一次打開會跳到 `/setup`，你建立的第一個使用者就是管理員。

桌面版接入這份 Web：「設定 → 資料 → Self-Hosted AgentsHub」，填 URL、使用者名稱、密碼。可以驗證版本與備份能力、建立遠端快照、明確還原最近快照，以及啟用只上傳的啟動 / 定時自動備份。自動任務不會拉取、合併或覆蓋本機資料。

更詳細的部署、升級、備份、GHCR 映像檔、開發說明在 [`web-self-hosted.md`](./web-self-hosted.md)。

<div id="cli"></div>

## 命令列 CLI

CLI 適合腳本化管理、批次匯入匯出、自動化掃描。目前桌面版**不會**自動安裝 `prompthub` 命令，需要你從儲存庫自己打包再安裝：

```bash
pnpm pack:cli
pnpm add -g ./apps/cli/prompthub-cli-*.tgz
prompthub --help
```

也可以不安裝直接執行：

```bash
pnpm --filter @prompthub/cli dev -- prompt list
pnpm --filter @prompthub/cli dev -- skill scan
```

支援的資源命令一覽（每個命令都有 `--help`）：

```text
prompt    list / get / create / update / delete / duplicate / search
          versions / create-version / delete-version / diff / rollback
          use / copy
          list-tags / rename-tag / delete-tag

folder    list / get / create / update / delete / reorder

agent     list / get / enable / disable
          add / update / configure / reset / delete
          config list|read（唯讀檢查並遮蔽敏感值）
          identity get|set

rules     list / scan / read / save / rewrite
          versions / version-read / version-restore / version-delete
          add-project / remove-project
          export / import

skill     list / get / import（相容別名：install）/ delete / remove
          versions / create-version / rollback / delete-version
          export / scan / scan-safety / sync-from-repo
          platforms / platform-status / distribute / undistribute
          （相容別名：install-md / uninstall-md）
          repo-files / repo-read / repo-write / repo-delete / repo-mkdir / repo-rename

ai        providers / provider-add / provider-delete
          models / model-add / model-delete
          routes / route-set / route-clear

workspace export / import

doctor    database-lock [--recover]
```

Skill 匯入、版本快照與分發會統一套用內建忽略規則和根目錄 `.prompthubignore`，並在寫入前阻止疑似私鑰、存取權杖與密碼。成功輸出預設為有界摘要；只有明確使用 `--full` 才會回傳 Skill 正文與完整檔案快照。

常用全域參數：

- `--output json|table` — 輸出格式
- `--summary` — 回傳有界摘要（預設）
- `--full` — 回傳完整資源內容
- `--quiet` — 成功時不輸出 stdout，錯誤仍輸出 stderr
- `--data-dir <path>` — 顯式指定 AgentsHub 的 `userData` 目錄
- `--app-data-dir <path>` — 顯式指定應用資料根目錄
- `--version|-v` — 印出 CLI 版本

<div id="changelog"></div>

## 更新日誌

完整版本說明：**[CHANGELOG.md](../CHANGELOG.md)**

### v0.8.5（2026-09-02、正式版）

- 技能 AI 索引：一鍵分析全庫技能產生類別與用途摘要，新增索引視圖（搜尋/篩選/排序）與詳情頁分析標籤頁
- 技能工作流：把多個技能串成可複用流程，可複製劇本或匯出 `.md`
- Cherry Studio 分發修復：自動回退相容 WAL 主庫並優先寫入新註冊表，分發改為拷貝安裝

### v0.8.4（2026-08-24，正式版）

- 緊急修復新建/編輯 Prompt 靜默失敗：應用清理流程寫入回收目錄（`data/.trash/`）的遊離檔案不再毒化規範圖庫存校驗——此前會導致所有 Prompt 變更整體回滾且無任何提示；建立失敗現在會保留已填內容並以 toast 顯示具體原因
- 技能匯入：支援私有 GitHub 儲存庫匯入與管理（PAT 安全認證）；clone 逾時改為進度感知並透出真實失敗原因；修復 canonical 權威模式下 Git 技能包匯入必然失敗的問題

### v0.8.3（2026-08-16，正式版）

- 緊急修復啟動白屏：用 Finder 瀏覽本地資料目錄後產生的 `.DS_Store` 不再讓啟動失敗；打包版渲染程序的跨 chunk 初始化環已消除，安裝包可正常開啟
- 效能最佳化：Prompt 變更只同步受影響的工作區檔案（不再全量重寫）、複製/收藏不再隱性重寫全文索引、啟動完整性掃描減半、Markdown 熱路徑跳過無變化重解析、AI 測試串流輸出節流、markdown 相依移出首屏、自架 Web 靜態快取與 gzip


### v0.8.2（2026-08-15，正式版）

- 修復技能詳情頁分發選擇被立即重置：選擇目標平台後不再被背景安裝狀態刷新清空，全局/專案分發可正常完成
- 修復技能預覽捲動卡頓：自動安全掃描不再陷入「掃描→儲存→重掃」循環，無關重繪不再觸發整篇 Markdown 重新解析與高亮

### v0.8.1（2026-08-15，正式版）

- 修復 0.8.0 效能回歸：canonical 工作區 reconcile 不再於每次資料庫初始化時無條件重建全部技能工作區，啟動恢復秒級可用，進入 Skills 頁不再卡死
- 修復 0.8.0 回歸：匯入技能包含套件內相對符號連結（如 `AGENTS.md -> CLAUDE.md` 別名）不再鎖死啟動；受控連結在快照/投影中物化或按相對目標重建，逃逸連結保持拒絕

### v0.8.0（2026-08-14，正式版）

- MCP 專案設定與 Pi 相容目標：My MCP 合併全域/專案目標投影，環境變數與 Header 支援直填和引用兩種取值，附引用健康警告與明文脫敏保護（#200 / #201 / #202）
- Agent 工作台收口：統一 Provider/模型工作台；AgentsHub 供應商一鍵匯入 Pi 原生 `models.json`/`auth.json`；Pi 模型目錄編輯與配額感知測試；額度彈窗（含 Kimi 續費）與會話分頁打磨
- 擴展已驗證目標：Pi 相容 MCP 發現、專案級 Cursor/Qoder 規則、OpenClaw/Qoder/Grok/Antigravity/Reasonix MCP 投影
- 生圖工作台重塑：單作品審閱、固定設定與歷史面板、顯式參考圖選擇
- 檔案優先本機資料權威；Prompt 列表按需載入（效能最佳化）
- 桌面體驗：視窗大小/位置/最大化狀態持久化；技能 Markdown 檔案格式化預覽；macOS 未簽署直裝更新改為引導手動下載 DMG

### v0.7.2（2026-08-13，正式版）

- 常駐狀態列圖示：設定新增「常駐狀態列圖示」開關（預設關閉），開啟後啟動即建立選單列/系統匣圖示，視窗開啟時也常駐可見；可與最小化到系統匣疊加，開關即時生效

### v0.7.1（2026-08-13，正式版）

- 升級備份修復：修復升級前資料備份遇到符號連結（如 symlink 模式安裝的 skill 檔案）直接報錯、阻斷整個升級的問題；現在保留指向使用者資料內部的符號連結、跳過指向外部的，並正確處理 macOS /var 路徑正規化

### v0.7.0（2026-08-13，正式版）

- 技能批次匯入：新增「批次匯入」模式，可拖入/選擇多個本地 ZIP 壓縮檔或貼上多個 GitHub/Git 倉庫 URL 一次安裝；本地 ZIP 沿用與遠端包相同的原子安裝管線；把 ZIP 拖到 My Skills 檢視即開啟批次匯入
- 平台可見性與設定開關統一（偵測降為提示；補齊 copilot/amp 排序）；新增 QwenWork CN 平台；修正 trae-work-cn 預設根目錄為 ~/.trae-cn

### v0.6.2（2026-08-11，正式版）

- 技能列表檢視增強：列表檢視改為預設展示，新增欄位標題表格版面（名稱+描述 / 來源 / 作者 / 版本 / 建立時間 / 更新時間 / 平台狀態 / 操作）、作者篩選與「檢查全部更新」批次操作，支援對所選技能批次更新
- Git 倉庫匯入進度：從 Git 倉庫安裝技能時，掃描與匯入兩階段都顯示詳細進度（階段標籤、`index/total` + 技能名、即時複製百分比），取代原本長時間無回饋的單一 spinner

### v0.6.1（2026-08-10，正式版）

- 新增千問辦公（QwenWork）內建 Agent 平台目標，可直接向其分發 Skill
- 啟動行為設定：應用啟動後預設開啟主介面、新增「啟動介面」選擇（預設恢復上次介面）、開機自動啟動

### v0.6.0（2026-08-09，正式版）

- AgentsHub 首個 fork 基線版本，統一 Desktop、CLI、自部署 Web、Cloudflare Worker 與 Mobile 的建置版本

### v0.5.9（2026-07-09，正式版）

- Plugin 管理正式收口：My Plugins / Plugin Store / Agent Plugin 對齊 Skill 風格，支援安裝、詳情、版本快照、來源更新確認、批次操作、Agent 分發和子 Skill / MCP 匯入
- MCP 管理與同步能力擴展：MCP 工作台、官方模板商店、Agent 目標分發、健康檢查、.env 按需匯入、CLI MCP 命令和一鍵重新同步設計完成階段性收口
- 整套 Agent 資產備份：自託管備份還原納入 My Skills、My MCP、My Plugins 和 Rules 等資料
- Skill 來源更新改為 SHA-256 package 指紋和三方對帳，並修復 registry 指紋、content-url 基線和 URL 脫敏問題
- Plugin 來源更新和批次商店更新現在會先展示差異並要求確認，不再點擊後直接覆蓋本機 Plugin
- Prompt 支援組合、排序、持久化與備份自訂輸出格式序列
- macOS 發布鏈路明確未簽章 fork 的安裝說明、DMG/ZIP 校驗和 Gatekeeper 處理

### v0.5.9-beta.1（2026-06-14，預覽版）

- MCP 管理工作台預覽版：新增本機 MCP 庫、官方模板商店、Agent 目標分發、健康檢查、按需匯入 .env 和 CLI MCP 命令
- Prompt 關係樹與語義關係：現有列表和表格支援拖拽成父子結構、展開/摺疊、父級標籤、子項計數和詳情頁關係導航
- Git 倉庫 Skill 匯入修復：SSH GitHub 掃描改走本機 clone，位址變更可重新掃描，HTTPS 限流會提示改用 SSH
- Skill 圖片資源預覽支援滾輪縮放、抓手拖拽、右下角固定縮放控制和全螢幕預覽
- Skill 版本展示從 v1 開始，詳情標題點擊即可複製 Skill 名稱

### v0.5.8（2026-06-04）

- 圖片 Prompt 反推新增獨立入口，支援視覺模型生成結構化生圖 Prompt，先預覽/複製再決定是否保存
- AI 模型設定改為供應商優先的三欄體驗，區分供應商、模型能力和業務路由
- ClawHub 與 skill.sh 商店接入遠端搜尋、分類、分頁/滾動載入、快取和完整 Skill 包安裝
- Skill 生命週期矩陣繼續加固，覆蓋我的 Skill、專案 Skill、Agent Skill、平台安裝、copy / symlink、內建 Skill 和外部軟連結
- GitHub / Gitea / 自託管 Git 來源更新檢查更準確，並忽略常見快取檔案以減少誤報

### v0.5.8-beta.3（2026-06-02，預覽版）

- Skill 源碼檔案視圖接入輕量程式碼編輯器，支援語法高亮、行號、自動換行和更準確的檔案圖示
- 從 GitHub 匯入到「我的 Skill」的項目現在可以直接檢查來源更新，並在套用更新前建立版本快照
- Cherry Studio、Agent Skill、專案 Skill、copy / symlink、內建 Skill 與外部軟連結狀態繼續補強
- Prompt / Skill 版本歷史彈窗改為更適合檢索與對比的表格化呈現

### v0.5.7（2026-05-29）

- Prompt AI 快速編輯：詳情頁、詳情彈窗與右鍵選單共用同一套 AI 改寫彈窗，支援先產生草稿再決定套用或繼續編輯
- 同名 Skill variant 正式落地：允許同名但不同來源的 Skill 並存，並以一致的受管容器與來源身份收斂
- 備份導入恢復、自託管 Git 掃描與 AI Workbench 驗證狀態進一步加固

### v0.5.7-beta.2（2026-05-28，預覽版）

- Git 商店來源支援 `branch / directory` 設定、遠端分支建議與 GitHub / SSH / 自部署 Git 倉庫
- 專案 Skill 導入支援 `copy / symlink` 高級模式，並按專案記住導入偏好與目標目錄
- Agent 管理與 Skill 平台安裝內建改為支援 `Kilo Code`，移除 `Roo Code`

### v0.5.7-beta.1（2026-05-26，預覽版）

- 統一 built-in / custom agent 的完整配置模型，`Skill Settings` 可直接覆寫 `root / skills / rules / agents / commands / config` 路徑
- 新增 `Cline`、`Trae CN` 內建平台預設，並讓 Rules 工作區在 agent 設定變更後立即刷新
- 支援把 Skill 直接部署到專案本地 agent 目錄，預設 `.agents/skills`，並支援多目標選擇
- 平台 symlink 安裝回退到 copy 時會明確顯示 warning，不再偽裝成普通成功
- Prompt 詳情雙擊編輯進一步收口：雙擊哪塊就編輯哪塊，編輯態盡量保持原頁面結構

### v0.5.6（2026-05-12）

**新功能**

- 🧭 **Rules 集中管理工作台**：桌面端獨立的 Rules 頁面，統一管理全域規則和手動新增的專案規則，支援搜尋、歷史快照預覽、還原到草稿，並接入 ZIP 匯出、WebDAV、自託管備份還原和 Web 匯入匯出
- 📁 **專案級 Skill 工作區**：可以為本機專案建立獨立 Skill 工作區，自動掃描常見目錄，在專案上下文中預覽、匯入和分發 Skill
- 🤖 **Quick Add 支援 AI 直接產生 Prompt**：除了分析已有 Prompt，Quick Add 現在也能根據目標和約束直接產生結構化 Prompt 草稿
- 🏷️ **全域 Prompt 標籤管理**：側欄標籤區域新增統一入口，可集中搜尋、重新命名、合併和刪除標籤，同步更新資料庫與工作區檔案
- 🔐 **Skill 商店支援 GitHub Token**：減少匿名限流導致的商店和儲存庫匯入失敗

**修復**

- ✍️ 卡片詳情支援雙擊編輯使用者提示詞和系統提示詞
- 🪟 修復檢查更新對話框閃爍、下載按鈕無法穩定點擊，以及開機自動啟動時不能依 `minimizeOnLaunch` 最小化的問題
- ↔️ Skills 三欄欄寬調節、雙擊重設、標題換行、商店搜尋的一組易用性回歸
- 🔁 Rules、Skill 附加檔案和託管副本在 ZIP 匯出、WebDAV、自託管備份還原和 Web 匯入匯出鏈路中的一致性
- 🖼️ 自託管 Web 登入改用一次性圖形驗證碼

**優化**

- 🏠 雙欄首頁穩定支援模組顯隱、拖曳排序，背景圖獨立開關
- ☁️ 桌面端只允許一個活動同步源驅動自動同步，避免多源同時寫入衝突
- ✨ 引入完整的桌面端動畫系統（duration / easing / scale tokens、`<Reveal>` `<Collapsible>` `<ViewTransition>` `<Pressable>` 四個意圖元件、三檔使用者偏好），並移除了僅在一個元件用過的 framer-motion，`ui-vendor` chunk gzip 從 54 KB 降到 16 KB
- 🪶 桌面端長列表（Skill 列表 / Prompt 畫廊 / 看板 / Prompt 詳情列表）改為 `@tanstack/react-virtual` 虛擬化，移除了之前手寫的 setTimeout 分批渲染補丁

<div id="roadmap"></div>

## 路線圖

### v0.5.9

- Plugin / MCP 管理對齊 Skill 體驗，覆蓋商店、Agent 分發、詳情、標籤篩選、更新確認和安全檢查
- Agent 資產同步、網路代理、CLI 專案安裝和 Skill 來源更新檢查進入穩定版
- Prompt 關係樹、Windows Agent 路徑、Web 驗證碼開關、macOS 未簽章 fork 安裝說明和發布鏈路修復隨正式版提供給使用者

### v0.5.8

- 圖片 Prompt 反推、AI 模型供應商/能力/路由設定和生圖測試鏈路穩定落地
- Skill 生命週期矩陣收口，覆蓋商店、Git、Agent、專案、平台、copy / symlink 和內建 Skill
- ClawHub / skill.sh 商店、來源更新檢查、程式碼視圖、檔案圖示和版本歷史體驗補齊

### v0.5.7

- Prompt AI 快速編輯、同名 Skill variant、遠端 Git 掃描和 AI Workbench 驗證狀態加固

### v0.5.6

詳見上方更新日誌。

### v0.5.5

- 商店 Skill 安裝時記錄內容雜湊，可偵測遠端 SKILL.md 是否更新並支援本機修改衝突保護
- Skill 整份文件 AI 翻譯：圍繞完整 SKILL.md 產生 sidecar 譯文，支援全文翻譯和沉浸式對照
- 資料目錄切換透過 relaunch 真正生效
- AI 模型測試與翻譯錯誤回饋更明確（504 / 逾時 / 未設定都有具體提示）
- Web/Docker 媒體上傳修復，`local-image://` / `local-video://` 自動解析
- 預覽通道更新鏈路加固
- Issue Form 自動同步 `version: x.y.z` 標籤

### v0.4.x

- AI 工作台、模型管理、端點編輯、連線測試與場景預設模型
- skills.sh 社群商店接入，支援榜單、安裝量、Star
- skill-installer God Class 拆分、SSRF 防護、URL 協議校驗
- 多平台 Skill 一鍵安裝：Claude Code、Cursor、Windsurf、Codex 等十幾個平台
- AI 翻譯、AI 產生 Skill、本機批次掃描

### 在做 / 在想

- [ ] 瀏覽器擴充功能：在 ChatGPT / Claude 網頁裡直接呼叫 AgentsHub 庫
- [ ] 行動端：手機查看、搜尋、輕量編輯同步
- [ ] 外掛機制：本機模型（Ollama 等）和自訂 AI 服務商
- [ ] Prompt 商店：複用社群驗證過的提示詞範本
- [ ] 更複雜的變數型態：選擇框、動態日期等
- [ ] 使用者上傳分享自創 Skill

<div id="dev"></div>

## 從原始碼執行

需要 Node.js ≥ 24、pnpm 9。

```bash
git clone https://github.com/YZhuAndrew/AgentsHub.git
cd AgentsHub
pnpm install

# 桌面端開發
pnpm electron:dev

# 桌面端建置
pnpm build

# 自部署 Web 建置
pnpm build:web
```

`pnpm build` 預設只建置桌面版。Web 需要顯式 `pnpm build:web`。

常用開發命令：

| 命令                                             | 用途                                  |
| ------------------------------------------------ | ------------------------------------- |
| `pnpm electron:dev`                              | 啟動桌面端開發環境（vite + electron） |
| `pnpm dev:web`                                   | 啟動 Web 開發環境                     |
| `pnpm lint` / `pnpm lint:web`                    | 程式碼風格檢查                        |
| `pnpm typecheck` / `pnpm typecheck:web`          | TypeScript 型別檢查                   |
| `pnpm test -- --run`                             | 桌面端 vitest 單元 + 整合測試         |
| `pnpm test:e2e`                                  | Playwright e2e                        |
| `pnpm verify:web`                                | Web lint + typecheck + test + build   |
| `pnpm test:release`                              | 桌面端發布前完整門檻                  |
| `pnpm --filter @agentshub/desktop bundle:budget` | 桌面端 bundle 體積預算檢查            |

<div id="project-structure"></div>

## 儲存庫結構

```text
AgentsHub/
├── apps/
│   ├── desktop/   # Electron 桌面端
│   ├── cli/       # 獨立 CLI（基於 packages/core）
│   └── web/       # 自部署 Web
├── packages/
│   ├── core/      # CLI 與桌面共用的核心邏輯
│   ├── db/        # 共用資料層（SQLite schema、查詢）
│   └── shared/    # 共用型別、IPC 常數、協定定義
├── docs/          # 對外文件
├── spec/          # 內部 SSD / 設計規範
├── website/       # 官網相關資源
├── README.md
├── CONTRIBUTING.md
└── package.json
```

<div id="contributing"></div>

## 貢獻與文件

- 入口：[CONTRIBUTING.md](../CONTRIBUTING.md)
- 完整指南：[`docs/contributing.md`](./contributing.md)
- 對外文件索引：[`docs/README.md`](./README.md)
- 內部 SSD / spec：[`spec/README.md`](../spec/README.md)

非平凡改動建議先在 `spec/changes/active/<change-key>/` 下建立一個 change 資料夾（`proposal.md` / `specs/<domain>/spec.md` / `design.md` / `tasks.md` / `implementation.md`），完成後把穩定事實回填到 `spec/workflow/*`、`spec/knowledge/*`、`spec/releases/` 或 `spec/adr/`，並在需要時更新 `docs/`、`README.md`。

<div id="meta"></div>

## 授權

[AGPL-3.0](../LICENSE)

## 回饋

- 問題：[GitHub Issues](https://github.com/YZhuAndrew/AgentsHub/issues)

## 贊助

如果 AgentsHub 對你有幫助，歡迎請維護者喝杯咖啡 ☕

<div align="center">
  <table>
    <tr>
      <td align="center">
        <img src="./imgs/donate/wechat.jpg" width="200" alt="微信支付"/>
        <br/>
        <b>微信支付</b>
      </td>
      <td align="center">
        <img src="./imgs/donate/alipay.jpg" width="200" alt="支付寶"/>
        <br/>
        <b>支付寶</b>
      </td>
    </tr>
  </table>
</div>

---

## 致謝

AgentsHub fork 自 [AgentsHub](https://github.com/legeling/AgentsHub)（AGPL-3.0），感謝原作者 [legeling](https://github.com/legeling) 的開源貢獻。本專案在其基礎上擴展了 Agent 資產管理、CLI 診斷、用量監控等能力。

## 開源依賴

[Electron](https://www.electronjs.org/) · [React](https://react.dev/) · [TailwindCSS](https://tailwindcss.com/) · [Zustand](https://zustand-demo.pmnd.rs/) · [Lucide](https://lucide.dev/) · [@tanstack/react-virtual](https://tanstack.com/virtual) · [tailwindcss-animate](https://github.com/jamiebuilds/tailwindcss-animate)

## 貢獻者

感謝所有為 AgentsHub 做出貢獻的開發者。

<a href="https://github.com/YZhuAndrew/AgentsHub/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=YZhuAndrew/AgentsHub" alt="Contributors" />
</a>

## Star History

<a href="https://star-history.com/#YZhuAndrew/AgentsHub&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=YZhuAndrew/AgentsHub&type=Date&theme=dark" />
    <img alt="Star History" src="https://api.star-history.com/svg?repos=YZhuAndrew/AgentsHub&type=Date" />
  </picture>
</a>

---

<div align="center">
  <p>如果 AgentsHub 對你有幫助，請給個 ⭐ 支持一下。</p>
</div>
