# 面板如何让 DSH 在「指定目录」执行命令 — 研究结论

> 研究对象：本机安装版 **DSH 0.2.2-rc.5**（`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh`）。
> 证据路径简写：以下 `$D` = `app.asar/dsh/node_modules/@deepseek-ai/`；行号取自包内 `src/*.ts`，运行时加载同包 `lib/*.js`（同一发布物）。
> 可运行证据：`node scripts/verify-host-exec.mjs` → **10 checks passed**，其中第 10 项跑真实 CLI：同一 `hive-tasks list --json` 在 `cwd=/tmp/hive-demo` 得到 7 张卡、在 `cwd=/Users/admin/Codes/dsh-hive-panel` 得到 0 张。
> 决策证据：Jev `choice` = 推荐路径，confidence **0.976**（直接 execFile 0.015、保留 7717 代理 0.006、Typert Remote 0.002）。

## 0. 结论（先看这里）

**推荐**：不再自建 HTTP 服务/7717 上游；host 半改为 **“Connection 同源路由 + DSH 执行层”**：

```text
client 面板 (右侧栏 tab, 知道 sessionId)
  → fetch('/api/hive-panel?op=snapshot&sessionId=<id>')          # DSH 自己的 /api 认证路由
  → host: ctx.connection.fetch.register({ path: '/api/hive-panel', ... })
  → ctx.sessions.get(id) → ctx.workingDirectory.get(session)     # repo=cwd
  → ctx.shell.resolve({ command:'hive board --json', workdir: cwd,
                        sandboxPolicy: ctx.sandboxPolicy.resolve({ session }) })
  → ctx.shell.execute(spec) → stdout JSON → 原路返回
```

| 问题 | 结论（证据见对应节） |
| --- | --- |
| 1. 插件能否直接 spawn | 能；`dsh-hive-runner` 已用 `execFile`。但它绕过 shell seam / sandbox+session policy / approval / 凭证擦除 / 输出上限与取消 / 审计（§1） |
| 2. DSH 执行层 | `ctx.shell`（seam）→ `dsh-bash-sandbox` 或 `dsh-bash-local`（provider）→ `ctx.subprocess`；配 `ctx.sandbox`+`ctx.sandboxPolicy`、`ctx.shellEnv`、`ctx.jobs`。host 插件可编程调用，需显式传 `workdir` 和 `sandboxPolicy`（§2） |
| 3. client→host 通道 | 官方 typed 路径 Typert Remote 需要 monorepo 代码生成，第三方插件不建议；替代是 Connection 的两个公开注册点：**exact Fetch route**（推荐，官方 3 包 4 处在用）或 logical RPC channel（§3） |
| 4. cwd 从哪来 | 活会话：`ctx.workingDirectory.get(session)`（同步、含 `cd` 后的有效值）；冷会话：`ctx.sessionPersistence.stat(id).header.cwd`（创建时项目，可能落后于 `cd`）。不要信 client 传的 cwd（§4） |
| 5. 权限与审计 | 走 `ctx.shell`：有 sandbox 文件约束、env 凭证擦除、输出/超时/取消，但**没有** approval（approval 只能在 turn 内发起）和 tool 审计；`execFile` 一项都没有（§5） |
| 6. 是否改 DSH 本体 | 不需要。只改 `dsh-hive-panel` 的 host/client 半，删掉 `upstream` 与代理测试（§6） |

**最大取舍**：删掉 hive-panel 服务后，原来“一个 HTTP 快照”变成“每次请求 spawn N 个 CLI 进程”（实测单个 ~110–124 ms，2 个并行 ~130 ms），且失去服务端的事件历史/内存聚合；3 s 轮询完全够用，但要接受首屏和点击操作多 ~100–150 ms（§6.2）。

## 1. Q1：插件能否直接 spawn？`execFile` 绕过了什么

能，先例就在本机：`dsh-hive-runner/index.js:8-20` 在 host 插件里 `promisify(execFile)`，并把它包成 tool（`:102`、`:114`、`:122`）。

