# Handoff — X (Twitter) masonry reader: how it was tested & fixed

Scope: the full-width masonry grid the extension makes of `x.com/home`. It lives in
**`public/x-masonry.js`** (behaviour) and **`src/content/x.css`** (layout), registered by
`manifest.config.ts`.

This doc records the exact test methodology and every root-caused fix, so the
next person can reproduce results instead of guessing.

---

## 1. Architecture facts you must know first

- **`public/x-masonry.js` is a plain classic IIFE content script**, not an ES
- **Composer mark**: `tagComposer()` in `public/x-masonry.js` tags the largest ancestor inside `[data-testid="primaryColumn"]` holding neither a timeline cell nor a `[role="tab"]` (X's toolBar has an empty `[role="tablist"]`, so stopping on a tablist halts too early); `x.css` hides `[data-fc-composer]` only under `html.fc-home`. Left nav hides via `html.fc-nav-off` (class on `<html>`), persisted in `chrome.storage.local` key `xNavHidden` (default false).
  module. It runs in the **isolated world**, so X's strict CSP does not block it.
  crxjs minifies it inline (self-contained — no dynamic `import()`), so it works
  on x.com. Verify with: the built asset in `dist/assets/x-masonry.js-*.js` is the
  whole IIFE, not a loader stub.
- **`src/content/main.ts` does NOT run on x.com.** crxjs wraps it as a module
  loader; X's CSP blocks that. So the popup's font settings never reach X through
  `main.ts`. That is why typography for X is re-implemented inside
  `x-masonry.js` (it reads `chrome.storage.local` directly and injects a
  `<style id="fc-x-type">`, re-applying on `chrome.storage.onChanged`).
- `x-masonry.js` only runs the grid on `/home` (`isHome()`). It toggles
  `html.fc-home`, which gates the home-only CSS in `x.css`; `html.fc-multi` = 2+ columns.

### The grid since 1.2.52: X's own cells, moved by CSS only
- A card IS X's live `[data-testid="cellInnerDiv"]`. Nothing is cloned, moved in the
  DOM, or clicked for the user, so every button, the ⋯ menu, video and links are X's own.
- Script writes only `--fc-x/--fc-y/--fc-h` per cell and `--fc-w` on `<html>`; `x.css`
  turns them into `transform`/`height`. Cards go to the shortest column.
- X's virtualizer (measured live 2026-12-22) measures the cell WRAPPER, sums the heights
  into each cell's `translateY`, and mounts about 2500px above and below the viewport.
  So `--fc-h` = distance to the next cell's grid offset (`base`); the content overflows.
- X measures a cell when it mounts, before our observers run. `presize()` therefore writes
  style rules keyed by the `translateY` value for known unmounted cells.
- X fills a remounted post over time (shorter, sometimes ~95px taller for a moment).
  `HOLD` keeps the known height meanwhile (fill took ~64ms live; one post came back
  3435px -> 791px for good, probably an expanded "Show more", so do not hold for long); empty cells (`x:`) are not held.
- Hidden ads (`data-xab-hidden`) keep a 1px wrapper with no content and
  `pointer-events: none`, else the wrapper covers another card's buttons.
- Use `viewWidth()` (clientWidth), not `innerWidth`: a too wide post grows `innerWidth`
  on a phone and the grid would jump to the tablet columns.
- No `:has()` in `x.css` (very slow here): `tagPosts/tagCell` set `data-fc-*` marks.
- Scroll cost, live, 4 columns at 2056px, scripted main-thread scroll: ~42ms per frame
  against ~15ms for X's single column. Our script is ~100ms per 8 screens; long frames show
  ~0ms style and 1-5ms render, and hiding the posts gives 15ms: it is painting. Tried
  without a clear gain: hiding far cards, will-change, contain, no radius/blur/video.
- Seen once, not explained: scrollY went 4287 -> 10614 by itself (0 of 8 later live runs).
- Limits: a post much taller than ~2500px can be unmounted by X while its end is still
  visible. The logged-out site serves a new client without `cellInnerDiv`; if X moves an
  account to it, the grid has nothing to work on.

---

## 2. Tests (headless, real-time video in `artifacts/`)

- `node test/run-adblock.mjs`: ad hiding.
- `node test/run-fonts.mjs`: fonts on both targets (needs network). `DIST=<folder>` and
  `USERSCRIPT=<file>` run another build.
- `node test/run-masonry-mobile.mjs`, `node test/run-masonry-devices.mjs`: the built
  userscript on `test/x-fixture.html`, a stand-in for X's virtualizer (shared code in
  `test/grid-harness.mjs`). Real mouse/tap on the button the user sees; asserts
  `isTrusted`, one hit, the right post, the menu beside ⋯, no overlap/hole/jump.
  `USERSCRIPT=<file>` runs another build: the clone grid of 1.2.51 fails them.
