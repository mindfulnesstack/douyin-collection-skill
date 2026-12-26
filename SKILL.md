---
name: douyin-favorite-extractor
display_name: 抖音收藏批量提取
display_name_en: Douyin Favorites Extractor
description: "批量整理抖音收藏视频与图文，提取 AI 总结、图文正文、截图与分享短链，生成 Markdown 知识库；当用户要整理、提取、清理抖音收藏，或把收藏夹转成个人知识库时使用。"
description_zh: "批量整理抖音收藏视频与图文，保存 AI 总结、图文正文、截图与短链，构建本地 Markdown 知识库。"
description_en: "Batch-organize Douyin video and note favorites into a local Markdown knowledge base with AI summaries, full note text, screenshots and share links."
examples_zh:
  - "整理 20 条抖音收藏，每 10 条一批"
  - "只整理图文类的抖音收藏，保存正文全文"
  - "继续整理上次没完成的抖音收藏"
examples_en:
  - "Organize 20 Douyin favorites in batches of 10"
  - "Extract full text from image-text note favorites only"
  - "Continue organizing unfinished Douyin favorites"
version: 2.4.0
author: "mindfulnesstack"
---

# 抖音收藏批量提取

把抖音收藏夹批量转为本地 Markdown + 截图，供后续 AI Agent 二次加工（主题聚类、个性化推荐、攻略与清单生成）。

> ⚠️ 采集成功后会**自动取消收藏**。请确认你只想整理、不想保留收藏再使用。

## 依赖与环境

1. **WorkBuddy 桌面客户端**：推荐 **Hy4 Flash** 模型；其他 agent 工具与大模型表现有待考量。
2. **ego lite 浏览器**：需**手动安装** <https://lite.ego.app/>，安装后把原浏览器配置（登录态、Cookie 等）导入 ego lite 即可无缝使用。agent 无法代装浏览器。
3. **ego-browser 技能**：提供浏览器自动化能力，由 agent 安装或确认。
4. **抖音网页版已登录**：在 ego lite 浏览器中登录目标账号（导入原浏览器配置后通常已登录）。

## 首次配置

技能自带默认配置 `templates/auto-config.json`，至少把 `outputRoot` 改成你希望保存结果的目录（默认 `~/douyin-favorites`）。完整字段说明见 @references/configuration.md。

## 执行方式

先确定本技能的实际安装目录 `<SKILL_DIR>`，执行脚本前导出环境变量，确保脚本无论安装在哪个目录都能找到配置：

```bash
export DOUYIN_SKILL_DIR="<SKILL_DIR>"
```

`batch_run_all.sh` 会自动完成该导出。

### 方式 A：自动批处理（用户说"整理 N 条"）

适用于未指定具体视频 ID 的场景。

1. 把 `templates/auto-config.json` 的 `count` 改为 N（用户未指定时默认 10）。
2. 执行：
   ```bash
   ego-browser nodejs < "$DOUYIN_SKILL_DIR/scripts/auto_batch.mjs"
   ```
3. 脚本自动完成：滚动加载收藏列表 → 按输出目录已有 `.md` 跳过已整理条目 → 逐条提取 → 单条重试 → 写失败记录 → 关闭浏览器任务空间。
4. 只查看紧凑状态输出：每条一行 JSON（id / folder / ok / attempts / author / shareUrl / summaryLength / collect / error），最后一行为 `phase:"done"` 汇总。不要打印整页快照或完整总结正文。

### 方式 A2：大批量自动分批（N > 15 必用）

**不要单次设 count>25**：实测单次 30 条会超 10 分钟工具上限被 SIGTERM 强杀，且遗留僵尸浏览器空间导致后续全部失败。

```bash
bash "$DOUYIN_SKILL_DIR/scripts/batch_run_all.sh" <总条数> <批大小=10> [日志名]
# 例：bash .../batch_run_all.sh 100 10
```

**必须后台执行**（`run_in_background=true`），100 条约 40 分钟。用 `TaskOutput(block=true)` 等待完成，期间可查日志：`grep -E '^(第 [0-9]+ 批|总成功)' "$LOG"`。脚本自动分批、每批前清理残留空间、失败跨批重试最多 2 轮，日志写到输出根目录并打印 `LOG_PATH`。

### 方式 B：指定视频 ID 的手动批处理

复制 `templates/batch-config.example.json` 为同目录下的 `templates/batch-config.json`，填写 `outputRoot`、`spaceName` 和 `videos`（每项含 `id`、`folder`、`title`、`category`），执行：

```bash
ego-browser nodejs < "$DOUYIN_SKILL_DIR/scripts/extract_batch.mjs"
```

## 采集规则

- **视频**：打开弹窗 → 3 张截图 → 点击右侧花形 AI 按钮，等待 `.round-answer.flower-selection-answer` 出现且含「以上内容由AI生成，仅供参考」→ 原样保存 AI 总结 + 作者 / 标签 / 分享短链。
- **图文（note）**：无 AI 按钮，点击左下角「展开」→ 读取右侧详情面板 `.EVDAy35S` 全文（滚动到底触发懒加载，取最长结果）→ 写入 `## 图文内容` 章节，不收 AI 总结。
- **图集类视频**：检测不到花形 AI 按钮时降级为 3 张截图 + 元信息 + `## 备注` 说明，同样算成功。
- **跳过策略**：AI 总结 30s 仍不出、或任何步骤重试耗尽 → **跳过该条**（不取消收藏、不计入成功），ID 写入 `输出根目录/skip-ids.txt`，后续批次自动排除。
- **取消收藏条件**：仅当截图、总结/正文、短链和 Markdown 全部生成成功后，才取消收藏。
- **类型筛选**：临时加 `"onlyKind": "note"` 或 `"video"` 可只处理某类，处理完记得移除。

页面选择器、配置字段与 Markdown 模板详见 @references/configuration.md。

## 输出结构

```text
douyin-favorites/
├── <标题>_<视频ID后6位>/
│   ├── <标题>_<视频ID后6位>.md
│   ├── 截图1.png
│   ├── 截图2.png
│   └── 截图3.png
├── skip-ids.txt              # 被跳过的条目
└── 处理失败记录.md            # 本批失败条目（全部成功时自动删除）
```

Markdown 文件名必须与文件夹名完全一致，含作者、分类、标签、分享链接、原链接、记录时间、截图索引，以及 AI 总结（视频）或图文详情全文（图文）。

## 稳定性、故障排查与版本记录

详见 @references/troubleshooting.md。

## Token 与效率约束

- 不要输出整页快照、完整 JSON 页面数据或完整总结正文。
- 每条只输出紧凑状态；用状态信号等待，不用固定长等待。
- 截图固定为 3 张，不额外截图验证；使用固定选择器，不逐条人工看图定位。
- 脚本执行失败时优先检查选择器是否因页面改版失效，而不是重写整个流程。