```js
// /Users/admin/Codes/dsh-hive-runner/index.js:8-20（现状先例）
import { execFile } from "node:child_process";
import { promisify } from "node:util";
const exec = promisify(execFile);
const { stdout } = await exec(file, args, { cwd, timeout: 120000, maxBuffer: 16 * 1024 * 1024 });
```

`execFile` 本身能跑，但它直接拿 **DSH host 进程的 OS 权限**，绕过下面全部机制：

| 被绕过的机制 | 走 `ctx.shell` 时的行为 | 证据 |
| --- | --- | --- |
| 文件沙箱 | `dsh-bash-sandbox` 用 `ctx.sandbox.confine(['bash','-c',cmd], policy)` 包裹每条命令 | `$D/dsh-bash-sandbox/src/index.ts:46,85-86,188` |
| 会话级权限预设 | 调用方传 `sandboxPolicy`，否则退回部署默认 | 同上 `:85-86`；`$D/dsh-sandbox-policy/src/index.ts:208-220` |
| 审批 / 权限预设 | tool 层在 escalate 前走 `ctx.approval`（`dsh-tool-bash`） | `$D/dsh-tool-bash/src/index.ts:244-267`；`$D/dsh-permission-presets/src/index.ts:195` |
| 子进程环境凭证擦除 | `ctx.subprocess` 创建子进程前先 `scrubbedParentEnv()`，再叠加显式 env | `$D/dsh-subprocess/src/index.ts:57-73` |
| 输出上限 / spill / 超时 / 取消 / 容器式 teardown | shell+subprocess 提供 `stdoutMaxBytes`、spill、grace kill、signal | `$D/dsh-shell/src/types.ts`（ShellExecRequest/ShellRunResult）；`$D/dsh-bash-local/src/index.ts:120-132` |
| 后台任务可见性 | `ctx.jobs` 注册后可从 Web 任务列表看/杀 | `$D/dsh-tool-bash/README.md` “Foreground commands as jobs” |
| 会话审计 | 只有 tool pipeline 的 call/result 事件；approval 另有 `approval/asked/decided` | `$D/dsh-tools/README.md`；`$D/dsh-user-approval/README.md` |

结论：**可以做 fallback，但不该是默认路径**。若必须保留 `execFile`，最小边界见 §6.4。

## 2. Q2：DSH 自己的命令执行层是什么

分层（从下到上）：

| 层 | 包 / 服务 | 职责 |
| --- | --- | --- |
| 进程 | `@deepseek-ai/dsh-subprocess` → `dsh-subprocess-local`（`ctx.subprocess`） | argv 精确 spawn、env 擦除、输出 collect/spill、managed range kill |
| bash 执行 | `@deepseek-ai/dsh-shell`（`ctx.shell`） | `resolve(request)→spec`、`execute(spec)→ShellExecution`（foreground/background 同一 handle） |
| 执行实现 | `dsh-bash-local`（不 confine）/ `dsh-bash-sandbox`（confine） | 注册为 `ctx.shell`，一个 composition 只挂一个 |
| 约束 | `ctx.sandbox` + `ctx.sandboxPolicy` | runner（Seatbelt/bwrap/Landlock）与按 session 解析的 mode/root |
| 环境 | `ctx.shellEnv` | `DSH_HOME`/`DSH_SESSION_ID` 等受信变量注入 |
| 模型接口 | `dsh-tool-bash` + `ctx.tools` | 参数校验、approval、渲染、审计；**不是**执行层 |

**host 插件可直接调用**（与 `dsh-tool-bash` 相同的路径；tool 源码 `:550-553`）：

```js
// host 插件 apply(ctx) 内；inject 至少 ['shell']，可选 ['sandboxPolicy']
const spec = ctx.shell.resolve({
  command: 'hive board --json',                 // 注意：seam 只收字符串，经 bash -c 执行
  workdir: cwd,                                  // session cwd（见 §4）
  timeoutMs: 30_000,
  stdoutMaxBytes: 4 * 1024 * 1024,               // 受信 in-process 调用方专用（解析完整 JSON）
  sandboxPolicy: ctx.get('sandboxPolicy')
    ?.resolve({ session }),                      // ← 不传就退回“部署默认”，不是会话策略
  signal,
})
const result = await (await ctx.shell.execute(spec)).result()
// result: { exitCode, stdout:{text}, stderr:{text}, timedOut, sandbox?:{mode,denied,...} }
```

