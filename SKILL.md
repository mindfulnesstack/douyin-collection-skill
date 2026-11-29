---
name: douyin-favorite-extractor
description: "批量处理抖音收藏视频：读取收藏列表或直接按视频 ID 打开弹窗，点击右侧花形 AI 按钮生成总结，保存 3 张截图，复制分享短链并取消收藏，按视频主题归类为 1 个 Markdown 文档加 3 张图片。当用户要求整理 N 条视频、继续整理抖音收藏，或处理、提取、清理抖音收藏视频，或要求用已优化流程批量提取视频 AI 总结、截图和链接时使用。"
---

# 抖音收藏视频批量提取

## 前提
- 使用 ego-browser 技能，且目标抖音账号已登录。
- 本 Skill 的脚本通过“独立脚本文件 + 输入重定向”执行，避免长内联脚本解析失败。
- 输出根目录和视频清单来自 JSON 配置；每个视频文件夹名必须包含视频名称或主题。

## 快速开始

### 方式 A：自动批处理（推荐，用户说"整理 N 条"时用）

适用于用户说"整理 N 条视频""继续整理收藏视频"等**未指定具体视频 ID**的场景。一次执行完成全部流程，无需多轮工具调用，最省 token。

1. 读取 `assets/auto-config.json`，把 `count` 改成 N（其他字段通常不用动）。
2. 执行：
   `ego-browser nodejs < "<SKILL_DIR>/scripts/auto_batch.mjs"`
   （`<SKILL_DIR>` = 本技能安装目录，默认 `~/.workbuddy/skills/douyin-favorite-extractor`；如装在别处，设置环境变量 `DOUYIN_SKILL_DIR` 指向它）
3. 脚本自动完成：读收藏列表 → 扫描输出目录已有 `.md` 跳过已整理视频 → 清洗标题生成文件夹（`<标题>_<视频ID后6位>`）→ 逐条提取 → 每条最多重试 `maxRetries` 次 → 写失败记录 → 关闭浏览器任务空间。
4. 只查看紧凑状态输出：每条一行 JSON（id / folder / ok / attempts / author / shareUrl / summaryLength / collect / error），最后一行为汇总。不要打印整页快照或完整总结正文。

### 方式 A2：大批量自动分批（用户要 N>15 条时必用）

适用于用户说"整理 100 条""整理 N 条，每 10 条一批"等**超过 15 条**的场景。**不要单次设大 count 前台执行**——实测单次 30 条会超 10 分钟工具上限被 SIGTERM 强杀，且遗留僵尸浏览器空间导致后续全部失败。用固化批处理脚本一次跑完：

```bash
bash "<SKILL_DIR>/scripts/batch_run_all.sh" <总条数> <批大小> [日志名]
# 例：bash .../batch_run_all.sh 100 10
#     bash .../batch_run_all.sh 20 10 test20
```

脚本自动完成：按批大小循环 → 每批改 count 调 `auto_batch.mjs` → 失败跨批重试（最多 2 轮）→ 写汇总日志到输出根目录 → 打印 `LOG_PATH`。**必须后台执行**（`run_in_background=true`），100 条约 40 分钟。用 `TaskOutput(block=true)` 等待完成通知，期间可查日志：`grep -E '^(第 [0-9]+ 批|总成功)' "$LOG"`。

### 单次批量条数建议

按实测速度（约 26 秒/条，含 AI 总结等待）和稳定性，推荐：

- **6-15 条**：甜点区，约 3-7 分钟，前台执行即可，风险低。
- **1-5 条**：验证或补漏用。
- **>15 条**：**必须用方式 A2 分批脚本**，批大小默认 10，后台执行。
- **严禁单次设 count>25**：超时被强杀会遗留僵尸空间，污染后续所有批次。

用户未指定数量时默认 **10 条**；用户要求 >15 条时直接用方式 A2，无需再询问。

