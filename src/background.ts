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

