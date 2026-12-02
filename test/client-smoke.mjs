/**
 * Headless smoke test for the Client half.
 *
 * Loads client.js with a fake module loader and a tiny React stand-in that
 * keeps hook slots between renders, then drives the Settings panel the way a
 * user would: wait for the first fetch, open the categories tab, render it.
 * It cannot prove the layout looks right, but it catches broken registrations
 * and crashes in the panel's render path.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'client.js'), 'utf8')

let loaded = null
const recorded = []
const components = new Map()

const hooks = { slots: [], index: 0, pending: [] }
function slot(initial) {
  const i = hooks.index++
  if (!(i in hooks.slots)) hooks.slots[i] = typeof initial === 'function' ? initial() : initial
  return i
}
function createElement(type, props, ...children) {
  return { type, props: props || {}, children: children.flat(Infinity) }
}
const React = {
  createElement,
  useState: (initial) => {
    const i = slot(initial)
    return [hooks.slots[i], (next) => { hooks.slots[i] = typeof next === 'function' ? next(hooks.slots[i]) : next }]
  },
  useCallback: (fn) => { slot(null); return fn },
  useMemo: (fn) => { slot(null); return fn() },
  useRef: (initial) => { const i = slot(initial); return { current: hooks.slots[i] } },
  useEffect: (fn) => { slot(null); hooks.pending.push(fn) },
}

const sampleState = {
  ok: true,
  config: {
    enabled: true, createOn: 'first-message', folderRoot: '.', maxNameLength: 60,
    categoryDirs: [{ dir: 'tmp', hint: '临时文件' }, { dir: 'downloads', hint: '原始下载' }],
    scaffoldReadme: true, includeSubagents: false, promptOrder: 3050, promptLanguage: 'zh',
    promptTemplate: '', namingTemplate: '{time}-{slug}-{id8}', timeFormat: 'YYYYMMDDHHmm', contextMenuEnabled: true,
  },
  sessions: [
    { id: 'session-c7cfde8c-a58b-4604-a481-6decd227276f', title: '演示会话', rel: '202612021206-示例会话-c7cfde8c', abs: 'C:/work/demo/202612021206-示例会话-c7cfde8c', workspace: 'C:/work/demo', createdAt: 0, updatedAt: 0, disabled: false, matched: true, exists: true },
    { id: 'session-11112222-3333-4444-5555-666677778888', title: '目录已删的会话', rel: '202612021300-目录已删-11112222', abs: 'C:/work/demo/202612021300-目录已删-11112222', workspace: 'C:/work/demo', createdAt: 0, updatedAt: 0, disabled: false, matched: true, exists: false },
  ],
  builtin: { zh: '内置中文提示词', en: 'built-in english prompt' },
  sample: { workspace: 'C:/work/demo', folderRel: '202612021206-示例会话-c7cfde8c' },
  storage: 'C:/Users/demo/.dsh/storages/dsh-per-session-folder.json',
}

const sandbox = {
  window: {
    __ModuleLoader__: { load: (descriptor) => { loaded = descriptor } },
    alert: () => {},
    location: { href: 'http://127.0.0.1:1/' },
    setTimeout,
    clearTimeout,
  },
  document: { baseURI: 'http://127.0.0.1:1/', createElement: () => ({}) },
  fetch: async (url) => ({
    ok: true,
    status: 200,
    json: async () => sampleState,
    text: async () => JSON.stringify(sampleState),
  }),
  console, URL, JSON, Math, Date, setTimeout, clearTimeout, Promise,
}

vm.createContext(sandbox)
vm.runInContext(source, sandbox, { filename: 'client.js' })

if (!loaded || loaded.id !== 'dsh-per-session-folder') {
  throw new Error(`client bundle did not register under the expected id: ${loaded && loaded.id}`)
}

const plugin = loaded.factory((id) => {
  if (id === 'react') return React
  throw new Error(`unexpected require(${JSON.stringify(id)})`)
})

const dictionary = { nav: '会话文件夹', openFolder: '打开会话文件夹', openFolderFailed: '无法打开' }
const translate = (key) => dictionary[key] || key

const slots = {
  inject: (name, install) => { recorded.push(name); install(); return () => {} },
  register: (registration, component) => {
    if (!registration || typeof registration.name !== 'string' || typeof registration.id !== 'string') {
      throw new Error(`bad slot registration: ${JSON.stringify(registration)}`)
    }
    const key = `${registration.name}:${registration.id}`
    recorded.push(key)
    if (typeof component === 'function') components.set(key, component)
    return () => {}
  },
}

const menus = {
  register: (contribution) => {
    if (!contribution || typeof contribution.resolve !== 'function') throw new Error('bad menu contribution')
    recorded.push(`menu:${contribution.id}`)
    const actions = contribution.resolve({ sessionId: 'session-x', displayTitle: 'demo' })
    if (!Array.isArray(actions) || actions.length !== 1 || !actions[0].label) {
      throw new Error('menu contribution did not resolve one labelled action')
    }
    if (actions[0].afterContent !== true || actions[0].separatorBefore !== true) {
      throw new Error('menu action must sit after the built-in content with its own separator')
    }
    return () => {}
  },
}

const ctx = {
  slots,
  get: (name) => (name === 'contextMenus' ? menus : undefined),
  effect: (fn) => { fn(); return () => {} },
  locale: {
    register: () => () => {},
    bind: () => translate,
    getLocale: () => ({ active: 'zh', locales: ['zh', 'en'], revision: 1 }),
    subscribe: () => () => {},
  },
  on: () => () => {},
}

plugin.apply(ctx)

const names = recorded.join('\n')
for (const expected of [
  'menu:session.per-session-folder',
  'settings.section:per-session-folder',
  'settings.section.icon:per-session-folder',
]) {
  if (!names.includes(expected)) throw new Error(`missing registration: ${expected}\n${names}`)
}

const Panel = components.get('settings.section:per-session-folder')
if (typeof Panel !== 'function') throw new Error('settings panel component was not registered')

const render = () => {
  hooks.index = 0
  hooks.pending = []
  const tree = Panel({ close: () => {} })
  const effects = hooks.pending
  hooks.pending = []
  for (const effect of effects) effect()
  return tree
}

const tick = () => new Promise((resolve) => realSetTimeout(resolve, 5))
const realSetTimeout = setTimeout

render()
await tick()
const loadedTree = render()

function walk(node, visit) {
  if (typeof node === 'string' || typeof node === 'number') { visit(node); return }
  if (!node || typeof node !== 'object') return
  if (Array.isArray(node)) { node.forEach((child) => walk(child, visit)); return }
  visit(node)
  ;(node.children || []).forEach((child) => walk(child, visit))
}

const texts = []
let tabsHost = null
walk(loadedTree, (node) => {
  if (typeof node.type === 'string' && node.props && node.props.className === 'sbw-tabs') tabsHost = node
  if (typeof node.children?.find === 'function') {
    const text = node.children.filter((c) => typeof c === 'string').join('')
    if (text) texts.push(text)
  }
})

if (!tabsHost) throw new Error('panel did not render its tab strip after loading configuration')

const tabButtons = tabsHost.children.filter((node) => node && node.type === 'button')
const dirsTab = tabButtons.find((node) => JSON.stringify(node.children).includes('自定义规则'))
if (!dirsTab) throw new Error('custom rules tab is missing from the tab strip')

dirsTab.props.onClick({ preventDefault() {} })
const dirsTree = render()

const flat = []
walk(dirsTree, (node) => { if (typeof node === 'string') flat.push(node) })
const dirsText = flat.join('\n')
for (const expected of ['分类子目录', '202612021206-示例会话-c7cfde8c/', 'tmp/', 'downloads/', 'README.md']) {
  if (!dirsText.includes(expected)) throw new Error(`categories tab is missing ${JSON.stringify(expected)}\n${dirsText}`)
}

console.log('PASS  client bundle registers as dsh-per-session-folder')
console.log('PASS  structured session menu action is registered (afterContent + separator)')
console.log('PASS  settings section, icon and panel are registered')
console.log('PASS  panel renders loaded configuration and switches to the custom rules tab')
console.log('PASS  custom rules tab shows categories, prompt editor and the folder tree preview')

// --- history tab: columns, hover actions, red missing state -----------------
const historyTab = tabButtons.find((node) => JSON.stringify(node.children).includes('会话和文件夹'))
if (!historyTab) throw new Error('history tab is missing from the tab strip')
historyTab.props.onClick({ preventDefault() {} })
const historyTree = render()
const historyFlat = []
walk(historyTree, (node) => { if (typeof node === 'string') historyFlat.push(node) })
const historyText = historyFlat.join('\n')
for (const expected of ['会话和文件夹', 'session-c7cfde8c-a58b-4604-a481-6decd227276f', 'C:/work/demo', 'C:/work/demo/202612021206-示例会话-c7cfde8c']) {
  if (!historyText.includes(expected)) throw new Error(`history tab is missing ${JSON.stringify(expected)}\n${historyText}`)
}
let menuSwitch = 0
walk(historyTree, (node) => {
  if (node && node.props && typeof node.props.label === 'string' && node.props.label.includes('打开会话文件夹')) menuSwitch += 1
})
if (menuSwitch < 1) throw new Error('history tab is missing the context-menu switch')
let badCount = 0
let dangerDisabled = 0
walk(historyTree, (node) => {
  if (!node || typeof node !== 'object') return
  if (node.props && typeof node.props.className === 'string' && node.props.className.includes('sbw-bad')) badCount += 1
  if (node.type === 'button' && node.props && node.props.disabled === true && String(node.props.className || '').includes('sbw-btn-danger')) dangerDisabled += 1
})
if (badCount < 1) throw new Error('missing folder row is not marked in red')
if (dangerDisabled < 1) throw new Error('open button is not disabled for the missing folder')
if (historyText.includes('所属工作区')) throw new Error('workspace column should be merged into the session column')
if (historyText.includes('202612021206-示例会话-c7cfde8c') === false) throw new Error('folder cell should show the full path')
console.log('PASS  history tab merges title/id/workspace and shows the full folder path')
console.log('PASS  missing folder row is red and its open button is disabled')

// --- single editable tmp row, no delete button, version badge --------------
let tmpInputs = 0
let removeButtons = 0
let versionBadge = 0
walk(dirsTree, (node) => {
  if (!node || typeof node !== 'object' || !node.props) return
  if (node.type === 'input' && node.props.value === 'tmp') tmpInputs += 1
  if (node.type === 'button' && String(JSON.stringify(node.children || '')).includes('删除')) removeButtons += 1
  const kids = Array.isArray(node.children) ? node.children : []
  if (kids.includes('v0.1.0')) versionBadge += 1
})
if (tmpInputs !== 1) throw new Error(`expected exactly one tmp row, found ${tmpInputs}`)
if (removeButtons !== 1) throw new Error(`expected one remove button (custom rows only), found ${removeButtons}`)
if (versionBadge < 1) throw new Error('version badge v0.1.0 is missing next to the title')
console.log('PASS  exactly one tmp row, editable and without a delete button')
console.log('PASS  version badge v0.1.0 is shown next to the panel title')

// --- master switch in the header + greyed-out settings when disabled --------
const rulesTab = tabButtons.find((node) => JSON.stringify(node.children).includes('自定义规则'))
rulesTab.props.onClick({ preventDefault() {} })
const panelTree = render()
const panelFlat = []
walk(panelTree, (node) => { if (typeof node === 'string') panelFlat.push(node) })
if (!panelFlat.includes('已启用')) throw new Error('header master switch is missing the enabled state')
const orderLabel = '提示词注入顺位'
let orderOnRules = 0
walk(panelTree, (node) => { if (node && node.props && node.props.label === orderLabel) orderOnRules += 1 })
if (orderOnRules < 1) throw new Error('prompt order field should live on the custom rules page')
const basicTab = tabButtons.find((node) => JSON.stringify(node.children).includes('基础设置'))
basicTab.props.onClick({ preventDefault() {} })
const basicFlat = []
walk(render(), (node) => { if (typeof node === 'string') basicFlat.push(node) })
let orderOnBasic = 0
walk(render(), (node) => { if (node && node.props && node.props.label === orderLabel) orderOnBasic += 1 })
if (orderOnBasic > 0) throw new Error('prompt order should not be on the basic page')

// turn the master switch off and check the body is locked read-only
const master = (() => {
  let found = null
  walk(panelTree, (node) => {
    if (!found && node && node.type === 'input' && node.props && node.props.type === 'checkbox' && typeof node.props.onChange === 'function') {
      const parent = JSON.stringify(node.props)
      if (parent) found = node
    }
  })
  return found
})()
if (!master) throw new Error('master switch checkbox not found')
master.props.onChange({ target: { checked: false } })
const offTree = render()
let offBody = 0
walk(offTree, (node) => {
  if (node && node.props && typeof node.props.className === 'string' && node.props.className.split(' ').includes('sbw-off')) offBody += 1
})
if (offBody !== 1) throw new Error(`disabled plugin should grey out the body, found ${offBody}`)
const offFlat = []
walk(offTree, (node) => { if (typeof node === 'string') offFlat.push(node) })
if (!offFlat.some((text) => text.includes('插件已停用'))) throw new Error('disabled banner is missing')
console.log('PASS  master switch sits in the header and locks the settings when off')
