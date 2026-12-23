// Background service worker - fetches Google Fonts CSS and converts font URLs to data URIs to bypass CSP

// Google puts the Latin blocks last, so drop the scripts we do not read instead of
// taking the first few files.
const KEEP_SUBSETS = new Set(['latin', 'latin-ext', 'vietnamese']);

function keepSubsets(css: string): string {
  const blocks = [...css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*(@font-face\s*\{[^}]*\})/g)]
    .filter((m) => KEEP_SUBSETS.has(m[1]))
    .map((m) => m[2]);
  return blocks.length ? blocks.join('\n') : css;
}

async function toDataUri(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Font file failed: ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:font/woff2;base64,${btoa(binary)}`;
}

async function convertFontUrlsToDataUris(css: string): Promise<string> {
  let result = keepSubsets(css);
  const urls = [...new Set([...result.matchAll(/url\((https:[^)]+\.woff2)\)/g)].map((m) => m[1]))];
  await Promise.all(urls.map(async (url) => {
    try {
      const data = await toDataUri(url);
      result = result.split(url).join(data);
    } catch {
      // The original URL stays in the CSS
    }
  }));
  return result;
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'FETCH_FONT_CSS') {
    const fontUrl = message.fontUrl;

    // Use async function to properly handle the promise
    (async () => {
      try {
        const response = await fetch(fontUrl);

        if (!response.ok) {
          throw new Error(`Font fetch failed: ${response.status} ${response.statusText}`);
        }

        let css = await response.text();

        // Convert font file URLs to data URIs to bypass CSP
        css = await convertFontUrlsToDataUris(css);

        sendResponse({ success: true, css });
      } catch (error) {
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    })();

    return true; // Keep channel open for async response
  }

  return false;
});


// Auto update. The extension is loaded from a folder, so Chrome never updates it: once a
// minute, look in that folder for a released build (scripts/deploy.mjs writes ready.json
// after the tests), reload the extension, then the X tabs, which still run the old scripts.
const X_TABS = { url: ['https://x.com/*', 'https://twitter.com/*'] };

async function readOwn(file: string) {
  return (await fetch(chrome.runtime.getURL(file), { cache: 'no-store' })).json();
}

async function xInUse(): Promise<boolean> {
  const tabs = await chrome.tabs.query(X_TABS);
  // No answer = a tab without our script (asleep or older): nothing to disturb.
  const answers = await Promise.all(tabs.map((t) => chrome.tabs.sendMessage(t.id!, { type: 'X_BUSY' }, { frameId: 0 }).catch(() => false)));
  return answers.some(Boolean);
}

async function checkUpdate(): Promise<void> {
  try {
    const { version } = await readOwn('ready.json');
    if (version === chrome.runtime.getManifest().version) return;
    const { updateTried } = await chrome.storage.local.get('updateTried');
    if (updateTried === version) return; // reloaded for it before: never loop
    const info = await readOwn('update.json');
    if (info.version !== version) return;
    for (const f of info.files) if (!(await fetch(chrome.runtime.getURL(f), { cache: 'no-store' })).ok) return;
    if (await xInUse()) return;
    await chrome.storage.local.set({ updateTried: version, updateReloadTabs: true });
    chrome.runtime.reload();
  } catch {
    // no released build in the folder, or it is being written: next minute
  }
}

async function startAutoUpdate(): Promise<void> {
  const { updateReloadTabs } = await chrome.storage.local.get('updateReloadTabs');
  if (updateReloadTabs) {
    await chrome.storage.local.remove('updateReloadTabs');
    for (const t of await chrome.tabs.query(X_TABS)) if (!t.discarded) chrome.tabs.reload(t.id!);
  }
  if (!(await chrome.alarms.get('update'))) chrome.alarms.create('update', { periodInMinutes: 1 });
}

chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'update') checkUpdate(); });
startAutoUpdate();
