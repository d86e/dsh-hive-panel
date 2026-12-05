# 初始化之后，怎么让当前会话「自动变成女王」

> 研究对象：本机 DSH **0.2.2-rc.5**（`/Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh`）+ `hive` / `hive-panel` 现状。
> 约定：`$D` = `app.asar/dsh/node_modules/@deepseek-ai/`；行号取自包内 `src/*.ts`（运行时加载同包 `lib/*.js`，同一发布物）。
> 结论在前，可粘贴代码在中，证据索引在 §4；可运行验证见 §5。

## 0. 结论

**推荐**：host 插件（`dsh-hive-panel` 的 host 半）在用户点「初始化 Hive」成功后，**由 plugin 自己**执行 `hive init`（或校验面板 init 的持久结果），读 `.hive/roles/queen.md`，**注册一个 system-prompt section**，按 Session 状态渲染女王角色；用 `/queen off` + 面板按钮退出。不改 preset、不写自定义 session 事件、不触碰 DSH 本体与 `~/.dsh`。

```text
面板按钮
  → POST /api/hive-panel/queen {op:'enter', sessionId}        # 同源 Connection Fetch route
  → host: ctx.agents.get(sessionId) → ctx.workingDirectory.get(session)
  → ctx.shell: hive init（幂等）+ git for-each-ref refs/hive/v1（持久事实校验）
  → 读 <cwd>/.hive/roles/queen.md
  → queenMode.set(sessionId, roleText)                        # 内存开关
  → ctx.systemPrompt.section('hive:queen') 每步按开关渲染      # 下一 model step 生效
  → 退出：POST {op:'exit'} 或 /queen off
```

| 必须回答 | 结论 | 关键 API |
| --- | --- | --- |
| 1 角色注入 | 能。**system-prompt section** 是唯一的「系统/开发者」级注入；inbox 的 `inject/steer` 是 user-role，不合适 | `ctx.systemPrompt.section({name,order,text})` + `AssembleContext.agent` |
| 2 预设切换 | **运行中不能切**。`agentPresets.select` 只允许 blank session，否则 `agent-preset/locked`；preset 只适合新会话 | `ctx.agentPresets.select(agent,id)`（锁定） |
| 3 技能 / AGENTS.md | skill **没有自动加载通道**（模型调 `skill` 或用户 `/name`）；AGENTS.md 只在首个 pre-step 加载，之后仅由文件工具触发/换 cwd/resume 才刷新 | `ctx.skills`、`dsh-tool-skill`、`dsh-agent-instructions` |
| 4 触发器 | **推荐 plugin 自己 init**（同请求、同进程、退出码 + `refs/hive/v1` 双确认）；轮询只做兜底 | `ctx.shell`、`connection.fetch.register` |
| 5 安全边界 | 只对「用户点按钮的那一个 sessionId」生效；内存开关、进程重启即失效（fail-safe）；一键退出 | `Map<SessionId,...>` + `/queen off` + `ctx.tools.restrict`（可选） |

**决策记录（Jev）**：注入机制 Jev choice = `agent.inject` 0.79，但工具输出显示 inject 是 user-role 且可被 compaction 摘要（§4 证据），与「系统指令」目标冲突，故改推荐 system-prompt section，inject 仅作可选“切换通知”；触发器 Jev = plugin 自己 init 0.62（confidence 0.43，偏低）与证据一致；持久化 Jev = 工作区 sidecar 0.63，首版先用内存、sidecar 列为 Phase 2。

## 1. 推荐最小方案（可直接抄）

新增 `dsh-hive-panel/lib/queen.js`（host 半 Cordis 插件），由 `lib/index.js` 组合加载。核心逻辑约 40 行（含端点；可粘贴）：

