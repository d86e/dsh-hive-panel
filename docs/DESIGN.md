# dsh-hive-panel — 设计说明（原生通道 + 执行层）

本文件固定第三方 DSH Web 插件（host 半 + client 半）的契约、挂载点、同源通道、执行层与女王激活。
所有结论以本机安装版 **DSH 0.2.2-rc.5** 的实际打包代码为准：
`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh`（下称 `$D`）。
读取 asar 用的命令是 `node /tmp/asarx.cjs '<asar 内路径>'`；本文件末尾列出与 `docs/RESEARCH.md`、
`docs/QUEEN-ACTIVATION.md` 的实测差异。

目标目录：`/path/to/dsh-hive-panel`。

## 1. 交付物

| 文件 | 作用 |
| --- | --- |
| `package.json` | `dsh.bundle.patch`、`dsh.client.platform: "web"`、`dsh.client.inject`、`exports["."]`、`exports["./client"]` |
| `cordis.patch.yml` | `- insert: [{ id: hive-panel, name: dsh-hive-panel, config: { writable: false } }]` |
| `lib/index.js` | Host 半：`/api/hive` Connection Fetch 路由、cwd 解析、`ctx.shell` 执行、动作白名单 |
| `lib/queen.js` | 女王模式：每 Session 内存开关、`hive:queen` system-prompt section、`/queen` 命令 |
| `lib/client.js` | 浏览器半：`window.__ModuleLoader__.load({ id, factory })`，注册 `conversation.view` 条目 |
| `src/client.template.js` | client bundle 模板（slot 注册、字典、locale、打开 worker 会话的 `openSession` 回调） |
| `scripts/build-client.mjs` | 把 `src/panel.js` 内联进 `lib/client.js`，并注入同源 URL |
| `scripts/verify.mjs` | 离线验证（Cordis 形状 shim，不启动 DSH） |
| `docs/DESIGN.md` | 本文件 |

**不再存在**：`ctx.webServer.register` 的 `/hive-panel/api` prefix 代理、`upstream`/7717 配置、
hop-by-hop 头处理、cookie 剥离、`node:http`/`node:https` 请求转发。

## 2. Client 插件的模块契约

### 2.1 入口与加载

浏览器半是手写的 CJS-in-factory 模块：

```js
window.__ModuleLoader__.load({
  id: 'dsh-hive-panel',            // 必须等于 package.json 的 name
  factory: (require) => {
    const React = require('react')
    return { name, apply, inject }  // 返回值就是模块 exports
  },
})
```

`dsh-client-modules` 读取该包 `dsh.client` 声明，把 `exports["./client"]` 指向的 bundle 挂到
`/plugins/<package>/client.js`，并把 boot graph 注入 `window.__DSH_BOOT__`。脚本执行时只注册 factory；
factory 第一次被 require 时物化一次。`id` 必须与包名一致，否则 duplicate factory / missed module table。

### 2.2 `require` 能拿到什么

平台 seed 表 + 已物化模块 + 已注册 factory 的 boot graph 行；其它一律抛
`require("x") missed the module table`。本插件只 `require('react')`，不需要 `dsh.client.external`。

### 2.3 `dsh.client.inject` 与 Cordis `inject` 的区别

| 字段 | 位置 | 含义 | 本包取值 |
| --- | --- | --- | --- |
| `dsh.client.inject` | `package.json` 的 `dsh.client` | **模块图顺序**：这些包的 browser bundle 必须先注册 factory；不是服务依赖 | `["@deepseek-ai/dsh-client-ui-conversation", "@deepseek-ai/dsh-client-locale"]` |
| `inject` | `lib/client.js` 导出的插件对象 | **Cordis 服务依赖**：服务就绪后才调用 `apply` | `["slots", "locale"]` |
| `dsh.client.platform` | `package.json` 的 `dsh.client` | 只允许 `"web"` | `"web"` |

## 3. 挂载点（结论：`conversation.view` list slot）

面板不再占右侧栏 tab，而是注册 Conversation 的一个 View 条目。原因：面板需要“当前 Session”的
cwd 语义，而 `conversation.view` 是 **Session 作用域**的 slot，其注册的 `inject` 回调会拿到
`sessionId`（与官方 `ui-trajectory` 的写法相同）；右侧栏 tab body 也可拿 `sessionId`，但本包已按
View 形态落地，见 `src/client.template.js`。

### 3.1 slot 声明与注册

`$D/dsh-client-ui-conversation/src/client/contract/slots.ts` 的 `SlotMap` 声明：

```ts
'conversation.view': { kind: 'list'; scope: 'session'; owner: ConvViewOwnerProps }
```

本插件（`src/client.template.js`）：

```js
ctx.slots.inject('conversation.view', () => ctx.slots.register({
  name: 'conversation.view',
  id: 'dsh-hive-panel',
  order: 20,
  locale: 'hive-panel',
  label: () => t('view.label'),
  inject: (sessionId) => ({
    hiveSessionId: typeof sessionId === 'string' ? sessionId : '',
    hiveTranslate: t,
    hiveLocaleSubscribe: listener => ctx.locale.subscribe(listener),
    // 仅当宿主暴露 ctx.uiWorkspace.openSession 时才有这一项（见 §7）。
    hiveOpenSession: childSessionId => { /* ... */ },
  }),
}, HivePanelMount))
```

`inject(sessionId)` 的写法与官方 `dsh-client-ui-trajectory/src/client/index.ts` 末段一致：

```ts
ctx.slots.inject('conversation.view', () => ctx.slots.register({
  /* ... */ inject: (sessionId: SessionId): TrajectoryViewInjected => { /* ... */ },
}, TrajectoryView))
```

`ctx.slots.inject(name, cb)` 等 slot 声明出现后执行 `cb`，返回可释放订阅；注册返回 disposer。
本插件把注册放在 `ctx.effect` 里，插件卸载/热重载时自动撤销。

### 3.2 tab body 与 Session id

`scripts/build-client.mjs` 生成的 `HivePanelMount` 从注入 props 取 Session id：

