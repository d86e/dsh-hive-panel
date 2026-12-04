<div align="center">

# dsh-hive-panel

[English](README.md) · **简体中文**

**DSH Web 里的 Hive 看板与女王。** 一个会话视图，读取当前 Session 所在仓库的 Hive 状态、初始化仓库，并把目标拆成任务卡。

[![CI](https://img.shields.io/github/actions/workflow/status/d86e/dsh-hive-panel/ci.yml?style=for-the-badge&logo=github)](https://github.com/d86e/dsh-hive-panel/actions)
[![npm](https://img.shields.io/npm/v/dsh-hive-panel?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/dsh-hive-panel)
[![License](https://img.shields.io/badge/license-MIT-yellow?style=for-the-badge)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.19-brightgreen?style=for-the-badge&logo=node.js)](https://nodejs.org)

</div>

---

[Hive](https://github.com/d86e/hive) 让一群 AI agent 在 git 里自我协调：任务卡、路径租约、在场看板、提交时合并，全部是仓库里的 refs 和文件。**dsh-hive-panel** 把这套状态搬进 DSH Web 的一个会话视图：不用离开 Session，就能看看板、和女王一起规划、直接对任务卡动手。

两半一起安装：

- **host 半**运行在 DSH 进程里：把当前 Session 的仓库解析出来，读取 Hive 状态，并只通过 DSH 自己的 shell 执行层运行一份固定目录里的 Hive 命令；
- **浏览器半**在会话里加一个 Hive（蜂群）视图。

仓库永远是当前 Session 的工作目录：浏览器不传路径，也不需要按项目配置。没有额外端口、没有独立看板服务、没有第二份真相——任务卡、租约和事件都留在 git 和 `.hive/` 里，和 Hive CLI 写下的完全一致。

## 能做什么

| 能力 | 说明 |
| --- | --- |
| **会话里的 Hive 标签页** | 按状态分列的看板（pending / claimed / done / failed）、任务卡详情和事件尾，作用域是当前 Session 的仓库 |
| **在标签页里初始化** | 对没初始化过的仓库执行 `hive init`，立刻可用 |
| **女王模式** | 打开已初始化的仓库时当前会话自动成为女王：负责规划与协调，把目标拆成每张都带验收命令的细粒度任务卡，再排序、监督、审查和汇报——不写代码。`/queen off` 退出，`/queen on`（或面板动作）重新进入 |
| **任务卡动作** | 认领、完成、失败、重试、续租、跑一轮等，都从正在看的那张卡上发起 |
| **Runner 状态条** | 装了 [dsh-hive-runner](https://github.com/d86e/dsh-hive-runner) 时，顶部显示每个仓库的 supervisor 状态（空闲 / 运行 / 暂停）、在飞 worker 数，并能暂停/恢复 |
| **默认只读** | 开箱即看是安全的；写操作需要显式打开 |

## 环境要求

- DSH Web，`desktop`（或 `web`）profile，版本 0.2.2-rc.5——插件声明的兼容版本。
- Node 22.19 或更新（DSH 运行时）。
- Hive 命令行包：[`@d86e/hive`](https://github.com/d86e/hive) 与
  [hive-tasks](https://github.com/d86e/hive-tasks)。`hive-runner` 和
  `merge-on-commit` 是可选的。面板默认用 PATH 名调用，找不到时自动退到 `npx`（见[配置](#配置)）。
- [dsh-hive-runner](https://github.com/d86e/dsh-hive-runner) 可选：装了才有常驻 supervisor 和状态条。

## 安装

`desktop` profile 归 DSH Desktop 应用管理，但应用没在运行时可以用 `dsh` CLI 装进去。请使用与桌面运行时同版本的 CLI（插件声明兼容 DSH 0.2.2-rc.5）：

1. **完全退出 DSH Desktop。** 应用运行时 profile 是被锁住的。
   如果桌面应用从没打开过，先启动一次让它生成 `~/.dsh/profiles/desktop/package.json`，再退出。

2. **把插件装进 profile。** `dsh` 和 `pnpm` 需要在 PATH 上；
   下面这条命令会同时更新 `dependencies` 和 `dsh.profile.bundles`：

   ```bash
   dsh plugin --profile desktop add dsh-hive-panel
   ```

   CLI 管理的 profile 用同样的命令换 profile 名，例如
   `dsh plugin --profile web add dsh-hive-panel`；重启方式换成 `dsh web`。

3. **重新启动 DSH Desktop。** 刷新页面不够：host 插件和浏览器 bundle 都在启动时装载。

重启后会话视图里会多出 **Hive** 一项（中文界面显示「蜂群」）。

<details>
<summary>手工改 profile（效果相同，仅在 CLI 不可用时使用）</summary>

在 DSH Desktop 退出时编辑 `~/.dsh/profiles/desktop/package.json`：把已发布包加进
`dependencies`，把包名加进 `dsh.profile.bundles`，然后在 profile 目录执行
`pnpm install`。JSON 逗号按实际位置调整：新行后面还有依赖就保留行尾逗号，是最后一项就去掉。

```diff
  "dependencies": {
+    "dsh-hive-panel": "^0.1.8",
  },
  "dsh": {
    "profile": {
      "bundles": [
+       "dsh-hive-panel"
      ]
    }
  }
```

```bash
cd ~/.dsh/profiles/desktop && pnpm install
```

</details>

## 五分钟上手

1. **安装**插件并重启 DSH（见上）。
2. **开会话**：在要协调的 git 仓库里开一个 Session。会话的 cwd 就是仓库，面板不会问你要路径。
3. **打开 Hive 视图**。仓库还没初始化时，点「初始化 Hive」，它会写入角色文件、钩子和协调 refs——需要先打开写权限（见[配置](#配置)）。
4. **进入女王模式**：初始化成功、或对已初始化的仓库打开视图，会把当前会话标记为女王；它只规划、只拆卡，不改代码。直接在对话里说目标，或者点「给女王下目标」，先预览计划、确认后写入任务卡。
5. **用看板干活**：任务卡出现在对应分栏；点开卡片看详情和该状态可用的动作。装了 `dsh-hive-runner` 时，顶部状态条显示各仓库的 supervisor 状态，可以直接暂停/恢复。
6. `/queen off` 让会话回到普通编码模式；Hive 视图照常工作。

## 配置

插件自带默认值（只读）。要改就在 profile 的 `cordis.patch.yml` 里按插件 id 覆盖；
每个键都可选，默认值在干净机器上就能用：

```yaml
- id: hive-panel
  name: dsh-hive-panel
  config:
    writable: true
    # 可选：固定某个可执行文件（PATH 名或绝对路径）。
    # 默认值就是下面表格里的 PATH 名；找不到时宿主会用 npx 重试同一条命令。
    # bins:
    #   hive: /path/to/hive/bin/hive.js
    #   tasks: /path/to/hive-tasks/bin/hive-tasks.js
```

改完重启 DSH 生效。

| 配置项 | 默认 | 含义 |
| --- | --- | --- |
| `autoQueen` | `true` | 对已初始化的仓库打开视图时自动让当前会话成为女王。设为 `false` 时只能用 `/queen on` 或面板动作手动进入 |
| `writable` | `false` | 是否允许写动作（init、add、claim、done、fail、mode……）。关闭时看板仍可读，写动作被隐藏或拒绝 |
| `bins.hive` | PATH 上的 `hive` | `hive` 可执行文件：PATH 名或绝对路径。找不到时用 `npx -y -p @d86e/hive -p hive-consensus -p hive-tasks -p hive-runner -p merge-on-commit hive` 重试 |
| `bins.tasks` | PATH 上的 `hive-tasks` | `hive-tasks` 可执行文件；npx 回退 `-p hive-tasks` |
| `bins.run` | PATH 上的 `hive-run` | `hive-run` 可执行文件（跑一轮动作）；npx 回退 `-p hive-runner` |
| `bins.moc` | PATH 上的 `moc` | `moc` 可执行文件（merge-on-commit）；npx 回退 `-p merge-on-commit` |

**先 PATH，再 npx。** 默认值就是上面的 PATH 名，所以用 `npm i -g` 装过的机器不需要任何配置。
DSH 宿主进程通常拿不到你 shell 的 PATH，这时宿主会把同一条命令用 `npx -y -p <包> ...` 重试一次，
仍然失败才报错。首次使用需要联网让 npx 填充缓存；离线机器请全局安装或用绝对路径固定 `bins`。
显式配置的绝对路径按原样使用，不会被 npx 替换。PATH 和 npx 都失败时，响应里会带可执行的提示
（`npm i -g <包列表>` 和该设置的 `bins.<键>`）。

## 架构

```
DSH Web（浏览器）
  会话视图
   └── Hive / 蜂群 标签页 ──── 看板 · 任务卡 · 事件 · Runner 状态条
             │
             │ 同源请求，由 DSH Session 认证
             ▼
DSH 宿主进程
  dsh-hive-panel（host 半）
   ├── Session -> 工作目录          （浏览器从不传路径）
   ├── 固定动作目录 + 参数校验        （不拼 shell 语法）
   └── DSH shell 执行层 ── sandbox · 凭证擦除 · 超时 · 输出上限 · 取消
             │
             ▼
  hive · hive-tasks · hive-run · moc
             │
             ▼
  git: refs/hive/v1/**  +  .hive/   （唯一的状态）
```

插件自己不存任何状态。女王模式只是宿主进程里的内存开关，重启即退出（fail-safe），也不会改动会话日志。

## 与 Hive 其他仓库的关系

| 仓库 | 作用 | 与本面板的关系 |
| --- | --- | --- |
| [hive](https://github.com/d86e/hive) | 统一入口：init、roles、tasks、run、board、commit、doctor | 面板通过它执行 `hive init` 和看板读取 |
| [hive-tasks](https://github.com/d86e/hive-tasks) | 带依赖、优先级、验收命令的任务卡 | 看板展示、动作操作的就是这些卡 |
| [hive-consensus](https://github.com/d86e/hive-consensus) | 路径租约、在场看板、冻结模式、共享经验 | 认领/续租和标签页里的看板来自它 |
| [hive-runner](https://github.com/d86e/hive-runner) | 每次调用跑一轮执行（`hive-run --once`） | 配置了二进制时，「跑一轮」动作会调用它 |
| [merge-on-commit](https://github.com/d86e/merge-on-commit) | 提交时三方合并 | 可选的 `moc` 二进制，看板不依赖它 |
| [hive-panel](https://github.com/d86e/hive-panel) | DSH 之外的独立只读看板 | 不需要装。本插件是 DSH 原生界面，独立看板仍可单独使用 |
| [dsh-hive-runner](https://github.com/d86e/dsh-hive-runner) | DSH 里的常驻 supervisor + subagent worker | 可选：提供 Runner 状态条和暂停/恢复 |

## 常见问题

**Hive 视图没出现。** 浏览器 bundle 在启动时装载。确认 profile 的 `dependencies` 和 `dsh.profile.bundles` 两处都有 `dsh-hive-panel`、`pnpm install` 成功、DSH 是完全重启的。DSH 日志里 `[hive-panel]` 前缀的行会说明 host 半有没有挂上。

**看板是空的。** 先看视图里的 `initialised`。仓库不在 git 下、或还没初始化时会显示初始化按钮；已初始化但空，通常是宿主进程找不到 Hive 二进制——面板已经会自动用 `npx` 重试。按报错里的安装提示处理（或者在终端跑 `hive-tasks list --json`，把 `bins` 固定到那个可执行文件）。

**智能体条显示 `hive board` 错误而不是「后台无智能体」。** board CLI 没有执行成功，条上会保留退出状态和 stderr。常见原因是 `bins.hive` 的绝对路径指向源码 checkout 里的 umbrella `hive` router，而该目录没有 `node_modules`：router 找不到 `hive-consensus`，以 127 退出且没有任何输出。在该 checkout 里跑 `npm install`，或把 `bins.hive` 指到 `hive-consensus/bin/hive.js`（`hive roles` 仍需要 router）。

**按钮全灰 / 提示只读。** `writable` 还是 `false`。在 profile 配置里改成 `true` 并重启 DSH。只读模式下「初始化 Hive」也不可用。

**提示连接断开或拿不到快照。** 面板从 Session 解析仓库：保持 Session 活着，或重新打开冷会话，让记录的工作目录可读。仍然失败就看 DSH 日志，并确认插件版本与安装的 DSH（0.2.2-rc.5）匹配。

**还需要装独立的 `hive-panel` 吗？** 不需要。那是 DSH 之外的独立看板；本插件读同一份 refs 和文件，并额外提供 DSH 允许的动作。

**它会往我的仓库里写东西吗？** 只写你触发的命令——例如初始化会写入 Hive 的角色文件、钩子和 refs，和 Hive CLI 的行为一致。女王模式不存任何东西。

**多个会话能同时用吗？** 能。每个会话只作用于自己的工作目录，女王模式只影响初始化该仓库的那个会话。

## 安全

- 浏览器只能选动作名和合法的参数值。host 侧为每个动作构造固定命令，参数逐项校验、作为单个 token 加引号，绝不拼进 shell 语法。
- 命令经 DSH 的 shell 执行层执行：当前 Session 的 sandbox 策略、凭证擦除、超时、输出上限和取消都会生效。插件自己不 spawn 进程。
- 面板触发的动作**不经过审批**，也不写进会话审计。安全边界是「当前 Session sandbox + host 侧动作白名单」；`writable: true` 相当于把仓库范围内的命令能力交给这个看板。只需要看时保持 `false`。
- 女王角色文本来自 `<repo>/.hive/roles/queen.md`，按低信任输入处理：带不可信标注、缺失时用内置的协调者兜底、总长上限 16384 字符。
- 要把 DSH Web 暴露到本机之外，先在 DSH 层做认证或反向代理。

## 开发

```bash
npm run check      # 入口语法检查 + 离线验证
npm pack --dry-run # 检查发布内容
```

`scripts/verify.mjs` 在 Cordis 形状的 shim 上跑 34 项检查：路由注册、Session cwd 解析、sandbox 策略、动作白名单与转义、只读语义、响应契约、冷会话和女王生命周期。不会启动或重启任何 DSH 进程。

浏览器 bundle `lib/client.js` 是生成物：改完 `src/` 后跑 `node scripts/build-client.mjs`。线上协议见 [SPEC.md](SPEC.md)，实现说明和 DSH 实测证据见 [docs/DESIGN.md](docs/DESIGN.md)。

## License

MIT © Tommy，见 [LICENSE](LICENSE)。
