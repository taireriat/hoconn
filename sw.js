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

// The number on the app icon (D93), kept in IndexedDB because the worker stops between pushes. Android
// has no such number. `change` gets the old count.
const badge = (change) => new Promise((resolve, reject) => {
  const open = indexedDB.open('hoconn-badge', 1)
  open.onupgradeneeded = () => open.result.createObjectStore('badge')
  open.onerror = () => reject(open.error)
  open.onsuccess = () => {
    const tx = open.result.transaction('badge', 'readwrite')
    const store = tx.objectStore('badge')
    const get = store.get('count')
    let count
    get.onsuccess = () => store.put(count = change(get.result ?? 0), 'count')
    tx.oncomplete = () => { open.result.close(); resolve(self.navigator.setAppBadge?.(count)) } // 0 removes it
    tx.onabort = () => { open.result.close(); reject(tx.error) }
  }
}).catch((e) => console.error('[badge]', e))

// The page on screen knows the exact number (lib/push.ts).
self.addEventListener('message', (event) => {
  if (event.data.type === 'badge') event.waitUntil(badge(() => event.data.count))
})

self.addEventListener('push', (event) => {
  const { title, room, kind } = event.data.json()
  const admin = kind === 'applicant' || kind === 'ready' // for admins, about users (D97)
  event.waitUntil((async () => {
    const visible = (await pages()).filter((c) => c.visibilityState === 'visible')
    const onScreen = room !== null && (await Promise.all(visible.map((c) => viewing(c, room)))).includes(true)
    if (onScreen && !mustShow) return
    // one notification per conversation, or per kind for admins; a newer one replaces it and alerts again
    const tag = room ?? (admin ? kind : 'test')
    await self.registration.showNotification(title, {
      tag, renotify: !onScreen, silent: onScreen, data: { room, admin, at: Date.now() }, icon: 'icons/icon-192.png',
    })
    // the page counts a request on the review tab too, a finished profile not
    if ((room !== null || kind === 'applicant') && visible.length === 0) await badge((n) => n + 1)
    if (onScreen) for (const n of await self.registration.getNotifications({ tag })) n.close()
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const { room, admin } = event.notification.data
  event.waitUntil((async () => {
    const [page] = await pages()
    if (!page) return self.clients.openWindow(room ? `./#/room/${room}` : admin ? './#/admin' : './')
    if (room) page.postMessage({ type: 'open', room })
    else if (admin) page.postMessage({ type: 'admin' })
    await page.focus()
  })())
})
