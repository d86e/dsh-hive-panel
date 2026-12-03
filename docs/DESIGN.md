# dsh-hive-panel — 设计说明（实测结论）

本文件把「第三方 DSH Web 插件（host 半 + client 半）」的契约、挂载点、Host 路由 API 和安装/重启结论固定下来。所有结论都从本机打包产物和 `~/.dsh/profiles/web/node_modules/@xmanrui/dsh-im` 这个已安装的第三方插件核对过；不是猜的。

目标目录：`/Users/admin/Codes/dsh-hive-panel`。

## 1. 交付物

| 文件 | 作用 |
| --- | --- |
| `package.json` | `dsh.bundle.patch`、`dsh.client.platform: "web"`、`dsh.client.inject`、`exports["."]`、`exports["./client"]` |
| `cordis.patch.yml` | `- insert: [{ id: hive-panel, name: dsh-hive-panel }]` |
| `lib/index.js` | Host 半：Cordis 插件，注册同源 `/hive-panel/api` 前缀路由并转发到 hive-panel |
| `lib/client.js` | 浏览器半：`window.__ModuleLoader__.load({ id, factory })`，注册右侧栏 tab 类型与 tab body |
| `scripts/verify.mjs` | 语法、ModuleLoader shim、client 注册、body 渲染、真实 HTTP 代理 GET/POST 测试 |
| `docs/DESIGN.md` | 本文件 |

## 2. Client 插件的模块契约

### 2.1 入口与加载

浏览器半是一个**手写的 CJS-in-factory 模块**，入口必须是：

```js
window.__ModuleLoader__.load({
  id: 'dsh-hive-panel',            // 必须等于 package.json 的 name
  factory: (require) => {
    const React = require('react')
    return { name, apply, inject }  // 返回值就是模块 exports
  },
})
```

Host 端 `dsh-client-modules` 会扫描已启用的 Loader entry，读取该包的 `dsh.client` 声明，把 `exports["./client"]` 指向的 bundle 挂到 `/plugins/<package>/client.js`，并把 boot graph 注入 `window.__DSH_BOOT__`；浏览器只加载声明过的 bundle。

实测要点（来自 `@deepseek-ai/dsh-client-modules/src/client/system.ts` 与 `manifest.ts`）：

- 脚本执行时**只注册 factory**，不执行插件代码；factory 在第一次 `import`/`require` 时才物化，且只物化一次（`loadCache`）。
- `factory(require)` 的**返回值**就是模块 exports，不需要 `module.exports`；goal 等官方包写成 `return module.exports` 只是打包器习惯。
- `id` 必须与包名一致：Host 端的模块图行、`/plugins/<package>/client.js`、bundle 注册的 id 是同一个键。写成子路径或别名会导致 “duplicate factory” 或 “missed the module table”。
- 同一份 bundle 在未 `invalidate` 的情况下执行两次会抛 `duplicate factory registration`，所以不要把 `load` 放进会被重复执行的脚本。

### 2.2 `require` 能拿到什么

`require` 的解析顺序（`makeRequire()`）：

1. **平台 seed 表**（shell 在 `window.__DSH_BOOT__` 之前冻结的表）。本机前端 bundle 里实际的值：
   `react`、`react/jsx-runtime`、`react-dom`、`react-dom/client`、`@deepseek-ai/cordis`、`zod`、`@tanstack/react-virtual`、`@deepseek-ai/dsh-client-store`、`@deepseek-ai/dsh-client-ui-slots`、`@deepseek-ai/dsh-client-ui-primitives`、`@deepseek-ai/dsh-client-ui-dockkit`。
   （证据：`@deepseek-ai/dsh-web-frontend/dist/assets/index-Ciz7DZxv.js` 中的 `qJ()` 返回的静态表。）
2. 已经物化的模块缓存。
3. 已经注册 factory 的 boot graph 行（包名，或 `<包名>/client`，两者等价）。
4. 其它一律抛错：`require("x") missed the module table`。

所以本插件只 `require('react')`，不需要 `dsh.client.external`。如果 require 了非 seed 的第三方包，必须在 `dsh.client.external` 里精确声明，并确保模块图里有对应行。

