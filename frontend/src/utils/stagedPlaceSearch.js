import api from '../services/api'

/**
 * Type-ahead place search, fastest source first:
 *   1. /map/search-suggest — our own DB only, answers in milliseconds
 *   2. /map/search-simple  — adds the HTTP geocoders, 1–2 s
 *
 * `onQuick` fires with the DB suggestions unless the full answer got there
 * first; `onFull` fires with the complete list. Call the returned function to
 * cancel (superseded query, unmount) — no callback fires after that.
 */
const fullCache = new Map()
const FULL_CACHE_MAX = 50

export function stagedPlaceSearch(query, { onQuick, onFull, onError } = {}) {
  const q = String(query || '').trim()
  const cacheKey = q.toLowerCase()
  let cancelled = false
  let fullDone = false

  const cached = fullCache.get(cacheKey)
  if (cached) {
    onFull?.(cached)
    return () => {}
  }

  const controller = new AbortController()

  api
    .get('/map/search-suggest', { params: { q }, signal: controller.signal })
    .then((response) => {
      if (cancelled || fullDone) return
      const quick = response.data?.results || []
      if (quick.length > 0) onQuick?.(quick)
    })
    .catch(() => {
      /* best effort — the full search still answers */
    })

  api
    .get('/map/search-simple', { params: { q }, signal: controller.signal })
    .then((response) => {
      if (cancelled) return
      fullDone = true
      const results = response.data?.results || []
      // Do not remember an outage — the next attempt should retry.
      if (!response.data?.upstreamUnavailable) {
        if (fullCache.size >= FULL_CACHE_MAX) fullCache.delete(fullCache.keys().next().value)
        fullCache.set(cacheKey, results)
      }
      onFull?.(results)
    })
    .catch((error) => {
      if (cancelled) return
      fullDone = true
      onError?.(error)
    })

  return () => {
    cancelled = true
    controller.abort()
  }
}
