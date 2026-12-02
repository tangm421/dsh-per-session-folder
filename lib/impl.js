/**
 * dsh-session-better-workspace — Host half.
 *
 * Soft per-session isolation *inside the current workspace*:
 *   1. creates `<workspace>/<folderRoot>/<title>-<time>/` for the session,
 *   2. scaffolds `tmp/` plus user-defined category folders,
 *   3. injects a system-prompt section telling the model which folder to use.
 *
 * It intentionally never calls `workingDirectory.set()`, never changes a
 * workspace, the sandbox or the approval policy, and never moves or deletes
 * files the user already has: the session keeps its original cwd and rights,
 * the folder is a convention shared with the model.
 */

import { execFile } from 'node:child_process'
import { access, lstat, mkdir, readFile, readdir, rename, rmdir, stat, symlink, unlink, writeFile } from 'node:fs/promises'
import { constants as FS, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'

const PLUGIN = 'dsh-per-session-folder'

/** Version comes from package.json so the badge and the release tag never drift. */
function readPackageVersion() {
  try {
    return JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version || '0.0.0'
  } catch {
    return '0.0.0'
  }
}

const PLUGIN_VERSION = readPackageVersion()
const LEGACY_PLUGIN = 'dsh-session-better-workspace'
const API_BASE = `/${PLUGIN}/api`
const SECTION_NAME = 'workspace:session-folder'
const STORAGE_DIR = resolve(homedir(), '.dsh', PLUGIN)
const LEGACY_STORAGE_DIR = resolve(homedir(), '.dsh', 'storages')
const STATE_FILE = resolve(STORAGE_DIR, 'state.json')
const OVERRIDE_FILE = resolve(STORAGE_DIR, 'config.json')
const LEGACY_STATE_FILE = resolve(LEGACY_STORAGE_DIR, `${PLUGIN}.json`)
const LEGACY_STATE_FILE_PRE_RENAME = resolve(LEGACY_STORAGE_DIR, `${LEGACY_PLUGIN}.json`)
const LEGACY_OVERRIDE_FILE = resolve(LEGACY_STORAGE_DIR, `${PLUGIN}.config.json`)
const LEGACY_OVERRIDE_FILE_PRE_RENAME = resolve(LEGACY_STORAGE_DIR, `${LEGACY_PLUGIN}.config.json`)

const DEFAULTS = {
  enabled: true,
  createOn: 'first-message',
  folderRoot: '.',
  namingTemplate: '{time}-{slug}-{id8}',
  timeFormat: 'YYYYMMDDHHmm',
  maxNameLength: 60,
  slugLength: 24,
  renameOnTitleChange: false,
  keepOldNameAliases: false,
  contextMenuEnabled: true,
  hideOldNameAliases: false,
  categoryDirs: [{ dir: 'tmp', hint: '临时文件、草稿、调试脚本与命令输出' }],
  scaffoldReadme: true,
  promptOrder: 3050,
  promptLanguage: 'zh',
  promptTemplate: '',
  includeSubagents: false,
}

const BUILTIN_PROMPT_ZH = `【会话工作区约定】
本会话的产物统一放在 {folderRel}（= {folder}）。这是软约定：不改变工作目录、沙箱与权限。

规则
1. 只在 {folderRel} 内新建文件，不要在工作区根目录或其它会话的目录里写文件。
2. 用户在消息中明确指定了保存路径时，以用户指定的路径为准。
3. 临时文件、草稿、调试脚本、命令输出和一次性探针 → {folderRel}/tmp/。
4. 中间产物按下面的分类存放（没有合适分类的放 tmp/）：
{categories}
5. 最终交付物 → {folderRel}/ 根目录，并在 README.md 追加一行「文件 — 用途」。
6. 不删除、不移动 {folderRel} 之外的文件，也不往真实源目录写示例数据。
7. 该路径在会话开始后固定不变；与历史记录不一致时，以本段为准。`

const BUILTIN_PROMPT_EN = `[Session workspace convention]
All artifacts of this session belong in {folderRel} (= {folder}). This is a soft convention: it changes no working directory, sandbox or permission.

Rules
1. Create files only inside {folderRel}; never write to the workspace root or another session's folder.
2. When the user names a destination in the message, that destination wins.
3. Temporary files, drafts, debug scripts, command output and one-off probes -> {folderRel}/tmp/.
4. Route intermediates into the categories below (use tmp/ when none fits):
{categories}
5. Final deliverables -> the root of {folderRel}, and append a "file - purpose" line to README.md.
6. Do not delete or move files outside {folderRel}, and never write sample data into a real source directory.
7. This path is frozen for the session; if it disagrees with the transcript, this section wins.`

function localTimestamp(at) {
  const now = at instanceof Date ? at : new Date()
  const pad2 = (value) => String(value).padStart(2, '0')
  const offset = -now.getTimezoneOffset()
  const sign = offset >= 0 ? '+' : '-'
  const clock = `${pad2(Math.floor(Math.abs(offset) / 60))}:${pad2(Math.abs(offset) % 60)}`
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())} (UTC${sign}${clock})`
}

const BUILD = '2026-12-02T19:55'

/* ------------------------------------------------------------------ config */

function text(value) {
  return typeof value === 'string' ? value : ''
}

function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

const RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

function sanitizeSegment(input, maxLength = 120) {
  let value = text(input)
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/-{2,}/g, '-')
    .trim()
    .replace(/[. ]+$/, '')
  if (!value) return ''
  const chars = Array.from(value)
  if (chars.length > maxLength) value = chars.slice(0, maxLength).join('').replace(/[. ]+$/, '')
  if (RESERVED_NAMES.test(value)) value = `${value}-session`
  return value
}

function sanitizeRelativeRoot(input) {
  const raw = text(input).replace(/\\/g, '/')
  const segments = raw
    .split('/')
    .map((segment) => segment.trim())
    .filter((segment) => segment && segment !== '.' && segment !== '..')
    .map((segment) => sanitizeSegment(segment, 80))
    .filter(Boolean)
  return segments.length ? segments.join('/') : '.'
}

function normalizeCategories(raw) {
  const source = Array.isArray(raw) ? raw : []
  const seen = new Set()
  const out = []
  for (const item of source) {
    const dir = sanitizeSegment(
      typeof item === 'string' ? item : item && typeof item === 'object' ? item.dir : '',
      80,
    )
      .replace(/\s+/g, '-')
      .toLowerCase()
    if (!dir || dir.startsWith('-')) continue
    const key = dir.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const hint =
      item && typeof item === 'object' && typeof item.hint === 'string' ? item.hint.trim() : ''
    out.push({ dir, hint })
  }
  if (!out.length) return DEFAULTS.categoryDirs.map((item) => ({ ...item }))
  return out
}

function coerceConfig(raw) {
  const src = raw && typeof raw === 'object' ? raw : {}
  const pick = (key) => (src[key] === undefined ? DEFAULTS[key] : src[key])
  return {
    enabled: pick('enabled') !== false,
    createOn: pick('createOn') === 'open' ? 'open' : 'first-message',
    folderRoot: sanitizeRelativeRoot(pick('folderRoot')),
    // Naming is fixed on purpose: a folder that can be renamed breaks links in
    // earlier messages, and old-name junctions leave clutter in the workspace.
    // These knobs stay internal so an old config file cannot re-enable renaming.
    namingTemplate: DEFAULTS.namingTemplate,
    timeFormat: DEFAULTS.timeFormat,
    maxNameLength: DEFAULTS.maxNameLength,
    slugLength: DEFAULTS.slugLength,
    renameOnTitleChange: false,
    keepOldNameAliases: false,
    contextMenuEnabled: pick('contextMenuEnabled') !== false,
    hideOldNameAliases: false,
    categoryDirs: normalizeCategories(pick('categoryDirs')),
    scaffoldReadme: pick('scaffoldReadme') !== false,
    promptOrder: clampInt(pick('promptOrder'), 0, 20000, DEFAULTS.promptOrder),
    promptLanguage: pick('promptLanguage') === 'en' ? 'en' : 'zh',
    promptTemplate: typeof pick('promptTemplate') === 'string' ? pick('promptTemplate') : '',
    includeSubagents: pick('includeSubagents') === true,
  }
}

/* ------------------------------------------------------------------- naming */

function pad(value, width) {
  return String(value).padStart(width, '0')
}

function formatTime(date, format) {
  const tokens = {
    YYYY: String(date.getFullYear()),
    YY: pad(date.getFullYear() % 100, 2),
    MM: pad(date.getMonth() + 1, 2),
    M: String(date.getMonth() + 1),
    DD: pad(date.getDate(), 2),
    D: String(date.getDate()),
    HH: pad(date.getHours(), 2),
    H: String(date.getHours()),
    mm: pad(date.getMinutes(), 2),
    m: String(date.getMinutes()),
    ss: pad(date.getSeconds(), 2),
    s: String(date.getSeconds()),
  }
  return String(format).replace(/YYYY|YY|MM|M|DD|D|HH|H|mm|m|ss|s/g, (token) => tokens[token] ?? token)
}

/**
 * Turn the first user message into a short, human-readable slug: stop at the
 * first clause boundary so the name never ends mid-word, drop trailing
 * punctuation and collapse whitespace.
 */
function slugOf(messageText, limit) {
  let value = text(messageText)
  if (!value) return ''
  // An @-mentioned file arrives as `@"C:\\path\\file"` — drop the mention before slugging.
  value = value.trim()
  if (value.startsWith('@')) {
    const closing = value.search(/["”’]/)
    value = closing > 1 ? value.slice(closing + 1) : value.replace(/^@+/, '')
  }
  value = value.replace(/^[\s"'“”‘’`]+/, '')
  value = value.replace(/\s+/g, ' ').trim()
  const boundary = value.search(/[。！？!?；;\n，,]/)
  if (boundary > 4) value = value.slice(0, boundary)
  value = value.replace(/^[\s\-—:：，,、.]+/, '').replace(/[\s\-—:：，,、.]+$/, '')
  return value.slice(0, limit)
}