- `node test/run-grid-gaps.mjs`: gaps and padding on phone, foldable, tablet, desktop; no hole or
  overlap while flinging down and back, also with a late font (`lookPainted`: what is really painted).
- `node test/run-dialog-speed.mjs`: how fast a post opens in the dialog, frame by frame, with
  SIMULATED X delays (page 300ms, start 1200ms, post 400ms): blank frames, wrong post, quick
  switching, refusal, slow network, sound, focus, Back. `USERSCRIPT=<file>` runs another build.
- `node test/run-frame.mjs`: the built extension against a local HTTPS server playing
  x.com with `X-Frame-Options: deny` (needs `npm run build` first; `DIST=<folder>`).
- `node test/live-x.mjs`, `node test/live-mobile-ptr.mjs`: real x.com, READ-ONLY, need a
  logged-in profile `~/.cache/tucm-x-profile` (missing on this machine since 2026-12).
- Live measuring in the owner's browser: a tab of your own that stays visible (a hidden
  tab gets no animation frames), scroll and read only.

---

## 3. Bugs found & fixed (root cause → fix → how verified)

Rows 4–21 that speak of clones, harvest, reader or forwarded clicks describe the clone grid
removed in 1.2.52; kept as history. Ordered by when found. Each was verified on **live x.com** unless noted.

