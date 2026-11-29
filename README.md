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

1. **WorkBuddy** 桌面客户端，并安装 **ego-browser** 技能（浏览器自动化能力）。
2. 抖音网页版已登录（eco-browser 使用的浏览器配置中）。
3. Node.js（WorkBuddy 自带）和 Bash。

## 安装

把本仓库克隆到 WorkBuddy 的用户级技能目录：

```bash
git clone https://github.com/mindfulnesstack/douyin-collection-skill.git \
  ~/.workbuddy/skills/douyin-favorite-extractor
```

如果克隆到了别的位置，设置环境变量告诉脚本：

```bash
export DOUYIN_SKILL_DIR="/你的/路径/douyin-favorite-extractor"
```

准备配置文件：

```bash
cd ~/.workbuddy/skills/douyin-favorite-extractor/assets
cp auto-config.example.json auto-config.json
# 编辑 auto-config.json，至少把 outputRoot 改成你想保存结果的目录
```

`auto-config.json` 字段说明：

| 字段 | 说明 |
|------|------|
| `count` | 每批要整理的条数（脚本会按批处理需要自动改写这个值） |
| `outputRoot` | 结果输出目录，建议绝对路径；支持 `~/` 开头（如 `~/douyin-favorites`） |
| `spaceName` | ego-browser 任务空间名称 |
| `maxRetries` | 单条视频最大重试次数 |
| `skipIds` | 顽固失败、需要跳过的视频 ID 数组 |
| `onlyKind` | 留空=视频+图文都处理；`video`=只处理视频；`note`=只处理图文 |

## 使用

### 方式 A：自动批处理（整理当前收藏列表）

修改 `assets/auto-config.json` 的 `count` 为想要的数量，然后执行：

```bash
ego-browser nodejs < "$DOUYIN_SKILL_DIR/scripts/auto_batch.mjs"
# 若未设 DOUYIN_SKILL_DIR，把 $DOUYIN_SKILL_DIR 换成 ~/.workbuddy/skills/douyin-favorite-extractor
```

脚本自动完成：读收藏列表 → 跳过已整理项 → 逐条采集 → 保存文档与截图 → 取消收藏 → 写失败记录。

### 方式 A2：大批量分批（推荐 >15 条）

```bash
bash "$DOUYIN_SKILL_DIR/scripts/batch_run_all.sh" <总条数> <批大小> [日志名]
# 例：整理 100 条，每批 10 条
bash "$DOUYIN_SKILL_DIR/scripts/batch_run_all.sh" 100 10
```

建议后台执行（100 条约 40 分钟），日志会写到输出目录。

### 方式 B：按指定视频 ID 整理

复制 `assets/batch-config.example.json` 为 `assets/batch-config.json`，填入视频 ID 和文件夹名，然后：

```bash
ego-browser nodejs < "$DOUYIN_SKILL_DIR/scripts/extract_batch.mjs"
```

在 WorkBuddy 里，你也可以直接对助手说「整理 N 条抖音收藏」「继续整理抖音收藏」，助手加载本 Skill 后会自动调用以上脚本。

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
├── SKILL.md                       # WorkBuddy Skill 定义与执行流程
├── scripts/
│   ├── auto_batch.mjs             # 核心：读列表 + 逐条提取（视频/图文）
│   ├── batch_run_all.sh           # 大批量批处理器
│   └── extract_batch.mjs          # 按指定 ID 列表批处理
└── assets/
    ├── auto-config.example.json   # 方式 A 配置模板
    └── batch-config.example.json  # 方式 B 配置模板
```

## License

MIT