function shortIdOf(sessionId) {
  const compact = (text(sessionId).match(/[0-9a-zA-Z]/g) || []).join('')
  return compact.replace(/^session/i, '').slice(0, 8) || 'session'
}

/**
 * Build the folder name. The name is computed once, when the folder is created,
 * and then frozen into the session record: later title changes never rename it,
 * so links the user already has in the transcript keep working forever.
 *
 * `slug` comes from the first user message (deterministic, available before the
 * model ever titles the session); the LLM title is only display metadata.
 */
function buildFolderName(config, title, createdAt, sessionId, nameStamp, slug) {
  const stamp = Number.isFinite(createdAt) && createdAt > 0 ? new Date(createdAt) : new Date()
  const time =
    typeof nameStamp === 'string' && nameStamp ? nameStamp : formatTime(stamp, config.timeFormat)
  const safeSlug =
    sanitizeSegment(slugOf(slug, config.slugLength) || text(title) || '会话', config.slugLength) || '会话'
  const safeTitle = sanitizeSegment(text(title) || safeSlug, 200) || safeSlug
  const short = shortIdOf(sessionId)
  let name = String(config.namingTemplate)
    .replace(/\{title\}/g, safeTitle)
    .replace(/\{slug\}/g, safeSlug)
    .replace(/\{time\}/g, time)
    .replace(/\{date\}/g, formatTime(stamp, 'YYYYMMDD'))
    .replace(/\{id8\}/g, short)
    .replace(/\{id\}/g, short)
  name = sanitizeSegment(name, config.maxNameLength)
  if (!name) name = sanitizeSegment(`会话-${time}`, config.maxNameLength)
  return name
}

