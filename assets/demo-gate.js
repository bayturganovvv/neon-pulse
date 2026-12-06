/* Mustaqil PWA O'rnatilish + 1-Martalik Demo Himoyasi
   - Har bir o'yin (slice, pulse) va Games do'koni o'zining alohida PWA holatiga ega.
   - Games o'chirilsa ham o'rnatilgan o'yinlar (ng_installed_<id>) saqlanib qoladi. */
(() => {
  'use strict';

  const COOKIE_PREFIX = 'ng_demo_v1_';
  const LS_PREFIX = 'ng_demo_used_';
  const INST_PREFIX = 'ng_inst_v4_';
  const STALE_PREFIXES = ['ng_installed_', 'ng_inst_v2_', 'ng_inst_v3_'];
  const DB_NAME = 'ng_store_meta';
  const STORE_NAME = 'flags';
  const PWA_SESS_KEY = 'ng_pwa_session';

  // Clear ALL stale v1/v2/v3 install flags from localStorage, cookie & IndexedDB once
  try {
    if (!localStorage.getItem('ng_migrated_v4')) {
      ['store', 'slice', 'pulse', 'acoustic-airgap-pwa'].forEach((id) => {
        STALE_PREFIXES.forEach((pre) => {
          try { localStorage.removeItem(pre + id); } catch (e) {}
          try { document.cookie = pre + id + '=; path=/; max-age=0'; } catch (e) {}
        });
      });
      localStorage.setItem('ng_migrated_v4', '1');
      if ('indexedDB' in window) {
        try {
          const req = indexedDB.open(DB_NAME, 1);
          req.onsuccess = () => {
            try {
              const db = req.result;
              if (db.objectStoreNames.contains(STORE_NAME)) {
                const tx = db.transaction(STORE_NAME, 'readwrite');
                const st = tx.objectStore(STORE_NAME);
                ['store', 'slice', 'pulse', 'acoustic-airgap-pwa'].forEach((id) => {
                  STALE_PREFIXES.forEach((pre) => { try { st.delete(pre + id); } catch (e) {} });
                });
              }
            } catch (e) {}
          };
        } catch (e) {}
      }
    }
  } catch (e) { /* ignore */ }

  // Capture beforeinstallprompt immediately
  let deferredPrompt = null;
  const promptListeners = [];
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    for (let i = 0; i < promptListeners.length; i++) {
      try { promptListeners[i](e); } catch (err) { /* ignore */ }
    }
  });

  function detectScopeFromUrl(urlStr) {
    const p = String(urlStr || '/');
    if (/\/neon-slice(?:\/|$)/.test(p)) return 'slice';
    if (/\/neon-pulse(?:\/|$)/.test(p)) return 'pulse';
    if (/\/acoustic-airgap-pwa(?:\/|$)/.test(p)) return 'acoustic-airgap-pwa';
    const m = p.match(/\/games\/(slice|pulse)(?:\/|$)/);
    return m ? m[1] : null;
  }

  function detectCurrentScopeId() {
    return detectScopeFromUrl(location.pathname || '/') || 'store';
  }

  const currentAppId = detectCurrentScopeId();

  // Detect ?source=pwa from manifest start_url when launched from Home Screen
  try {
    const sp = new URLSearchParams(location.search);
    if (sp.get('source') === 'pwa') {
      sessionStorage.setItem(PWA_SESS_KEY + '_' + currentAppId, '1');
      markInstalled(currentAppId);
    }
  } catch (e) { /* ignore */ }

  const isInAppWebView = () => /Telegram|FBAN|FBAV|Instagram|WhatsApp|Line\/|wv\)/i.test(navigator.userAgent || '');

  function getCookie(name) {
    try {
      const m = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]) : null;
    } catch (e) { return null; }
  }
  function setCookie(name, val) {
    try {
      document.cookie = encodeURIComponent(name) + '=' + encodeURIComponent(val) + '; path=/; max-age=31536000; SameSite=Lax';
    } catch (e) { /* ignore */ }
  }

  function openDb() {
    return new Promise((resolve) => {
      if (!('indexedDB' in window)) { resolve(null); return; }
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  async function idbGet(key) {
    const db = await openDb();
    if (!db) return null;
    return new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }
  async function idbSet(key, val) {
    const db = await openDb();
    if (!db) return;
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(val, key);
    } catch (e) { /* ignore */ }
  }

  function markInstalled(appId) {
    const id = appId || currentAppId;
    try { localStorage.setItem(INST_PREFIX + id, '1'); } catch (e) {}
    setCookie(INST_PREFIX + id, '1');
    idbSet(INST_PREFIX + id, '1');
  }

  function isGameInstalled(appId) {
    const id = appId || currentAppId;
    try {
      if (sessionStorage.getItem(PWA_SESS_KEY + '_' + id) === '1') return true;
      if (localStorage.getItem(INST_PREFIX + id) === '1') return true;
    } catch (e) {}
    if (getCookie(INST_PREFIX + id) === '1') return true;
    if (id === currentAppId && window.navigator.standalone === true && !isInAppWebView()) return true;
    return false;
  }

  const isStandalone = () => {
    try {
      if (sessionStorage.getItem(PWA_SESS_KEY + '_' + currentAppId) === '1') return true;
      if (window.navigator.standalone === true && !isInAppWebView()) return true;
      if (isGameInstalled(currentAppId) &&
          !isInAppWebView() &&
          window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) {
        return true;
      }
    } catch (e) { /* ignore */ }
    return false;
  };

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    markInstalled(currentAppId);
    try { sessionStorage.setItem(PWA_SESS_KEY + '_' + currentAppId, '1'); } catch (e) {}
  });

  async function syncRelatedApps() {
    // Unified Games PWA mode: do not let old standalone shortcuts/apps auto-unlock games
    return;
  }

  const isDevBypass = () => {
    try {
      return new URLSearchParams(location.search).get('dev') === '1' &&
        (location.hostname === 'localhost' || location.hostname === '127.0.0.1');
    } catch (e) { return false; }
  };

  function isDemoUsed(gameId) {
    if (!gameId) return false;
    let used = false;
    try { if (localStorage.getItem(LS_PREFIX + gameId) === '1') used = true; } catch (e) {}
    if (getCookie(COOKIE_PREFIX + gameId) === '1') used = true;
    return used;
  }

  async function syncDemoUsed(gameId) {
    const inst = await idbGet(INST_PREFIX + gameId);
    if (inst === '1') markInstalled(gameId);
    if (isDemoUsed(gameId)) return true;
    const val = await idbGet(LS_PREFIX + gameId);
    if (val === '1') {
      try { localStorage.setItem(LS_PREFIX + gameId, '1'); } catch (e) {}
      setCookie(COOKIE_PREFIX + gameId, '1');
      return true;
    }
    return false;
  }

  function consumeDemo(gameId) {
    if (!gameId || isGameInstalled(gameId) || isDevBypass()) return;
    try { localStorage.setItem(LS_PREFIX + gameId, '1'); } catch (e) {}
    setCookie(COOKIE_PREFIX + gameId, '1');
    idbSet(LS_PREFIX + gameId, '1');
  }

  function canPlay(gameId) {
    if (isDevBypass() || isGameInstalled(gameId)) return true;
    return !isDemoUsed(gameId);
  }

  function getStatus(gameId) {
    if (isDevBypass() || isGameInstalled(gameId)) return 'unlocked';
    return isDemoUsed(gameId) ? 'locked' : 'demo';
  }

  window.DemoGate = {
    currentAppId,
    isStandalone,
    isGameInstalled,
    markInstalled,
    syncRelatedApps,
    isInAppWebView,
    isDevBypass,
    isDemoUsed,
    syncDemoUsed,
    consumeDemo,
    canPlay,
    getStatus,
    getInstallPrompt: () => deferredPrompt,
    clearInstallPrompt: () => { deferredPrompt = null; },
    onInstallPrompt: (fn) => {
      promptListeners.push(fn);
      if (deferredPrompt) { try { fn(deferredPrompt); } catch (e) {} }
    }
  };
})();
