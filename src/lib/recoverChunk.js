// Recover stale lazy-loaded assets after a deployment, without a reload loop.
export function installChunkRecovery(target = window) {
  const key = "glowora-chunk-reload"
  target.addEventListener("vite:preloadError", (event) => {
    if (target.navigator.onLine === false) return
    try {
      const now = Date.now()
      const previous = Number(target.sessionStorage.getItem(key) || 0)
      if (now - previous < 60_000) return
      // If storage is unavailable, allow the React error boundary to show a retry.
      target.sessionStorage.setItem(key, String(now))
      event.preventDefault()
      target.location.reload()
    } catch {
      // Do not hide the original error when recovery is unavailable.
    }
  })
}
