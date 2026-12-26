// The mode is fixed when the document loads. Entering or leaving requires a full navigation.
export const demoMode = typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("demo") === "admin"

export const demoKey = (key) => demoMode ? `glowora-demo-v1:${key}` : key

export function enterAdminDemo() {
  const url = new URL(window.location.href)
  url.searchParams.set("demo", "admin")
  url.hash = "#/admin"
  window.location.assign(url.href)
}

export function leaveAdminDemo(toStore = false) {
  const url = new URL(window.location.href)
  url.searchParams.delete("demo")
  url.hash = toStore ? "#/" : "#/admin"
  window.location.assign(url.href)
}