```js
// dsh-hive-panel/lib/queen.js
import fs from 'node:fs'
import path from 'node:path'
export const inject = ['agents', 'workingDirectory', 'shell', 'systemPrompt', 'commands', 'connection']

const SECTION = 'hive:queen'
const EXIT_HINT = '\n\n[hive] Queen mode: plan, split, order, supervise, review, report; never edit code or commit, never call subagent tools — create Hive tasks and let the supervisor dispatch. Fine-grained cards; every card needs an acceptance command. Load the hive-queen skill. Exit with /queen off.'
const DEFAULT_QUEEN = '# Queen\n\nYou plan and coordinate; you never write code. A goal becomes Hive tasks: never call subagent/subagent_fork/subagent_claude_code or any execution tool to implement work. Split work into fine-grained cards that each carry an acceptance command, then order, supervise, review and report. Load the hive-queen skill for the full responsibility matrix and commands. Do not edit code, do not commit, do not claim or finish cards.\n'   // .hive/roles/queen.md 缺失时的兜底
const queen = new Map()            // SessionId -> roleText；唯一的模式状态

export function apply(ctx) {
  // ① 每步重新渲染：只有女王会话返回文本，其他会话得到 ''
  ctx.systemPrompt.section({
    name: SECTION,
    order: 520,                    // 外部贡献可用任意有限 order（PLAN_POLICY=500）
    text: ({ agent }) => agent === undefined ? '' : (queen.get(agent.session.id) ?? ''),
  })

  // ② 一键退出：/queen off（只影响调用它的会话）
  ctx.inject(['commands'], (c) => c.commands.register({
    name: 'queen', description: '退出 Hive 女王模式', input: { hint: 'off' },
    handler: ({ agent, rawInput }) => rawInput.trim() === 'off'
      ? (queen.delete(agent.session.id), { kind: 'success', text: '女王模式已关闭。' })
      : { kind: 'success', text: '当前已在女王模式；/queen off 退出。' },
  }))

  // ③ 触发端点：面板 init 成功后调用（op=enter|exit|status）
  ctx.connection.fetch.register({
    path: '/api/hive-panel/queen', methods: ['POST'], requestBody: 'buffered',
    async fetch(request) {
      const { op, sessionId } = await request.json()
      const agent = ctx.agents.get(sessionId)                 // dsh-agent/src/index.ts:580
      if (agent === undefined) return Response.json({ ok: false, error: 'queen/session-not-live' }, { status: 409 })
      if (op === 'enter') { await enter(ctx, agent); return Response.json({ ok: true, active: true }) }
      if (op === 'exit') { queen.delete(agent.session.id); return Response.json({ ok: true, active: false }) }
      return Response.json({ ok: true, active: queen.has(agent.session.id) })
    },
  })
  ctx.on('agent/disposed', ({ agent }) => queen.delete(agent.session.id))   // 清态，不泄漏
}

async function enter(ctx, agent) {
  if (queen.has(agent.session.id)) return                            // 幂等
  await ensureInitialised(ctx, agent)                                // 见 §2.4
  const cwd = ctx.workingDirectory.get(agent.session)                // 有效 cwd
  queen.set(agent.session.id, readRole(cwd) + EXIT_HINT)
}

function readRole(cwd) {                                             // 角色文本来源
  const file = path.join(cwd, '.hive/roles/queen.md')
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : DEFAULT_QUEEN
  return text.slice(0, 16 * 1024)                                    // 工作区文本，限长
}
```

生效时机：section 文本在**每次 `ctx.systemPrompt.assemble()`** 时求值（`dsh-agent-loop/src/agent.ts:300`），所以点按钮后的**下一个 model step** 就带上女王指令；同一 turn 内后续 tool 循环也会生效。进程重启后 `Map` 为空 = 自动退出（安全默认）。

## 2. 逐条回答

### 2.1 角色注入：能，但要用 system-prompt section，不是 inbox

