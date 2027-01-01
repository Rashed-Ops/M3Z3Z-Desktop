(() => {
  const modal = document.getElementById('m3z3z-spoofer-modal');
  if (modal) {
    modal.style.display = 'flex';
  }

  if (window.m3z3zBridge?.startSpoofer) {
    window.m3z3zBridge.startSpoofer().then((res) => {
      const statusEl = document.getElementById('m3z3z-spoofer-status');
      if (statusEl) {
        statusEl.textContent = res?.ok
          ? `الحالة: قيد التشغيل (${res.status || 'ok'})`
          : `الحالة: فشل التشغيل (${res?.error || 'error'})`;
      }
    }).catch(() => {});
  }
})();