证据链：

- seam 只有两个抽象方法：`dsh-shell/src/index.ts:64,84,93`（`class ShellExecutor`、`resolve`、`execute`）。
- `dsh-bash-local` 的 `resolve()` 把 `workdir` 默认成 config.cwd 或 `process.cwd()`：`:120-132`；实际 spawn 走 `ctx.subprocess`（`:98`）。
- `dsh-bash-sandbox` 是 `LocalBashExecutor` 子类，`inject=['subprocess','sandbox','sandboxPolicy']`（`:46`），`resolve()` 在无显式 policy 时补 `this.ctx.sandboxPolicy.resolve()`（`:85-86`）——所以**编程调用一定要自己传 session policy**。
- 组合：base bundle 在 **host 平面**挂 `subprocess`(`dsh-base/cordis.patch.yml:234`)、`sandbox`(`:240`)、`sandbox-policy`(`:243`)、`bash-sandbox`(`:249`)、`shell-env`(`:278`)；Web overlay 只把面向模型的 `tool-bash` 从 host 平面禁用（`dsh-web-app/cordis.patch.yml:517`）并在 agent preset 里重挂（`dsh-web-app/presets/standard.patch.yml:21`），executor 仍在 host 平面。因此 root 插入的第三方 host 插件（`hive-panel` 这类 bundle patch）可以 `inject:['shell'...]`。

关于用户提到的 “workspace-files”：`@deepseek-ai/dsh-api-workspace-files` 是文件预览/监听 Remote，不含命令执行；`@deepseek-ai/dsh-http-proxy` 只代理 Node `fetch` 出站。两者都不是命令执行层。

## 3. Q3：client → host 调用通道

### 3.1 官方 typed 路径：Typert Remote（重，不建议第三方用）

Host 侧声明一个 Remote 方法的最小形态（`$D/dsh-typert-protocol/src/index.ts:236-320`）：

```ts
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
export class HiveService extends TypertRemoteService {
  constructor(ctx) { super(ctx, 'hive') }        // 注册 ctx.hive 并绑定 typertRemote
  @Remote async board(sessionId: string): Promise<unknown> { ... }
}
```

但完整可用还需要：

1. Host 的 **TypeScript 装饰器元数据**（`@Remote`；`remoteMethods()` 读 prototype 上的版本化 descriptor，`:404`）；
2. monorepo 的 **Typert 生成器**产出 `./typert`（Host 反射/严格 schema）与 `./remote`（Client descriptors）构件；`dsh-typert-loader` 只会发现并注册带 `./typert` export 的包（loader README “What gets registered”），Registry 自己“不分析 TS、不生成 schema”（registry README）；
3. Client 侧必须 `ctx.remote.$mount(contribution)`，contribution 是生成出来的 `{package, descriptors}`（`$D/dsh-api-gateway/src/client/index.ts:214-259`；`$D/dsh-api-remotes/README.md` “generated /remote artifacts / source-only generation step”）；
4. 安装版 asar 里只有 `dsh-typert-protocol/loader/registry`，**没有生成器**（包列表可验证）；Gateway 的 SRC fallback（`$D/dsh-api-gateway/src/index.ts:881-905`）只解决 Host 侧 endpoint 解析，不产出 Client typed namespace。

→ 对仓库外第三方插件，这条路的构建成本远大于收益；除非 DSH 本体把面板收编为一等包。

### 3.2 替代 A（推荐）：Connection exact Fetch route

