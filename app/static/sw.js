/* LifeBot · service worker: recibe los recordatorios (aunque la app esté cerrada) y los muestra.
   No guarda nada en caché: la app siempre se carga fresca del servidor. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'LifeBot 💜', {
    body: d.body || '', icon: '/icono-192.png', badge: '/icono-192.png', tag: d.tag || undefined, data: { url: d.url || '/' },
  }));
});

// Tocar el aviso abre LifeBot (o lo trae al frente) en la pantalla que corresponde.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(ventanas => {
    const v = ventanas[0];
    if (v) return v.focus().then(w => w.navigate ? w.navigate(url) : w);
    return self.clients.openWindow(url);
  }));
});
