import { lazy, type ComponentType } from 'react'

/**
 * Enhanced React.lazy that retries fetching chunks on network or version-skew failures.
 * If fetching a chunk still fails after retries (e.g. after a new Vercel deployment),
 * it performs a one-time automatic page refresh to obtain the latest index.html and chunk hashes.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  componentImport: () => Promise<{ default: T }>,
  chunkName?: string
) {
  return lazy(async () => {
    const pageRefreshedKey = `serviceops:chunk_refresh:${chunkName || 'generic'}`

    try {
      return await componentImport()
    } catch (initialErr) {
      console.warn(`[LazyLoad] Retrying chunk '${chunkName || 'unknown'}' after error:`, initialErr)

      // First retry after a short delay
      try {
        await new Promise((resolve) => setTimeout(resolve, 300))
        return await componentImport()
      } catch (secondErr) {
        console.warn(`[LazyLoad] Second attempt failed for chunk '${chunkName || 'unknown'}':`, secondErr)

        // Check if we already tried refreshing the page once
        const hasRefreshed = typeof sessionStorage !== 'undefined'
          ? sessionStorage.getItem(pageRefreshedKey)
          : null

        if (!hasRefreshed && typeof window !== 'undefined') {
          try {
            sessionStorage.setItem(pageRefreshedKey, '1')
          } catch {
            /* ignore */
          }
          // Force reload to get latest Vercel bundle
          window.location.reload()
          // Return a pending promise so React waits for reload
          return new Promise(() => {})
        }

        // Already refreshed once, clear key and throw
        try {
          sessionStorage.removeItem(pageRefreshedKey)
        } catch {
          /* ignore */
        }
        throw secondErr
      }
    }
  })
}