公开注册接口定义在 `$D/dsh-client-connection/src/rpc.ts:169-177`（`HostConnectionFetch.register`），内部在 `rpc-host.ts:234-251` 注册一个 `webServer` exact route；`/api` 路由先做浏览器认证与 Peer 校验（`rpc-host.ts:207-231,253-280`），exact route 只允许 owner Peer（`:212-220`）。官方 `dsh-session-log-export`、`dsh-client-file-upload`、`dsh-api-session-controller` 在用；对 200 MB app.asar 做字节级扫描，`connection.fetch.register` 出现 28 次。

Host（就是 `scripts/hive-exec-demo.mjs` 的默认 transport）：

```js
export const inject = ['connection', 'sessions', 'workingDirectory', 'shell']
export function apply(ctx, config = {}) {
  const bridge = createBridge(ctx, config)   // §4 cwd + §2 shell + §5 allowlist
  return ctx.connection.fetch.register({
    path: '/api/hive-panel',                 // 物理地址 /api/hive-panel，同源同端口
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    async fetch(request) {
      const url = new URL(request.url)
      const op = url.searchParams.get('op')
      const payload = request.method === 'POST' ? await request.json() : Object.fromEntries(url.searchParams)
      const outcome = await bridge(op, payload, request.signal)   // 见 §4/§6 的 run()
      return Response.json(outcome, { status: outcome.ok ? 200 : 400 })
    },
  })
}
```

Client（浏览器半，已有渲染代码只需换 URL）：

```js
const res = await fetch('/api/hive-panel?op=snapshot&sessionId=' + encodeURIComponent(sessionId))
const snapshot = await res.json()
```

优点：不用 Cordis RPC 客户端、无 envelope、JSON 直返、自带 cookie 认证、与现有 `fetch` 渲染器改动最小；支持 streaming body（`requestBody:'streaming'`）以后做长任务输出。

### 3.3 替代 B：Connection logical RPC channel

同包另一公开注册点 `rpc.handle(channel, handler)`（`rpc.ts:179-194`；`rpc-host.ts:253-280`）+ 浏览器 `ctx.connection.rpc.call(channel, endpoint, payload, signal)`（`rpc-types rpc.ts:295-312`；浏览器实现 `client/rpc.ts:37-67`，POST `<channel>/<endpoint>`、`client-request` envelope、校验 rpcId）。Channel 只允许单段路径（`/hive-panel`），同样经过 `admit(req)`（`rpc-host.ts:264`）。

```js
// host
ctx.connection.rpc.handle('/hive-panel', async (endpoint, payload, signal) => {
  return { ok: true, value: await bridge(endpoint, payload, signal) }   // ConnectionRpcResult
})
// client
const result = await ctx.connection.rpc.call('/hive-panel', 'snapshot', { sessionId })
```

注意：对 200 MB app.asar 的字节级扫描显示，`connection.rpc.<method>` 只出现 `open`(37)/`call`(21)/`intercept`(6)，**没有 `handle`**；`rpc.intercept` 的唯一消费者是 Typert Gateway（`dsh-api-gateway/src/index.ts:249-255`）。`rpc.handle` 属于“公开但少走”的路径，而 exact Fetch route 有多个官方用例，更稳（本仓库 demo 两种都实现了，见 `scripts/hive-exec-demo.mjs`）。

### 3.4 不建议的通道

- `ctx.webServer.register`（**现状**，`lib/index.js:31,233`）：raw node:http，不经过 Connection 的 cookie/Origin 认证（DSH 自己的 DESIGN.md §4.3 已注明），且要自己处理 URL/JSON/错误。
- host 注册一个 `defineTool`（`dsh-hive-runner` 的做法）：工具只能被模型调用，无法做到“client 点一下→host 执行→client 渲染”。
- 自建 HTTP 服务/多端口：与目标形态冲突，不讨论。

## 4. Q4：cwd 从哪来