**调用不受对话限制**：脚本和配置都在用户级技能目录（`~/.workbuddy/skills/`），任何新对话里只要加载了本 Skill 就能用。新对话中的用户只需说"整理 N 条"，AI 加载本 Skill 后按上面步骤执行即可。若新对话未自动加载本 Skill，用户可显式 `@skill:douyin-favorite-extractor` 或说"用抖音收藏提取技能整理 N 条"。输出目录沿用 `auto-config.json` 里的 `outputRoot`；如用户另指定目录，先改该字段再执行。

### 方式 B：指定视频 ID 的手动批处理

适用于用户给出了具体视频 ID 或需要自定义文件夹名/标题/分类的场景。

1. 复制配置模板：
   `<SKILL_DIR>/assets/batch-config.example.json`
   为同目录下的 `batch-config.json`。
2. 填写 `outputRoot`、`spaceName` 和 `videos`。每条视频必须包含：
   - `id`：抖音视频 ID
   - `folder`：包含视频名称或主题的文件夹名
   - `title`：文档标题
   - `category`：分类
3. 执行：
   `ego-browser nodejs < "<SKILL_DIR>/scripts/extract_batch.mjs"`
4. 只查看紧凑状态输出；不要打印整页快照或完整总结正文。

## 批量流程

每个视频按顺序执行：

1. 打开 `https://www.douyin.com/user/self?from_tab_name=main&modal_id=<id>&showTab=favorite_collection`。
2. 等待 `.modal-video-container` 出现。
3. 读取作者、标签、收藏状态；创建输出文件夹。
4. 截图 1：刚打开视频时。
5. 点击右侧栏最上方的花形 AI 按钮；稍等后截图 2。
6. 等待 `.round-answer.flower-selection-answer` 出现且包含 `以上内容由AI生成，仅供参考`；截图 3。
7. 读取 AI 面板 `innerText` 作为完整总结原文，原样写入文档，不重排、不摘要。
8. 点击分享 → 复制链接，优先从分享面板的 `alt` 文本提取 `https://v.douyin.com/.../` 短链，剪贴板仅作备选；未获取到短链视为整理失败。
9. 生成 `<folder>.md`，文件名与文件夹名完全一致。
10. **仅当截图、（AI 总结或图集备注）、短链和 Markdown 全部生成成功后**，才取消收藏：若状态是 `video-player-is-collected`，点击取消收藏并确认变为 `video-player-no-collect`。
11. **图文（note）**：收藏列表混有 `/video/` 和 `/note/` 两类链接，脚本同时读取并记住类型。图文无 AI 按钮，走专门分支：点击左下角"展开"按钮 → 右侧出现"详情"面板 → 采集面板全文（`.EVDAy35S`，滚动到底触发懒加载，取最长结果）→ 3 张截图 + 元信息 + 短链，Markdown 用 `## 图文内容` 章节放入全文（原链接用 `/note/`）。同样算成功并取消收藏。
    - 定位锚点："展开"按钮 = `.modal-video-container` 内文字为"展开"的 button；详情容器优先 `.EVDAy35S`，降级用"详情"标题祖先或 `overflow:auto` 长文本容器。
    - 想只处理某类时，配置加 `"onlyKind": "note"`（或 `"video"`）即可筛选，处理完记得移除。
12. 图集类视频（检测不到 `.rDq18SJg` 花形按钮）走降级分支：3 张截图 + 元信息 + 短链，Markdown 用"## 备注：该视频为图集类，无 AI 总结按钮"代替总结章节，同样算成功并取消收藏。
13. AI 总结 30s 仍不出、或任何步骤重试耗尽 → **跳过该视频**（不取消收藏、不计入成功），ID 写入 `输出根目录/skip-ids.txt`，后续批次自动排除。`处理失败记录.md` 仍记录本批失败条目供查阅。

## 关键页面规则