function joinRel(root, name) {
  return root && root !== '.' ? `${root}/${name}` : name
}

/* -------------------------------------------------------------------- state */

let pluginContext = null
let patchConfig = {}
let config = coerceConfig({})
let ready = Promise.resolve()
let stateLoaded = false
let saveTimer = null
let overrideWrites = Promise.resolve()

const state = {
  sessions: /** @type {Record<string, any>} */ ({}),
  disabled: /** @type {Record<string, boolean>} */ ({}),
}

function message(error) {
  return error && typeof error === 'object' && 'message' in error
    ? String(error.message)
    : String(error)
}

function makeLogger(ctx) {
  const logger = ctx.get('logger')
  const write = (level, line) => {
    if (logger && typeof logger[level] === 'function') logger[level](`[${PLUGIN}] ${line}`)
    else if (level === 'error') console.error(`[${PLUGIN}] ${line}`)
    else console.warn(`[${PLUGIN}] ${line}`)
  }
  return (level, line) => {
    try {
      write(level, line)
    } catch {
      /* logging must never break the plugin */
    }
  }
}

async function exists(path) {
  try {
    await access(path, FS.F_OK)
    return true
  } catch {
    return false
  }
}

async function isDirectory(path) {
  try {
    const info = await stat(path)
    return info.isDirectory()
  } catch {
    return false
  }
}

/** "dir" | "file" | "link" (junction/symlink) | "missing" */
async function pathKind(path) {
  try {
    const info = await lstat(path)
    if (info.isSymbolicLink()) return 'link'
    return info.isDirectory() ? 'dir' : 'file'
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return 'missing'
    throw error
  }
}

function hideAlias(path) {
  if (!config.hideOldNameAliases) return
  return new Promise((done) => {
    try {
      execFile('attrib', ['+H', path], { windowsHide: true }, () => done())
    } catch {
      done()
    }
  })
}

const folderLocks = new Map()

function withFolderLock(sessionId, task) {
  const previous = folderLocks.get(sessionId) || Promise.resolve()
  const run = previous.then(task, task)
  folderLocks.set(
    sessionId,
    run.then(
      () => undefined,
      () => undefined,
    ),
  )
  return run
}

/**
 * Leave a junction at the previous folder name so history links keep resolving.
 * Never clobbers real data: only replaces an existing junction.
 */
async function createAlias(workspace, rel, targetAbs) {
  const aliasAbs = absFolderOf(workspace, rel)
  try {
    const kind = await pathKind(aliasAbs)
    if (kind === 'dir' || kind === 'file') return false
    if (kind === 'link') await rmdir(aliasAbs)
    await mkdir(dirname(aliasAbs), { recursive: true })
    await symlink(targetAbs, aliasAbs, 'junction')
    await hideAlias(aliasAbs)
    return true
  } catch {
    return false
  }
}

async function repointAliases(workspace, aliases, targetAbs) {
  for (const alias of aliases) {
    if (!alias || typeof alias.rel !== 'string' || !alias.rel) continue
    await createAlias(workspace, alias.rel, targetAbs)
  }
}

async function readStateFile(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error && error.code === 'ENOENT') return null
    throw error
  }
}

async function loadState() {
  try {
    await mkdir(STORAGE_DIR, { recursive: true }).catch(() => {})
    let raw = await readStateFile(STATE_FILE)
    if (!raw) {
      // Migrate records written by earlier versions (different folder, and by
      // the pre-rename package) so existing folders keep resolving.
      raw = (await readStateFile(LEGACY_STATE_FILE)) || (await readStateFile(LEGACY_STATE_FILE_PRE_RENAME))
      if (raw) scheduleSave()
    }
    if (raw && typeof raw === 'object') {
      state.sessions = raw.sessions && typeof raw.sessions === 'object' ? raw.sessions : {}
      state.disabled = raw.disabled && typeof raw.disabled === 'object' ? raw.disabled : {}
    }
  } catch (error) {
    if (error && error.code !== 'ENOENT') throw error
  }
}

function scheduleSave() {
  if (saveTimer) return
  saveTimer = setTimeout(() => {
    saveTimer = null
    const payload = JSON.stringify({ version: 1, sessions: state.sessions, disabled: state.disabled }, null, 2)
    overrideWrites = overrideWrites
      .then(async () => {
        await mkdir(STORAGE_DIR, { recursive: true })
        const temporary = `${STATE_FILE}.tmp`
        await writeFile(temporary, payload, 'utf8')
        await rename(temporary, STATE_FILE)
      })
      .catch(() => {})
  }, 250)
  if (saveTimer && typeof saveTimer.unref === 'function') saveTimer.unref()
}

