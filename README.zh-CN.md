<div align="center">

# dsh-hive-panel

[English](README.md) · **简体中文**

**DSH Web 里的 Hive 看板与女王。** 一个会话视图，读取当前 Session 所在仓库的 Hive 状态、初始化仓库，并把目标拆成任务。

[![CI](https://img.shields.io/github/actions/workflow/status/d86e/dsh-hive-panel/ci.yml?style=for-the-badge&logo=github)](https://github.com/d86e/dsh-hive-panel/actions)
[![npm](https://img.shields.io/npm/v/dsh-hive-panel?style=for-the-badge&logo=npm&color=cb3837)](https://www.npmjs.com/package/dsh-hive-panel)
[![dsh-plugin](https://img.shields.io/badge/dsh--plugin-4D6BFE?style=for-the-badge)](https://github.com/topics/dsh-plugin)
[![License](https://img.shields.io/badge/license-MIT-yellow?style=for-the-badge)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D22.19-brightgreen?style=for-the-badge&logo=node.js)](https://nodejs.org)

</div>

---

[Hive](https://github.com/d86e/hive) 让一群智能体在 git 里自我协调：任务、路径公告（同时写入）、在场看板、提交时合并，全部是仓库里的 refs 和文件。**dsh-hive-panel** 把这套状态搬进 DSH Web 的一个会话视图：不用离开 Session，就能看看板、和女王一起规划、直接对任务动手。

两半一起安装：

- **host 半**运行在 DSH 进程里：把当前 Session 的仓库解析出来，读取 Hive 状态，并只通过 DSH 自己的 shell 执行层运行一份固定目录里的 Hive 命令；
- **浏览器半**在会话里加一个 Hive（蜂群）视图。

仓库永远是当前 Session 的工作目录：浏览器不传路径，也不需要按项目配置。没有额外端口、没有独立看板服务、没有第二份真相——任务、认领和事件都留在 git 和 `.hive/` 里，和 Hive CLI 写下的完全一致。

## 一眼看清

![Hive 面板预览](docs/hive-panel.svg)

*DSH 对话里的 Hive 标签页：泳道看板、女王对话与输入框（布局示意）。*

| | |
| --- | --- |
| **安装** | `dsh plugin --profile desktop add 'dsh-hive-panel@^2.1.4'`——常驻 supervisor 已包含在内；不需要第二个包，也不用改 profile 文件 |
| **支持的 profile** | `desktop`（DSH Desktop）和 CLI profile（如 `web`）；宿主端与渲染端一起发布 |
| **许可证** | MIT |
| **权限** | 通过 DSH 的 shell seam 运行固定的 Hive 命令集，只作用于 Session 所在仓库（git ref、`.hive/`）；不开额外端口、不起 sidecar、浏览器不传路径；任务动作与设置需显式开启 `writable` |
| **兼容性** | DSH 0.2.2-rc.5；Node ≥ 22.19；新渲染端在旧宿主上会优雅降级 |

## 能做什么

| 能力 | 说明 |
| --- | --- |
| **会话里的 Hive 标签页** | 四个任务分栏（待办 / 进行中 / 已完成 / 失败）、标题栏的智能体计数、事件抽屉和任务详情，作用域是当前 Session 的仓库 |
| **在标签页里初始化** | 对没初始化过的仓库执行 `hive init`，立刻可用 |
| **女王模式** | 打开已初始化的仓库时当前会话自动成为女王：负责规划与协调，把目标拆成每条都带验收命令的细粒度任务，再排序、监督、审查和汇报——不写代码。注入的契约还禁止她自己实现工作（禁止 `subagent`/`subagent_fork`/`subagent_claude_code` 或任何直接执行工具）：目标只转成 Hive 任务，由 supervisor 派发。工具栏徽标显示女王是否已接管。`/queen off` 退出，`/queen on` 或提示里的「让女王接管」重新进入 |
| **任务动作** | 在任务详情里认领、完成、标记失败、重试、删除；在工具栏新建任务、给女王设目标、暂停/恢复认领 |
| **任务详情** | ID、角色、状态和文件范围，以及最近一次执行：输出、「同时写入」公告和读取的经验条数。**打开智能体对话** 在 DSH 能跳转时直接切到该智能体的会话 |
| **设置** | 工具栏齿轮打开按角色的并发上限（0–999，0 表示暂停该角色）和角色管理（新增角色可带适配器、模型和职责描述；可删除角色） |
| **归档动作** | 设置 → 其他通过 `hive gc --archive --before <ISO> --keep-events-mb 4` 归档已终结任务（默认 90 天，1–3650），并报告归档任务数与事件字节数；claimed 任务不受影响 |
| **Supervisor 状态** | 随包附带的 supervisor 会显示当前仓库的 supervisor 状态（空闲 / 运行中 / 退避 / 已暂停）、运行中的智能体数，暂停时可点「恢复」 |
| **分布式节点视图** | supervisor 报告对端节点（中心星型模式）时，supervisor 状态条上每个节点一个圆点——在线绿色、离线灰色——并带「N 节点」标签；tooltip 逐个列出节点名、在线状态与任务数 |
| **一键无痕模式** | 设置对话框的「其他」分区可为当前仓库启用无痕模式：执行 `hive init --stealth`，然后列出已排除与已跳过的路径。需要 `writable` |
| **默认只读** | 开箱即看是安全的；写操作（包括设置里的写入）需要显式打开 |

## 环境要求

- DSH Web，`desktop`（或 `web`）profile，版本 0.2.2-rc.5——插件声明的兼容版本。
- Node 22.19 或更新（DSH 运行时）。
- **不需要全局安装。** 本包把 `@d86e/hive`、`hive-tasks`、`hive-runner`、
  `hive-consensus`、`merge-on-commit` 声明为依赖，干净 profile 里直接用随包副本；
  如果 PATH 上有全局安装（或已更新），以 PATH 为准；两者都没有时用 `npx` 兜底
  （见[配置](#配置)）。
- 常驻 supervisor 随本包附带：提供
  supervisor 状态指示和按角色的并发上限设置。

## 安装

`desktop` profile 归 DSH Desktop 应用管理。请在应用退出时使用 DSH Desktop 自带的
`dsh` 命令：这个载体可以管理保留的 `desktop` profile，而另外通过 npm 安装的
`dsh` 会拒绝该 profile。插件声明兼容 DSH 0.2.2-rc.5。

1. **完全退出 DSH Desktop。** 应用运行时 profile 无法修改。
   如果桌面应用从没打开过，先启动一次让它生成 `~/.dsh/profiles/desktop/package.json`，再退出。

2. **把插件装进 profile。** `dsh` 需要在 PATH 上；Desktop 载体自带它使用的包管理器。
   下面这条命令会同时更新 `dependencies` 和 `dsh.profile.bundles`：

   ```bash
   dsh plugin --profile desktop add 'dsh-hive-panel@^2.1.4'
   ```

   CLI 管理的 profile 用同样的命令换 profile 名，例如
   `dsh plugin --profile web add 'dsh-hive-panel@^2.1.4'`；重启方式换成 `dsh web`。

   `desktop` profile 归 Electron 应用独占：npm 安装的 `dsh` 会拒绝并报
   `profile "desktop" is managed exclusively by the Electron application`。要用 DSH Desktop
   自带的 CLI（macOS）：

   ```bash
   "/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" \
     plugin --profile desktop add 'dsh-hive-panel@^2.1.4'
   ```

3. **重新启动 DSH Desktop。** 刷新页面不够：host 插件和浏览器 bundle 都在启动时装载。

显式写 `@^2.1.2` 是有原因的：pnpm 默认 `minimumReleaseAge` 会挡掉发布不满 24 小时的版本，
刚发版时只写包名可能解析到旧版本。写当前范围能保证一键安装拿到新版本，之后
`dsh plugin update dsh-hive-panel` 仍可在 2.x 内升级。

### 从 2.0.x 升级

2.1.0 之前安装的 profile 没有内置 supervisor：设置里会提示取不到 supervisor、角色列表为空。
先完全退出 DSH Desktop，然后：

1. 运行 `dsh plugin --profile desktop add 'dsh-hive-panel@^2.1.4'`（有更新版本就提高范围）。
2. 如果 `~/.dsh/profiles/desktop/cordis.patch.yml` 里还有旧的独立 `hive-runner` 插件条目，
   删掉它——现在由面板自己挂载 supervisor，保留会重复加载。
3. 启动 DSH Desktop，打开仓库（面板提示初始化就点初始化）。

DSH 插件管理器的更新按钮同样受 pnpm release-age 限制，发版当天可能显示「已是最新」；
上面的显式 add 是可靠路径，之后用 `dsh plugin update dsh-hive-panel` 保持更新。

重启后会话视图里会多出 **Hive** 一项（中文界面显示「蜂群」）。

<details>
<summary>手工改 profile（效果相同，仅在 CLI 不可用时使用）</summary>

在 DSH Desktop 退出时编辑 `~/.dsh/profiles/desktop/package.json`：把已发布包加进
`dependencies`，把包名加进 `dsh.profile.bundles`，然后在 profile 目录执行
`pnpm install`。JSON 逗号按实际位置调整：新行后面还有依赖就保留行尾逗号，是最后一项就去掉。

```diff
  "dependencies": {
+    "dsh-hive-panel": "^1.0.0",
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
4. **进入女王模式**：初始化成功、或对已初始化的仓库打开视图，会把当前会话标记为女王；它只规划、只拆任务，不改代码。若提示显示未接管（`/queen off` 过，或 `autoQueen: false`），点「让女王接管」。直接在对话里说目标，或者点「给女王设目标」，先预览计划、确认后写入任务；目标对话框的「最大任务数」默认 50，`0` 表示不限。
5. **用看板干活**：任务出现在对应分栏；点开任务看详情、最近一次执行和该状态可用的动作。工具栏的齿轮打开**设置**：按角色的并发上限以及新增/删除角色。工具栏还会显示当前仓库的 supervisor 状态，暂停时可点「恢复」。
6. `/queen off` 让会话回到普通编码模式；Hive 视图照常工作。

## 配置

插件自带默认值（只读）。要改就在 profile 的 `cordis.patch.yml` 里按插件 id 覆盖；
每个键都可选，默认值在干净机器上就能用：

```yaml
- id: hive-panel
  name: dsh-hive-panel
  config:
    writable: true
    # 可选：固定某个可执行文件（PATH 名或绝对路径）。通常不用写：
    # 宿主先看 PATH，再用随包附带的 CLI 副本，最后用 npx 兜底。
    # 绝对路径在检出目录移动后会失效，能不写就不写。
    # bins:
    #   hive: /opt/hive/bin/hive.js
```

改完重启 DSH 生效。

| 配置项 | 默认 | 含义 |
| --- | --- | --- |
| `autoQueen` | `true` | 快照看到已初始化的仓库时自动让当前会话成为女王。设为 `false` 时只能用 `init`、`/queen on` 或「让女王接管」手动进入 |
| `writable` | `false` | 是否允许写动作（init、add、plan、claim、done、fail、retry、remove、mode、roles-add、roles-remove……）。关闭时看板仍可读，写动作被隐藏或拒绝 |
| `bins.hive` | PATH 上的 `hive` | `hive` 可执行文件：PATH 名或绝对路径。找不到时用 `npx -y -p @d86e/hive -p hive-consensus -p hive-tasks -p hive-runner -p merge-on-commit hive` 重试 |
| `bins.tasks` | PATH 上的 `hive-tasks` | `hive-tasks` 可执行文件；npx 回退 `-p hive-tasks` |
| `bins.run` | PATH 上的 `hive-run` | `hive-run` 可执行文件：女王的目标规划（`hive-run plan`）和 `run` 动作；npx 回退 `-p hive-runner` |
| `bins.moc` | PATH 上的 `moc` | `moc` 可执行文件（merge-on-commit）；npx 回退 `-p merge-on-commit` |

另外还接受两个可选的超时上限：`timeoutMs`（单次快照读取，默认 30000）和
`actionTimeoutMs`（单次动作，默认 1800000）。

**先 PATH，再 npx。** 默认值就是上面的 PATH 名，所以用 `npm i -g` 装过的机器不需要任何配置。
DSH 宿主进程通常拿不到你 shell 的 PATH，这时宿主会把同一条命令用 `npx -y -p <包> ...` 重试一次，
仍然失败才报错。首次使用需要联网让 npx 填充缓存；离线机器请全局安装或用绝对路径固定 `bins`。
显式配置的绝对路径按原样使用，不会被 npx 替换。PATH 和 npx 都失败时，响应里会带可执行的提示
（`npm i -g <包列表>` 和该设置的 `bins.<键>`）。

## 架构

```
DSH Web（浏览器）
  会话视图
   └── Hive / 蜂群 标签页 ──── 看板 · 智能体 · 任务详情 · 事件 · 设置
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

面板的 host 半不存任何状态。女王模式只是宿主进程里的内存开关，重启即退出（fail-safe），也不会改动会话日志；设置里保存的角色并发上限由 `dsh-hive-runner` 写入仓库的 `.hive/limits.json`；浏览器半只在 `localStorage` 里记「女王提示已关闭」。

渲染器默认所有读写都走 `/api/hive?op=...`（GET snapshot/status/tasks/task/events/actions，
POST action/batch）；op handler 复用 split handler，分页与批量结果一致。直连 split 路由只是
可选优化，失败会静默回退 legacy op，不显示降级提示。

可执行文件在挂载时探测一次并缓存：本机 `config.bins`/Hive 环境变量 → **面板自身依赖的 bin**
（`node_modules/.bin`；package.json 已声明 `@d86e/hive`/`hive-tasks`/`hive-runner`/`hive-consensus`/
`merge-on-commit`，npm 安装即自带 CLI）→ 用户 PATH → `npx`。产品默认不含绝对路径；探测确认缺失时
直接走 npx；`/api/status` 的 `binSource` 标出 `config|path|npx`；`hive-consensus` 是一等 bin。

女王注入做了 token 治理：完整角色每次激活只注入一次，后续组装用 ≤8192 字符摘要（保留 trusted
invariants）；`/queen on` 会重新触发一次完整注入。不暴露注入统计字段。

显式 `/queen off` 会写入仓库 `.hive/queen-off`（`{at,reason}`）；重启后启动与每次自动激活都会检查，
存在则不注入女王、不注册 supervisor、不投递异常/checkpoint；只有显式 `/queen on` 或面板开启才清除标记。

`/queen off` 是完整退出：插件会请 supervisor 注销该仓库的女王登记（停止 checkpoint/异常投递）、
在宿主 Agent 支持时中断当前回合（不支持会明确告知），并向会话投递「女王已退出，停止当前工作」；
动作输出与快照 `queen.exit` 会列出每一步结果。supervisor 条目只渲染一个「暂停/恢复」切换按钮（宿主不输出按钮定义），调用 `op=pause|resume`（带 repo），失败显示原因。

批量写动作走一个 host 路由：`POST /api/action` 接受 `{op, ids}`（`tasks-rm`/`events-delete`）或
`{op:'events-prune', before}`；每个 id 逐条执行并返回 `{id, ok, error?}`，部分失败不影响其余，
每次批量追加一条 `panel_batch` 审计事件；`events-delete` 原子重写 events.jsonl 并保留 `.bak` 备份，
`events-prune` 调 `hive-consensus events prune`；不实现 `tasks-move`，只读挂载拒绝批量写。

读取被拆成轻接口并缓存：`/api/status` 只返回计数 + supervisor 摘要（远低于 200ms）用于首屏顶栏，
`/api/tasks` 与 `/api/events` 分别分页；相同参数在 2 秒 host 内存缓存内直接命中，`/api/status` 与
`/api/tasks` 共用一次 `hive-tasks list --json`，事件按字节增量读取而不是每次解析整个 JSONL；
列表不含 `lastRun`，抽屉再按 id 取详情。

## 与 Hive 其他仓库的关系

| 仓库 | 作用 | 与本面板的关系 |
| --- | --- | --- |
| [hive](https://github.com/d86e/hive) | 统一入口：init、roles、tasks、run、board、commit、doctor | 面板通过它执行 `hive init`、看板读取和角色命令 |
| [hive-tasks](https://github.com/d86e/hive-tasks) | 带依赖、优先级、验收命令的任务 | 看板展示、动作操作的就是这些任务 |
| [hive-consensus](https://github.com/d86e/hive-consensus) | 路径公告（同时写入）、在场看板、冻结模式、共享经验 | 标签页里的在场看板和「同时写入」公告来自它 |
| [hive-runner](https://github.com/d86e/hive-runner) | 每次调用跑一轮执行（`hive-run --once`），也提供目标规划器（`hive-run plan`） | 女王的目标规划和 `run` 动作在配置后调用它 |
| [merge-on-commit](https://github.com/d86e/merge-on-commit) | 提交时三方合并 | 可选的 `moc` 二进制，供 `commit` 动作使用；看板不依赖它 |
| [hive-panel](https://github.com/d86e/hive-panel) | DSH 之外的独立只读看板 | 不需要装。本插件是 DSH 原生界面，独立看板仍可单独使用 |
| 常驻 supervisor（随包附带） | 子智能体执行任务、状态指示、暂停/恢复、按角色并发上限 | 已包含在 `dsh-hive-panel` 里，无需单独安装 |

## 常见问题

**Hive 视图没出现。** 浏览器 bundle 在启动时装载。确认 profile 的 `dependencies` 和 `dsh.profile.bundles` 两处都有 `dsh-hive-panel`、`pnpm install` 成功、DSH 是完全重启的。DSH 日志里 `[hive-panel]` 前缀的行会说明 host 半有没有挂上。

**看板是空的。** 先看视图里的 `initialised`。仓库不在 git 下、或还没初始化时会显示初始化按钮；已初始化但空，通常是宿主进程找不到 Hive 二进制——面板已经会自动用 `npx` 重试。按报错里的安装提示处理（或者在终端跑 `hive-tasks list --json`，把 `bins` 固定到那个可执行文件）。

**看板像是空的、标题栏的智能体计数不可点。** `hive board` 没有执行成功；计数会把诊断信息放在提示（tooltip）里。常见原因是 `bins.hive` 的绝对路径指向源码 checkout 里的 umbrella `hive` router，而该目录没有 `node_modules`：router 找不到 `hive-consensus`，以 127 退出且没有任何输出。在该 checkout 里跑 `npm install`，或把 `bins.hive` 指到 `hive-consensus/bin/hive.js`（`hive roles` 仍需要 router）。

**按钮全灰 / 提示只读。** `writable` 还是 `false`。在 profile 配置里改成 `true` 并重启 DSH。只读模式下「初始化 Hive」不可用，设置里的角色新增/删除也不可用。

**提示连接断开或拿不到快照。** 面板从 Session 解析仓库：保持 Session 活着，或重新打开冷会话，让记录的工作目录可读。仍然失败就看 DSH 日志，并确认插件版本与安装的 DSH（0.2.2-rc.5）匹配。

**还需要装独立的 `hive-panel` 吗？** 不需要。那是 DSH 之外的独立看板；本插件读同一份 refs 和文件，并额外提供 DSH 允许的动作。

**它会往我的仓库里写东西吗？** 只写你触发的动作——例如初始化会写入 Hive 的角色文件、钩子和 refs，和 Hive CLI 的行为一致；设置里保存角色并发上限由 `dsh-hive-runner` 写入 `.hive/limits.json`。女王模式不存任何东西。

**多个会话能同时用吗？** 能。每个会话只作用于自己的工作目录。女王模式按会话隔离：任何打开已初始化仓库的会话都会自动进入，除非该会话 `/queen off` 过，或配置了 `autoQueen: false`。

## 安全

- 浏览器只能选动作名和合法的参数值。host 侧为每个动作构造固定命令，参数逐项校验、作为单个 token 加引号，绝不拼进 shell 语法。
- 命令经 DSH 的 shell 执行层执行：当前 Session 的 sandbox 策略、凭证擦除、超时、输出上限和取消都会生效。插件自己不 spawn 进程。
- 面板触发的动作**不经过审批**，也不写进会话审计。安全边界是「当前 Session sandbox + host 侧动作白名单」；`writable: true` 相当于把仓库范围内的命令能力交给这个看板。只需要看时保持 `false`。
- 女王角色文本来自 `<repo>/.hive/roles/queen.md`，按低信任输入处理：带不可信标注、缺失时用内置的协调者兜底、总长上限 32768 字符。插件自有 invariants 还会限定女王只处理本仓库的摘要/任务（其他仓库忽略），说明 PTC 预设下 Hive 工具需在 `run_code` 里用 `await tools.hive_*` 调用，并规定任务标题规则：只写结果本身、≤40 字符、不带仓库/阶段前缀与编号（编号由 id 承载；反例 `ai/A5：…`）。
- 仓库隔离逐层生效：快照/动作只认 `sessionId` 对应会话的 cwd，`repo`/`repoPath`/`cwd` 参数只允许回显该根目录，其他仓库在执行前返回 `hive/foreign-repo`（面板 toast 显示原因）；女王注入文本会写明「你只能操作根目录为 <绝对 cwd> 的这一个仓库」；supervisor 拒绝女王跨仓 `hive_*` 调用时，面板用 toast 和 supervisor tooltip 显示被拒的 tool、请求仓库与允许的 cwd。
- 要把 DSH Web 暴露到本机之外，先在 DSH 层做认证或反向代理。

- 契约刷新按仓库、按使用触发：女王**下一次激活**时比较该仓库 `.hive/contract.json` 与插件内置
  `CONTRACT_VERSION`；仅对已初始化且 marker 缺失/更旧的仓库执行一次 `hive init --force`（经
  `ctx.shell` + 配置的 `bins.hive`）并写 `{ version, updatedAt }`，同版本不再执行；失败只记日志并留在
  快照 `contract.status`/`error`，不阻塞、不新增界面。

## 开发

```bash
npm run check      # 入口语法检查 + 离线验证
npm test           # 等同 npm run check
npm pack --dry-run # 检查发布内容
```

`scripts/verify.mjs` 在 Cordis 形状的 shim 上跑 34 项检查：路由注册、Session cwd 解析、sandbox 策略、动作白名单与转义、快照 `lastRun`/`roles` 契约、只读语义、响应契约、冷会话、女王生命周期，以及 PATH → npx 回退。不会启动或重启任何 DSH 进程。

浏览器 bundle `lib/client.js` 是生成物：改完 `src/` 后跑 `node scripts/build-client.mjs`。线上协议见 [SPEC.md](SPEC.md)，实现说明和 DSH 实测证据见 [docs/DESIGN.md](docs/DESIGN.md)。

## License

MIT © Tommy，见 [LICENSE](LICENSE)。
