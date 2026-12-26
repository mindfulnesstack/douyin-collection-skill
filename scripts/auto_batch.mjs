// 抖音收藏视频/图文自动批处理：清理残留空间 → 读列表 → 提取（截图局部重试）→ 失败重试，一次完成。
// 用法：ego-browser nodejs < .../auto_batch.mjs
// 配置：templates/auto-config.json（count / outputRoot / spaceName / maxRetries / skipIds / onlyKind）
// 说明：通过 stdin 执行时 __dirname 无效，配置路径由 DOUYIN_SKILL_DIR 环境变量指定，
//       默认 ~/.workbuddy/skills/douyin-favorite-extractor；从技能市场安装到其他目录时请先导出该变量。
// v2 优化：1) 启动清理同名残留 agent 空间，避免复用坏空间导致连锁截图超时；
//         2) 截图局部重试 + 导航稳定等待，避免整条视频因单次截图失败全盘重来；
//         3) 错误详情截断，输出紧凑；4) 大批量用 batch_run_all.sh 分批。
// v2.3：新增图文（note）支持。

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const SKILL_DIR =
  process.env.DOUYIN_SKILL_DIR ||
  path.join(os.homedir(), ".workbuddy", "skills", "douyin-favorite-extractor");
const CONFIG_PATH = path.join(SKILL_DIR, "templates", "auto-config.json");
let cfg;
try {
  cfg = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
} catch (e) {
  throw new Error(
    `读取配置失败：${CONFIG_PATH}\n请先确认 templates/auto-config.json 存在（可从 templates/auto-config.example.json 复制），并导出 DOUYIN_SKILL_DIR 指向本技能安装目录。`,
  );
}
// 输出根目录：建议填绝对路径；支持 ~ 开头自动展开为用户主目录
const rawOutput = String(cfg.outputRoot || "");
const OUTPUT_ROOT = (rawOutput.startsWith("~")
  ? path.join(os.homedir(), rawOutput.slice(1).replace(/^[/\\]/, ""))
  : rawOutput
).replace(/[/\\]$/, "");
const COUNT = Math.max(1, Number(cfg.count) || 10);
const MAX_RETRIES = Math.max(1, Number(cfg.maxRetries) || 2);
const SPACE_NAME = String(cfg.spaceName || "抖音自动批处理");
// 可选：只处理指定类型（note=图文 / video=视频），不填则两类都处理
const ONLY_KIND = String(cfg.onlyKind || "");
// 顽固失败视频白名单：AI 总结始终不生成等硬失败，跳过以免每批反复占用名额、浪费 60s×重试
const SKIP_IDS = new Set((cfg.skipIds || []).map(String));
const SKIP_FILE = `${OUTPUT_ROOT}/skip-ids.txt`;
// 读取跨批次累积的跳过 ID（运行时跳过的视频会写入此文件，下批自动生效）
try {
  const skipText = await fs.readFile(SKIP_FILE, "utf8");
  for (const line of skipText.split("\n")) {
    const m = line.trim().match(/^(\d{10,})/);
    if (m) SKIP_IDS.add(m[1]);
  }
} catch (e) {
  // 文件不存在，忽略
}
if (!OUTPUT_ROOT) throw new Error("auto-config.json 缺少 outputRoot");
await fs.mkdir(OUTPUT_ROOT, { recursive: true });

const errText = (e) => String(e?.message || e).replace(/\s+/g, " ").slice(0, 220);

// 0) 关键修复：清理上一次异常退出遗留的同名 agent 任务空间。
// 被强杀的批次不会执行 finish()，残留空间处于卡死状态；若复用会导致所有截图超时。
try {
  const spaces = await listTaskSpaces();
  for (const s of spaces) {
    if (s.ownership === "agent" && s.name === SPACE_NAME) {
      try {
        const stale = await taskSpace(s.id);
        await stale.finish({ keep: [] });
      } catch (e) {
        // 空间可能已被回收，忽略
      }
    }
  }
} catch (e) {
  console.log(JSON.stringify({ phase: "warn", msg: "清理残留空间失败", error: errText(e) }));
}

// 已整理视频的 ID：扫描输出目录下每个文件夹的 .md 里的"原视频"链接
async function loadDoneIds() {
  const ids = new Set();
  const entries = await fs.readdir(OUTPUT_ROOT, { withFileTypes: true });
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const mdPath = `${OUTPUT_ROOT}/${e.name}/${e.name}.md`;
    try {
      const text = await fs.readFile(mdPath, "utf8");
      const m = text.match(/https:\/\/www\.douyin\.com\/(?:video|note)\/(\d+)/);
      if (m) ids.add(m[1]);
    } catch (e) {
      // 文件夹尚未生成 md，视为未处理
    }
  }
  return ids;
}

