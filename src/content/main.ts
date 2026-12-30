// FontChanger - Apply custom fonts and typography settings on Reddit

import type { FeatureKey, FeatureToggles, FontSettings } from '../shared/types'
import { DEFAULT_SETTINGS } from '../shared/constants'
import { normalizeSettings, isDomainAllowed } from '../shared/utils'

let typographyStyleElement: HTMLStyleElement | null = null;
let fontsPreloaded = false;

const FONT_FALLBACK = 'Lexend Deca';
const REQUEST_TIMEOUT_MS = 10_000;

// Map font names to Google Fonts API names
const FONT_MAP: Record<string, string> = {
  'Lexend Deca': 'Lexend+Deca:wght@100..900',
  'Poppins': 'Poppins:wght@100;200;300;400;500;600;700;800;900',
  'Outfit': 'Outfit:wght@100..900',
  'Urbanist': 'Urbanist:wght@100..900',
  'Figtree': 'Figtree:wght@300..900',
  'Plus Jakarta Sans': 'Plus+Jakarta+Sans:wght@200..800',
  'DM Sans': 'DM+Sans:wght@400;500;600;700',
  'Manrope': 'Manrope:wght@200..800',
  'Rubik': 'Rubik:wght@300..900',
  'Tilt Neon': 'Tilt+Neon',
  'Alata': 'Alata',
  'Zalando Sans': 'Zalando+Sans:wght@200..900',
  'Geologica': 'Geologica:wght@100..900',
  'Readex Pro': 'Readex+Pro:wght@160..700',
  'Literata': 'Literata:wght@200..900',
  // Bookerly is Amazon-only (not on Google Fonts): load Literata as the fallback.
  'Bookerly': 'Literata:wght@200..900',
};

const COMMENT_EXPANSION_TEXTS = ['more replies', 'view more comments', 'continue this thread'];
const COMMENT_BUTTON_SELECTOR = 'shreddit-comment, [data-testid*="comment"], .Comment, [class*="comment"]';
const DROPDOWN_SELECTOR = '[role="menu"], [role="listbox"], [data-testid*="menu"], [data-testid*="dropdown"]';
const NAVIGATION_SELECTOR = 'header, nav, [role="navigation"], [data-testid*="search"], [data-testid*="header"], form[action*="search"]';
const AD_SELECTORS = ['[data-testid="ad-slot"]', '[data-testid="promoted"]', '[id*="ad"]', '[id*="promo"]', '[class*="Promoted"]', 'a[href*="/promoted/"]', 'iframe[src*="ads"]'];
const STATIC_REMOVAL_SELECTORS = ['[data-testid="seeker-action-row"]', '[data-testid="action-row"]'];

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function getFontQuery(fontFamily: string): string {
  return FONT_MAP[fontFamily] || FONT_MAP[FONT_FALLBACK];
}

function getFontStyleId(fontFamily: string): string {
  return `fontchanger-font-style-${fontFamily.replace(/\s+/g, '-').toLowerCase()}`;
}

async function waitForFontsReady(): Promise<void> {
  if (document.fonts?.ready) {
    await document.fonts.ready;
  } else {
    await delay(100);
  }
}

async function fetchFontCss(fontUrl: string, timeoutMs = REQUEST_TIMEOUT_MS): Promise<string> {
  if (!chrome.runtime?.sendMessage) {
    throw new Error('Chrome runtime not available');
  }

  return new Promise<string>((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new Error(`Timeout waiting for background script response (${timeoutMs}ms)`));
    }, timeoutMs);

    chrome.runtime.sendMessage(
      { type: 'FETCH_FONT_CSS', fontUrl },
      (response) => {
        clearTimeout(timeout);

        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
          return;
        }

        if (!response?.success || !response.css) {
          reject(new Error(response?.error || 'No CSS received from background script'));
          return;
        }

        resolve(response.css);
      }
    );
  });
}


function isStorageAvailable(): boolean {
  try {
    return typeof chrome !== 'undefined' && 
           typeof chrome.storage !== 'undefined' && 
           typeof chrome.storage.local !== 'undefined';
  } catch {
    return false;
  }
}

async function waitForStorage(maxRetries = 10, delayMs = 100): Promise<boolean> {
  for (let i = 0; i < maxRetries; i++) {
    if (isStorageAvailable()) {
      return true;
    }
    await delay(delayMs);
  }
  return false;
}