```js
var sessionId = typeof params.hiveSessionId === 'string' && params.hiveSessionId !== ''
  ? params.hiveSessionId
  : (typeof params.sessionId === 'string' ? params.sessionId : '')
var suffix = sessionId === '' ? '' : '&sessionId=' + encodeURIComponent(sessionId)

snapshotUrl: HIVE_API_PREFIX + '?op=snapshot' + suffix,
actionsUrl:  HIVE_API_PREFIX + '?op=action&name={name}' + suffix,
```

`src/panel.js` 的 `requestAction()` 支持 `{name}` 占位符（独立页面仍用旧的
`/api/actions/<name>` 形式，保持向后兼容）。**浏览器不传 cwd**；cwd 永远由 host 从 Session 状态推导。

`hiveOpenSession` 不在 `inject(sessionId)` 里无条件出现：只有 `ctx.get('uiWorkspace')`
的 `openSession` 是函数时才注入，`HivePanelMount` 再把它作为
`HIVE_PANEL.mount({ openSession })` 传给渲染器。独立页面没有这个选项，卡片详情里就没有
「打开智能体对话」按钮（见 §7）。

## 4. 通道（结论：Connection exact Fetch route）

### 4.1 服务与注册

Host 半 `inject = ['connection', 'sessions', 'workingDirectory', 'shell', 'agents', 'systemPrompt', 'commands']`，
在 `apply` 中注册一条精确 Fetch 路由：

```js
ctx.effect(() => ctx.connection.fetch.register({
  path: '/api/hive',
  methods: ['GET', 'POST'],
  requestBody: 'buffered',
  fetch,
}), 'hive-panel: /api/hive Connection Fetch route')
```

`register` 的真实签名（`$D/dsh-client-connection/src/rpc.ts:169-177`）：

```ts
interface HostConnectionFetch {
  register(route: ConnectionFetchRoute): () => Promise<void>
}
interface ConnectionFetchRoute {
  readonly path: string          // /api 之下的绝对路径
  readonly methods: readonly ('GET' | 'HEAD' | 'POST')[]   // rpc.ts:147
  readonly requestBody: 'buffered' | 'streaming'           // rpc.ts:150
  readonly fetch: (request: Request) => Promise<Response>
}
```

为什么不是 `ctx.webServer.register`：raw `node:http` 路由不经过 Connection 的浏览器 cookie/Origin 认证
（DSH 自己的设计文档已注明），要自己解析 URL/JSON/错误；而 exact Fetch route 挂在共享 `/api` 通道上，
先做认证与 Peer 校验，只有 owner Peer 能到达，且天然同源同端口、JSON 直返。
证据：`$D/dsh-client-connection/src/rpc.ts:153-177`、`dsh-client-connection/README.md`；
官方 `session-log-export` / `client-file-upload` / `api-session-controller` 均在使用该注册点。

### 4.2 线上接口

| 请求 | 响应 |
| --- | --- |
| `GET /api/hive?op=snapshot&sessionId=<id>` | 快照 JSON，字段固定 `{ at, repo, initialised, mode, board, boardError, tasks, stats, events, writable, queen, contract, roles }` |
| `GET /api/hive?op=actions&sessionId=<id>` | `{ writable, autoQueen, actions: string[], repo }` |
| `GET /api/status?sessionId=<id>` | `{ at, repo, initialised, writable, queen, contract, counts:{tasks:{total,byState,byRole,warming},events:{total,kinds}}, supervisor:{available,queens,waiting,repos}, binSource:{hive:'config'|'path'|'npx',…}, cached }`（轻量首屏；首请求 tasks 可 warming） |
| `GET /api/tasks?sessionId=<id>&state=&cursor=&limit=` | `{ items, total, cursor, hasMore, state, search }`，items 不含 `lastRun` |
| `GET /api/events?sessionId=<id>&cursor=&kind=&limit=` | `{ items, total, cursor, nextCursor, hasMore, kind }`，增量读取；非法/空 cursor 回最新页、越界回空页，始终 JSON |
| `POST /api/action`（`{op, ids?, before?}`） | `{ at, repo, op, ok, total, okCount, failedCount, results:[{id,ok,error?,removed?}], backup?, eventWritten }`；逐条执行、部分失败不中断 |
| `POST /api/hive?op=action&name=<name>&sessionId=<id>`（JSON body） | 动作结果 `{ ok, code, stdout, stderr }` |
| 未知 `op` | `400 { ok:false, error:{ code:'hive/unknown-op', message } }` |

- `sessionId` 缺失/无法解析（活会话也没有 `sessionPersistence` 记录）返回 400。
- **默认 legacy 传输**：DSH 渲染器所有读写默认走 `/api/hive?op=...`（GET snapshot/status/
  tasks/task/events/actions，POST action/batch），op handler 复用 split handler，分页/after/
  kind/limit 与批量 body/results 完全一致。直连 `/api/status`/`/api/tasks`/`/api/events`/
  `/api/action` 仅作可选优化（embedder 传 `directEventsUrl`/`directBatchUrl`），直连失败静默重试
  legacy，不显示降级提示。旧挂载用 `&` 拼 query-less 路由产生 `/api/status&sessionId=...`
  纯文本 404，现已统一 `?op=...&sessionId=`。宿主仍保留一次性路由注册诊断（失败/重复路径不阻断
  后续路由）。

- **请求健壮性**：畸形 percent-encoding / 非法 URL 在每条 host 路由返回 `400 JSON`
  `hive/invalid-request`（不抛出、不 500 崩）；action/batch/status 的 bridge 异常折成
  JSON（action 走动作信封，其余 `hive/internal` 500）。

- **批量写动作**：`POST /api/action` 仅 writable 挂载；`tasks-rm` 逐 id 跑 `hive tasks rm <id>`；
  `events-delete` 按 `ts+kind+actor+task` 键删除，先复制 `.hive/events.jsonl.bak` 再写临时文件 rename
  原子替换；`events-prune` 调 `hive-consensus events prune --before <ISO>`。每个 id 独立 ok/error，
  部分失败不中断其余；每次批量追加一条 `panel_batch` 审计事件；跨仓参数 400 `hive/foreign-repo`，
  只读挂载 403 `hive/read-only`。`tasks-move` 不实现。
