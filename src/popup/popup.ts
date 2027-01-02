import './style.css'
import type { FeatureKey, FeatureToggles, FontSettings } from '../shared/types'
import { DEFAULT_SETTINGS, FONTS } from '../shared/constants'
import { normalizeSettings, parseHostname, sanitizeDomains, isDomainAllowed } from '../shared/utils'
import { isOwnSite, sitePattern } from '../shared/sites'

const FEATURE_INFO: Array<{ key: FeatureKey; label: string; description?: string }> = [
  { key: 'typography', label: 'Typography override', description: 'Apply custom font, size, weight, line height, and spacing' },
  { key: 'expandComments', label: 'Expand “more replies” buttons' },
  { key: 'expandCollapsedComments', label: 'Uncollapse hidden comments' },
  { key: 'removeExpandedComments', label: 'Remove empty “expanded” rows' },
  { key: 'styleThreadline', label: 'Tighten comment threadlines' },
  { key: 'blockAds', label: 'Hide promoted posts and ads' },
  { key: 'removeMinHXL', label: 'Remove tall spacer rows' },
  { key: 'removeStaticRows', label: 'Remove seeker/action rows' },
]


function isStorageAvailable(): boolean {
  try {
    return typeof chrome !== 'undefined' && 
           typeof chrome.storage !== 'undefined' && 
           typeof chrome.storage.local !== 'undefined';
  } catch {
    return false;
  }
}

async function loadSettings(): Promise<FontSettings> {
  return new Promise((resolve) => {
    if (!isStorageAvailable()) {
      resolve(DEFAULT_SETTINGS);
      return;
    }

    try {
      chrome.storage.local.get(DEFAULT_SETTINGS as unknown as Record<string, unknown>, (result) => {
        if (chrome.runtime.lastError) {
          // Use default settings instead of rejecting
          resolve(DEFAULT_SETTINGS);
          return;
        }
        resolve(normalizeSettings(result as Partial<FontSettings>))
      })
    } catch {
      // Use default settings instead of rejecting
      resolve(DEFAULT_SETTINGS);
    }
  })
}

async function saveSettings(settings: FontSettings): Promise<void> {
  return new Promise((resolve) => {
    if (!isStorageAvailable()) {
      // Resolve anyway to prevent UI blocking
      resolve();
      return;
    }
    
    try {
      chrome.storage.local.set(
        {
          ...settings,
          features: { ...settings.features },
          allowedDomains: sanitizeDomains(settings.allowedDomains),
        },
        () => {
          if (chrome.runtime.lastError) {
            // Resolve anyway to prevent UI blocking
            resolve();
            return;
          }
          resolve()
        }
      )
    } catch {
      // Resolve anyway to prevent UI blocking
      resolve();
    }
  })
}

async function getActiveTab(): Promise<chrome.tabs.Tab | undefined> {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      resolve(tabs[0])
    })
  })
}

function createControlRow(
  label: string,
  value: number,
  min: number,
  max: number,
  step: number,
  format: (val: number) => string
): string {
  return `
    <div class="control-group">
      <label>${label}</label>
      <div class="control-row">
        <button type="button" class="btn-decrease" data-control="${label}" data-min="${min}" data-max="${max}" data-step="${step}" data-typography-control="true">-</button>
        <span class="control-value" data-value="${label}" data-typography-display="true">${format(value)}</span>
        <button type="button" class="btn-increase" data-control="${label}" data-min="${min}" data-max="${max}" data-step="${step}" data-typography-control="true">+</button>
      </div>
    </div>
  `
}

function createFontSelect(currentFont: string): string {
  const options = `<option value="" ${currentFont ? '' : 'selected'}>Site default</option>` + FONTS.map(
    (font) => `<option value="${font}" ${font === currentFont ? 'selected' : ''}>${font}</option>`
  ).join('')
  return `
    <div class="control-group">
      <label>Font Family</label>
      <select id="font-select" data-typography-control="true">${options}</select>
    </div>
  `
}

