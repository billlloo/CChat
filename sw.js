// CChat service worker：Web Push 通知（scope = /CChat/ 子路徑）。
// 唔 cache 任何嘢，避免舊版 code 黐住；淨係處理 push 同通知點擊。
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = {}; }
  const title = data.title || 'CChat';
  const options = {
    body: data.body || '有新訊息',
    icon: data.icon || 'icon.svg',
    badge: data.icon || 'icon.svg',
    tag: data.messageId || 'cchat-message',
    data: { url: data.url || './' },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of clients) {
      if (client.url.startsWith(self.registration.scope)) {
        await client.focus();
        if ('navigate' in client) { try { await client.navigate(target); } catch { /* 已開住就唔跳 */ } }
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
