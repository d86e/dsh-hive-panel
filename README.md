# dsh-hive-panel

DSH Web 会话右侧的「Hive」/「蜂群」标签页：读当前会话所在仓库的 Hive 状态，可以初始化仓库、看看板、给女王下目标。

- 仓库 = 会话的 cwd。浏览器不传路径，host 从活会话（或冷会话的持久化记录）解析。
- 看板是 DSH 上的一条同源路由 `/api/hive`，没有独立服务、没有 7717 端口，也不需要装 `hive-panel`（那是给 DSH 之外用的独立看板）。
- 所有 Hive 命令都通过 DSH 的命令执行层（`ctx.shell`）执行，遵循当前会话的 sandbox 策略和固定动作白名单。
- 初始化成功后当前会话进入女王模式：只拆卡，不写代码；`/queen off` 退出。

## 安装

面向 **desktop profile**（DSH Desktop 应用启动的那个 profile）。它被 Electron 独占——`dsh plugin --profile desktop ...` 会直接报：

```text
error: profile "desktop" is managed exclusively by the Electron application
```

所以只能手工改 profile 的两处，再装依赖、再重启应用。

1. 编辑 `~/.dsh/profiles/desktop/package.json`：

```diff
   "dependencies": {
+    "dsh-hive-panel": "link:/Users/you/Codes/dsh-hive-panel",
   },
   "dsh": {
     "profile": {
       "bundles": [
+        "dsh-hive-panel"
       ]
     }
   }
```

`link:` 后面写这个插件在本机的绝对路径；`bundles` 里加包名，host 插件和浏览器 bundle 才会一起装载。JSON 逗号按实际位置调整：新行后面还有依赖就保留行尾逗号，是最后一项就去掉。

2. 在 profile 目录安装依赖：

```bash
cd ~/.dsh/profiles/desktop
pnpm install
```

3. 完全退出并重新打开 DSH Desktop。刷新页面不够：host 插件和浏览器 bundle 都在启动时装载。

装好后，会话的标签栏会多出「Hive」（中文界面「蜂群」）。

## 配置

插件自带默认配置（`writable: false`）。要改就在你的 profile 的 `cordis.patch.yml`（用户 patch 层）里按 id 覆盖：

```yaml
- id: hive-panel
  name: dsh-hive-panel
  config:
    writable: true
    bins:
      hive: /Users/you/Codes/hive-consensus/bin/hive.js
      tasks: /Users/you/Codes/hive-tasks/bin/hive-tasks.js
      run: /Users/you/Codes/hive-runner/bin/hive-run.js
      moc: /Users/you/Codes/merge-on-commit/bin/moc.js
```

改完也要重启。

- `writable`：默认 `false`（只读）。只读时看板还能看，但初始化、新建、认领、完成、失败、重试、给女王下目标这些写操作都会被拒或直接不显示；改成 `true` 才开放。第一次使用要从面板初始化仓库，就必须先开它。
- `bins`：`hive` / `hive-tasks` / `hive-run` / `moc` 四个命令的路径。省略时用 PATH 上的同名命令；DSH 宿主进程的 PATH 往往没有这些命令，找不到就会 `command not found`（快照还返回，但看板是空的、动作直接失败）。建议一律写绝对路径。

## 用法

1. 在要用的仓库里开一个会话（会话 cwd 是仓库根，或仓库内的目录）。
2. 打开「Hive」/「蜂群」标签页。没初始化过的仓库会显示「初始化 Hive」按钮；点它执行 `hive init`，写角色文件、hooks 和 refs。
3. 初始化成功后，当前会话进入女王模式：界面会提示输入已交给女王。女王只把目标拆成任务卡，不写代码、不提交；其他会话不受影响。
4. 给女王下目标：直接在对话里说目标；或者点「给女王下目标」，先「预览计划」，确认后「写入任务」。
5. 看板：任务按 pending / claimed / done / blocked / failed 分列，点卡片看详情和可用动作；装了 `dsh-hive-runner` 时，顶部还会显示 supervisor 各仓库的状态（暂停的仓库可以直接点「恢复」）。
6. `/queen off` 退出女王模式（只影响当前会话）；标签页和看板照常。