- 弹窗内同时存在“当前视频”和“推荐视频”两套操作栏。只用 `.modal-video-container` 限定范围，并取 DOM 中的第一个操作栏。
- 花形 AI 按钮：`.modal-video-container .rDq18SJg` 的第一个子元素的中心坐标。
- AI 总结容器：`.round-answer.flower-selection-answer`。
- 分享按钮：`.modal-video-container [data-e2e="video-player-share"] >> nth=0`。
- 收藏按钮：`.modal-video-container [data-e2e="video-player-collect"] >> nth=0`。
- 已收藏状态：`video-player-is-collected`；未收藏状态：`video-player-no-collect`。
- 图文展开按钮：`.modal-video-container` 内文字为"展开"的 button；详情全文容器：`.EVDAy35S`（`innerText` 一次可取全部，滚动到底可触发懒加载）。
- 复制按钮文本：`复制链接`。
- 分享面板中带 `alt` 属性的元素常包含完整分享文本；优先读取该文本，再回退到剪贴板。
- 短链正则：`https:\/\/v\.douyin\.com\/[A-Za-z0-9_-]+\/`。短链可能含下划线或连字符，**必须包含 `-` 和 `_`**，否则会漏抓导致整理失败。

## 输出结构

每个视频文件夹内只保留 4 个文件：

```text
<folder>/
├── <folder>.md
├── 截图1.png
├── 截图2.png
└── 截图3.png
```

Markdown 文件名必须与文件夹名完全一致，例如文件夹 `极度深寒_一剪到底科幻解说/` 对应 `极度深寒_一剪到底科幻解说.md`。

## Markdown 模板

严格遵守以下结构：

```markdown
# 视频标题
- 作者：@作者名
- 分类：分类一、分类二
- 标签：#标签1 #标签2 #标签3
- 分享链接：https://v.douyin.com/短链/
- 原视频：https://www.douyin.com/video/视频ID
- 记录时间：YYYY/MM/DD HH:mm:ss
- 截图：[1](截图1.png) [2](截图2.png) [3](截图3.png)

## 抖音 AI 总结

AI 面板 innerText 原文
```

不要额外添加失败记录文件到单个视频文件夹；失败记录统一放在输出根目录。

## Token 与效率约束

- 不要输出整页快照、完整 JSON 页面数据或完整总结正文。
- 每条视频只输出紧凑状态：ID、作者、短链、记录时间、总结长度、收藏前后状态、是否成功。
- 不要逐条人工看图定位按钮；使用上面的固定选择器。
- 用状态信号等待，不用固定长等待：总结容器出现且含结束标记后再截图 3。
- 截图固定为 3 张，不额外截图验证。
- 脚本文件执行失败时，优先检查选择器是否因页面改版失效，而不是重写整个流程。

## 稳定性设计与故障排查（v2）

### 已内置的三道保护

1. **启动清理僵尸空间**：`auto_batch.mjs` 启动时用 `listTaskSpaces()` 找到同名 agent 空间并 `finish()`。被强杀的批次不会执行 `finish()`，残留空间处于卡死状态，复用会导致所有截图超时。清理后彻底避免连锁故障。
2. **截图局部重试**：`shot()` 对每张截图最多重试 3 次，重试前等 `domcontentloaded` + 短暂等待。主框架导航未 committed 时 `captureScreenshot` 会超时 15s，局部重试避免整条视频因一次截图失败而全盘重来。
3. **失败跨批重试**：`batch_run_all.sh` 靠"失败视频无 `.md`"的机制，在下一轮自动重新选中失败条目，最多重试 2 轮。

### 故障排查清单

