#!/bin/sh
# Stop hook: chạy build thật + toàn bộ suite test thật trước khi agent được dừng.
# Exit 0 = cho dừng; exit 2 = chặn dừng và báo lỗi vào stderr.
# Bỏ qua kiểm tra file chưa commit khi VERIFY_ALLOW_DIRTY=1.
set -u
ROOT="${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}"
cd "$ROOT" || { echo "VERIFY FAIL: không vào được $ROOT" >&2; exit 2; }
export XAB_CHROME="${XAB_CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
mkdir -p artifacts
LOG="artifacts/verify-last.log"
: > "$LOG"
fail() { echo "VERIFY FAIL: $1" >&2; exit 2; }

if [ "${VERIFY_ALLOW_DIRTY:-0}" != 1 ]; then
  dirty="$(git status --porcelain --untracked-files=no 2>/dev/null)"
  [ -n "$dirty" ] && fail "còn file đã thay đổi chưa commit: $dirty"
fi

npm run build >>"$LOG" 2>&1 || fail "npm run build failed (xem $LOG)"
python3 userscript/build.py >>"$LOG" 2>&1 || fail "python3 userscript/build.py failed (xem $LOG)"

node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json","utf8")).version;const m=JSON.parse(fs.readFileSync("dist/manifest.json","utf8")).version;const u=JSON.parse(fs.readFileSync("dist/update.json","utf8")).version;if(p!==m||p!==u){console.error("version mismatch",p,m,u);process.exit(1)}' || fail "dist/manifest.json hoặc dist/update.json không khớp version package.json"

for t in run-adblock run-masonry-mobile run-masonry-devices run-fonts run-frame run-dialog-speed run-grid-gaps run-autoupdate; do
  echo "== test/$t.mjs" >> "$LOG"
  if node "test/$t.mjs" >> "$LOG" 2>&1; then
    echo "ok $t" >&2
  else
    fail "test/$t.mjs FAILED (đuôi log: $(tail -6 "$LOG" | tr '\n' ' '))"
  fi
done

echo "VERIFY PASS: 2 bản build + 8 suite thật; log ở $LOG" >&2
exit 0
