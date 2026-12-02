/*
 * Contract of POST /dsh-per-session-folder/api/reveal:
 * it opens the folder this plugin froze for the session; it never invents a new
 * name, but it does restore a recorded folder that was deleted.
 * Run: node test/reveal.mjs
 */
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'

const home = await mkdtemp(join(tmpdir(), 'sbw-home-'))
const workspace = await mkdtemp(join(tmpdir(), 'sbw-ws-'))
process.env.USERPROFILE = home
process.env.HOME = home
await mkdir(join(home, '.dsh', 'dsh-per-session-folder'), { recursive: true })

const sessions = new Map([
  ['session-nofolder', { header: { id: 'session-nofolder', cwd: workspace, createdAt: Date.now() } }],
  ['session-deleted', { header: { id: 'session-deleted', cwd: workspace, createdAt: Date.now() } }],
])
for (const [id, session] of sessions) sessions.set(id, { ...session, id })

// A session with a healthy folder that this process never loaded: the record
// alone must be enough to open it (regression: "session not found").
await mkdir(join(workspace, '202612021300-记录仍在的会话-bbbbcccc'), { recursive: true })

// A session whose recorded folder has since been deleted by hand.
const relative = '202612021206-已删除的会话-abcdef12'
await writeFile(
  join(home, '.dsh', 'dsh-per-session-folder', 'state.json'),
  JSON.stringify({
    version: 1,
    sessions: {
      'session-recordonly': {
        id: 'session-recordonly',
        rel: '202612021300-记录仍在的会话-bbbbcccc',
        title: '记录仍在的会话',
        workspace,
        createdAt: Date.now(),
        stamp: '202612021300',
        slug: '记录仍在的会话',
        aliases: [],
      },
      'session-deleted': {
        id: 'session-deleted',
        rel: relative,
        title: '已删除的会话',
        workspace,
        createdAt: Date.now(),
        stamp: '202612021206',
        slug: '已删除的会话',
        aliases: [],
      },
    },
    disabled: {},
  }),
)

const routes = new Map()
const ctx = {
  fiber: { entry: undefined, scope: { uid: 1 } },
  get(name) {
    if (name === 'webServer') {
      return { register: (route) => { routes.set(route.path, route.handler); return () => {} } }
    }
    if (name === 'sessions') return { list: () => [...sessions.values()], get: (id) => sessions.get(id) }
    return undefined
  },
  on: () => () => {},
  effect: (fn) => { fn(); return () => {} },
  // Cordis-like inject: run now when the service exists, else park the callback.
  inject(names, callback) {
    if (this.get(names[0]) != null) {
      callback()
      return () => {}
    }
    ;(this.__deferred ||= []).push(callback)
    return () => {}
  },
  agents: { list: () => [] },
  logger: { info: () => {}, warn: console.warn, error: console.warn },
}

const plugin = await import(new URL('../lib/impl.js', import.meta.url).href)
plugin.apply(ctx, {})
await new Promise((r) => setTimeout(r, 300))

const routePath = '/dsh-per-session-folder/api/reveal'

function call(sessionId) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 0,
      headers: {},
      setHeader(k, v) { this.headers[k] = v },
      end(body) { resolve({ status: this.statusCode, body: JSON.parse(body) }) },
    }
    const payload = Buffer.from(JSON.stringify({ sessionId }))
    const req = {
      method: 'POST',
      headers: { 'content-length': String(payload.length) },
      async *[Symbol.asyncIterator]() { yield payload },
    }
    routes.get(routePath)(req, res)
  })
}

const failures = []
const check = (label, ok, extra) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra === undefined ? '' : '  ' + JSON.stringify(extra)}`)
  if (!ok) failures.push(label)
}

check('route registered', routes.has(routePath))

const unknown = await call('session-missing')
check('unknown session -> 404', unknown.status === 404 && unknown.body.error === 'session not found', unknown.body)

const noFolder = await call('session-nofolder')
check('known session without folder -> 409', noFolder.status === 409 && noFolder.body.error === 'no folder for this session', noFolder.body)
const invented = (await readdir(workspace)).filter((name) => name.endsWith('-nofolder'))
check('no folder is invented on reveal', invented.length === 0, invented)

const deleted = await call('session-deleted')
check('deleted folder -> 409 without recreating it', deleted.status === 409 && deleted.body.error === 'folder is missing', deleted.body)
check('deleted folder stays deleted', !existsSync(join(workspace, '202612021206-已删除的会话-abcdef12')), null)

const recordOnly = await call('session-recordonly')
check('record alone opens without the session service', recordOnly.status === 200 && recordOnly.body.ok === true, recordOnly.body)

// A lost record must not break the menu: the frozen id8 suffix identifies the folder.
await mkdir(join(workspace, '手工建的会话-nofolder'), { recursive: true })
const adopted = await call('session-nofolder')
check('folder is recovered from its id8 suffix', adopted.status === 200 && adopted.body.ok === true, adopted.body)

await rm(home, { recursive: true, force: true }).catch(() => {})
await rm(workspace, { recursive: true, force: true }).catch(() => {})

if (failures.length > 0) {
  console.log('\nFAILED: ' + failures.join('; '))
  process.exit(1)
}
console.log('\nALL PASS')
