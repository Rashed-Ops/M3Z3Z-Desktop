const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');

const QUEST_HOME_URL = 'https://canary.discord.com/quest-home';
const CACHE_PATH = path.join(__dirname, 'ar-cache.json');
let arabicLocaleEnabled = true;

function loadCache() {
  try {
    if (fs.existsSync(CACHE_PATH)) {
      return JSON.parse(fs.readFileSync(CACHE_PATH, 'utf8'));
    }
  } catch (_) {}
  return {};
}

function saveCache(cacheObj) {
  try {
    fs.writeFileSync(CACHE_PATH, JSON.stringify(cacheObj, null, 2), 'utf8');
  } catch (_) {}
}

let translationCache = loadCache();

const AR_DICTIONARY = {
  'Friends': 'الأصدقاء',
  'Direct Messages': 'الرسائل المباشرة',
  'Message Requests': 'طلبات الرسائل',
  'Nitro': 'نيترو',
  'Shop': 'المتجر',
  'Quests': 'المهام',
  'Featured': 'المميزة',
  'Rewards': 'المكافآت',
  'In Progress': 'قيد التقدم',
  'Quest Accepted': 'تم قبول المهمة',
  'Claim Reward': 'استلام المكافأة',
  'Quest Completed!': 'اكتملت المهمة!',
  'Running Quests': 'تشغيل المهام',
  'Code Executed': 'تم تنفيذ الكود',
  'Close': 'إغلاق',
  'Search': 'بحث',
  'Search Quests': 'ابحث عن المهام',
  'Events': 'الأحداث',
  'Members': 'الأعضاء',
  'Server Boosts': 'تعزيزات السيرفر',
  'Voice Connected': 'متصل بالصوت',
  'Image failed to load.': 'تعذر تحميل الصورة.'
};

function isAllowedDiscordUrl(url) {
  return /^https:\/\/(canary\.)?discord\.com\//.test(url || '');
}

function readLocalScript(fileName) {
  const filePath = path.join(__dirname, fileName);
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, 'utf8');
}

