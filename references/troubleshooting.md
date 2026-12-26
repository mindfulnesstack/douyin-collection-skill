# 稳定性设计、故障排查与版本记录

## 已内置的三道保护

1. **启动清理僵尸空间**：`auto_batch.mjs` 启动时用 `listTaskSpaces()` 找到同名 agent 空间并 `finish()`。被强杀的批次不会执行 `finish()`，残留空间处于卡死状态，复用会导致所有截图超时。清理后彻底避免连锁故障。
2. **截图局部重试**：`shot()` 对每张截图最多重试 3 次，重试前等待 `domcontentloaded` + 短暂等待。主框架导航未 committed 时 `captureScreenshot` 会超时 15s，局部重试避免整条因一次截图失败而全盘重来。
3. **失败跨批重试**：`batch_run_all.sh` 依靠「失败条目无 `.md`」的机制，在下一轮自动重新选中失败条目，最多重试 2 轮。

## 故障排查清单

| 现象 | 根因 | 处理 |
|---|---|---|
| 整批 10/10 截图超时（`captureScreenshot 15000ms not answered`） | 残留僵尸 agent 空间被复用 | 脚本启动已自动清理；若仍发生，手动 `ego-browser nodejs` 跑 `listTaskSpaces()` 找到同名 agent 空间并 `taskSpace(id).finish({keep:[]})`，再用 `count=1` 单条验证 |
| 单批偶发 1-2 条截图超时 | 视频页导航抖动 | `shot()` 已局部重试；若仍失败由跨批重试兜底 |
| 命令被 SIGTERM / 超时 | 单次批量过大 | 改用方式 A2 分批 + 后台执行 |
| 某视频反复失败 | 页面改版导致选择器失效 | 检查 `.modal-video-container` / `.rDq18SJg` / `.round-answer.flower-selection-answer` / `video-player-collect` 是否仍有效，而非重写流程 |
| 脚本提示读取配置失败 | 未设置 `DOUYIN_SKILL_DIR` 或安装目录与默认路径不同 | 先执行 `export DOUYIN_SKILL_DIR="<SKILL_DIR>"`，或直接用 `batch_run_all.sh`（自动导出）；确认 `templates/auto-config.json` 存在 |

## 顽固失败与列表耗尽

- **硬失败条目**：个别内容 AI 面板不生成总结或弹窗打不开，重试无效。把 ID 加入 `templates/auto-config.json` 的 `skipIds` 数组；脚本会用 `skipped` 字段报告跳过数量并排除它们。失败记录 `处理失败记录.md` 会列出这些 ID，可直接从中提取。
- **收藏列表懒加载**：首屏只渲染部分内容，脚本已内置滚动加载（最多 12 轮）；若 `listTotal` 明显偏小（如个位数），先确认账号收藏是否真的见底。
- **中途停止后继续**：已完成条目都有 `.md`，重跑时自动跳过；只需把新目标设为「剩余未达标数」。被 SIGTERM 强杀后先清理残留 agent 空间（脚本启动已自动清理）。

## 版本记录

- **v2.4.0（2026-12-26）**：按 WorkBuddy 技能市场规范补齐 `display_name` / `display_name_en` / `description_zh` / `description_en` / `version` / `author` / `examples_zh` / `examples_en`；配置模板与运行时配置迁至 `templates/`，页面规则与故障排查拆分至 `references/`；`batch_run_all.sh` 自动导出 `DOUYIN_SKILL_DIR`，修复市场安装到任意目录时配置定位失败的问题；自带默认 `templates/auto-config.json`，安装即可用。
- **v2.3（2026-11-29）**：新增图文（note）收藏支持——列表同时读取 `/video/` 与 `/note/` 并记住类型；点击「展开」采集右侧详情面板全文（滚动到底取最长）写入 `## 图文内容`，不收 AI 总结；新增 `onlyKind` 配置筛选；`doneIds` 同时识别 `/note/` 原链接。实测 6 条图文全部成功。
- **v2.2（2026-11-29）**：图集类视频（无花形 AI 按钮）降级为 3 张截图 + 元信息 + `## 备注`；AI 总结 30s 仍不出立即跳过并写 `skip-ids.txt`；任何重试耗尽的条目统一写入 `skip-ids.txt`，后续批次自动排除。
- **v2.1（2026-11-29）**：新增 `skipIds` 配置；收藏列表滚动懒加载（最多 12 轮），避免首屏只有 8 条时误判「收藏已耗尽」。
- **v2（2026-11-29）**：新增启动清理僵尸空间、截图局部重试、错误截断、固化 `batch_run_all.sh`。实测 3+12+30+100+20+200 条分批整理。
- **v1**：初始批处理实现。
