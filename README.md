# dsh-hive-panel

DSH Web 的第三方「Hive 面板」插件。**不再需要另起 hive-panel 服务，也没有 7717 端口/代理**：
Host 半在 DSH 自己的 `/api` 通道上注册一条同源 Fetch 路由，浏览器半在 Conversation 视图槽里渲染同一个看板。

- 通道：`ctx.connection.fetch.register({ path: '/api/hive' })`（同源、同端口、带 DSH cookie 认证）。
- 执行：面板动作不在 host 里 spawn 进程，而是通过 DSH 执行层
  `ctx.shell.resolve()` → `ctx.shell.execute()`，cwd 由 Session 推导、sandbox policy 由 Session 解析。
- 面板：Conversation 视图 tab `Hive`，每 3 s 轮询当前 Session 的 `/api/hive?op=snapshot&sessionId=…`。
- 女王：`op=action&name=init` 成功且 `refs/hive/v1` 存在时，该 Session 自动进入女王模式
  （system-prompt section，只影响该会话）；`/queen off` 或 `name=queen-off` 退出。

## 接口

```text
GET  /api/hive?op=snapshot&sessionId=<id>          -> { at, repo, initialised, mode, board, tasks, stats, events, writable }
GET  /api/hive?op=actions&sessionId=<id>           -> { writable, actions, repo }
POST /api/hive?op=action&name=<name>&sessionId=<id> (JSON body) -> { ok, code, stdout, stderr }
未知 op -> 400 JSON；sessionId 无法解析（活/冷会话）-> 400。
```

动作白名单：`init add plan claim done fail retry block renew mode learn recall verdict run commit doctor`，
外加主机内的 `queen-off`。参数逐字段校验、以 argv token 严格单引号转义后交给 `bash -c`，从不拼接原始 shell 字符串。

## 安装

在 `~/.dsh/profiles/web/package.json` 加依赖和 bundle（两行）：

```diff
+    "dsh-hive-panel": "link:/Users/admin/Codes/dsh-hive-panel",
+        "dsh-hive-panel"
```

然后 `pnpm install`。手工改 profile 后需要重启 `dsh web`；用内置 Plugins 页面 / `plugin_manager`
安装则通常由 live profile 直接 recompose。详见 [docs/DESIGN.md](./docs/DESIGN.md)。

## 配置

```yaml
- id: hive-panel
  name: "dsh-hive-panel"
  config:
    writable: false          # 默认只读；true 才开放写动作
    bins:                    # 可选：hive / hive-tasks 不在 DSH PATH 时指定绝对路径
      hive: "/Users/admin/Codes/hive-consensus/bin/hive.js"
      tasks: "/Users/admin/Codes/hive-tasks/bin/hive-tasks.js"
      run: "/Users/admin/Codes/hive-runner/bin/hive-run.js"
      moc: "moc"
```

`bins` 属于受信 host 配置，必须是单个可执行 token（PATH 名或绝对路径），不接受浏览器输入。

## 验证

```bash
npm run check   # node --check lib/{index,queen,client}.js + scripts/verify.mjs
node scripts/verify.mjs
```

离线验证用 Cordis 形状 shim 覆盖：Fetch 路由注册、Session cwd、sandbox policy、命令白名单与转义、
只读语义、响应契约、冷会话 cwd、女王激活/隔离/退出。不会启动或重启任何 DSH 进程。

## 结构

- `lib/index.js` — Host 半：`/api/hive` Connection Fetch 路由 + cwd 解析 + DSH shell 执行 + 动作白名单。
- `lib/queen.js` — 女王：每 Session 内存开关、`hive:queen` system-prompt section、`/queen off` 命令。
- `lib/client.js` — 浏览器半（`window.__ModuleLoader__.load`；`conversation.view` 槽 + 共享渲染器）。
- `src/panel.js` — 共享看板渲染器（独立页面与 DSH tab 共用）。
- `cordis.patch.yml` — 插入 host 插件 entry（`writable` / `bins` 配置）。
- `docs/DESIGN.md` — 挂载点、通道、执行层、0.2.2-rc.5 实测差异。