| # | Symptom | Root cause (measured) | Fix | Ver |
|---|---------|----------------------|-----|-----|
| 1 | tsc build error | `FontSettings` has no index signature; `chrome.storage.local.get(DEFAULT_SETTINGS,…)` fails TS2345 | double-cast `as unknown as Record<string,unknown>` | 1.2.5 |
| 2 | Single post pinned left, empty right | `x.css` hid nav+sidebars globally | gate home-only CSS behind `html.fc-home` | 1.2.7 |
| 3 | Font size/weight/line-height dead on X | `main.ts` CSP-blocked on X, and it only ever applied `font-family` | typography engine inside `x-masonry.js` (reads storage, injects `<style>`, re-applies on change) | 1.2.7 |
| 4 | Media blank on some cards | X lazy-assigns `<img>` `src` via IntersectionObserver on the *live* cell; a clone's IO never fires → empty `src` forever | `stripEmptyMedia()`: drop any `tweetPhoto`/`card.wrapper` with no `img[src^="http"]`; grace 2s→3.5s | 1.2.10 |
| 5 | Click card "did not open" | shipped a lightbox with **zero CSS** (invisible div) | replaced with native thread reader | 1.2.8 |
| 6 | Perf jank | harvest clicked X's inline "Show more" on **every** pass → reflowed every long tweet | removed the per-pass click | 1.2.8 |
| 7 | **Reader reloaded the page** | a synthetic anchor click is **not** intercepted by X's React Router → full navigation (verified: injected script wiped, `overlay` gone). `pushState` alone also does nothing (`threadCells` stayed home). | `history.pushState(url)` **+ `dispatchEvent(new PopStateEvent('popstate'))`** → SPA render, no reload (verified `probe` survived, `threadCells` grew) | 1.2.9 |
| 8 | Empty gutter left of nav | X centers its layout; the visible rail is a `position:fixed` `header>div>div` at left **208**, width **275**, inside a **483**-wide header box | pin the rail `left:0`; offset grid by the **rail** width (275), not the header box (483). `navWidth()` measures `header>div>div` | 1.2.11 |
| 9 | Avatars all blank | compact-card CSS set the avatar's wrapper `div:has(> Tweet-User-Avatar)` to `width:0`, collapsing the profile `<img>` (which actually has a valid `src`) | delete the compact hack; render avatars natively | 1.2.11 |
| 10 | "Hiển thị thêm" won't expand | clones are dead React; full text isn't in the clone | click X's inline "Show more" (a `<button role=button>`, no href) once per cell **before** cloning — verified it expands **in place with no navigation** (path stayed `/home`, text 279→398 chars) | 1.2.11 |
| 11 | Blank cards: gray avatar circle + big empty bordered box | X mounts the cell **shell** (text/buttons) before media/avatar even exist in the DOM; `mediaReady` saw zero `<img>`s → "ready" → instant blank clone, `incomplete[k]` never set so refill never fired. The empty box is a bare `/photo/N` anchor + aspect-ratio div (no `tweetPhoto` testid yet) | `mediaReady`: unready if `Tweet-User-Avatar` has no img, or any `a[href*="/photo/"]` has no img/bg. `stripEmptyMedia`: remove empty photo-anchor region (climb while parent holds nothing real) | 1.2.25 |
| 12 | Loaded photo still invisible in clone | X fades imgs in: inline `opacity:0`, React sets 1 on load — clone's React is dead (verified live: `complete=true, naturalWidth>0`, computed opacity 0); only the bg-image sibling div saved most photos | `eagerImgs` forces `img.style.opacity='1'` on every cloned img | 1.2.25 |
| 13 | Grid stops loading at the bottom; blind scroll left permanent blanks | (a) scroll events can't fire once `scrollTop` is pinned at max → scroll-handler-only loader starves; (b) blind one-viewport steps rushed past cells before X hydrated them | `advanceTimeline()`: park X's viewport on the first cell still missing media (skip after 2×grace) instead of blind `scrollBy`; interval also feeds while user sits near the grid bottom (`noProgress` cap 8 ticks ≈ 9.6s outlasts one grace dwell) | 1.2.25 |
| 14 | Whole card was a click target — text/media couldn't be selected/copied | `onCardClick` preventDefault'ed every click and opened the reader | only the reply (chat) icon opens the reader; anchors open in a new tab (a clone's real href would otherwise full-navigate and kill the grid); everything else is inert — text selects, images right-click save. CSS: card `cursor:auto` + `user-select:text` | 1.2.26 |
| 15 | Action buttons dead on cards (no like/repost/share menu); video unplayable | clones are dead React | forward a full synthetic pointer sequence (pointerdown→click) to the live cell's matching button (testid match, else index in `[role="group"]`), `scrollIntoView` the target first (X anchors menus to document coords — off-screen otherwise, measured top:-1513), re-clone the card 1.5s later so like state shows. Menus paint above the grid because the overlay mounts INSIDE `#layers` as an earlier sibling (a body-level z9999 overlay always beat #layers' z-0 ancestor stacking context). Loader pauses while a menu/dialog is open (background scroll drags the anchored menu off-screen). Video click → thread reader (clone `<video>` can't stream). Live cell gone → fallback reader. Verified: like toggled+reverted on live account, share menu visible+items real, video→reader→Back | 1.2.27 |
| 16 | **"Every click still jumps to detail"** (user report; 1.2.27 tests had passed) | tests used fresh cards whose live cells still existed; in real use X has **evicted** most cells (virtualized), and the button path's live-cell-missing fallback was `openReader` → every action button opened the reader | `restoreLiveCell()`: record each cell's document offset at clone time (`data-fc-y`); on action with no live cell, freeze the loader, `scrollTo` that offset and poll ≤3.2s (probe ±1 viewport for drift) — X re-renders the evicted cell, then forward the click. Reader fallback only on failed restore. `refreshCard` retries until `mediaReady` so a half-hydrated restored cell can't eat the card's images. Also `data-fc-version` on the overlay to catch stale extension loads | 1.2.28 |

| 17 | Menus opened mid-screen (anchored to live cell), not at the mouse; video click opened the reader instead of playing | X anchors `#layers [role=menu]` (inline `top/right`) to the LIVE button we forwarded to; a clone's `<video>` can never stream and the old handler just opened the thread | `moveMenuNear()`: poll ≤1s for the menu to mount, then pin it `position:fixed` at the click point, clamped on-screen (item clicks verified to survive the move — copy-link toast fired). In-card video: background service worker fetches `cdn.syndication.twimg.com/tweet-result` (page CSP/CORS block it from content-script AND page worlds — measured; host permission added), pick highest-bitrate mp4 variant (host `video.twimg.com` = allowed by X's own `media-src`), swap into the player box as `<video controls autoplay>`; muted-retry if user activation expired; `data-fc-playing` guards refill/refresh from clobbering the player; reader only as error fallback. Verified with trusted CDP input on the real packed extension: video played unmuted in-card (t 0.1→4.1s, path stayed `/home`), caret/share menus rendered at the exact click coords | 1.2.29 |