`require` 上还有两个扩展：`require.asset(reference)`（包资源 URL）和 `require.async(spec)`（包内 chunk）；本插件都没用。

### 2.3 `dsh.client.inject` 与 Cordis `inject` 的区别

这是最容易混的一点：

| 字段 | 位置 | 含义 | 本包取值 |
| --- | --- | --- | --- |
| `dsh.client.inject` | `package.json` 的 `dsh.client` | **模块图顺序**：这些包的 browser bundle 必须先到达、factory 先注册；不表示服务依赖。 | `["@deepseek-ai/dsh-client-ui-sidebar-right"]` |
| `inject` | `lib/client.js` 导出的 Cordis 插件对象 | **Cordis 服务依赖**：这些服务都提供后 `apply` 才会被调用；缺一个就一直 pending。 | `["slots", "sidebarRightTabs", "sidebarRight"]` |
| `dsh.client.platform` | `package.json` 的 `dsh.client` | 只允许 `"web"`；Host 的 client-modules 扫描并把它编进 boot graph。 | `"web"` |

`apply(ctx)` 的时机：dsh-client-modules 的 Host 半把 Loader 条目编成 `window.__DSH_BOOT__`；浏览器 shell 的 Cordis Loader 导入我们的模块，把 exports 当插件；Cordis 等 `inject` 的服务全部就绪，创建 fiber，然后调用 `apply(ctx)`。因此 `apply` 里可以安全读 `ctx.slots` / `ctx.sidebarRightTabs` / `ctx.sidebarRight`。

`ctx.effect(fn, label)` 把注册绑定到插件 fiber 的生命周期：返回的 disposer 在插件卸载/热重载时执行。本插件三个注册都放在 `ctx.effect` 里。

## 3. 面板挂载点（结论：右侧栏 tab 类型，不是普通 slot）

`@deepseek-ai/dsh-client-ui-sidebar-right` 的 README “Extension seats” 给出的公开路径是**两阶段注册**；本插件完全走公开路径，没有碰 Sidebar 的 store 或内部结构。

### 3.1 第一阶段：注册 tab 类型

```js
ctx.sidebarRightTabs.register({
  id: 'dsh-hive-panel',        // 实现身份，全局唯一；也是 body 的 key
  kind: 'hive-panel',          // 页面类型；ctx.sidebarRight.openTab('hive-panel') 用它
  title: () => 'Hive Panel',   // 打开时捕获的 tab 标题；之后可由 title seat 覆盖
  guide: [{                    // 可选：让它在右侧栏 guide/add 面板里可见
    id: 'hive-panel',
    order: 50,
    title: () => 'Hive Panel',
    description: () => '...',
  }],
})
```

返回值是 disposer。id 重复会抛；同一 kind 的 `builtin` 与 `extension` 可以共存，`fallback` 不能和其它撞。本插件不声明 `patterns`，所以是 page type，只能按 kind 打开。

### 3.2 第二阶段：注册 tab body

```js
ctx.slots.inject('sidebar.right.pane.tab', () =>
  ctx.slots.register({
    name: 'sidebar.right.pane.tab',
    key: 'dsh-hive-panel',      // 必须等于定义的 id
  }, HivePanelBody)
)
```

为什么必须 `ctx.slots.inject` 包一层：`sidebar.right.pane.tab` 是 sidebar-right 插件在 `rightbar.session` 的 `children` 里声明的 keyed slot；在它被声明前 `ctx.slots.register` 会抛 `slot "sidebar.right.pane.tab" is not declared`。`slots.inject(name, cb)` 会等声明出现后执行 cb，并返回可释放的订阅。

Body 收到的 props 由 slot runtime 注入：`useTabInfo`、`sessionId`、`actions`、`renderSlot` 等；本占位面板不使用它们，只渲染静态 UI，因此不注册额外 `inject`。实测 slot runtime 的 `register()` 对 `inject` 是可选字段（`...options.inject === undefined ? {} : {inject: ...}`）。

可选的 title seat 是 `sidebar.right.pane.tab.title`，本插件不注册，所以 chip 显示定义里 `title()` 捕获的文本。

### 3.3 打开面板

```js
ctx.sidebarRight.openTab('hive-panel')
```

