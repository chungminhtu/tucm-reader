#!/bin/sh
# Stop hook: chạy build thật + suite test thật trước khi agent được dừng.
# Exit 0 = cho dừng; exit 2 = chặn dừng và báo lỗi vào stderr.
# Bỏ qua kiểm tra file chưa commit khi VERIFY_ALLOW_DIRTY=1.
# VERIFY_FULL=1: luôn chạy cả 9 suite (kể cả run-autoupdate).
# VERIFY_BASE=<ref>: đổi mốc diff để thử (mặc định HEAD~1).
# Chỉ chạy test suite khi diff đụng code (public/, src/, userscript/,
# manifest.config.ts, package.json); còn lại chỉ build + kiểm version.
set -u
ROOT="${CLAUDE_PROJECT_DIR:-$(dirname "$0")/../..}"
cd "$ROOT" || { echo "VERIFY FAIL: không vào được $ROOT" >&2; exit 2; }
export XAB_CHROME="${XAB_CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
mkdir -p artifacts
LOG="artifacts/verify-last.log"
: > "$LOG"

# npm run build deletes dist/ready.json; build.py rewrites userscript/dist with a
# timestamp line. Keep both and undo the timestamp-only change when tests pass.
READY_BAK="artifacts/.ready.json.bak"
US_BAK="artifacts/.userscript.js.bak"
US_FILE="userscript/dist/x-masonry.user.js"
if [ -f dist/ready.json ]; then cp dist/ready.json "$READY_BAK"; else rm -f "$READY_BAK"; fi
if [ -f "$US_FILE" ]; then cp "$US_FILE" "$US_BAK"; else rm -f "$US_BAK"; fi
RESTORE_US=1

restore_us() {
  [ "$RESTORE_US" = 1 ] && [ -f "$US_BAK" ] && cp "$US_BAK" "$US_FILE"
  rm -f "$US_BAK"
}
restore_ready() {
  if [ -f "$READY_BAK" ]; then
    bakv="$(node -e 'const fs=require("fs");try{console.log(JSON.parse(fs.readFileSync(process.argv[1],"utf8")).version||"")}catch(e){}' "$READY_BAK" 2>/dev/null || true)"
    pkgv="$(node -p "require('./package.json').version" 2>/dev/null || true)"
    # the build also dropped the owner's model for "Đáng xem" (scripts/deploy.mjs)
    [ "$bakv" = "$pkgv" ] && [ -f dang-xem.local ] && node scripts/own.mjs
    [ "$bakv" = "$pkgv" ] && cp "$READY_BAK" dist/ready.json
    rm -f "$READY_BAK"
  fi
}
fail() { echo "VERIFY FAIL: $1" >&2; rm -f "$READY_BAK"; restore_us; exit 2; }

if [ "${VERIFY_ALLOW_DIRTY:-0}" != 1 ]; then
  dirty="$(git status --porcelain --untracked-files=no 2>/dev/null)"
  [ -n "$dirty" ] && fail "còn file đã thay đổi chưa commit: $dirty"
fi

# Decide before building: build.py rewrites userscript/dist with a timestamp, which
# would otherwise make every run look like a code change.
BASE="${VERIFY_BASE:-$(git rev-parse --verify HEAD~1 2>/dev/null || true)}"
FULL="${VERIFY_FULL:-0}"
HEAD_HASH="$(git rev-parse HEAD 2>/dev/null || true)"
PASS_MARK="artifacts/.verify-pass-head"
CODE_DIFF=1
if [ "$FULL" != 1 ] && [ -n "$BASE" ] && ! git diff --name-only "$BASE" -- public src userscript manifest.config.ts package.json | grep -q .; then
  CODE_DIFF=0
fi
# Same HEAD, clean tree, already passed the suites in an earlier stop: skip them.
if [ "$CODE_DIFF" = 1 ] && [ "$FULL" != 1 ] && [ -n "$HEAD_HASH" ] && [ -f "$PASS_MARK" ] \
  && [ "$(cat "$PASS_MARK" 2>/dev/null)" = "$HEAD_HASH" ] \
  && [ -z "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]; then
  CODE_DIFF=0
fi

npm run build >>"$LOG" 2>&1 || fail "npm run build failed (xem $LOG)"
python3 userscript/build.py >>"$LOG" 2>&1 || fail "python3 userscript/build.py failed (xem $LOG)"

# Built userscript must match the committed one except the @version timestamp.
# A real code difference means the agent did not commit the rebuilt userscript:
# leave the fresh build in place so the dirty check asks for it on the next stop.
if [ -f "$US_BAK" ] && ! cmp -s "$US_BAK" "$US_FILE"; then
  grep -v '^// @version' "$US_BAK" > artifacts/.us-a.txt
  grep -v '^// @version' "$US_FILE" > artifacts/.us-b.txt
  if ! cmp -s artifacts/.us-a.txt artifacts/.us-b.txt; then
    RESTORE_US=0
    rm -f artifacts/.us-a.txt artifacts/.us-b.txt
    fail "userscript/dist/x-masonry.user.js khác bản build — cần commit bản build mới"
  fi
  rm -f artifacts/.us-a.txt artifacts/.us-b.txt
fi

node -e 'const fs=require("fs");const p=JSON.parse(fs.readFileSync("package.json","utf8")).version;const m=JSON.parse(fs.readFileSync("dist/manifest.json","utf8")).version;const u=JSON.parse(fs.readFileSync("dist/update.json","utf8")).version;if(p!==m||p!==u){console.error("version mismatch",p,m,u);process.exit(1)}' || fail "dist/manifest.json hoặc dist/update.json không khớp version package.json"

if [ "$CODE_DIFF" = 0 ]; then
  restore_us
  restore_ready
  echo "VERIFY PASS: 2 bản build + version khớp (bỏ test suite vì diff không đụng code hoặc HEAD này đã PASS trước đó); log ở $LOG" >&2
  exit 0
fi

# run-autoupdate is 5 minutes: run it only when the diff touches updater code, or VERIFY_FULL=1.
[ -z "$BASE" ] && FULL=1
if [ "$FULL" != 1 ] && [ -n "$BASE" ] && git diff --name-only "$BASE" -- public/x-update.js src/background.ts manifest.config.ts public/update.js src/content/x-update.js | grep -q .; then
  FULL=1
fi
SUITES="run-adblock run-masonry-mobile run-masonry-devices run-fonts run-frame run-dialog-speed run-grid-gaps run-userscript-update run-sites run-dang-xem run-dich run-mo-het"
[ "$FULL" = 1 ] && SUITES="$SUITES run-autoupdate"

for t in $SUITES; do
  echo "== test/$t.mjs" >> "$LOG"
  if node "test/$t.mjs" >> "$LOG" 2>&1; then
    echo "ok $t" >&2
  else
    fail "test/$t.mjs FAILED (đuôi log: $(tail -6 "$LOG" | tr '\n' ' '))"
  fi
done

restore_us
restore_ready
if [ -n "$HEAD_HASH" ] && [ -z "$(git status --porcelain --untracked-files=no 2>/dev/null)" ]; then printf '%s' "$HEAD_HASH" > "$PASS_MARK"; fi
if [ "$FULL" = 1 ]; then echo "VERIFY PASS: 2 bản build + 9 suite thật (có autoupdate); log ở $LOG" >&2; else echo "VERIFY PASS: 2 bản build + 8 suite thật (bỏ autoupdate vì diff không đụng updater); log ở $LOG" >&2; fi
exit 0