| 18 | Hover-to-play | — (feature) | dwell 250ms over a card's video → muted inline preview via the same syndication-mp4 path (muted = allowed without user activation); mouseleave pauses, re-hover resumes, click un-marks the preview so it keeps playing and native controls take over. Tweet JSON cached per id so hovering doesn't refetch. Verified with trusted CDP mouse moves: hover t2.8→5.8 muted, leave paused, click kept playing (t→10), path stayed `/home` | 1.2.30 |

> **Testing note (Chrome 150):** `--load-extension` still doesn't register content
> scripts, but launching with `--enable-unsafe-extension-debugging` and calling the
> CDP `Extensions.loadUnpacked {path: dist}` **does** — 1.2.28 was verified with the
> real packed content script (no source injection), confirmed via the overlay's
> `data-fc-version`. Login for the debug profile: inject saved cookies over CDP
> (`Storage.setCookies`, with `expires` set or they die with the browser process).

### Key measurements captured (for the next person)
- Left nav geometry @1680px: `header[role="banner"]` = 0→483; visible rail (`header>div>div`, `position:fixed`) = left 208, width 275; `primaryColumn.left` = 608.
- Avatar: `Tweet-User-Avatar img` has real `src=https://pbs.twimg.com/profile_images/…`, `complete=true` — so blanks were CSS, not lazy-loading.
- Nav method probe: `pushState+popstate` → SPA (no reload); `pushState` only → no render; synthetic `<a>` click → full reload.
- Show-more: `tweet-text-show-more-link` is `<button role=button>` (no href); click → inline expand, no nav.

---

## 4. Known limitations (not yet solved)

- **Full external link text**: X shortens the display URL (e.g.
  `github.com/cullenwebber/t…`) in the text node itself and the `href` is a
  `t.co` short link — the full URL is genuinely **not** in the page. Clicking
  still resolves correctly. To show the full URL you'd have to `fetch()` the
  `t.co` and read `response.url` (redirect), async, per link. Not done.
- **Font-family on X** depends on X's CSP allowing the Google Fonts `<link>`. If
  blocked, it silently falls back to the system font. Size/weight/line-height are
  pure CSS and always work.
- Column count scales with viewport minus nav (~275px): 2 cols @1680, 3–4 on
  wider screens.

---

## 5. How to verify a change

`node --check public/x-masonry.js`, both builds, the three fixture suites, then live
(section 2). Ship steps: `CLAUDE.md`.

