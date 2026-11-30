// API metadata only: page layout, components and styles are unchanged.
function requestKey() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('')
}

export function createGuardedFetch(fetcher, origin, newKey = requestKey) {
  const versions = new Map()
  const visitCases = new Map()
  const creates = new Map()

  async function rememberVersion(response, path, method) {
    if (!response.ok) return
    if (/^\/api\/auth\/(login|logout)$/.test(path)) {
      versions.clear()
      visitCases.clear()
      creates.clear()
      return
    }
    if (/^\/api\/consultations\/[1-9]\d*(?:\/complete)?$/.test(path)) {
      const etag = response.headers.get('etag')
      if (etag && ['GET', 'PATCH', 'POST'].includes(method)) {
        try {
          const { record } = await response.clone().json()
          if (record?.id) {
            versions.set(String(record.id), etag)
            if (record.visitId) visitCases.set(String(record.visitId), String(record.id))
          }
        } catch { /* Non-JSON responses retain the caller's normal error handling. */ }
      }
    }
  }

  return async function guardedFetch(input, init = {}) {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url, origin)
    if (url.origin !== origin || !url.pathname.startsWith('/api/')) return fetcher(input, init)
    const method = (init.method || input?.method || 'GET').toUpperCase()
    const headers = new Headers(init.headers || input?.headers)
    const path = url.pathname
    const match = path.match(/^\/api\/consultations\/([1-9]\d*)(?:\/complete)?$/)
    let caseId = match?.[1]
    if (!caseId && method === 'PATCH' && /^\/api\/visits\/[1-9]\d*\/status$/.test(path)) {
      try {
        if (JSON.parse(init.body)?.action === 'PAUSE') caseId = visitCases.get(path.split('/')[3])
      } catch { /* The server validates malformed bodies. */ }
    }
    if (caseId && method !== 'GET' && versions.has(caseId) && !headers.has('if-match')) {
      headers.set('if-match', versions.get(caseId))
    }
    const options = { ...init, headers }

    if (method === 'POST' && path === '/api/prescriptions' && typeof init.body === 'string') {
      const fingerprint = `${path}\n${headers.get('idempotency-key') || ''}\n${init.body}`
      let entry = creates.get(fingerprint)
      if (entry?.pending) return (await entry.pending).clone()
      if (!entry) {
        entry = { key: headers.get('idempotency-key') || newKey() }
        // Bound tab-local memory; nothing is written to persistent browser storage.
        if (creates.size >= 128) {
          const removable = [...creates].find(([, value]) => !value.pending)
          if (removable) creates.delete(removable[0])
        }
        creates.set(fingerprint, entry)
      }
      headers.set('idempotency-key', entry.key)
      entry.pending = (async () => {
        try {
          const response = await fetcher(input, options)
          if (response.status < 500) creates.delete(fingerprint)
          return response
        } finally {
          // An uncertain network/5xx result retries with the same key.
          entry.pending = null
        }
      })()
      return (await entry.pending).clone()
    }
    const response = await fetcher(input, options)
    await rememberVersion(response, path, method)
    return response
  }
}

export function installRequestGuards(target = window) {
  const installed = Symbol.for('hanui.requestGuards.installed')
  if (target[installed]) return
  target.fetch = createGuardedFetch(target.fetch.bind(target), target.location.origin)
  target[installed] = true
}
