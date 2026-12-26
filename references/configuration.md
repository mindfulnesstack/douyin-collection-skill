# 配置与页面规则参考

## 配置文件

默认路径：`$DOUYIN_SKILL_DIR/templates/auto-config.json`（模板：`templates/auto-config.example.json`）。

| 字段 | 说明 |
|------|------|
| `count` | 每批要整理的条数；脚本与批处理器会按批处理需要自动改写 |
| `outputRoot` | 结果输出目录，支持 `~/` 开头（如 `~/douyin-favorites`） |
| `spaceName` | ego-browser 任务空间名称 |
| `maxRetries` | 单条最大重试次数 |
| `skipIds` | 顽固失败、需要跳过的视频 ID 数组 |
| `onlyKind` | 留空=视频+图文都处理；`video`=只处理视频；`note`=只处理图文 |

方式 B 使用 `templates/batch-config.json`（模板：`templates/batch-config.example.json`），字段为 `spaceName`、`outputRoot` 和 `videos` 数组；每项包含 `id`、`folder`、`title`、`category`。

## 关键页面选择器

- 弹窗容器：`.modal-video-container`（弹窗内同时存在当前项与推荐项两套操作栏，必须用此容器限定范围并取 DOM 中第一个操作栏）。
- 花形 AI 按钮：`.modal-video-container .rDq18SJg` 第一个子元素的中心坐标。
- AI 总结容器：`.round-answer.flower-selection-answer`，结束标记为「以上内容由AI生成，仅供参考」。
- 分享按钮：`.modal-video-container [data-e2e="video-player-share"] >> nth=0`。
- 收藏按钮：`.modal-video-container [data-e2e="video-player-collect"] >> nth=0`。
- 收藏状态：已收藏 `video-player-is-collected`；未收藏 `video-player-no-collect`。
- 图文展开按钮：`.modal-video-container` 内文字为「展开」的 button。
- 图文详情容器：`.EVDAy35S`（`innerText` 一次可取全部，滚动到底触发懒加载）；降级用「详情」标题祖先或 `overflow:auto` 长文本容器。
- 分享复制按钮文本：`复制链接`；优先从分享面板带 `alt` 属性的元素提取短链，剪贴板仅作备选。
- 短链正则：`https:\/\/v\.douyin\.com\/[A-Za-z0-9_-]+\/`，**必须包含 `-` 和 `_`**，否则会漏抓导致整理失败。

## Markdown 模板

视频：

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

图文（note）把总结章节替换为 `## 图文内容` 与详情全文；图集类视频用 `## 备注：该视频为图集类，无 AI 总结按钮` 代替总结章节。不要在单个视频文件夹内添加失败记录文件，失败记录统一放在输出根目录。

## 执行后完整性校验

```bash
ROOT=$(node -e "const c=require('$DOUYIN_SKILL_DIR/templates/auto-config.json');const os=require('os'),path=require('path');let r=String(c.outputRoot||'');if(r.startsWith('~'))r=path.join(os.homedir(),r.slice(1).replace(/^[\/\\\\]/,''));process.stdout.write(r.replace(/[\/\\\\]$/,''))")
total=$(find "$ROOT" -mindepth 1 -maxdepth 1 -type d | wc -l)
ok=$(find "$ROOT" -mindepth 2 -maxdepth 2 -type f -name "*.md" | wc -l)
# total 与 ok 应相等；输出根目录不应有「处理失败记录.md」
```