`openTab` 属于导航控制器 `ctx.sidebarRight`，会复用/聚焦已存在的同 kind 页面 tab，并展开侧栏。注意：

- `openTab` 调 `require()`，没有 mounted session surface 时会抛 `sidebarRight: no session surface is mounted`。所以**不能在 apply 顶层直接调用**。
- 正确做法：订阅 `ctx.sidebarRight.mounted`（`ObservableSnapshot<SessionId | undefined>`，有 `getSnapshot()` / `subscribe()`），等有 session 再调用。
- 本插件在第一次 mounted 后自动打开一次（每个页面加载最多一次），失败时 100ms 重试；用户之后手动关闭不会被强行重开。

如果目标 DSH 版本没有 `sidebarRightTabs`，README 说明的退路是 `ctx.slots` 的整块 slot（例如 `conversation.input.dock` / `settings.section`），但本机版本（0.2.2-rc.5）已提供右侧栏 tab 注册，且 `ui-sidebar-documentpreview` 就是外部包走同一路径的活例。

## 4. Host 路由 API（结论：`ctx.webServer.register`）

### 4.1 服务来源

DSH Web 的 HTTP server 由 `@deepseek-ai/dsh-host-webserver` 提供，Cordis 服务名是 `webServer`。Host 插件用：

```js
export const inject = ['webServer']
```

或（动态注入）：

```js
ctx.inject(['webServer'], (ctx) => { ... })
```

### 4.2 为什么不是 `ctx.router` / `ctx.server` / `dsh-api-gateway`

实测搜索结论：

- 本机 0.2.2-rc.5 的 packages 里**没有**供普通插件使用的 `ctx.router` / `ctx.server`；DSH 不是 Express，也没有 `app.get()`。`@deepseek-ai/dsh-api-gateway` 是 Typert RPC 网关（Host 服务 `ctx.typertGateway`，浏览器 `ctx.remote`），它把 RPC 请求挂到 Connection 的共享 `/api` FetchHandler 上，未认领的请求返回 404；它不是给业务插件注册任意 HTTP 路径的 router。
- 真正的 HTTP server 是 `@deepseek-ai/dsh-host-webserver`，Cordis 服务名 `webServer`，API 是 `ctx.webServer.register(route)`。dsh-im 的 Host 半也用它注册 `/api/dsh-im/delivery/messages`（`kind: 'exact'`）。

因此本插件用 `ctx.webServer.register({ kind: 'prefix', path: '/hive-panel/api', handler })`，而不是 `ctx.router` / `ctx.server`。

### 4.3 注册路由

确切签名（`@deepseek-ai/dsh-host-webserver/src/index.ts`）：

```ts
interface WebRoute {
  kind: 'exact' | 'prefix'
  path: string   // 绝对路径，无尾斜杠
  handler: (req: node:http.IncomingMessage, res: node:http.ServerResponse) => void | Promise<void>
}

interface WebResourceRoute {
  kind: 'exact' | 'prefix'
  path: string
  resource: (request: Request) => Response | Promise<Response>
}

register(route: WebRoute | WebResourceRoute): () => void
```

匹配规则：**exact 全表优先 → 最长 prefix → fallback**。prefix `p` 匹配 `p` 本身和 `p/<anything>`。重复的 `(kind, path)` 会抛错。`register()` 返回 disposer；本插件把它放在 `ctx.effect` 里，插件卸载时自动摘掉路由。

注意：**原始 `webServer` 路由不会自动经过 Connection 的浏览器 cookie 认证**。DSH 自带的 inspector 插件在它的 prefix 路由里显式调用 `ctx.connection.authorizeIndex(req, res)` 才保护了页面。本插件的 `/hive-panel/api` 代理没有加这层认证，保持为一个纯同源 API 代理；安全性依赖 DSH Web 默认只绑 `127.0.0.1`。若要公网暴露 DSH Web，必须自行加认证。

**为什么用 `handler` 而不是 `resource`：** `resource` 只接受 `GET`/`HEAD`，其它方法直接 405，且 `resource` 拿的是 Fetch `Request`；本需求要代理 `POST`，所以必须用 raw `node:http` 的 `handler(req, res)`。

本插件的注册：