async function translateBatchFree(texts) {
  const results = {};
  const toFetch = texts.filter((t) => !translationCache[t.toLowerCase()]);

  for (const text of toFetch.slice(0, 8)) {
    try {
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|ar`;
      const res = await fetch(url);
      if (!res.ok) continue;
      const data = await res.json();
      const translated = data?.responseData?.translatedText;
      if (translated && !/MYMEMORY WARNING/i.test(translated)) {
        translationCache[text.toLowerCase()] = translated;
        results[text] = translated;
      }
    } catch (_) {}
  }

  if (Object.keys(results).length > 0) {
    saveCache(translationCache);
  }
  return results;
}

function buildArabicPatchScript(enabled) {
  const merged = {
    ...Object.fromEntries(Object.entries(AR_DICTIONARY).map(([k, v]) => [k.toLowerCase(), v])),
    ...translationCache
  };
  const dictJson = JSON.stringify(merged);

  return `
    (() => {
      const DICT = ${dictJson};
      const ENABLED = ${Boolean(enabled)};

      if (window.__m3z3zArObserver) {
        window.__m3z3zArObserver.disconnect();
        window.__m3z3zArObserver = null;
      }
      if (window.__m3z3zArTimer) {
        clearTimeout(window.__m3z3zArTimer);
        window.__m3z3zArTimer = null;
      }
      if (!window.__m3z3zArOriginals) window.__m3z3zArOriginals = new WeakMap();
      if (!window.__m3z3zArAttrs) window.__m3z3zArAttrs = new WeakMap();
      if (!window.__m3z3zReportedTexts) window.__m3z3zReportedTexts = new Set();

      const originals = window.__m3z3zArOriginals;
      const attrOriginals = window.__m3z3zArAttrs;
      const reported = window.__m3z3zReportedTexts;
      let applying = false;

      function lookup(text) {
        if (!text) return null;
        return DICT[text.trim().toLowerCase()] || null;
      }

      function restoreNodes(root) {
        if (!root) return;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (originals.has(node)) node.nodeValue = originals.get(node);
        }
        root.querySelectorAll?.('[placeholder],[aria-label],[title]').forEach((el) => {
          const saved = attrOriginals.get(el);
          if (!saved) return;
          if (saved.placeholder !== undefined) el.placeholder = saved.placeholder;
          if (saved['aria-label'] !== undefined) el.setAttribute('aria-label', saved['aria-label']);
          if (saved.title !== undefined) el.title = saved.title;
        });
        document.documentElement.removeAttribute('data-m3z3z-ar');
      }

      function applyOnce() {
        if (applying || !document.body) return;
        applying = true;
        try {
          const missing = [];
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          let node;
          let count = 0;

          while ((node = walker.nextNode()) && count < 1500) {
            count++;
            const parentEl = node.parentElement;
            if (!parentEl || parentEl.id === 'm3z3z-ar-toast' || parentEl.id === 'm3z3z-void-btn') continue;
            const raw = node.nodeValue;
            if (!raw) continue;
            const trimmed = raw.trim();
            if (!trimmed || trimmed.length < 2 || /^#/.test(trimmed)) continue;

            const tr = lookup(trimmed);
            if (tr && node.nodeValue !== tr) {
              if (!originals.has(node)) originals.set(node, raw);
              node.nodeValue = raw.replace(trimmed, tr);
            } else if (!tr && /[a-zA-Z]{3,}/.test(trimmed) && trimmed.length <= 160 && !reported.has(trimmed)) {
              reported.add(trimmed);
              missing.push(trimmed);
            }
          }

          document.querySelectorAll('[placeholder],[aria-label],[title]').forEach((el) => {
            const saved = attrOriginals.get(el) || {};
            let changed = false;
            if ('placeholder' in el && el.placeholder) {
              const tr = lookup(el.placeholder);
              if (tr && el.placeholder !== tr) {
                if (saved.placeholder === undefined) saved.placeholder = el.placeholder;
                el.placeholder = tr;
                changed = true;
              }
            }
            for (const attr of ['aria-label', 'title']) {
              const val = el.getAttribute(attr);
              const tr = lookup(val);
              if (tr && val !== tr) {
                if (saved[attr] === undefined) saved[attr] = val;
                el.setAttribute(attr, tr);
                changed = true;
              }
            }
            if (changed) attrOriginals.set(el, saved);
          });

          if (missing.length && window.m3z3zBridge?.reportMissingTexts) {
            window.m3z3zBridge.reportMissingTexts(missing.slice(0, 8)).catch(() => {});
          }
        } finally {
          applying = false;
        }
      }

      if (!ENABLED) {
        restoreNodes(document.body || document.documentElement);
        return;
      }

      document.documentElement.setAttribute('data-m3z3z-ar', '1');
      applyOnce();

      const observer = new MutationObserver(() => {
        if (applying) return;
        clearTimeout(window.__m3z3zArTimer);
        window.__m3z3zArTimer = setTimeout(applyOnce, 800);
      });

      observer.observe(document.body || document.documentElement, {
        childList: true,
        subtree: true
      });
      window.__m3z3zArObserver = observer;
    })();
  `;
}

async function showArabicToast(win, enabled) {
  if (!win || win.isDestroyed()) return;
  const label = enabled ? 'AR: ON' : 'AR: OFF';
  await win.webContents.executeJavaScript(`
    (() => {
      if (!document.body) return;
      const old = document.getElementById('m3z3z-ar-toast');
      if (old) old.remove();
      const el = document.createElement('div');
      el.id = 'm3z3z-ar-toast';
      el.textContent = ${JSON.stringify(label)};
      el.style.cssText = 'position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:99999;background:#111;color:#fff;padding:6px 14px;border-radius:8px;font:600 13px sans-serif;border:1px solid #444;pointer-events:none;';
      document.body.appendChild(el);
      setTimeout(() => el.remove(), 1400);
    })();
  `, true).catch(() => {});
}

async function injectVoidButton(win) {
  if (!win || win.isDestroyed()) return;
  await win.webContents.executeJavaScript(`
    (() => {
      if (!document.body || document.getElementById('m3z3z-void-btn')) return;

      const btn = document.createElement('button');
      btn.id = 'm3z3z-void-btn';
      btn.textContent = 'الحصول على شارة الفويد الجديدة';
      btn.style.cssText = [
        'position:fixed',
        'top:12px',
        'right:16px',
        'z-index:99998',
        'background:#5865f2',
        'color:#fff',
        'border:1px solid rgba(255,255,255,0.18)',
        'border-radius:8px',
        'padding:7px 12px',
        'font:600 12px sans-serif',
        'cursor:pointer',
        'box-shadow:0 4px 14px rgba(0,0,0,0.35)'
      ].join(';');

      btn.addEventListener('click', async () => {
        const ok = confirm('تنبيه: إرسال Orbs إلى Void غير قابل للاسترجاع. هل تريد المتابعة؟');
        if (!ok) return;

        btn.disabled = true;
        const oldText = btn.textContent;
        btn.textContent = 'جاري التنفيذ...';

        try {
          const res = await window.m3z3zBridge?.executeVoidBadge?.();
          btn.textContent = res?.success ? 'تم الإرسال!' : 'فشل التنفيذ';
        } catch (_) {
          btn.textContent = 'حدث خطأ';
        } finally {
          setTimeout(() => {
            btn.disabled = false;
            btn.textContent = oldText;
          }, 2200);
        }
      });

      document.body.appendChild(btn);
    })();
  `, true).catch(() => {});
}

async function applyArabicStateToWindow(win, enabled) {
  if (!win || win.isDestroyed()) return;
  const currentUrl = win.webContents.getURL();
  if (!isAllowedDiscordUrl(currentUrl)) return;
  await win.webContents.executeJavaScript(buildArabicPatchScript(enabled), true);
}

function buildAppMenu(win) {
  const template = [
    { role: 'fileMenu' },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { type: 'separator' },
        {
          label: 'Arabic Translation',
          type: 'checkbox',
          checked: arabicLocaleEnabled,
          accelerator: 'CmdOrCtrl+Alt+A',
          click: async () => {
            arabicLocaleEnabled = !arabicLocaleEnabled;
            await applyArabicStateToWindow(win, arabicLocaleEnabled).catch(() => {});
            await showArabicToast(win, arabicLocaleEnabled);
            buildAppMenu(win);
          }
        }
      ]
    },
    { role: 'windowMenu' }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('report-missing-texts', async (_event, texts) => {
  if (!arabicLocaleEnabled || !Array.isArray(texts) || texts.length === 0) return;
  await translateBatchFree(texts);
});

ipcMain.handle('get-arabic-locale', () => ({
  success: true,
  enabled: arabicLocaleEnabled
}));

ipcMain.handle('set-arabic-locale', async (event, enabled) => {
  arabicLocaleEnabled = Boolean(enabled);
  const win = BrowserWindow.fromWebContents(event.sender);
  try {
    await applyArabicStateToWindow(win, arabicLocaleEnabled);
    await showArabicToast(win, arabicLocaleEnabled);
    if (win) buildAppMenu(win);
    return { success: true, enabled: arabicLocaleEnabled };
  } catch (err) {
    return { success: false, enabled: arabicLocaleEnabled, error: err.message };
  }
});

ipcMain.handle('execute-quest-code', async (event) => {
  const frameUrl = event.senderFrame?.url || '';
  if (!isAllowedDiscordUrl(frameUrl)) {
    return { success: false, error: 'Invalid origin' };
  }
  try {
    const questCode = readLocalScript('quest-code.js');
    if (!questCode) return { success: false, error: 'quest-code.js not found' };
    await event.senderFrame.executeJavaScript(questCode, true);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to execute quest-code.js' };
  }
});

ipcMain.handle('execute-void-badge', async (event) => {
  const frameUrl = event.senderFrame?.url || '';
  if (!isAllowedDiscordUrl(frameUrl)) {
    return { success: false, error: 'Invalid origin' };
  }
  try {
    const voidCode = readLocalScript('void-badge.js');
    if (!voidCode) return { success: false, error: 'void-badge.js not found' };
    await event.senderFrame.executeJavaScript(voidCode, true);
    return { success: true };
  } catch (err) {
    return { success: false, error: err.message || 'Failed to execute void-badge.js' };
  }
});

function setupAutoUpdater() {
  autoUpdater.autoDownload = true;

  autoUpdater.on('update-downloaded', () => {
    dialog.showMessageBox({
      type: 'info',
      title: 'تحديث جديد متوفر',
      message: 'تم تنزيل نسخة جديدة من M3Z3Z. هل تريد إعادة التشغيل الآن لتثبيتها؟',
      buttons: ['إعادة التشغيل الآن', 'لاحقاً']
    }).then((result) => {
      if (result.response === 0) {
        autoUpdater.quitAndInstall();
      }
    });
  });

  autoUpdater.on('error', () => {});
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    title: 'M3Z3Z',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  buildAppMenu(win);
  win.loadURL(QUEST_HOME_URL);

  win.webContents.on('did-navigate-in-page', () => {
    injectVoidButton(win).catch(() => {});
    if (!arabicLocaleEnabled) return;
    const currentUrl = win.webContents.getURL();
    if (!isAllowedDiscordUrl(currentUrl)) return;
    setTimeout(() => applyArabicStateToWindow(win, true).catch(() => {}), 500);
  });

  win.webContents.on('before-input-event', async (event, input) => {
    const isA = input.code === 'KeyA' || (input.key && ['a', 'ش'].includes(input.key.toLowerCase()));
    if (input.type === 'keyDown' && input.control && input.alt && isA) {
      event.preventDefault();
      arabicLocaleEnabled = !arabicLocaleEnabled;
      await applyArabicStateToWindow(win, arabicLocaleEnabled).catch(() => {});
      await showArabicToast(win, arabicLocaleEnabled);
      buildAppMenu(win);
    }
  });

  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isAllowedDiscordUrl(url)) win.loadURL(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (!isAllowedDiscordUrl(url)) {
      event.preventDefault();
      if (url.startsWith('discord://') && !win.webContents.getURL().includes('/quest-home')) {
        win.loadURL(QUEST_HOME_URL);
      }
    }
  });

  win.webContents.on('did-finish-load', async () => {
    const currentUrl = win.webContents.getURL();
    if (!isAllowedDiscordUrl(currentUrl)) return;

    const uaCode = readLocalScript('user-agent-override.js');
    const homeCode = readLocalScript('quest-home.js');

    if (uaCode) await win.webContents.executeJavaScript(uaCode, true).catch(() => {});
    if (homeCode) await win.webContents.executeJavaScript(homeCode, true).catch(() => {});
    await injectVoidButton(win);

    if (arabicLocaleEnabled) {
      setTimeout(() => applyArabicStateToWindow(win, true).catch(() => {}), 600);
    }
  });
}

app.whenReady().then(() => {
  createWindow();
  setupAutoUpdater();
  if (app.isPackaged) {
    autoUpdater.checkForUpdatesAndNotify();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});