async function loadOverride() {
  try {
    const raw =
      (await readStateFile(OVERRIDE_FILE)) ||
      (await readStateFile(LEGACY_OVERRIDE_FILE)) ||
      (await readStateFile(LEGACY_OVERRIDE_FILE_PRE_RENAME))
    const stored = raw && typeof raw === 'object' && raw.config && typeof raw.config === 'object' ? raw.config : null
    if (stored) config = coerceConfig({ ...patchConfig, ...stored })
  } catch (error) {
    if (error && error.code !== 'ENOENT') throw error
  }
}

async function saveOverride(next) {
  await mkdir(STORAGE_DIR, { recursive: true })
  const temporary = `${OVERRIDE_FILE}.tmp`
  await writeFile(temporary, JSON.stringify({ version: 1, config: next }, null, 2), 'utf8')
  await rename(temporary, OVERRIDE_FILE)
}

async function clearOverride() {
  try {
    await unlink(OVERRIDE_FILE)
  } catch (error) {
    if (error && error.code !== 'ENOENT') throw error
  }
}

/* --------------------------------------------------------------- session IO */

function workspaceOf(session) {
  const cwd = session && session.header ? session.header.cwd : ''
  return typeof cwd === 'string' && cwd ? cwd : ''
}

function isSubagentSession(session) {
  const header = session && session.header ? session.header : {}
  return header.origin === 'subagent' || (typeof header.delegationDepth === 'number' && header.delegationDepth > 0)
}

function titleOf(ctx, session) {
  try {
    const service = ctx.get('sessionTitle')
    const snapshot = service && typeof service.get === 'function' ? service.get(session) : undefined
    if (snapshot && typeof snapshot.title === 'string' && snapshot.title.trim()) return snapshot.title
  } catch {
    /* fall through to the event scan */
  }
  try {
    const events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : []
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event && event.type === 'session/title') {
        const value = event.data && event.data.title
        if (typeof value === 'string' && value.trim()) return value
      }
    }
  } catch {
    /* ignore */
  }
  return ''
}

function contentText(message) {
  const blocks = message && Array.isArray(message.content) ? message.content : []
  const parts = []
  for (const block of blocks) {
    if (block && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string') {
      parts.push(block.text)
    }
  }
  return parts.join(' ').trim()
}

/** Timestamp of the first real user message, so the folder time matches when the user actually started. */
function firstUserTimeOf(session) {
  try {
    for (const event of session.snapshotEvents()) {
      if (event.type !== 'user/message') continue
      const source = event.data && event.data.source
      if (source && source.kind === 'user') return event.time
    }
  } catch {
    /* no history yet */
  }
  return undefined
}

function firstUserTextOf(session) {
  try {
    const events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : []
    for (const event of events) {
      if (!event || event.type !== 'user/message') continue
      const source = event.data && event.data.source
      if (source && typeof source.kind === 'string' && source.kind !== 'user') continue
      const value = contentText(event.data)
      if (value) return value
    }
  } catch {
    /* ignore */
  }
  return ''
}

function absFolderOf(workspace, rel) {
  return resolve(workspace, ...String(rel).split('/'))
}

async function uniqueFolderRel(ctx, workspace, desiredRel, keepRel) {
  if (keepRel && desiredRel === keepRel) return desiredRel
  if ((await pathKind(absFolderOf(workspace, desiredRel))) === 'missing') return desiredRel
  for (let index = 2; index < 60; index += 1) {
    const candidate = `${desiredRel}-${index}`
    if (keepRel && candidate === keepRel) return candidate
    if ((await pathKind(absFolderOf(workspace, candidate))) === 'missing') return candidate
  }
  return `${desiredRel}-${Date.now().toString(36)}`
}

function safeCategoryDir(dir) {
  return String(dir)
    .split('/')
    .filter((segment) => segment && segment !== '.' && segment !== '..')
    .join('/')
}

async function ensureCategoryFolders(workspace, rel) {
  for (const category of config.categoryDirs) {
    const dir = safeCategoryDir(category.dir)
    if (!dir) continue
    try {
      await mkdir(absFolderOf(workspace, `${rel}/${dir}`), { recursive: true })
    } catch {
      /* a category folder that cannot be created must not abort session setup */
    }
  }
}

async function scaffoldReadme(workspace, rel, title, sessionId) {
  if (!config.scaffoldReadme) return
  const path = absFolderOf(workspace, `${rel}/README.md`)
  if (await exists(path)) {
    // Upgrade READMEs scaffolded by an earlier version: add the session id and
    // rewrite the creation time from UTC ISO into the local timezone.
    try {
      const current = await readFile(path, `utf8`)
      let next = current
      if (sessionId && !/会话 ID[：:]/.test(next)) {
        const lines = next.split(/\r?\n/)
        const at = lines.findIndex((line) => line.startsWith(`- 会话文件夹`))
        lines.splice(at >= 0 ? at + 1 : 1, 0, `- 会话 ID：\`${sessionId}\``)
        next = lines.join('\n')
      }
      next = next.replace(/- 创建时间：(\d{4}-\d{2}-\d{2}T[\d:.]+Z)/, (whole, iso) => {
        const when = new Date(iso)
        return Number.isNaN(when.getTime()) ? whole : `- 创建时间：${localTimestamp(when)}`
      })
      if (next !== current) await writeFile(path, next, 'utf8')
    } catch {
      /* backfill is best effort */
    }
    return
  }
  const lines = [
    `# ${title || '会话工作区'}`,
    '',
    `- 会话文件夹：\`${rel}\``,
    `- 会话 ID：\`${sessionId || ''}\``,
    `- 创建时间：${localTimestamp()}`,
    '',
    '## 目录约定',
    '- `tmp/`：临时文件、草稿、调试脚本与命令输出。',
    ...config.categoryDirs
      .filter((item) => safeCategoryDir(item.dir) && safeCategoryDir(item.dir) !== 'tmp')
      .map((item) => `- \`${item.dir}/\`：${item.hint || '按需存放'}`),
    '- 会话文件夹根目录：最终交付物。',
    '',
    '## 产出清单',
    '- （新增产物后在此追加：文件名 — 用途 — 位置）',
    '',
  ]
  try {
    await writeFile(path, lines.join('\n'), 'utf8')
  } catch {
    /* ignore */
  }
}

