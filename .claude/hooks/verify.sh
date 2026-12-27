#!/bin/sh
# Stop hook: chạy build thật + suite test thật trước khi agent được dừng.
# Exit 0 = cho dừng; exit 2 = chặn dừng và báo lỗi vào stderr.
# Bỏ qua kiểm tra file chưa commit khi VERIFY_ALLOW_DIRTY=1.
# VERIFY_FULL=1: luôn chạy cả run-autoupdate (5 phút).
set -u
ROOT="${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}"
cd "$ROOT" || { echo "VERIFY FAIL: không vào được $ROOT" >&2; exit 2; }
export XAB_CHROME="${XAB_CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
mkdir -p artifacts
LOG="artifacts/verify-last.log"
: > "$LOG"
fail() { echo "VERIFY FAIL: $1" >&2; rm -f artifacts/.ready.json.bak; exit 2; }

# npm run build deletes dist/ready.json; keep it and restore it when the build+tests pass.
READY_BAK="artifacts/.ready.json.bak"
if [ -f dist/ready.json ]; then cp dist/ready.json "$READY_BAK"; else rm -f "$READY_BAK"; fi

if [ "${VERIFY_ALLOW_DIRTY:-0}" != 1 ]; then
  dirty="$(git status --porcelain --untracked-files=no 2>/dev/null)"
  [ -n "$dirty" ] && fail "còn file đã thay đổi chưa commit: $dirty"
fi

npm run build >>"$LOG" 2>&1 || fail "npm run build failed (xem $LOG)"
python3 userscript/build.py >>"$LOG" 2>&1 || fail "python3 userscript/build.py failed (xem $LOG)"

node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json","utf8")).version;const m=JSON.parse(fs.readFileSync("dist/manifest.json","utf8")).version;const u=JSON.parse(fs.readFileSync("dist/update.json","utf8")).version;if(p!==m||p!==u){console.error("version mismatch",p,m,u);process.exit(1)}' || fail "dist/manifest.json hoặc dist/update.json không khớp version package.json"

# run-autoupdate is 5 minutes: run it only when the diff touches updater code, or VERIFY_FULL=1.
FULL="${VERIFY_FULL:-0}"
BASE="$(git rev-parse --verify HEAD~1 2>/dev/null || true)"
[ -z "$BASE" ] && FULL=1
if [ "$FULL" != 1 ] && [ -n "$BASE" ] && git diff --name-only "$BASE" -- public/x-update.js src/background.ts manifest.config.ts public/update.js src/content/x-update.js | grep -q .; then
  FULL=1
fi
SUITES="run-adblock run-masonry-mobile run-masonry-devices run-fonts run-frame run-dialog-speed run-grid-gaps"
[ "$FULL" = 1 ] && SUITES="$SUITES run-autoupdate"

for t in $SUITES; do
  echo "== test/$t.mjs" >> "$LOG"
  if node "test/$t.mjs" >> "$LOG" 2>&1; then
    echo "ok $t" >&2
  else
    fail "test/$t.mjs FAILED (đuôi log: $(tail -6 "$LOG" | tr '\n' ' '))"
  fi
done

if [ -f "$READY_BAK" ]; then
  bakv="$(node -e 'const fs=require("fs");try{console.log(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).version||"")}catch(e){}' "$READY_BAK" 2>/dev/null || true)"
  pkgv="$(node -p "require('./package.json').version" 2>/dev/null || true)"
  [ "$bakv" = "$pkgv" ] && cp "$READY_BAK" dist/ready.json
  rm -f "$READY_BAK"
fi
if [ "$FULL" = 1 ]; then echo "VERIFY PASS: 2 bản build + 8 suite thật (có autoupdate); log ở $LOG" >&2; else echo "VERIFY PASS: 2 bản build + 7 suite thật (bỏ autoupdate vì diff không đụng updater); log ở $LOG" >&2; fi
exit 0