- **可执行文件解析**：apply 时探测并缓存一次 `binSource`：`config.bins`（本机显式覆盖）→
  Hive 环境变量（`HIVE_BIN`/`HIVE_TASKS_BIN`/`HIVE_RUN_BIN`/`MOC_BIN`/`HIVE_CONSENSUS_BIN`）→
  **面板自身依赖的 bin**（`node_modules/.bin` 与依赖包内 bin 路径；package.json 已声明
  `@d86e/hive`/`hive-tasks`/`hive-runner`/`hive-consensus`/`merge-on-commit`，npm 安装即自带 CLI）
  → 用户 PATH → `npx -y -p`。产品默认不含任何绝对路径（`/Users/...` 只来自本机 profile 配置）；
  `consensus` 是正式 bin（events-prune 使用）；探测确定缺失时直接走 npx；`/api/status` 的
  `binSource` 标出 `config|path|npx`。
- **持久化 `/queen off`**：退出写 `<repo>/.hive/queen-off`（`{at,reason}`）；启动与每次自动激活
  （prompt/snapshot/init）检查该标记，存在则不注入、不注册 supervisor、不投递；只有显式
  `/queen on` 或面板 `queen-on` 才清除（init 不会清除；`/queen on` 同时重新注册 supervisor）。
- **`/queen off` 退出语义**：除停注入外，还调 supervisor `clearQueenSession(repo)`（及其别名，
  有 `stopDelivery` 时一并调用）停止 checkpoint/异常投递；宿主 Agent 有 `cancel/abort/interrupt`
  时中断当前回合；向会话投递「女王已退出，停止当前工作」；结果写入动作 `stdout` 与快照
  `queen.exit`（supervisorCleared/interrupted/messageDelivered/notices），面板据此提示；不支持时明确告知。
- **面板唯一 supervisor 切换按钮**：渲染器只渲染一个 toggle（运行中显示「暂停」，已暂停显示「恢复」），点击分别调 `/api/hive-runner?op=pause|resume`（body `{repo}`），失败 toast 显示原因；宿主不输出任何按钮/动作定义（快照/status 无 buttons/actions 字段）。

- **token 治理**：女王完整角色（含 workspace body）每次激活只注入一次，后续组装用
  `formatQueenSummary()`（`QUEEN_SUMMARY_MAX_CHARS=8192`，仅当比完整文本更短才采用）；
  角色若本身很短仍注入完整文本；`/queen on` 重新触发一次完整注入。不暴露注入统计字段。
- **首屏性能**：`/api/status` 只返回计数 + host 内存 supervisor 摘要（<200ms）；首请求不等待任何 CLI
  （marker 同步判 initialised，`counts.tasks` 返回 `total:null,warming:true`，后台 macrotask 预热；
  契约刷新同样延迟到 macrotask，绝不阻塞 status/snapshot）；`/api/tasks`、
  `/api/events` 分开分页。三条轻路由共享 2s host 内存缓存（同参数命中不跑 CLI），
  `/api/status` 与 `/api/tasks` 复用同一次 `hive-tasks list --json`，refs 也按窗口只探一次；
  snapshot 内 board/stats/mode/roles/tasks 走 `Promise.all` 并发，整个快照缓存 2s（key 含 queen
  状态，避免显式 queen-off 后读到旧 queen）。
- **解析读缓存**：`/api/status` 与 snapshot 的解析结果按仓库 + `writable`（只读/读写）隔离缓存；
  signature = `refs/hive/v1/tasks` SHA（直接读 `.git`，兼容 loose/packed）+ `.hive/events.jsonl`
  size/mtime。signature 不变时直接复用已解析的 task rows/events/board/stats/roles，不跑 CLI、不重新
  反序列化；SHA 或 events stat 变化会立即清缓存与 2s TTL；不同仓库、只读与读写互不串用。

- **事件增量**：`.hive/events.jsonl` 首次解析后按字节 offset 缓存，后续只解析追加字节；
  半行在下次追加时重试，不丢事件。
- **列表不含 lastRun**：snapshot/tasks 列表都剥离 `lastRun`，抽屉用 `GET /api/hive?op=task&id=`
  单独取详情（`attachLastRuns` 只在 detail 路径执行）。
- **契约版本字段**：快照 `contract` = `{ version, repoVersion, status, error }`，记录插件内置
  `CONTRACT_VERSION` 与 `<cwd>/.hive/contract.json` 的差异；女王激活时若 marker 缺失/低于当前版本，
  对已初始化仓库执行一次 `hive init --force`（`ctx.shell` + 配置 `bins.hive`，固定 argv），成功写
  `{ version, updatedAt }`；失败只记日志并保留 `status:'failed'`+`error`，不阻塞、不弹 UI。
- **仓库绑定（逐层隔离）**：任何请求只认 `sessionId` → 该会话 cwd；`repo`/`repoPath`/`cwd`
  查询或 body 参数只有解析后等于该 cwd 才接受（客户端可回显 snapshot 的 `repo`），其他值
  （含 `..` 逃逸）在 spawn 前返回 `hive/foreign-repo`：snapshot/actions 是 error JSON，动作进入
  `stderr`（面板 toast 显示被拒原因）。
- **UI 显示跨仓拒绝**：面板读 `/api/hive-runner?op=status` 的 `crossRepoBlocked` /
  `lastCrossRepoBlocked { tool, repo, cwd, at }`；出现新拒绝时弹 toast（含工具、请求仓库、
  允许的 cwd），并写进 supervisor 条目的 tooltip，而不只是后端 tool result 里报错。
- 方法不匹配返回 405；JSON body 非法返回 400，动作请求仍保持 `{ ok, code, stdout, stderr }` 形状。
- 快照里的 `writable` 来自插件配置（默认 `false`），与 `hive-panel` 的只读语义一致。
- 快照里的 `queen` 是 host 内存状态：`{ active: boolean, source: 'auto'|'manual'|null, repo }`；
  每次 `op=snapshot` 在返回前按 §6 做一次自动激活检查。
- 动作失败时 `code` 为 `2`，`stderr` 以稳定前缀 `hive/<code>: ` 开头（如
  `hive/session-unknown: …`、`hive/unknown-action: …`）；CLI 非 0 退出则沿用退出码。