| 现象 | 根因 | 处理 |
|---|---|---|
| 整批 10/10 截图超时（captureScreenshot 15000ms not answered） | 残留僵尸 agent 空间被复用 | 新脚本启动已自动清理；若仍发生，手动 `ego-browser nodejs` 跑 `listTaskSpaces()` 找到同名 agent 空间并 `taskSpace(id).finish({keep:[]})`，再用 `count=1` 单条验证 |
| 单批偶发 1-2 条截图超时 | 视频页导航抖动 | `shot()` 已局部重试；若仍失败由跨批重试兜底 |
| 命令被 SIGTERM / 超时 | 单次批量过大 | 改用方式 A2 分批 + 后台执行 |
| 某视频反复失败 | 页面改版导致选择器失效 | 检查 `.modal-video-container` / `.rDq18SJg` / `.round-answer.flower-selection-answer` / `video-player-collect` 是否仍有效，而非重写流程 |

### 执行后校验

批量结束后校验完整性：

```bash
ROOT=$(node -e "const c=require('.../auto-config.json');process.stdout.write(c.outputRoot)")
total=$(find "$ROOT" -mindepth 1 -maxdepth 1 -type d | wc -l)
ok=$(find "$ROOT" -mindepth 2 -maxdepth 2 -type f -name "*.md" | wc -l)
# total 与 ok 应相等；输出根目录不应有"处理失败记录.md"
```

### 版本记录

- **v2.3（2026-11-29）**：新增图文（note）收藏支持——① 列表同时读取 `/video/` 和 `/note/` 两类链接并记录类型（此前图文被完全忽略）；② 图文分支：点击左下角"展开"→ 采集右侧"详情"面板全文（滚动到底取最长）→ `## 图文内容` 章节，不收集 AI 总结；③ 新增 `onlyKind` 配置筛选类型；④ `doneIds` 同时识别 `/note/` 原链接。实测 6 条图文全部成功，全文 438-714 字符，均取消收藏。
- **v2.2（2026-11-29）**：① 图集类视频（无花形 AI 按钮）：不再判定失败，只保存 3 张截图 + 作者/标签/分享链接等元信息，Markdown 用"## 备注"说明无 AI 总结；② AI 总结 30s 仍不出 → 立即跳过（写 `skip-ids.txt`），不再整条重试；③ 任何重试耗尽的视频（截图/弹窗/短链超时）统一写入 `skip-ids.txt`，后续批次自动排除，不再反复占用名额；④ 脚本启动读取 `skip-ids.txt` 与配置的 `skipIds` 合并。
- **v2.1（2026-11-29）**：新增两项修复——① `skipIds` 配置：AI 总结始终超时（60s `waitForFunction`）等顽固失败视频从此不再被每批反复选中，避免拖垮整个批次；② 收藏列表懒加载：读取列表前先滚动到底部（最多 12 轮）加载全部视频，否则首屏只有 8 条会误判"收藏已耗尽"。
- **v2（2026-11-29）**：新增启动清理僵尸空间、截图局部重试、错误截断、固化 `batch_run_all.sh` 分批脚本。经历 3+12+30+100+20+200 条实测，200 条分批全部成功、零失败。
- **v1**：初始批处理实现。

## 顽固失败与列表耗尽的处理

- **硬失败视频**：个别视频 AI 面板不生成总结（`waitForFunction` 60s 超时）或弹窗打不开（`.modal-video-container` 30s 超时），重试无效。把其视频 ID 加入 `auto-config.json` 的 `skipIds` 数组，脚本会用 `skipped` 字段报告跳过数量并排除它们。失败记录 `处理失败记录.md` 会列出这些 ID，可直接从中提取加入 skipIds。
- **收藏列表懒加载**：首屏只渲染部分视频，必须滚动加载后才能拿到完整列表。`auto_batch.mjs` 已内置滚动加载；若 `listTotal` 明显偏小（如个位数）先确认账号收藏是否真的见底。
- **中途停止后继续**：已完成视频都有 `.md`，重跑时自动跳过；只需把新目标设为"剩余未达标数"。被 SIGTERM 强杀后先清理残留 agent 空间（脚本启动已自动清理）。