| 会话状态 | API | 语义 |
| --- | --- | --- |
| live（`ctx.sessions.get(id)` 有值） | `ctx.workingDirectory.get(session)` → `string` | **有效** cwd；同步、无 I/O；投影值，已经过 `working-directory/change`（`cd`）事件折叠。`dsh-working-directory/src/index.ts:141`；投影初始值 `init: header => header.cwd ?? null`（`:105`） |
| live 且需校验目录存在 | `ctx.workingDirectory.ensure(agent, signal)` | 需 `Agent`（`ctx.agents.get(id)`），校验并可在目录消失时恢复原项目（`:154`）；tool-bash 用的就是它（`dsh-tool-bash/src/index.ts:512`） |
| 冷会话（未 attach） | `ctx.sessionPersistence.stat(id)` → `Snapshot.header.cwd` | 只含**创建时**项目（`dsh-session-persistence/src/index.ts:203,53`；`SessionHeader.cwd` `dsh-session/src/types.ts:106`）。`cd` 之后的有效值不在 header；首版可接受该退化 |
| 无会话/无 cwd | `ctx.workingDirectory.defaultDirectory` | 部署兜底（`dsh-working-directory` Config.defaultDirectory） |

```js
async function cwdOf(ctx, sessionId) {
  const session = ctx.sessions.get(sessionId)            // dsh-session/src/index.ts:1455
  if (session !== undefined) return { session, cwd: ctx.workingDirectory.get(session) }
  const stored = await ctx.get('sessionPersistence')?.stat(sessionId)
  if (stored !== undefined) return { session: undefined, cwd: stored.header.cwd ?? ctx.workingDirectory.defaultDirectory }
  throw new Error('unknown session ' + JSON.stringify(sessionId))
}
```

不要接受浏览器传 `cwd`：那等于把“任意目录执行任意命令”暴露成 HTTP 参数。sessionId 是唯一入口，cwd 由 host 从会话状态推导。冷会话若要精确到 `cd` 后的值，可再读投影缓存（`dsh-session-projection-cache` 的 `cachedSnapshot(meta, keys)`），首版不必做。`ctx.workspaceRegistry`（`dsh-workspace`）按目录分组会话，可作展示用 workspace 名，但不作 cwd 权威。

## 5. Q5：权限与审计

| 维度 | `ctx.shell`（推荐路径） | `execFile`（现状 runner） |
| --- | --- | --- |
| 文件沙箱 | 有，若调用方传 `sandboxPolicy`（`bash-sandbox:85-86`；policy 含 mode+workspaceRoot+额外 roots，`sandbox-policy:208-220`） | 无，等于 host 用户全权限 |
| session 权限预设 | 有：`ctx.sandboxPolicy.resolve({session})` 取会话当前 mode（`read-only/workspace-write/danger-full-access`） | 无 |
| 凭证/env | `ctx.subprocess` 擦除 credential-shaped 变量与 ambient `DSH_*`（`dsh-subprocess/src/index.ts:57-73`） | 继承 host 进程全部 env |
| 超时/输出上限/取消 | 有（seam 的 `timeoutMs/stdoutMaxBytes/signal`，spill） | 仅 `execFile` 的 timeout，杀不到孙进程组 |
| 审批 | **没有**。approval 只在 tool 层调用，且 `ctx.approval.request()` 要求 turn 打开：`$D/dsh-user-approval/src/index.ts:242-249`（“outside an open turn” 直接抛） | 无 |
| 审计 | 无 tool call/result 事件（没经过 `ctx.tools`）；只能插件自己记日志；approval 的 `approval/asked` 与 `approval/decided` 也只在 turn 内才有 | 无 |

补充：`dsh-permission-presets` 把 sandbox mode 与 approval policy 绑成“权限预设”写进 session，但走 `ctx.shell` 只继承 **sandbox 一半**；approval 属于 tool 层，不会因为“走 DSH 执行”而自动发生。

关键结论：**“走 DSH 执行”≠“自动有审批”**。面板命令是面板请求触发的，通常没有打开的 turn，`ctx.approval.request()` 会直接抛错。因此安全边界必须由：

