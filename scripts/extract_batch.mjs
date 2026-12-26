// 批量提取抖音收藏视频信息。配置路径由 DOUYIN_SKILL_DIR 环境变量指定，
// 默认 ~/.workbuddy/skills/douyin-favorite-extractor。
const fs = await import("node:fs/promises");
const os = await import("node:os");
const path = await import("node:path");

const SKILL_DIR =
  process.env.DOUYIN_SKILL_DIR ||
  path.join(os.homedir(), ".workbuddy", "skills", "douyin-favorite-extractor");
const CONFIG_PATH = path.join(SKILL_DIR, "templates", "batch-config.json");

let config;
try {
  config = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
} catch (e) {
  throw new Error(
    `读取配置失败：${CONFIG_PATH}\n请先复制 templates/batch-config.example.json 为 templates/batch-config.json 并填写，同时导出 DOUYIN_SKILL_DIR 指向本技能安装目录。`,
  );
}

if (!Array.isArray(config.videos) || config.videos.length === 0) {
  throw new Error("config.videos 不能为空");
}

// 输出根目录支持 ~ 展开为用户主目录
const rawOutput = String(config.outputRoot || "");
config.outputRoot = (
  rawOutput.startsWith("~")
    ? path.join(os.homedir(), rawOutput.slice(1).replace(/^[/\\]/, ""))
    : rawOutput
).replace(/[/\\]$/, "");

const task = await taskSpace(config.spaceName || "抖音收藏批量提取");
const page = task.page("p1");
const statuses = [];