- 快照里的 `roles` 是设置页角色视图的数据源：
  `{ list: [{ name, adapter, model, prompt, promptExists, limit }], limits, error }`。
  `list` 来自固定命令 `hive roles list --json`（只列已初始化仓库），`limits` 来自
  `<cwd>/.hive/limits.json`（0..999 的 `role -> n`），`limit` 为空表示该文件没有条目；
  **effective** 限额（config 兜底、运行时队列）由 hive-runner 的 `/api/hive-runner?op=status` 提供。
  `roles-add` 成功后下一次轮询即可看到新角色，无需额外刷新接口。
- 快照里的 `initialised` **不再只认 `refs/hive/v1`**：`hive init` 只写 `.hive/` 文件与 git hooks，
  第一次 board/mode/task 写入才会出现 ref。因此 `initialised` = ref 非空 **或**
  `<cwd>/.hive/roles.yaml` 存在 **或** `<cwd>/.hive/config.json` 存在（`isHiveInitialised()`）。
  修这个 bug 前，刚 init 的仓库会一直停在“初始化”卡片，重启面板也一样。
  `init` 动作成功后下一次 snapshot 即为 `initialised: true`（marker 已落盘）；前端在动作成功时
  还会先用 `{ ...lastSnapshot, initialised: true }` 立即切到看板态，再 `forceRefresh()` 与宿主对账，
  不依赖 3 s 轮询。自动女王/init 后激活用同一判定。
- 事件历史从 `<cwd>/.hive/events.jsonl` 读最近 80 条，倒序返回（沿用原 `hive-panel/src/data.js` 的语义）。

### 4.3 认证边界

exact Fetch route 只接受 owner Peer（`$D/dsh-client-connection/src/rpc-host.ts:215-223`：非 owner
返回 403），`/api` 的认证/信任围栏在 `:123-146`；浏览器默认带 DSH 会话 cookie。host 不再接收浏览器
传入的 cwd、命令或 env。若把 DSH Web 暴露到不可信网络，仍需在 DSH 层面做认证/反向代理——这不是本插件的职责。

## 5. 执行层（结论：`ctx.shell`，禁止 execFile）

### 5.1 cwd 解析

| 会话状态 | API | 语义 |
| --- | --- | --- |
| 活会话 `ctx.sessions.get(id)` 有值 | `ctx.workingDirectory.get(session)` | 有效 cwd（同步，含 `cd` 后的投影值） |
| 冷会话 | `ctx.get('sessionPersistence').stat(id).header.cwd` | 创建时项目，可能落后于 `cd`（首版接受该退化） |
| 都没有 | —— | 400 `hive/session-unknown` |

`sessionPersistence` / `sandboxPolicy` 用 `ctx.get(...)` 读取（可选依赖），不写进 `inject`，
这样没有这两个服务的组合也能加载插件。

### 5.2 执行

```js
const request = {
  command,                          // 固定字符串（命令白名单构造，见 §5.3）
  workdir: cwd,                     // 只来自 §5.1
  timeoutMs: 30_000,                // 动作 30 min
  stdoutMaxBytes: 4 * 1024 * 1024,  // 受信 in-process 调用方解析完整 JSON
  signal: request.signal,           // 浏览器断开时取消
}
request.sandboxPolicy = ctx.sandboxPolicy.resolve({ session })
const spec = ctx.shell.resolve(request)
const result = await (await ctx.shell.execute(spec)).result()
```

`ShellExecRequest` 的实际字段在 `$D/dsh-shell/src/types.ts:61-107`，`ShellExecSpec` 在 `:111-137`，
`ShellRunResult` 在 `:140+`。`ctx.shell` 不存在时 `apply` 直接抛错（no `execFile` fallback）：
child_process 会绕过 Session sandbox mode、凭证擦除、超时/输出上限，正是不能默认走它的原因。

### 5.3 命令白名单

| 用途 | 固定命令 |
| --- | --- |
| 快照 | `hive board --json`、`hive-tasks list --json`、`hive-tasks stats --json`、`hive roles list --json` |
| 快照探针 | `git for-each-ref --format=%(refname) refs/hive/v1`、`git cat-file -p refs/hive/v1/mode` |
| 动作 | `init add plan claim done fail retry renew mode learn recall verdict run commit doctor gc roles-add roles-remove remove watch-add watch-rm watch-list` |
| gc | `hive gc --archive --before <now-beforeDays*86400s ISO> --keep-events-mb 4`；解析成功输出的 `archivedTasks`/`archivedEventsBytes`/`keptTasks`，claimed 等失败保留 CLI 可读错误 |
| watch | `hive watch add --name N --repo R --ref REF --paths a,b [--create-tasks]`、`hive watch rm --name N`、`hive watch list --json`；list 的 JSON `watches` 透出，失败保留可读错误 |

`hive board --json` 失败（未执行、超时、非零退出、非法 JSON）时 `board` 保持 `[]`，
`boardError` 携带退出状态和 stderr 等诊断；这样空看板与“读失败”不再混淆。

动作表沿用 `hive-panel/src/actions.js` 的 argv 构造；每个字段先校验（id/agent/ttl/sha/mode/整数范围/
字符串长度/NUL），再作为独立 argv token 用单引号严格转义：

```js
quote(value) = "'" + String(value).replaceAll("'", "'\\''") + "'"
command = [bin, ...argv].map(quote).join(' ')
```

因此 `id: "x; rm -rf /"` 在校验阶段就被 400 拒绝；合法值也只会成为 `bash -c` 的一个参数 token，
不会变成 shell 语法。`bins`（hive/hive-tasks/hive-run/moc）只能来自受信 host 配置，必须是单个可执行
token（PATH 名或绝对路径）。

`roles-add` 是角色写动作：body `{ name, adapter?, model?, description? }` 映射为
`hive roles add <name> [--adapter dsh|claude|codex] [--model M] [--description TEXT]`；`name` 必须匹配
`^[a-z][a-z0-9-]{1,31}$`，`adapter` 只允许 `dsh|claude|codex`，`model` 只允许
`[A-Za-z0-9._:-]{1,64}`，`description` 是可选自由文本（≤2000 字符；`""`/`null`/省略都等价于
不传，因此不会生成空的 `--description` token；CLI 会把它写进 `.hive/roles/<name>.md` 的
`## Contract` 段）。绝不发送 `--force`：已存在的角色由 CLI 以退出码 2 + stderr 返回，
动作信封原样带回（`ok:false, code:2, stderr:"hive roles: role \"name\" already exists; …"`）。