1. 会话 sandbox mode（read-only 会话下 `hive-tasks claim` 这类写命令会被沙箱拒绝，结果里 `sandbox.denied=true`，可回给 UI）；加上
2. host 侧 **命令 allowlist + 参数白名单**（demo 的 `commandFor` 只映射固定 CLI 动词，id/agent/ttl 用正则校验后才拼进 `bash -c` 字符串）。

若要求“写操作必须人工确认”，只能：把该操作变成 agent 的 tool 调用（turn 内走 approval），或面板自己加二次确认 UI（服务端仍按 session mode 执行）。

## 6. Q6：推荐路径、改动与取舍

### 6.1 推荐

Host：`lib/index.js` 删除 7717 代理，改为 `inject=['connection','sessions','workingDirectory','shell']` + `ctx.connection.fetch.register({path:'/api/hive-panel', methods:['GET','POST'], requestBody:'buffered', fetch})`；内部按 §4 解析 cwd、按 §2 调 `ctx.shell`；op 固定为 `snapshot/board/tasks/ready/claim/done/fail/mode`（demo 实现了前 5 个）。
Client：`src/panel.js`（构建进 `lib/client.js`）把 `/hive-panel/api/snapshot` 改为 `/api/hive-panel?op=snapshot&sessionId=…`，并把 tab body 已有的 `sessionId` prop 传下去（DESIGN.md §3.2 已确认 body props 含 `sessionId`）。
删除：`upstream/timeoutMs` 配置、`scripts/verify.mjs` 的代理断言、README 的 7717 说明；新增 `scripts/verify-host-exec.mjs` 作为回归。
DSH 本体：**零改动**。

### 6.2 性能与功能取舍（实测）

- 单个 CLI：`hive board --json` / `hive-tasks list --json` 各 **110–124 ms**（Node CLI 启动占大头；`/usr/bin/time` 三次）。
- `snapshot` 两个 CLI 并行 ≈ 130 ms；相比 7717 HTTP 代理的几 ms 明显慢，但 3 s 轮询下无感；点击动作 ~120 ms 可接受。
- 丢掉 hive-panel 服务端能力：聚合快照、事件流水、mode 状态缓存。首版可由 host 半按请求聚合（demo 的 snapshot）；若需要事件历史，host 侧加一个小 TTL 缓存即可，不必复活独立服务。
- 若保留 7717：那只是“把同一个 HTTP 代理换个端口”，并没有解决“在会话目录执行”的问题（7717 的 repo 是启动时固定的，实测其 snapshot 里 `repo:"/tmp/hive-demo"`，与 DSH 会话无关）。

### 6.3 风险

1. 依赖 0.2.2-rc.5 的公开 API（`connection.fetch.register` / `ctx.shell` / `workingDirectory`），升级 DSH 时要回归；`rpc.handle` 更少被官方使用，若用该 transport 风险略高。
2. 冷会话只能拿 `header.cwd`，`cd` 后的有效 cwd 会退化（live 会话不受影响）。
3. 并发/频率：每个面板轮询都 spawn CLI，需在 host 侧做 in-flight 合并或最少 1–2 s 轮询，避免多客户端叠加。
4. 命令注入：`ctx.shell` 接收 shell 字符串，动态参数必须“白名单校验 + 引号”，不能把浏览器 payload 直接拼进去。
5. 审计缺口：面板触发的命令不会进会话日志；若合规要求审计，需额外的 host 日志或把它建模成 tool。

### 6.4 如果一定要保留 `execFile`（可接受的边界）

仅在 `ctx.get('shell') === undefined` 的降级环境使用，并且：命令全部固定（无浏览器输入进入 argv）、cwd 只来自 §4、`env` 显式构造（不继承 `process.env`，只传必要变量）、`timeout` + `kill` 子孙进程、结果不回传 stderr 里的敏感信息。即使这样，它仍不受 session sandbox mode 保护，read-only 会话里也能写文件——这正是不能默认走它的原因。

## 7. 可运行证据

