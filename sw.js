// Web Push only (D90): shows notifications and opens the conversation. No caching, so the page always
// comes from the network and cannot get stuck on an old version.
self.addEventListener('install', () => self.skipWaiting())

// taireriat.github.io serves other sites too; only this app's pages count.
const pages = async () =>
  (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter((c) => c.url.startsWith(self.registration.scope))

// Is a page showing this conversation right now? The page answers (lib/push.ts); no answer in a second = no.
const viewing = (page, room) => new Promise((resolve) => {
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = (e) => resolve(e.data === true)
  setTimeout(() => resolve(false), 1000)
  page.postMessage({ type: 'viewing', room }, [port2])
})

// Safari takes push away from sites that receive one without showing it.
const mustShow = /Safari\//.test(self.navigator.userAgent) && !/Chrom(e|ium)\//.test(self.navigator.userAgent)

self.addEventListener('push', (event) => {
  const { title, room } = event.data.json()
  event.waitUntil((async () => {
    const visible = (await pages()).filter((c) => c.visibilityState === 'visible')
    const onScreen = room !== null && (await Promise.all(visible.map((c) => viewing(c, room)))).includes(true)
    if (onScreen && !mustShow) return
    // one notification per conversation; a newer one replaces it and alerts again
    const tag = room ?? 'test'
    await self.registration.showNotification(title, {
      tag, renotify: !onScreen, silent: onScreen, data: { room }, icon: 'icons/icon-192.png',
    })
    if (onScreen) for (const n of await self.registration.getNotifications({ tag })) n.close()
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const { room } = event.notification.data
  event.waitUntil((async () => {
    const [page] = await pages()
    if (!page) return self.clients.openWindow(room ? `./#/room/${room}` : './')
    if (room) page.postMessage({ type: 'open', room })
    await page.focus()
  })())
})
