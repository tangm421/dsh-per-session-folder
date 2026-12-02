# 会话文件夹（dsh-per-session-folder）

## 它解决什么问题

同一个工作区里跑多个会话时，临时脚本、下载的中间数据、最终交付物容易全堆在工作区根目录，事后分不清哪个文件属于哪个会话。

本插件给每个会话在当前工作区里建一个专属文件夹，并在系统提示词里告诉模型：临时文件放 `tmp/`，中间产物放分类子目录，最终成品放会话文件夹根目录。

**这是软隔离。** 会话仍然属于原来的工作区、仍然有原来的权限、当前工作目录也没有被改写；插件只是"约定"文件该放到哪里，不拦截、不改 `workingDirectory`、不动沙盒和审批策略。

## 文件夹长什么样

假设工作区是 `C:\work\my-project`，会话在 2026-12-02 14:02 收到首条消息"编写 dsh 会话文件夹命名规则"：

```
C:\work\my-project\
└── 202612021402-编写dsh会话文件夹命名规则-c7cfde8c\
    ├── README.md          ← 说明 + 会话 ID + 产出清单骨架
    ├── tmp\               ← 临时文件、草稿、调试脚本、命令输出
    ├── downloads\         ← 自定义分类目录（示例）
    ├── converted\         ← 自定义分类目录（示例）
    └── report.pdf         ← 最终交付物直接放这里
```

文件夹名 = `<时间>-<首条用户消息摘要>-<会话号前 8 位>`。摘要截到第一个句读、最长 24 字；时间取**首条用户消息到达的时间**（精确到分钟）。`/ \ : * ? " < > |` 等 Windows 非法字符会被替换为 `-`，超出最大长度会截断，同一分钟同一句话开两个会话时靠会话号前 8 位区分。

名称在**创建时一次生成、之后永不变化**：模型自动生成的标题变化、你手动重命名会话，都不会移动目录，也不会留下任何旧名快捷目录（junction）。因此历史消息里的路径永远有效，工作区里也不会堆一堆快捷方式。

## 什么时候创建

在设置里可切换：

- **收到首条消息时创建**（默认）：更克制，没真正开始干活的会话不会留下空目录。
- **打开会话时创建**：一打开会话就建好目录，适合"先看目录再说话"的习惯。

## 打开会话文件夹

左侧会话列表右键某个会话 → 菜单底部的「归档会话」下方有一条分隔线，紧跟着是 **打开会话文件夹**；点击后用 Windows 资源管理器（macOS 为 Finder、Linux 为默认文件管理器）打开该会话目录。

它**只会打开已经存在的文件夹，不会临时新建**：会话还没产生文件夹（子代理会话、被单独停用的会话、插件安装之前就存在且还没发过新消息的会话，或文件夹已被手动删除）时，只提示「无法打开会话文件夹」，工作区里不会多出任何目录。想让某个老会话有文件夹，给它发一条消息即可。

## 提示词怎么生效

插件在每个 Agent 的上下文里注册一个系统提示词段落（名字 `workspace:session-folder`，默认顺位 3050），内容包含：

- 会话文件夹的相对路径与绝对路径；
- 只在会话文件夹内新建文件，不在工作区根目录或其它会话目录里写文件；
- 用户明确指定了路径时以用户的为准；
- 临时文件、草稿、调试脚本、命令输出放 `tmp/`；
- 中间产物按「自定义规则」里的分类行存放，没有合适分类的放 `tmp/`；
- 最终交付物放会话文件夹根目录，并在 `README.md` 追加一行「文件 — 用途」；
- 不删除、不移动会话文件夹之外的文件，不往真实源目录写示例数据；
- 路径创建后固定，标题变了也继续用原路径；
- 明确声明这是软约定，不改变工作目录、沙盒与权限。

自定义提示词支持变量：`{folderRel}`、`{folder}`、`{workspace}`、`{tmp}`、`{title}`、`{time}`、`{categories}`。留空则使用内置提示词（中文 / English 可选）。

## 设置项

设置 → 左侧「会话文件夹」：

| 页 | 选项 | 默认 |
| --- | --- | --- |
| 标题栏右侧 | 启用插件总开关（关闭后整页设置只读置灰） | 开 |
| 基础设置 | 创建时机 | 首条消息 |
| 基础设置 | 文件夹根目录（相对工作区） | `.` |
| 基础设置 | 文件夹名称 | 创建后固定不变（不可改） |
| 基础设置 | 创建 README.md（含当前会话 ID） | 开 |
| 基础设置 | 为子代理会话也创建 | 关 |
| 自定义规则 | 提示词注入顺位（高级，页面最底部） | 3050 |
| 自定义规则 | 分类子目录（目录名 + 用途说明，可增删；`tmp/` 固定不可删） | `tmp` |
| 自定义规则 | 内置语言 / 自定义提示词 / 注入预览 | 中文，留空用内置 |
| 会话和文件夹 | 「打开会话文件夹」右键菜单开关 | 开 |
| 会话和文件夹 | 每行：标题 + session id + 工作区、文件夹完整路径（悬停操作）、状态 | — |

