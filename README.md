# dsh-hive-panel

DSH Web 的第三方「Hive 面板」插件：Host 半提供同源 HTTP 代理，浏览器半在右侧栏注册一个 tab。

- 同源路由：`/hive-panel/api/*` → `http://127.0.0.1:7717/api/*`（GET/POST，JSON 直通）。
- 面板：右侧栏 tab `Hive Panel`，显示 `hive panel: ok` 并探测 `/hive-panel/api/snapshot`。
- 第一次有 Session 时自动打开一次；右侧栏 guide 里也有入口。

## 安装

在 `~/.dsh/profiles/web/package.json` 加依赖和 bundle（两行）：

```diff
+    "dsh-hive-panel": "link:/Users/admin/Codes/dsh-hive-panel",
+        "dsh-hive-panel"
```

然后 `pnpm install`。手工改 profile 后需要重启 `dsh web`；用内置 Plugins 页面 / `plugin_manager` 安装则通常由 live profile 直接 recompose，无需重启。详见 `docs/DESIGN.md`。

## 配置

默认上游 `http://127.0.0.1:7717`。改上游：

```yaml
- id: hive-panel
  name: "dsh-hive-panel"
  config:
    upstream: "http://127.0.0.1:7717"
```

## 验证

```bash
node scripts/verify.mjs
```

## 结构

- `lib/index.js` — Host 半（`ctx.webServer.register` 的 `prefix` 路由 + raw node:http 代理）。
- `lib/client.js` — 浏览器半（`window.__ModuleLoader__.load`，`ctx.sidebarRightTabs` + `sidebar.right.pane.tab`）。
- `cordis.patch.yml` — 插入 host 插件 entry。
- `docs/DESIGN.md` — 模块契约、挂载点、Host 路由 API、重启结论。
