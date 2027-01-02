import { defineManifest } from '@crxjs/vite-plugin'
import pkg from './package.json'

export default defineManifest({
  manifest_version: 3,
  name: 'TUCM Reader',
  version: pkg.version,
  icons: {
    48: 'public/logo.png',
  },
  action: {
    default_icon: {
      48: 'public/logo.png',
    },
    default_popup: 'src/popup/popup.html',
  },
  background: {
    service_worker: 'src/background.ts',
  },
  content_scripts: [{
    // Static CSS (browser-injected, bypasses X's strict CSP).
    css: ['src/content/x.css'],
    matches: ['https://x.com/*', 'https://twitter.com/*'],
    run_at: 'document_start',
    all_frames: true, // the post dialog's frame
  }, {
    // Shared ad hider also used by the userscript (public/x-adblock.js).
    js: ['public/x-adblock.js'],
    matches: ['https://x.com/*', 'https://twitter.com/*'],
    run_at: 'document_start',
    all_frames: true, // the post dialog's frame
  }, {
    // Plain classic JS from public/ (not bundled as a module) so it runs under
    // X's strict CSP: masonry columns on X's own live posts.
    js: ['public/x-masonry.js'],
    matches: ['https://x.com/*', 'https://twitter.com/*'],
    run_at: 'document_start', // settings are read before X draws, so the first posts come as a grid
    all_frames: true,
  }, {
    // Shared Aa panel (public/x-panel.js), same isolated world, after x-masonry.js.
    js: ['public/x-panel.js'],
    matches: ['https://x.com/*', 'https://twitter.com/*'],
    run_at: 'document_idle',
  }, {
    // Shared post dialog.
    js: ['public/x-dialog.js'],
    matches: ['https://x.com/*', 'https://twitter.com/*'],
    run_at: 'document_start', // its Esc and click listeners must come before X's
    all_frames: true, // Esc inside the dialog's frame
  }, {
    // Shared: long posts open by themselves, also in the post dialog's frame.
    js: ['public/x-mo-het.js'],
    matches: ['https://x.com/*', 'https://twitter.com/*'],
    run_at: 'document_start',
    all_frames: true,
  }, {
    // Shared "Đáng xem" list, off until switched on.
    js: ['public/x-dang-xem.js'],
    matches: ['https://x.com/*', 'https://twitter.com/*'],
    run_at: 'document_idle',
  }, {
    // Shared: every post in Vietnamese, also in the post dialog's frame.
    js: ['public/x-dich.js'],
    matches: ['https://x.com/*', 'https://twitter.com/*'],
    run_at: 'document_idle',
    all_frames: true,
  }, {
    js: ['public/x-update.js'],
    matches: ['https://x.com/*', 'https://twitter.com/*'],
    run_at: 'document_idle',
  }],
  permissions: [
    'storage',
    'tabs',
    'alarms', // auto update check
    'scripting', // src/background.ts registers src/content/main.ts for the allowed sites only
    'declarativeNetRequestWithHostAccess',
  ],
  // X sends "X-Frame-Options: deny" to a logged-in frame. For X's own frames only,
  // set it to SAMEORIGIN, so the post dialog can hold X's page; other sites stay refused.
  // Not only sub_frame: a page fetched by X's service worker counts as xmlhttprequest.
  declarative_net_request: {
    rule_resources: [{ id: 'x_frame', enabled: true, path: 'x-frame-rules.json' }],
  },
  // A site the owner allows in the popup asks for its own permission there; none is held before.
  optional_host_permissions: ['https://*/*', 'http://*/*'],
  host_permissions: [
    'https://x.com/*',
    'https://twitter.com/*',
    'https://fonts.googleapis.com/*',
    'https://fonts.gstatic.com/*',
    // Self-update button (popup -> update.html): version + file list on the dist server.
    'http://minhtu-m5max-64gb.netbird.selfhosted/*',
    'http://192.168.8.180/*',
    // "Đáng xem" (src/shared/ai.ts): a picked post's public replies and its README. The model's own
    // address is private: scripts/own.mjs adds it to the owner's copies.
    'https://api.fxtwitter.com/*',
    'https://raw.githubusercontent.com/*',
  ],
  side_panel: {
    default_path: 'src/sidepanel/index.html',
  },
})
