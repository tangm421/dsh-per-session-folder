/**
 * dsh-per-session-folder — Client half.
 *
 * Adds one item to the left rail of Settings (`settings.section`) with the
 * plugin's controls. Everything is plain React + theme tokens; the panel talks
 * to the Host through the plugin's own HTTP routes.
 */
window.__ModuleLoader__.load({
  id: 'dsh-per-session-folder',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useState } = React

    const NS = 'dsh-per-session-folder'
    const SECTION_ID = 'per-session-folder'
    const PLUGIN_VERSION = 'v0.1.0'

    function versionText(snapshot) {
      const raw = (snapshot && snapshot.version) || PLUGIN_VERSION
      return 'v' + String(raw).replace(/^v/i, '')
    }

    const ZH = {
      nav: '会话文件夹',
      title: '会话文件夹',
      subtitle: '给每个会话在当前工作区内建一个专属文件夹，并提示模型把临时文件、中间产物和成品分门别类地放好。',
      soft: '软隔离',
      tabBasic: '基础设置',
      tabRules: '自定义规则',
      tabSessions: '会话和文件夹',
      enabled: '启用插件',
      enabledHint: '关闭后不再创建文件夹，也不再注入提示词；已有文件夹原样保留。',
      createOn: '创建时机',
      createOpen: '打开会话时创建',
      createFirst: '收到首条消息时创建',
      createHint: '打开会话时创建会在你还没发消息时就落一个目录；首条消息时创建更克制，推荐。',
      folderRoot: '文件夹根目录',
      folderRootHint: '相对当前工作区。填 . 表示直接建在工作区根目录；也可填 sessions 之类做一层归拢。',
      frozen: '文件夹名称在创建后固定不变',
      frozenHint: '按会话号短码命名，即使之后重命名会话标题也不会改动文件夹，历史消息里的路径一直有效，也不会在工作区里留下旧名快捷目录。',
      openFolder: '打开会话文件夹',
      openFolderFailed: '无法打开会话文件夹',
      readme: '创建 README.md',
      readmeHint: '在会话文件夹里放一个说明与产出清单的骨架。',
      subagents: '为子代理会话也创建',
      subagentsHint: '子代理会话默认不建文件夹，避免同一任务出现多层目录。',
      order: '提示词注入顺位',
      orderHint: '高级项：数值越大越靠后（默认 3050，排在工具说明之后、MCP 说明之前）。修改后需要重新加载插件才会重新排序。',
      enabledOn: '已启用',
      enabledOff: '已停用',
      offHint: '插件已停用：以下设置仅供查看，勾选右上角开关后才能修改。',
      dirsTitle: '分类子目录（可选）',
      dirsHint: '这里定义会话文件夹内部的子目录，用来给中间产物分类。插件会在建文件夹时把每一行都创建出来，并写进提示词，让模型按用途存放：例如 downloads 放原始下载、converted 放转换结果。tmp/ 是固定保留的临时目录，不必在这里列出。',
      dirsEmpty: '目前只有 tmp/。不需要分类也可以直接留空，模型会把所有中间产物放进 tmp/。',
      dirAdd: '添加分类目录',
      dirTmpHint: '临时文件、草稿与命令输出',
      dirHintFallback: '按需存放',
      dirsPreview: '这一页设置好之后，新的会话文件夹长这样',
      dirRemove: '删除',
      dirNamePlaceholder: '目录名，如 downloads',
      dirHintPlaceholder: '用途说明，如 原始下载',
      promptTitle: '提示词',
      promptLang: '内置提示词语言',
      promptText: '自定义提示词',
      promptPlaceholder: '留空则使用内置提示词。可用变量：{folderRel} {folder} {workspace} {tmp} {title} {time} {categories}',
      promptBuiltin: '恢复内置',
      promptHint: '留空使用内置规则。内置规则已写好合规约束与分类存放要求，通常无需修改；只想加自己的偏好时再编辑。变量会在注入时替换成真实路径。',
      promptVars: '可用变量',
      promptChars: '字符',
      previewTitle: '注入预览（模型实际看到的内容）',
      previewCopy: '复制提示词',
      previewCopied: '已复制',
      rulesIntro: '这里定义模型在本会话里怎么放文件：上面的目录分类会写进提示词，下面的提示词负责约束与合规规则。',
      dirsTmpFixed: '固定',
      menuToggle: '启用「打开会话文件夹」右键菜单',
      menuToggleHint: '关闭后，在左侧会话列表右键时不再显示这一项；其它功能不受影响。',
      colWorkspace: '所属工作区',
      stateOk: '正常',
      stateMissing: '缺失',
      stateMismatch: '对不上',
      openFolderShort: '打开',
      save: '保存',
      revert: '放弃改动',
      reload: '重新读取',
      saved: '已保存',
      unsaved: '有未保存的改动',
      loading: '读取中…',
      failed: '读取失败',
      emptySessions: '还没有由本插件创建的会话文件夹。',
      colTitle: '会话',
      colFolder: '文件夹',
      colState: '状态',
      copy: '复制路径',
      copied: '已复制',
      disable: '停用',
      enable: '启用',
      forget: '忘记',
      sessionHint: '悬停在「文件夹」列可看到操作按钮。「停用」后该会话不再建目录、不再注入提示词；「忘记」只清除记录，不删除任何文件。',
      storage: '数据位置',
      resetAll: '恢复默认配置',
    }

    const EN = {
      nav: 'Session folders',
      title: 'Session folders',
      subtitle: 'Gives each session its own folder inside the current workspace and tells the model where temp files, intermediates and deliverables belong.',
      soft: 'Soft isolation',
      tabBasic: 'Basic settings',
      tabRules: 'Custom rules',
      tabSessions: 'History',
      enabled: 'Enable plugin',
      enabledHint: 'When off, no folders are created and no prompt is injected. Existing folders stay untouched.',
      createOn: 'Create folder',
      createOpen: 'When the conversation opens',
      createFirst: 'On the first message',
      createHint: 'Open-time creation leaves an empty folder before you type; first-message creation is more conservative and recommended.',
      folderRoot: 'Folder root',
      folderRootHint: 'Relative to the current workspace. "." means the workspace root; "sessions" nests one level.',
      frozen: 'Folder names never change once created',
      frozenHint: 'The folder is named with the session id short code, so renaming the Session never moves it: links in earlier messages keep working and no old-name shortcuts are left behind.',
      openFolder: 'Open session folder',
      openFolderFailed: 'Could not open the session folder',
      readme: 'Create README.md',
      readmeHint: 'Scaffolds a short description plus an artifact list.',
      subagents: 'Also for subagent sessions',
      subagentsHint: 'Off by default to avoid nested folders for one task.',
      order: 'Prompt order',
      orderHint: 'Advanced: higher goes later (default 3050, after tool docs and before MCP docs). Takes effect after the plugin reloads.',
      enabledOn: 'Enabled',
      enabledOff: 'Disabled',
      offHint: 'The plugin is disabled: these settings are read-only. Turn the switch on to edit them.',
      dirsTitle: 'Category folders (optional)',
      dirsHint: 'Subfolders inside each session folder, used to sort intermediates. Every row is created when the folder is made and named in the prompt, so the model files them by purpose: downloads for raw downloads, converted for converted output. tmp/ is always there and needs no row here.',
      dirsEmpty: 'Only tmp/ right now. Leave it empty and the model puts every intermediate into tmp/.',
      dirAdd: 'Add category',
      dirTmpHint: 'temp files, drafts and command output',
      dirHintFallback: 'as needed',
      dirsPreview: 'With these settings a new session folder looks like this',
      dirRemove: 'Remove',
      dirNamePlaceholder: 'folder name, e.g. downloads',
      dirHintPlaceholder: 'purpose, e.g. raw downloads',
      promptTitle: 'Prompt',
      promptLang: 'Built-in prompt language',
      promptText: 'Custom prompt',
      promptPlaceholder: 'Empty uses the built-in prompt. Variables: {folderRel} {folder} {workspace} {tmp} {title} {time} {categories}',
      promptBuiltin: 'Restore built-in',
      promptHint: 'Leave empty to use the built-in rules. The built-in text already covers compliance and category routing; edit it only to add your own preferences. Variables are replaced with real paths at injection time.',
      promptVars: 'Variables',
      promptChars: 'characters',
      previewTitle: 'Injection preview (what the model sees)',
      previewCopy: 'Copy prompt',
      previewCopied: 'Copied',
      rulesIntro: 'This page defines how files are stored for this session: the category rows above are written into the prompt, and the prompt below carries the compliance rules.',
      dirsTmpFixed: 'fixed',
      menuToggle: 'Enable the "Open session folder" context menu',
      menuToggleHint: 'When off, the item no longer appears when you right-click a Session in the left rail. Nothing else changes.',
      colWorkspace: 'Workspace',
      stateOk: 'OK',
      stateMissing: 'missing',
      stateMismatch: 'mismatch',
      openFolderShort: 'Open',
      save: 'Save',
      revert: 'Discard changes',
      reload: 'Reload',
      saved: 'Saved',
      unsaved: 'Unsaved changes',
      loading: 'Loading…',
      failed: 'Could not load',
      emptySessions: 'No session folder has been created yet.',
      colTitle: 'Session',
      colFolder: 'Folder',
      colState: 'State',
      copy: 'Copy path',
      copied: 'Copied',
      disable: 'Disable',
      enable: 'Enable',
      forget: 'Forget',
      sessionHint: 'Hover the Folder column to reveal the actions. Disable stops creating/injecting for that session; Forget only drops the record — no file is deleted.',
      storage: 'Data location',
      resetAll: 'Restore defaults',
    }

    const CSS = `
.sbw-root{display:flex;flex-direction:column;gap:16px;padding:20px 24px 32px;color:var(--dsw-alias-label-primary,#1f2329);font-size:13px;line-height:1.55;height:100%;box-sizing:border-box;overflow:auto;background:var(--dsw-alias-bg-base,#fff)}
.sbw-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.sbw-title{margin:0;font-size:17px;font-weight:600;letter-spacing:.2px}
.sbw-ver{margin-left:8px;font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary,#6b7280);vertical-align:2px}
.sbw-sub{margin:4px 0 0;color:var(--dsw-alias-label-secondary,#6b7280);font-size:12px;max-width:620px}
.sbw-mastercol{display:flex;flex-direction:column;align-items:flex-end;gap:6px;flex:none}
.sbw-master{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-primary,#1f2329);cursor:pointer;user-select:none}
.sbw-off .sbw-card{opacity:.45;pointer-events:none;filter:grayscale(.35)}
.sbw-offnote{margin:0 0 8px}
.sbw-badge{flex:none;border:1px solid var(--dsw-alias-border-l2,#e3e6eb);background:var(--dsw-alias-bg-layer-1,#f7f8fa);color:var(--dsw-alias-brand-primary,#3b6ef6);border-radius:999px;padding:2px 10px;font-size:11px;white-space:nowrap}
.sbw-tabs{display:flex;gap:6px;border-bottom:1px solid var(--dsw-alias-border-l1,#eceef1);padding-bottom:8px}
.sbw-tab{border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary,#6b7280);border-radius:8px;padding:5px 12px;font-size:12px;cursor:pointer}
.sbw-tab:hover{background:var(--dsw-alias-bg-layer-1,#f3f4f6)}
.sbw-tab[data-active="1"]{background:var(--dsw-alias-bg-layer-2,#eef1f6);color:var(--dsw-alias-label-primary,#1f2329);border-color:var(--dsw-alias-border-l2,#e3e6eb);font-weight:600}
.sbw-card{border:1px solid var(--dsw-alias-border-l1,#eceef1);background:var(--dsw-alias-bg-layer-1,#fbfcfd);border-radius:12px;padding:14px 16px}
.sbw-row{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;padding:9px 0;border-bottom:1px dashed var(--dsw-alias-border-l1,#eceef1)}
.sbw-row:last-child{border-bottom:none}
.sbw-label{font-weight:600;font-size:12.5px;display:block}
.sbw-hint{color:var(--dsw-alias-label-secondary,#6b7280);font-size:11.5px;margin-top:2px;max-width:520px}
.sbw-control{flex:none;display:flex;align-items:center;gap:8px;min-width:220px;justify-content:flex-end}
input[type="text"].sbw-input,.sbw-input,textarea.sbw-input,select.sbw-input{border:1px solid var(--dsw-alias-border-l2,#dfe3e8);background:var(--dsw-alias-bg-base,#fff);color:inherit;border-radius:8px;padding:5px 9px;font-size:12px;font-family:inherit;outline:none;box-sizing:border-box;min-width:180px}
.sbw-input:focus{border-color:var(--dsw-alias-brand-primary,#3b6ef6)}
textarea.sbw-input{width:100%;min-height:150px;resize:vertical;line-height:1.6;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px}
.sbw-radio{display:flex;gap:14px;flex-wrap:wrap;justify-content:flex-end}
.sbw-radio label{display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer}
.sbw-foot{display:flex;align-items:center;gap:10px;position:sticky;bottom:0;padding:10px 0;background:linear-gradient(to top,var(--dsw-alias-bg-base,#fff) 70%,transparent)}
.sbw-btn{border:1px solid var(--dsw-alias-border-l2,#dfe3e8);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329);border-radius:8px;padding:5px 14px;font-size:12px;cursor:pointer}
.sbw-btn:hover{background:var(--dsw-alias-bg-layer-1,#f3f4f6)}
.sbw-btn[disabled]{opacity:.5;cursor:default}
.sbw-btn-primary{border-color:var(--dsw-alias-brand-primary,#3b6ef6);background:var(--dsw-alias-brand-primary,#3b6ef6);color:#fff}
.sbw-btn-primary:hover{filter:brightness(1.05);background:var(--dsw-alias-brand-primary,#3b6ef6)}
.sbw-note{color:var(--dsw-alias-label-secondary,#6b7280);font-size:11.5px}
.sbw-error{color:var(--dsw-alias-state-error-primary,#d93025);font-size:12px}
.sbw-ok{color:var(--dsw-alias-state-success-primary,#12805c);font-size:12px}
.sbw-pre{white-space:pre-wrap;word-break:break-word;border:1px solid var(--dsw-alias-border-l1,#eceef1);background:var(--dsw-alias-bg-base,#fff);border-radius:10px;padding:12px 14px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;line-height:1.7;max-height:320px;overflow:auto}
.sbw-table{width:100%;border-collapse:collapse;font-size:12px}
.sbw-table th{text-align:left;font-weight:600;color:var(--dsw-alias-label-secondary,#6b7280);font-size:11px;padding:6px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,#eceef1)}
.sbw-table td{padding:7px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,#eceef1);vertical-align:top}
.sbw-mono{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;word-break:break-all}
.sbw-dim{color:var(--dsw-alias-label-secondary,#6b7280)}
.sbw-pill{display:inline-block;border-radius:999px;padding:0 8px;font-size:11px;border:1px solid var(--dsw-alias-border-l2,#e3e6eb)}
.sbw-pill-fixed{color:var(--dsw-alias-label-secondary,#6b7280);background:var(--dsw-alias-bg-layer-2,#eef1f6);white-space:nowrap}
.sbw-tmprow{background:var(--dsw-alias-bg-layer-2,#f4f6f9);border-radius:8px;padding:8px;border-bottom:none!important}
.sbw-mini{padding:2px 9px;font-size:11px;border-radius:6px}
.sbw-btn-danger{border-color:var(--dsw-alias-state-error-primary,#d93025);color:var(--dsw-alias-state-error-primary,#d93025)}
.sbw-actions{display:flex;gap:6px;margin-top:6px;opacity:0;transition:opacity .12s ease}
.sbw-srow:hover .sbw-actions,.sbw-actions:focus-within{opacity:1}
.sbw-table tbody tr:hover td{background:var(--dsw-alias-bg-layer-1,#f7f8fa)}
.sbw-bad{color:var(--dsw-alias-state-error-primary,#d93025);font-weight:700}
.sbw-good{color:var(--dsw-alias-state-success-primary,#12805c)}
.sbw-chips{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.sbw-chip{border:1px solid var(--dsw-alias-border-l2,#e3e6eb);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-brand-primary,#3b6ef6);border-radius:6px;padding:1px 7px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11px;cursor:pointer}
.sbw-chip:hover{background:var(--dsw-alias-bg-layer-2,#eef1f6)}
.sbw-prompt{min-height:0;resize:vertical}
.sbw-preview{max-height:380px}
`

    const apiUrl = (path) => new URL(`${NS}/api/${path}`, document.baseURI).toString()

    function createTranslator(ctx) {
      const locale = ctx.get('locale')
      try {
        if (locale && typeof locale.register === 'function') {
          try {
            locale.register(NS, 'zh', ZH)
            locale.register(NS, 'en', EN)
          } catch {
            /* already registered by an earlier load */
          }
        }
      } catch {
        /* the locale service is optional */
      }
      const bound = locale && typeof locale.bind === 'function' ? locale.bind(NS) : null
      return (key) => {
        if (bound) {
          try {
            const value = bound(key)
            if (typeof value === 'string' && value && value !== key) return value
          } catch {
            /* ignore */
          }
        }
        let active = ''
        try {
          active = (locale && locale.getLocale && locale.getLocale().active) || ''
        } catch {
          active = ''
        }
        const dict = active && !active.toLowerCase().startsWith('zh') ? EN : ZH
        return dict[key] || ZH[key] || key
      }
    }

    async function request(path, init) {
      const response = await fetch(apiUrl(path), {
        cache: 'no-store',
        headers: { accept: 'application/json', ...(init && init.body ? { 'content-type': 'application/json' } : {}) },
        ...init,
      })
      let data = null
      try {
        data = await response.json()
      } catch {
        data = null
      }
      if (!response.ok || !data || data.ok !== true) {
        throw new Error((data && data.error) || `HTTP ${response.status}`)
      }
      return data
    }

    function Field(props) {
      return h(
        'div',
        { className: 'sbw-row' },
        h('div', null, h('span', { className: 'sbw-label' }, props.label), props.hint ? h('div', { className: 'sbw-hint' }, props.hint) : null),
        h('div', { className: 'sbw-control' }, props.children),
      )
    }

    function Panel() {
      const t = React.useRef(null)
      if (!t.current) t.current = createTranslator(panelCtx)
      const tr = t.current

      const [snapshot, setSnapshot] = useState(null)
      const [draft, setDraft] = useState(null)
      const [tab, setTab] = useState('basic')
      const [busy, setBusy] = useState(false)
      const [status, setStatus] = useState(null)
      const [copied, setCopied] = useState('')
      const [error, setError] = useState('')

      const load = useCallback(async () => {
        setError('')
        try {
          const data = await request('state')
          setSnapshot(data)
          setDraft(data.config)
          menuEnabled = data.config.contextMenuEnabled !== false
          setStatus(null)
        } catch (cause) {
          setError(`${tr('failed')}: ${cause && cause.message ? cause.message : cause}`)
        }
      }, [tr])

      useEffect(() => {
        void load()
      }, [load])

      const patch = useCallback((part) => {
        setDraft((current) => (current ? { ...current, ...part } : current))
      }, [])

      const dirty = useMemo(
        () => Boolean(draft && snapshot && JSON.stringify(draft) !== JSON.stringify(snapshot.config)),
        [draft, snapshot],
      )

      const save = useCallback(async () => {
        if (!draft) return
        setBusy(true)
        setError('')
        try {
          const data = await request('config', { method: 'POST', body: JSON.stringify(draft) })
          setSnapshot((current) => (current ? { ...current, config: data.config } : current))
          setDraft(data.config)
          menuEnabled = data.config.contextMenuEnabled !== false
          setStatus(tr('saved'))
        } catch (cause) {
          setError(`${tr('save')}: ${cause && cause.message ? cause.message : cause}`)
        } finally {
          setBusy(false)
        }
      }, [draft, tr])

      const resetConfig = useCallback(async () => {
        setBusy(true)
        setError('')
        try {
          const data = await request('config/reset', { method: 'POST', body: JSON.stringify({}) })
          setSnapshot((current) => (current ? { ...current, config: data.config } : current))
          setDraft(data.config)
          menuEnabled = data.config.contextMenuEnabled !== false
          setStatus(tr('saved'))
        } catch (cause) {
          setError(`${tr('failed')}: ${cause && cause.message ? cause.message : cause}`)
        } finally {
          setBusy(false)
        }
      }, [tr])

      const toggleSession = useCallback(
        async (row, options) => {
          setBusy(true)
          setError('')
          try {
            const data = await request('session', {
              method: 'POST',
              body: JSON.stringify({ sessionId: row.id, ...options }),
            })
            setSnapshot((current) => (current ? { ...current, sessions: data.sessions } : current))
          } catch (cause) {
            setError(`${cause && cause.message ? cause.message : cause}`)
          } finally {
            setBusy(false)
          }
        },
        [],
      )

      const copyPath = useCallback(async (path, key) => {
        try {
          await navigator.clipboard.writeText(path)
          setCopied(key || path)
          setTimeout(() => setCopied(''), 1600)
        } catch {
          setCopied('')
        }
      }, [])

      if (!draft || !snapshot) {
        return h(
          'div',
          { className: 'sbw-root' },
          h('style', null, CSS),
          h('div', { className: 'sbw-head' }, h('h2', { className: 'sbw-title' }, tr('title'))),
          error ? h('div', { className: 'sbw-error' }, error) : h('div', { className: 'sbw-note' }, tr('loading')),
          error
            ? h('div', null, h('button', { className: 'sbw-btn', onClick: () => void load() }, tr('reload')))
            : null,
        )
      }

      const basic = h(
        'div',
        { className: 'sbw-card' },
        h(
          Field,
          { label: tr('createOn'), hint: tr('createHint') },
          h(
            'div',
            { className: 'sbw-radio' },
            h(
              'label',
              null,
              h('input', {
                type: 'radio',
                checked: draft.createOn === 'open',
                onChange: () => patch({ createOn: 'open' }),
              }),
              tr('createOpen'),
            ),
            h(
              'label',
              null,
              h('input', {
                type: 'radio',
                checked: draft.createOn === 'first-message',
                onChange: () => patch({ createOn: 'first-message' }),
              }),
              tr('createFirst'),
            ),
          ),
        ),
        h(
          Field,
          { label: tr('folderRoot'), hint: tr('folderRootHint') },
          h('input', {
            className: 'sbw-input',
            type: 'text',
            value: draft.folderRoot,
            onChange: (event) => patch({ folderRoot: event.target.value }),
          }),
        ),
        h(Field, { label: tr('frozen'), hint: tr('frozenHint') }, null),
        h(
          Field,
          { label: tr('readme'), hint: tr('readmeHint') },
          h('input', {
            type: 'checkbox',
            checked: Boolean(draft.scaffoldReadme),
            onChange: (event) => patch({ scaffoldReadme: event.target.checked }),
          }),
        ),
        h(
          Field,
          { label: tr('subagents'), hint: tr('subagentsHint') },
          h('input', {
            type: 'checkbox',
            checked: Boolean(draft.includeSubagents),
            onChange: (event) => patch({ includeSubagents: event.target.checked }),
          }),
        ),
      )

      const tabs = [
        ['basic', tr('tabBasic')],
        ['rules', tr('tabRules')],
        ['sessions', tr('tabSessions')],
      ]

      const treeLines = [`${snapshot.sample.folderRel}/`]
      const allDirs = draft.categoryDirs || []
      const isTmp = (item) => Boolean(item) && String(item.dir || '').toLowerCase() === 'tmp'
      const tmpIndex = allDirs.findIndex(isTmp)
      const tmpEntry = tmpIndex >= 0 ? allDirs[tmpIndex] : { dir: 'tmp', hint: '' }
      const setTmp = (patchPart) => {
        const next = [...allDirs]
        const base = { ...tmpEntry, ...patchPart }
        if (tmpIndex >= 0) next[tmpIndex] = base
        else next.unshift(base)
        patch({ categoryDirs: next })
      }
      const visibleDirs = allDirs.filter((item) => item && item.dir && !isTmp(item))
      const treeEntries = [{ dir: tmpEntry.dir || 'tmp', hint: tmpEntry.hint || tr('dirTmpHint') }, ...visibleDirs]
      treeEntries.forEach((item, index) => {
        const last = index === treeEntries.length - 1 && !draft.scaffoldReadme
        treeLines.push(`   ${last ? '└─' : '├─'} ${item.dir}/  ——  ${item.hint || tr('dirHintFallback')}`)
      })
      if (draft.scaffoldReadme) treeLines.push('   └─ README.md')
      const treeText = treeLines.join('\n')

      const tmpRow = h(
        'div',
        {
          key: 'tmp',
          className: 'sbw-row sbw-tmprow',
          style: { gap: 8, alignItems: 'center', marginBottom: 8 },
        },
        h('input', {
          className: 'sbw-input',
          style: { flex: '0 0 170px' },
          type: 'text',
          value: tmpEntry.dir || 'tmp',
          placeholder: 'tmp',
          onChange: (event) => setTmp({ dir: event.target.value }),
        }),
        h('input', {
          className: 'sbw-input',
          style: { flex: '1 1 auto' },
          type: 'text',
          value: tmpEntry.hint || '',
          placeholder: tr('dirTmpHint'),
          onChange: (event) => setTmp({ hint: event.target.value }),
        }),
        h('span', { className: 'sbw-pill sbw-pill-fixed' }, tr('dirsTmpFixed')),
      )

      const categoryRows = allDirs.map((item, index) => (isTmp(item) ? null :
        h(
          'div',
          { key: index, className: 'sbw-row', style: { gap: 8, alignItems: 'center', marginBottom: 8 } },
          h('input', {
            className: 'sbw-input',
            style: { flex: '0 0 170px' },
            type: 'text',
            value: item && item.dir ? item.dir : '',
            placeholder: tr('dirNamePlaceholder'),
            onChange: (event) => {
              const next = [...(draft.categoryDirs || [])]
              next[index] = { ...(next[index] || {}), dir: event.target.value }
              patch({ categoryDirs: next })
            },
          }),
          h('input', {
            className: 'sbw-input',
            style: { flex: '1 1 auto' },
            type: 'text',
            value: item && item.hint ? item.hint : '',
            placeholder: tr('dirHintPlaceholder'),
            onChange: (event) => {
              const next = [...(draft.categoryDirs || [])]
              next[index] = { ...(next[index] || {}), hint: event.target.value }
              patch({ categoryDirs: next })
            },
          }),
          h(
            'button',
            {
              className: 'sbw-btn',
              type: 'button',
              onClick: () => patch({ categoryDirs: (draft.categoryDirs || []).filter((_, i) => i !== index) }),
            },
            tr('dirRemove'),
          ),
        )))

      const previewTemplate =
        draft.promptTemplate && draft.promptTemplate.trim()
          ? draft.promptTemplate
          : draft.promptLanguage === 'en'
            ? snapshot.builtin.en
            : snapshot.builtin.zh

      const rel = snapshot.sample.folderRel
      const categoryPreview = visibleDirs
        .map((item) => `   - ${rel}/${item.dir}/  ——  ${item.hint || tr('dirHintFallback')}`)
        .join('\n') || `   - （未设置分类目录，中间产物统一放 ${rel}/tmp/）`

      const preview = String(previewTemplate).replace(
        /\{(folderRel|folder|workspace|tmp|title|time|categories)\}/g,
        (match, key) =>
          ({
            folderRel: rel,
            folder: `${snapshot.sample.workspace}/${rel}`,
            workspace: snapshot.sample.workspace,
            tmp: `${rel}/tmp`,
            title: '示例会话',
            time: '2026-12-02 12:06',
            categories: categoryPreview,
          })[key] ?? match,
      )

      const promptValue = draft.promptTemplate || ''
      const promptLines = promptValue ? promptValue.split('\n').length : 0
      const promptRows = Math.min(28, Math.max(9, promptLines + 2))
      const promptVars = ['{folderRel}', '{folder}', '{workspace}', '{tmp}', '{title}', '{time}', '{categories}']

      const rules = h(
        'div',
        { style: { display: 'flex', flexDirection: 'column', gap: 12 } },
        h('div', { className: 'sbw-note' }, tr('rulesIntro')),
        h(
          'div',
          { className: 'sbw-card' },
          h('div', { className: 'sbw-label' }, tr('dirsTitle')),
          h('div', { className: 'sbw-hint', style: { margin: '4px 0 10px' } }, tr('dirsHint')),
          tmpRow,
          ...categoryRows,
          h(
            'button',
            {
              className: 'sbw-btn',
              type: 'button',
              onClick: () => patch({ categoryDirs: [...(draft.categoryDirs || []), { dir: '', hint: '' }] }),
            },
            '+ ' + tr('dirAdd'),
          ),
          visibleDirs.length ? null : h('div', { className: 'sbw-note', style: { marginTop: 6 } }, tr('dirsEmpty')),
          h('div', { className: 'sbw-label', style: { marginTop: 16 } }, tr('dirsPreview')),
          h('div', { className: 'sbw-pre', style: { marginTop: 6 } }, treeText),
        ),
        h(
          'div',
          { className: 'sbw-card', style: { display: 'flex', flexDirection: 'column', gap: 10 } },
          h(
            'div',
            { className: 'sbw-row', style: { borderBottom: 'none', paddingBottom: 0 } },
            h('div', null, h('span', { className: 'sbw-label' }, tr('promptTitle')), h('div', { className: 'sbw-hint' }, tr('promptHint'))),
            h(
              'div',
              { className: 'sbw-control' },
              h(
                'select',
                {
                  className: 'sbw-input',
                  value: draft.promptLanguage,
                  onChange: (event) => patch({ promptLanguage: event.target.value }),
                },
                h('option', { value: 'zh' }, tr('promptLang') + '：中文'),
                h('option', { value: 'en' }, tr('promptLang') + '：English'),
              ),
            ),
          ),
          h(
            'div',
            { className: 'sbw-chips' },
            h('span', { className: 'sbw-note' }, tr('promptVars') + '：'),
            ...promptVars.map((variable) =>
              h(
                'button',
                {
                  key: variable,
                  type: 'button',
                  className: 'sbw-chip',
                  title: tr('promptVars'),
                  onClick: () => patch({ promptTemplate: promptValue + variable }),
                },
                variable,
              ),
            ),
          ),
          h('textarea', {
            className: 'sbw-input sbw-prompt',
            spellCheck: false,
            rows: promptRows,
            value: promptValue,
            placeholder: draft.promptLanguage === 'en' ? snapshot.builtin.en : snapshot.builtin.zh,
            onChange: (event) => patch({ promptTemplate: event.target.value }),
          }),
          h(
            'div',
            { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h('button', { className: 'sbw-btn', type: 'button', onClick: () => patch({ promptTemplate: '' }) }, tr('promptBuiltin')),
            h('span', { className: 'sbw-note' }, `${promptValue.length} ${tr('promptChars')}`),
          ),
          h(
            'div',
            { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginTop: 2 } },
            h('div', { className: 'sbw-label' }, tr('previewTitle')),
            h(
              'button',
              {
                className: 'sbw-btn',
                type: 'button',
                onClick: () => void copyPath(preview, 'prompt'),
              },
              copied === 'prompt' ? tr('previewCopied') : tr('previewCopy'),
            ),
          ),
          h('div', { className: 'sbw-pre sbw-preview' }, preview),
        ),
        h(
          'div',
          { className: 'sbw-card' },
          h(
            Field,
            { label: tr('order'), hint: tr('orderHint') },
            h('input', {
              className: 'sbw-input',
              type: 'number',
              min: 0,
              max: 20000,
              value: draft.promptOrder,
              onChange: (event) => patch({ promptOrder: Number(event.target.value) }),
            }),
          ),
        ),
      )

      const matchedOf = (row) => row.matched !== false
      const canOpen = (row) => Boolean(row.abs) && row.exists === true && matchedOf(row)
      const setMenuEnabled = async (value) => {
        patch({ contextMenuEnabled: value })
        menuEnabled = value
        try {
          const data = await request('config', {
            method: 'POST',
            body: JSON.stringify({ ...draft, contextMenuEnabled: value }),
          })
          setSnapshot((current) => (current ? { ...current, config: data.config } : current))
          setDraft(data.config)
          setStatus(tr('saved'))
        } catch (cause) {
          setError(`${tr('save')}: ${cause && cause.message ? cause.message : cause}`)
        }
      }

      const sessionRows = (snapshot.sessions || []).map((row) =>
        h(
          'tr',
          { key: row.id, className: 'sbw-srow' },
          h(
            'td',
            { style: { minWidth: 220 } },
            h('div', { style: { fontWeight: 600 } }, row.title || h('span', { className: 'sbw-dim' }, tr('colTitle'))),
            h('div', { className: 'sbw-dim sbw-mono', style: { fontSize: 11 } }, row.id),
            h(
              'div',
              { className: 'sbw-dim sbw-mono', style: { fontSize: 11, wordBreak: 'break-all' } },
              row.workspace || '—',
            ),
          ),
          h(
            'td',
            { style: { minWidth: 240 } },
            h('div', { className: 'sbw-mono', style: { wordBreak: 'break-all' } }, row.abs || row.rel || '—'),
            h(
              'div',
              { className: 'sbw-actions' },
              h(
                'button',
                {
                  className: 'sbw-btn sbw-mini',
                  type: 'button',
                  disabled: !row.abs,
                  onClick: () => void copyPath(row.abs || row.rel),
                },
                copied === (row.abs || row.rel) ? tr('copied') : tr('copy'),
              ),
              h(
                'button',
                {
                  className: 'sbw-btn sbw-mini' + (canOpen(row) ? '' : ' sbw-btn-danger'),
                  type: 'button',
                  disabled: !canOpen(row),
                  title: canOpen(row) ? tr('openFolder') : tr('openFolderFailed'),
                  onClick: () => void openSessionFolder(row.id).catch((error) => setError(String(error && error.message ? error.message : error))),
                },
                tr('openFolderShort'),
              ),
              h(
                'button',
                {
                  className: 'sbw-btn sbw-mini',
                  type: 'button',
                  onClick: () => void toggleSession(row, { disabled: !row.disabled }),
                },
                row.disabled ? tr('enable') : tr('disable'),
              ),
              h(
                'button',
                { className: 'sbw-btn sbw-mini', type: 'button', onClick: () => void toggleSession(row, { forget: true }) },
                tr('forget'),
              ),
            ),
          ),
          h(
            'td',
            { style: { whiteSpace: 'nowrap' } },
            row.exists === true && matchedOf(row)
              ? h('span', { className: 'sbw-good' }, '✓ ' + tr('stateOk'))
              : h('span', { className: 'sbw-bad' }, '× ' + (matchedOf(row) ? tr('stateMissing') : tr('stateMismatch'))),
            row.disabled ? h('span', { className: 'sbw-pill', style: { marginLeft: 6 } }, tr('disable')) : null,
          ),
        ),
      )

      const sessions = h(
        'div',
        { className: 'sbw-card' },
        h(
          Field,
          { label: tr('menuToggle'), hint: tr('menuToggleHint') },
          h('input', {
            type: 'checkbox',
            checked: draft.contextMenuEnabled !== false,
            onChange: (event) => void setMenuEnabled(event.target.checked),
          }),
        ),
        h('div', { className: 'sbw-hint', style: { margin: '10px 0' } }, tr('sessionHint')),
        sessionRows.length
          ? h(
              'table',
              { className: 'sbw-table' },
              h(
                'thead',
                null,
                h(
                  'tr',
                  null,
                  h('th', null, tr('colTitle')),
                  h('th', null, tr('colFolder')),
                  h('th', null, tr('colState')),
                ),
              ),
              h('tbody', null, sessionRows),
            )
          : h('div', { className: 'sbw-note' }, tr('emptySessions')),
        h('div', { className: 'sbw-note', style: { marginTop: 12 } }, `${tr('storage')}: ${snapshot.storage.state}`),
      )
      return h(
        'div',
        { className: 'sbw-root' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'sbw-head' },
          h(
            'div',
            null,
            h('h2', { className: 'sbw-title' },
              tr('title'),
              h('span', { className: 'sbw-ver' }, versionText(snapshot)),
            ),
            h('p', { className: 'sbw-sub' }, tr('subtitle')),
          ),
          h(
            'div',
            { className: 'sbw-mastercol' },
            h(
              'label',
              { className: 'sbw-master', title: tr('enabledHint') },
              h('input', {
                type: 'checkbox',
                checked: Boolean(draft.enabled),
                onChange: (event) => patch({ enabled: event.target.checked }),
              }),
              h('span', null, draft.enabled ? tr('enabledOn') : tr('enabledOff')),
            ),
            h('span', { className: 'sbw-badge' }, tr('soft')),
          ),
        ),
        h(
          'div',
          { className: 'sbw-tabs' },
          tabs.map(([id, label]) =>
            h(
              'button',
              {
                key: id,
                className: 'sbw-tab',
                'data-active': tab === id ? '1' : '0',
                onClick: () => setTab(id),
              },
              label,
            ),
          ),
        ),
        h('div', { className: draft.enabled ? 'sbw-body' : 'sbw-body sbw-off' },
          error ? h('div', { className: 'sbw-error' }, error) : null,
          draft.enabled ? null : h('div', { className: 'sbw-note sbw-offnote' }, tr('offHint')),
          tab === 'basic' ? basic : null,
          tab === 'rules' ? rules : null,
          tab === 'sessions' ? sessions : null,
        ),
        h(
          'div',
          { className: 'sbw-foot' },
          h(
            'button',
            { className: 'sbw-btn sbw-btn-primary', disabled: busy || !dirty, onClick: () => void save() },
            tr('save'),
          ),
          h(
            'button',
            { className: 'sbw-btn', disabled: busy || !dirty, onClick: () => setDraft(snapshot.config) },
            tr('revert'),
          ),
          h('button', { className: 'sbw-btn', disabled: busy, onClick: () => void load() }, tr('reload')),
          h('button', { className: 'sbw-btn', disabled: busy, onClick: () => void resetConfig() }, tr('resetAll')),
          h('span', { className: status ? 'sbw-ok' : 'sbw-note' }, status || (dirty ? tr('unsaved') : '')),
        ),
      )
    }

    const MENU_ROW_STYLE = {
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      width: '100%',
      padding: '6px 8px',
      border: 'none',
      borderRadius: '6px',
      background: 'transparent',
      color: 'var(--dsw-alias-label-primary, inherit)',
      font: 'inherit',
      fontSize: '13px',
      lineHeight: '20px',
      textAlign: 'left',
      cursor: 'pointer',
    }

    /** Ask the Host to reveal the Session folder in the OS file manager. */
    async function openSessionFolder(sessionId) {
      const response = await fetch(apiUrl('reveal'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      })
      if (response.ok) return
      let detail = 'HTTP ' + response.status
      try {
        const body = await response.json()
        if (body && body.error) detail = body.error
      } catch {
        /* non-JSON failure */
      }
      throw new Error(detail)
    }

    /** Glyph registered under `contextMenu.icon` for the Session menu row. */
    function FolderActionIcon() {
      return h(
        'svg',
        { viewBox: '0 0 24 24', width: 16, height: 16, fill: 'none', 'aria-hidden': true },
        h('path', {
          d: 'M3.5 7.2c0-1 .8-1.8 1.8-1.8h3.6l1.8 2h8c1 0 1.8.8 1.8 1.8v8.6c0 1-.8 1.8-1.8 1.8H5.3c-1 0-1.8-.8-1.8-1.8V7.2Z',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinejoin: 'round',
        }),
      )
    }

    /** Glyph for the Settings rail entry; the settings icon seat renders it at nav size. */
    function NavIcon() {
      return h(
        'svg',
        { viewBox: '0 0 24 24', width: 18, height: 18, fill: 'none', 'aria-hidden': true },
        h('path', {
          d: 'M3.5 7.2c0-1 .8-1.8 1.8-1.8h3.6l1.8 2h8c1 0 1.8.8 1.8 1.8v8.6c0 1-.8 1.8-1.8 1.8H5.3c-1 0-1.8-.8-1.8-1.8V7.2Z',
          stroke: 'currentColor',
          strokeWidth: 1.6,
          strokeLinejoin: 'round',
        }),
      )
    }

    /** Fallback for DSH builds without the structured context-menu capability. */
    function LegacyMenuRow(props) {
      const tr = menuTranslate || ((key) => key)
      const setMenuOpen = props.useMenuOpenState ? props.useMenuOpenState()[1] : null
      const [busy, setBusy] = useState(false)

      const open = useCallback(() => {
        if (setMenuOpen) setMenuOpen(false)
        if (busy) return
        setBusy(true)
        openSessionFolder(props.sessionId)
          // No native alert(): the desktop shell renders alert() as a modal
          // dialog. Keep the failure quiet and let the toast-capable menu show
          // its own label on builds that have one.
          .catch((error) => {
            try {
              console.warn('[per-session-folder] ' + tr('openFolderFailed'), error)
            } catch {
              /* logging must never break the row */
            }
          })
          .finally(() => setBusy(false))
      }, [busy, props.sessionId, setMenuOpen])

      return h(
        'button',
        { type: 'button', role: 'menuitem', className: 'sbw-menu-item', style: MENU_ROW_STYLE, onClick: open },
        tr('openFolder'),
      )
    }

    let panelCtx = null
    let menuEnabled = true
    let menuTranslate = null

    return {
      inject: ['slots', 'contextMenus'],
      apply(ctx) {
        panelCtx = ctx
        const tr = createTranslator(ctx)
        menuTranslate = tr
        // Structured Session menu action: footer position, so it renders after the
        // built-in Archive row, with a divider of its own.
        const menus = typeof ctx.get === 'function' ? ctx.get('contextMenus') : undefined
        if (menus && typeof menus.register === 'function') {
          ctx.effect(() =>
            menus.register({
              id: 'session.per-session-folder',
              target: 'session',
              order: 650,
              resolve: (target) =>
                menuEnabled === false
                  ? []
                  : [
                      {
                        id: 'open-folder',
                        label: tr('openFolder'),
                        icon: { key: 'session-folder.open' },
                        separatorBefore: true,
                        afterContent: true,
                        failureLabel: tr('openFolderFailed'),
                        // Rejecting lets the menu show its own transient toast
                        // with failureLabel. A native alert() would surface as
                        // a modal dialog owned by the desktop shell instead.
                        run: () => openSessionFolder(target.sessionId),
                      },
                    ],
            }),
          )
          try {
            ctx.slots.register({ name: 'contextMenu.icon', key: 'session-folder.open' }, FolderActionIcon)
          } catch {
            /* the icon seat is optional */
          }
        } else {
          ctx.slots.inject('sidebar.workspaces.session.menu.item', () =>
            ctx.slots.register(
              { name: 'sidebar.workspaces.session.menu.item', id: 'open-session-folder', order: 20 },
              LegacyMenuRow,
            ),
          )
        }
        ctx.slots.inject('settings.section', () => {
          const disposers = []
          disposers.push(
            ctx.slots.register(
              {
                name: 'settings.section',
                id: SECTION_ID,
                order: 30,
                label: () => tr('nav'),
              },
              Panel,
            ),
          )
          try {
            disposers.push(
              ctx.slots.register(
                { name: 'settings.section.icon', id: SECTION_ID, order: 30 },
                NavIcon,
              ),
            )
          } catch {
            /* the icon slot is optional */
          }
          return () => {
            for (const dispose of disposers) {
              try {
                if (typeof dispose === 'function') dispose()
              } catch {
                /* ignore */
              }
            }
          }
        })
      },
    }
  },
})
