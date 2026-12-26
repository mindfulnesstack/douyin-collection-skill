# 抖音收藏批量提取 Skill

一个 [WorkBuddy](https://www.workbuddy.cn/) Skill，用于批量整理抖音收藏夹里的**视频**和**图文**：自动读取收藏列表、逐条打开详情、采集信息、保存到本地 Markdown + 截图，并在成功后自动取消收藏。

## 功能

- **视频**：点击右侧花形 AI 按钮，采集抖音 AI 总结全文 + 3 张截图 + 作者/标签/分享短链。
- **图文（note）**：点击左下角「展开」，采集右侧详情面板全文（自动滚动到底加载完整内容）+ 3 张截图 + 元信息。
- **大批量分批**：内置批处理器，每批 10 条，自动重试失败项，避免超时被强杀。
- **断点续传**：按输出目录里已有的 `.md` 自动跳过已整理条目，随时中断都能接着跑。
- **容错**：启动清理僵尸浏览器空间、截图局部重试、顽固失败视频加入跳过名单。

> ⚠️ 本工具会**自动取消收藏**（采集成功后），请确认你只想整理、不想保留收藏再使用。

## 依赖

1. **WorkBuddy 桌面客户端**（本 Skill 的运行环境）。
2. **ego lite 浏览器**：需要你**手动安装**：<https://lite.ego.app/>。安装后把原浏览器的配置（登录态、Cookie 等）导入 ego lite，即可无缝沿用原浏览器环境。本 Skill 的所有采集动作都通过它完成，agent 无法替你完成浏览器安装。
3. **ego-browser 技能**：ego lite 浏览器的 agent 调用能力，可由 agent 安装/确认。
4. **抖音网页版已登录**：在 ego lite 浏览器中登录目标抖音账号（导入原浏览器配置后通常已登录），采集的是该账号的收藏列表。

> 💡 推荐模型：当前在 **WorkBuddy 上使用 Hy4 Flash 模型**时效果比较稳定；其他 agent 工具和大模型（不同客户端、不同模型）表现**有待考量**，可能需要根据实际输出微调脚本或指令。

## 安装

在 WorkBuddy 对话框里直接对 agent 说：

> 安装这个 skill：https://github.com/mindfulnesstack/douyin-collection-skill

agent 会自动完成：克隆仓库到用户级技能目录、准备配置文件，并确认 ego-browser 技能可用（若未安装，可接着对 agent 说「安装 ego-browser 技能」，或在设置里开启浏览器控制能力）。

**ego lite 浏览器需要你手动安装**：打开 <https://lite.ego.app/> 下载并安装，然后把原浏览器的配置导入进去，即可无缝沿用原浏览器环境（含抖音登录态）。安装完成后，把 `templates/auto-config.json` 里的 `outputRoot` 改成你希望保存结果的目录（默认 `~/douyin-favorites`）；若导入后抖音仍未登录，在 ego lite 浏览器中登录目标账号。

<details>
<summary>手动安装（进阶，供无 agent 场景参考）</summary>

```bash
git clone https://github.com/mindfulnesstack/douyin-collection-skill.git \
  ~/.workbuddy/skills/douyin-favorite-extractor
cd ~/.workbuddy/skills/douyin-favorite-extractor/templates
# 已自带默认 auto-config.json；如需重置可 cp auto-config.example.json auto-config.json
# 编辑 auto-config.json，至少把 outputRoot 改成你想保存结果的目录
```

若克隆到非默认位置，设置 `DOUYIN_SKILL_DIR` 环境变量指向该目录即可；用 `batch_run_all.sh` 时会自动导出该变量。

</details>

`templates/auto-config.json` 字段说明：

| 字段 | 说明 |
|------|------|
| `count` | 每批要整理的条数（脚本会按批处理需要自动改写这个值） |
| `outputRoot` | 结果输出目录，建议绝对路径；支持 `~/` 开头（如 `~/douyin-favorites`） |
| `spaceName` | ego-browser 任务空间名称 |
| `maxRetries` | 单条视频最大重试次数 |
| `skipIds` | 顽固失败、需要跳过的视频 ID 数组 |
| `onlyKind` | 留空=视频+图文都处理；`video`=只处理视频；`note`=只处理图文 |

## 使用

直接用自然语言跟 agent 说即可，不需要手动敲命令。

**整理收藏列表**：

> 整理 30 条抖音收藏视频

> 继续整理 20 条抖音收藏

**大批量分批**（超过 15 条时 agent 会自动按每批 10 条分批、后台执行）：

> 整理 100 条抖音收藏，每 10 条一批

**只整理图文 / 只整理视频**：

> 只整理图文类的抖音收藏

**按指定视频 ID 整理**：

> 整理这几个抖音视频：<视频ID列表>

agent 加载本 Skill 后会自动调用对应脚本，完成：读收藏列表 → 跳过已整理项 → 逐条采集（AI 总结 / 图文详情全文 + 截图 + 短链）→ 保存文档 → 取消收藏 → 写失败记录。你只需在结束时查看 agent 汇报的结果和输出目录。

<details>
<summary>手动调用脚本（进阶，供调试参考）</summary>

```bash
# 自动批处理
ego-browser nodejs < "$DOUYIN_SKILL_DIR/scripts/auto_batch.mjs"

# 大批量分批（例：100 条、每批 10 条）
bash "$DOUYIN_SKILL_DIR/scripts/batch_run_all.sh" 100 10

# 按指定 ID 批处理（先填好 batch-config.json）
ego-browser nodejs < "$DOUYIN_SKILL_DIR/scripts/extract_batch.mjs"
```

> `$DOUYIN_SKILL_DIR` 默认为 `~/.workbuddy/skills/douyin-favorite-extractor`；未设置环境变量时直接用该默认路径。大批量建议后台执行（100 条约 40 分钟），日志写到输出目录。

</details>

## 输出结构

每条视频/图文是一个独立文件夹，包含 1 个 Markdown 文档 + 3 张截图：

```
douyin-favorites/
├── <标题>_<视频ID后6位>/
│   ├── <标题>_<视频ID后6位>.md
│   ├── 截图1.png
│   ├── 截图2.png
│   └── 截图3.png
├── skip-ids.txt              # 被跳过的条目
└── 处理失败记录.md            # 本批失败条目（全部成功时自动删除）
```

Markdown 文档含作者、分类、标签、分享链接、原链接、记录时间，以及 AI 总结（视频）或图文详情全文（图文）。

## 稳定性设计

- **僵尸空间清理**：每次启动清理同名残留 agent 任务空间，避免强杀后遗留的坏空间导致连锁截图超时。
- **截图局部重试**：截图失败时等待导航稳定后重试，不因单次失败重跑整条。
- **列表懒加载**：读取收藏列表前滚动到底加载全部条目，避免首屏只有少量链接时误判「收藏已耗尽」。
- **跨批重试**：失败条目没有 `.md`，会被下一批自动重新选中；最多重试 2 轮。
- **跳过名单**：顽固失败（如 AI 总结一直不生成）写入 `skip-ids.txt`，后续批次自动排除。

## 文件说明

```
douyin-collection-skill/
├── SKILL.md                       # WorkBuddy Skill 定义（含市场 frontmatter 与执行流程）
├── scripts/
│   ├── auto_batch.mjs             # 核心：读列表 + 逐条提取（视频/图文）
│   ├── batch_run_all.sh           # 大批量批处理器
│   └── extract_batch.mjs          # 按指定 ID 列表批处理
├── templates/
│   ├── auto-config.json           # 方式 A 默认运行时配置（已自带，改 outputRoot 即可）
│   ├── auto-config.example.json   # 方式 A 配置模板
│   └── batch-config.example.json  # 方式 B 配置模板
└── references/
    ├── configuration.md           # 配置字段、页面选择器、Markdown 模板与校验命令
    └── troubleshooting.md         # 稳定性设计、故障排查与版本记录
```

> 提交 WorkBuddy 技能市场时，将 `douyin-favorite-extractor/` 目录（顶层目录名与 `SKILL.md` 中的 `name` 一致，仅含 `SKILL.md`、`scripts/`、`templates/`、`references/`）打包为 zip 上传即可。

## License

MIT
