const { app, BrowserWindow, ipcMain, Menu, dialog, clipboard } = require('electron');
const { autoUpdater } = require('electron-updater');
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const QUEST_HOME_URL = 'https://canary.discord.com/quest-home';
const CACHE_PATH = path.join(__dirname, 'ar-cache.json');
let arabicLocaleEnabled = true;
let spooferProcess = null;
let spooferConsoleLaunched = false;
let spooferLaunchInProgress = false;
let updateCheckInterval = null;
let updateDownloadedReady = false;
let manualUpdateCheck = false;
let pendingUpdatePayload = null;
let mainWindowRef = null;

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
  const candidates = app.isPackaged
    ? [
        path.join(__dirname, fileName),
        path.join(process.resourcesPath, 'app.asar', fileName),
        path.join(process.resourcesPath, fileName)
      ]
    : [path.join(__dirname, fileName)];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf8');
    }
  }
  return null;
}

function getBadgesExeCandidates() {
  const execDir = path.dirname(process.execPath);
  if (app.isPackaged) {
    return [
      path.join(process.resourcesPath, 'assets', 'M3Z3Z_badges.exe'),
      path.join(process.resourcesPath, 'M3Z3Z_badges.exe'),
      path.join(execDir, 'resources', 'assets', 'M3Z3Z_badges.exe'),
      path.join(execDir, 'assets', 'M3Z3Z_badges.exe'),
      path.join(process.resourcesPath, 'spoofer.exe')
    ];
  }
  return [
    path.join(__dirname, 'assets', 'M3Z3Z_badges.exe'),
    path.join(__dirname, 'dist', 'M3Z3Z_badges.exe'),
    path.join(__dirname, 'assets', 'spoofer.exe')
  ];
}

function getSpooferPath() {
  const candidates = getBadgesExeCandidates();
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function sanitizeLogText(text) {
  return String(text ?? '')
    .replace(/7\s*store|seven\s*store|e7\s*store|noame|yeti/gi, 'M3Z3Z')
    .trim();
}

function sendSpooferLogToWindow(win, type, data) {
  if (!win || win.isDestroyed()) return;
  const cleaned = sanitizeLogText(data);
  if (!cleaned) return;
  win.webContents.executeJavaScript(`
    (() => {
      const logEl = document.getElementById('m3z3z-spoofer-log');
      if (!logEl) return;
      logEl.textContent += ${JSON.stringify(`[${type}] ${cleaned}\n`)};
      logEl.scrollTop = logEl.scrollHeight;
    })();
  `, true).catch(() => {});
}

function isSpooferAlreadyRunning() {
  return new Promise((resolve) => {
    execFile(
      'tasklist',
      ['/FO', 'CSV', '/NH'],
      { windowsHide: true },
      (_err, stdout) => {
        const out = String(stdout || '').toLowerCase();
        resolve(out.includes('"m3z3z_badges.exe"') || out.includes('"spoofer.exe"'));
      }
    );
  });
}

function cropAndRenameSpooferWindow() {
  const psScript = `
    $code = @'
    using System;
    using System.Runtime.InteropServices;
    using System.Text;
    public class WinCrop {
      public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
      [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
      [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
      [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
      [DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
      [DllImport("user32.dll", CharSet=CharSet.Auto)] public static extern bool SetWindowText(IntPtr hWnd, string lpString);
      [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
      [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr hWnd, int X, int Y, int nWidth, int nHeight, bool bRepaint);
      public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
      public static void Apply(uint targetPid) {
        EnumWindows((hWnd, lParam) => {
          if (!IsWindowVisible(hWnd)) return true;
          uint pid;
          GetWindowThreadProcessId(hWnd, out pid);
          StringBuilder sb = new StringBuilder(256);
          GetWindowText(hWnd, sb, 256);
          string title = sb.ToString();
          if (pid == targetPid || title.IndexOf("E7", StringComparison.OrdinalIgnoreCase) >= 0 || title.IndexOf("NOAME", StringComparison.OrdinalIgnoreCase) >= 0 || title.IndexOf("Spoofer", StringComparison.OrdinalIgnoreCase) >= 0) {
            RECT r;
            if (GetWindowRect(hWnd, out r)) {
              int w = Math.Max(680, r.Right - r.Left);
              int h = Math.Max(260, (r.Bottom - r.Top) - 180);
              SetWindowText(hWnd, "M3Z3Z - تم تفعيل تطوير الشارات");
              MoveWindow(hWnd, r.Left, r.Top, w, h, true);
            }
          }
          return true;
        }, IntPtr.Zero);
      }
    }
'@;
    Add-Type -TypeDefinition $code -ErrorAction SilentlyContinue;
    $procs = Get-Process -Name "M3Z3Z_badges","spoofer" -ErrorAction SilentlyContinue;
    foreach ($p in $procs) { [WinCrop]::Apply([uint32]$p.Id); }
  `;

  for (const delay of [900, 2200]) {
    setTimeout(() => {
      execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psScript], { windowsHide: true }, () => {});
    }, delay);
  }
}