- **包/API**：`@deepseek-ai/dsh-system-prompt` 的 `ctx.systemPrompt.section(section)`（`$D/dsh-system-prompt/src/index.ts:485`）；section 的 `text` 可以是每个 assembly 求值的函数，签名拿到 `AssembleContext`（`$D/dsh-system-prompt/src/index.ts:53-74`），`@deepseek-ai/dsh-agent` 在其中合并了 `agent?: Agent`（`$D/dsh-agent/src/runtime-types.ts:19-21`）。
- **inbox 路线（不推荐做角色）**：`@deepseek-ai/dsh-agent` 的 `Agent` 句柄提供 `followup()/steer()/inject()`（`$D/dsh-agent/src/runtime-types.ts:252-271`）：`inject` 把「model-facing context」塞到下一个 admitted step（不唤醒），`steer` 塞到下一步（唤醒）。三条都是 **user-role 消息**，写进会话历史；`agent/inbox/inserted` / `agent/inbox/claimed` 只是这些写入/领取的**通知事件**（`dsh-effort-router/index.js:305,329` 监听它们做路由，并不提供注入 API）。
- **持久性**：section 从下一个 step 起持续到：你删除 Map 项 / agent dispose / 进程重启——**不是只生效一轮**。inbox 消息进入历史，resume 后仍在，但只是普通 user 消息。
- **compaction**：section **不会被吃掉**——compaction 的候选区间从「第一个非 system surface node」开始，`system/message`（surface node 0）永不进区间（`$D/dsh-compaction-basic/src/region.ts:110-112`），且每步重新 assemble。inbox 消息属于普通历史，**可能**被摘要进 `<compacted-summary>`。
- **可选**（Jev 偏向的轻量路径）：切换时再补一条历史通知，让用户/模型都看到切换：
  ```js
  import { createUserMessage } from '@deepseek-ai/dsh-llm'      // $D/dsh-llm/src/message.ts:246
  agent.inject(createUserMessage({ content: [{ type: 'text', text: '[hive] 女王模式已开启；/queen off 退出。' }], source: { kind: 'hive-panel' } }))
  // 运行时可用；TS 里需在 d.ts 合并 MessageSourceMap 声明 'hive-panel': { kind: 'hive-panel' }
  ```
- **agent-scoped 变体**：`agent.ctx.systemPrompt.section({name:'hive:queen', order:520, text})` 同样可行（`Agent.ctx` 见 `runtime-types.ts:203`；注册按 scope 隔离，dispose 即撤销，见 `dsh-system-prompt` README “Contributions are scoped”），适合「一个会话一个 section」；本文推荐全局 section + Map，理由是单点注册、与 `dsh-plan-mode` 同构（`$D/dsh-plan-mode/src/index.ts:197-203`）。
- **另一条理论路径**：`session.append('developer/message', { message: createDeveloperMessage(...) })`（`createDeveloperMessage` 见 `$D/dsh-llm/src/message.ts:235`）是已知事件类型、可 durable 重放，但它没有面向插件的公开注入 API，且作为历史消息会被 compaction shadow——只作备选，不作推荐。

### 2.2 预设切换：运行中不可用，别在这条路上设计

- **包/API**：`@deepseek-ai/dsh-agent-preset-registry` 的 `select(agent, presetId)`（`$D/dsh-agent-preset-registry/src/index.ts:365-381`）在会话**已开turn**时直接抛：
  ```js
  await ctx.agentPresets.select(agent, 'queen')
  // RemoteError: agent-preset/locked — This session has already started   (:369)
  ```
  `recompose()` 也明确「caller owns the blank-session check」（`:350`）；`agent-preset/selected` 记录只用于 blank 窗口（`src/session.ts:1-20`）。文档也写明「Existing Agents retain their plugins and prompts；New Agents build their prefixes from the current definition」。
- **为什么不能绕过**：`recompose()` 虽然是 service 上的 public 方法，但契约明确把 blank 检查交给调用方；绕过它会在已开跑会话上重挂整个 composition（tools/prompt/skills 全换），且不写 `agent-preset/selected` 记录，等于制造一个 replay 不一致的状态——升级即坏。`select()` 才是唯一带锁定/记录语义的入口。
- **仅新会话可用**：给 `queen` 建一个 preset 是合法的（bundle patch insert 一条 `@deepseek-ai/dsh-agent-preset`，见 `$D/dsh-web-app/presets/*.patch.yml` 的 `standard` 写法；人格用 `@deepseek-ai/dsh-persona`），但**当前会话用不上**。已产生的历史：preset 变更只追加 `agent-preset/selected` 事件、不动历史，system prompt 由新 composition 重建——这是 blank 才允许的事。

### 2.3 技能 / AGENTS.md：都没有「中途自动加载」

