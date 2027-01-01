(() => {
  const amount = 5; // عدّل الكمية حسب رصيد Orbs المتاح لديك

  const webpackChunk = window.webpackChunkdiscord_app;
  if (!Array.isArray(webpackChunk)) {
    throw new Error('webpackChunkdiscord_app غير متوفر في هذه الصفحة.');
  }

  const cache = webpackChunk.push([[Symbol('m3z3z-void')], 0, (r) => r]).c;
  const client = Object.values(cache || {})
    .flatMap((m) => Object.values(m?.exports || {}))
    .find((o) => o && typeof o.post === 'function' && o.del && o.put && !o.call);

  if (!client) {
    throw new Error('تعذر العثور على عميل الطلبات الداخلي في Discord.');
  }

  return client.post({
    url: '/users/@me/virtual-currency/orb-void',
    body: {
      sink_id: '1586948886608478208',
      quantity: amount,
      batch_timestamp: new Date().toISOString()
    }
  });
})();