async function getSettings(): Promise<FontSettings> {
  // Wait for storage to be available
  const storageReady = await waitForStorage();
  if (!storageReady) {
    return DEFAULT_SETTINGS;
  }

  return new Promise((resolve) => {
    try {
      if (!isStorageAvailable()) {
        resolve(DEFAULT_SETTINGS);
        return;
      }

      chrome.storage.local.get(DEFAULT_SETTINGS as unknown as Record<string, unknown>, (result) => {
        if (chrome.runtime.lastError) {
          // Use default settings instead of rejecting
          resolve(DEFAULT_SETTINGS);
          return;
        }
        resolve(normalizeSettings(result as Partial<FontSettings>));
      });
    } catch {
      // Use default settings instead of rejecting
      resolve(DEFAULT_SETTINGS);
    }
  });
}

async function loadFont(fontFamily: string): Promise<void> {
  if (!document.head) return;

  const fontStyleId = getFontStyleId(fontFamily);
  const existingStyle = document.getElementById(fontStyleId);
  if (existingStyle) {
    await waitForFontsReady();
    return;
  }

  const fontUrl = `https://fonts.googleapis.com/css2?family=${getFontQuery(fontFamily)}&display=swap`;

  try {
    const css = await fetchFontCss(fontUrl);
    const style = document.createElement('style');
    style.id = fontStyleId;
    style.textContent = css;
    document.head.appendChild(style);

    await waitForFontsReady();
  } catch (error) {
    throw error instanceof Error ? error : new Error(String(error));
  }
}

async function loadAllFonts(): Promise<void> {
  if (!document.head || fontsPreloaded) return;

  fontsPreloaded = true;

  await Promise.all(
    Object.keys(FONT_MAP).map(async (fontFamily) => {
      const fontStyleId = getFontStyleId(fontFamily);
      if (document.getElementById(fontStyleId)) return;

      const fontUrl = `https://fonts.googleapis.com/css2?family=${getFontQuery(fontFamily)}&display=swap`;

      try {
        const css = await fetchFontCss(fontUrl);
        const style = document.createElement('style');
        style.id = fontStyleId;
        style.textContent = css;
        document.head?.appendChild(style);
      } catch {
        // Ignore fonts that fail to preload
      }
    })
  );
}

function clearTypography(): void {
  // Remove the tracked element if it exists
  typographyStyleElement?.remove();
  typographyStyleElement = null;
  
  // Also remove by ID in case the reference was lost (e.g., page reload)
  if (document.head) {
    const existingStyle = document.getElementById('fontchanger-typography-style');
    if (existingStyle) {
      existingStyle.remove();
    }
  }
}

function applyTypography(settings: FontSettings): void {
  if (!document.head) {
    setTimeout(() => applyTypography(settings), 100)
    return
  }

  clearTypography();
  if (!settings.fontFamily) return; // "Site default"

  // Exclude icon-font elements so we don't clobber ligature/glyph fonts
  // (Material Icons, Font Awesome, Bootstrap Icons, etc). Pseudo-elements
  // are left untouched entirely because Font Awesome renders glyphs via
  // ::before content in its own font.
  const iconExclusions = [
    '[class*="icon"]',
    '[class*="Icon"]',
    '[class*="material-icons"]',
    '[class*="material-symbols"]',
    '.fa', '.fas', '.far', '.fal', '.fab', '.fad', '.fak',
    '.fa-solid', '.fa-regular', '.fa-brands', '.fa-light', '.fa-thin', '.fa-duotone',
    '[class^="fa-"]', '[class*=" fa-"]',
    '.glyphicon',
    '.bi', '[class^="bi-"]', '[class*=" bi-"]',
    '.octicon',
    'ion-icon',
    '[data-icon]',
  ].map((sel) => `:not(${sel})`).join('');

  // Only apply font-family, no other typography modifications
  const css = `
    body {
      font-family: '${settings.fontFamily}'${settings.fontFamily === 'Bookerly' ? ", 'Literata'" : ''}, sans-serif !important;
    }
    body *${iconExclusions} {
      font-family: '${settings.fontFamily}'${settings.fontFamily === 'Bookerly' ? ", 'Literata'" : ''}, sans-serif !important;
    }
  `;
  
  const style = document.createElement('style');
  style.id = 'fontchanger-typography-style';
  style.textContent = css;
  document.head.appendChild(style);
  typographyStyleElement = style;

  void document.body.offsetHeight;
}

