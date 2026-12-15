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