「自定义规则」页把两件事放在一起：目录分类决定会话文件夹里有哪些子目录（始终存在的 `tmp/` 右侧标着「固定」，没有删除按钮；其余行可改可删），这些行会作为分类规则写进提示词；下面的提示词负责合规约束（只在会话文件夹内写文件、不碰真实源目录、成品放根目录等），内置文本已经写好，通常不用改。页面底部是注入预览，看到的就是模型实际收到的内容，可一键复制。

「打开会话文件夹」菜单可以在「会话和文件夹」页关掉：关闭后右键会话不再出现该项，快捷键与其它功能不受影响。

「会话和文件夹」表里，第一列把会话标题（加粗）、完整 session id、所属工作区叠成三行；第二列显示文件夹的完整路径，悬停会出现「复制路径 / 打开 / 停用 / 忘记」；第三列是状态，文件夹不存在的行用红色 × 缺失 标出，打开按钮同时置红并禁用。

「停用」只对该会话生效：不再建目录、不再注入提示词，已有文件原样保留。
「忘记」只清掉插件里的记录，**不会删除任何文件**。

## 数据放在哪

- 插件数据目录：`%USERPROFILE%\.dsh\dsh-per-session-folder\`
  - 会话 → 文件夹的映射：`state.json`
  - 设置面板保存的配置：`config.json`

从旧版本升级时会自动读取 `~\.dsh\storages\` 下的旧文件（包括更早的 `dsh-session-better-workspace` 包名），读到后写进新目录，不会丢记录。

配置也可以直接写在 `cordis.patch.yml` 的 `config` 里作为默认值；面板保存过的值会覆盖默认值。面板上的"恢复默认配置"会删掉覆盖文件、回到 `cordis.patch.yml`。

## 它不会做什么

- 不调用 `workingDirectory.set()`，不改会话的工作目录；
- 不改工作区归属、沙盒策略、审批策略；
- 不移动、不改名、不删除任何已有文件或目录（文件夹名创建后固定）；
- 不做写入拦截（不是"守卫"）：模型若无视约定把文件写到别处，插件不阻止，只是不会替它整理。

## 已知边界

- 插件安装前就已经开始的会话不会补建文件夹（避免一次性给会话和文件夹刷出几百个目录）。
- 修改"提示词注入顺位"需要重新加载插件才会重新排序（注册时固定）。
- 文件夹名里的时间是**首条用户消息**的时间（分钟级），创建后不再变化。
- 早期版本（0.1.x）留下的旧名 junction 不会自动清理，可手动删除；它只是指向真实目录的联接，删掉不影响文件。
- 只对带工作区（`session.header.cwd`）的会话生效。

## 卸载

在插件页停用或卸载后，已创建的会话文件夹与其中的文件会原样留在工作区里，不会被清理。

## 工程与开发

### 目录结构

```
package.json        bundle 清单（dsh.bundle.patch + dsh.client）
cordis.patch.yml    插入插件行与默认配置
index.js            Host 入口（薄 shim，用唯一 query 串加载 lib/impl.js，绕过模块缓存）
lib/impl.js         Host：建目录、会话事件、提示词注入、HTTP API、状态落盘
client.js           Client：设置页「会话文件夹」面板 + 会话右键菜单
locale/zh|en.json   插件元数据（标题 / 描述 / 详情页）
icon.svg            插件图标
docs/DETAIL.md      本文档
docs/*.jpg          文档截图
test/*.mjs          离线用例（mock ctx + 临时 HOME，不碰真实工作区）
.github/workflows/  发版流水线
```

### Host 实现要点

- 事件：`session/created`（open 模式建目录）、`turn/start`（首条消息建目录；记录在而目录被删时用同名重建）、`session/event` 的 `user/message`（first-message 模式）与 `session/title`（只刷新标题，永不移动目录）、`agent/created` / `agent/disposed`（注入与回收提示词）。
- 提示词：`agent.ctx.inject(['systemPrompt'], scope => scope.systemPrompt.section({ name: 'workspace:session-folder', order: config.promptOrder, text: () => … }))`，默认顺位 3050（工具说明之后、MCP 说明之前）。
- 建目录串行化：同一会话的创建/刷新经 `withFolderLock` 排队，避免标题事件与首条消息并发时建出两个目录。
- 状态：`state.json` 记录 `workspace / rel / title / createdAt / stamp / slug`；写入用临时文件 + `rename`，避免半截文件。
- README：`scaffoldReadme` 写入会话 ID 与本地时间；老文件在安装/启动时自动补齐。
- 打开目录：`explorer.exe` / `open` / `xdg-open`，忽略 explorer 的非零退出码。
- 版本：`PLUGIN_VERSION` 从 `package.json` 读取，通过 `/api/state` 的 `version` 返回给面板徽标，发版时只改一处。

### HTTP API

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/dsh-per-session-folder/api/state` | 配置、默认值、会话表、内置提示词、示例路径、存储位置、`version` / `build` |
| POST | `/dsh-per-session-folder/api/config` | 保存面板配置（写 `config.json`）并重载插件 |
| POST | `/dsh-per-session-folder/api/config/reset` | 删除 `config.json`，回到 `cordis.patch.yml` |
| POST | `/dsh-per-session-folder/api/session` | `{ sessionId, disabled? , forget? }` 停用 / 忘记单个会话 |
| POST | `/dsh-per-session-folder/api/reveal` | `{ sessionId }` 在文件管理器中打开；只打开已存在的目录 |

冷启动时 Web 服务可能晚于插件就绪：`registerApi` 先收集路由，再由 `ctx.inject(['webServer'], …)` 等服务可用后统一 `register`。

### Client 实现要点

- 设置入口：`ctx.slots.register({ name: 'settings.section', id: 'session-better-workspace', order: 30, label })` 与 `settings.section.icon`。
- 右键菜单：`ctx.contextMenus.register({ id: 'session.per-session-folder', target: 'session', order: 650, resolve })`，条目带 `afterContent: true` 与 `separatorBefore: true`，因此排在「归档会话」之后；图标注册在 `contextMenu.icon`，键 `session-folder.open`。缺少该能力的旧版 DSH 退回 `sidebar.workspaces.session.menu.item`。
- 样式只用 `--dsw-alias-*` 主题 token；组件全部自绘，不依赖 `dsh-client-ui-primitives`。

### 离线测试

```bash
node test/naming.mjs          # 命名冻结、目录/README、去重、不产生旧名目录
node test/reveal.mjs          # reveal 路由各种返回、只读不建
node test/late-webserver.mjs  # Web 服务晚于插件就绪时路由仍能挂上
node test/client-smoke.mjs    # 客户端注册、页签、表格、总开关
```

### 改动如何生效

桌面端把插件模块按文件 URL 缓存在进程里，禁用/启用插件或改设置都不会重新导入模块代码。

- 改了 `index.js` / `lib/impl.js`：**完全退出并重开 DSH**。
- 只改 `client.js`：刷新页面即可，但桌面端可能拦截 Ctrl+R，重开应用最稳妥。

### 发版流程

1. 改 `package.json` 的 `version`（如 `0.1.0`），提交。
2. 打同名 tag 并推送：`git tag v0.1.0 && git push origin v0.1.0`。
3. GitHub Actions（`.github/workflows/release.yml`）的 `release` job 校验 tag 与 `package.json` 一致、跑全部离线测试、生成
   - `dsh-per-session-folder-<version>.zip`：可直接给 DSH 安装的插件包；
   - `dsh-per-session-folder-<version>-source.zip`：源码包（`git archive`），
   然后自动创建 Release 并附上这两个文件，同时生成 Release Notes。
4. 同一个工作流的 `publish-npm` job 在 Release 成功后发布到 npm，这样「插件包名」安装方式才可用：
   - 优先走 **trusted publishing（OIDC）**：先在 npm 包设置里添加 GitHub Actions 可信发布者（仓库 + 工作流文件 `release.yml`），
     workflow 用 `id-token: write` 换取短时凭证，不需要任何 secret，并自动生成 provenance；
   - 仓库里若仍配置了 `NPM_TOKEN` secret，则退回 token 方式（npm 将于 2027 年 1 月取消"绕过 2FA 直接发布"的 token）；
   - 版本已存在、或可信发布者尚未配置时，这一步会失败/跳过，不影响 Release 产物本身。
5. **首次发布必须手动**：npm 不允许为尚不存在的包配置可信发布者。先在本地登录并发布一次
   （`npm login` → `npm publish --access public`），再到包设置里启用可信发布；之后每次打 tag 全自动。
6. Release 附件里的插件包，解压后按「安装 / 本地目录路径」的方式安装即可。


## 排查

- **设置页显示「读取失败: HTTP 404」**：插件已加载但 API 路由没挂上。先 `curl http://127.0.0.1:<端口>/dsh-per-session-folder/api/state` 确认；再看宿主日志里的 `webServer unavailable` / `route … registration failed`，通常是还没重启到新代码。
- **右键「打开会话文件夹」提示无法打开**：该会话没有可打开的文件夹（安装前创建且没发过消息、子代理会话、或目录被手动删除）。插件不会为打开而新建目录；记录丢失但目录还在时，会按名字末尾的 `-<会话号前8位>` 认领回来。
- **改了标题但文件夹没变**：设计如此（冻结命名），不是 bug。
- **设置改了没生效**：保存会重载插件；仍不生效就完全重开 DSH。