async function ensureFolderLocked(ctx, session, options = {}) {
  if (!config.enabled) return null
  if (!session || !session.header) return null
  if (!config.includeSubagents && isSubagentSession(session)) return null
  if (state.disabled[session.id]) return null
  const workspace = workspaceOf(session)
  if (!workspace) return null

  const title = titleOf(ctx, session)
  const record = state.sessions[session.id]
  const createdAt = firstUserTimeOf(session) ?? session.header.createdAt ?? Date.now()

  if (!record) {
    const stamp = formatTime(new Date(), config.timeFormat)
    const slug = text(options.slug) || firstUserTextOf(session)
    const desiredRel = joinRel(
      config.folderRoot,
      buildFolderName(config, title, createdAt, session.id, stamp, slug),
    )
    const rel = await uniqueFolderRel(ctx, workspace, desiredRel)
    const abs = absFolderOf(workspace, rel)
    if (!(await isDirectory(abs))) await mkdir(abs, { recursive: true })
    await ensureCategoryFolders(workspace, rel)
    await scaffoldReadme(workspace, rel, title, session.id)
    state.sessions[session.id] = {
      id: session.id,
      rel,
      title,
      workspace,
      createdAt,
      stamp,
      slug,
      aliases: [],
      updatedAt: Date.now(),
    }
    scheduleSave()
    return { rel, abs, created: true, renamed: false, aliases: [] }
  }

  const currentRel = record.rel
  const currentAbs = absFolderOf(workspace, currentRel)
  const stamp =
    text(record.stamp) || formatTime(new Date(record.createdAt || createdAt), config.timeFormat)
  const desiredRel = joinRel(
    config.folderRoot,
    buildFolderName(config, title, createdAt, session.id, stamp, text(options.slug) || record.slug),
  )
  const aliases = Array.isArray(record.aliases) ? record.aliases : []

  if (currentRel === desiredRel) {
    if (!(await isDirectory(currentAbs))) await mkdir(currentAbs, { recursive: true })
    await ensureCategoryFolders(workspace, currentRel)
    await scaffoldReadme(workspace, currentRel, title, session.id)
    if (record.title !== title) {
      record.title = title
      record.workspace = workspace
      record.updatedAt = Date.now()
      scheduleSave()
    }
    return { rel: currentRel, abs: currentAbs, created: false, renamed: false, aliases }
  }

  if (options.rename === false || !config.renameOnTitleChange) {
    if (!(await isDirectory(currentAbs))) await mkdir(currentAbs, { recursive: true })
    if (record.title !== title) {
      record.title = title
      record.updatedAt = Date.now()
      scheduleSave()
    }
    return { rel: currentRel, abs: currentAbs, created: false, renamed: false, aliases }
  }

  if (!(await isDirectory(currentAbs))) {
    const rel = await uniqueFolderRel(ctx, workspace, desiredRel)
    const abs = absFolderOf(workspace, rel)
    await mkdir(abs, { recursive: true })
    await ensureCategoryFolders(workspace, rel)
    await scaffoldReadme(workspace, rel, title, session.id)
    record.rel = rel
    record.title = title
    record.workspace = workspace
    record.updatedAt = Date.now()
    scheduleSave()
    return { rel, abs, created: false, renamed: false, aliases }
  }

  const targetRel = await uniqueFolderRel(ctx, workspace, desiredRel, currentRel)
  const targetAbs = absFolderOf(workspace, targetRel)
  try {
    await mkdir(dirname(targetAbs), { recursive: true })
    await rename(currentAbs, targetAbs)
  } catch (error) {
    ctx.get('logger')?.warn?.(`[${PLUGIN}] rename failed: ${message(error)}`)
    return { rel: currentRel, abs: currentAbs, created: false, renamed: false, aliases }
  }


  record.rel = targetRel
  record.title = title
  record.workspace = workspace
  record.stamp = stamp
  record.slug = text(options.slug) || record.slug
  record.aliases = aliases
  record.updatedAt = Date.now()
  scheduleSave()
  return { rel: targetRel, abs: targetAbs, created: false, renamed: true, aliases }
}

async function ensureFolder(ctx, session, options = {}) {
  if (!session || !session.id) return null
  return withFolderLock(session.id, () => ensureFolderLocked(ctx, session, options))
}

/**
 * Create the folder synchronously, before the first prompt is assembled, so the
 * prompt text and the real folder name can never disagree.
 */
