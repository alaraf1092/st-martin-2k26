/// <reference lib="webworker" />
/**
 * Service worker: precaches the app shell (public assets only), serves the SPA
 * offline, and shows real Web Push notifications even when the app is closed.
 * Supabase API/realtime/storage requests are never cached — private financial
 * data always comes from the network.
 */
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: (string | { url: string; revision: string | null })[] };

cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);

// SPA navigation (offline-capable); never intercept Supabase auth callbacks on other origins.
registerRoute(new NavigationRoute(createHandlerBoundToURL(`${import.meta.env.BASE_URL}index.html`)));

// Same-origin static images/fonts only.
registerRoute(
  ({ url, request }) => url.origin === self.location.origin && ['image', 'font'].includes(request.destination),
  new CacheFirst({ cacheName: 'static-assets', plugins: [new ExpirationPlugin({ maxEntries: 60, maxAgeSeconds: 30 * 24 * 3600 })] }),
);

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

interface PushPayload { title: string; body: string; url?: string; tag?: string; kind?: string }

self.addEventListener('push', (event) => {
  let data: PushPayload = { title: "ST. MARTIN '26", body: 'You have a new update.' };
  try {
    if (event.data) data = { ...data, ...(event.data.json() as PushPayload) };
  } catch {
    if (event.data) data.body = event.data.text();
  }
  const scope = self.registration.scope;
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: `${scope}icons/icon-192.png`,
      badge: `${scope}icons/badge-96.png`,
      tag: data.tag,
      data: { url: data.url ? new URL(data.url.replace(/^\//, ''), scope).href : scope },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target: string = event.notification.data?.url ?? self.registration.scope;
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.registration.scope) && 'focus' in c) {
        await c.focus();
        if ('navigate' in c) await (c as WindowClient).navigate(target).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(target);
  })());
});