- **skill 没有自动加载通道**。`@deepseek-ai/dsh-tool-skill` 只有两条入口：模型调 `skill` 工具，或**用户直输** `/name` 手势（只扫描 `source.kind === 'user'` 的 claimed 消息，外来源伪造不了，`$D/dsh-tool-skill/src/index.ts:167-176,432-434`）。技能目录只列 `modelInvocable`；`disable-model-invocation` 技能只能被用户 `/name` 触发。`.hive/roles/queen.md` **不是 skill**：skill 只从 `<projectRoot>/.dsh/skills`、`<projectRoot>/.agents/skills` 等根发现，目录包需 `<name>/SKILL.md` + frontmatter（`$D/dsh-skill-filesystem/src/index.ts:256-257`）。
- **AGENTS.md 不是每轮重读**：`@deepseek-ai/dsh-agent-instructions` 在**会话首个 eligible pre-step** 注入一份 durable baseline；之后只在成功的第一方 `read/write/edit`（把嵌套/变更/删除的指令送进 inbox）、cwd 更换、或 resume 时刷新；**没有 watcher**（`$D/dsh-agent-instructions/src/index.ts:4-5`；README “Refresh is touch-driven”）。因此「init 往 AGENTS.md 写女王规则」对已跑会话不会立即生效；而且 `hive init` 同步的 AGENTS.md 块是**coder 黄金路径**（`hive/src/init.js:45` 调 `syncAgentsMd`；模板要求 edit+commit），与女王「不写代码」冲突。
- **结论**：女王角色用 system-prompt section 注入；skill/AGENTS.md 只作补充（可放 `.agents/skills/hive-queen/SKILL.md` 供用户 `/hive-queen` 手动加载，或 init 时更新 AGENTS.md 供新会话）。

### 2.4 触发器：让 plugin 自己执行 init（最可靠）

三种方案对比：

| 方案 | 可靠性 | 问题 |
| --- | --- | --- |
| 轮询 `refs/hive/v1` | ❌ 只能兜底 | 需要先知道“用户点了”；既有已初始化仓库会误判；还要决定谁轮询、轮询哪个 cwd |
| 客户端 init 成功后调插件 | ⚠️ 次选 | 两步之间 tab 可关；hive-panel 进程的 repo 是启动时固定的，可能与 DSH 会话 cwd 不一致 |
| **plugin 自己 init** | ✅ 推荐 | 同一请求内拿到退出码；init 幂等；不依赖 7717 进程 |

`hive init` 是幂等的：写 `.hive/roles.yaml`、`.hive/roles/{queen,coder,tester}.md`、`.claude/settings.json` guard，并同步 AGENTS.md（`hive/src/init.js:32-45`）；成功的最硬事实是 `refs/hive/v1` 非空（hive-panel 自己就用它判 initialized，`hive-panel/src/data.js:32`）。

```js
// 在 queen.js 内；inject 已含 shell/workingDirectory
async function ensureInitialised(ctx, agent) {
  const cwd = ctx.workingDirectory.get(agent.session)                       // $D/dsh-working-directory/src/index.ts:141
  const shell = ctx.shell
  const sandboxPolicy = ctx.get('sandboxPolicy')?.resolve({ session: agent.session })
  const run = async (command, timeoutMs) => {
    const spec = shell.resolve({ command, workdir: cwd, timeoutMs, sandboxPolicy })
    return (await shell.execute(spec)).result()
  }
  const init = await run('hive init', 120_000)                              // 幂等；二进制解析见风险
  if (init.exitCode !== 0) throw new Error('hive init failed: ' + init.stderr.text)
  const refs = await run('git for-each-ref --format=%(refname) refs/hive/v1', 15_000)
  if (refs.exitCode !== 0 || refs.stdout.text.trim() === '') throw new Error('refs/hive/v1 missing')
}
```

原面板 7717 的 `init` action 保留给独立/只读面板使用；DSH 面板的「初始化」按钮改调上面的新端点，成功与否以本端点的返回 + `refs/hive/v1` 校验为准。端点注册沿用已验证的 Connection Fetch route（`ctx.connection.fetch.register({path:'/api/hive-panel', methods, requestBody, fetch})`，接口见 `$D/dsh-client-connection/src/rpc.ts:153-165`；参考实现 `dsh-hive-panel/scripts/hive-exec-demo.mjs:184-200`）。**注意**：初始化命令是常量、用户输入不进 argv；cwd 只取自会话状态，绝不接受浏览器传 cwd。