function isDirectorySync(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function createFolderSync(ctx, session, firstText) {
  if (!config.enabled) return false
  if (!session || !session.header || !session.id) return false
  if (state.sessions[session.id]) return false
  if (state.disabled[session.id]) return false
  if (!config.includeSubagents && isSubagentSession(session)) return false
  const workspace = workspaceOf(session)
  if (!workspace) return false

  const title = titleOf(ctx, session)
  const createdAt = session.header.createdAt || Date.now()
  const stamp = formatTime(new Date(), config.timeFormat)
  const slug = text(firstText) || firstUserTextOf(session)
  const base = joinRel(
    config.folderRoot,
    buildFolderName(config, title, createdAt, session.id, stamp, slug),
  )
  let rel = base
  for (let index = 2; index < 60; index += 1) {
    if (!existsSync(absFolderOf(workspace, rel))) break
    rel = `${base}-${index}`
  }
  mkdirSync(absFolderOf(workspace, rel), { recursive: true })
  state.sessions[session.id] = {
    id: session.id,
    rel,
    title,
    workspace,
    createdAt,
    stamp,
    slug,
    aliases: [],
    updatedAt: Date.now(),
  }
  scheduleSave()
  return true
}


/**
 * Locate a session folder by its frozen `-<id8>` suffix. The record file is the
 * primary index, but it can be lost (deleted, restored from an older backup, or
 * written by a version that stored it elsewhere). Because the suffix is derived
 * from the session id it is stable and unique, so scanning the workspace finds
 * the folder without guessing a new name.
 */
async function findFolderById8(workspace, sessionId) {
  const suffix = `-${shortIdOf(sessionId)}`
  const roots = [joinRel(config.folderRoot), '.']
  for (const root of roots) {
    const abs = absFolderOf(workspace, root)
    let entries
    try {
      entries = await readdir(abs, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      if (!entry.name.endsWith(suffix)) continue
      return joinRel(root, entry.name)
    }
  }
  return ''
}

function adoptFolder(ctxForAdopt, session, workspace, rel) {
  const record = {
    id: session.id,
    rel,
    title: titleOf(ctxForAdopt, session),
    workspace,
    createdAt: session.header.createdAt || Date.now(),
    stamp: '',
    slug: '',
    aliases: [],
    updatedAt: Date.now(),
  }
  state.sessions[session.id] = record
  scheduleSave()
  return record
}

/* ------------------------------------------------------------------- prompt */

function isTmpCategory(dir) {
  const value = safeCategoryDir(dir).toLowerCase()
  return value === 'tmp' || value.endsWith('/tmp')
}

function categoryLines(rel) {
  const lines = config.categoryDirs
    .filter((item) => !isTmpCategory(item.dir))
    .map((item) => `   - ${rel}/${safeCategoryDir(item.dir)}/  ——  ${item.hint || '按需存放'}`)
  return lines.length ? lines.join('\n') : `   - ${rel}/tmp/  ——  其它中间产物`
}

function predictedRel(session) {
  const title = titleOf(pluginContext, session)
  const slug = firstUserTextOf(session) || title
  return joinRel(
    config.folderRoot,
    buildFolderName(config, title, session.header?.createdAt, session.id, undefined, slug),
  )
}

function promptTextFor(session) {
  if (!config.enabled || !session || !session.header) return ''
  if (state.disabled[session.id]) return ''
  if (!config.includeSubagents && isSubagentSession(session)) return ''
  const workspace = workspaceOf(session)
  if (!workspace) return ''

  const record = state.sessions[session.id]
  const rel = record && record.rel ? record.rel : predictedRel(session)
  const abs = absFolderOf(workspace, rel)
  const createdAt = session.header.createdAt || Date.now()
  const stamp = new Date(createdAt)
  const template =
    config.promptTemplate && config.promptTemplate.trim()
      ? config.promptTemplate
      : config.promptLanguage === 'en'
        ? BUILTIN_PROMPT_EN
        : BUILTIN_PROMPT_ZH

  const values = {
    workspace: workspace.replace(/\\/g, '/'),
    folderRel: rel,
    folder: abs.replace(/\\/g, '/'),
    tmp: `${rel}/tmp`,
    title: titleOf(pluginContext, session) || '会话',
    time: formatTime(stamp, 'YYYY-MM-DD HH:mm'),
    categories: categoryLines(rel),
  }
  return String(template).replace(/\{(folderRel|folder|workspace|tmp|title|time|categories)\}/g, (match, key) =>
    values[key] === undefined ? match : String(values[key]),
  )
}

const promptFibers = new Map()

function installPrompt(ctx, log, agent) {
  if (!agent || typeof agent !== 'object' || !agent.id || !agent.ctx) return
  if (promptFibers.has(agent.id)) return
  try {
    const fiber = agent.ctx.inject(['systemPrompt'], (scope) => {
      scope.systemPrompt.section({
        name: SECTION_NAME,
        order: config.promptOrder,
        text: () => {
          try {
            const session = ctx.get('sessions')?.get?.(agent.id)
            return session ? promptTextFor(session) : ''
          } catch {
            return ''
          }
        },
      })
    })
    promptFibers.set(agent.id, fiber)
  } catch (error) {
    log('warn', `prompt install failed for ${agent.id}: ${message(error)}`)
  }
}

function disposePrompts() {
  for (const fiber of promptFibers.values()) {
    try {
      if (fiber && typeof fiber.dispose === 'function') fiber.dispose()
    } catch {
      /* ignore */
    }
  }
  promptFibers.clear()
}

function installExistingAgents(ctx, log) {
  try {
    const agents = ctx.get('agents')
    const list = agents && typeof agents.list === 'function' ? agents.list() : []
    for (const agent of list) installPrompt(ctx, log, agent)
  } catch {
    /* the agents service is optional */
  }
}

/* -------------------------------------------------------------------- events */

function subscribe(ctx, log) {
  ctx.on('agent/created', (payload) => {
    const agent = payload && payload.agent ? payload.agent : payload
    installPrompt(ctx, log, agent)
  })

  ctx.on('agent/disposed', (payload) => {
    const agent = payload && payload.agent ? payload.agent : payload
    const id = agent && agent.id
    if (!id) return
    const fiber = promptFibers.get(id)
    promptFibers.delete(id)
    try {
      if (fiber && typeof fiber.dispose === 'function') fiber.dispose()
    } catch {
      /* ignore */
    }
  })

  ctx.on('turn/start', (session) => {
    if (!config.enabled || !stateLoaded || !session || !session.id) return
    if (config.createOn === 'first-message' && !state.sessions[session.id]) {
      try {
        if (createFolderSync(ctx, session, firstUserTextOf(session))) {
          log('info', 'session folder created before prompt assembly')
        }
      } catch (error) {
        log('warn', `pre-creation failed: ${message(error)}`)
      }
    }
    // Self-heal: the folder may have been deleted outside the app. Recreate it under
    // the same frozen name so the path the transcript already contains stays valid.
    void ready
      .then(() => {
        const record = state.sessions[session.id]
        if (!record || !record.workspace || !record.rel) return undefined
        if (isDirectorySync(absFolderOf(record.workspace, record.rel))) return undefined
        log('info', 'session folder is missing; recreating it')
        return ensureFolder(ctx, session, { rename: false })
      })
      .catch((error) => log('warn', `folder self-heal failed: ${message(error)}`))
  })

  ctx.on('session/created', (session) => {
    if (!config.enabled || config.createOn !== 'open') return
    void ready
      .then(() => ensureFolder(ctx, session))
      .catch((error) => log('warn', `create on open failed: ${message(error)}`))
  })

  ctx.on('session/event', (session, event) => {
    if (!session || !event || typeof event.type !== 'string') return

    if (event.type === 'session/title') {
      if (!config.enabled) return
      // The folder name is frozen at creation so transcript links stay valid. A later
      // title change (model generated or manual) only refreshes the stored title.
      void ready
        .then(() => ensureFolder(ctx, session, { rename: false }))
        .catch((error) => log('warn', `title refresh failed: ${message(error)}`))
      return
    }

    if (event.type !== 'user/message') return
    if (config.createOn !== 'first-message') return
    const source = event.data && event.data.source
    if (source && typeof source.kind === 'string' && source.kind !== 'user') return
    const firstText = contentText(event.data)
    void ready
      .then(() => ensureFolder(ctx, session, { slug: firstText }))
      .catch((error) => log('warn', `create on first message failed: ${message(error)}`))
  })
}

/* ----------------------------------------------------------------------- API */

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('content-length', Buffer.byteLength(payload))
  res.end(payload)
}

async function readJsonBody(req, limit = 262144) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('request body too large')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  const parsed = JSON.parse(raw)
  return parsed && typeof parsed === 'object' ? parsed : {}
}