`roles-remove` 是与之配对的删除动作：body `{ name }`（同样 `^[a-z][a-z0-9-]{1,31}$`）映射为
`hive roles rm <name>`，cwd 同为会话仓库，**不发** `--force`/`--keep-file`；成功返回 CLI 的
`removed role … / kept .hive/roles/<name>.md` stdout，角色不存在时 CLI 退出 2 + stderr
（`role "<name>" not found …`）原样进动作信封。host 不预检在飞任务/限额：`hive roles rm` 本身
不检查卡片，登记表删除后卡片仍保留 `role` 字段，`.hive/limits.json` 里的旧 key 不会被本动作清理；
新角色列表在下一次 snapshot `roles.list` 轮询中消失。该动作需要 `writable: true`。

### 5.4 权限与审计（明确取舍）

- 有：Session sandbox policy（read-only 会话里的写命令会被沙箱拒绝，`result.sandbox.denied` 可在结果里
  观察到）、`ctx.subprocess` 的凭证擦除、超时/取消、输出上限。
- 没有：approval。面板请求通常不在 open turn 内，`ctx.approval.request()` 会直接抛
  （`$D/dsh-user-approval/src/index.ts:242-249`）。因此安全边界 = **Session sandbox mode + host 侧
  命令白名单**，不是审批。
- 没有 tool 审计：面板触发的执行不经过 `ctx.tools`，不会写会话日志。需要审计时要额外做 host 日志，
  或把它建模成 turn 内的 tool 调用。

### 5.5 冻结动作的写开关

`config.writable` 默认 `false`：`op=action` 返回 403
`{ ok:false, code:2, stdout:'', stderr:'read-only: hive-panel writable=false' }`，且不 spawn 任何进程。
`queen-on` / `queen-off` 是 host 内存操作，只读模式也允许；未知动作名在只读判断之前先返回
`hive/unknown-action`。

## 6. 女王激活（`lib/queen.js`）

激活（prompt/snapshot/init/queen-on）同时由 plugin contract refresher 检查仓库契约版本：仅已初始化
仓库参与，`.hive/contract.json` 缺失/损坏/低于内置 `CONTRACT_VERSION` 时执行一次 `hive init --force`
（每仓库每宿主进程一次）；成功写 marker，失败只记日志 + 快照 `contract.status="failed"`，不阻塞、无 UI。

- **与面板解耦的自动注入（默认）**：`hive:queen` system-prompt section 每次
  `ctx.systemPrompt.assemble()` 都会带着该会话的 `agent` 求值。若会话未激活、未被
  `/queen off` 抑制、`autoQueen !== false`，且其 cwd 存在 `.hive/roles/queen.md`，
  就在**首次组装时**自动 mark（source auto）、注入角色文本 + `QUEEN_INVARIANTS`，并调用
  `registerQueenSession(sessionId)` 向 `ctx.get('hiveSupervisor')` 幂等登记。这条路径不需要
  打开面板，所以 DSH 重启后面板没开、或用户直接对 chat 说目标时，会话仍是女王而不是普通
  coding agent；只看**当前会话的 cwd**，不同仓库互不影响。同一钩子还会把该会话 cwd
  通过 `hiveSupervisor.addRepo(cwd)` 登记给 supervisor（仅当 cwd 有
  `.hive/roles/queen.md`；`addRepo` 按规范化路径幂等去重），否则 supervisor 只对
  `config.repos` 里的仓库派发、从面板 init/queen-on 打开的新仓库永远不会被跑。登记是
  **单向**的：`/queen off`、agent dispose、插件卸载、进程重启都不会 `removeRepo`；
  supervisor 的 `status().repos`（面板 supervisor 条的数据源）随即可见该仓库。
  旧版 supervisor 没有 `addRepo` 时跳过仓库登记并记一条日志，仍登记 queen Session。
  **worker 会话跳过注入**：优先调用 supervisor 新接口 `isWorkerSession(sessionId)`；
  拿不到（或返回非 true）时兜底看 `session.header.parentSession === queenSessionId`，再看
  `origin === 'subagent'` / `delegationDepth > 0`。worker 与父会话共享仓库 cwd，若被注入
  「不能写代码」约束或登记成 queen，就会被 runner 的 queen mutation guard 拦掉 write/edit/bash；
  因此 worker 既不注入、也不登记（注册的 queen id 与 repo 均不变），只登记真正的顶层会话。
  subagent 会话
  （`session.header.origin === 'subagent'` 或 `delegationDepth > 0`）被排除：卡 worker 与父会话
  共享仓库 cwd，若自动注入会污染 worker 并把 supervisor 的 queen 登记顶掉。
- **面板触发的自动标记**：`op=snapshot` 返回前已经跑过 `refs/hive/v1` 探针；若仓库已初始化、
  `config.autoQueen !== false` 且该 Session 没有被显式关闭，则调用
  `queen.autoMark({ sessionId, cwd })`。`autoMark` 幂等：已激活的 Session 不重读/重写角色文件，
  被显式关闭的 Session 直接跳过。这样在 CLI 里已经 `hive init` 过的仓库（如 queen-sandbox）
  一打开面板快照就会进入女王模式。
- **手动触发**：`POST /api/hive?op=action&name=queen-on&sessionId=<id>`（body 可省略）或
  `/queen on` 命令；重新读取角色文件、`source` 记为 `manual`，并解除显式关闭。
  `init` 动作成功后同样走手动激活。
- **显式退出**：`/queen off` 命令（只影响调用它的会话）、`op=action&name=queen-off`；
  退出是幂等的，并把 SessionId 记入 `suppressed`，后续 snapshot 的自动检查不会把它重新打开。
  `queen-on` / `/queen on` 才解除。`agent/disposed` 清理两者；进程重启全部丢失（fail-safe）。
- **快照字段**：每个 200 快照都带 `queen: { active, source: 'auto'|'manual'|null, repo }`。
- **配置**：插件 entry config 的 `autoQueen`（默认 `true`）；设为 `false` 后 snapshot 不自动激活，
  只能手动 `init` / `queen-on` / `/queen on`。
