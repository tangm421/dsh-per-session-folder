import { mkdtemp, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const home = await mkdtemp(join(tmpdir(), 'sbw-home-'))
process.env.USERPROFILE = home
process.env.HOME = home
await mkdir(join(home, '.dsh', 'dsh-per-session-folder'), { recursive: true })

const workspace = await mkdtemp(join(tmpdir(), 'sbw-ws-'))
const plugin = await import(new URL('../lib/impl.js', import.meta.url).href)

const handlers = new Map()
const sessionTitle = { value: '', get: () => (sessionTitle.value ? { title: sessionTitle.value } : undefined) }
let current
const sessions = { list: () => [], get: (id) => (current && current.id === id ? current : undefined) }

const ctx = {
  fiber: { entry: undefined, scope: { uid: 1 } },
  get(name) {
    if (name === 'sessionTitle') return sessionTitle
    if (name === 'sessions') return sessions
    if (name === 'webServer') return { register: () => () => {} }
    return undefined
  },
  on(event, fn) {
    if (!handlers.has(event)) handlers.set(event, [])
    handlers.get(event).push(fn)
    return () => {}
  },
  effect(fn) {
    const result = fn()
    return typeof result === 'function' ? result : () => {}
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
  agents: { list: () => [] },
  logger: { info: () => {}, warn: (m) => console.warn('WARN', m), error: () => {} },
}

await plugin.apply(ctx, {})

const emit = (event, ...args) => {
  for (const fn of handlers.get(event) ?? []) fn(...args)
}

const base = { header: { id: 'c7cfde8c-a58b-4604-a481-6decd227276f', cwd: workspace, createdAt: Date.now() } }
base.id = base.header.id
base.snapshotEvents = () => []
current = base

const results = []
const check = (name, ok, detail = '') => results.push({ name, ok, detail })
const folders = async () => (await readdir(workspace)).filter((d) => !d.startsWith('.'))

emit('session/event', base, {
  type: 'user/message',
  seq: 1,
  time: Date.now(),
  data: { id: 'm1', content: [{ type: 'text', text: '编写dsh会话文件夹命名规则，顺便验证一下命名是否稳定' }], source: { kind: 'user' } },
})
await new Promise((r) => setTimeout(r, 400))

const created = (await folders())[0] ?? ''
check('folder created with time-slug-id8', /^\d{12}-编写dsh会话文件夹命名规则-c7cfde8c$/.test(created), created)
check('README exists', await stat(join(workspace, created, 'README.md')).then(() => true, () => false))
check('tmp exists', await stat(join(workspace, created, 'tmp')).then(() => true, () => false))
const readmeText = await readFile(join(workspace, created, 'README.md'), 'utf8')
check('README uses local time', /创建时间：\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} \(UTC[+-]\d{2}:\d{2}\)/.test(readmeText), readmeText.split('\n')[3])
check('README records the session id', readmeText.includes('会话 ID：`c7cfde8c-a58b-4604-a481-6decd227276f`'), readmeText.split('\n')[2])

/* model generated title: must not rename */
sessionTitle.value = '模型自动起的标题'
emit('session/event', base, {
  type: 'session/title',
  seq: 2,
  time: Date.now(),
  data: { title: '模型自动起的标题', source: 'provider', messageSeqs: [] },
})
await new Promise((r) => setTimeout(r, 300))
let after = await folders()
check('model title does not rename', after.length === 1 && after[0] === created, JSON.stringify(after))

/* manual rename: the folder is frozen, nothing moves and no junction appears */
sessionTitle.value = '我手动改的标题'
emit('session/event', base, {
  type: 'session/title',
  seq: 3,
  time: Date.now(),
  data: { title: '我手动改的标题', source: 'user', messageSeqs: [] },
})
await new Promise((r) => setTimeout(r, 500))
after = await folders()
check('manual rename does not move the folder', after.length === 1 && after[0] === created, JSON.stringify(after))
check(
  'folder still readable after rename',
  await stat(join(workspace, created, 'README.md')).then(() => true, () => false),
)
check('no old-name junction is created', after.length === 1, JSON.stringify(after))

const stateFile = join(home, '.dsh', 'dsh-per-session-folder', 'state.json')
const state = JSON.parse(await readFile(stateFile, 'utf8'))
const record = state.sessions?.[base.id]
check('record keeps the frozen name', record?.rel === created, JSON.stringify(record?.rel))

/* the folder was deleted outside the app: the next turn recreates it in place */
await rm(join(workspace, created), { recursive: true, force: true })
emit('turn/start', current)
await new Promise((r) => setTimeout(r, 600))
const healed = (await folders())[0] ?? ''
check('deleted folder is recreated with the same frozen name', healed === created, JSON.stringify(healed))
check('recreated folder has README and tmp again', await stat(join(workspace, created, 'README.md')).then(() => true, () => false) && await stat(join(workspace, created, 'tmp')).then(() => true, () => false))
const healedText = await readFile(join(workspace, created, 'README.md'), 'utf8')
check('recreated README keeps the session id', healedText.includes(base.id), healedText.split('\n')[1])

check('no aliases recorded', !record?.aliases || record.aliases.length === 0, JSON.stringify(record?.aliases))

for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? '   ' + r.detail : ''}`)
const failed = results.filter((r) => !r.ok).length
console.log(failed === 0 ? 'ALL PASS' : `${failed} FAILED`)
await rm(workspace, { recursive: true, force: true }).catch(() => {})
await rm(home, { recursive: true, force: true }).catch(() => {})
process.exit(failed === 0 ? 0 : 1)
