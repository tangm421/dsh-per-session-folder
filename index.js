// Thin loader shim.
//
// DSH imports a bundle through a plain `import(pathToFileURL(entry))`, and Node
// caches ES modules for the lifetime of the process. That cache covers this very
// file, so code changes only take effect after a full DSH restart. The unique
// query string below still matters for that restart: it guarantees a freshly
// evaluated `lib/impl.js` even if the process keeps any module identity around
// (for example when the same profile is reloaded in place).
//
// Keep this shim tiny and stable; the real plugin lives in lib/impl.js.

const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
const implementation = await import(new URL(`./lib/impl.js?stamp=${stamp}`, import.meta.url).href)

export const apply = implementation.apply
export const inject = implementation.inject
export const name = implementation.name