## 排错

**拿不到快照 / 标签页显示「连接断开」**：打开浏览器 DevTools 的 Network，看 `GET /api/hive?op=snapshot&sessionId=...`：

- `400`（`hive/invalid-argument` / `hive/session-unknown` / `hive/cwd-unavailable`）：sessionId 缺失或解析不到（会话已关闭且没有持久化记录，或标签页没拿到会话 id）。换一个活着的会话再试。
- `200` 但 `board` / `tasks` 为空：先看 `initialised`。`false` = 仓库还没初始化；`true` 但空 = 先确认 `bins` 能跑（在终端执行 `hive-tasks list --json`），也可能只是仓库里还没有任务卡。
- 仓库不是 git：`initialised` 会是 `false`，初始化也会失败；先在仓库里 `git init`。

**标签页不出现或空白**：

- 确认 profile 的 `dependencies` 和 `bundles` 两处都改了、`pnpm install` 成功、DSH Desktop 是完全重启；
- 在 Network 里看 `/api/hive` 是否 `404`：整条路由不存在 = host 插件没挂载（常见原因是 DSH 版本不匹配，或 DSH 里缺命令执行服务）。DSH 日志里会有 `[hive-panel]` 前缀；
- 浏览器端 bundle 依赖当前 DSH 的会话视图和语言模块；升级 DSH 后先在仓库跑 `npm run check`，再重启。

**按钮全灰 / 提示只读**：`writable` 还是 `false`。在 profile 配置里改成 `true` 并重启。只读模式连「初始化 Hive」也点不了。

## 安全

- 浏览器只能选动作名、填参数。每个动作对应一条固定的 argv；参数逐项校验（id、agent、ttl、sha、数字范围、字符串长度、NUL），合法值也只作为单个参数加引号，不会拼成 shell 字符串。
- 命令经 DSH 的命令执行层（`ctx.shell`）执行：当前会话的 sandbox 策略、凭证擦除、超时、输出上限和取消都会生效；插件自己不 spawn 进程。
- 面板触发的动作**不经过审批**，也不写进会话审计。安全边界就是「当前会话 sandbox + host 侧固定白名单」；`writable: true` 相当于把仓库范围内的命令能力交给这个看板。不需要时保持 `false`；要把 DSH Web 暴露到公网，先在 DSH 层面做认证或反向代理。

## 接口

```text
GET  /api/hive?op=snapshot&sessionId=<id>          -> { at, repo, initialised, mode, board, tasks, stats, events, writable }
GET  /api/hive?op=actions&sessionId=<id>           -> { writable, actions, repo }
POST /api/hive?op=action&name=<name>&sessionId=<id> (JSON body) -> { ok, code, stdout, stderr }
未知 op -> 400 JSON；sessionId 无法解析（活/冷会话）-> 400。
```

动作白名单：`init add plan claim done fail retry block renew mode learn recall verdict run commit doctor`，外加只在本机内存里生效的 `queen-off`。

## 结构

- `lib/index.js` — host 半：`/api/hive` 同源路由 + 会话 cwd 解析 + 命令执行层 + 动作白名单。
- `lib/queen.js` — 女王：按会话的内存开关、`hive:queen` system-prompt section、`/queen off` 命令。
- `lib/client.js` — 浏览器半（`window.__ModuleLoader__.load`；会话视图的标签页 + 共享渲染器）。
- `src/panel.js` — 共享看板渲染器（独立页面与 DSH 标签页共用）。
- `cordis.patch.yml` — 插入 host 插件 entry（`writable` / `bins` 配置）。
- `docs/DESIGN.md` — 挂载点、通道、执行层、0.2.2-rc.5 实测差异。

## 验证

```bash
npm run check   # node --check lib/{index,queen,client}.js + scripts/verify.mjs
```

离线验证用 Cordis 形状 shim 覆盖：Fetch 路由注册、会话 cwd、sandbox 策略、命令白名单与转义、只读语义、响应契约、冷会话 cwd、女王激活/隔离/退出。不会启动或重启任何 DSH 进程。
