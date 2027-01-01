const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('m3z3zBridge', {
  executeQuestCode: () => ipcRenderer.invoke('execute-quest-code'),
  startSpoofer: () => ipcRenderer.invoke('start-spoofer'),
  sendSpooferOption: (option) => ipcRenderer.invoke('send-spoofer-option', option),
  stopSpoofer: () => ipcRenderer.invoke('stop-spoofer'),
  acceptUpdate: () => ipcRenderer.invoke('accept-update'),
  postponeUpdate: () => ipcRenderer.invoke('postpone-update'),
  setArabicLocale: (enabled) => ipcRenderer.invoke('set-arabic-locale', Boolean(enabled)),
  getArabicLocale: () => ipcRenderer.invoke('get-arabic-locale'),
  reportMissingTexts: (texts) => ipcRenderer.invoke('report-missing-texts', texts)
});

window.addEventListener('DOMContentLoaded', () => {
  if (!window.chrome) {
    window.chrome = {};
  }

  if (!window.chrome.runtime) {
    window.chrome.runtime = {
      lastError: null,
      sendMessage: (payload, callback) => {
        if (!payload || payload.action !== 'executeQuestCode') {
          window.chrome.runtime.lastError = { message: 'Unsupported action' };
          if (typeof callback === 'function') callback({ success: false });
          return;
        }

        window.m3z3zBridge
          .executeQuestCode()
          .then((res) => {
            window.chrome.runtime.lastError =
              res && res.success ? null : { message: res?.error || 'Injection failed' };
            if (typeof callback === 'function') callback(res);
          })
          .catch((err) => {
            window.chrome.runtime.lastError = { message: err.message || 'Injection failed' };
            if (typeof callback === 'function') callback({ success: false });
          });
      }
    };
  }
});