```bash
cd /Users/admin/Codes/dsh-hive-panel
node scripts/verify-host-exec.mjs
# ok 1  - demo exports the expected inject list, /api/hive-panel Fetch route and /hive-panel RPC channel
# ok 2  - apply() registers ctx.connection.fetch.register({ path: "/api/hive-panel" }) with its disposer
# ok 3  - each session runs the CLI in its own working directory (two different cwds observed)
# ok 4  - ctx.sandboxPolicy.resolve({ session }) is passed as ShellExecRequest.sandboxPolicy
# ok 5  - without ctx.shell the bridge throws instead of falling back to child_process
# ok 6  - only allowlisted endpoints run; ids/agent/ttl are validated before any spawn
# ok 7  - unknown session fails cleanly; a cold session resolves cwd from sessionPersistence.stat().header.cwd
# ok 8  - snapshot fans out to "hive board --json" + "hive-tasks list --json" in parallel
# ok 9  - transport:"rpc" registers ctx.connection.rpc.handle("/hive-panel") with the same bridge
# ok 10 - real hive-tasks runs in cwd=/tmp/hive-demo (7 cards, 124 ms) vs cwd=/Users/admin/Codes/dsh-hive-panel (0 cards)
# 10 checks passed
```

- `scripts/hive-exec-demo.mjs`：host 半参考实现（Fetch 与 RPC 两种 transport），即 §2/§3.2/§4/§5 的代码合并版。
- `scripts/verify-host-exec.mjs`：Cordis 形状 shim（`connection`/`sessions`/`workingDirectory`/`shell`/`sandboxPolicy`），不启动/重启任何 DSH 进程。
- 现状探测（只读）：`curl http://127.0.0.1:7717/api/snapshot` 返回 `repo:"/tmp/hive-demo"` 且 `200`，证明 7717 的 repo 与会话无关；hive 两个 CLI 在 `/tmp/hive-demo` 与空目录的输出差异见 ok 10。

## 8. 证据索引（关键文件:行）

| 结论 | 位置 |
| --- | --- |
| shell seam | `$D/dsh-shell/src/index.ts:64,84,93` |
| bash-local workdir | `$D/dsh-bash-local/src/index.ts:120-132` |
| sandbox executor | `$D/dsh-bash-sandbox/src/index.ts:46,85-86,188` |
| 会话策略解析 | `$D/dsh-sandbox-policy/src/index.ts:208-220` |
| tool 层 approval | `$D/dsh-tool-bash/src/index.ts:244-267,512-553` |
| approval 必须 turn 内 | `$D/dsh-user-approval/src/index.ts:242-249` |
| 有效 cwd | `$D/dsh-working-directory/src/index.ts:105,141,154` |
| session store / header | `$D/dsh-session/src/index.ts:1455`；`$D/dsh-session/src/types.ts:106` |
| 冷会话 header | `$D/dsh-session-persistence/src/index.ts:53,203` |
| env 擦除 | `$D/dsh-subprocess/src/index.ts:57-73` |
| exact Fetch 注册 | `$D/dsh-client-connection/src/rpc.ts:169-177`；`src/rpc-host.ts:207-231,234-251` |
| RPC 通道 | `$D/dsh-client-connection/src/rpc.ts:179-194,295-312`；`src/client/rpc.ts:37-67` |
| Connection 认证 | `$D/dsh-client-connection/src/rpc-host.ts:253-280` |
| 组合位置 | `$D/dsh-base/cordis.patch.yml:234,240,243,249,278`；`$D/dsh-web-app/cordis.patch.yml:238,517`；`$D/dsh-web-app/presets/standard.patch.yml:21` |
| Typert Remote 依赖生成 | `$D/dsh-typert-protocol/src/index.ts:236-320,404`；`$D/dsh-api-gateway/src/index.ts:881-905`；`$D/dsh-api-gateway/src/client/index.ts:214-259`；`$D/dsh-typert-loader/README.md`；`$D/dsh-api-remotes/README.md` |
| 现状面板 | `/Users/admin/Codes/dsh-hive-panel/lib/index.js:31,233`；`lib/client.js:1299` |
| 直接 execFile 先例 | `/Users/admin/Codes/dsh-hive-runner/index.js:8-20` |