async function describeSessions(ctx) {
  const sessions = ctx.get('sessions')
  const records = Object.values(state.sessions)
  const rows = await Promise.all(
    records.map(async (record) => {
      const live = sessions && typeof sessions.get === 'function' ? sessions.get(record.id) : undefined
      const workspace = record.workspace || workspaceOf(live) || ''
      const abs = workspace ? absFolderOf(workspace, record.rel) : ''
      return {
        id: record.id,
        title: record.title || '',
        rel: record.rel,
        abs,
        workspace,
        createdAt: record.createdAt || 0,
        updatedAt: record.updatedAt || 0,
        disabled: state.disabled[record.id] === true,
        matched: Boolean(record.workspace && record.rel),
        exists: abs ? await isDirectory(abs) : false,
      }
    }),
  )
  rows.sort((left, right) => (right.updatedAt || 0) - (left.updatedAt || 0))
  return rows
}

function openInFileManager(target) {
  return new Promise((resolve) => {
    const platform = process.platform
    const command = platform === 'win32' ? 'explorer.exe' : platform === 'darwin' ? 'open' : 'xdg-open'
    // explorer.exe reports a non-zero exit code even when it opened the folder,
    // so a launcher failure is not treated as an error the user needs to see.
    try {
      execFile(command, [target], () => resolve())
    } catch {
      resolve()
    }
  })
}