```js
ctx.effect(() => ctx.webServer.register({
  kind: 'prefix',
  path: '/hive-panel/api',
  handler,
}), 'hive-panel: same-origin proxy route')
```

### 4.4 代理行为

`<method> /hive-panel/api/<rest>?<query>` → `http://127.0.0.1:7717/api/<rest>?<query>`；method 原样转发，需求中的 GET/POST 都已覆盖。

- 默认上游：`http://127.0.0.1:7717`（`DEFAULT_UPSTREAM`）。
- 配置键：`upstream`（也接受 `hivePanelUrl` / `baseUrl` / `url` / 裸字符串）；`timeoutMs` 默认 30000。
- 保留 method、query、请求体、`content-type` 等端到端头；去掉 hop-by-hop 头（`connection`、`transfer-encoding`、`upgrade` 等），`host` 改成上游 host。
- **不转发浏览器的 `cookie`**（避免把 DSH 会话 cookie 泄露给 hive-panel）；`authorization` 等业务头保留。
- 上游不可达/超时返回 `502` + JSON `{ error: "hive-panel-upstream-unavailable", upstream, ... }`；响应仍然走 raw pipe，JSON 直通。
- 上游的 `statusCode`、`statusMessage`、响应头（去掉 hop-by-hop）原样写回。
- 路由只认 `/hive-panel/api` 与其子路径；其它路径交回 DSH 的 exact/prefix/fallback 链（不会吞掉 `/api` 或 SPA 路由）。

### 4.5 配置

默认值即可工作；要改上游，在 profile 的 `cordis.patch.yml` 里按 entry id 覆盖：

```yaml
- id: hive-panel
  name: "dsh-hive-panel"
  config:
    upstream: "http://127.0.0.1:7717"
    timeoutMs: 30000
```

（只有 `id` 的 override 不会重新插入；`name` 是模块断言，建议保留。）

## 5. 安装步骤（两行 diff）

`~/.dsh/profiles/web/package.json` 需要两处改动：

```diff
   "dependencies": {
     "@xmanrui/dsh-im": "^5.7.0",
+    "dsh-hive-panel": "link:/Users/admin/Codes/dsh-hive-panel",
     "dsh-hive-runner": "link:/Users/admin/Codes/dsh-hive-runner"
   },
   "dsh": {
     "profile": {
       "bundles": [
         "@deepseek-ai/dsh-base",
         "@deepseek-ai/dsh-web-app",
         "@deepseek-ai/dsh-experimental-agent-team-profile",
         "@deepseek-ai/dsh-experimental-auto-review",
         "@deepseek-ai/dsh-experimental-schedule-bundle",
         "@xmanrui/dsh-im",
+        "dsh-hive-panel"
       ]
     }
   }
```

然后 `pnpm install`（profile 目录，`nodeLinker: hoisted`）。

也可以用内置 Plugins 页面 / `plugin_manager` 的安装操作，目标填 `/Users/admin/Codes/dsh-hive-panel`（source Web 会转成 `link:<绝对路径>`）；它会把同样的依赖和 bundles 改动写进 profile。

## 6. 装完要不要重启 dsh web？

**分情况，结论如下：**

1. **手工改 `package.json` / `cordis.patch.yml`（本仓库当前方式）：需要重启 `dsh web`。** 运行中的 Host 在启动时读取 profile 的 bundles/patches 并组成 Loader 树；磁盘上的新 bundle 行不会自动变成运行中的 entry。仅刷新浏览器页面不够（入口是 Host 编进 `window.__DSH_BOOT__` 的）。
2. **通过内置 Plugins 页面或 `plugin_manager` 工具安装/启用：通常不需要重启。** 本机 web 组合无条件挂了 `client-hmr` row（`@deepseek-ai/dsh-web-app/cordis.patch.yml` 第 222 行附近），plugin-manager README 明确说 “A live profile recomposes”；bundle 选择/安装会在运行中 recompose 并加载新的 Host entry 与 client bundle。若该操作的结果里出现 `restart-required`（例如 no-hmr 或更新覆盖），才需要重启。
3. **只改 `lib/client.js` 的 UI 代码：不需要重启 Host。** 已有插件的情况下，`dsh-client-hmr` 会在 bundle 被重建后热替换；但要有重建 watcher（`pnpm run dev:web`）或插件管理器的重试/重新加载。若 Host entry 还没加载（第一次安装），仍按第 1/2 条。

