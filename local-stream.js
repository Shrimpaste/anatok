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

const shellFiles = {"":"2d92aed49328432f6cf4edcba303a20eb8513a225e9fb58adf36edf2513ce3c6","assets/jsQR-b544cf2eb9fc.js":"b544cf2eb9fca8ddbcc7133129ef5360684c964b89deab5eed359843d7d60ea0","assets/mp4box-0b3c0a5dd616.js":"0b3c0a5dd6166eaa2f7022c8f1c7b123d1975dfb84984352549bd5464f605eed"}
const shellTemplate = ["<!doctype html>\n<html lang=\"zh-CN\">\n<head>\n  <meta charset=\"utf-8\">\n  <meta name=\"referrer\" content=\"no-referrer\">\n  <meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'self'; connect-src 'self' https://pair.anatok-6e32f.workers.dev/v1/return; media-src 'self' blob:; img-src 'self' blob: data:; script-src 'self' 'sha256-LYtsFAGVZ7Ko28Lz9/tsOFTCryF4+c0WAfNHcjPlpzc='; worker-src 'self'; style-src 'self' 'unsafe-inline'; form-action 'none'; object-src 'none'; base-uri 'none'\">\n  <meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content\">\n  <meta name=\"theme-color\" content=\"#0f1012\">\n  <meta name=\"apple-mobile-web-app-capable\" content=\"yes\">\n  <meta name=\"mobile-web-app-capable\" content=\"yes\">\n  <title>AnaTok｜系统解剖学</title>\n  <link rel=\"icon\" href=\"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0MCA0MCIgZmlsbD0ibm9uZSI+CiAgPHBhdGggZD0iTTEwIDMuM1ExMCAxIDEyLjUgMUgzMWE1IDUgMCAwIDEgNSA1djE1bC01LjUgMlY2SDEwWiIgZmlsbD0iI2ZmNzE4NSIvPgogIDxwYXRoIGQ9Ik0zMCAzNi43cTAgMi4zLTIuNSAyLjNIOWE1IDUgMCAwIDEtNS01VjE5bDUuNS0ydjE3SDMwWiIgZmlsbD0iIzFmYzljOSIvPgogIDxyZWN0IHg9IjciIHk9IjUiIHdpZHRoPSIyNiIgaGVpZ2h0PSIzMCIgcng9IjYuNSIgZmlsbD0iIzVhZjFjNiIgc3Ryb2tlPSIjMTAxNDE2IiBzdHJva2Utd2lkdGg9IjEuNzUiLz4KICA8cGF0aCBkPSJNMTYgMTMuOWExLjQgMS40IDAgMCAxIDIuMTUtMS4xOGw5LjEgNi4xYTEuNDEgMS40MSAwIDAgMSAwIDIuMzZsLTkuMSA2LjFBMS40IDEuNCAwIDAgMSAxNiAyNi4xWiIgZmlsbD0iIzEwMTYxOSIvPgo8L3N2Zz4K\" type=\"image/svg+xml\">\n  \n  <style id=\"at-theme\">","</style>\n</head>\n<body style=\"margin:0;background:#0f1012\">\n<div id=\"root\"><div class=\"pages-launch\"><img width=\"33\" height=\"33\" src=\"data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCA0MCA0MCIgZmlsbD0ibm9uZSI+CiAgPHBhdGggZD0iTTEwIDMuM1ExMCAxIDEyLjUgMUgzMWE1IDUgMCAwIDEgNSA1djE1bC01LjUgMlY2SDEwWiIgZmlsbD0iI2ZmNzE4NSIvPgogIDxwYXRoIGQ9Ik0zMCAzNi43cTAgMi4zLTIuNSAyLjNIOWE1IDUgMCAwIDEtNS01VjE5bDUuNS0ydjE3SDMwWiIgZmlsbD0iIzFmYzljOSIvPgogIDxyZWN0IHg9IjciIHk9IjUiIHdpZHRoPSIyNiIgaGVpZ2h0PSIzMCIgcng9IjYuNSIgZmlsbD0iIzVhZjFjNiIgc3Ryb2tlPSIjMTAxNDE2IiBzdHJva2Utd2lkdGg9IjEuNzUiLz4KICA8cGF0aCBkPSJNMTYgMTMuOWExLjQgMS40IDAgMCAxIDIuMTUtMS4xOGw5LjEgNi4xYTEuNDEgMS40MSAwIDAgMSAwIDIuMzZsLTkuMSA2LjFBMS40IDEuNCAwIDAgMSAxNiAyNi4xWiIgZmlsbD0iIzEwMTYxOSIvPgo8L3N2Zz4K\" alt=\"\">AnaTok<noscript>请启用 JavaScript 后重新打开。</noscript></div></div>\n<script type=\"module\">","</script>\n</body>\n</html>\n"]
// The build injects a closed list of shell paths and their exact digests.
// Only the bare entry URL and optional QR module qualify. The catalog,
// media, query strings, fragments and any user-supplied URLs are excluded.
const shellPrefix = 'anatok-public:' + self.registration.scope + ':'
const shellName = shellPrefix + shellFiles[''].slice(0, 20)
const shellTargets = new Map(Object.entries(shellFiles).map(([file, hash]) =>
  [new URL(file, self.registration.scope).href, hash]))

async function validated(url, response) {
  if (!response.ok || response.redirected || response.type === 'opaque') return false
  const bytes = await response.clone().arrayBuffer()
  if (bytes.byteLength > 650000) return false
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(hash, n => n.toString(16).padStart(2,'0')).join('') === shellTargets.get(url)
}
async function prepareShell(parts) {
  const root = self.registration.scope
  const cache = await caches.open(shellName)
  if (!(await cache.match(root))) {
    // Only code/style from the signed-off build qualify for the offline
    // entry. Data from a page is untrusted until the full digest matches.
    const [head, middle, tail] = shellTemplate
    if (typeof parts.style === 'string' && typeof parts.script === 'string' &&
        parts.style.length < 100000 && parts.script.length < 550000) {
      const page = head + parts.style + middle + parts.script + tail
      const response = new Response(page, {headers: {'content-type':'text/html; charset=utf-8'}})
      if (await validated(root, response)) await cache.put(root, response)
    }
    // An older open tab may be controlled by a newly installed worker.
    if (!(await cache.match(root))) {
      const page = await fetch(root, {cache:'reload', credentials:'omit', redirect:'error', referrerPolicy:'no-referrer'})
      if (await validated(root, page)) await cache.put(root, page)
    }
  }
  if (!(await cache.match(root))) return false
  for (const key of await caches.keys()) {
    if (key.startsWith(shellPrefix) && key !== shellName) await caches.delete(key)
  }
  return true
}
self.addEventListener('message', event => {
  if (event.data?.op !== 'anatok-cache-shell' || !event.source?.url.startsWith(self.registration.scope)) return
  const port = event.ports[0]
  if (!port) return
  event.waitUntil(prepareShell(event.data)
    .then(ready => port.postMessage({ ready }))
    .catch(() => port.postMessage({ ready: false }))
    .finally(() => port.close()))
})
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const target = new URL(event.request.url)
  target.hash = ''
  if (target.search === '?v=lan2' && target.origin + target.pathname === self.registration.scope)
    target.search = ''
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