function expandComments() {
  document.querySelectorAll('button').forEach((btn) => {
    if (!(btn instanceof HTMLElement)) return;
    if (btn.offsetParent === null) return;
    if (btn.type === 'submit' || btn.closest('form') || btn.getAttribute('href')) return;

    const text = (btn.textContent || '').toLowerCase().trim();
    if (!COMMENT_EXPANSION_TEXTS.some((needle) => text.includes(needle))) return;

    btn.click();
  });
}

function expandCollapsedComments() {
  const shouldClickButton = (btn: HTMLElement): boolean => {
    if (btn.offsetParent === null) return false;
    if (btn.getAttribute('href')) return false;
    if (!btn.closest(COMMENT_BUTTON_SELECTOR)) return false;
    if (btn.closest(DROPDOWN_SELECTOR)) return false;

    const ariaLabel = (btn.getAttribute('aria-label') || '').toLowerCase();
    const buttonText = (btn.textContent || '').toLowerCase();
    const isSearchOrNav =
      ariaLabel.includes('search') ||
      ariaLabel.includes('navigate') ||
      buttonText.includes('search') ||
      buttonText.includes('go to') ||
      Boolean(btn.closest('a[href*="search"]')) ||
      Boolean(btn.closest(NAVIGATION_SELECTOR));

    return !isSearchOrNav;
  };

  document
    .querySelectorAll('button.button-small.button-plain.icon, button.button-small.button-plain[class*="icon"]')
    .forEach((button) => {
      if (button instanceof HTMLElement && shouldClickButton(button)) {
        button.click();
      }
    });

  document
    .querySelectorAll('shreddit-comment[collapsed], shreddit-comment[collapsed="true"]')
    .forEach((node) => {
      const button = node.querySelector('button.button-small.button-plain');
      if (button instanceof HTMLElement && shouldClickButton(button)) {
        button.click();
      }
    });
}

function removeMinHXL() {
  document.querySelectorAll('.min-h-xl').forEach((el) => {
    if (el instanceof HTMLElement) {
      el.remove();
    }
  });
}

function styleThreadline() {
  document.querySelectorAll('shreddit-comment').forEach(comment => {
    if (comment.shadowRoot) {
      const threadlines = comment.shadowRoot.querySelectorAll('.threadline');
      threadlines.forEach(el => {
        if (el instanceof HTMLElement) {
          el.style.marginLeft = '6px';
        }
      });
    }
  });
}

function removeExpandedComments() {
  const removeContents = (root: ParentNode) => {
    root
      .querySelectorAll('button[aria-expanded="true"][aria-controls="comment-children"], button[aria-expanded="true"].button-small.button-plain.icon')
      .forEach((btn) => {
        const parent = btn.parentElement;
        const grandparent = parent?.parentElement;
        if (grandparent?.classList.contains('contents')) {
          grandparent.remove();
        }
      });
  };

  removeContents(document);

  document.querySelectorAll('shreddit-comment').forEach((comment) => {
    if (comment.shadowRoot) {
      removeContents(comment.shadowRoot);
    }
  });
}

function blockAds() {
  AD_SELECTORS.forEach((selector) => {
    document.querySelectorAll(selector).forEach((el) => {
      if (el instanceof HTMLElement) {
        el.style.display = 'none';
      }
    });
  });
}

function removeStaticRows() {
  STATIC_REMOVAL_SELECTORS.forEach((selector) => {
    document.querySelectorAll(selector).forEach((el) => {
      if (el instanceof HTMLElement) {
        el.remove();
      }
    });
  });
}

type DomFeatureKey = Exclude<FeatureKey, 'typography'>;

const DOM_TASKS: Record<DomFeatureKey, () => void> = {
  expandComments,
  expandCollapsedComments,
  removeExpandedComments,
  styleThreadline,
  blockAds,
  removeMinHXL,
  removeStaticRows,
};

function runDomTasks(features: FeatureToggles): void {
  (Object.entries(DOM_TASKS) as Array<[DomFeatureKey, () => void]>).forEach(([key, task]) => {
    if (!features[key]) return;

    try {
      task();
    } catch {
      // Keep the remaining tasks running if one fails
    }
  });
}

