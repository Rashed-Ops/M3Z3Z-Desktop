(() => {
  const TOKEN_STORAGE_KEY = 'm3z3z_saved_token_v1';

  const modal = document.getElementById('m3z3z-spoofer-modal');
  const statusEl = document.getElementById('m3z3z-spoofer-status');
  const logEl = document.getElementById('m3z3z-spoofer-log');
  const tokenInput = document.getElementById('m3z3z-token-input');

  function getSavedToken() {
    try {
      const fromInput = (tokenInput?.value || '').trim();
      if (fromInput) return fromInput;
      return (localStorage.getItem(TOKEN_STORAGE_KEY) || '').trim();
    } catch (_) {
      return '';
    }
  }

  function saveTokenWithoutLogout(nextToken) {
    const cleaned = String(nextToken || '').trim();
    if (!cleaned) return false;
    try {
      localStorage.setItem(TOKEN_STORAGE_KEY, cleaned);
      if (tokenInput && tokenInput.value !== cleaned) {
        tokenInput.value = cleaned;
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function appendLog(line) {
    if (!logEl) return;
    logEl.textContent += `${line}\n`;
    logEl.scrollTop = logEl.scrollHeight;
  }

  if (modal) {
    modal.style.display = 'flex';
  }

  const savedToken = getSavedToken();
  if (savedToken) {
    saveTokenWithoutLogout(savedToken);
    if (window.m3z3zBridge?.copyDiscordToken) {
      window.m3z3zBridge
        .copyDiscordToken(savedToken)
        .then((res) => {
          if (res?.ok) {
            appendLog('> token copied to clipboard (session kept alive)');
          }
        })
        .catch(() => {});
    }
  }

  if (window.m3z3zBridge?.startSpoofer) {
    window.m3z3zBridge
      .startSpoofer()
      .then((res) => {
        if (statusEl) {
          statusEl.textContent = res?.ok
            ? `الحالة: قيد التشغيل (${res.status || 'ok'}) — الصق التوكن في CMD بـ Ctrl+V`
            : `الحالة: فشل التشغيل (${res?.error || 'error'})`;
        }
      })
      .catch(() => {
        if (statusEl) {
          statusEl.textContent = 'الحالة: تعذر بدء التشغيل';
        }
      });
  }

  window.m3z3zBadgeHelper = {
    replaceToken: (newToken) => {
      const ok = saveTokenWithoutLogout(newToken);
      if (ok && window.m3z3zBridge?.copyDiscordToken) {
        window.m3z3zBridge.copyDiscordToken(String(newToken).trim()).catch(() => {});
      }
      return ok;
    },
    copyCurrentToken: async () => {
      const tok = getSavedToken();
      if (!tok || !window.m3z3zBridge?.copyDiscordToken) return { ok: false };
      return window.m3z3zBridge.copyDiscordToken(tok);
    },
    runQuests: async () => {
      if (window.m3z3zBridge?.executeQuestCode) {
        return window.m3z3zBridge.executeQuestCode();
      }
      return { success: false, error: 'QUEST_BRIDGE_UNAVAILABLE' };
    }
  };
})();