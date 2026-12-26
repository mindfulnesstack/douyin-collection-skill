#!/bin/bash
# 抖音收藏视频：大批量分批处理器（放在 skill/scripts 下，任何对话均可复用）
# 用法：bash batch_run_all.sh <总条数> [批大小=10] [日志名]
# 示例：bash batch_run_all.sh 100 10
#       bash batch_run_all.sh 20 10 test20
# 每批调用 auto_batch.mjs（其自身已内置：清理残留空间 + 截图局部重试）。
# 本脚本额外负责：分批循环、失败跨批重试、汇总日志、始终保留整批进度。
# 定位脚本所在目录（本文件由 bash 直接执行，BASH_SOURCE 有效）
SELF_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SKILL_DIR="${DOUYIN_SKILL_DIR:-$(cd "$SELF_DIR/.." && pwd)}"
# Git Bash 下把 /e/... 转成 Windows 可识别的 E:/...，供 node require 使用
if command -v cygpath >/dev/null 2>&1; then
  SKILL_DIR="$(cygpath -m "$SKILL_DIR")"
fi
export DOUYIN_SKILL_DIR="$SKILL_DIR"
CONFIG="$SKILL_DIR/templates/auto-config.json"
SCRIPT="$SKILL_DIR/scripts/auto_batch.mjs"
if [ ! -f "$CONFIG" ]; then
  echo "缺少配置文件：$CONFIG（可从 templates/auto-config.example.json 复制并填写 outputRoot）" >&2
  exit 1
fi
ROOT=$(node -e "const c=require(process.argv[1]);const os=require('os'),path=require('path');let r=String(c.outputRoot||'');if(r.startsWith('~'))r=path.join(os.homedir(),r.slice(1).replace(/^[\/\\\\]/,''));process.stdout.write(r.replace(/[\/\\\\]$/,''))" "$CONFIG")
TOTAL=${1:-100}
BATCH=${2:-10}
LOGNAME=${3:-"batch_$(date +%Y%m%d_%H%M%S)"}
LOG="$ROOT/${LOGNAME}.log"

set_count() {
  node -e "const f=require('fs');const p=process.argv[1];const c=JSON.parse(f.readFileSync(p));c.count=Number(process.argv[2]);f.writeFileSync(p,JSON.stringify(c,null,2));" "$CONFIG" "$1"
}

echo "开始批量整理 目标=$TOTAL 批大小=$BATCH $(date '+%Y-%m-%d %H:%M:%S')" > "$LOG"
total_succ=0
batch=0
remaining=$TOTAL

while [ "$remaining" -gt 0 ]; do
  batch=$((batch+1))
  this_batch=$BATCH
  if [ "$remaining" -lt "$BATCH" ]; then this_batch=$remaining; fi
  set_count "$this_batch"
  echo "=== 第 $batch 批 (count=$this_batch) ===" >> "$LOG"

  out=$(ego-browser nodejs < "$SCRIPT" 2>&1)
  echo "$out" | grep -E '"phase":"(list|done)"' >> "$LOG"

  list_line=$(echo "$out" | grep '"phase":"list"' | tail -1)
  done_line=$(echo "$out" | grep '"phase":"done"' | tail -1)

  if [ -z "$done_line" ]; then
    echo "第 $batch 批执行异常（无 done 输出），本批计入未完成" >> "$LOG"
    remaining=$((remaining - this_batch))
    continue
  fi

  toproc=$(echo "$list_line" | grep -o '"toProcess":[0-9]*' | cut -d: -f2)
  succ=$(echo "$done_line" | grep -o '"succeeded":[0-9]*' | cut -d: -f2)
  fail=$(echo "$done_line" | grep -o '"failed":[0-9]*' | cut -d: -f2)
  total_succ=$((total_succ + succ))
  echo "第 $batch 批: 可处理=$toproc 成功=$succ 失败=$fail 累计成功=$total_succ" >> "$LOG"
  remaining=$((remaining - succ))

  if [ "${toproc:-0}" -lt "$this_batch" ]; then
    echo "可用视频不足（toProcess=$toproc < $this_batch），提前结束" >> "$LOG"
    break
  fi

  # 跨批重试失败条目：失败的视频无 md，会被自动重新选中；最多重试 2 轮
  retry=0
  while [ "${fail:-0}" -gt 0 ] && [ $retry -lt 2 ]; do
    retry=$((retry+1))
    set_count "$fail"
    echo "--- 第 $batch 批重试 (第 $retry 轮, count=$fail) ---" >> "$LOG"
    out=$(ego-browser nodejs < "$SCRIPT" 2>&1)
    echo "$out" | grep -E '"phase":"(list|done)"' >> "$LOG"
    done_line=$(echo "$out" | grep '"phase":"done"' | tail -1)
    if [ -n "$done_line" ]; then
      succ2=$(echo "$done_line" | grep -o '"succeeded":[0-9]*' | cut -d: -f2)
      fail=$(echo "$done_line" | grep -o '"failed":[0-9]*' | cut -d: -f2)
      total_succ=$((total_succ + succ2))
      remaining=$((remaining - succ2))
      echo "重试成功=$succ2 仍失败=$fail 累计成功=$total_succ" >> "$LOG"
    else
      echo "重试执行异常（无 done 输出）" >> "$LOG"
      break
    fi
  done
done

echo "=== 完成 ===" >> "$LOG"
echo "总成功整理=$total_succ 目标=$TOTAL" >> "$LOG"
echo "结束时间 $(date '+%Y-%m-%d %H:%M:%S')" >> "$LOG"
echo "LOG_PATH=$LOG"