function registerApi(ctx, log) {
  const pending = []
  const disposers = []

  // Handlers are declared first and bound in `attach`, so a Web server that is
  // still starting cannot cost the plugin its API routes.
  const register = (path, handler) => {
    pending.push([path, handler])
  }

  const attach = () => {
    const web = ctx.get('webServer')
    if (!web || typeof web.register !== 'function') return false
    for (const [path, handler] of pending.splice(0)) {
      try {
        disposers.push(web.register({ kind: 'exact', path: `${API_BASE}/${path}`, handler }))
      } catch (error) {
        log('warn', `route ${path} registration failed: ${message(error)}`)
      }
    }
    return true
  }

  register('state', async (req, res) => {
    try {
      await ready
      const sessions = await describeSessions(ctx)
      const fallbackWorkspace =
        (ctx.get('workspaceRegistry') && typeof ctx.get('workspaceRegistry').list === 'function'
          ? ctx.get('workspaceRegistry').list()[0]?.path
          : '') || ''
      sendJson(res, 200, {
        ok: true,
        plugin: PLUGIN,
        version: PLUGIN_VERSION,
        build: BUILD,
        config,
        defaults: DEFAULTS,
        sessions,
        builtin: { zh: BUILTIN_PROMPT_ZH, en: BUILTIN_PROMPT_EN },
        sample: { workspace: fallbackWorkspace || 'C:/work/demo', folderRel: '202612021206-示例会话-c7cfde8c' },
        storage: { state: STATE_FILE, override: OVERRIDE_FILE },
      })
    } catch (error) {
      sendJson(res, 500, { ok: false, error: message(error) })
    }
  })

  register('config', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'POST required' })
      return
    }
    try {
      await ready
      const patch = await readJsonBody(req)
      const next = coerceConfig({ ...config, ...patch })
      config = next
      await saveOverride(next)
      disposePrompts()
      installExistingAgents(ctx, log)
      sendJson(res, 200, { ok: true, config, restarted: false })
    } catch (error) {
      sendJson(res, 400, { ok: false, error: message(error) })
    }
  })

  register('config/reset', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'POST required' })
      return
    }
    try {
      await ready
      await clearOverride()
      config = coerceConfig(patchConfig)
      disposePrompts()
      installExistingAgents(ctx, log)
      sendJson(res, 200, { ok: true, config })
    } catch (error) {
      sendJson(res, 500, { ok: false, error: message(error) })
    }
  })

  register('session', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'POST required' })
      return
    }
    try {
      await ready
      const body = await readJsonBody(req)
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      if (!sessionId) {
        sendJson(res, 400, { ok: false, error: 'sessionId required' })
        return
      }
      if (body.disabled === true) state.disabled[sessionId] = true
      else delete state.disabled[sessionId]
      if (body.forget === true) delete state.sessions[sessionId]
      scheduleSave()
      sendJson(res, 200, { ok: true, sessions: await describeSessions(ctx) })
    } catch (error) {
      sendJson(res, 400, { ok: false, error: message(error) })
    }
  })

  register('reveal', async (req, res) => {
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'POST required' })
      return
    }
    try {
      await ready
      const body = await readJsonBody(req)
      const sessionId = text(body.sessionId)
      if (!sessionId) {
        sendJson(res, 400, { ok: false, error: 'sessionId required' })
        return
      }
      // The record is the source of truth, and it is enough on its own: looking
      // the session up through the session service only works for sessions that
      // this process has actually loaded, so requiring it made the menu fail for
      // perfectly healthy folders.
      const record = state.sessions[sessionId]
      let workspace = record && record.workspace
      let rel = record && record.rel

      if (!rel) {
        const sessions = ctx.get('sessions')
        const session = sessions && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
        if (!session) {
          sendJson(res, 404, { ok: false, error: 'session not found' })
          return
        }
        workspace = workspaceOf(session)
        // The record file can be lost; the frozen `-<id8>` suffix in the folder
        // name still identifies the folder without inventing a new one.
        if (workspace) {
          const found = await findFolderById8(workspace, sessionId)
          if (found) {
            rel = found
            adoptFolder(ctx, session, workspace, found)
          }
        }
      }

      if (!rel || !workspace) {
        sendJson(res, 409, { ok: false, error: 'no folder for this session' })
        return
      }
      const abs = absFolderOf(workspace, rel)
      if (!(await isDirectory(abs))) {
        // Never recreate a deleted folder: an empty directory is not what the
        // user asked for, and it would silently resurrect something they pruned.
        sendJson(res, 409, { ok: false, error: 'folder is missing' })
        return
      }
      await openInFileManager(abs)
      sendJson(res, 200, { ok: true, path: abs })
    } catch (error) {
      sendJson(res, 500, { ok: false, error: message(error) })
    }
  })

  // Mismatched service timing is the classic cause of a settings page stuck on
  // HTTP 404: the bundle can be applied before the Web server exists. Declaring
  // the dependency lets Cordis mount the routes whenever it shows up, instead of
  // losing them for the lifetime of the process.
  const waitForServer = ctx.inject(['webServer'], () => {
    attach()
  })

  return () => {
    try {
      waitForServer()
    } catch {
      /* already released */
    }
    for (const dispose of disposers.splice(0)) {
      try {
        dispose()
      } catch {
        /* the route is already gone */
      }
    }
  }
}

/* --------------------------------------------------------------------- entry */

export function apply(ctx, rawConfig) {
  const log = makeLogger(ctx)
  pluginContext = ctx
  patchConfig = rawConfig && typeof rawConfig === 'object' ? rawConfig : {}
  config = coerceConfig(patchConfig)

  const disposeApi = registerApi(ctx, log)

  const start = (async () => {
    await loadState()
    stateLoaded = true
    await loadOverride()
    // Upgrade READMEs of folders created before the local-time / session-id format.
    for (const [sessionId, record] of Object.entries(state.sessions)) {
      if (!record || !record.workspace || !record.rel) continue
      await scaffoldReadme(record.workspace, record.rel, record.title || '', sessionId).catch(() => {})
    }
    installExistingAgents(ctx, log)
    subscribe(ctx, log)
  })()

  ready = start.catch((error) => log('warn', `initialisation failed: ${message(error)}`))

  ctx.effect(() => () => {
    if (typeof disposeApi === 'function') disposeApi()
    disposePrompts()
    if (saveTimer) {
      clearTimeout(saveTimer)
      saveTimer = null
    }
    pluginContext = null
  })

  return ready
}
