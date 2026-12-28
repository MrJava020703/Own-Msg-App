// Relay Web Push Service Worker
self.addEventListener('push', (event) => {
  let payload = { title: 'Relay', body: 'New notification', data: {} };
  try {
    if (event.data) {
      payload = { ...payload, ...event.data.json() };
    }
  } catch {
    if (event.data) payload.body = event.data.text();
  }
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      tag: payload.data?.conversationId || 'relay-notification',
      data: payload.data,
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const id = event.notification.data?.conversationId;
  const url = id && /^[a-f0-9-]{36}$/i.test(id) ? '/app?c=' + encodeURIComponent(id) : '/app';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) return client.navigate(url).then((next) => (next || client).focus());
      }
      return self.clients.openWindow(url);
    })
  );
});
