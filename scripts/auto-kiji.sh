#!/bin/bash
# 毎朝の自動実行の入口。launchd（com.nonoka.auto-kiji）から動く。
#   scripts/auto-kiji.sh            … 関門を通ったら公開する
#   DRY_RUN=1 scripts/auto-kiji.sh  … 関門の検査まで。マージしない
# Discord の Webhook は ~/.config/nonoka/discord.env の DISCORD_WEBHOOK_URL。URL はログにも画面にも出さない。

# launchd から動くと PATH が短いので、node・npm・claude・vercel・git の場所を入れる
export PATH="/usr/local/bin:$HOME/.local/bin:/usr/bin:/bin:/usr/sbin:/sbin"

REPO="$HOME/Projects/nonoka-blog"
LOGDIR="$HOME/Library/Logs/nonoka-auto-kiji"
LOG="$LOGDIR/$(date +%Y-%m-%d).log"
LOCK="/tmp/auto-kiji.lock"
ENVFILE="$HOME/.config/nonoka/discord.env"
LIMIT=3600   # 60分
mkdir -p "$LOGDIR"

log() { echo "[$(date '+%F %T')] $*" >> "$LOG"; }

# Discord に送る（2,000字まで）。URL は表示しない
send() {
  local msg="$1"
  if [ "${DRY_RUN:-}" = "1" ]; then msg="［DRY_RUN］
$msg"; fi
  log "送る文：
$msg"
  if [ ! -f "$ENVFILE" ]; then log "Discord：$ENVFILE がないので送らなかった"; return; fi
  local url; url=$(grep -E '^DISCORD_WEBHOOK_URL=' "$ENVFILE" | head -1 | cut -d= -f2- | tr -d '"'"'"' \r')
  if [ -z "$url" ]; then log "Discord：DISCORD_WEBHOOK_URL が空なので送らなかった"; return; fi
  local body; body=$(MSG="$msg" python3 -c 'import json,os; m=os.environ["MSG"]; m=m if len(m)<=2000 else m[:1990]+"\n…（省略）"; print(json.dumps({"content":m}))')
  local code; code=$(printf '%s' "$body" | curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' --data-binary @- "$url" 2>>"$LOG")
  log "Discord：HTTP $code"
}

cd "$REPO" || { log "リポジトリがない"; exit 1; }

# 1. 止める印
if [ -e docs/STOP ]; then log "docs/STOP があるので終わる"; exit 0; fi

# 2. ロック（2時間より古いロックは、前回の残りとみなして外す）
if [ -d "$LOCK" ] && [ -n "$(find "$LOCK" -maxdepth 0 -mmin +120 2>/dev/null)" ]; then rmdir "$LOCK" 2>/dev/null; fi
if ! mkdir "$LOCK" 2>/dev/null; then log "ほかの実行が動いているので終わる"; exit 0; fi
trap 'rmdir "$LOCK" 2>/dev/null' EXIT

log "開始（DRY_RUN=${DRY_RUN:-0}）"

# 3. main を最新にする。作業中の変更が残っていたら何もしない（docs/ などの未追跡は対象外）
if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  log "作業中の変更あり：$(git status --porcelain --untracked-files=no | tr '\n' ' ')"
  send "【保留】
保留の理由：作業中の変更あり（$(git branch --show-current) ブランチ）"
  exit 0
fi
if ! { git switch main && git pull --ff-only; } >> "$LOG" 2>&1; then
  send "【保留】
保留の理由：git switch main / git pull に失敗（ログ：$LOG）"
  exit 0
fi

# 4. /kiji-auto を動かす（60分で止める。macOS に timeout がないので、見張りのループで）
PROMPT="/kiji-auto"
[ "${DRY_RUN:-}" = "1" ] && PROMPT="/kiji-auto 今日は DRY_RUN。関門を通ってもマージしない"
OUT="$LOGDIR/$(date +%Y-%m-%d-%H%M%S).out"
START=$(date +%s)
claude -p "$PROMPT" --permission-mode dontAsk --output-format text > "$OUT" 2>> "$LOG" &
PID=$!
TIMEDOUT=0
while kill -0 "$PID" 2>/dev/null; do
  if [ $(( $(date +%s) - START )) -ge $LIMIT ]; then
    TIMEDOUT=1
    pkill -TERM -P "$PID" 2>/dev/null; kill -TERM "$PID" 2>/dev/null
    sleep 10; kill -KILL "$PID" 2>/dev/null
    break
  fi
  sleep 15
done
wait "$PID" 2>/dev/null; RC=$?
ELAPSED=$(( $(date +%s) - START ))
log "claude 終了：終了コード $RC、${ELAPSED}秒、出力 $OUT"
cat "$OUT" >> "$LOG"

if [ $TIMEDOUT = 1 ]; then
  send "【保留】
保留の理由：時間切れ（60分。ログ：$(basename "$LOG")）"
  exit 0
fi

# 5. 結果（【公開】【保留】【何もしなかった】で始まる部分）を送る
RESULT=$(awk '/^【(公開|保留|何もしなかった)】/{f=1} f' "$OUT")
if [ -n "$RESULT" ]; then
  send "$RESULT
（${ELAPSED}秒）"
elif grep -qx 'STOP' "$OUT"; then
  log "STOP"
else
  # 6. 結果が出なかった
  send "【保留】
保留の理由：エラー（ログ：$(basename "$LOG")、終了コード $RC）"
fi