本会话硬约束是不重启 `/Applications/DeepSeek Harness.app` 的 dsh web（端口 58182），所以本次只交付可安装包 + 离线验证；**真正挂到当前页面上，需要主 agent 在允许的时机重启一次，或用 plugin_manager 安装让 live profile 自行 recompose。**

## 7. 验证（已跑通）

```bash
cd /Users/admin/Codes/dsh-hive-panel
node scripts/verify.mjs
# 14 checks passed
```

覆盖：

- `node --check lib/index.js` / `lib/client.js`。
- `window.__ModuleLoader__.load({ id, factory })` shim；factory 返回 `{ apply, inject }`。
- `apply(fakeCtx)` 注册 `sidebarRightTabs` 类型与 `sidebar.right.pane.tab` body（key = `dsh-hive-panel`）。
- body 渲染结果包含 `hive panel: ok`。
- mounted 后自动 `openTab('hive-panel')`。
- 真实 `node:http` 假上游 + 假 webServer：`GET /hive-panel/api/snapshot` 返回 200 JSON，`POST /hive-panel/api/echo` 返回 201 且 body 保留，非前缀路径不被吞。
- 额外一次性实测（未写进 verify，避免依赖运行中的服务）：用默认配置 `http://127.0.0.1:7717` 起一个临时 web server，`GET /hive-panel/api/snapshot` 命中真实 hive-panel，返回 `200`、`application/json`、3432 bytes（2026-12-03 实测）。

## 8. 风险与未验证点

- **未在真实 DSH Web 页面里跑过**（因为禁止重启 58182 上的进程）。client 端是靠公开 API 文档 + 官方 `ui-sidebar-documentpreview` 的源码交叉验证的；如果该版本 slot runtime 对 body props 有额外要求，首次加载可能需要在浏览器控制台看 `data-hive-panel` 是否出现。
- **自动打开**：插件在第一个 mounted session 上自动 openTab；若用户不希望自动弹出，删掉 `autoOpen` 那个 `ctx.effect` 即可，guide 里仍可手动打开。
- **Host 路由全局唯一**：`/hive-panel/api` 若已被别的插件注册会抛 duplicate；改 `HIVE_API_PREFIX` 即可。
- **代理是未加认证的同源透传**：任何能访问 DSH Web 的人都能访问 hive-panel 的 `/api/*`。hive-panel 应只绑 `127.0.0.1`；不要把 DSH Web 暴露到不可信网络。
- **上游地址是 Host 侧配置**，不会下发给浏览器；浏览器只请求同源 `/hive-panel/api`。
- **npm 发布**：包目前用 `link:` 安装；若改成 registry 发布，`files` 已包含 `lib`、`docs`、`cordis.patch.yml`，但 `dsh.client.inject` 里引用的包必须是 profile 中已存在的 client 包。

## 9. 参考证据（本机）

- `@deepseek-ai/dsh-host-webserver/README.md` — “Registering routes” 章节；`src/index.ts` 的 `WebRoute` / `register()` / 匹配顺序。
- `@deepseek-ai/dsh-client-ui-sidebar-right/README.md` — “Extension seats” 章节；`src/client/tab-registry.ts` 的 `SidebarRightTabDefinition`；`src/client/contract/slots.ts` 的 slot 声明；`src/client/service.ts` 的 `openTab` / `require`。
- `@deepseek-ai/dsh-client-modules/README.md` — “Declaring a client plugin” 与 lazy-CJS 模型；`src/client/system.ts` / `manifest.ts` 的 factory/require 解析。
- `@deepseek-ai/dsh-web-frontend/dist/assets/index-Ciz7DZxv.js` — 平台 seed 表与 `__ModuleLoader__` facade。
- `~/.dsh/profiles/web/node_modules/@xmanrui/dsh-im/lib/client.js` — 第三方 `__ModuleLoader__.load` 包装；`lib/index.js` — `ctx.webServer.register({ kind: 'exact', path, handler })` 的真实用法。