- **注入**：`ctx.systemPrompt.section({ name: 'hive:queen', order: 520, text: ({ agent }) => ... })`。
  section 在每次 `ctx.systemPrompt.assemble()` 时求值（`$D/dsh-system-prompt/src/index.ts:485,621`），
  只有 `agent.session.id` 命中的 Session 返回文本；其他会话返回空串。下一个 model step 即生效，
  不进会话历史、不会被 compaction 摘要。
- **角色文本**：读 `<cwd>/.hive/roles/queen.md`（低信任、工作区可控）。注入文本以
  “`[hive:queen] role loaded from <绝对路径> … untrusted`” 开头，随后是无条件注入的
  **插件自有 trusted invariants**（禁止 subagent/直接执行实现；目标只转成 Hive 任务；讨论只在
  人类明确要执行时建任务）——旧版 `hive init` 写出的工作区角色文件无法覆盖它，因此生产红线不依赖
  仓库是否重新 init。invariants 另含**工具边界**（中英各一句）：禁止 `write`/`edit`/`apply_patch`/
  `bash`/`cua` 等修改文件或执行命令的工具，任务与状态只用 `hive_*` 工具，`claim`/`done`/`fail` 是
  worker 动作女王不得调用，实现交给 supervisor；**仓库范围**（只处理自己仓库的摘要/任务/异常/worker 会话，
  其他仓库一律忽略）与 **PTC 工具调用方式**（Hive 工具可能不直接暴露，在 `run_code` 里用
  `await tools.hive_*` 调用，例如 `await tools.hive_tasks({ action: "list" })`；看不到直接工具≠工具不存在），
  中英各一句；**任务命名**（标题只写结果本身、≤40 字符、不带仓库/阶段前缀与编号——编号由 id 承载，
  反例 `ai/A5：…`）中英各一句；这样老仓库不重跑 init 也能拿到该边界。每次注入还会在 invariants 后追加**动态仓库范围行**
  `formatRepoScope(cwd)`，写明“你只能操作根目录为 "<绝对 cwd>" 的这一个仓库”，不同仓库会话拿到不同文本。
  总长 **≤ 32768 字符**；超长截断并标注
  `[truncated]`。文件缺失时用内置兜底角色，并标注 `missing; built-in fallback`；兜底与退出提示
  都写明协调者契约（细粒度卡、每卡必须有验收命令、排序/监督/审查/汇报，永不写码）。
- **不污染会话日志**：不 append 自定义 session 事件（第三方未知事件会让 resume 拒绝解释日志），
  状态只存在 host 内存 `Map<SessionId, { text, source }>` + `Set<SessionId>`。

证据：`dsh-system-prompt/src/index.ts:42,53,485,621`、`dsh-agent/src/runtime-types.ts:19-21`
（`AssembleContext.agent` 由 dsh-agent 模块合并进来）、`dsh-agent/src/index.ts:580`（`ctx.agents.get`）、
`dsh-commands/src/index.ts:285`（`commands.register` 返回 disposer）、
`dsh-agent/src/runtime-types.ts:300`（`agent/disposed` 载荷 `{ agent }`）。

## 7. 打开 worker 的子智能体会话（结论：客户端导航 API，无 URL）

卡片详情里「最近一次执行」的「打开智能体对话 / Open agent chat」等价于点击顶部
“子智能体”下拉里的某一项：**只能在客户端插件里调用
`ctx.uiWorkspace.openSession(target)`**。DSH Web 没有 `/session/<id>` 路由；会话导航
没有 URL 参与（选择只存在 `dsh.sessions.current` persist store 里），`history.pushState` 不可行。

### 7.1 顶部列表属于哪个包

顶部列表是 Conversation header actions band 里的 `SubagentCatalogAction` /
`SubagentHeaderLineage`，来自 **`@deepseek-ai/dsh-client-ui-subagent`**；
`dsh-client-ui-agent-team` 是共享任务板（TeamBoard），不是子智能体列表。

点击一行（`$D/dsh-client-ui-subagent/src/client/SubagentHeaderLineage.tsx:324-332`）：

```ts
openChild({ parentSessionId, childSessionId: entry.id, mode: entry.mode }) // SubagentAddress
```

在 `$D/dsh-client-ui-subagent/src/client/index.ts:60-66` 落到：

```ts
ctx.uiWorkspace.openSession(address /* SubagentAddress */)
```

### 7.2 确切 API 与参数（0.2.2-rc.5 asar）

| 项 | 结论 | 证据（asar 内路径） |
| --- | --- | --- |
| 服务 | `ctx.uiWorkspace`（`UiWorkspaceService`，`Service(ctx, 'uiWorkspace')`） | `dsh-client-ui-workspace/src/client/navigation.ts:166,195` |
| 方法 | `openSession(target: SessionTarget): void` | `…/navigation.ts:45,293` |
| 参数 | `SessionTarget = SessionId \| SubagentAddress`；`SubagentAddress = { parentSessionId, childSessionId, mode: 'one-shot' \| 'continuable' \| 'unknown' }` | `dsh-api-session-controller/src/client/contract/sessions.ts:22`、`dsh-subagent/src/control-types.ts:62-71` |
| 语义 | `replaceMain(target, lifetime.signal, 'reveal')` → `ctx.sessions.retain(target, { source: 'mainView' })`，把选择写进 `dsh.sessions.current`（persist store）并 `ctx.layout.selectPanel(null)`；纯内存选中，不改 URL | `…/navigation.ts:293-295,523-553` |
| 裸 id 何时可用 | `resolveTarget` 接受裸 `SessionId`：`ctx.sessions.has(id)` 或宿主 `session.list` 里有该行、或能由 `subagentAddress(id)` 推导；否则同步抛 `sessions.retain: unknown session <id>` | `dsh-api-session-controller/src/client/sessions/manager.ts:140-152` |
| 子会话地址 | `ctx.sessions.subagentAddress(id)`：依次取已 retained 地址、父 Session 的 `subagentCatalog` 行、`origin: 'subagent'` 的列表行（mode 记为 `unknown`）；返回它在面包屑里显示 parent/mode | `…/manager.ts:160-181`、`…/sessions/service.ts:356-358` |
| 其它入口 | `dsh-client-ui-workspace` 的 `WorkspaceBrowserInjected['open']` 只是再导出一遍 `uiWorkspace.openSession`，不是另一条 API | `…/src/client/index.ts:190-192,303,341` |
| URL | 会话导航没有 URL 路由，不存在 `/session/<id>`。全 asar 逐文件扫描 `pushState`/`replaceState`：`dsh-client-ui-*` 里只有文档预览的 excel/pdf vendor 产物命中，另有 `dsh-experimental-inspector` 的 DevTools vendor chunk，均与会话导航无关 | 扫描 18783 个文本文件（约 190 MB） |

