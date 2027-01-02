# ⚠️ ALWAYS BUMP + BUILD EVERYTHING + COMMIT + PUSH + DEPLOY — IMMEDIATELY, NEVER ASK. (owner rule, 2026-11-14: never leave changed files uncommitted) Every code change, every time. Non-negotiable. See "Ship on finish" below.

# 🚨 CRITICAL — ONE SOURCE, TWO TARGETS (owner rule, 2026-11-11)

This repo (TUCM Reader, github.com/chungminhtu/tucm-reader) is the ONLY home of
the X code. It ships the SAME code to two targets:

1. **Chrome extension** (crxjs, `npm run build` → `dist/`, `release/*.zip`).
2. **Tampermonkey userscript** for phones/Edge mobile (`python3 userscript/build.py`
   → `userscript/dist/x-masonry.user.js`, served at
   NetBird `http://minhtu-m5max-64gb.netbird.selfhosted:7445/x-masonry.user.js` and
   LAN `http://<IP>:7446/x-masonry.user.js`; installed copies update themselves from the GitHub release
   (`@updateURL` = `releases/latest/download/x-masonry.user.js`, owner 2026-12-29: every release must carry that file). IP = `ipconfig getifaddr en0`; DHCP changes it).

Shared files — the ONLY copies. Both targets load them UNCHANGED (no string surgery):

| File | What |
|------|------|
| `public/x-adblock.js` | ad hiding: label scan + no-`<time>` signal, active MutationObserver + 1 s sweep, hides with `data-xab-hidden` (never `.remove()`) — on EVERY x.com page, grid or not |
| `public/x-masonry.js` | masonry grid on X's own cells, columns, button bar, grid on/off |
| `public/x-panel.js` | Aa settings panel (font, size, weight, line height, letter spacing, columns) — shared, loaded after x-masonry.js |
| `public/x-dialog.js` | click on a post opens X's own post page in a dialog (same-origin frame) |
| `public/x-dang-xem.js` | "Đáng xem": star button + list of posts worth reading; switch `xDangXem` in the popup and the Aa panel, off by default. Model side is extension only (`src/shared/ai.ts`); its private address and the owner's taste are in `dang-xem.local` (ignored by git), which `scripts/deploy.mjs` copies to the owner's own builds only |
| `public/x-dich.js` | every post on X in Vietnamese, always on: what X leaves untranslated goes to the owner's model (`viet()` in `src/shared/ai.ts`). Extension with `dang-xem.local` only; elsewhere it turns itself off |
| `public/x-mo-het.js` | long posts open by themselves: presses X's "Show more", the only X button it may press |
| `src/content/x.css` | grid layout |

Userscript-only glue: `userscript/shim.js` (chrome.* → GM_*), `userscript/update.js` (updates itself on refresh, also with no
script manager; every release must also carry `latest.js` and `x-masonry.update.js`, made by `scripts/deploy.mjs`).

**Every change to any shared file MUST, in the same commit:**

1. Bump `version` in `package.json`.
2. `npm run build` AND `python3 userscript/build.py` (commit `userscript/dist/x-masonry.user.js`).
3. Run ALL test suites (headless, real-time video): `node test/run-adblock.mjs`,
   `node test/run-masonry-mobile.mjs`, `node test/run-masonry-devices.mjs`,
   `node test/run-fonts.mjs`, `node test/run-frame.mjs`, `node test/run-dialog-speed.mjs`, `node test/run-grid-gaps.mjs`,
   `node test/run-panel-outside.mjs`, `node test/run-media-viewer.mjs`,
   `node test/run-userscript-update.mjs`, `node test/run-sites.mjs`, `node test/run-dang-xem.mjs`, `node test/run-dich.mjs`, `node test/run-mo-het.mjs`,
   `node test/run-autoupdate.mjs` (5 minutes, real one-minute alarm; run it in parallel).
   When X itself is involved, also `node test/live-x.mjs` (real x.com, READ-ONLY, logged-in
   test profile `~/.cache/tucm-x-profile`; never click X controls or post).
4. Commit + push.

NEVER edit a copy of this code anywhere else (the old copy in
`/Volumes/DATA/TOOLS/x-adblock-edge/masonry-tampermonkey` was removed; that repo only
points here). NEVER fix one target only.

# Project rules — tucm-reader

## Ship on finish (ALWAYS — never ask)

When any code change is finished, ALWAYS do this automatically, without asking:

1. Bump the `version` in `package.json` (the crxjs manifest reads it).
2. `npm run build` (and `python3 userscript/build.py` — see CRITICAL above).
3. `git commit` the changed source (not the unrelated pre-existing
   `package-lock.json` unless asked).
4. `git push`.
5. DEPLOY at once (all the way): `node scripts/deploy.mjs`, only after ALL suites pass. It links
   `tucm-reader-<version>.zip` and `tucm-reader-latest.zip` in `/Volumes/DATA/TOOLS/x-adblock-edge/dist`
   publishes the public GitHub release (fixed link for any machine:
   `https://github.com/chungminhtu/tucm-reader/releases/latest/download/tucm-reader.zip`),
   and writes `dist/ready.json`: the owner's Chrome on this Mac loads `dist/` itself and then
   updates by itself within about a minute. Every build deletes `ready.json`, so an untested
   build is not picked up; run deploy again after any rebuild.
   Then check `curl` of NetBird `:7445` and LAN `:7446` shows the new version.

Build EVERY target on every change: `npm run build` AND `python3 userscript/build.py`.
Never end a turn with modified tracked files (`git status --short` must be clean of `M` lines).
Stage by name, `git commit -- <paths>`; other sessions share this repo.

The user does not want to be asked each time. "bump build and commit push always."

## X (Twitter) masonry reader

- Behaviour lives in `public/x-masonry.js` (a plain classic content script — CSP
  exempt, isolated world). Layout in `src/content/x.css`. `src/content/main.ts`
  is CSP-blocked on x.com, so X typography is re-implemented inside
  `x-masonry.js`.
- The grid IS X's own `cellInnerDiv` cells, positioned with CSS only (`HANDOFF.md`
  section 1). NEVER clone or move X's nodes, and never forward or simulate a click
  (owner rule, 2026-12-22): X's buttons must stay X's. ONE exception (owner, 2027-01-02): `public/x-mo-het.js`
  presses X's "Show more" on a post; no other button, ever.
- Tests: `test/run-masonry-*.mjs` (fixture), `test/live-*.mjs` (real x.com, read-only).