const doneIds = await loadDoneIds();

// 标题清洗：去掉播放量前缀和话题标签，生成文件夹名/文档标题
function cleanTitle(raw) {
  let t = String(raw || "").trim();
  t = t.replace(/^[\d.]+(万|亿)?\s+/, "");
  t = t.replace(/#\S+/g, "").trim();
  t = t.replace(/[\\/:*?"<>|]/g, "").replace(/\s+/g, " ").trim();
  return t.slice(0, 60) || "未命名视频";
}
function guessCategory(title) {
  if (/美食|吃|餐|菜|饭|餐厅/.test(title)) return "美食探店、生活记录";
  if (/滑雪|运动|健身|教学/.test(title)) return "运动教学、技能";
  if (/科幻|悬疑|恐怖|电影|解说|剧|导演|反转/.test(title)) return "影视解说、悬疑";
  return "视频整理";
}

const task = await taskSpace(SPACE_NAME);
const page = task.page("p1");

// 截图局部重试：主框架导航未 committed 时 captureScreenshot 会超时 15s。
// 先等导航稳定，失败则短暂等待重试，避免整条视频因单次截图失败而全盘重来。
async function shot(path) {
  let last = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await page.screenshot({ path });
      return;
    } catch (e) {
      last = e;
      try {
        await page.waitForLoadState("domcontentloaded", { timeout: 5000 });
      } catch (e2) {
        // 页面可能已稳定，忽略
      }
      await page.waitForTimeout(700);
    }
  }
  throw last || new Error("截图失败");
}

// 1) 读取收藏列表
await page.goto(
  "https://www.douyin.com/user/self?from_tab_name=main&showTab=favorite_collection",
  { waitUntil: "domcontentloaded", timeout: 60000 },
);
await page.waitForSelector('a[href*="/video/"]', { timeout: 30000 });
await page.waitForTimeout(1500);

// 关键：收藏列表是懒加载的，首屏只渲染部分视频。滚动到底部让更多视频加载，
// 直到链接数稳定或达到上限，否则会误判"收藏已耗尽"。
// 收藏列表混有视频（/video/）和图文（/note/）两类，需同时读取
const countLinks = () =>
  page.evaluate(() => {
    const s = new Set();
    for (const a of document.querySelectorAll('a[href*="/video/"], a[href*="/note/"]')) {
      const m = (a.getAttribute("href") || "").match(/\/(video|note)\/(\d+)/);
      if (m) s.add(m[2]);
    }
    return s.size;
  });
let lastCount = 0;
for (let i = 0; i < 12; i += 1) {
  const n = await countLinks();
  if (n === lastCount || n >= 60) break;
  lastCount = n;
  await page.mouse.wheel(0, 4000, { label: "滚动加载收藏列表" });
  await page.waitForTimeout(1000);
}

const allItems = await page.evaluate(() => {
  const out = [];
  const seen = new Set();
  for (const a of document.querySelectorAll('a[href*="/video/"], a[href*="/note/"]')) {
    const m = (a.getAttribute("href") || "").match(/\/(video|note)\/(\d+)/);
    if (!m || seen.has(m[2])) continue;
    seen.add(m[2]);
    const title = (a.innerText || a.getAttribute("title") || "")
      .trim()
      .replace(/\s+/g, " ");
    out.push({ id: m[2], kind: m[1], rawTitle: title });
    if (out.length >= 60) break;
  }
  return out;
});

const fresh = allItems
  .filter((it) => !doneIds.has(it.id) && !SKIP_IDS.has(it.id))
  .filter((it) => !ONLY_KIND || it.kind === ONLY_KIND)
  .slice(0, COUNT);
const statuses = [];
console.log(
  JSON.stringify({
    phase: "list",
    listTotal: allItems.length,
    alreadyDone: allItems.filter((it) => doneIds.has(it.id) || SKIP_IDS.has(it.id)).length,
    skipped: allItems.filter((it) => SKIP_IDS.has(it.id)).length,
    toProcess: fresh.length,
  }),
);

// 2) 逐条提取（含重试）
for (const v of fresh) {
  const title = cleanTitle(v.rawTitle);
  const folder = `${title}_${v.id.slice(-6)}`;
  const category = guessCategory(title);
  const outDir = `${OUTPUT_ROOT}/${folder}`;
  const status = { id: v.id, folder, ok: false, attempts: 0, error: "" };

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    status.attempts = attempt;
    status.error = "";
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

      await shot(`${outDir}/截图1.png`);

      let summary = "";
      let galleryText = "";
      const isGallery = v.kind === "note";

      if (isGallery) {
        // 图文（note）：点击左下角"展开"，抓取右侧"详情"面板的文本（可能多屏，滚动到底）
        const expandBtn = await page.evaluate(() => {
          const m = document.querySelector(".modal-video-container");
          const b = [...m.querySelectorAll("button")].find(
            (el) => (el.textContent || "").trim() === "展开",
          );
          if (!b) return null;
          const r = b.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        });
        if (!expandBtn) throw new Error("图文未找到展开按钮");
        await page.mouse.click(expandBtn.x, expandBtn.y, { label: "点击展开图文详情" });
        await page.waitForTimeout(1200);
        await shot(`${outDir}/截图2.png`);

        // 抓详情文本：优先 .EVDAy35S（含全部文本），降级到"详情"标题祖先 / overflow:auto 长文本容器。
        // 同时滚动该容器到底，触发可能的懒加载，取最长一次结果。
        galleryText = await page.evaluate(async () => {
          const m = document.querySelector(".modal-video-container");
          const pick = () => {
            let el = m.querySelector(".EVDAy35S");
            if (!el) {
              const dt = [...m.querySelectorAll("*")].find(
                (x) => x.children.length === 0 && (x.textContent || "").trim() === "详情",
              );
              let p = dt?.parentElement;
              for (let i = 0; p && i < 4 && (p.innerText || "").length < 200; i += 1) p = p.parentElement;
              el = p;
            }
            if (!el) {
              el = [...m.querySelectorAll("*")]
                .filter((x) => {
                  const t = x.innerText || "";
                  return t.length > 200 && x.children.length < 12 && /auto|scroll/.test(getComputedStyle(x).overflowY);
                })
                .sort((a, b) => (a.innerText || "").length - (b.innerText || "").length)[0];
            }
            return el;
          };
          const el = pick();
          if (!el) return "";
          let best = (el.innerText || "").trim();
          for (let i = 0; i < 12; i += 1) {
            const before = el.scrollTop;
            el.scrollTop = el.scrollHeight;
            await new Promise((r) => setTimeout(r, 250));
            const cur = (el.innerText || "").trim();
            if (cur.length > best.length) best = cur;
            if (el.scrollTop <= before) break;
          }
          return best;
        });
        await page.waitForTimeout(300);
        await shot(`${outDir}/截图3.png`);
        if (!galleryText || galleryText.length < 20) throw new Error("图文详情文本为空");
      } else {
        // 视频：检测右侧花形 AI 按钮
        const flowerBox = await page.evaluate(() => {
          const bar = document.querySelector(".modal-video-container .rDq18SJg");
          const r = bar?.firstElementChild?.getBoundingClientRect();
          return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
        });
        if (!flowerBox) throw new Error("未找到右侧花形 AI 按钮");
        await page.mouse.click(flowerBox.x, flowerBox.y, { label: "点击AI按钮" });
        await page.waitForTimeout(500);
        await shot(`${outDir}/截图2.png`);

        // AI 总结等不到就跳过该视频（不再重试整条），抛特殊错误由外层捕获
        try {
          await page.waitForFunction(
            () => {
              const el = document.querySelector(".round-answer.flower-selection-answer");
              return el && (el.innerText || "").includes("以上内容由AI生成，仅供参考");
            },
            undefined,
            { timeout: 30000 },
          );
        } catch (e) {
          const skipErr = new Error("AI总结超时，跳过");
          skipErr.skip = true;
          throw skipErr;
        }
        await page.waitForTimeout(400);
        await shot(`${outDir}/截图3.png`);
        summary = await page.evaluate(
          () =>
            document.querySelector(".round-answer.flower-selection-answer")?.innerText.trim() || "",
        );
      }

      await page.click(
        'loc=css:.modal-video-container [data-e2e="video-player-share"] >> nth=0',
        { label: "打开分享面板" },
      );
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
      if (!shareUrl) {
        try {
          await page.click('text="复制链接"', { label: "点击复制链接" });
          await page.waitForTimeout(500);
        } catch (e) {
          // 按钮尚未出现，继续读剪贴板
        }
        for (let i = 0; i < 20 && !shareUrl; i += 1) {
          const txt = await page.evaluate(async () => {
            try {
              return await navigator.clipboard.readText();
            } catch (e) {
              return "";
            }
          });
          const m = txt.match(/https:\/\/v\.douyin\.com\/[A-Za-z0-9_-]+\//);
          if (m) shareUrl = m[0];
          else await page.waitForTimeout(500);
        }
      }
      if (!shareUrl) throw new Error("未获取到分享短链");

      const recordTime = new Date().toLocaleString("zh-CN", { hour12: false });
      const origUrl = `https://www.douyin.com/${v.kind === "note" ? "note" : "video"}/${v.id}`;
      const mdLines = [
        `# ${title}`,
        `- 作者：${meta.author || "未识别"}`,
        `- 分类：${category}`,
        `- 标签：${meta.tags || "未识别"}`,
        `- 分享链接：${shareUrl}`,
        `- 原${v.kind === "note" ? "图文" : "视频"}：${origUrl}`,
        `- 记录时间：${recordTime}`,
        "- 截图：[1](截图1.png) [2](截图2.png) [3](截图3.png)",
        "",
      ];
      if (isGallery) {
        mdLines.push(
          "## 图文内容",
          "",
          "> 来源：点击左下角「展开」后右侧详情页全文（已滚动到底采集）",
          "",
          galleryText,
          "",
        );
      } else {
        mdLines.push("## 抖音 AI 总结", "", summary, "");
      }
      const md = mdLines.join("\n");
      await fs.writeFile(`${outDir}/${folder}.md`, md, "utf8");

      let collectAfter = meta.collectState;
      if (meta.collectState === "video-player-is-collected") {
        await page.click(
          'loc=css:.modal-video-container [data-e2e="video-player-collect"] >> nth=0',
          { label: "取消收藏" },
        );
        await page.waitForTimeout(900);
        collectAfter = await page.evaluate(
          () =>
            document
              .querySelector('.modal-video-container [data-e2e="video-player-collect"]')
              ?.getAttribute("data-e2e-state") || null,
        );
      }

      Object.assign(status, {
        ok: true,
        isGallery,
        author: (meta.author || "").replace(/\s+/g, " ").trim(),
        shareUrl,
        recordTime,
        summaryLength: summary.length,
        galleryTextLength: galleryText.length,
        collectBefore: meta.collectState,
        collectAfter,
      });
      break;
    } catch (e) {
      status.error = errText(e);
      if (e.skip) {
        // AI 总结出不来：立即跳过，不再重试整条
        status.skipped = true;
        try {
          await fs.appendFile(SKIP_FILE, `${v.id}  ${title}  （${e.message}）\n`, "utf8");
        } catch (e2) {}
        break;
      }
      if (attempt < MAX_RETRIES) {
        await page.waitForTimeout(1000);
      } else {
        // 所有重试都失败（截图/弹窗/短链等）：标记为跳过，避免每批反复选中拖垮批次
        status.skipped = true;
        try {
          await fs.appendFile(SKIP_FILE, `${v.id}  ${title}  （重试${MAX_RETRIES}次仍失败：${e.message}）\n`, "utf8");
        } catch (e2) {}
      }
    }
  }
  statuses.push(status);
  console.log(JSON.stringify({ phase: "video", ...status }));
}

// 3) 汇总 + 失败记录
const failures = statuses.filter((s) => !s.ok);
const failPath = `${OUTPUT_ROOT}/处理失败记录.md`;
if (failures.length) {
  await fs.writeFile(
    failPath,
    ["# 抖音收藏视频处理失败记录", ""]
      .concat(failures.map((f) => `- 视频 ${f.id}（${f.folder}）：${f.error}`))
      .concat([""]).join("\n"),
    "utf8",
  );
} else {
  try {
    await fs.unlink(failPath);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
}

console.log(
  JSON.stringify({
    phase: "done",
    total: statuses.length,
    succeeded: statuses.filter((s) => s.ok).length,
    failed: failures.length,
    detail: statuses.map((s) => ({
      id: s.id,
      ok: s.ok,
      attempts: s.attempts,
      author: s.author || "",
      shareUrl: s.shareUrl || "",
      summaryLength: s.summaryLength || 0,
      isGallery: !!s.isGallery,
      galleryTextLength: s.galleryTextLength || 0,
      collect: s.collectBefore ? `${s.collectBefore}->${s.collectAfter}` : "",
      error: s.error,
    })),
  }),
);

await task.finish({ keep: [] });