function createFeatureToggleList(features: FeatureToggles): string {
  const items = FEATURE_INFO.map(({ key, label, description }) => {
    const checked = features[key] ? 'checked' : ''
    const desc = description ? `<span class="toggle-description">${description}</span>` : ''
    return `
      <label class="feature-toggle">
        <input type="checkbox" class="feature-toggle-input" data-feature="${key}" ${checked} />
        <span class="feature-toggle-label">
          <span class="feature-toggle-title">${label}</span>
          ${desc}
        </span>
      </label>
    `
  }).join('')

  return `
    <div class="feature-section">
      <h2 class="section-title">Features</h2>
      <div class="feature-list">${items}</div>
    </div>
  `
}

async function updateSettings(settings: FontSettings): Promise<void> {
  await saveSettings(settings)
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (tabs[0]?.id) {
      chrome.tabs.sendMessage(tabs[0].id, { type: 'FONT_SETTINGS_CHANGED', settings }).catch(() => {
        // Ignore errors if content script is not ready
      })
    }
  })
}

function setTypographyControlsEnabled(enabled: boolean): void {
  document.querySelectorAll('[data-typography-control]').forEach((el) => {
    if ('disabled' in el) {
      ;(el as HTMLInputElement | HTMLButtonElement | HTMLSelectElement).disabled = !enabled
    }
  })

  document.querySelectorAll('[data-typography-section]').forEach((section) => {
    section.classList.toggle('is-disabled', !enabled)
  })

  document.querySelectorAll('[data-typography-display]').forEach((el) => {
    el.classList.toggle('is-disabled', !enabled)
  })
}

// X masonry column count per screen bucket (read by public/x-masonry.js:
// innerWidth < 600 = mobile, 600..1200 = tablet, > 1200 = desktop).
const X_COLS = [
  { key: 'xColsMobile', label: 'Mobile', range: '<600px', options: ['1', '2', '3', '4'], def: '1' },
  { key: 'xColsTablet', label: 'Tablet', range: '600-1200px', options: ['1', '2', '3', '4', '5', '6'], def: '2' },
  { key: 'xColsDesktop', label: 'Desktop', range: '>1200px', options: ['auto', '1', '2', '3', '4', '5', '6', '7', '8'], def: 'auto' },
]

function initXCols(): void {
  if (!isStorageAvailable()) return
  const defaults: Record<string, unknown> = {}
  X_COLS.forEach((c) => { defaults[c.key] = c.key === 'xColsDesktop' ? 'auto' : Number(c.def) })
  chrome.storage.local.get(defaults, (res) => {
    X_COLS.forEach((c) => {
      const sel = document.querySelector(`select[data-xcols="${c.key}"]`) as HTMLSelectElement | null
      if (!sel) return
      sel.value = String(res[c.key] ?? c.def)
      sel.addEventListener('change', () => {
        chrome.storage.local.set({ [c.key]: sel.value === 'auto' ? 'auto' : Number(sel.value) })
      })
    })
  })
}

// "Đáng xem" (public/x-dang-xem.js reads the key and turns on or off at once).
function initDangXem(): void {
  const box = document.getElementById('dang-xem-toggle') as HTMLInputElement | null
  if (!box || !isStorageAvailable()) return
  chrome.storage.local.get({ xDangXem: false }, (res) => { box.checked = res.xDangXem === true })
  box.addEventListener('change', () => { chrome.storage.local.set({ xDangXem: box.checked }) })
}