### 7.3 本插件的落地方式

1. client 半在 `apply` 里实现 `openSession(sessionId)`（`src/client.template.js`）：用
   `ctx.get('uiWorkspace')` 懒解析可选服务；再用 `ctx.get('sessions')?.subagentAddress(id)`
   优先取 catalog 地址（与点列表项完全一致），拿不到就传裸 id 让 client 自己解析。
   用 `ctx.get` 读可选依赖、不写进 `inject`，所以没有 Workspace 导航的 profile 仍能加载插件。
2. 只有 `uiWorkspace.openSession` 可用时才把 `hiveOpenSession` 放进
   `conversation.view` 的 `inject(sessionId)` props；`scripts/build-client.mjs` 把它作为
   `HIVE_PANEL.mount({ openSession })` 传给渲染器。
3. 渲染器（独立页面与 DSH 共用的 `src/panel.js`）只在 `lastRun.sessionId` 非空**且**
   `openSession` 是函数时渲染按钮；缺任一半都不渲染（不置灰占位）。点击只调用宿主回调，
   浏览器从不自己拼路由或 URL。
4. snapshot 的 `lastRun` 由 `lib/index.js` 原样透传 runner 0.6.4 写入的
   `sessionId`/`agentName`（有则带、无则省略，legacy 记录形状不变）；不新增 HTTP 路由。

### 7.4 不重启进程的验证边界

客户端导航是浏览器内行为：`scripts/verify.mjs` 用 Cordis 形状 shim 断言
`inject(sessionId).hiveOpenSession` 存在时把 catalog 地址转发给 `uiWorkspace.openSession`、
无 `uiWorkspace` 时该 prop 不出现、client bundle 把 `openSession` 传进 mount；真正的
“切到 worker 会话”仍需在浏览器里点一次确认。

## 8. 0.2.2-rc.5 实测差异（文档 vs asar 实际代码）

研读 `docs/RESEARCH.md` 与 `docs/QUEEN-ACTIVATION.md` 时核对 asar，记录差异如下（以实际代码为准）：

| 文档说法 | 实际 asar | 影响/处理 |
| --- | --- | --- |
| `HostConnectionFetch.register` 在 `rpc.ts:169-177` | 接口在 `:169`，`register` 在 `:175`；`ConnectionFetchRoute` 在 `:153` | 语义一致，仅行号偏移 |
| 未强调 methods 受限 | `ConnectionFetchMethod = 'GET' \| 'HEAD' \| 'POST'`（`rpc.ts:147`） | 本插件只用 GET/POST |
| 未强调 disposer 异步 | `register(): () => Promise<void>`（`rpc.ts:175`） | 包在 `ctx.effect` 里，卸载时调用即生效（不 await 也无害） |
| `ShellExecRequest` 字段示例 | 实际 `types.ts:61-107`：`stdoutMaxBytes?: number`(:75)、`sandboxPolicy?`(:103)；`ShellExecSpec` `:111`，`ShellRunResult` `:140` | 用法与文档一致 |
| “`AssembleContext` 在 system-prompt:53-74” | `AssembleContext` 在 `:42`，`PromptSection` 在 `:53`；**`agent` 字段不在 system-prompt**，由 `dsh-agent/src/runtime-types.ts:19-21` 模块合并 | 运行时 section text 仍收到 `agent`；类型面需 import dsh-agent 类型 |
| `ctx.systemPrompt.section` 行号 `:485-495` | 实际 `:485` 起；`assemble()` 在 `:621` | 一致 |
| `commands.register` 未给行号 | `dsh-commands/src/index.ts:285`，返回同步 disposer | 已在 queen 中显式 dispose |
| 女王端点样例是独立路由 `/api/hive-panel/queen` | 本实现折叠进单一路由 `/api/hive?op=action&name=init\|queen-on\|queen-off` | 少一条路由；语义不变 |
| 女王角色上限 24 KiB | 本实现提高到 **32768 字符**（32 KiB，含来源标注/退出提示） | 契约增长后不再截断 |
| “用 `resolveCore` 解析 hive 二进制” | host 侧无自动解析；本实现用受信配置 `bins` 或 PATH（`hive`/`hive-tasks`/`hive-run`/`moc`） | 找不到命令时返回干净的非 0 退出码与 stderr，不假装成功 |
| 组合位置行号 | `dsh-base/cordis.patch.yml`：agent `:82`、commands `:321`、system-prompt `:528`、subprocess `:234`、sandbox `:240`、sandbox-policy `:243`、bash-sandbox `:249`、shell-env `:278`；`dsh-web-app/cordis.patch.yml`：connection `:238`、tool-bash disabled `:517` | 文档行号一致；`ctx.shell` 在 host 平面，第三方 bundle patch 可直接 inject |

## 9. 安装与重启

`~/.dsh/profiles/web/package.json`：

```diff
   "dependencies": {
+    "dsh-hive-panel": "link:/path/to/dsh-hive-panel",
   },
   "dsh": { "profile": { "bundles": [
+    "dsh-hive-panel"
   ] } }
```

`pnpm install`（profile 目录，`nodeLinker: hoisted`）。手工改 profile 后需要重启 `dsh web`；
通过内置 Plugins 页面 / `plugin_manager` 安装时通常由 live profile recompose，无需重启。
只改 `lib/client.js` 的 UI 代码时，有 client HMR watcher 可不重启 Host。

## 10. 验证（已跑通）

```bash
cd /path/to/dsh-hive-panel
npm run check
# ok - node --check lib/index.js
# ok - node --check lib/queen.js
# ok - node --check lib/client.js
# ...
# 70 checks passed
```