| # | Symptom | Root cause (measured) | Fix | Ver |
|---|---------|----------------------|-----|-----|
| 19 | Mobile: too much padding; tablet stuck at 1 column; ⋯ / right-click / long-press menu and "Not interested" feedback lost in grid; no way back to plain X; full-height was a toggle | `colCount()` hard-coded (<800px → 1 col); `moveMenuNear` moved X's mobile bottom sheet; feedback notice replaces the LIVE cell (no article/time) so no re-clone; `stripPromotedCells` deleted any article without `<time>` | ported from the x-adblock-edge userscript fork: per-bucket column prefs `xColsMobile/xColsTablet/xColsDesktop` (popup "X grid columns"); full height always, no cap; `#fc-gridtoggle` (`xGridOff`, tick never re-mounts while off); `forwardToLive` shared by click + `contextmenu` (not on tweetText / Shift); no menu move <600px; menuitem click → MutationObserver re-clones the live cell (400ms settle, 10s); ad strip needs `User-Name` + no `<time>`; mobile padding 0 / gap 4px. Verified only on the Playwright fixture (x-adblock-edge `test/run-masonry-*.mjs`), NOT on live x.com. `test/masonry-jsdom.test.js` already failed at HEAD (ESM `require`, then `firstCard` undefined) | 1.2.37 |
| 20 | Ads ("Quảng cáo") still shown on normal X pages (owner's desktop screenshot, status page replies) | PROVEN: the owner ran 1.2.19 (`03098d0`), which had NO ad filter at all — `stripPromotedCells` first shipped in 1.2.35 (`7195967`). Real ad DOM (captured read-only 2026-11-11, `test/fixtures/live-ad-cell.html`): label "Quảng cáo" is a leaf `SPAN` OUTSIDE `User-Name`, cell has NO `<time>`, sits under `placementTracking`. (Earlier guesses "label inside User-Name" / "ad keeps a `<time>`" were WRONG.) | ONE shared `public/x-adblock.js` (document_start, both targets, unchanged): own-text label match (EN/VI) + no-`<time>` signal; MutationObserver + 1 s sweep; hides `.fc-card`/`cellInnerDiv`/`article` via `data-xab-hidden` + `data-xab-reason`. Repo renamed FontChanger → **tucm-reader**; userscript build moved here. Verified LIVE with the real `dist` extension: `node test/live-x.mjs` hid the Explee ad from the screenshot + 2 more, 0 visible labels | 1.2.38 |
| 21 | Quote with condensed media broken in the phone grid (tall empty left column, squeezed text); font list lacked Bookerly; font change "does nothing" on Android | Measured live (2 mobile cols, card 204px): X renders the quote media as a row `[testCondensedMedia thumb \| text]` sized for its ~550px column → thumb column 40px stretched full height, text indented 59px, 115px wide. Bookerly is Amazon-only (Google Fonts returns nothing). Android font bug NOT reproduced (works on fixture; no device attached) | `x.css`: `.fc-card { container-type: inline-size }` + `@container (max-width:319px)` stacks that row (live after: thumb 186px on top, text 13px indent, 162px wide; desktop 490px card keeps X's row, thumb 88px). Fonts: `Literata` + `Bookerly` (stack `'Bookerly','Literata'`, loads Literata, has Vietnamese) in panel, popup, x-masonry, main.ts. Userscript Aa panel shows the real font load result (`#xab-font-status`) as phone evidence. Live test: `node test/live-x.mjs` (read-only, logged-in profile `X_PROFILE`, default `~/.cache/tucm-x-profile`) | 1.2.39 |
| 22 | Post buttons and ⋯ in the grid laggy, heavy, not like X | cards were `cloneNode` copies; a click scrolled the hidden timeline to the live post, waited up to 3.2s, then `el.click()` (`isTrusted: false`) | grid on X's own cells (section 1); clone, harvest, click forwarding, thread reader and syndication video removed | 1.2.52 |
| 23 | Font weight did little; some fonts lost their Latin letters in the extension | Found by comparing with the older `x-adblock-edge/userscript/src/typo.js`: `loadFontLink` asked Google without `:wght@`, so only weight 400 came and bold was faked; `background.ts` inlined the first 5 files only, and Google puts Latin last (Manrope, Geologica: 6 blocks, Literata: 7); a late answer for an old font could overwrite the new one | weights per font, keep latin/latin-ext/vietnamese blocks and inline all of them, ignore late answers, no refetch per slider step, "X default" / "Site default" choice. `node test/run-fonts.mjs` | 1.2.53 |
| 24 | Inline composer stayed partly visible on live x.com; sidebar had no toggle; panel saved all five keys at once | X's toolBar holds an EMPTY [role=tablist] (no [role=tab]), so tagComposer stopped at the text box; navWidth measured the header box; panel ranges clamp and weight select blank for stored 800 | `tagComposer()` climbs inside primaryColumn stopping only at a cell or [role=tab], marks only while grid on, unmarks off; `#fc-navtoggle` (fc-nav-off, xNavHidden); panel saves only the changed key, adds missing weight option, re-reads storage on open | `node test/run-masonry-devices.mjs` (composer, composerEarly, sidebarToggle) | 1.2.54 |
| 24b | `scroll` failed 4/4, not flaky: cards below jumped 207/296px | `rec.since` was the last height change, so a cell mounted 2ms, removed, and remounted later counted unmounted time; `r.settled` became true for a card X never finished, its late image growth (144→351px) was held 1s | remount resets `rec.since` in `reconcile()`; removal sets `settled` only upward (`if (... > HOLD) r.settled = true`); accepted height resets `settled = false` in `relayout()` | `node test/run-masonry-devices.mjs` 8× in a row, all 12 cases | 1.2.54 |
| 24c | Owner saw reload, layout, grid and Aa but no sidebar button on 1.2.54 | `syncChromeUi()` hid `#fc-navtoggle` when a `BottomBar` node existed or the window was <600px, even with the left rail on screen. Which of the two hit the owner was not measured live; the live check had used DOM `.click()`, which works on a hidden button | show it when `navWidth() > 0`, or while the nav is hidden by us; check visibility before clicking in live probes | `node test/run-masonry-devices.mjs` (sidebarButtonShown) | 1.2.55 |
| 25 | Owner: open a post/article full, only strip the left and right bars, X's original page | - | CSS only: `html.fc-read` on `/<user>/status|article/<id>` hides header + sidebarColumn and centres X's column at X's own width (>=600px). Do NOT widen it there: a first try at 900px made backFromPost land on other posts (cause not measured; likely the still mounted home list reflowed) | `node test/run-masonry-devices.mjs` (readPage, backFromPost) | 1.2.56 |
| 26 | Owner wanted a real DIALOG over the grid, not a full page | - | `public/x-dialog.js` (both targets): a trusted click on a post's text, time link or empty area opens X's own page in a same-origin `<iframe>` in a `<dialog>` (x.com sends XFO SAMEORIGIN, `frame-src 'self'`). Buttons, media, quotes, profile and outside links keep X's click. x-masonry.js runs in that frame for `fc-read` + fonts only. Close: X button, Esc, backdrop, Back. Windows under 700px, or no post drawn in 12s: X's full page. NOT checked on live x.com yet | `node test/run-masonry-devices.mjs` (dialog, dialogFallback) | 1.2.57 |
| 27 | Post/article dialog never opened when logged in (page reloaded instead); article card click ignored; article narrow | X answers a logged-in frame with `X-Frame-Options: deny` (owner's console; the logged-out site sends SAMEORIGIN). X's `sw.js` has no `fetch` handler, so header rules see the response. The article card is a `role="link"` without an address, so `postUrl()` left it to X | Extension: `public/x-frame-rules.json` (declarativeNetRequest) sets the header to SAMEORIGIN, only for x.com/twitter.com frames inside x.com/twitter.com. Userscript cannot change headers: `openInPage()` shows the post with pushState/popstate (no reload) and leaves later clicks to X. `inArticleCard()` opens the card. `html.fc-article` (only when an article body is on the page, or on `/article/`) = 1800px column and dialog. NOT checked on logged-in x.com: no logged-in profile here; the article body testids (`twitterArticleReadView`, `twitterArticleRichTextView`, `longformRichTextComponent`) are from memory, not measured | `node test/run-frame.mjs` (built extension, local server sending `deny`; 1.2.59 fails it), `node test/run-masonry-devices.mjs` (articleDialog, frameDenied, readPage) | 1.2.60 |
| 28 | Owner on 1.2.60 (Air, X app, logged in): a normal post still opened as X's full page, 600px wide, no dialog | Dialog: see row 29. Width: 1.2.60 widened articles only | Width: every post and article keeps 100px free on each side (`html.fc-read`, `fc-framed` in the dialog, `data-fc-read` wrappers), never under X's 600px. Replaces the 1800px rule and `fc-article` of row 27 | `node test/run-masonry-devices.mjs` (readPage, dialog, articleDialog, backFromPost), `node test/run-frame.mjs` | 1.2.61 |
| 29 | Dialog still refused in 1.2.60/1.2.61 when logged in | Reproduced locally with the owner's exact console text: when the page's service worker fetches the frame's page, the request is `xmlhttprequest`, not `sub_frame`, so the header rule skipped it; a page the worker stored earlier keeps its `deny`. Row 27's "no `fetch` handler" was read from the logged-OUT `sw.js`. That X's logged-in worker does this is INFERRED from the owner's symptom, not measured | `x-frame-rules.json` also covers `xmlhttprequest` and `other`; on a refusal `allowCachedPages()` (x-dialog.js) rewrites stored `deny` pages to SAMEORIGIN and tries once more | `node test/run-frame.mjs`: 5 worker behaviours; 1.2.61 fails 3 of them. Logged-in x.com: owner to confirm | 1.2.62 |
| 30 | Owner: dialog too wide; Esc and a click outside must always close it | Width was the 100px margin of row 28. Esc in the frame was skipped when ANY `[role="dialog"]`/`[role="menu"]` existed, hidden drawers included, and the listeners came after X's (`document_idle`). Which of these hit the owner was not measured live | Dialog 900px, `xDialogWidth` slider in the Aa panel (600-1800); full pages keep the 100px margins. `x-dialog.js` runs at `document_start` in all frames: `onEsc()` first in line, only a VISIBLE `aria-modal`/menu wins over it; outside click decided by coordinates | `node test/run-masonry-devices.mjs` (dialog: esc, esc2, backdrop; articleDialog) | 1.2.63 |
| 31 | Two posts X joins with a vertical line landed in different columns | `place()` put every cell in the shortest column | `linksOf()` finds X's 1-3px coloured line above/below the avatar (by geometry, no class names); `rec.joined` cards go right under the previous one, touching, in both layouts. Wrappers no longer take pointer events, only their content (in rows a wrapper covered another card's buttons) | `node test/run-masonry-devices.mjs` (joinedPosts, rows). Line markup in the fixture is a stand-in, not captured live | 1.2.63 |
| 32 | Owner: auto update | Chrome never updates an extension loaded from a folder | `background.ts`: each minute read `ready.json` from its own folder, check every file of `update.json`, wait while X is in use (`x-update.js`: dialog, draft, sound, input in the last minute), `chrome.runtime.reload()`, then reload the X tabs; one try per version. Needs Developer mode ON: with it off Chrome disables the extension on reload (measured: `unsupportedDeveloperExtension`). Only works where the folder itself gets the new files: M5 (`dist/`), and the Air's own copy `/Volumes/DATA/TUCM/tucm-reader`, which `scripts/deploy.mjs` fills over ssh (`air-nb`), `ready.json` last. Proof of a reload there: Chrome rewrites `_metadata/` in that folder (its profile is not readable over ssh). A copy older than 1.2.63 has no updater: reload it ONCE by hand in chrome://extensions (2026-12-25: M5's prefs files still showed 1.2.62 in Default, 1.2.51 in Profile 1 with no Developer mode recorded) | `node test/run-autoupdate.mjs` (nothing stubbed) | 1.2.63 |
| 33 | Owner: a post opened normally on a PC is full width, hard to read; full width is for the dialog only | Measured on the owner's page (Air, logged in, 1900px): `primaryColumn` present, `html.fc-read`, `max-width: none`, 1900px wide in spite of our `width`. X's column grows past any `width`; only X's `max-width: 600px` held it (600px in 1.2.60, row 28), and row 28 removed that. That the growth is `flex-grow` is INFERRED (reproduces the numbers; `min-width` is ruled out, it would have beaten the 600px too). 1.2.64 changed only `width`, so it did nothing | `max-width: 750px` on the page, `none` in the dialog. The fixture's column now has `flex-grow: 1`; without it the suite passed the broken 1.2.64. x.com answers headless Chrome with 403, so `live-x.mjs` cannot run | `readPage` fails on 1.2.64 (1680px), passes on 1.2.65; `dialog`, `articleDialog`. Owner confirmed it on real X, 2026-12-25 | 1.2.65 |
| 34 | Owner: the open post stays blank, "must load immediately" (photo: 1177px mobile screen, white dialog) | Every click made a new frame and loaded all of X again; the frame stayed invisible until the post was drawn. Fixture, 1.2.65, ms after the click, every time: frame 2-19, page arrived ~320, X started ~1520, post drawn ~1920, shown ~2010 (~120 blank frames) | `x-dialog.js`: (1) preview: our own elements filled from the feed's post (author, text, photos, quote, article cover and title), its position learned from X's page (`learn()`); (2) one frame kept: started with a feed post while the reader rests 0.7s, kept inert, silent and outside the window when closed, moved with `replaceState` + `popstate`; readiness is the post's id, never a post of the page before; a frame whose links were followed is dropped (that also fixes Back, which 1.2.65 lost there); (3) no answer from X's router in 1.5s: full load, and from then on always; (4) a refused frame is known before the first click, the userscript remembers it for the tab. No kept frame under 700px, `deviceMemory` < 4 or data saver; dropped after 5 min in a hidden tab. Fixture now: first content 3-39ms, no blank frame; full post ~425ms (= X's own post request), same post again ~8ms, clicked before the frame is ready ~1950ms (preview meanwhile). NOT checked on real X (403 to headless): that X's router follows popstate INSIDE a frame (known only for the top page, row 7), the preview's match with X's article page, real times, and memory: the fixture's renderer grew 8MB (303 -> 311), a real X page will take far more | `node test/run-dialog-speed.mjs` (1.2.65 fails 12 of 13), `node test/run-frame.mjs` (extension, frame reused) | 1.2.66 |
| 35 | Owner: on mobile the gap between the grid items is too large | The owner's screen is about 847px wide (the 899/1177 dialog in his photo is `100vw - 200px`), so it got the desktop's 10px gap and 16px side padding; under 600px it was 4px and 8px. Hidden ads and kept heights add nothing at rest. While flinging back two older faults showed: (a) a card X is still filling was drawn short in its kept place (a hole up to 236px until its photo came); (b) heights remembered from before the reading font arrived were held for 1s on cards that came back taller: cards overlapped 14-24px (late font forced: 203 of 1920 samples on 1.2.65) | Any touch screen (`pointer: coarse`): 4px both ways, 8px side padding, 6px (was 12) under the buttons, 8px corners; buttons and text keep their size, desktop unchanged. (a) `data-fc-filling`: outline drawn at the kept height (paint only); (b) `unsettle()` on a new font or text size (0 of 1920). The 12px under the buttons comes from X's class on that column in a captured post, its value from memory; NOT checked on the owner's device | `node test/run-grid-gaps.mjs` (1.2.65 fails 6 of 7) | 1.2.67 |
| 36 | Owner (photo): profile page (@user) was not in the grid; on a phone the floating buttons sat in a horizontal row at the bottom-right and covered X's bottom controls | Screenshot: `public/x-masonry.js` mounted the grid only on `/home` and `/`; `#fc-fabbar` was `flex-direction: row` at `bottom: 8px` on phones. Profile pages use the same `cellInnerDiv` list, so the same grid applies once `isHome()` accepts `/user` (reserved X routes and `/user/status|article/<id>` stay plain) | `x-masonry.js`: `isHome()` also accepts a username path except X's own routes; `syncChromeUi()` shows the grid toggle there too. `x.css`: phones/touch screens get `#fc-fabbar` as a vertical column on the right edge, `bottom: 76px` + safe area; `placeFabBar()` keeps that padding and lifts further over X's `BottomBar`. NOT checked on real X/profile or the owner's phone: no logged-in profile here | `node test/run-masonry-devices.mjs` (profile, backFromPost), `node test/run-masonry-mobile.mjs` (fabbarStrip); `run-fonts.mjs` now loads the unpacked extension via CDP `Extensions.loadUnpacked` (newer Chrome dropped `--load-extension`) | 1.2.68 |
| 37 | Owner: the quote box padding is still too much | X pads its quote box 12px; our grid card/reading column and the dialog preview kept that (preview explicitly had 12px). Not measured on real X: X's quote padding value is from memory/class, no capture here | `x.css`: quote box (`[data-fc-quote]`) padding 8px on grid pages and post/article pages, 6px on phone/touch; dialog preview `.fc-pv-quote` padding 8px (6px phone/touch) | `node test/run-masonry-mobile.mjs` (quotes: quotePad 6px); all other suites pass | 1.2.69 |