for (const v of config.videos) {
  if (!v.id || !v.folder || !v.title) {
    statuses.push({ id: v.id || "未知", ok: false, error: "缺少 id / folder / title" });
    continue;
  }

  const outDir = `${config.outputRoot.replace(/\/$/, "")}/${v.folder}`;
  try {
    await fs.mkdir(outDir, { recursive: true });
    await page.goto(
      `https://www.douyin.com/user/self?from_tab_name=main&modal_id=${v.id}&showTab=favorite_collection`,
      { waitUntil: "domcontentloaded", timeout: 60000 },
    );
    await page.waitForSelector(".modal-video-container", { timeout: 30000 });
    await page.waitForTimeout(1200);

    const meta = await page.evaluate(() => {
      const modal = document.querySelector(".modal-video-container");
      const authorEl = modal.querySelector('[data-e2e="feed-video-nickname"]');
      const tags = [...modal.querySelectorAll('a[href*="/search/"]')]
        .map((a) => (a.innerText || "").trim())
        .filter((t) => t.startsWith("#"))
        .filter((t, i, arr) => arr.indexOf(t) === i)
        .join(" ");
      const collect = modal.querySelector('[data-e2e="video-player-collect"]');
      return {
        author: (authorEl?.innerText || "").trim(),
        tags,
        collectState: collect?.getAttribute("data-e2e-state") || null,
      };
    });

    await page.screenshot({ path: `${outDir}/截图1.png` });

    const flowerBox = await page.evaluate(() => {
      const bar = document.querySelector(".modal-video-container .rDq18SJg");
      const r = bar?.firstElementChild?.getBoundingClientRect();
      return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
    });
    if (!flowerBox) throw new Error("未找到右侧花形 AI 按钮");
    await page.mouse.click(flowerBox.x, flowerBox.y, { label: "点击花形AI按钮" });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${outDir}/截图2.png` });

    await page.waitForFunction(() => {
      const el = document.querySelector(".round-answer.flower-selection-answer");
      return el && (el.innerText || "").includes("以上内容由AI生成，仅供参考");
    }, undefined, { timeout: 60000 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${outDir}/截图3.png` });

    const summary = await page.evaluate(
      () => document.querySelector(".round-answer.flower-selection-answer")?.innerText.trim() || "",
    );
    if (!summary) throw new Error("AI 总结为空");
    const recordTime = new Date().toLocaleString("zh-CN", { hour12: false });

    await page.click('loc=css:.modal-video-container [data-e2e="video-player-share"] >> nth=0', {
      label: "点击分享按钮",
    });
    let shareUrl = "";
    for (let i = 0; i < 60 && !shareUrl; i += 1) {
      shareUrl = await page.evaluate(() => {
        const text = [...document.querySelectorAll("[alt]")]
          .map((el) => el.getAttribute("alt") || "")
          .find((t) => t.includes("v.douyin.com"));
        const m = text?.match(/https:\/\/v\.douyin\.com\/[A-Za-z0-9_-]+\//);
        return m ? m[0] : "";
      });
      if (!shareUrl) await page.waitForTimeout(500);
    }
    if (shareUrl) {
      await page.click('text="复制链接"', { label: "点击复制链接" });
    } else {
      // 备选：先点击"复制链接"按钮写入剪贴板，再读取剪贴板短链
      try {
        await page.click('text="复制链接"', { label: "点击复制链接" });
        await page.waitForTimeout(500);
      } catch (e) {
        // 按钮可能尚未出现，继续轮询剪贴板
      }
      for (let i = 0; i < 20 && !shareUrl; i += 1) {
        const shareText = await page.evaluate(async () => {
          try {
            return await navigator.clipboard.readText();
          } catch (e) {
            return "";
          }
        });
        const shareMatch = shareText.match(/https:\/\/v\.douyin\.com\/[A-Za-z0-9_-]+\//);
        if (shareMatch) shareUrl = shareMatch[0];
        else await page.waitForTimeout(500);
      }
    }
    if (!shareUrl) throw new Error("未获取到分享短链");

    const collectBefore = meta.collectState;
    let collectAfter = collectBefore;

    const md = [
      `# ${v.title}`,
      `- 作者：${meta.author || "未识别"}`,
      `- 分类：${v.category || "未分类"}`,
      `- 标签：${meta.tags || "未识别"}`,
      `- 分享链接：${shareUrl}`,
      `- 原视频：https://www.douyin.com/video/${v.id}`,
      `- 记录时间：${recordTime}`,
      "- 截图：[1](截图1.png) [2](截图2.png) [3](截图3.png)",
      "",
      "## 抖音 AI 总结",
      "",
      summary,
      "",
    ].join("\n");
    await fs.writeFile(`${outDir}/${v.folder}.md`, md, "utf8");

    let cancelError = null;
    if (collectBefore === "video-player-is-collected") {
      try {
        await page.click('loc=css:.modal-video-container [data-e2e="video-player-collect"] >> nth=0', {
          label: "取消收藏",
        });
        await page.waitForTimeout(900);
        collectAfter = await page.evaluate(
          () =>
            document
              .querySelector('.modal-video-container [data-e2e="video-player-collect"]')
              ?.getAttribute("data-e2e-state") || null,
        );
      } catch (e) {
        cancelError = String(e?.message || e);
      }
    }

    if (cancelError) {
      statuses.push({
        id: v.id,
        ok: false,
        folder: v.folder,
        error: `整理完成但取消收藏失败：${cancelError}`,
        collectBefore,
        collectAfter,
      });
    } else {
      statuses.push({
        id: v.id,
        ok: true,
        folder: v.folder,
        author: meta.author,
        shareUrl,
        recordTime,
        summaryLength: summary.length,
        collectBefore,
        collectAfter,
        files: 4,
        mdFile: `${v.folder}.md`,
      });
    }
  } catch (e) {
    statuses.push({ id: v.id, ok: false, folder: v.folder, error: String(e?.message || e) });
  }
}

const failures = statuses.filter((s) => !s.ok);
const failPath = `${config.outputRoot.replace(/\/$/, "")}/处理失败记录.md`;
if (failures.length) {
  const failMd = [
    "# 抖音收藏视频处理失败记录",
    "",
    ...failures.map((f) => `- 视频 ${f.id}（${f.folder || "无文件夹"}）：${f.error}`),
    "",
  ].join("\n");
  await fs.writeFile(failPath, failMd, "utf8");
} else {
  try {
    await fs.unlink(failPath);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}

console.log(JSON.stringify(statuses, null, 2));