async function initPopup() {
  let settings: FontSettings
  try {
    settings = await loadSettings()
  } catch {
    // Use default settings if storage is unavailable
    settings = DEFAULT_SETTINGS
  }
  const manifest = chrome.runtime.getManifest()
  const extensionName = manifest.name || 'Font Changer'
  const extensionVersion = manifest.version || '1.0.0'
  const activeTab = await getActiveTab()

  const currentHost = parseHostname(activeTab?.url) ?? parseHostname(activeTab?.pendingUrl)
  const domainAllowed = currentHost ? isDomainAllowed(currentHost, settings.allowedDomains) : false
  // Chrome's permission for each site on the list. X has its own scripts and needs none.
  const missing = new Set<string>()
  for (const d of settings.allowedDomains) {
    if (isOwnSite(d)) continue
    if (!(await chrome.permissions.contains({ origins: [sitePattern(d)] }).catch(() => false))) missing.add(d)
  }
  const needsGrant = !!currentHost && domainAllowed && missing.has(currentHost)
  const domainDisplay = currentHost ?? 'No site detected'
  const allowButtonLabel = !currentHost ? 'Unavailable' : needsGrant ? 'Grant access' : domainAllowed ? 'Site allowed' : 'Allow this site'
  const allowButtonDisabled = !currentHost || (domainAllowed && !needsGrant)
  const allowStatusText = !currentHost
    ? 'Switch to a website tab and reopen the popup to allow it.'
    : needsGrant
      ? 'On the list, but Chrome has no access to this site yet.'
      : domainAllowed
        ? 'Typography applies automatically on this site.'
        : 'Add this site so typography loads here.'

  const siteReady = domainAllowed && !needsGrant
  const statusIcon = siteReady ? '✓' : currentHost ? '+' : '⚠'
  const statusClass = siteReady ? 'status-allowed' : currentHost ? 'status-pending' : 'status-unavailable'

  const allowedDomainsHtml = settings.allowedDomains.length > 0 ? `
    <section class="allowed-domains-section">
      <div class="section-header">
        <h2 class="section-title">Allowed Sites</h2>
        ${settings.allowedDomains.length > 1 ? '<button type="button" class="clear-domains-btn" data-action="clear-domains" title="Remove all sites">Clear all</button>' : ''}
      </div>
      <div class="allowed-domains-list">
        ${settings.allowedDomains.map(domain => `
          <div class="allowed-domain-item">
            <span class="domain-icon">${missing.has(domain) ? '!' : '✓'}</span>
            <span class="allowed-domain-name" title="${domain}">${domain}</span>
            ${missing.has(domain) ? `<button type="button" class="allow-site-btn grant-domain-btn" data-grant-domain="${domain}" title="Give Chrome access to ${domain}">Grant access</button>` : ''}
            <button type="button" class="remove-domain-btn" data-remove-domain="${domain}" title="Remove ${domain}">×</button>
          </div>
        `).join('')}
      </div>
    </section>` : '';

  const html = `
    <div class="header">
      <div class="extension-info">
        <span class="extension-name">${extensionName}</span>
        <span class="extension-version">v${extensionVersion}</span>
        <button id="update-btn" class="update-btn" title="Cập nhật extension">⟳ Cập nhật</button>
      </div>
    </div>
    <div class="main-content">
      <label class="feature-toggle">
        <input type="checkbox" class="feature-toggle-input" id="dang-xem-toggle" />
        <span class="feature-toggle-label">
          <span class="feature-toggle-title">Đáng xem on X</span>
          <span class="feature-toggle-description">The posts worth reading, best first. Open with the star button on the X home page.</span>
        </span>
      </label>
      <section class="site-control-section">
        <div class="site-status ${statusClass}">
          <div class="site-status-icon">${statusIcon}</div>
          <div class="site-status-content">
            <div class="site-status-label">Current Site</div>
            <div class="current-domain" title="${domainDisplay}">${domainDisplay}</div>
            <div class="site-status-hint">${allowStatusText}</div>
          </div>
        </div>
        <button
          type="button"
          id="allow-domain-btn"
          class="allow-site-btn"
          ${allowButtonDisabled ? 'disabled' : ''}
          ${currentHost ? `data-domain="${currentHost}"` : ''}
        >
          ${allowButtonLabel}
        </button>
      </section>
      ${allowedDomainsHtml}
      <div class="layout">
        <section class="layout-column features-column">
          ${createFeatureToggleList(settings.features)}
        </section>
        <section class="layout-column typography-section" data-typography-section="true">
          <h2 class="section-title">Typography</h2>
          ${createFontSelect(settings.fontFamily)}
          ${createControlRow('Font Size', settings.fontSize, 0, 100, 1, (v) => `${v}px`)}
          ${createControlRow('Font Weight', settings.fontWeight, 100, 900, 100, (v) => `${v}`)}
          ${createControlRow('Line Height', settings.lineHeight, 1.0, 2.5, 0.1, (v) => v.toFixed(1))}
          ${createControlRow('Letter Spacing', settings.letterSpacing, -2, 5, 0.5, (v) => `${v}px`)}
        </section>
      </div>
      <section class="layout-column x-cols-section">
        <h2 class="section-title">X grid columns</h2>
        ${X_COLS.map((c) => `
          <div class="control-group">
            <label>${c.label} (${c.range})</label>
            <select data-xcols="${c.key}">${c.options.map((o) => `<option value="${o}">${o === 'auto' ? 'Auto' : o}</option>`).join('')}</select>
          </div>`).join('')}
      </section>
    </div>
  `

  document.querySelector('#app')!.innerHTML = html

  setTypographyControlsEnabled(settings.features.typography && (domainAllowed || currentHost === 'x.com' || currentHost === 'twitter.com'))
  initXCols()
  initDangXem()
  document.getElementById('update-btn')?.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('update.html') })
  })

  // The permission request is the first thing a click does (Chrome wants it inside the click). The site is
  // saved at once, so a refused or closed prompt leaves it on the list with a Grant access button.
  const allowDomainButton = document.getElementById('allow-domain-btn') as HTMLButtonElement | null
  if (allowDomainButton && currentHost && (!domainAllowed || needsGrant)) {
    allowDomainButton.addEventListener('click', async () => {
      const asked = isOwnSite(currentHost) ? Promise.resolve(true) : chrome.permissions.request({ origins: [sitePattern(currentHost)] }).catch(() => false)
      if (!isDomainAllowed(currentHost, settings.allowedDomains)) {
        settings.allowedDomains.push(currentHost)
        await updateSettings(settings)
      }
      await asked
      location.reload() // Reload popup to show the site in the list
    })
  }

  // Handle removing individual domains
  document.addEventListener('click', async (event) => {
    const target = event.target as HTMLElement

    const grantBtn = target.closest('.grant-domain-btn') as HTMLButtonElement
    if (grantBtn) {
      const domain = grantBtn.getAttribute('data-grant-domain')
      if (!domain) return
      await chrome.permissions.request({ origins: [sitePattern(domain)] }).catch(() => false)
      location.reload()
      return
    }

    const removeBtn = target.closest('.remove-domain-btn') as HTMLButtonElement
    if (removeBtn) {
      const domain = removeBtn.getAttribute('data-remove-domain')
      if (!domain) return

      settings.allowedDomains = settings.allowedDomains.filter(d => d !== domain)
      await updateSettings(settings)
      location.reload() // Reload popup to update the list
      return
    }

    const clearBtn = target.closest('.clear-domains-btn') as HTMLButtonElement
    if (clearBtn) {
      settings.allowedDomains = []
      await updateSettings(settings)
      location.reload() // Reload popup to update the list
    }
  })

  document.querySelectorAll('.feature-toggle-input[data-feature]').forEach((input) => {
    input.addEventListener('change', async (e) => {
      const target = e.target as HTMLInputElement
      const feature = target.dataset.feature as FeatureKey | undefined
      if (!feature) return
      settings.features[feature] = target.checked
      await updateSettings(settings)
      if (feature === 'typography') setTypographyControlsEnabled(target.checked)
    })
  })

  const fontSelect = document.getElementById('font-select') as HTMLSelectElement
  fontSelect.addEventListener('change', async () => {
    settings.fontFamily = fontSelect.value
    await updateSettings(settings)
  })

  const CONTROL_CONFIG: Record<string, { prop: keyof FontSettings; format: (v: number) => string }> = {
    'Font Size': { prop: 'fontSize', format: (v) => `${v}px` },
    'Font Weight': { prop: 'fontWeight', format: (v) => `${v}` },
    'Line Height': { prop: 'lineHeight', format: (v) => v.toFixed(1) },
    'Letter Spacing': { prop: 'letterSpacing', format: (v) => `${v}px` },
  }

  document.querySelectorAll('.btn-decrease, .btn-increase').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const control = btn.getAttribute('data-control')!
      const config = CONTROL_CONFIG[control]
      if (!config) return

      const isDecrease = btn.classList.contains('btn-decrease')
      const min = parseFloat(btn.getAttribute('data-min')!)
      const max = parseFloat(btn.getAttribute('data-max')!)
      const step = parseFloat(btn.getAttribute('data-step')!)

      let value = settings[config.prop] as number
      value = isDecrease ? Math.max(min, value - step) : Math.min(max, value + step)
      if (control === 'Line Height') value = Math.round(value * 10) / 10

      settings[config.prop] = value as never
      document.querySelector(`[data-value="${control}"]`)!.textContent = config.format(value)
      await updateSettings(settings)
    })
  })
}

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initPopup)
} else {
  initPopup()
}