### 2.5 安全边界：只影响「被点的那一个会话」，且可一键退出

- **激活条件**：仅当（a）用户在该会话的面板里点了按钮；（b）host 端 `ctx.agents.get(sessionId)` 命中 live agent；（c）init/refs 校验通过。缺一不进入。
- **作用域**：状态是 `Map<SessionId, roleText>`，section 只对该 session 返回文本；同仓库其他会话、新开会话、subagent 都不受影响。不要用「仓库级标志位/全局开关」。
- **退出**：`/queen off` 命令、面板按钮 `{op:'exit'}`、`agent/disposed` 自动清理；进程重启自然退出（fail-safe，不会静默恢复）。
- **不改权限**：不要为了「不改代码」偷偷改用户的 permission preset / sandbox mode。女王边界与 `dsh-plan-mode` 同策略——「软约束靠 prompt」，强制限制需用户显式开启。若产品需要硬边界，可在进入时叠加 `agent.ctx.tools.restrict({ deny: ['write','edit','apply_patch'] })`（`$D/dsh-tools/src/index.ts:162-167`；仅收窄普通工具，`bash` 仍可写文件，见风险），退出时 dispose。
- **不污染会话日志**：**不要** `session.append('queen/mode', ...)` 自定义事件——第三方事件类型不在 `KNOWN_SESSION_EVENT_TYPES`，非 `ignorable` 的未知事件会让该会话 **resume 直接拒绝解释日志**（`$D/dsh-session/src/known-event-types.ts:1-20`；`$D/dsh-session-persistence/src/storage-contract.ts:58-77`）；`appendPluginRecord` 则明确不许仓库外插件调用（`$D/dsh-session/README.md:70-74`）。这也正是不能照抄 `dsh-plan-mode`（它用 `plan/mode` 事件持久化，见 `$D/dsh-plan-mode/src/index.ts:53,446`）的原因。
- **Phase 2（可选）**：要跨进程重启恢复，用工作区 sidecar（如 `.hive/queen-sessions.json`，按 sessionId 记录）在 `agent/created`（source=resume）时回填 Map；或改用 `ctx.storageDomain`，不要碰 session 事件。

## 3. 需要改哪些文件

| 文件 | 改动 |
| --- | --- |
| `dsh-hive-panel/lib/queen.js`（新） | §1 的 host 插件：section + Map + `/queen` 命令 + Fetch 端点 + init 校验 |
| `dsh-hive-panel/lib/index.js` | 组合加载 queen 模块（inject 追加 `agents/systemPrompt/commands/connection`） |
| `dsh-hive-panel/src/panel.js`、`src/client.template.js`、`lib/client.js` | 面板加「进入女王模式/退出」按钮与状态，POST `/api/hive-panel/queen`。**注：这三个文件当前有另一个 agent 在改，需协调写权** |
| `dsh-hive-panel/scripts/verify-queen-activation.mjs`（新） | §5 的离线 shim，不启动 DSH |
| `hive/src/init.js`（可选） | 若要 sidecar：把 `.hive/queen-sessions.json` 加进 `ensureIgnored`；否则不动 |
| DSH 本体 / `~/.dsh` | **零改动** |

风险：
1. 依赖 0.2.2-rc.5 的 host-plane `systemPrompt`（`dsh-base/cordis.patch.yml:528`）与公开 `connection.fetch.register`；升级需回归。
2. `hive` 不在 PATH（本机 `which hive` 为空）：host 必须按 `hive/src/route.js` 的 `resolveCore` 规则解析二进制（`HIVE_BIN` → 会话目录 `node_modules/hive/bin/hive.js` → PATH），否则 init 端点要**干净报错**而非假装成功。
3. 工作区 `.hive/roles/queen.md` 是仓库可控文本，属于低信任 prompt；只在用户显式点按钮后加载，限长 24 KiB，不 interpolate 变量。
4. 进入/退出会改变 system prompt → KV cache 从变更 token 起失效（只是成本，历史不动）。
5. 面板 hive-panel 的 `repo` 与会话 cwd 可能不一致：一切以 `ctx.workingDirectory.get(session)` 为准。
6. 若产品改成「新会话直接 queen preset」，preset 隔离 realm 与工具集需另行验证（现有 `standard` 是 bundle patch 组合，复制成本高）。