覆盖：语法、package/bundle 声明、无代理残留、client bundle 的 `/api/hive` URL 与 Session 注入、
client 的 `openSession` 回调注入（有/无 `uiWorkspace` 两种宿主）、snapshot `lastRun` 的
`sessionId`/`agentName` 透传与 legacy 记录形状、
Connection Fetch 路由注册、快照走 `ctx.shell` 且 cwd/policy 正确、冷会话 cwd、未知 op/会话 400、
只读语义、动作参数校验与 argv 转义、失败信封、无 `ctx.shell` 拒绝挂载、女王激活/隔离/退出/截断，
以及 snapshot 自动激活、显式关闭后的抑制、`queen-off` 幂等、`autoQueen=false` 与手动 `queen-on`、
`roles` 快照（角色列表 + 持久限额）、`roles-add`（含 description）的参数校验/argv/仓库 cwd、
重复角色的 CLI stderr 透传、`roles-remove` 的 argv/非法名/只读 403/CLI 失败透传，以及 `remove` 的卡片 id 校验；
另有 `initialised` 只靠 `.hive/roles.yaml`/`.hive/config.json` 即为 true、init 动作后立即 true、
两者与 ref 都无才为 false，以及 client bundle 的 init 成功即时切面检查；prompt 首次组装自动注入
（含 `QUEEN_INVARIANTS`、supervisor 幂等登记、跨仓库隔离）、`/queen off` 后不注入、
`autoQueen=false` 不注入、未初始化仓库不注入；prompt/init/queen-on 路径对
`hiveSupervisor.addRepo` 的登记（幂等去重、只登记有 queen.md 的仓库、退出与卸载不删除）；
invariants 的工具边界与范围/工具调用断言（write/edit/apply_patch/bash/cua/claim、hive_*、
own repository/其他仓库、run_code + await tools.hive_*、32768 上限与 40k 截断）；
worker 会话跳过注入/登记（supervisor `isWorkerSession` 优先与 `parentSession===queen` 兜底），
配套集成验证真实 runner 的 queen guard 放行 worker 的 write、仍拦截 queen 的 write；
跨仓库隔离（两个会话各自注入/查询自己的仓库根、互不泄漏）、`repo`/`repoPath`/`cwd` 跨仓参数
被拒（snapshot/actions 的 error JSON、动作的 stderr 原因、拒绝前零 spawn）、面板把 runner
`crossRepoBlocked`/`lastCrossRepoBlocked` 渲染成 toast/tooltip 理由；插件契约自动刷新（旧/损坏 marker 触发一次 `hive init --force` 并写 marker、同版本不触发、未初始化不触发、失败只留 status 字段且不阻塞、marker 容错）、`/queen off` 退出副作用（supervisor clearQueenSession、Agent 中断、停止消息投递、不支持时明确报告、快照 queen.exit）、持久化 `/queen off`（.hive/queen-off 标记跨重启抑制注入/注册/投递，仅显式 queen-on 清除）、token 治理（首轮完整、后续 ≤8192 字符摘要）、面板唯一 supervisor toggle（暂停/恢复一个按钮，宿主无按钮定义）、面板 pause/resume 调用带 repo 并显示失败原因、事件分页 cursor 健壮性（空/非法/负数回最新页、越界空页、nextCursor/hasMore、Content-Type JSON）、共享渲染器同步（after-key 去重/dropped 重载、204/205 空响应、limits 来源、泳道 loaded/total、依赖占位、首帧工具栏占位、prune 预览走 /api/events?before= 服务端 count）、bin 解析（config 命中不探测、依赖 bin 优先、PATH 次之、npx 兜底、默认无绝对路径、consensus 一等 bin）、批量写动作（tasks-rm 逐条执行 + 部分失败、events-delete 按键删除/原子重写/.bak 备份、events-prune 调 hive-consensus、panel_batch 审计事件、跨仓与只读拒绝）、首屏性能（status <200ms 且命中 2s 缓存、status/tasks 共用一次 tasks list、snapshot 并发与缓存、事件字节增量、列表不含 lastRun 而 id 详情含 lastRun）、invariants 的任务命名规则断言
（result-only、40 字符上限、无仓库/阶段前缀与编号、`ai/A5` 反例）。

不启动、不重启任何 DSH 进程，也不写运行中的 `~/.dsh`。

## 11. 风险与未验证点

- **未在真实 DSH Web 页面里端到端跑过**（硬约束：不重启运行中的 dsh web）。挂载点/通道/执行层均按
  asar 公开 API + 官方包用法交叉验证；首次加载若 slot 对 `inject` 有额外要求，需要在浏览器控制台确认。
- **依赖 0.2.2-rc.5 的公开 API**（`connection.fetch.register`、`ctx.shell`、`workingDirectory`、
  `systemPrompt.section`、`commands.register`，以及浏览器端的
  `ctx.uiWorkspace.openSession(SessionTarget)`）；升级 DSH 需要回归 `npm run check`。
- 打开 worker 会话只验证到 shim 层：`uiWorkspace` 服务缺失时插件仍加载且按钮不渲染，
  但“真的切过去”没有在运行中的页面里点过（不重启进程）；worker 激活产生的子会话只有在
  runner 0.6.4+ 写完 `.hive/runs/<id>.json` 后才会出现按钮。
- 冷会话只能拿 `header.cwd`；`cd` 后的有效 cwd 在 resume 前不可见。
- 每次轮询会 spawn 1–5 个 CLI 进程（实测单命令 ~110–124 ms），3 s 间隔足够；多客户端同时打开会叠加。
- 自动女王与 `initialised` 共用判定（refs 或 `.hive/` marker）：任何已初始化的仓库在该 Session
  第一次快照时即进入女王模式；用户可用 `/queen off`（本进程内抑制）或配置 `autoQueen: false`
  （全局关闭自动）退出该行为。
- 面板触发的命令**不进会话审计**，也没有 approval；需要硬边界时应把操作建模成 turn 内 tool 调用。
- `hive`/`hive-tasks` 的解析顺序是：本机 `config.bins`/Hive 环境变量 → 面板自身依赖 bin
  （npm 安装自带）→ 用户 PATH → `npx -y -p <包> ...` 兜底；产品默认不含绝对路径，显式配置的
  本机绝对路径不会被替换。
