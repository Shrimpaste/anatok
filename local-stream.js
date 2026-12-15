// A virtual media endpoint for this client tab only. No cache, origin fetch,
// post of a file, or network fallback. Native <video> handles decoding.
self.addEventListener('install', (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
const origin = new URL(self.registration.scope)
const prefix = origin.pathname + '__clip__/'
function request(port, args) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('read timeout')), 21000)
    port.onmessage = (e) => {
      clearTimeout(timer)
      if (e.data?.error) reject(Error('no source'))
      else resolve(e.data)
    }
    port.postMessage(args)
  })
}
function rangeOf(header, size) {
  if (!header) return [0, size - 1]
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header.trim())
  if (!match || (!match[1] && !match[2])) return null
  const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
  const end = match[1] && match[2] ? Math.min(size - 1, Number(match[2])) : size - 1
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return null
  return [start, end]
}
async function respond(event, name) {
  const item = await self.clients.get(event.clientId)
  if (!item || !/^[a-f0-9]{32}$/.test(name)) return new Response(null, { status: 404 })
  const { port1: port, port2 } = new MessageChannel()
  let ended = false
  function release() {
    if (ended) return
    ended = true
    port.postMessage({ op: 'close' })
    port.close()
  }
  try {
    item.postMessage({ scope: 'anatok-stream-v1', name }, [port2])
    const { size, type } = await request(port, { op: 'info' })
    const header = event.request.headers.get('Range')
    const range = rangeOf(header, size)
    if (!range) {
      release()
      return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
    }
    const [start, end] = range
    const headers = {
      'Accept-Ranges': 'bytes',
      'Content-Type': type,
      'Content-Length': String(end - start + 1),
      'Cache-Control': 'private, no-store',
    }
    if (header) headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size
    const init = { headers, status: header ? 206 : 200 }
    if (event.request.method === 'HEAD') {
      release()
      return new Response(null, init)
    }
    let pos = start
    return new Response(
      new ReadableStream({
        async pull(controller) {
          try {
            const { chunk } = await request(port, {
              op: 'read',
              start: pos,
              length: Math.min(262144, end - pos + 1),
            })
            if (ended) return
            if (!(chunk instanceof Uint8Array) || !chunk.length || pos + chunk.length > end + 1) throw Error()
            pos += chunk.length
            controller.enqueue(chunk)
            if (pos > end) {
              controller.close()
              release()
            }
          } catch {
            if (!ended) {
              controller.error(new Error('connection lost'))
              release()
            }
          }
        },
        cancel: release,
      }),
      init,
    )
  } catch {
    release()
    return new Response(null, { status: 503 })
  }
}
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  if (url.origin === origin.origin && url.pathname.startsWith(prefix)) {
    event.respondWith(
      respond(event, url.pathname.slice(prefix.length)).catch(() => new Response(null, { status: 503 })),
    )
  }
})

const shellFiles = {"":"1f62341829072296f9c064bfe757cdae5d20d37164d1e10ec564756cbfaa9b26","mark.svg":"581e6bcdab740e8a7dd96ed11ef0b77ab29d3e94c2204d3c3fdf317abd4d6d09","assets/jsQR-b544cf2eb9fc.js":"b544cf2eb9fca8ddbcc7133129ef5360684c964b89deab5eed359843d7d60ea0"}
// The build injects a closed list of shell paths and their exact digests.
// Only the bare entry URL, icon and optional QR module qualify. The catalog,
// media, query strings, fragments and any user-supplied URLs are excluded.
const shellPrefix = 'anatok-public:' + self.registration.scope + ':'
const shellName = shellPrefix + shellFiles[''].slice(0, 20)
const shellTargets = new Map(Object.entries(shellFiles).map(([file, hash]) =>
  [new URL(file, self.registration.scope).href, hash]))
const ongoing = new Map()

async function validated(url, response) {
  if (!response.ok || response.redirected || response.type === 'opaque') return false
  const bytes = await response.clone().arrayBuffer()
  if (bytes.byteLength > 650000) return false
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, n => n.toString(16).padStart(2,'0')).join('') === shellTargets.get(url)
}
async function saveShell(url) {
  if (!shellTargets.has(url)) return
  if (ongoing.has(url)) return ongoing.get(url)
  const task = (async () => {
    const cache = await caches.open(shellName)
    if (await cache.match(url)) return
    for (const mode of ['force-cache', 'reload']) {
      const response = await fetch(url, {cache: mode, credentials: 'omit', redirect:'error', referrerPolicy:'no-referrer'})
      if (await validated(url, response)) {
        await cache.put(url, response)
        return
      }
    }
  })()
  ongoing.set(url, task)
  try { await task } finally { ongoing.delete(url) }
}
async function prepareShell() {
  // Camera code is only requested when the user elects to scan a reply.
  const root = self.registration.scope
  await Promise.all([saveShell(root), saveShell(new URL('mark.svg', root).href)])
  const cache = await caches.open(shellName)
  if (await cache.match(root)) {
    for (const key of await caches.keys()) {
      if (key.startsWith(shellPrefix) && key !== shellName) await caches.delete(key)
    }
  }
}
self.addEventListener('message', event => {
  if (event.data === 'anatok-cache-shell' && event.source?.url.startsWith(self.registration.scope)) {
    event.waitUntil(prepareShell().catch(() => {}))
  }
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const target = new URL(event.request.url)
  target.hash = ''
  const url = target.href
  if (!shellTargets.has(url)) return
  event.respondWith((async () => {
    try {
      const cache = await caches.open(shellName)
      const cached = await cache.match(url)
      if (cached) return cached
    } catch { /* site storage may be disabled */ }
    const response = await fetch(event.request)
    try {
      if (await validated(url, response)) {
        const cache = await caches.open(shellName)
        await cache.put(url, response.clone())
      }
    } catch { /* online access still works without cache storage */ }
    return response
  })())
})
