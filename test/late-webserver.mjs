/*
 * Regression: on a cold start the Web server service may not exist yet when the
 * bundle is applied. The API routes must still mount once it does.
 * Run: node test/late-webserver.mjs
 */
import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'sbw-home-'))
process.env.USERPROFILE = home
process.env.HOME = home
await mkdir(join(home, '.dsh', 'dsh-per-session-folder'), { recursive: true })

const routes = new Map()
let server = null

const ctx = {
  fiber: { entry: undefined, scope: { uid: 1 } },
  get(name) {
    if (name === 'webServer') return server
    if (name === 'sessions') return { list: () => [], get: () => undefined }
    return undefined
  },
  // Cordis-like inject: run now when the service exists, else park the callback.
  inject(names, callback) {
    if (this.get(names[0]) != null) {
      callback()
      return () => {}
    }
    ;(this.__deferred ||= []).push(callback)
    return () => {}
  },
  on: () => () => {},
  effect: (fn) => { fn(); return () => {} },
  agents: { list: () => [] },
  logger: { info: () => {}, warn: console.warn, error: console.warn },
}

const plugin = await import(new URL('../lib/impl.js', import.meta.url).href)

const failures = []
const check = (label, ok, extra) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra === undefined ? '' : '  ' + JSON.stringify(extra)}`)
  if (!ok) failures.push(label)
}

plugin.apply(ctx, {})

check('no routes before the Web server exists', routes.size === 0, { routes: routes.size })

// The server comes up a moment later, exactly like a cold DSH start.
server = {
  register: (route) => {
    routes.set(route.path, route.handler)
    return () => routes.delete(route.path)
  },
}
for (const run of ctx.__deferred?.splice(0) || []) run()

check('routes mount after the server appears', routes.has('/dsh-per-session-folder/api/state'), { routes: routes.size })
check('all routes registered', routes.size >= 4, { count: routes.size })

await rm(home, { recursive: true, force: true }).catch(() => {})

if (failures.length > 0) {
  console.log('\nFAILED: ' + failures.join('; '))
  process.exit(1)
}
console.log('\nALL PASS')