## 4. 证据索引

```text
$D = /Applications/DeepSeek Harness.app/Contents/Resources/app.asar/dsh/node_modules/@deepseek-ai

# 注入 / prompt
$D/dsh-system-prompt/src/index.ts:53-74        PromptSection.text 可为函数（每 assembly 求值）
$D/dsh-system-prompt/src/index.ts:485-495      SystemPrompt.section()：按调用 context 的 scope 注册
$D/dsh-system-prompt/src/index.ts:622           assemble(context)；scoped layers 合并
$D/dsh-agent/src/runtime-types.ts:19-21        AssembleContext 合并 agent?: Agent
$D/dsh-agent/src/runtime-types.ts:203          Agent.ctx（agent-scoped registrations）
$D/dsh-agent/src/runtime-types.ts:252-271       followup/steer/inject 语义（inject 不唤醒、下一步生效）
$D/dsh-agent/src/index.ts:580                  ctx.agents.get(SessionId) -> Agent | undefined
$D/dsh-agent-loop/src/agent.ts:300             每步 assemble({...assembleContextFor(this), ...})
$D/dsh-plan-mode/src/index.ts:197-203          全局 section + text 按 session 状态（本文同构模板）
# 持久化与 compaction
$D/dsh-compaction-basic/src/region.ts:110-112   system/message(surface node 0) 永不被 compaction shadow
$D/dsh-session/src/known-event-types.ts:1-20   第三方未知事件不在 KNOWN 集合，read path 拒绝
$D/dsh-session-persistence/src/storage-contract.ts:58-77  非 ignorable 未知事件 → 拒绝解释
$D/dsh-session/README.md:70-74                 appendPluginRecord 禁止仓库外插件
# preset
$D/dsh-agent-preset-registry/src/index.ts:350-381  recompose 只给 blank；select 已开跑抛 agent-preset/locked
$D/dsh-agent-preset-registry/src/session.ts:1-20     blank 窗口记录 agent-preset/selected
# skills / instructions
$D/dsh-tool-skill/src/index.ts:167-176,432-434  skill 仅模型 tool 调用或用户 /name 手势；外来源不可伪造
$D/dsh-skill-filesystem/src/index.ts:256-257   项目 skill 根：.dsh/skills、.agents/skills（需 SKILL.md+frontmatter）
$D/dsh-agent-instructions/src/index.ts:4-5,330  baseline 首个 pre-step；之后 touch/cwd/resume 才刷新
$D/dsh-web-app/cordis.patch.yml:604            agent-instructions 在 host 层 disabled，改由 preset 挂载
# 触发 / 执行
$D/dsh-client-connection/src/rpc.ts:153-165    ConnectionFetchRoute {path,methods,requestBody,fetch}
$D/dsh-working-directory/src/index.ts:141      ctx.workingDirectory.get(session) 有效 cwd
$D/dsh-tools/src/index.ts:162-167              ctx.tools.restrict 必须是 agent.ctx（收窄普通工具）
# hive 侧
hive/src/init.js:32-45                         hive init 幂等：roles + hooks + AGENTS.md sync
hive/src/agents-md.js                          AGENTS.md 标记块同步（coder 黄金路径）
hive-panel/src/data.js:32                      isInitialised = refs/hive/v1 非空
dsh-hive-panel/scripts/hive-exec-demo.mjs:184  ctx.connection.fetch.register 可运行参考
```

## 5. 可运行验证（不启动/重启任何 DSH 进程）

```bash
cd /path/to/dsh-hive-panel
node scripts/verify-queen-activation.mjs
# ok 1 - section renders nothing before enter and never leaks to another session
# ok 2 - enter() verifies refs/hive/v1 and renders .hive/roles/queen.md from the next assembly
# ok 3 - /queen off and {op:"exit"} both clear the section text
# ok 4 - POST /api/hive-panel/queen exists and rejects a non-live session
# 4 checks passed
```

该 shim 用最小 Cordis 形状 fake（`agents/workingDirectory/systemPrompt/commands/connection/shell`）验证本文 API 的顺序与语义；真实挂载仍需在运行中的 DSH 上回归。