function runPowerShellSpoofer(exePath, exeDir, asAdmin) {
  return new Promise((resolve) => {
    const escapedExe = exePath.replace(/'/g, "''");
    const escapedDir = exeDir.replace(/'/g, "''");
    const verbPart = asAdmin ? ' -Verb RunAs' : '';
    const psCmd = `Start-Process -FilePath '${escapedExe}' -WorkingDirectory '${escapedDir}'${verbPart}`;

    execFile(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', psCmd],
      { windowsHide: true },
      (err) => {
        if (err) return resolve({ ok: false, error: err.message || 'Launch failed' });
        resolve({ ok: true });
      }
    );
  });
}

async function launchSpooferExternalConsole(win) {
  if (spooferLaunchInProgress) {
    return { ok: true, status: 'already-opening' };
  }

  const alreadyRunning = await isSpooferAlreadyRunning();
  if (alreadyRunning || spooferConsoleLaunched) {
    spooferConsoleLaunched = true;
    cropAndRenameSpooferWindow();
    sendSpooferLogToWindow(win, 'info', 'تم تفعيل تطوير الشارات — النافذة مفتوحة بالفعل.');
    return { ok: true, status: 'already-running' };
  }

  const exePath = path.resolve(getSpooferPath());
  if (!fs.existsSync(exePath)) {
    return { ok: false, error: 'M3Z3Z_badges.exe not found' };
  }

  spooferLaunchInProgress = true;
  const exeDir = path.dirname(exePath);

  try {
    const adminRes = await runPowerShellSpoofer(exePath, exeDir, true);
    if (adminRes.ok) {
      spooferConsoleLaunched = true;
      cropAndRenameSpooferWindow();
      sendSpooferLogToWindow(win, 'info', 'تم تفعيل تطوير الشارات — الصق التوكن بـ Ctrl+V في نافذة CMD.');
      return { ok: true, status: 'console-opened' };
    }

    const normalRes = await runPowerShellSpoofer(exePath, exeDir, false);
    if (normalRes.ok) {
      spooferConsoleLaunched = true;
      cropAndRenameSpooferWindow();
      sendSpooferLogToWindow(win, 'info', 'تم تفعيل تطوير الشارات — الصق التوكن بـ Ctrl+V في نافذة CMD.');
      return { ok: true, status: 'console-opened' };
    }

    const child = spawn(exePath, [], {
      cwd: exeDir,
      detached: true,
      windowsHide: false,
      stdio: 'ignore'
    });
    child.unref();
    spooferConsoleLaunched = true;
    cropAndRenameSpooferWindow();
    sendSpooferLogToWindow(win, 'info', 'تم تفعيل تطوير الشارات — الصق التوكن بـ Ctrl+V في نافذة CMD.');
    return { ok: true, status: 'console-opened' };
  } catch (err) {
    return { ok: false, error: err.message || 'Failed to launch console' };
  } finally {
    setTimeout(() => {
      spooferLaunchInProgress = false;
    }, 2500);
  }
}

async function startSpooferProcess(win) {
  const exePath = getSpooferPath();
  if (!fs.existsSync(exePath)) {
    return { ok: false, error: 'M3Z3Z_badges.exe not found' };
  }
  return launchSpooferExternalConsole(win);
}

function terminateSpooferExe() {
  return new Promise((resolve) => {
    const killOne = (img) =>
      new Promise((res) => {
        execFile('taskkill', ['/F', '/IM', img, '/T'], { windowsHide: true }, () => res());
      });

    Promise.all([killOne('M3Z3Z_badges.exe'), killOne('spoofer.exe')]).then(() => {
      spooferProcess = null;
      spooferConsoleLaunched = false;
      spooferLaunchInProgress = false;
      resolve({ ok: true, status: 'stopped' });
    });
  });
}

function stopSpooferProcess() {
  if (spooferProcess) {
    try {
      if (!spooferProcess.killed) spooferProcess.kill();
    } catch (_) {}
    spooferProcess = null;
  }
  spooferConsoleLaunched = false;
  spooferLaunchInProgress = false;
  return { ok: true, status: 'stopped' };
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
            if (!parentEl || parentEl.id === 'm3z3z-ar-toast' || parentEl.id === 'm3z3z-void-btn' || parentEl.id === 'm3z3z-update-bar' || parentEl.closest?.('#m3z3z-spoofer-modal') || parentEl.closest?.('#m3z3z-update-bar')) continue;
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
      if (!document.body) return;

      if (!document.getElementById('m3z3z-spoofer-modal')) {
        const modal = document.createElement('div');
        modal.id = 'm3z3z-spoofer-modal';
        modal.style.cssText = [
          'position:fixed',
          'inset:0',
          'background:rgba(0,0,0,0.68)',
          'display:none',
          'align-items:center',
          'justify-content:center',
          'z-index:999999',
          'direction:rtl',
          'font-family:sans-serif'
        ].join(';');

        modal.innerHTML = \`
          <div style="width:410px;background:#18191c;color:#f2f3f5;border:1px solid #2b2d31;border-radius:12px;padding:18px;box-shadow:0 12px 32px rgba(0,0,0,0.5);">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
              <strong style="font-size:15px;">طور شاراتك — M3Z3Z</strong>
              <button id="m3z3z-spoofer-close" style="background:none;border:none;color:#b5bac1;font-size:18px;cursor:pointer;">✕</button>
            </div>
            <div style="background:linear-gradient(135deg,#5865f2,#23a55a);color:#fff;border-radius:10px;padding:12px;margin-bottom:12px;text-align:center;font-weight:800;font-size:18px;letter-spacing:0.3px;">
              تم تفعيل تطوير الشارات
            </div>
            <div id="m3z3z-spoofer-status" style="font-size:12px;color:#949ba4;margin-bottom:10px;">الحالة: جاهز</div>
            <div style="display:flex;gap:8px;margin-bottom:10px;">
              <input id="m3z3z-token-input" type="password" placeholder="الصق التوكن هنا لحفظه/نسخه" style="flex:1;padding:8px 10px;border-radius:8px;border:1px solid #3f4147;background:#111214;color:#f2f3f5;font-size:12px;direction:ltr;" />
              <button id="m3z3z-copy-token-btn" style="padding:8px 12px;border:none;border-radius:8px;background:#23a55a;color:#fff;font-weight:700;cursor:pointer;white-space:nowrap;">نسخ التوكن</button>
            </div>
            <div style="display:flex;flex-direction:column;gap:8px;">
              <button id="m3z3z-run-quest-btn" style="padding:10px;border:none;border-radius:8px;background:#3ba55c;color:#fff;font-weight:700;cursor:pointer;text-align:right;">[Q] تشغيل سكربت الكويستات (Quests)</button>
              <button data-opt="1" class="m3z3z-spoofer-opt" style="padding:10px;border:none;border-radius:8px;background:#5865f2;color:#fff;font-weight:700;cursor:pointer;text-align:right;">[1] فتح / تشغيل M3Z3Z_badges (مرة واحدة)</button>
              <button data-opt="2" class="m3z3z-spoofer-opt" style="padding:10px;border:none;border-radius:8px;background:#2b2d31;color:#f2f3f5;font-weight:700;cursor:pointer;text-align:right;">[2] إيقاف العمليات النشطة</button>
              <button data-opt="3" class="m3z3z-spoofer-opt" style="padding:10px;border:none;border-radius:8px;background:#da373c;color:#fff;font-weight:700;cursor:pointer;text-align:right;">[3] خروج كامل</button>
            </div>
            <pre id="m3z3z-spoofer-log" style="margin-top:12px;background:#111214;color:#dbdee1;padding:10px;border-radius:8px;font-size:11px;max-height:140px;overflow:auto;direction:ltr;text-align:left;white-space:pre-wrap;"></pre>
          </div>
        \`;

        document.body.appendChild(modal);

        const tokenInput = modal.querySelector('#m3z3z-token-input');
        const copyBtn = modal.querySelector('#m3z3z-copy-token-btn');
        const questBtn = modal.querySelector('#m3z3z-run-quest-btn');
        const statusEl = modal.querySelector('#m3z3z-spoofer-status');
        const logEl = modal.querySelector('#m3z3z-spoofer-log');

        try {
          const savedToken = localStorage.getItem('m3z3z_saved_token_v1') || '';
          if (savedToken && tokenInput) tokenInput.value = savedToken;
        } catch (_) {}

        copyBtn?.addEventListener('click', async () => {
          const val = (tokenInput?.value || '').trim();
          if (!val) {
            if (statusEl) statusEl.textContent = 'الحالة: أدخل توكناً أولاً للنسخ.';
            return;
          }
          try {
            localStorage.setItem('m3z3z_saved_token_v1', val);
          } catch (_) {}
          const res = await window.m3z3zBridge?.copyDiscordToken?.(val);
          if (res?.ok) {
            if (statusEl) statusEl.textContent = 'الحالة: تم نسخ التوكن — الصق في CMD بـ Ctrl+V.';
            if (logEl) logEl.textContent += '> token copied to clipboard (session preserved)\\n';
          } else {
            if (statusEl) statusEl.textContent = 'الحالة: تعذر نسخ التوكن.';
          }
        });

        questBtn?.addEventListener('click', async () => {
          try {
            const res = await window.m3z3zBridge?.executeQuestCode?.();
            if (res?.success) {
              if (statusEl) statusEl.textContent = 'الحالة: تم تشغيل سكربت الكويستات بنجاح.';
              if (logEl) logEl.textContent += '> quest-code.js executed\\n';
            } else {
              if (statusEl) statusEl.textContent = 'الحالة: فشل الكويست (' + (res?.error || 'error') + ')';
            }
          } catch (_) {
            if (statusEl) statusEl.textContent = 'الحالة: تعذر تشغيل الكويست.';
          }
        });

        modal.querySelector('#m3z3z-spoofer-close').addEventListener('click', () => {
          modal.style.display = 'none';
        });

        modal.querySelectorAll('.m3z3z-spoofer-opt').forEach((optBtn) => {
          optBtn.addEventListener('click', async () => {
            const opt = optBtn.getAttribute('data-opt');
            try {
              const res = await window.m3z3zBridge?.sendSpooferOption?.(opt);
              if (res?.ok) {
                statusEl.textContent = 'الحالة: تم تنفيذ الخيار [' + opt + ']';
                logEl.textContent += '> action [' + opt + '] -> ' + (res.status || 'ok') + '\\n';
                if (opt === '3') {
                  setTimeout(() => { modal.style.display = 'none'; }, 350);
                }
              } else {
                statusEl.textContent = 'الحالة: فشل التنفيذ (' + (res?.error || 'error') + ')';
              }
            } catch (_) {
              statusEl.textContent = 'الحالة: حدث خطأ';
            }
          });
        });
      }

      if (document.getElementById('m3z3z-void-btn')) return;

      const btn = document.createElement('button');
      btn.id = 'm3z3z-void-btn';
      btn.textContent = 'طور شاراتك';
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
        if (btn.dataset.busy === '1') return;
        btn.dataset.busy = '1';

        const modal = document.getElementById('m3z3z-spoofer-modal');
        const statusEl = modal?.querySelector('#m3z3z-spoofer-status');
        const tokenInput = modal?.querySelector('#m3z3z-token-input');
        if (modal) modal.style.display = 'flex';

        const savedToken = (tokenInput?.value || '').trim();
        if (savedToken) {
          await window.m3z3zBridge?.copyDiscordToken?.(savedToken).catch(() => {});
        }

        btn.disabled = true;
        const oldText = btn.textContent;
        btn.textContent = 'جاري الفتح...';

        try {
          const res = await window.m3z3zBridge?.startSpoofer?.();
          if (statusEl) {
            statusEl.textContent = res?.ok
              ? 'الحالة: تم تفعيل تطوير الشارات — الصق في CMD بـ Ctrl+V'
              : 'الحالة: فشل الفتح (' + (res?.error || 'error') + ')';
          }
          btn.textContent = res?.ok ? 'جاهز!' : 'فشل التنفيذ';
        } catch (_) {
          if (statusEl) statusEl.textContent = 'الحالة: حدث خطأ';
          btn.textContent = 'حدث خطأ';
        } finally {
          setTimeout(() => {
            btn.disabled = false;
            btn.dataset.busy = '0';
            btn.textContent = oldText;
          }, 2000);
        }
      });

      document.body.appendChild(btn);
    })();
  `, true).catch(() => {});
}

async function injectUpdateBar(win, payload) {
  if (!win || win.isDestroyed()) return;
  await win.webContents.executeJavaScript(`
    (() => {
      if (!document.body) return;
      const data = ${JSON.stringify(payload)};
      let bar = document.getElementById('m3z3z-update-bar');

      if (!bar) {
        bar = document.createElement('div');
        bar.id = 'm3z3z-update-bar';
        bar.style.cssText = [
          'position:fixed',
          'left:16px',
          'right:16px',
          'bottom:16px',
          'z-index:999999',
          'background:#18191c',
          'color:#f2f3f5',
          'border:1px solid #3f4147',
          'border-radius:12px',
          'padding:12px 16px',
          'display:flex',
          'align-items:center',
          'justify-content:space-between',
          'gap:12px',
          'direction:rtl',
          'font-family:sans-serif',
          'box-shadow:0 10px 28px rgba(0,0,0,0.55)'
        ].join(';');

        bar.innerHTML = \`
          <div id="m3z3z-update-text" style="font-size:13px;font-weight:600;">هل تود تحديث التطبيق؟</div>
          <div style="display:flex;gap:8px;flex-shrink:0;">
            <button id="m3z3z-update-yes" style="padding:7px 14px;border:none;border-radius:8px;background:#23a55a;color:#fff;font-weight:700;cursor:pointer;">نعم</button>
            <button id="m3z3z-update-no" style="padding:7px 14px;border:none;border-radius:8px;background:#2b2d31;color:#f2f3f5;font-weight:600;cursor:pointer;">ليس الآن</button>
          </div>
        \`;

        document.body.appendChild(bar);

        bar.querySelector('#m3z3z-update-no').addEventListener('click', async () => {
          bar.style.display = 'none';
          await window.m3z3zBridge?.postponeUpdate?.().catch(() => {});
        });

        bar.querySelector('#m3z3z-update-yes').addEventListener('click', async () => {
          const txt = bar.querySelector('#m3z3z-update-text');
          const yesBtn = bar.querySelector('#m3z3z-update-yes');
          const noBtn = bar.querySelector('#m3z3z-update-no');
          yesBtn.disabled = true;
          noBtn.disabled = true;
          if (txt) txt.textContent = 'جاري تحميل التحديث...';
          const res = await window.m3z3zBridge?.acceptUpdate?.().catch(() => ({ ok: false }));
          if (!res?.ok && txt) {
            txt.textContent = 'تعذر بدء التحديث: ' + (res?.error || 'خطأ');
            yesBtn.disabled = false;
            noBtn.disabled = false;
          }
        });
      }

      const txt = bar.querySelector('#m3z3z-update-text');
      const yesBtn = bar.querySelector('#m3z3z-update-yes');
      const noBtn = bar.querySelector('#m3z3z-update-no');
      bar.style.display = 'flex';

      if (data.state === 'available') {
        if (txt) txt.textContent = 'هل تود تحديث التطبيق؟ (الإصدار ' + (data.version || '') + ')';
        yesBtn.disabled = false;
        noBtn.disabled = false;
      } else if (data.state === 'progress') {
        if (txt) txt.textContent = 'جاري تحميل التحديث... ' + Math.round(data.percent || 0) + '%';
      } else if (data.state === 'downloaded') {
        if (txt) txt.textContent = 'اكتمل التحميل — جاري إغلاق التطبيق وتثبيت التحديث...';
      } else if (data.state === 'error') {
        if (txt) txt.textContent = 'خطأ في التحديث: ' + (data.message || '');
        yesBtn.disabled = false;
        noBtn.disabled = false;
      }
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
        },
        { type: 'separator' },
        {
          label: 'التحقق من التحديثات',
          click: async () => {
            if (!app.isPackaged) {
              dialog.showMessageBox(win, {
                type: 'info',
                title: 'التحديثات',
                message: 'التحقق من التحديثات يعمل فقط في النسخة المثبّتة.'
              });
              return;
            }
            manualUpdateCheck = true;
            try {
              await autoUpdater.checkForUpdates();
            } catch (_) {
              manualUpdateCheck = false;
              dialog.showMessageBox(win, {
                type: 'error',
                title: 'التحديثات',
                message: 'تعذر التحقق من التحديثات حالياً.'
              });
            }
          }
        }
      ]
    },
    { role: 'windowMenu' }
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

ipcMain.handle('copy-discord-token', async (_event, token) => {
  const cleaned = String(token ?? '').trim();
  if (!cleaned) return { ok: false, error: 'EMPTY_TOKEN' };
  clipboard.writeText(cleaned);
  return { ok: true };
});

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

ipcMain.handle('start-spoofer', async (event) => {
  const frameUrl = event.senderFrame?.url || '';
  if (!isAllowedDiscordUrl(frameUrl)) {
    return { ok: false, error: 'Invalid origin' };
  }
  const win = BrowserWindow.fromWebContents(event.sender);
  return startSpooferProcess(win);
});

ipcMain.handle('send-spoofer-option', async (event, option) => {
  const frameUrl = event.senderFrame?.url || '';
  if (!isAllowedDiscordUrl(frameUrl)) {
    return { ok: false, error: 'Invalid origin' };
  }
  const choice = String(option ?? '').trim();
  if (!['1', '2', '3'].includes(choice)) {
    return { ok: false, error: 'invalid-option' };
  }
  const win = BrowserWindow.fromWebContents(event.sender);

  if (choice === '1') {
    const opened = await launchSpooferExternalConsole(win);
    return { ok: opened.ok, status: opened.status || 'console-launched', error: opened.error };
  }
  if (choice === '2') {
    const stopped = await terminateSpooferExe();
    sendSpooferLogToWindow(win, 'info', 'تم إيقاف العمليات النشطة.');
    return { ok: true, status: stopped.status };
  }
  if (choice === '3') {
    await terminateSpooferExe();
    return { ok: true, status: 'closed' };
  }
  return { ok: false, error: 'invalid-option' };
});

ipcMain.handle('stop-spoofer', async (event) => {
  const frameUrl = event.senderFrame?.url || '';
  if (!isAllowedDiscordUrl(frameUrl)) {
    return { ok: false, error: 'Invalid origin' };
  }
  return terminateSpooferExe();
});

ipcMain.handle('accept-update', async () => {
  if (updateDownloadedReady) {
    stopSpooferProcess();
    autoUpdater.quitAndInstall(false, true);
    return { ok: true, mode: 'install' };
  }
  try {
    await autoUpdater.downloadUpdate();
    return { ok: true, mode: 'downloading' };
  } catch (err) {
    return { ok: false, error: err?.message || 'Download failed' };
  }
});

ipcMain.handle('postpone-update', () => ({ ok: true }));

function setupAutoUpdater(win) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;

  autoUpdater.on('update-available', (info) => {
    manualUpdateCheck = false;
    updateDownloadedReady = false;
    pendingUpdatePayload = { state: 'available', version: info?.version || '' };
    if (win && !win.isDestroyed()) {
      win.webContents.send('m3z3z-update-available', pendingUpdatePayload);
      injectUpdateBar(win, pendingUpdatePayload).catch(() => {});
    }
  });

  autoUpdater.on('update-not-available', () => {
    if (manualUpdateCheck) {
      manualUpdateCheck = false;
      dialog.showMessageBox(win, {
        type: 'info',
        title: 'التحديثات',
        message: 'أنت على آخر إصدار.'
      });
    }
  });

  autoUpdater.on('download-progress', (progress) => {
    pendingUpdatePayload = { state: 'progress', percent: progress?.percent || 0 };
    if (win && !win.isDestroyed()) {
      win.webContents.send('m3z3z-update-progress', pendingUpdatePayload);
      injectUpdateBar(win, pendingUpdatePayload).catch(() => {});
    }
  });

  autoUpdater.on('update-downloaded', () => {
    updateDownloadedReady = true;
    pendingUpdatePayload = { state: 'downloaded' };
    if (win && !win.isDestroyed()) {
      injectUpdateBar(win, pendingUpdatePayload).catch(() => {});
    }
    setTimeout(() => {
      stopSpooferProcess();
      autoUpdater.quitAndInstall(false, true);
    }, 800);
  });

  autoUpdater.on('error', (err) => {
    const wasManual = manualUpdateCheck;
    manualUpdateCheck = false;
    const errPayload = { state: 'error', message: err?.message || 'Unknown error' };
    if (win && !win.isDestroyed()) {
      win.webContents.send('m3z3z-update-error', errPayload);
      injectUpdateBar(win, errPayload).catch(() => {});
    }
    if (wasManual && win && !win.isDestroyed()) {
      dialog.showMessageBox(win, {
        type: 'error',
        title: 'التحديثات',
        message: `تعذر التحقق من التحديثات: ${err?.message || 'خطأ غير معروف'}`
      });
    }
  });

  if (app.isPackaged) {
    autoUpdater.checkForUpdates().catch(() => {});
    clearInterval(updateCheckInterval);
    updateCheckInterval = setInterval(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 6 * 60 * 60 * 1000);
  }
}

function createMainWindow() {
  const preloadPath = path.join(__dirname, 'preload.js');
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: fs.existsSync(preloadPath) ? preloadPath : undefined,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindowRef = win;
  buildAppMenu(win);
  setupAutoUpdater(win);

  win.loadURL(QUEST_HOME_URL);

  win.webContents.on('did-finish-load', async () => {
    await injectVoidButton(win);
    await applyArabicStateToWindow(win, arabicLocaleEnabled).catch(() => {});
    if (pendingUpdatePayload) {
      await injectUpdateBar(win, pendingUpdatePayload).catch(() => {});
    }
  });
}

app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  clearInterval(updateCheckInterval);
  stopSpooferProcess();
  if (process.platform !== 'darwin') app.quit();
});