function injectRedditCSS(): void {
  // Only inject if not already present
  if (document.getElementById('fontchanger-reddit-css')) return;

  const css = `
    .main-container,
    .main-container.fixed-sidebar,
    .main-container[class*="fixed-sidebar"] {
      grid-template-columns: 1fr 316px !important;
      border: none !important;
    }

    .main-container.flex-sidebar,
    .main-container[class*="flex-sidebar"] {
      grid-template-columns: 1fr auto !important;
      border: none !important;
    }

    main#main-content {
      max-width: none !important;
      width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
    }

    main#main-content *[class*="max-w"] {
      max-width: none !important;
    }

    #subgrid-container {
      max-width: none !important;
      width: 100% !important;
      margin: 0 !important;
      padding-left: 20px !important;
      padding-right: 0 !important;
      border: none !important;
    }

    [data-testid="ad-slot"],
    [data-testid="promoted"],
    [id*="ad"],
    [id*="promo"],
    [class*="Promoted"],
    [class*="promoted"],
    [class*="Ad"],
    a[href*="/promoted/"],
    iframe[src*="ads"],
    iframe[src*="doubleclick"] {
      display: none !important;
    }
  `;

  const style = document.createElement('style');
  style.id = 'fontchanger-reddit-css';
  style.textContent = css;
  document.head?.appendChild(style);
}

// Everything this script does on a page starts here and only for a site on the list: no other site gets
// an observer, a timer, a style or a Reddit task from us (also not Reddit). The list is read each time, so a
// site taken off the list stops at once, in the tab that is open.
async function applyEnhancements(): Promise<void> {
  try {
    const currentHost = window.location.hostname.toLowerCase()
    const settings = await getSettings()
    if (!isDomainAllowed(currentHost, settings.allowedDomains)) {
      stopSite()
      return
    }
    startObservers()

    if (settings.features.typography) {
      try {
        await loadAllFonts();
        await loadFont(settings.fontFamily);
        applyTypography(settings);
      } catch {
        clearTypography();
      }
    } else {
      clearTypography();
    }

    if (/(^|\.)reddit\.com$/i.test(currentHost)) {
      runDomTasks(settings.features);
      // Inject Reddit-specific CSS only on Reddit domains
      injectRedditCSS();
    }
  } catch {
    // Don't throw - just continue
  }
}

let activeRun: Promise<void> | null = null;
let rerunRequested = false;

function queueEnhancements(): void {
  if (activeRun) {
    rerunRequested = true;
    return;
  }

  rerunRequested = false;
  activeRun = applyEnhancements()
    .catch(() => {})
    .finally(() => {
      activeRun = null;
      if (rerunRequested) {
        queueEnhancements();
      }
    });
}

function onReady(callback: () => void): void {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', callback, { once: true });
  } else {
    callback();
  }
}

let timer: ReturnType<typeof setInterval> | null = null;
let observer: MutationObserver | null = null;

function startObservers(): void {
  const schedule = () => queueEnhancements();

  if (!timer) timer = setInterval(schedule, 2000);

  if (!observer && document.body) {
    observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
  }
}

// The site left the list (or never was on it): leave the page as the site made it.
function stopSite(): void {
  if (timer) clearInterval(timer);
  timer = null;
  observer?.disconnect();
  observer = null;
  clearTypography();
  // Everything this script put in the page: the fonts it preloaded, the Reddit CSS.
  document.querySelectorAll('[id^="fontchanger-"]').forEach((e) => e.remove());
  fontsPreloaded = false;
}

// One copy per page: the registered script and the one injected into a tab that was already open
// can meet. The copy that is there follows the list itself (storage.onChanged below).
const world = globalThis as { __tucmSite?: boolean };
if (!world.__tucmSite && !/^(www\.)?(x|twitter)\.com$/i.test(window.location.hostname)) {
  world.__tucmSite = true;
  onReady(queueEnhancements);
  chrome.storage.onChanged.addListener((_changes, area) => { if (area === 'local') queueEnhancements(); });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === 'FONT_SETTINGS_CHANGED') {
    const incoming = normalizeSettings(message.settings as Partial<FontSettings>)

    ;(async () => {
      try {
        if (!incoming.features.typography) {
          clearTypography()
        }
        queueEnhancements()
        sendResponse({ success: true })
      } catch (error) {
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : String(error),
        })
      }
    })()

    return true
  }
  return false
})

window.addEventListener('unhandledrejection', (e) => {
  if (e.reason?.name === 'AbortError') e.preventDefault();
});
