/* global self, clients */
const scope = self.registration.scope;
const cacheName = 'winco-desktop-notifications-v1';
self.addEventListener('push', event => {
  event.waitUntil((async () => {
    const item = event.data?.json();
    const saved = await (await caches.open(cacheName)).match(new URL('push-device',scope));
    if (!saved || !item?.notice || (await saved.json()).device !== item.device) return;
    const body = ({new_order:'A new order is in Notifications.', shared_quote:'A shared quote is in Notifications.'})[item.kind]
      || 'You have a new notification.';
    await self.registration.showNotification('WINCO', {body, tag:'winco-'+item.notice,
      icon:new URL('brand/icon-192.png',scope).href});
  })());
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await clients.matchAll({type:'window',includeUncontrolled:true});
    const app = windows.find(client => {
      const page = new URL(client.url);
      return page.origin === new URL(scope).origin && [scope,scope+'index.html'].includes(page.origin+page.pathname);
    });
    if (app) {
      await app.focus();
      app.postMessage({type:'winco-open-notifications'});
    } else {
      await clients.openWindow(new URL('?notifications=1',scope).href);
    }
  })());
});
