---
title: wayne-herdr-mods 设计与协议
description: 手机浏览器通过端到端加密中继或 WebRTC 直连操作本机 Herdr.app 终端，以及 Herdr.app 自定义界面（main-preview、my-tabs、my-files、wayne-phones）的完整架构与协议契约。
---

# wayne-herdr-mods 设计

> 2026-11-04 起项目叫 wayne-herdr-mods（旧名 herdr-relay）：手机网页和 Herdr.app 里的界面是一套东西，agent 照 `SKILL.md` 用它。命令、后台服务（`com.roacherm.wayne-herdr-mods`）、`~/.config/wayne-herdr-mods`、`~/.local/share/wayne-herdr-mods`、日志、钥匙串（`wayne-herdr-mods.voice`）、mod（`wayne-phones`）都改了新名字；`install` 把旧的配置搬过来一次（`host/main.js` 的 `migrateOld`）。故意不改的：中继地址 `herdr-relay.sir-housir.workers.dev` 和 Worker 名、加密协议里的 `herdr-relay/v1` 等标签（已配对的手机靠它们）、手机网页的 localStorage 键 `herdr-relay`（手机上的配对存在这里）、`ios/` 和 `shell/` 里的原型。

在手机浏览器里看和操作这台 Mac 上 Herdr.app 的终端和 agent。不用 Tailscale，不用 SSH，不开端口。做法照 `dsh-pair`（`~/Projects/sides/dsh-plugins/dsh-pair`）：Cloudflare 上放一个中继，电脑只往外连；同一网络下自动升级为 WebRTC 直连。

## 术语

- **herdr-core**：Herdr.app 底下的终端运行时，命令行叫 `hc`（本机 0.1.16）。所有终端（`t1`…`t9`）都活在它里面，Herdr.app 的窗口只是它的客户端。socket 在 `~/.local/state/herdr-core/default/default.sock`。
- **旧 herdr**：`~/.local/bin/herdr` 0.9.5 和它的 `herdr.sock`。Herdr.app 不用它（`herdr status` 显示 server not running）。herdrup、hackerchai/herdr-relay 都对接的是这一套，所以对我们没用。
- **viewer（观看者）**：一条 `terminal.attach` 流。Herdr.app 每个显示终端的地方是一个 viewer，手机也是一个 viewer。
- **observe viewer**：`observe: true` 的 viewer，只看，不能打字，也不影响终端尺寸。
- **尺寸主导者**：最近一次打字、改尺寸或获得焦点的非 observe viewer。终端的列数和行数由它决定，其余 viewer 看到的都是这个尺寸。
- **中继（relay）**：Cloudflare Worker + Durable Object，只转发密文，同一个 Worker 也托管手机网页。
- **宿主进程（host）**：Mac 上的 `wayne-herdr-mods` 后台进程，一头连中继，一头连 herdr-core。

## 结构

```
iPhone 上的 Herdr App（网页版已停，2026-11-09）──wss /v1/client/<id>──▶ Cloudflare Worker + DO（只见密文）
                                                   ▲
                                        wss /v1/desktop/<id>（只出站，Ed25519 签名占座）
                                                   │
                        Mac: herdr-relay 宿主进程 ──hc connect（分帧模式）──▶ herdr-core
                                                                                ▲
                                                         Herdr.app 的每个窗口 ───┘（都是 viewer）
```

端到端加密、配对、断线重连全部照搬 `dsh-pair`：

- `shared/e2e.js`：X25519 三次 DH + XSalsa20-Poly1305，计数器 nonce 防重放。改协议标签为 `herdr-relay/v1`，其余不动。
- `relay/src/index.js`：Room DO，一个桌面座位、最多 8 个手机连接，ping/pong 不唤醒 DO。原样复制，改名。
- 配对：二维码里有桌面公钥和一次性令牌（10 分钟），两边显示 6 位核对码，电脑上确认。确认在哪里做见下文「电脑上的确认」。
- 手机端 `link.js`（每步都有超时、回到前台就重连）原样复制。回到前台（`wake()`）时：30 秒（`asleep`）没收到任何帧，马上换新连接；否则发一次 `ping`，4 秒（`wakePong`）内一帧都没收到（中继自己回 `pong`，直连时 Mac 回；按收到的帧数判断，不比时间戳），也马上换。直连用 15 秒（`direct.js` `DIRECT_TIMEOUTS`，和它的 `silent` 一样）：直连的 Link 只用一次，没过检查就永久关闭，`Duo` 退回中继，直连要隔 3 秒到 5 分钟（`RETRY_MS`）才再试，而刚解锁时无线电和 ICE 可能还没醒。原因：iOS 挂起期间连接可能已经死了，却还显示 OPEN，`onclose` 也不来；以前要等 30 秒的请求超时或 50 秒的 `silent`（2026-11-07 实测：解锁后 17 秒才 `link.ready`）。原生 App 在 `ios/src/conn.ts` 模块级监听 `lifecycle()`，不管在哪个页面，回前台都 `wake()`。测法：`test/link-wake.test.mjs`、`test/ios-conn.test.mjs`。从连上中继到 `ready`，每一步都有期限（2026-11-09 补齐）：连上后等中继的 `\0online` / `\0offline`，最多 `handshake`（12 秒），超时换新连接；`\0offline` 之后不设期限（等 Mac 上线）；握手在手机这边出错（不是永久错误）时，先显示错误，再断开、按退避重连（以前这条连接一直开着、没有期限，停在 `error`）。永久错误（`unknown-device`、`revoked` 等）照旧关掉不重连。测法：`test/link-steps.test.mjs`。

新写的只有两块：宿主进程里对接 herdr-core 的部分，和手机上的终端页面。

## 手机能做什么，对应哪个接口

| 手机上的操作 | herdr-core 接口 | probe 验证 |
|---|---|---|
| 看所有终端：在哪个 space/tab、跑什么、agent 状态 | `terminal.list` + `events.subscribe`（快照 + 每次变化一条事件） | ✓ |
| 看各家编码套餐的用量（Usage 标签） | 不经 herdr-core：宿主自己的 `usage.cached` / `usage.read`（只读，见「手机上的用量」） | ✓ |
| 按 Herdr.app 的布局分组显示 | `doc.get herdr-app`（只读） | ✓ |
| 打开一个终端看实时画面 | `terminal.attach`，首屏是当前画面，之后是原始输出 | ✓ |
| 直接打字（含方向键、Esc、Ctrl-C） | attach 流上发 DATA | ✓ |
| 发一句话给 agent | `terminal.send`：等电脑上 ~3 秒没人打字，粘贴并回车 | ✓ |
| 快捷键按钮 | `terminal.keys`，约 33 ms 一次 | ✓ |
| 停止 | `terminal.interrupt` | 未测 |
| agent 卡住、结束、退出时推送 | 宿主订阅 `status` / `turn` / `finished` 事件 → Web Push / iOS 原生本地通知 | ✓ |
| 浏览工作区文件与低带宽预览（代码、文档、图片、视频） | 宿主受限文件沙箱 `files.roots` / `files.list` / `files.open` / `files.slice`（不暴露 `herdr-core` 任意 `file.*`） | ✓ |
| 发送图片或通用文件到终端（上限 8 MB） | 分块 `upload.put` + `image.put` / `file.put` → `terminal.put`（写入该终端隔离临时目录，随终端销毁） | ✓ |

手机不新建、不关闭终端，也不写 `herdr-app` 布局文档。第一版只看、只打字。

## 多个窗口怎么同步

这一节回答「我有多个窗口」的问题。下面的规则都是 probe 在独立的 scratch core 上实测出来的（`node probe/sync.mjs`）。

**1. 输出天然同步。** herdr-core 里一个终端只有一份屏幕。每个 viewer 拿到的都是同一份输出。Mac 两个窗口加一个手机，任何一方打的字，三方都同时看到。不需要我们做任何同步。

**2. 尺寸只有一个，谁最后动谁说了算。** 这是唯一的冲突点。手机如果用自己的尺寸（比如 44 列）去打字，它就成了尺寸主导者，Mac 上所有显示这个终端的窗口都会变成 44 列。Mac 窗口重新获得焦点或被拖动，尺寸就回来。手机断开时，尺寸自动交还给最近活动的 Mac 窗口。

### 手机布局（2026-11-04 改）

用的是第 2 条规则本身，不加开关：

| 谁在用 | 终端的尺寸 | 怎么发生 |
|---|---|---|
| 手机打开终端页 | 手机的格子（430pt 宽的 iPhone、12px 字约 57x55） | 宿主先用手机的格子 attach 一个打字 viewer（不是 resumed，所以它马上主导），再 attach 显示流。首屏就是手机尺寸，程序（Claude Code 等）按手机宽度重排 |
| Mac 上打字、拖窗口、点进这个窗格 | Mac 窗口的尺寸 | Herdr.app 的 viewer 成为最近活动者（`viewers.rs` `touch`）。手机收到 `size`，变回 Mac 的格子，左右平移看 |
| 手机再打字（或滑动全屏程序） | 手机的格子 | 每次输入前宿主重报手机的格子，手机又成为最近活动者 |
| 手机锁屏、切到后台、离开终端页 | 马上回到 Mac 窗口的尺寸，Mac 上不用动 | 手机发 `term.fit` 不带尺寸，宿主 detach 打字 viewer；回到页面再发尺寸 |
| 手机转屏 | 新的手机格子 | 页面尺寸变了就发 `term.fit` |

手机的每个终端在宿主里是两个 viewer（`host/phones.js` `openStream`）：

- **显示**：`observe: true` + `resize_notifications: true`。只看，从不改尺寸。herdr-core 改尺寸时，在这条流里先发 RESIZE 帧，再发新尺寸的整屏重画（`viewers.rs` `apply_size`；这个选项只对 observe 生效）。宿主把 RESIZE 原样转成 `size` 事件，和输出同一个顺序，手机先改格子再画后面的字节。
- **打字**：普通 viewer，尺寸是手机的格子（`fit`）。它自己收到的输出直接丢掉，信用立刻回给 core。
- **松开 viewer（`Core.release`，host/hc.js，2026-11-09 修）**：不管 handler 注册没有都发 CLOSE——attach 回复还在路上、流先被松开时也发，不然 viewer 留在 herdr-core 里。发过的通道记进 `released`，迟到的帧丢掉；通道号有了新主人才放行（它的 CLOSE 回显，或 channel 0 的回复重新用了这个号）。core 已经先关了（CLOSE 存在 `early` 里）时只清掉不回发。实测（hc 0.1.19，2026-11-09，`probe/release.mjs`）：herdr-core 对客户端 CLOSE 回一个 CLOSE，通道号不会马上复用。
- 手机的格子按键盘收起时的高度算。键盘弹出不改尺寸（程序不用重画），页面跟着光标滚。

不闪的细节：

- **重连不抢、不让。** 中继 / 直连切换或重连时，旧流的打字 viewer 在宿主里保留 4 秒（`PARK_MS`），新流接手它。否则中间有一刻 Mac 主导，程序会重画两次。同一连接上重开同一个终端，新流也接手旧流的打字 viewer。
- **重连时 Mac 正在主导，就不抢。** 前提：终端页一直开着、手机在前台。终端页记得手机是否在主导（最后一次 `size` 是不是自己发的格子）。不是的话，重开时带 `lead: false`，等手机下次打字再抢。这个记忆只在这一次打开的页面里（`leads`，每次进终端页从「主导」开始，第一次 `term.open` 总是 `lead: true`）。手机还没发过格子、或正在离开（发的是 `null`）时，`size` 说明不了手机，主导状态不变（`app/src/term-session.js` `leadsAfterSize`，见「终端会话状态机」）。所以手机离开期间 Mac 接管不算数：回到前台就按手机的格子（会话发 `term.fit`；离开期间重连也带 `lead: true`）。以前 `term.open` 不带 `fit` 时，回放的 Mac 尺寸会把它误改成「不主导」。
- 旧手机页（不带 `fit`）照旧：打字 viewer 第一次输入时才 attach，`resumed: true`，每次输入前重报 Mac 的尺寸，从不改尺寸。旧 herdr-core（没有 `resize_notifications`）也走这条，因为手机没法和字节同步地知道新尺寸。

以前有过「适配手机」开关（2026-11-03 删掉了：要手动切换）。现在不用开关：谁最后用，就按谁的尺寸。测法：`dev/layout-smoke.mjs`（Mac 窗口 160x50 在场；手机打开、Mac 打字、手机打字、重连 3 次（尺寸一直不变）、锁屏、回来、离开，每一步核对 herdr-core 里的尺寸）；`test/host.live.test.mjs` 在协议层测同一套。

**4. 打字的三条路，按用途选。**

- 原始按键：走 attach 流的 DATA，和本地键盘一样，大小写、粘贴都对。打字用这条。
- `terminal.send`：整句话，自动回车。它会等电脑上没人在打字再输入，Mac 和手机同时打字时不会把字搅在一起。「发给 agent」按钮用这条。
- `terminal.keys`：只给按钮用（Esc、Ctrl-C、↑↓、Tab、1/2/3）。probe 发现单个大写字母会被当成小写（`A` 变成 `a`，要写 `shift+a`），所以普通文字绝不走这条。

**5. 布局只读。** `herdr-app` 文档里是 space → tab → 分屏树，没有按窗口区分的字段，所有 Mac 窗口共用这一份（当前 v9：5 个 space，7 个 tab）。手机只读它来分组，并订阅 `doc` 事件刷新。手机不写它。即使将来要写，`doc.set` 带版本号，过期的写入会被拒（probe 验证：`conflict`），不会覆盖 Mac 的改动。

**6. 多台手机、多个标签页。** 每个手机连接在宿主里对应一条自己的 `hc connect`，各自订阅、各自 attach。一个手机断开只关它自己的流，不影响其他手机和 Mac。中继最多 8 个手机连接。

## 电脑上的确认

配对统一在 Herdr.app 里做：发二维码、显示核对码、允许或拒绝、移除设备。

| 入口 | 怎么打开 | 说明 |
|---|---|---|
| Herdr.app 的「手机」窗口（2026-11-04；2026-11-24 极简化） | 标签栏右上角的手机图标；agent 用 `wayne-herdr-mods pair` 替人打开并显示二维码 | 列出配对的手机（在线 / 上次连接），「配对新手机」显示二维码，手机来了显示 6 位核对码和「允许 / 拒绝」，「移除」点两次才删。关掉窗口时，还没人扫的二维码作废。下面「语音」一节：粘贴火山引擎 API Key 保存（打码输入）、「试一次」（Mac 朗读一句再识别）、「换 Key」、「关闭」（2026-11-06；2026-11-24 去掉教学说明句及已停用网页版残留）。 |
| 命令行 | `wayne-herdr-mods devices`（`devices rm <id>`） | 只列出、移除。配对只在 Herdr.app 里做（2026-11-04 起，终端里打二维码的方式删了）。 |

「手机」窗口是一个 Herdr.app mod（插件），叫 `wayne-phones`，在 `herdr-app/mods/wayne-phones/`。它是下面「Herdr.app 里的界面」的一部分。

- 确认等人时点「允许 / 拒绝」之前，同一条连接上再来一个 hello 会换掉这台对端的密钥（重新握手）。这时那次配对请求作废：核对码的对话框关掉，新握手的密钥不进信任表，对方要从头再来（2026-11-09 修，`test/e2e.test.mjs`）。二维码本身还有效，真手机可以重试。

- 它不直接连后台服务，只运行 `wayne-herdr-mods ctl <方法> <json>`。`ctl` 走后台服务的控制 socket：`status`、`pair.start`、`pair.cancel`、`pair.decide`、`devices.remove`、`watch`。`watch` 在有变化时返回，最多等 20 秒，所以窗口跟着手机上线、下线、来配对。有二维码时 `ctl` 顺带给出 `qrSvg`。
- 二维码写成 `~/.config/herdr-app/data/wayne-phones/qr-<到期时间>.svg` 再显示（`image()` 只读文件）。不写进 mod 目录：那里的文件一变 mod 就重新加载。
- 为什么不放进「设置」：Herdr.app 的设置页只有固定的几节，每次启动重写，mod 加不进去；要加只能改 Herdr.app 本身。所以入口是标签栏上的图标。

## Herdr.app 里的界面（2026-11-26 精简为纯中继）

Herdr.app 0.1.18 原生 `main` 布局已经自带 `files` 文件树与 `changes`（diffs）右侧面板、`tabs` 标签栏和 `pane` 窗格顶栏。因此 2026-11-26 移除了过去复制自 0.1.12/0.1.13 的 `layouts/main-preview.*`、`mods/my-files/`、`mods/my-pane/` 与 `mods/my-tabs/`，不再 fork 内置界面，直接跟着 Herdr.app 原生布局自动更新。

现在 `herdr-app/` 里是中继必需的两部分，加上 `wayne-needs` 浮层：

| 文件 | 是什么 | 入口 / 作用 |
|---|---|---|
| `mods/wayne-phones/` | 「手机」配对与语音 Key 弹窗（`mod.json`、`main.js`） | 通过 `mod.json` 的 `palette` 注册进 Herdr 命令面板（`⌘⇧P` 搜「手机 / phone / pair / relay」），或终端执行 `wayne-herdr-mods pair` 直接打开 |
| `mods/wayne-usage/` | 「用量」弹窗：各家编码套餐的限额（`mod.json`、`main.js`），见下面「用量（wayne-usage）」 | 命令面板 `⌘⇧P` 搜「usage / limits / quota」 |
| `programs.json`、`agent-icons/` | 补充 Herdr 内置表里没有的 agent 图标（`droid`、`devin`、`dim`） | 通过 Herdr 官方扩展点 `programs.json` 合并写入，不修改任何内置 mod |
| `mods/wayne-needs/`、`keys.json` | 「Needs You」快捷键浮层，见下文「Needs You 浮层」 | `⌘⇧B`（`keys.json` 合并进用户的）或命令面板搜「needs / herd」 |

### agent 退出后的图标（2026-11-05）

- 现象：epi 退出后，手机列表仍显示 epi 的图标。
- 原因（`herdr-core` / Herdr.app，2026-11-05 实测）：agent 用 OSC 7501 报的状态在它退出后还留着。t25 前台是 `zsh`，状态仍是 `app=epi state=done`。
- 规则：前台进程是 shell（`zsh`、`bash`、`fish`、`sh` 等）时，agent 已经退出，忽略它留下的 `app`。
  - 手机列表 `host/terminals.js` 的 `project()`：`app` 为 `null`，图标是 `shell`。状态点不变。
- 活着的 agent 前台都是自己（`claude`、`agy`、`node …/epi`），不受影响。`dev/fake-desktop.mjs` 的假 agy 因此改用编译出的 `agy` 程序跑，不再用 `/bin/sh`。

- 改界面就改仓库里的文件，再运行 `npm run build && node dist/wayne-herdr-mods.mjs install`。构建时 `host/herdr-files.js`（`readHerdrFiles`）用 `esbuild.buildSync` 把每个 `mods/*/main.js` 打成自包含 ESM（保留 `gpui-kit`、`gpui-base`、`herdr` 与 Node 内置模块为 external），`install`（`syncHerdrDir`）写入 `~/.config/herdr-app/` 并自动递归清理废弃目录与文件（`STALE_HERDR_FILES`，含已退役的 `mods/wayne-board`、`mods/my-files`、`mods/my-pane`、`mods/my-tabs`、`data/my-files`、`layouts/main-preview.*`），内容没变的文件不写（写了 Herdr 会重新加载那个 mod）。
- 不放进来的：Herdr 自带的布局和 mod（每次启动重写），Herdr 自己写的 `gpui-kit.d.ts`、`jsconfig.json`，个人设置 `settings.json`、`keys.json`。
- `wayne-herdr-mods uninstall` 删除 `mods/wayne-phones`、`data/wayne-phones` 与 `mods/wayne-usage`，保留 Herdr 原生布局与 `programs.json`。

### 图标跟着 Herdr.app（2026-11-06）

手机上的程序图标和 Herdr.app 侧栏、标签栏一样，新的 agent 不用在这里一个个加。

- 宿主（`host/terminals.js`）读取 `~/.config/herdr-app/shared.json`（按修改时间缓存，`watchFile` 2 秒一查）里 Herdr.app 内置 `new-menu` 缓存的 agent 表（`shared("new-menu.agents")` 的 `run` → `key`，`icon`、`tint`），以及 `programs.json`、`ALIASES` 和 `icons/<key>.svg`；手机直接使用宿主发来的 `icons`。图标 key 只按终端现在跑的程序算（agent 报的 `app`，否则前台程序）。
- 不读 `shared("wayne-herdr-mods.programs")`：那是旧 `my-tabs` 按终端地址写的图标表，2026-11-26 移除 `my-tabs` 后没人再更新，却还留在 `shared.json` 里。旧宿主让它优先于前台程序，于是当时还是 shell 的终端，后来跑上 agy 也一直显示 `>_`（2026-11-27 MacBook Pro 的 iPhone 截图：「antigravity」一行配终端图标）。测试：`test/terminals.test.mjs`「a terminal's icon is what runs in it now」。
- 前台是 shell 时一律是 shell 图标，不管上次报过什么（见上面「agent 退出后的图标」）。
- Herdr 不认识的 agent（droid、devin、dim，2026-11-09）走 Herdr 自己的扩展点 `programs.json`：仓库带 `herdr-app/programs.json` 和 `herdr-app/agent-icons/`，`install` 把我们的 key 合并进用户的 `programs.json`（用户自己的项和其它字段不动；文件不是合法 JSON 就原样留着，stderr 提醒一次）。图标来自 ACP agent registry（`https://cdn.agentclientprotocol.com/registry/v1/latest/registry.json`，2026-11-09）。`run` 还让它们进 Herdr 的「+」菜单。Herdr 认了 key 后，侧栏、标签栏、手机和 iOS 都自动跟上。加新 agent 见下面「agent 图标的映射」。
- 终端页顶栏中间显示这个图标，不再显示 agent 的名字（名字只给读屏，`aria-label`）。图标 key 变了才换（列表刷新很频繁）。测法：`dev/fake-desktop.mjs` + 无头 iPhone 打开 claude 和 zsh 终端，顶栏分别是 Claude 图标和终端图标（2026-11-06）。

### agent 图标的映射（2026-11-27）

用户：手机上会话左边的图标不对，epi 显示成「cli」；要把常见的 coding agent 都找齐、统一映射，不只这台 Mac 上有的。

**原因（这台 Mac 上 herdr-core 报的前台进程，2026-11-27）**：只看进程名和脚本文件名不够。
- epi：`~/.local/bin/epi` 是 shell 脚本，执行 `bun ~/.epi/current/dist/cli.js`，旧的 `programOf` 取脚本名 → `cli`。
- Claude Code 原生安装：二进制是 `~/.local/share/claude/versions/2.1.332`，文件名是版本号。
- Grok：`~/.grok/bin/grok` 和 `~/.grok/bin/agent` 都链到 `grok-macos-aarch64`（Cursor 的命令也叫 `agent`）。
- npm 装的 agent 常是 `node …/node_modules/<包>/dist/index.js` 或 `cli.js`。

**做法：一张表** `shared/agents.js` `AGENTS`（宿主和手机共用，纯函数）：每个 agent 的 `key`（图标 key，Herdr.app 已有的就用它的）、`cmds`（命令名）、`pkgs`（npm / PyPI 包名）、`dirs`（安装目录，如 `.epi`、`share/claude`）、`apps`（agent 自己报的名字，如 `claude-code`）。命令和包名来自各 agent 的安装文档和 ACP agent 注册表。`programOf(fg)`：
1. 解释器（node / bun / python / deno / uv…）跑的脚本：先看 `node_modules` 里的包名；再看脚本文件名；文件名是 `cli` / `index` / `main` 这种入口名时，往上找目录，跳过 `dist` / `bin` / `current` / 版本号这种目录，`.epi` → `epi`。
2. 二进制：按调用名（`argv[0]`）、进程名、去掉平台后缀的进程名（`grok-macos-aarch64` → `grok`）依次查表；文件名是版本号时按所在目录（`share/claude/versions/2.1.332` → `claude`）。
3. 都不是 agent 时，返回原来的程序名（`vim`、`vite`、`some-tool`），行为和以前一样。

`iconOf` 先查这张表（agent 报的 `app` 和程序名都行），再查 Herdr.app 的程序别名和 `new-menu` 的 `run`。手机的 `resolveIconKey` 用同一张表（旧宿主不给 `icon` 时）。

**图标**：Herdr.app 已有的（claude、codex、gemini、copilot、cursor、opencode、amp、goose、kiro、kimi、grok、antigravity、crush、pi、omp、qoder、hermes 等）用 Herdr.app 自己的；没有的 26 个放在 `herdr-app/agent-icons/`（来源和是否着色见那里的 `SOURCES.md`）：优先 LobeHub（Herdr.app 自己的图标也来自它，有彩色版就用彩色、不着色；只有单色就跟主题着色），没有再用 ACP 注册表里各 agent 自己的标志。Paco（原名 `epi`，2026-12-01 更新）使用上游 `RoacherM/epi` `docs/assets/paco-logo-dark.svg` 像素鹦鹉头图标（`herdr-app/agent-icons/paco.svg`，`tint: false`），`shared/agents.js` 将 `paco` / `epi` 命令、`.paco` / `.epi` 目录与 `app=epi` 统一映射到 `key: 'paco'`，`host/terminals.js` 的 `project()` 也将旧扩展上报的 `app=epi` 归一为 `paco`（让已运行的 Paco 会话无需重启即刻在手机显示 `paco`），`programs.json` 同时覆盖 `paco` 与 `epi`（避免 Herdr.app 内置旧 `icons/epi.svg` 露头），旧手机 App 未重装时也会经由宿主下发的 `icons.paco` 直接显示新鹦鹉图标。`herdr-app/programs.json` 给每个一项（名字、图标、着色、匹配名），**不写 `run`**：写了它们会全部出现在 Herdr.app 的「+」菜单里，不管装没装。Aider、Continue、iFlow、Plandex、Codebuff、gptme 两处都没有可用的 SVG（Aider 的是带字体的文字标志），用通用 agent 图标，名字照样认对。

**手机拿图标**：先用打包进 App 的（`ios/build-term.mjs` 现在先读仓库里的 `programs.json`，再读 Herdr.app 里的；表里认得的 agent 只按 key 存一份）；没有时用 Mac 在 `terminals.list` 里发来的 SVG（`icons`，转成 `data:` URL，着色的先把墨色换成黑色），所以以后 Mac 上加了新 agent，手机不用重装也能显示。都没有时：agent 用通用 agent 图标，其它用通用程序图标。

加新 agent：`shared/agents.js` 加一项；有图标的话 SVG 放进 `herdr-app/agent-icons/`、`programs.json` 加一项、`SOURCES.md` 记来源；`install` 后再跑 `node ios/build-term.mjs`。测法：`test/agents.test.mjs`（用这台 Mac 报的真实命令行，旧代码 epi 得到 `cli`）、`test/terminals.test.mjs`。

## 用量（wayne-usage）（2026-12-06）

用户：想在 Herdr 里看各家编码套餐（provider）的用量，参考 Pulse（`/Applications/Pulse.app` 1.16.2，开源 https://github.com/qunqin24/Pulse ，Apache-2.0），最好自己实现，「Pulse 的算法很酷」。

**做法：自己去问各家，不依赖 Pulse。** 取数的路子和算法照 Pulse v1.19.0（commit `7e24822`，2026-12-04）移植，移植来的文件头写明出处和改动（Apache-2.0 的要求）。

| 位置 | 是什么 |
|---|---|
| `host/usage/<provider>.js` | 每家一个：`{ id, label, read(io) }`。`read` 返回 `{ plan, credit, windows }`；没装或没登录返回 `null`（不显示这一家）；出错抛 `UsageError`（`host/usage/answer.js`） |
| `shared/usage-windows.js` | 纯算法（下面「算法」）；手机也用，见「手机上的用量」 |
| `host/usage/report.js` | 一轮刷新（`refresh`）和输出（`report`），缓存规则 |
| `host/usage/io.js` | 真实的机器：HTTP、文件、跑程序、钥匙串、缓存文件 `~/.config/wayne-herdr-mods/usage.json`（0600，整文件写完再 rename） |
| `shared/usage-words.js` | 一个窗口怎么读：名字、「Resets in 2h」「Runs out in about 45 min」。CLI、mod（esbuild 打进去）和手机共用 |
| `host/usage/store.js` | 缓存文件 + 同一时间只跑一轮刷新；CLI 和手机的 `usage.cached` / `usage.read` 都走它 |
| `herdr-app/mods/wayne-usage/` | Herdr.app 的「Usage」弹窗，跑 `wayne-herdr-mods usage --json` |

**命令**：`wayne-herdr-mods usage`（人看）、`--json`（mod 和脚本）、`--cached`（不联网，只读缓存）、`usage key <factory|opencode-go> [rm]`（存/删 API Key，钥匙串 `wayne-herdr-mods.usage`，账户名是 provider）。

**各家怎么取（2026-12-06 这台 Mac 实测的标「已测」）**

| provider | 凭证 | 请求 | 窗口 |
|---|---|---|---|
| Claude Code（已测，Max 5x） | 钥匙串 `Claude Code-credentials` 的 `claudeAiOauth`，没有再读 `~/.claude/.credentials.json`；`expiresAt` 过了算登录过期 | `GET api.anthropic.com/api/oauth/usage`，`anthropic-beta: oauth-2025-04-20`，`User-Agent: claude-cli (external, cli)` | `limits[]`：`session` → 5 小时，`weekly_all` / `weekly_scoped`（`group: weekly`）→ 7 天，`scope.model.display_name` 是范围（如 Fable）；用 `percent_precise`。只有 `locked_reason` 算用完（到 100% 也算）；`severity`（normal → warning → critical）只说离上限多近，不算用完：2026-12-06 实测 89.4% 时是 critical、没有锁，照 Pulse 把 critical 当用完会显示「Used up」，是错的。没有 `limits` 时读 `five_hour` / `seven_day`。套餐从凭证里的 `rateLimitTier`（`default_claude_max_5x` → Max 5x），不多发一个请求 |
| Codex（已测，`prolite` = Pro 5x） | `~/.codex/auth.json` 的 `tokens.access_token`、`account_id`；只有 API Key 没有 ChatGPT 登录算没装 | `GET chatgpt.com/backend-api/wham/usage`，`ChatGPT-Account-Id` | `rate_limit.primary_window` / `secondary_window`（`used_percent`、`limit_window_seconds`、`reset_at` 秒），种类按长度定不按槽位（Pro 的 primary 是周窗口）；`additional_rate_limits[]` 按模型。整组用完（`limit_reached`、`allowed: false`、`rate_limit_reached_type`、`spend_control.reached`）只标最满的那个窗口 |
| Grok（已测，SuperGrok） | `~/.grok/auth.json`，取没过期里过期最晚的 `key` | `GET cli-chat-proxy.grok.com/v1/billing?format=credits`，**必须带 `x-xai-token-auth: xai-grok-cli`**（不带是 401 `no auth context`，实测）；套餐另问 `/v1/settings` 的 `subscription_tier_display`（4 秒，可无） | `config.currentPeriod` 的起止和 `creditUsagePercent`；周期内没给百分比是 0（proto3 省掉了零） |
| Antigravity（已测，agy 1.5.25） | agy 自己的登录 | 跑 `agy -p /usage --output-format json --log-file /dev/null`，约 7 秒，`num_turns: 0`（不调模型）；PATH 最前面放一个什么都不做的 `open`（`~/.config/wayne-herdr-mods/usage-bin/open`），没登录的 agy 不会从后台弹浏览器 | `command.data.groups[].buckets[]`：`remaining_fraction` → 用了 `1 − remaining`；组名去掉 Models 当范围。**没用过的桶 `reset_time` 是 1970-01-01**：当作「还没开始计时」（没有重置时间），不当作「早就重置了」，不然 Pulse 的「重置已过就丢掉」会把它丢了 |
| OpenCode Go（未测：这台 Mac 没 Key） | `usage key opencode-go`，没有再读 `~/.local/share/opencode/auth.json` 的 `opencode-go.key` | `GET opencode.ai/zen/go/v1/usage`；403 `EntitlementError` = 这个 Key 没有 Go 套餐 | `usage.rolling`（5 小时）/ `weekly` / `monthly`；月份没有起点，长度只用来排序（`reportsLength: false`，不画时钟、不预测） |
| Factory（未测：这台 Mac 没 Key） | `usage key factory`（`fk-…`） | `GET api.factory.ai/api/app/auth/me`（套餐）、`/api/billing/limits`，带 web-app 的 `x-factory-client`、`Origin`、`Referer` | 只读新计费（`usesTokenRateLimitsBilling`）：`standard` / `core` 池的 `fiveHour` / `weekly` / `monthly`；Core 池有用量或有时钟才显示；`windowEnd` 过了又没新的就不显示 |

不做的：Claude 和 Codex 的 token 不刷新（刷新会换掉 Claude Code / Codex 手里那份，它们自己会刷新；过期了提示「Run claude once to renew it」）。不读 `~/.gemini` 的 OAuth token（Pulse 文档：用它违反 Antigravity 条款）。不读 Pulse 的 `keys.dat` 和缓存。Pulse 的本地日志账本（按 15 分钟、按模型算 token 和钱，价格来自 models.dev）、「别处用的」、套餐折合美元，这一版都没做。

**宿主的 PATH（2026-12-06）**：launchd 给 agent 的是 `/usr/bin:/bin:/usr/sbin:/sbin`，而 `agy` 装在 `~/.local/bin`。`agy` 是唯一「跑外部程序」的一家（其余读固定绝对路径的凭证文件或钥匙串），所以只有它会被这条伤到：`ENOENT` 被当成「这台没装」，`read` 返回 `null`，整家（连上一次的好读数）从缓存里静默消失 —— 两台 Mac 都是，MacBook 上因为 Herdr.app 的弹窗（它的 PATH 含 `~/.local/bin`）每分钟刷新一次又被写回来，看着像「一会儿有一会儿没有」；Mac mini 只有宿主在刷，agy 从没出现过。

解法在边界，不在每家 provider 里猜安装路径：`host/background-path.js` 拼一份 PATH（先取用户登录 shell 的 `$PATH`，问不到就退回 `~/.local/bin`、`/opt/homebrew/bin`、`/usr/local/bin`、`/usr/bin`、`/bin`），`install` 把它写进 LaunchAgent plist 的 `EnvironmentVariables`。宿主进程一启动 PATH 就对，`host/usage/io.js` 的 `io.path`（= `process.env.PATH`）自动正确，以后任何 `io.run('某工具')` 都不必知道自己装在哪；`host/files.js` 里原来那份重复的 PATH 覆盖已删掉。代价：PATH 是**安装时的快照**，改了 shell 配置要重跑 `install`。没有单测能证明「进程 PATH 对」（`composePath` 的拼接规则有单测），只能端到端验：重装后 `ps eww <宿主 pid>` 的 PATH 含 `~/.local/bin`。

**算法**（`shared/usage-windows.js`，都只看一次读数）

- 百分比 `figure`：四舍五入，但用了一点不显示 0%，没用完不显示 100%（1…99）；NaN 当 0。
- 时钟 `elapsedFraction = clamp(1 − (resetsAt − now) / 窗口长度)`：要有重置时间，并且长度是对方报的（`reportsLength`），否则不画。
- 预测 `forecast`：窗口开了不到 3% 不说（一阵猛用除以很小的已过比例会算出离谱的速度：Pulse 实测 5 小时窗口算出 9574 分钟）。已开时长 `open = untilReset / (1 − elapsed) × elapsed`，速度 `used / open`，用完还要 `(1 − used) / 速度`；比重置早就是「会用完」（`runsOut`），并且 2 小时内才给时间（`inMs`）：更远的数不准也不用急。时间说成「about 45 min」「about 1.5 h」，15 分钟以下说 under 15 min（精度是假的，不给分钟）。Pulse 试过按最近几十次读数算速度：同一个 5 小时窗口里差 24 倍，比累计速度（13.4 倍）还抖，所以用累计。
- 头条 `headline`：最满的窗口，一样满取先报的。
- 用完 `isSpent`：对方说用完了，或者到 100%。
- 缓存 `current`：重置时间过了的窗口丢掉（那是上一轮的数），读数超过 24 小时整个不要。

**刷新和出错**（`host/usage/report.js`）：每家距上次问不到 60 秒就用缓存（多个窗口、多次调用都不会多问），除非上次读数里有窗口已经到了重置时间（那个数已经过期，马上再问）。各家并行。
- 登录问题（没登录、过期、401/403）：不显示旧数字（看着像现在的，其实没法更新），显示该怎么做。
- 其它失败（网络、429、5xx、解析不了、代码异常）：旧数字留着，旁边一行灰字写原因；60 秒内不重试。
- 这一家没装（文件没有、`agy` 不存在、钥匙串里没有这一项）：这一家不出现。
- **钥匙串只有 `security` 退出码 44（没有这一项）算「没装」**；锁着（36）、拒绝（51）、取消（128）、10 秒没回应都算失败，旧数字留着。之前任何非 0 都当「没装」，锁屏时 Claude Code 会整块消失、缓存也被覆盖（2026-12-06 Gemini 4 Carbon 审查指出）。`security -w` 遇到不全是可打印字符的内容会输出十六进制：只在 Claude 的 JSON 上解码，不碰 API Key（一个长得像十六进制的 Key 会被解坏）。
- 存或删一家的 Key（`usage key`）时，删掉这一家的缓存：旧数字是旧 Key 的。
- agy 只在说到登录的句子（not signed in、sign in first、unauthenticated…）时算登录问题；单个 auth 不算（断网时的 oauth2 主机名、证书 authority 都带它，会被误当成登出、清掉缓存）。
- 数据目录可能由 agy 的 `open` 垫片先建出来：建目录一律 0700。

**界面**（`herdr-app/mods/wayne-usage/`）：命令面板里的「Usage: Coding Plan Limits」，460 宽的弹窗，和「手机」一样不改布局。每家一块：名字、套餐、多久前读的；每个窗口两行：名字和一句话（Resets in … / Runs out in … / Used up），下面是条和百分比。**条上的竖线是时钟**（窗口过了多少）：填充超过竖线就是比匀速用得快。颜色：正常灰，会在重置前用完是黄（`ansi3`），用完是 `blocked` 色。打开时先显示缓存（`--cached`，不等网络），再刷新，之后开着每分钟一次；关掉就停。

测试：`test/usage.test.mjs`（假 io，不联网、不碰钥匙串；样本是 2026-12-06 的真实回答删减而来）、`test/usage-io.test.mjs`（真实的临时目录、子进程和本机 HTTP 服务；HTTP 不跟随重定向，token 不会被带到别的主机）。实测：`wayne-herdr-mods usage` 在这台 Mac 上 Claude Code、Codex、Antigravity、Grok 都读到了，和 Pulse 同时刻的数一致（Claude 5 小时 53%、周 74%、Fable 88%；Codex 周 70%；Grok 周 20%）。

## 手机上的用量（2026-12-06）

用户：Mac 上有 Pulse 看用量，要的是在 iPhone 上看；选了第三个标签页，「remember elegant!」。

**数据**：手机不自己去问各家（登录和 Key 都在 Mac 上）。Mac 的后台服务多两个只读方法（`host/phones.js` 白名单），都走 `host/usage/store.js`（CLI 也用它）：
- `usage.cached`：缓存里的数，马上回（不问任何一家）。
- `usage.read`：先问到期的几家再回，和 `wayne-herdr-mods usage` 一样每家最多一分钟问一次；同时来的几个请求共用一轮（两台手机加一次下拉不会跑三次 `agy`）。最慢的是 agy（约 7 秒），手机等 45 秒。
- 回的是 `report()`：数字、套餐名、出错的话。不发 token、Key、文件内容。
- 新旧混用：旧手机不会调这两个方法；新手机 + 旧 Mac，Mac 回「未知方法 usage.cached」，标签页显示「Update wayne-herdr-mods on this Mac」，不再接着问 `usage.read`。测试：`test/host.live.test.mjs`（经临时中继真握手调两个方法，用量是假的，不问任何一家）。

**共用的字**：算法和说法从 `host/usage/` 挪到 `shared/usage-windows.js`、`shared/usage-words.js`（手机从 `shared/` 直接引，和 `e2e.js` 一样）：Mac 算数，手机只照 Mac 的说法写字，三处（CLI、Herdr 弹窗、手机）说的一样。`report()` 不再列「没开始的窗口」（用了 0、也没有重置时间：Antigravity 没碰过的 Claude and GPT 两个桶），它只说「全都还在」；对方说锁了的照样列。

**界面**（`ios/src/screens/UsageScreen.tsx`、`ios/src/ui/usage.tsx`、纯逻辑 `ios/src/usage.ts`）：
- 系统标签栏三个标签：Sessions、**Usage**（SF Symbol `gauge.with.needle`）、Settings。大标题「Usage」，右上角不放东西。
- 看的是选中的那台 Mac 的数（用它的登录）；配了不止一台时，列表最后一行小字「From <Mac 名>」。
- 每家一个分组，和 Sessions 的工作区同一种：组标题是程序图标（`ProgIcon` 新的 `icon` 参数：claude、codex、antigravity、grok、opencode、droid）+ 名字，右边是套餐（和行里的百分比对齐：`HEADER_TO_ROW_END`）。
- 每个窗口一行三层：名字 + 百分比（等宽数字）；一根 6 pt 的条；一行小字（Resets in … / Runs out … / Used up …）。整行是一个读屏元素（`role="progressbar"`，标签里有时钟：`Weekly · Fable, 89% used, 57% of its time gone, Runs out before reset · resets in 3d`）。
- **条只用中性色**（填充 `muted-foreground`，底 `track`）。条上那根竖线是时钟（窗口过了多少，`foreground` 色，上下各出头 3 pt，盖在填充上也看得见）：填充超过竖线就是比匀速用得快。**颜色只在小字前面的 6 pt 圆点上**：琥珀 = 会在重置前用完，红 = 用完；正常什么都不放。和 Sessions 的规则一样，不给条和字上色。
- **手机按自己的钟重算**（`asOf`，2026-12-06 Gemini 4 Carbon 审查指出）：每台 Mac 上次的报告留在内存里，打开标签页先显示它；但显示前用 Mac 同一套规则（`current`、`present`）按手机现在的时间再算一遍：已经重置的窗口不显示，读数超过一天不显示数字，年龄跟着长，时钟和预测按现在算。没连上时手机的钟照样每分钟走，旧报告照样变老。之前直接画 Mac 当时算好的数，离开几个小时再回来，已经重置的 5 小时窗口还显示 85%、「just now」。
- **有数字时也说连接和失败**（`usageBanner`，同一次审查）：数字上面一行灰字：Offline / Can't connect / `Couldn't refresh: <原因>`；卡片自己带「Updated 25m ago」。之前有数字时错误只进空状态，看不到。连接正在恢复（connecting）不写，马上就好或者会变成 Offline。
- 卡片最后一行（`accountNote`）：要重新登录（琥珀点 + 正文色，这时没有数字）；没刷新成功的原因（灰，数字留着，超过 10 分钟带「Updated 25m ago」）；数旧了；窗口都没开始（Nothing used yet）；读数超过一天（No recent figures）。旧数里的窗口重置掉了时写「Updated 4h ago」，不写 Nothing used yet（那不是真的）。
- 旧 Mac 没有这两个方法时，之后每分钟也不再问；上一轮（已断开、已换 Mac）晚到的失败不改这一轮的错误。
- 空的时候：Offline / Can't connect / Connecting… / Update wayne-herdr-mods on this Mac / No coding plans signed in on this Mac；第一次等数时是系统转圈。
- 什么时候问：标签页在显示、连着、App 在前台时，先 `usage.cached`（马上有数），再 `usage.read`，之后每分钟一次；换 Mac 重来；下拉立刻问。每台 Mac 上次的数留在内存里，回到这个标签页先显示旧数。缓存那次碰上连接正从中继切到直连（「Disconnected」）也照样接着问新数。

**Claude 的 severity 不是「用完」**（修 bug）：Pulse 把 severity 不是 normal / warning 的都当用完。2026-12-06 实测 Fable 周限额 89.4% 时 `severity: "critical"`、`locked_reason: null`，手机上显示了「Used up」。现在只有 `locked_reason` 或到 100% 才算用完（`host/usage/claude.js`，`test/usage.test.mjs`「severity is how close the limit is」，旧代码上红）。

动态效果：

| 变化 | 做法 | 减弱动态效果 |
|---|---|---|
| 切到 Usage 标签、往下拉刷新 | 系统的 `UITabBar`、`UIRefreshControl` | 系统处理 |
| 新数到了，条变长变短 | 填充是一整条按左边缩放（`scaleX`），`transform` 过渡，主题的 `motion.default` 弹簧（宽度不能过渡，transform 可以，原生跑） | 不动，直接到位 |
| 百分比、小字、圆点跟着变 | 不动画：一分钟才变一次，数字滚动反而抢眼 | — |
| 时钟竖线 | 不动画：一分钟挪不到 1% | — |
| 第一次等数 | 库里的 `Spinner`（系统转圈） | 不画，转圈之外是空白 |
| 大标题滑进导航栏 | 系统 `headerLargeTitle` | 系统处理 |
| 按下 | 没有可按的东西（行只是读数） | — |

测法（要先 `npm run relay:dev`、`node dev/fake-desktop.mjs`，把它打出的链接写进 `ios/probe/link.json`，链接用一次就失效）：`cd ios && nsh test probe/usage.test.tsx --target ios`。`nsh test` 按不到系统标签栏（headless 也不画它），所以这个测试打开 `ios/probe/UsageProbe.tsx`：同一个配对页，配完直接是导航页里的 Usage 标签（左上角一个透明的「Light」点一下切浅色，只在探针里）。fake-desktop 跑的是真的后台服务，所以数是这台 Mac 自己的。截图 `/tmp/shots-usage/`。2026-12-06 结果（iOS 27.2 模拟器 iPhone 18 Pro Max，nsh 0.6.1）：过；深浅色截图里四家都在、对齐、没开始的窗口不显示。纯逻辑：`node --test test/ios-usage.test.mjs`。

## Needs You 浮层

借 board-tui 的形态（快捷键秒弹秒关、一屏看清要你处理的事、单键回复），数据只用 Herdr 和 herd 已经公开的东西，不绑 Vercel Board。

- **入口**：`⌘⇧B` 打开 / 再按关闭（`mod.open:wayne-needs`，Herdr 的 `mod.open` 对已开的会关掉），命令面板也有一项。`mod.json` 声明 `dialog`（宽 90%、高 86%）：居中、压暗、点外面或 Esc 关。
- **三个视图**（⇥ / ⇧⇥ 切换，标题上是条数）：
  - **Needs you**：`terminals()` 里 `live` 且状态是 `blocked` / `error` / `done` 的终端（所有机器，含 `hc run` 起的无窗格子终端），然后是还没收口、有未回应告警的 herd 项目。阻塞和出错在前，其次已完成；同级里等得最久的在前。
  - **Sessions**：所有 `live` 终端，`hc` 子终端缩进在父终端下（父终端不在了就放顶层）。
  - **Herd**：左侧窄项目栏（未收口在前）+ 右侧实时泳道流程图（`flow.js`）：每个成员一列（按出场顺序排，列头显示板上状态与实时终端点）、每帖一个方块、按因果分层、`@` 派活与 `[done]`/`[rework]` 回报走直角圆角连线、未回应的调用落到虚线 `working` 方块、herd-watch 告警标为红菱形短词，点击方块在底栏看原文；每 3 秒随 `~/herd` 刷新并把新帖滚入视野。
- **粒度边界**：L1 终端/会话（OSC 7501 状态 + hc 父子）+ L2 herd 公告板。不读各家 agent 的私有转录（L3）：单 agent 内部要你拍板时，它自己的状态就是 `blocked`，L1 已经能看到；旧 `wayne-board` 就是因为扫转录又慢又脆被删掉的（见下一节）。
- **herd 的规则**（`model.js` `herdProject` + `flow.js`）：最后一帖是 coordinator 发的、以 `[done]` 开头（不带 @）的总结帖，项目算收口。未回应告警 = `alerts.jsonl` 里时间晚于 coordinator 最后一帖的条目；coordinator 在板上发过帖就算回应过。`@name` / `@all` / `@fix` 与打回正则和 `herd-watchd` 一致。
- **右侧预览**：Needs you / Sessions 选中终端时显示 `hc read --lines 0` 画面底部 30 行（去掉提示符下的空行），每 1.5 秒刷新一次；浮层关着时不轮询（它只活在打开期间）。
- **按键**：↑↓ / j k 选，↵（或双击）去那里：有窗格就 `pane.focus {terminal}`，没有就 `terminal.peek`（和 Herdr 自带 agents 列表一样）；herd 去 coordinator 终端。`u` 回复：终端走 `hc send`，对 `blocked` 的加 `--force`（这时你打的字就是对它弹窗的回答，hc 不加这个会拒绝）；herd 走 `herd-post <项目> coordinator <文字>`。Esc 先退出回复，再按关闭。
- **快捷键合并**（`host/herdr-files.js` `mergeKeys`）：`install` 只在用户没绑这个键时加上；用户没有 `keys.json`（Herdr 用内置默认）或文件不是合法 JSON 时不写，免得一个只有我们这一项的文件把默认键全盖掉。代价：Herdr 文档说 keys.json 一旦被改动就整份算用户的，以后 Herdr 新增的默认快捷键要手动加。

## 子 Agent 观测面板（已于 2026-11-24 移除）

2026-11-12 至 2026-11-20 曾实现过跨 Mac / iOS 的子 Agent Metro 拓扑面板（`wayne-board`、`host/board.js`、`host/transcripts.js`、`shared/board.js`、`ios/src/BoardSheet.tsx`）。2026-11-24 按用户决策整条链路移除（不需要子 Agent 拓扑视图，同时省掉后台每 2–4 秒进程/转录轮询与 3,400+ 行维护面）。

- **新旧端混用兼容**：
  - **旧手机 + 新宿主**：新宿主 `ready` 不再携带 `board: true`，旧版已装 iOS App 自动隐藏顶栏拓扑图标且不发起 `board.get`。
  - **新手机 + 旧宿主**：旧宿主发来的 `{ ev: 'board' }` 由 `app/src/term-session.js` `onStream` 通过 `!Object.hasOwn(STREAM, msg.ev)` 安全忽略。
- `install` 会自动删掉 `~/.config/herdr-app/mods/wayne-board/` 与 `~/.config/wayne-herdr-mods/board.json`。

## 地址和域名

- **网页版已停（2026-11-09，用户定的）**：对外只留 iPhone 上的 Herdr App。生产中继的静态资源是 `relay/landing/`（一页停用提示 + `sw.js` 杀开关，删掉旧 PWA 的缓存并注销），`relay:deploy` 只发它；PWA 代码还在 `app/`，本地 `npm run relay:dev` 照常起（`relay/public` 给 dev 冒烟用）。`/v1/*` WebSocket 不变，原生 App 经它连接。Web Push 因此没用了。

用免费的 `https://herdr-relay.sir-housir.workers.dev`。Worker 名 `herdr-relay`，部署后这个地址自动就有，`wrangler.jsonc` 里不写 `routes`。`dsh-pair` 已经在同一个账号下用 `dsh-pair-relay.sir-housir.workers.dev`。

`workers.dev` 在大陆不开代理时经常打不开。手机打不开时，再给账号加一个自己的域名，在 `wrangler.jsonc` 里加一行：

```jsonc
"routes": [{ "pattern": "herdr.<域名>", "custom_domain": true }]
```

换地址的代价：手机网页、配对链接、Web Push 订阅和手机密钥都绑在地址上，所以每台手机要重新扫码配对一次，并重新添加到主屏幕。

## 直连（WebRTC，已实现）

中继在 Cloudflare，手机到 Mac 一次往返约 230 ms（本机实测：经中继 p50 229 ms）。直连时数据点对点走，本机实测 p50 0.4 ms。

```
1. 手机 ──中继（已加密、已认证）──▶ Mac   rtc.offer {sdp}  →  {sdp}（answer）
2. 手机 ◀──────── WebRTC 数据通道 ────────▶ Mac
3. 在数据通道上重新做一次握手和设备认证（跟中继连接完全一样），Mac 把它当作连接 rtc:<n>
```

- **谁能发 offer**：只有已经认证的手机（`rtc.offer` 在白名单里，只在 ready 之后能调）。数据通道上不认证就什么都做不了。
- **两层加密**：WebRTC 自己的 DTLS，加上我们自己的端到端加密。
- **地址**：不逐个交换地址（不 trickle），offer 和 answer 里一次带全。手机的局域网地址被浏览器藏成 `xxx.local`（mDNS），Mac 端的 werift 会去解析；解析不了，也能从手机发来的连通检查里学到地址。STUN 用 `stun.cloudflare.com:3478`。
- **分片**：数据通道上一条消息最多 16 KB（`shared/pieces.js`），长消息分片发。
- **切换**（`app/src/direct.js` 的 `Duo`）：
  - 中继连上后 0.5 秒试直连。成功后所有调用都走直连，正在看的终端在直连上重新打开；中继那条连接收到 `link.idle`，关掉它的流，留着备用。
  - 直连每 5 秒 ping 一次，15 秒没回音就算断。断了马上回到中继，终端在中继上重新打开；之后 3 秒、15 秒、1 分钟、5 分钟再试。
  - 打不通（比如手机在蜂窝网络、Mac 在 NAT 后面）就一直用中继，跟以前一样。
- **看得到**：首页状态写「已直连」或「已连接」（中继）。`localStorage['herdr-relay.direct'] = 'off'` 只用中继，用来对比。
- **主机端**：`host/rtc-link.js`，用纯 JS 的 werift（不用原生模块），打包进 `dist/wayne-herdr-mods.mjs`（打包后 1.5 MB）。最多 6 条直连，多了关最旧的。

测试：`test/rtc-link.test.mjs`（主机端，werift 扮手机），`dev/rtc-smoke.mjs`（无头 Chrome，10 项：自动直连、终端、83 KB 回复分片、断开退回、再直连、关掉直连）。

真机：2026-11-03 在 iPhone 上的 **Chrome** 里打通，首页显示「已直连」。iPhone 上的 Chrome 也用 WebKit 引擎（苹果要求，欧盟以外），WebRTC 和 Safari 是同一套，所以 Safari 很可能也行，但没直接试过。蜂窝网络下能不能打通也没试过。

### 局域网直连（原生 App，2026-11-24）

原生 App（QuickJS）无 `RTCPeerConnection`，此前全部流量走海外 Cloudflare 中继（实测高峰期吞吐低至 ~7 KB/s，单次 `term.open` 含双份 400 行历史可达 145–183 KB，造成 5–28 秒排队卡顿）。

- **架构（`host/lan-link.js` + `ios/src/lan-duo.ts`）**：
  1. Mac 宿主启动零依赖本地 RFC 6455 WebSocket 服务（`0.0.0.0:0` 随机端口，`/v1/lan`，开启 `TCP_NODELAY`，最多 16 路连接，未认证连接 10 秒超时且满载时绝不驱逐已认证手机，过滤回环与 `.0`/`.255` 虚拟网段并优先 `en0`/`en1` Wi-Fi IP），连接 id 为 `lan:<n>`。
  2. Mac 在已加密的 `ready` 帧里附带可选字段 `lan: ["ws://<ip>:<port>/v1/lan", ...]`；手机端同时把最近可用的 `lan` 缓存到 `Storage["herdr-relay"]`，冷启动时与中继并行竞速，同局域网下毫秒级直连。
  3. 每条局域网连接在 `host/phones.js` 上运行**完全相同的 X25519 + XSalsa20-Poly1305 端到端加密握手与已配对设备认证**，不开放明文通道、不绕过白名单。
  4. `LanDuo` 维护「局域网直连 + 中继热备」双通道：直连就绪后立刻切换并通知中继 `link.idle`；走出 Wi-Fi（切 5G）直连断开时毫秒级无缝退回中继，并在回到前台或退避周期后自动重试局域网直连。
  5. iOS 宿主（`ios/host/project.yml`）声明 `NSAppTransportSecurity.NSAllowsLocalNetworking = true`（公网仍强制 HTTPS/WSS）与 `NSLocalNetworkUsageDescription`。
- **协议兼容**：
  - **旧手机 + 新宿主**：忽略 `ready.lan`，照常走中继。
  - **新手机 + 旧宿主**：无 `ready.lan`，照常走中继。
- **同步减负（同时加速中继/5G 场景）**：`host/phones.js` 将首屏历史 `HISTORY_LINES` 从 400 行收敛至 150 行（首屏流量降约 62%）；`reprint()` 在首次捕获后立即清掉 `stream.resizedAt`，避免缩放重印结束后正常 `agy` 的 `ESC[2J` 帧被误扣 1 秒；`ios/term/term.js` 停发每 500 ms 一次的常规 `reason: "sync"` 日志，不再与终端字节争抢上行通道。

## 安全

- 配对过的手机能往终端打字，权限等于这台 Mac 的 shell。所以必须配对确认，设备可以单独移除，状态文件权限 0600（`~/.config/wayne-herdr-mods/state.json`）。
- 中继只见密文和连接时间、大小这类元数据。
- 推送只发概要（「t6 claude-code 等你确认」），不发终端内容。
- herdr-core 的 socket 没有密码（官方文档说不要转发给不信任的人），所以宿主进程只把上面表格里的接口转给手机，不转发任意 RPC。`machine.exec`、`file.*`、`terminal.run`、`server.*` 一律不开放。
- 文件浏览与预览接口（`files.*`）是纵深防御边界：只允许读取当前 `herdr-core` 工作区与终端所在目录（若某个终端的 `cwd` 在 `~`，则该终端对应的根目录即包含 `~`），每次访问均通过 `realpath` 校验不越出该根目录并屏蔽 `.git` 内部文件。

## 目录

目录边界和「放进这里的判断标准」见 `AGENTS.md` 第 1 节；这里只记每个目录的来历。

```
shared/      e2e.js 从 dsh-pair 复制；pieces.js（直连分片）、coast.js、wheel.js 新写
relay/       从 dsh-pair 复制：Worker + DO + 静态网页（relay/public 是 app/ 的构建产物）
host/        新写：中继连接、配对、hc 适配、推送、语音、命令行；打包成 dist/wayne-herdr-mods.mjs
app/         新写：手机网页（终端列表 + xterm.js 终端页），build 到 relay/public
herdr-app/   Herdr.app 里我们的界面；build 时打进 dist/，install 写到 ~/.config/herdr-app/
SKILL.md     给 agent 的用法；`--skill` 打印它，install 装进 ~/.agents/skills/wayne-herdr-mods
test/        npm test：单测 + host.live.test.mjs（全链路，自己起临时中继 test/local-relay.mjs）
dev/         需先起东西的冒烟与跑分：fake-desktop.mjs（假 Mac）、*-smoke.mjs（无头 iPhone）、bench.mjs
probe/       herdr-core 行为探针：hc.mjs（分帧客户端）、sync.mjs、create.mjs、credit-window.mjs、wheel-batch.mjs
bench/       results.jsonl：每次跑分每条路径一行，带 commit（report.html 不提交）
ios/         nsh 原生 Herdr iOS App（App.tsx + host/ Swift 宿主，见「原生 App（nsh）」）
shell/ios/   原型：WKWebView 薄壳 + install.sh（已停）
docs/        issues/（待办队列）、native-app.html（I-004 的设计原型）
.scratch/    排查数据、临时截图（不提交）
```

后台常驻：`~/Library/LaunchAgents/` 下放一个 LaunchAgent，复制安装，不用软链接。它不启动、不重启 Herdr.app 和 herdr-core；herdr-core 不在时只报离线，等它回来再连。

## 验证

| 步骤 | 内容 | 结果 |
|---|---|---|
| 1 | `probe/sync.mjs`：herdr-core 多 viewer 规则 | 21/21 过 |
| 2 | `test/host.live.test.mjs`：真宿主 + 本地中继 + 模拟手机 + scratch core。配对、列表、首屏、Mac 打字手机看到、手机打字 Mac 看到且尺寸不变（不带 `fit`）、5 MB 输出（credit 不卡）、发送框、快捷键、白名单外方法被拒、手机布局（`fit` / `term.fit`：手机、Mac、离开、转屏、乱填的尺寸）、断开后用同一设备 resume | 过 |
| 3 | `dev/ui-smoke.mjs`：无头 Chrome 模拟 iPhone，连 `dev/fake-desktop.mjs`。欢迎页、首页分组、「需要你」、终端页、按 1 回答菜单、shell 打字、设置、深色 | 过，截图在 dev/shots，无页面错误 |
| 4 | 部署后在真 iPhone 上扫码，在 Herdr.app 的真实 agent 终端上操作一次 | 2026-11-02 过：iPhone 配对成功，从手机给 Herdr.app 里正在运行的 Claude Code 发了一条消息，agent 收到了 |

本地跑法：`npm test`（`host.live.test.mjs` 自己起一个临时中继；要用自己的中继就设 `RELAY=http://127.0.0.1:8799`）；看界面：`node dev/fake-desktop.mjs` 打印配对链接，`node dev/ui-smoke.mjs "<链接>"`。

## 画面不闪（2026-11-04）

用 `dev/flicker-smoke.mjs` 逐帧数（xterm 每画一帧就检查一次画出来的缓冲区）。程序把自己的尺寸和一条同宽的标尺画在屏幕上；测试自己扮成一个 Mac 窗口，把终端尺寸改 12 次；然后同一页面重开终端（和中继 / 直连切换、重连走同一条路）。

| 问题 | 原因 | 改法 | 改前 | 改后 |
|---|---|---|---|---|
| Mac 拖窗口时手机花屏 | 尺寸从事件通道来，字节从流里来，两边不同步 | 显示流用 `resize_notifications`，`size` 和输出同序；手机收到 `size` 先开同步输出（DEC 2026，xterm 暂停绘制），改格子，等整屏重画画完再画 | 23 帧里 12 帧坏 | 0 |
| 重开时闪白、闪半屏 | 先 `xterm.reset()` 清空，再等首屏过网络 | 不 reset。herdr-core 的每次整屏重画都以 `CAN ESC[!p ESC[?2026l` 开头：手机把这个「同步关」换成「同步开」，结尾再关（`app/src/paint.js`），一帧换完。重开时历史在重画切回主屏幕之后清掉，由重画补回，不丢不重 | 1 帧坏 | 0 |
| emoji 后面的字错位 | xterm 默认按 Unicode 6 算宽度，Ghostty 按新标准、VS16 变宽 | `@xterm/addon-unicode-graphemes`。测法：程序问 herdr-core 里的 Ghostty 光标在哪（`ESC[6n`，core 自己回答），手机必须把 `|` 画在同一列 | 👍 🤖 ⚠️ ✍️ 差 1 格 | 19 种字符全对 |
| 大的重画拆成几条消息，可能画半帧 | herdr-core 每帧最多 16 KB | 宿主把输出攒 4 ms 合成一条再发 | 没单独测 | 重画整条到达（上面两项依赖它） |

尺寸变大时，程序重画之前会有一两帧「旧画面在大格子上」。这是 herdr-core 自己屏幕的真实样子，Mac 上也一样，测试单独计数，不算坏帧。

## 重印整段对话（2026-11-05）

**现象。** 手机打开一个长对话，先看到对话从头往下滚，过好几秒才看到输入框。

**原因。** 不是首屏慢。首屏是 herdr-core 给的「当前屏幕 + 400 行历史」，几十 KB，马上到。慢的是之后：手机按自己的格子主导尺寸（57 列），用主屏幕的 agent（Antigravity 的 `agy` 等，不用备用屏幕）收到尺寸变化后，先清掉回滚历史（`ESC[2J ESC[3J`），再从第一句开始把整段对话重印一遍。长对话有几 MB。

- herdr-core 每个流只有 256 KB 信用（credit），落后超过 4 MB 才改发新的一屏。所以几 MB 的重印会整段走中继，每一轮都等手机确认。
- `agy` 把重印包在同步输出里（`ESC[?2026h … l`）。但 xterm 最多等 1 秒，到时间就把已经到的部分画出来。所以你看到的是从顶上开始滚。
- Mac 窗口改尺寸时也一样：程序按 Mac 的宽度重印，整段发到手机。

**改法（`host/phones.js` `reprint()`）。** herdr-core 自己的重画从不清回滚历史。所以程序输出里出现 `ESC[3J`，就说明后面是重印。

1. 从这里起（连同前面紧挨着的 `ESC[2J` / `ESC[H`），宿主先扣住输出。手机上的旧画面不动。
2. 程序安静 100 ms（最多等 1 s）后：扣住的不超过 64 KB（比如 shell 的 `clear`），原样发出。超过 64 KB，就丢掉，再 attach 一次显示流。herdr-core 新给的首屏就是重印的结尾：当前屏幕 + 400 行历史。
3. 这一条 `out` 带 `fresh: true`。手机先清掉旧历史，再在一帧里画完（`paint.js` `clearHistory`）。

记录：每次超过 16 KB 的重印，Mac 写一条 `reprint`（`kb` 大小、`fresh` 是否换成新首屏、`ms` 从开始重印到新画面），进体验记录，报告页的「全部数字」里有 `reprint.kb` 和 `reprint.ms`。

代价：手机上能往回翻的历史，从「整段对话」变成新首屏带的那些（2026-11-24 起 150 行）。更早的要翻到顶时再取，见「往回翻历史」。

**测法。**

| 场景 | 改前 | 改后 |
|---|---|---|
| `agy` 1500 行对话，手机按 57x55 打开（真宿主 + 本地中继） | 645 KB，从头重印 | 61 KB，1 次 fresh，311 ms 收完 |
| `test/host.live.test.mjs`：`clear` 后打印 2 万行 | 超时（没有 fresh） | 只收到结尾，不到 120 KB |

单元测试：`test/paint.test.mjs`（无界面 xterm 实际执行字节：同步开关的位置；主屏、备用屏、程序在断线期间进出全屏，历史都不丢不重）、`test/stream-sync.test.mjs`（模拟 15:35 黑块日志场景）。兼容：新手机页 + 旧宿主（没有 `sized`）回到旧做法；旧手机页 + 新宿主照常工作（忽略 `size`）。

**2026-11-24 黑块根因修复（真机日志 `07:35:40Z–07:35:54Z` `t93`）**：
1. **同尺寸重复 `size` 导致 1 秒同步锁死**：`host/phones.js` `onResize` 在 `cols === stream.cols && rows === stream.rows` 时不再发重复 `size` 事件（记 `stream.resize_noop`）；`ios/term/term.js` 收到同尺寸 `size` 也不写 `SYNC_ON`，同时为真实尺寸变更增加 600 ms 安全解锁定时器（`term.sync_unlock`），防止 xterm 长时间锁死黑屏。
2. **`atomic()` 误关程序自带同步块**：`app/src/paint.js` 仅在 `body` 末尾不存在未配对的 `ESC[?2026h` 时才追加 `SYNC_OFF`，避免 4 ms 合并批次把程序刚发出的 `ESC[?2026h ESC[H ESC[2J` 提前解锁画出全黑半屏。
3. **缩放后独立的 `ESC[2J` 清屏透传**：`host/phones.js` `reprint()` 在缩放后 2000 ms 内除 `ESC[3J` 外也扣住独立的 `ESC[2J`（跳过 `herdr-core` 自带 `PAINT_BYTES`，并向前一并回退 `ESC[H` 与 `ESC[?2026h`），避免清屏帧先于 `ESC[3J` 大重印到达手机闪黑。

没验证：真 iPhone + Cloudflare 中继（约 230 ms）上的手感；Safari 的 WebKit 里的同步输出（xterm 自己实现，不依赖浏览器，预计一样）。

## 往回翻历史（2026-11-27）

问题：用户录屏（2026-11-27）往上拖终端，拖到一半就停了。不是滑动坏了：首屏只带 150 行历史（2026-11-24 `cba2bb9` 为中继提速从 400 行减到 150），手机上就只有这些（宿主日志 `baseY: 151`）。用户定的：首屏 150 行不变，但要能一直往上看历史。

herdr-core（`hc` 0.1.22，2026-11-27 `probe/history.mjs` 实测）能给的：`terminal.attach` 的 `history: N` 只给「最近 N 行 + 当前屏幕」，带颜色，按领头的格子（手机的 57 列）排好；没有「从第几行开始」。再开一个只看的视图不影响已有的视图（0 字节），也不改尺寸。150 / 600 / 2000 行分别约 12 / 41 / 130 KB；它自己留大约 2760 行（要 5000 给 2762）。`terminal.read` 是纯文字，不用。

做法：
- **打开**：照旧当前屏幕 + 150 行。`term.open` 的回答多一个 `hist: 150`（首屏带多少）。
- **要更多**：手机发通知 `term.more {s, have}`。Mac（`host/phones.js` `more()`）把视图重新 attach，`history` = `have` 的两倍，至少 `HISTORY_STEP`（直连 2000、中继 600：中继最慢时约 7 KB/s，第一步小一些，少挡打字回显），最多 `HISTORY_MAX` 5000。新视图的首屏作为一帧 `fresh` 发出，带 `hist`（这帧带多少行）和 `older: true`（还是这个屏幕，只是历史更长）。和重印用同一段 `reattach()`；重印或另一次 attach 进行中时忽略，手机会再要。重印后的新首屏又是 150 行（`hist: 150`，没有 `older`）。
- **什么时候要**（纯函数 `app/src/history-more.js`，页面 `ios/term/term.js` 只量和计时）：首屏画完、安静 1.2 秒后后台要一次（一直有输出最多等 4 秒）；之后每当离顶部不到一屏就再要。同时只有一次在路上；12 秒没等到就放开。画出来的历史比说好的少（差 2 行以上）、`older` 那帧没有变多、或到了 5000：就是最早，不再要。
- **重新 attach 的规矩**（`reattach()`，2026-11-27 独立评审后改）：等 attach 期间，旧频道的 `onResize` 忽略（它的首屏是按旧格子画的，不能让尺寸通知跑到新首屏前面）；切到新频道时丢掉旧频道还没发的字节（新首屏已包含它们），不在新首屏前补一帧旧画面；重印的丢弃逻辑在这期间照常吃掉旧频道的字节，几 MB 的重印不会漏给手机。
- **收齐再写，不跳**：超过 herdr-core 信用窗口（256 KB，约 5000 行彩色）的首屏会分段到，下一段要等手机确认后才发（实测 2026-11-27：2000 行彩色 127 KB 在 2.6 ms 内到齐，5000 行在 256 KB 处停住）。所以 `older` 帧在页面先收着（字节照常在收时就确认，不然 herdr-core 会停在窗口），350 ms 没有新段（最多 900 ms）才一次写入：边收边写会把同步字节插进多字节字符里、按半截历史误判「已到最早」、并把读者的行顶走。写入前记下「读者顺的那行离底部几行」，写完滚回同一距离；本来在底部就留在底部。旧历史在同一帧里先清掉再画（`paint.js` `clearHistory`），不会重复。重印过程中 xterm 因清屏触发的 `onScroll` 不算读者翻页，不因此发 `term.more`。
- **顶上的字**：翻到最顶时，屏幕顶部一个小胶囊：要着时「加载更早…」，到头了「已到最早」。淡入 180 ms，减弱动态效果时直接出现。
- xterm 的 `scrollback` 从 3000 提到 5200（`MORE_MAX` + 200）。

代价：每次多要，已有的那段和屏幕要再发一遍（herdr-core 没有偏移）。翻倍要，总共发的不到最后行数的两倍；到 2400 行大约多发 190 KB。全屏程序（vim、htop）没有历史，不要。以后 herdr-core 要是支持「从第几行取多少行」，只取缺的那段。

兼容：旧手机 + 新 Mac：不发 `term.more`，多的字段忽略，和以前一样。新手机 + 旧 Mac：打开的回答没有 `hist`，页面从不要；就算发了，旧 Mac 的 `notify` 不认识也只是忽略。

测法：
- `test/history-more.test.mjs`：什么时候要、要多少、什么时候是最早、顶上的字。
- `test/term-session.test.mjs`：`more` 只在活的流上发；`hist` / `older` 传到页面。
- `test/host.live.test.mjs`：真 herdr-core + 本地中继，`term.more {have: 150}` 得到一帧 `hist: 600, older: true`，里面有首屏没有的行和当前屏幕，之后照常打字；`have: 5000` 什么也不发。
- `node dev/history-smoke.mjs`：真页面（无头 Chrome）+ 真 herdr-core 首屏，手指拖动。后台自己要一次；读到一半时历史到了，同一行还在同一处（`row 2879 → row 2879`）；分成两段到的首屏，两段前后都是同一行（`row 2349`），也不会误判最早；一直往上，要 150 → 600 → 1200 → 2400，到 herdr-core 留的最早一行（`row 0239`）停住，顶上「已到最早」。
- `test/stream-sync.test.mjs`：重印被丢弃的字节在重新 attach 期间也不会漏到手机；attach 期间旧频道的尺寸通知不会跑到新首屏前面。

评审：2026-11-27 由 gemini-4-carbon-high 独立盲审（`.local/reviews/history/`），四个阻塞问题（分段首屏、重印期间误发请求、旧频道尺寸通知、重印丢弃失效）都按上面改了；复审确认全部 FIXED。复审的两条非阻塞提醒也改了：任何 fresh 首屏写入期间都不算读者翻页（`painting` 计数，不只是 older）；`reprint()` 里遗留的 `r.reattaching` 改用 `stream.reattaching`，不会在 attach 期间反复重排结束定时器。

## 体验记录（2026-11-04）

目的：手机上的体验要能量出来，每次改动后知道是变快还是变慢。三部分：

| 部分 | 在哪 | 做什么 |
|---|---|---|
| 手机自动记录 | `app/src/metrics.js`、`ios/src/metrics.ts` | 网页版与原生 iOS App 一直记下面的事件，连接就绪稳定后、前台每 15 秒、切入后台时，用 `metrics.put` 发给 Mac |
| Mac 存储 | `host/metrics.js` | 每条一行 JSON，写进 `~/.config/wayne-herdr-mods/metrics/YYYY-MM-DD.jsonl`，保留 30 天 |
| 报告页 | `host/metrics-report.js` | `wayne-herdr-mods metrics` 生成一个 HTML（不联网），按路径分开看中位数、慢的尾巴、单次连接存活与断线原因 |
| 对比统计 | `dev/conn-stats.mjs` | 只读汇总本机 `metrics/*.jsonl`、`ios-client.log`、宿主日志与 macOS `sshd` 系统日志，对照建连分段耗时与长连接存活 |
| 模拟跑分 | `dev/bench.mjs` | 无头 Chrome 模拟 iPhone，连 `dev/fake-desktop.mjs`，按固定脚本操作，结果写进 `bench/results.jsonl` |

术语：

- **p50**（中位数）：一半的次数比它快。
- **p95**：最慢的 5% 从这里开始。体验差通常在 p95，不在 p50。
- **路径**：手机到 Mac 的通道，「直连」（WebRTC）或「中继」（Cloudflare Worker）。

事件（手机只记时间和种类，不记屏幕内容，不记打了什么字）：

| 事件 | 字段 | 从哪到哪 |
|---|---|---|
| `echo` | `net`、`paint` | 在安静的终端里按一个键（之前 300 ms 没有输出）→ 第一段输出到达 / 画到屏幕上（xterm 画完后的下一帧） |
| `open` | `ms`、`again` | 点开终端（`again`：重连后重新打开）→ 第一屏画出来；15 秒没画就不算 |
| `resume` | `away`、`ready`、`paint` | 切回页面 → 连接可用 → 终端画出来；5 秒内没有新画面（屏幕本来就对），`paint` 是 null |
| `rtt` | `ms`、`n`、`ice`、`pair` | 一批记录发到 Mac 再收到回复：顺便量一次往返（含连接里的排队）。直连时再加 WebRTC 自己量的网络往返 `ice`（不含排队）和路径种类 `pair`（`host` 同一个网络、`srflx` 穿过 NAT、`relay` 走 TURN；不记地址）。`ms` 远大于 `ice`：慢在我们的排队；两个都大：慢在网络 |
| `link` | `status` | 连接状态变化：数断线 |
| `scroll` | `mode`、`ms`、`n`、`p95`、`long`、`steps`、`coast`、`lag`、`lagMax`、`answered`、`kb` | 一次滑动（加惯性）：帧间隔的 p95 和超过 50 ms 的帧数；全屏程序里每个滚轮步到「程序回应它的画面」画出来的延迟（见「滑动延迟」）。旧记录叫 `frames`，只有帧间隔 |
| `macscroll` | `steps`、`coast`、`prog`、`progMax`、`kb`、`behind`、`ms` | Mac 自己记（`src: mac`）：一次滑动里写给程序的滚轮步、程序回应用时、程序输出多少、最多有多少字节在路上 |
| `op` | `op`、`key` | 用了什么：按键栏的键（记键名）、粘贴、语音、图片、打开、返回 |
| `connect` | `why`、`ms`、`wsMs`、`roomMs`、`hsMs`、`attempt` | 一次建连分段耗时（2026-11-11 补）：`wsMs`（WebSocket TCP+TLS+代理打开）、`roomMs`（中继房间 `\0online`）、`hsMs`（`hello` → `ready` 端到端握手）、`ms` 总耗时，`why` 记录本次重连由什么触发（`boot`、`wake_asleep`、`wake_closed`、`wake_pong`、`ws_close`、`desktop_online` 等） |
| `drop` | `reason`、`stage`、`ready`、`upMs`、`idleMs`、`code`、`rs` | 一次连接断开（2026-11-11 补）：`upMs` 为连接就绪到断开的存活时长（未就绪为 `null`；越长越稳，单独汇总为 `uptime`，不放进「越大越慢」的 `MEASURES` 以免 `dev/bench.mjs` 把存活变长误判为延迟退化）；`wake_closed`（`rs > 1`，系统已关 socket）与 `wake_asleep`（`rs <= 1`，socket 仍标 OPEN 但因静默超过 30 秒被主动重连）分开记 |
| `wake` | `action`、`idleMs`、`rs`、`rttMs` | 回到前台时 `Link.wake()` 的决策（2026-11-11 补）：`ping_ok`（未满 30 秒发 ping 收到回复，记 `rttMs`）、`ping_timeout`（4 秒未回触发 `wake_pong`）、`wake_asleep`、`wake_closed`、`connect`、`connecting` |

规则：

- Mac 按白名单逐条检查每个字段（事件名、类型、字符串最长 40）。不在名单上的字段丢掉，类型不对或未知事件名的单条跳过，不影响同批其它事件。一批最多 500 条。设备 id 只存前 8 位。
- 新旧混用兼容：新手机 + 旧 Mac 时，旧 Mac 跳过不认识的 `connect`/`drop`/`wake`，其余 `echo`/`open`/`resume`/`rtt`/`link`/`op` 照常落盘，不报错；旧手机 + 新 Mac 时，原有全部事件定义不变。
- 手机连不上 Mac 时最多攒 400 条，旧的先丢。Mac 不认识 `metrics.put`（旧版本）时也只是攒着，不报错。
- 页面版本：build 时写进 `__APP_V__`（`<commit>[+]·<build>`，`+` 表示有没提交的改动），每条记录带着，方便按版本对比。
- 报告用 dataviz 的配色：直连蓝、中继橙，浅色和深色都过了校验；每条线有文字标签，不只靠颜色；每个数字都在表格里有。

模拟跑分的脚本（每条路径一样）：反复打开终端；一次按一个键（间隔 450 ms + 2×延迟，保证终端是安静的）；按键栏 ↑ ↓；上下拖动终端；切到别的标签页再回来，长的那次让连接以为睡了很久（和 iOS 后台回来走同一条路：`link.js wake()`）。路径：直连、中继、中继 + 150 ms 往返（WebSocket 的每条消息各方向延迟 75 ms，模拟离中继远的手机网络）。中位数比上次同一路径慢 20% 以上且多于 10 ms，退出码是 1。

不用 Chrome 的页面冻结（`Page.setWebLifecycleState frozen`）模拟后台：解冻后页面一直是隐藏状态，不再出帧，量出来的不是真的。

第一次跑分（2026-11-04，本机，每格 p50 / p95，毫秒）：

| 路径 | 打字到看见 | 打开终端 | 长时间离开后回来：重连 / 画出来 | 往返 | 滑动慢帧 |
|---|---|---|---|---|---|
| 直连 | 12 / 31 | 17 / 29 | 25 / 49（走中继，见下） | 3 / 9 | 17 / 18 |
| 中继 | 12 / 31 | 23 / 34 | 24 / 56 | 4 / 6 | 18 / 18 |
| 中继 + 150 ms | 161 / 167 | 176 / 185 | 410 / 758 | 156 / 157 | 17 / 17 |

读法：

- 本机上，打字到看见约 12 ms，其中数据到达约 8 ms，画只多约 4 ms。网页本身不是瓶颈。
- 延迟 150 ms 时，打字和打开都约等于一个往返，没有多余的来回。
- 长时间离开后回来要约 5 个往返。离中继远时这是最慢的一步。拆开看：

  | 步骤 | 往返 |
  |---|---|
  | 中继说「电脑在线」 | 0.5 |
  | 握手 hello → welcome | 1 |
  | 手机发 auth → Mac 回 ready | 1 |
  | 刷新终端列表 | 1 |
  | 重新打开终端 → 画出来 | 1 |
- 直连的手机睡醒后先用中继，直连过一会儿才回来。
- 短暂离开（0.8 秒）后屏幕本来就是对的，什么都不用重画，`paint` 是 null；所以「回到页面」的数字只来自要重画的那几次。

优化一（2026-11-04）：省掉两个往返。

1. **Mac 提前回 ready**（`host/phones.js`）：握手时 Mac 已从 hello 认出手机的公钥。认识的手机，`ready` 紧跟 welcome 一起发，不等 auth。安全上不变：`ready` 用会话密钥加密，密钥里有手机私钥参与的 DH（`dhPEd`），只有持有手机私钥的一方能读。手机接着发的 auth 是证明：收到之前，这台手机不算在线，发来的任何东西也不处理（重放一个旧 hello，只能拿到一条读不了的 `ready`）。旧版手机网页照常工作：它收到 `ready` 只是早了一个往返。已配对的手机又扫了一次码，也按「已配对」直接放行（手机端 `pairing` 标记照样保存这台电脑）。
2. **重连后先打开终端**（`app/src/main.js`）：重新打开终端和刷新列表同时发，不再一个等一个。

结果（中继 + 150 ms）：长时间离开后回来，重连 410 → 260 ms，画出来 738 → 430 ms。其他测量没有变慢。`test/host.live.test.mjs` 检查：`ready` 在 auth 之前到达；auth 之前不在线；auth 之后请求有回应。

剩下的 0.5 个往返（等中继说「电脑在线」）要改中继协议，没做。真实网络上还要加 TCP 和 TLS 握手（模拟里没有），所以真机上的数会更大，要看手机的真实记录。

## 滑动延迟（2026-11-04）

用户反馈：在全屏程序（Claude Code）里滑动「不跟手」，不卡，但有延迟。

真机记录：滑动时帧间隔 p95 = 18 ms，手机画得不慢。但直连往返 p50 = 433 ms，滑动中有一次 2493 ms。

原因：手指每移一行发一个滚轮步，程序回应一段画面。每步重画一整屏（几 KB）的程序最糟。重画的数据比网络带得快，就在路上排队。herdr-core 给每个查看者 256 KB 的窗口（`probe/credit-window.mjs` 测的），落后时它按顺序补发旧数据，不跳到最新画面。所以屏幕显示的是几百毫秒到两秒前的画面。

怎么量（都写进体验记录）：

- 手机的「滑动到画面跟上」（`scroll.lag`）：两边用同一个办法数滚轮步（`shared/wheel.js`）。Mac 在每段输出上标 `w`：这段输出开始时，程序已经收到了手机的第几个滚轮步。手机记下每一步的发送时间，画出 `w` ≥ 这一步的第一屏时算一个延迟。只看「下一段输出什么时候到」不行：排队的旧画面也会到，延迟会显得很小。
- Mac 的 `macscroll`（`host/scroll-watch.js`）：程序回应滚轮要多久（`prog`，不含网络），最多有多少字节发出去了但手机还没画完（`behind`）。两个合起来，能分清慢在程序还是在网络。

怎么改（`host/phones.js`）：Mac 控制滚轮步的节奏。

- 在路上的数据超过 12 KB，或者上一步程序还没回应（最多等 100 ms），新的滚轮步先攒着；条件满足时一次交给程序。程序读到一批，只重画一次。
- 步子不丢、顺序不变；打字等其他输入来了，先把攒的步交出去，再交这次的输入。松手后的惯性（Mac 跑的）也走同一条路；手指再按下时，攒着的惯性步作废。
- 手机画完 8 KB（或 30 ms 内）就确认一次（原来要 32 KB），Mac 才知道手机画到哪了。旧版手机网页照常工作，只是确认得粗一些。

结果（`node dev/bench.mjs --scroll`，`dev/scroll-app.py` 模拟每步重画整屏的全屏程序；每格 p50 / p95，毫秒）：

| 路径 | 改之前：跟上 | 改之后：跟上 | 改之前：最大落后 | 改之后：最大落后 | 在路上最多 |
|---|---|---|---|---|---|
| 中继（本机） | 18 / 52 | 18 / 34 | 68 | 68 | 51 → 10 KB |
| 中继 + 150 ms + 1 Mbit/s | 318 / 1835 | 285 / 318 | 2636 | 469 | 231 → 21 KB |

慢网下 p50 接近下限：一个往返（150 ms）加一屏的传输时间。再往下要么网络更快，要么在手机上先挪画面（以前试过，「先挪、等重画到了再弹回」不好，没再做）。

Claude Code 自己怎么回应（`probe/wheel-batch.mjs`：复制一个旧会话，在临时的 core 里打开，60×40）：

| 发法 | 程序写回 | 分几段 |
|---|---|---|
| 1 步 | 约 240 字节 | 1 |
| 20 步，一步一写，间隔 8 ms | 8–10 KB | 19 |
| 20 步，一次写 | 6–9 KB | 4–8 |

- Claude Code 每步只写约 450 字节（只更新变了的部分），不是整屏。合起来写不省字节（它自己做平滑滚动），只少了分段。合并写它照常接受。
- 所以在 Claude Code 里，只有网络慢到每秒带不了几十 KB 时才会排队。网络正常时，滑动的延迟主要就是一次往返：滚轮步到 Mac，画面回手机。
- 真机（2026-11-04 下午，旧版网页）直连的往返是 433–609 ms，滑动中有一次 2493 ms。这比同一个 Wi‑Fi 下应有的几十毫秒大得多。`rtt` 里含我们的排队，分不清是网络慢还是排队，所以 `rtt` 加了 `ice` 和 `pair`（见上表）。下一批真机记录会说明慢在哪。

## 终端页怎么显示

字号固定 12px（看得清）。平时终端就是手机的格子（见「多个窗口怎么同步」第 3 条），不用平移。Mac 在主导时，终端是 Mac 的列数和行数：110 列在 430pt 宽的 iPhone 上约 807px 宽，手机先显示左边约一半，左右滑动看其余部分（浏览器原生横向滚动，`touch-action: pan-x`）。不用 CSS 缩放：xterm 从 DOM 量字格，缩放会量错。

**跟随最新，和终端一样（2026-11-04 改）。** Mac 窗口常比手机高（例如 Claude Code 在 267x58 的窗口里，输入框和状态栏在第 55–57 行，手机一屏只有约 39 行）。规则：

- 画面停在最新处（最后一行有字的行和光标都在屏幕里）时，有新输出就一直跟着。
- 手指往上翻，就停下，右下角出现 ↓。翻回最新处，或点 ↓，就恢复跟随。打字、点快捷键也恢复。
- 左右平移只影响左右，不停止上下跟随。平移后左右不再跟光标，下次打字再跟。

改前：手指一碰（`touchmove`）就永久停止跟随，手机只显示终端上半部分，输入框和状态栏看不到，不像终端。测法：`dev/follow-smoke.mjs`（160x100 的 Mac 窗口里画 Claude Code 形状的画面，每 300 ms 一行新输出；检查首屏、平移后、上翻后、点 ↓ 后看到的行）。

**⏺ 画成字，不画成 emoji。** Claude Code 每条回复前的 ⏺（U+23FA）默认是文字样式，Ghostty 画成一格的圆点。iOS 没有带这个字的文字字体，WebKit 退到 Apple Color Emoji，画成蓝色按钮（真 iPhone 和 iOS 模拟器都能看到；Mac 上的 Chrome 有文字字体，看不出来）。手机写入 xterm 前，在 ⌨ ⏏ ⏭ ⏮ ⏯ ⏱ ⏲ ⏸ ⏹ ⏺ 后面补 VS15（U+FE0E，「按文字画」），已经带 VS15 / VS16 的不动（`app/src/text-style.js`，`test/text-style.test.mjs`）。xterm 仍算一格，`dev/flicker-smoke.mjs` 的 19 种宽度仍全对。

**点击链接与长按选中文本（2026-11-24，`app/src/term-select.js`、`ios/term/term.js`、`ios/host/Sources/App.swift`）。**
- 单击终端内的 OSC 8 超链接或普通/跨行折行的 `http://` / `https://` 链接：短高亮反馈后通过 Swift 宿主 `url.open`（`UIApplication.shared.open`）直接打开，不弹出键盘；JS 与 Swift 双端白名单仅允许 `http` / `https`，拒绝 `javascript:` / `file:` 等协议。
- 长按（380 ms，震动反馈）任意非空文字或链接：按 xterm 缓冲区坐标选中该词或整条链接（长按后直接拖动可继续扩选），显示起止蓝点拖动手柄（拖近上下边缘自动滚动）与「复制」（选中链接时并列「打开」）操作条；选中期间暂停自动跟随滚底，点外部取消选中且不弹键盘，点「复制」写入系统剪贴板并在顶栏副标题闪示「已复制」。纯逻辑单测：`test/term-select.test.mjs`。
- **操作菜单改用 iOS 系统样式（2026-11-27）**：终端是画出来的字符格子，不是 UITextView，选区高亮和拖动手柄仍由页面画；但弹出的菜单用 `UIEditMenuInteraction`（`ios/host/Sources/SelectionMenu.swift`）：复制 / 全选 /（有链接时）打开链接。链路：页面 `renderSel()` 只发 `{t:'selMenu', show, rect, url}`（rect 是选区在 WebView 里的 CSS 点坐标，WebView 铺满 NshAppView）→ `TermScreen` `host.call("selection.menu")` → Swift 展示系统菜单；用户点选后 Swift `app.send("selection.action")` → `host.on` → 页面 `selAction`（复制走原有 `copy` 写剪贴板，全选 `xterm.selectAll()`，打开链接走 `url.open`）。页面不再自绘「复制」按钮。
- **只有一套选区和一个菜单（I-009，2026-11-27，iOS 27.2 模拟器 iPhone 18 Pro + nsh 0.6.1 实测）**：长按曾同时出现终端选区和 WebView 自带的 Copy / Translate 菜单（外加第二套拖动手柄），系统菜单从没出现过。两个原因，缺一不可：
  1. `ios/nsh.json` 的 `capabilities.host` 没写 `selection.*`，nsh 原生拒绝 `host.call("selection.menu")`（`ERR_ACCESS_DENIED`），`TermScreen` 的 `.catch` 吞掉错误，Swift 从没收到请求。`log.write` 同样没授权，App 的 JS 日志一直没进 Swift 日志文件。现在授权 `selection.*` 和 `log.*`；`test/ios-host-grants.test.mjs` 检查 App 里每个 `host.call` / `host.post` 都已授权、且 Swift 有对应 `handle`。
  2. 页面里只有 `#host` 是 `user-select:none`，`#sel-ui` 的拖动手柄（`<i>` / `<b>`）可以被 DOM 选中。我们的长按 380 ms 时把手柄画在手指下，WebView 自己的长按稍后命中手柄，起了第二个 DOM 选区和它的菜单（模拟器里读到的 DOM 选区锚点正是 `B` / `I`，`user-select: text`）。现在 `html,body` 整页 `user-select:none`（`test/term-page-select.test.mjs`）。
  - 试过、无效、已删：Swift 在 `viewDidLayoutSubviews` 里把 WKWebView 的 `isTextInteractionEnabled` 设为 false（实测一直是 true，从没生效）；页面拦 `selectstart`（WebView 照样选中）。
  - 模拟器复现：真 Swift 宿主 + 真 `TERM_HTML` 放进 nsh `<WebView>`，XCUITest 长按后读菜单项（脚手架在 `.scratch/i009/`，不入库）。旧代码 5 项全挂（菜单项是 `Copy` / `Translate`），新代码 5 项全过：只有 复制 / 全选（链接上多 打开链接）、复制写剪贴板后选区和菜单消失、全选后复制拿到整个缓冲区、打开链接、点空白清除。真机（iOS 27，同日）用户确认。

### 选字时画面不动

2026-11-27 iPhone 上报：agent 还在输出时选中文字，系统的 Copy 菜单一直消失又出现，直到输出停下。复现用 agy（`gemini-4-carbon-high`，2026-11-27）：它进备用屏后每秒约 12 个同步帧（`ESC[?2026h` … `ESC[?2026l`），用「光标上移 + 整行重写」原地重画，2,800 帧画 80 行回答（录下 328 KB）。两个原因：

1. **菜单每帧重开**：每次写完 `layout()` 调 `renderSel()`，页面每帧发一次 `selMenu show`，Swift 每次 `presentEditMenu`。重开会先收起再弹出，所以菜单闪，点到的正好是收起的瞬间就什么都没发生。实测 50 帧发了 50 次，位置一次没变。
2. **选区底下的字被换掉**：选区按格子坐标记，agy 原地重写这些格子。实测选中 `Re-evaluating`，4 秒后 Copy 得到 `Distinguishin`。

规则：

- **有选区时，新输出先存着，不画**（`app/src/sel-hold.js` `createHold`，`ios/term/term.js` `write()`）。收到就立刻 `ackNow` 给 Mac 记账：herdr-core 不能因为有人在读就停在窗口上。选区结束（Copy、点选区外、打字）时 `clearSel()` → `drawHeld()` 把存着的拼成一次写入画完，这些字节已经记过账，`writeRaw(..., { credited: true })` 不再记第二次。存满 1 MB（`HOLD_MAX`）就结束选区、全部画出，不丢字节。存着的字节属于当时那块屏：
  - `fresh` 帧：先 `clearSel()`，存着的画在它前面（xterm 按顺序写）。
  - `open`（新流）、`reset`：`dropHeld()` 丢掉。`xterm.write` 是异步的、`xterm.reset()` 是同步的，先画再 reset 会变成 reset 之后才画出旧屏。
  - `size`：先 `clearSel()` 再挂同步等待，旧格子的帧在改尺寸之前画，它们的 `SYNC_OFF` 也解不开对新尺寸画面的等待。
  - 更早的历史（`flushOlder`）会清屏重印、选区所在的行会动，先 `clearSel()`；选字时不发空闲预取（`histArmIdle`）。
- **画面不能在没人知道的时候停着**：选区整个滚出屏幕（`renderSel`；单行选区横着移出屏幕也算）就结束；选字时滚到顶也不去要更早的历史（`histNear`），选区结束后再挂上空闲预取；手指去滚全屏程序（发给 Mac 的滚轮、`remoteCoast`）也结束，不然 Mac 那边滚了、手机却不动。
- **只在菜单该挪的时候才告诉 Swift**：`menuKey(rect, url)`（取整后的位置 + 有没有链接）变了才发 `selMenu`；拖手柄、滚动、选到链接会变，画一帧不会变。
- **Swift 挪菜单，不重开**（`SelectionMenu.swift`）：`willPresentMenuFor` / `willDismissMenuFor` 记着菜单在不在（`hide()` 立刻算关了）；在的话只 `updateVisibleMenuPosition(animated: false)`，链接有无变了再 `reloadVisibleMenu()`。
- **系统自己关掉菜单时要能再叫出来**：触摸、键盘、弹窗都会让 UIKit 关菜单。Swift 在 `willDismissMenuFor` 发 `selection.action {action:'dismissed'}`，页面清掉 `menuAsked`，下一次变化就再要。手指从选区抬起（长按完、拖完手柄）和「全选」之后总会再要一次菜单；点一下（选区内外都算，包括「全选」之后）结束选区，所以选区不会结束不了。曾试过「点选区里面叫回菜单」：全选后每个格子都算「里面」，选区再也点不掉（agy 第二轮审查发现），已撤掉。
- 协议不变：旧宿主、新页面照常；新 Swift 宿主配旧页面也只是少闪（旧页面仍每帧发）。
- 测法：`node dev/sel-stream-smoke.mjs`（仿 agy 的帧），`node dev/sel-stream-smoke.mjs <录下的 raw>`（真 agy：`script -q FILE agy --model gemini-4-carbon-high …`）；`test/sel-hold.test.mjs`。旧代码：菜单 50 次、Copy 拿到别的字；新代码：0 次、Copy 拿到选中的字、字节记账一次不多不少、Copy 后画面跟上、reset 后不画旧屏。由 agy（`gemini-4-carbon-high`）独立审查过（2026-11-27）。
- 已修（2026-11-28）：更早的历史画面的字节曾记两次账：`collectOlder` 收到时 `ackNow` 一次，`flushOlder` → `writeRaw` 画完又记一次（agy 实测 611 B 的历史发了 `ack` 611 + 611；`history-smoke` 一整轮记了 398 180 / 204 834 B）。现在 `flushOlder` 传 `credited: true`，和选择时攒下的输出一样，画完不再记账。测法：`node dev/history-smoke.mjs` 的最后一条「every byte credited once」，比对页面收到的字节和 `ack` 总数。
- 已知：无头 Chrome 里长按一个占满整行的长词，xterm 自己的选区会被 Chrome 模拟的鼠标事件清掉（`hasSelection` 为 false），真机上没出现过，冒烟用短词避开。

首屏可能比 `term.open` 的回复先到。页面在拿到流编号前先把输出存起来，拿到后再放（「终端会话状态机」的 `early`）。

## 终端会话状态机（2026-11-09）

一个终端页的流和尺寸，由一个纯函数状态机管：`app/src/term-session.js`。「纯」的意思：没有 DOM、计时器和网络，只有 `step(状态, 事件) → { 新状态, 效果 }`。网页版（`app/src/main.js` `openTerm`）和原生 App（`ios/App.tsx` `TermScreen`）把事件交给它，再执行它给的效果。两边的规则只写一次，测试不用浏览器（`test/term-session.test.mjs`，42 条，合计约 3 ms）。

**为什么。** 以前两边各写一份（`s`、`opening`、`opened`、`sized`、`leads`、`fitSent`、`early` 散在闭包里），已经不一样了。原样抄出旧代码跑同一组场景（`.scratch/old-shells.mjs`，2026-11-09）：

| 场景 | 旧原生 App | 旧网页版 | 现在 |
|---|---|---|---|
| `term.open` 在路上时格子变了（转屏）→ 打开后补发新格子 | 对 | **错**（不补发，终端停在旧格子） | 对 |
| `term.open` 在路上时手机离开 → 打开后发 `fit: null` | **错**（手机一直占着尺寸） | **错** | 对 |
| 流断开重开的 800 ms 里打的字 | **丢了** | **丢了** | 留着，重开后按顺序发出 |
| `term.open` 在路上时连接断了 | **显示「打不开：连接已断开」** | **同左** | 「连接断开，正在重连…」，连上后再开 |
| `term.open` 在路上时换了连接（中继 ↔ 直连） | **新连接上不再打开** | **同左** | 关掉旧回复的流，在新连接上再开 |

**阶段（`phase`）。**

| 阶段 | 意思 | 去向 |
|---|---|---|
| `waiting` | 等连接和页面都就绪 | 都就绪 → `opening` |
| `opening` | `term.open` 在路上；收到的流事件存进 `early` | 回复 → `live`；连接断了 → `waiting`；连接换了 → 马上在新连接上再开（不等旧回复）；真失败 → `failed` |
| `live` | 有流编号 `s` | 流 `closed`（其它原因）→ `retrying`；连接断了 → `waiting`；`exited` / `replaced` → 结束 |
| `retrying` | 等 800 ms（`RETRY_MS`）再开 | → `waiting` → `opening` |
| `failed` | 宿主拒绝打开（例如终端没了）。提示「打不开：…」 | 下一次连接就绪再试 |
| `exited` / `replaced` | 程序退出 / 别的页面接手了（这台手机开了超过 4 个流，宿主关掉最早的：`host/phones.js` `MAX_STREAMS`）。提示「程序已退出（N）」/「这个终端在别的页面打开了」。不自动重试 | 下一次连接就绪再开（和以前一样） |
| `disposed` | 页面关了；之后回来的流马上 `term.close` | — |

**事件。** `link {ready, renewed}`（`renewed`：在新连接上就绪；网页版是 `Duo` 的每次 `ready`，原生 App 是 `conn.ts` 的 `linkEpoch` 变了）、`view`（页面能画了）、`viewLost`（原生 App 的 `WKWebView` 渲染进程在后台被 iOS 回收、正在重建）、`fit {cols, rows}`、`away {on}`（后台、锁屏、页面隐藏）、`opened {r, epoch}`、`openFailed {message, epoch}`、`stream {msg}`、`input {m, p, after}`、`retry`、`dispose`。

**效果。** `rpc term.open`（结果带着 `epoch` 送回来）、`rpc term.close`、`notify`（`term.fit` / `term.input` / `term.press`）、`view`（`open` / `out` / `size`，就是原生 App 网页的消息）、`notice`（终端下面那行字）、`retry {ms}`。

**规则。**

1. **一个连接一个 `epoch`。** 每次连接就绪 `epoch + 1`。`term.open` 还在旧连接上没回时，马上在新连接上再开（旧请求最长要等 30 秒的 rpc 超时）。旧 `epoch` 的回复到了只关掉那条流，不再开第三次；旧 `epoch` 的失败不算数。
2. **格子只在 `live`、Mac 报尺寸（`sized`）、连接就绪时发，且只在变了时发。** 手机离开时发 `null`；没量到格子时不发。`term.open` 带的是打开那一刻的格子；回复后马上对一次，变了就补发 `term.fit`。**顺序：先 `term.fit`，再补发存着的输入**（效果数组就是这个顺序），字才按新格子进程序，中间不多一次旧格子的重画。
3. **打的字不丢，按的键丢。** 流不在时（`opening`、`retrying`、断线的 `waiting`），`term.input` 按顺序存在 `queue` 里（最多 `QUEUE_MAX` = 256 条，多的计数），提示「（刚输入的内容重连后发出）」。`term.press` 不存：一个键回答的是当时的屏幕，重连后补发可能答到另一个提示上（Esc、^C、方向键），所以丢掉、计数，提示「刚按的键没有发出」——终端第一次还没打开时说「终端还在打开」（用户定的，2026-11-09）。重开后存的字用新 `s` 按顺序发出，丢掉的键报「有 N 次输入没发出去」。程序退出、别的页面接手（`replaced`）、真打不开时，存的字作废；之后打的字不收。滚轮和鼠标报告不存：它们指的是当时屏幕上的位置。
4. **主导。** `leads` 只看 `leadsAfterSize`（「多个窗口怎么同步」）。重开带 `lead: leads || !opened`。
5. **旧宿主照旧。** `sized: false` 的流从不发 `term.fit`，页面跟 Mac 的尺寸（原生 App：`terminals.list` 的行列，网页版 `onList`）。

**两边壳子做的事。** 量格子、跟踪前后台、把 `view` 画到 xterm（网页版 `draw()`）或发给页面（原生 App `post()`）、把输入放进一条按顺序的队列（`typed()`：图片之间等 `after` 毫秒；等待中流换了，就交回会话重发）。队列用 `enqueue()` 接：一步出错只记一条警告，后面的输入照常发（以前一次同步异常会让这一页之后的输入全部静默丢失）。协议没变：消息名、字段和以前一样，新手机页 + 旧宿主、旧手机页 + 新宿主都照旧。

**iOS `WKWebView` 后台被杀自动重建（2026-11-25）。** App 在后台挂久了，iOS 会单独回收 `WKWebView` 的 WebContent 进程而保留主进程，重连后 `postMessage` 发给死进程会导致画面冻住（`app.resume` 记录 `paint: null`）。[TermScreen.tsx](ios/src/screens/TermScreen.tsx) 现通过两层兜底自动恢复：① 监听 `<WebView onError>` 的 `ERR_NSH_WEBVIEW_TERMINATED`；② 切回前台与 `reopened` 时给 [ios/term/term.js](ios/term/term.js) 发轻量 `ping`，600 ms 内无 `pong` 即判定无响应。触发后先向状态机发 `viewLost`（关掉旧流并推进 `epoch`，防止旧 `term.open` 回复灌进新视图），再通过 `<Each of={[webEpoch()]}>` 重建全新 `<WebView>`（后台触发则延迟到回前台再建），新页面发出 `ready` 后自动重新 `term.open` 刷出最新画面。

**没做的（有原因）。**

- 离开后台再回来，重开时多重画一次（review F6）：手机这边改不了。Mac 的旧尺寸和离开期间的输出一起在回放里，丢掉就丢了历史。要宿主一起改协议，先写进本文档再做。
- 「中继没把 `online` 发过来，手机一直 connecting」（review F3）：不成立。中继在 101 之前同步发 `\0online` / `\0offline`（`relay/src/index.js` `fetch`）。真问题在别处：`pong` 会刷新 `lastHeard`，所以中继上 `silent` 检查永远不会触发（`app/src/link.js` `receive`）；手机一直卡在 `connecting` 时，只有中继 30–60 秒的认证超时把它踢掉。所以仍给这一步加了期限（「结构」，`test/link-steps.test.mjs`），不依赖中继一定先发状态帧。

### 其它隐式状态机（2026-11-09 盘点）

盘点了整个仓库。下表只记位置和最要紧的缺口；改其中任何一个，先在这里把规则写清，再配 Red→Green 测试。

| 状态机 | 位置 | 状态在哪 | 最要紧的缺口 |
|---|---|---|---|
| 终端会话 | `app/src/term-session.js` | 显式（本节） | — |
| 中继连接 | `app/src/link.js` | `status` + `ws` / `hs` / `cipher` / `deadline` 等计时器 | 每步的期限已补齐（「结构」）；`connecting` 一个字盖住 5 种情况；中继的 `pong` 会刷新 `lastHeard`，`silent` 在中继上不起作用 |
| 中继 + 直连 | `app/src/direct.js` `Duo` | `trying` / `direct` / `active` 共用一个 `timer` | 中继再次就绪会取消直连的退避 |
| 宿主连接与配对 | `host/phones.js` `peer.stage` | 按 `cid` 判断，不按对象 | 配对确认中途重发 hello 会换 `cipher`/`pub`：已修（2026-11-09）——那次配对作废，新密钥不进信任表 |
| 宿主流 / 打字 viewer / 重印 | `host/phones.js` `openStream` / `typer` / `reprint` | `stream.*` 字段、`parked` | `Core.release()` 已修（2026-11-09）：没注册的通道也发 CLOSE，见本节上面「松开 viewer」；`Core.call` 没有超时 |
| herdr-core / 桌面中继连接 | `host/terminals.js`、`host/relay-link.js` | `core` / `ws` + 计时器 | `host/relay-link.js` 已修（2026-11-20，`test/relay-link.test.mjs`）：`connect()` 先拆掉旧 `ws`、`onopen`/`onmessage`/`onclose` 校验 `ws !== socket`（根治 2026-11-20 唤醒并发重连导致旧连接晚 6ms 连上后自踢 `code=4000` 永久离线的死锁），并补 15 秒连接超时消除 50–79 秒挂起；`host/terminals.js` 仍待补并发 `connect()` 守卫 |
| 语音 | `ios/App.tsx`、`app/src/main.js`、`host/voice.js` | iOS：`app/src/voice-hold.js` 状态机；`held`、`peer.recognizing` | 原生 App：`voice.start` 回来前松手会录满 60 秒——已修（2026-11-09），见「语音输入」 |
| 打字先等着 | `app/src/live-line.js` + 两边的 `held` | `value` / `typed` / `held` / `letGo` | 删到已发出的字里再提交，字会重复；`letGo` 带到下一个问题 |
| 原生 App 配对 / 多台 Mac | `ios/src/conn.ts` | `status` / `sas` / `paired` / `addingMac` / `bgLinks` | Mac 拒绝后手机停在 SAS 页，不显示错误 |

## probe 怎么跑

```
node probe/sync.mjs            # A 部分 + B 部分
node probe/sync.mjs --scratch  # 只跑 A 部分
```

A 部分在 `HC_SESSION=relay-probe` 的独立 core 里自己开一个 `/bin/sh`，用两条连接模拟「Mac 窗口」和「手机」，结束时停掉这个 scratch core。B 部分对你的默认 core 只读：`terminal.list`、`doc.get herdr-app`、`events.subscribe`，不打字、不 attach。

```
node probe/image-paste.mjs [claude|codex|agy]   # 图片路径粘贴进 agent 输入行，各种写法的结果
```

不碰 Herdr：每个 agent 在临时文件夹里自己的 PTY 中启动，只粘贴、打字，不回车，跑完杀掉。会在 agent 的历史里留下这个临时文件夹。结果见「发图片与文件（已实现）」。

## 还没验证的

- `terminal.interrupt` 对 Claude Code / Codex 的实际效果。
- agent 的 `blocked` 状态和审批菜单：probe 里只有 `/bin/sh`，没有 agent 状态上报。本机只有 t6（claude-code）报告了状态，其他 node 进程没报。
- Herdr.app 窗口切换焦点时，是否真的给 herdr-core 发 FOCUS。probe 里用的是模拟 viewer，不是 Herdr.app 本身。
- 手机浏览器里 xterm.js 渲染 267 列时的可读性和性能（会停在 8px 横向滚动，没在真机看过）。
- 用键盘自己的收起键收起后，页面回到全屏（见「键盘弹出和收起」）：原因在真机上量过，修法只在单测里用真机的数字验证过，真机待验证。
- 真实 Web Push 到 iPhone：推送代码从 dsh-pair 复制，那边在真机验证过，这里没验证。

## 语音输入（已实现）

不用手机自带的语音识别。手机只录音，音频经过同一条端到端加密通道传到 Mac。Mac 调用官方 `gemini-api` CLI（2026-11-26 切换，`v0.5.0`、`gemini-3.5-transcribe`）转成文字。手机端（`ios/` / `app/`）协议完全不变；中继只看到密文；Gemini API Key 只存在 Mac 上，手机和中继都拿不到。

```
手机录音 ──分块 voice.put（E2E）──▶ 中继（密文）──▶ Mac 宿主
   ▲                                                 │ ffmpeg → wav 16 kHz 单声道
   │                                                 │ gemini-api transcribe -m gemini-3.5-transcribe
   └──────── 文字填进发送框，你改完再点发送 ◀────────┘
```

| 部分 | 做法 |
|---|---|
| 手机录音 | 发送框左边加麦克风键：按住说话，松开结束，上滑取消。限 120 秒。 |
| 传输 | 分块 `voice.put {id, offset, total, mime, data}`，每块 48 KB，走现有加密通道。 |
| 转码 | Mac 用 ffmpeg 转成 16 kHz 单声道 16-bit wav，统一兼容 iOS `audio/mp4` 与 Chrome `audio/webm`。 |
| 识别 | 调用 `gemini-api transcribe -i in.wav --format text --no-speakers --no-timestamps --out out.txt --no-interactive --timeout <N>s -m gemini-3.5-transcribe`（可通过 `WAYNE_HERDR_MODS_GEMINI_MODEL` 覆盖模型）。Key 经子进程环境变量 `GEMINI_API_KEY` 传入并设 `GEMINI_NO_KEYRING=1`，绝不出现在命令行参数里；退出码 `3` 识别为 `kind: 'auth'`。 |
| 拼写还原 | `gemini-3.5-transcribe` 的 `transcription_config` 不带热词表，保留本地 `fixWords()`（内置开发词 + `~/.config/wayne-herdr-mods/voice-words.txt` + 当前终端目录名）把识别结果里的英文/文件名还原为准确拼写。 |
| 密钥 | 「Phones」弹窗的 Voice 一节，或 `wayne-herdr-mods voice key`（从标准输入读入），存进 macOS 钥匙串（`service: wayne-herdr-mods.voice`、`account: gemini`），也支持环境变量 `GEMINI_API_KEY` / `WAYNE_HERDR_MODS_GEMINI_KEY`，不进 `state.json` 或日志。`status` 只带 Key 末 4 位。 |
- Key 出现在哪里（2026-11-06 独立审查后改）：`security` 从标准输入读 Key（`-w` 放最后，它问两遍，macOS 27.0 实测），不在它的参数里。工具失败时的报错只写工具名、退出码和它的 stderr，不写参数（Node 原本的报错带整条命令行，钥匙串锁着时会把 Key 显示在窗口里；`test/voice.test.mjs` 测这一条）。还剩一处：Herdr mod 的 `exec` 没有标准输入，mod 也不能写 `~/.config/wayne-herdr-mods/`（沙箱只给自己的目录，2026-11-06 用探针 mod 实测），所以窗口把 Key 放在 `wayne-herdr-mods ctl voice.set` 的参数里。这个进程活约 1 秒；这期间这台 Mac 上任何本地账户都能用 `ps` 看到（`/bin/ps` 是 setuid root），记录进程命令行的监控软件也会记下。单人用的 Mac 可以接受；介意的话用命令行 `voice key`，它从终端读 Key。
- 状态只显示 Key 末 4 位；8 位以下的 Key 一位也不显示。「试一次」朗读固定的句子，20 秒内结束（mod 的 `exec` 最多等 30 秒）。没配 key 时 `ready` 里 `voice: false`，手机不显示麦克风键。 |
| 结果 | `voice.done {id}` 返回文字，填进发送框，不自动发。 |
| 限制 | 单条 ≤ 2 MB、≤ 120 秒；每台手机同时只识别一条；识别完立刻删音频。 |

**切到后台再回来，录音失败（2026-11-05 修）。** 现象：手机提示「上传已过期，请重试」，要刷新页面才好。

- 原因 1（主要）：手机复用同一个麦克风流（`app/src/voice.js` `acquireStream`），这样 iOS WKWebView 不会每次都问权限。切到后台时 iOS 打断录音，回来后这个流的状态还是 `live`，但被静音（`muted`）。录出来是 0 字节。0 字节不会上传，于是 `upload()` 返回空 id，Mac 找不到这个上传，就说「已过期」。只有刷新页面才会丢掉旧流。证据：2026-11-05 07:26–07:29 手机记录了 6 次按住说话，Mac 日志里一次识别都没有。
- 改法：被静音的流不复用，录到 0 字节的流也不复用，下次按下时向系统要一个新的。0 字节不再上传，提示「没录到声音：麦克风被系统打断了，请再按住说一次」。
- 原因 2：上传的分块存在 Mac 的「这条连接」上。手机在中继和直连之间切换，或者重连，分块就找不到了，也报「已过期」。改法：按手机（设备）存，换连接也能找到。
- 记录：每次录音写一条 `voice`（`kb` 大小、`ms` 时长、`muted` 开始时是否静音、`err`：`null` 成功，`silence` 没听清，`empty` 0 字节，`expired`、`timeout`、`link`、`other`）。
- 测法：`test/voice.test.mjs`（静音的流被换掉、0 字节不上传）；`test/host.live.test.mjs`（分块在一条连接上传，在下一条连接上用）。两个测试在旧代码上都失败。iOS 真机上切后台的行为没有自动测，是从记录推断的。
- iOS 的按住说话由纯状态机 `app/src/voice-hold.js` 决定（2026-11-09）：按下、松开、`voice.start` 回来、页面消失都是事件，效果只有 start / recording / finish / cancel / hint。修的是：`voice.start` 还没回来就松手，以前落在「没状态」上什么也不做，一直录到 60 秒；现在 `held`/`gone` 决定迟到的 `started` 是进 `rec` 还是补 `cancel`。网页版 `app/src/main.js` 用自己的 `held` 已覆盖同样情况，不用这个模块。测法：`test/voice-hold.test.mjs`。

备选（不做，除非云端用不了）：本地 whisper.cpp。本机 M5 Pro 实测 9.7 秒中文，热启动 0.6 秒；中文对，英文词会被拆开（`npm` → `N,T,M`）。模型在 `~/.local/share/herdr-relay/models/`（574 MB；改名时没搬也没删，留在旧目录），不用就删。

参考：火山引擎接入说明 https://docs.volcengine.com/docs/DoubaoVoice/Accessmust-read?lang=zh ；极速版字段对照了社区实现 https://github.com/lanbinleo/bili2text （src/b2t/transcribers/volcengine.py）。官方极速版页面里只找到旧版 v1 submit/query 接口，v3 flash 的字段是从接入说明和社区实现交叉得到的，第一次真实请求前都算猜测。

## 原生 App（nsh）：评估 + 第 0 步原型（`ios/`）

> **2026-11-07 改：做 nsh 原生 App（用户决定）。** 起因：iOS 网页里键盘的问题只能绕（见「键盘弹出和收起」），薄壳 App 用的也是同一个 WebKit，绕不开。原生 App 里键盘、输入行、键盘栏、语音按钮都是原生控件，网页视图只负责画终端、从不拿焦点。
> - 账号：只用免费 Apple 账号，不上架，不做推送。App 每 7 天要从 Mac 重装（`ios/host/install.sh`）。通知仍走主屏幕 Web App 的 Web Push（网页版已停，2026-11-09，见「地址和域名」）。
> - 终端画面：先用 WebView 里的 xterm.js（换 WebGL 渲染），接口保持窄（原生 → 页面 `size/out/reset`，页面 → 原生 `ready/ack/input`），以后真不够顺再换原生组件。依据：手机实测画一个字中位数 8 ms、p95 25 ms，滑动帧间隔中位数 18 ms，慢的是网络（打开终端中位数 1.6 秒）。
> - 语音：继续经 Mac 用火山（热词、拼写还原），录音由 Swift 宿主做。
> - 多台 Mac：做进原生 App，网页版不加。
> - 结构：`ios/App.tsx`（nsh 界面）+ `ios/host/`（Swift 宿主：xcodegen 工程，链接 `NativeShell.xcframework`，`NshAppView.loadBundle` 运行 `nsh build` 的产物；`handle(name)` 给 App 调录音、扫码、震动反馈）。
> - 进度（2026-11-07，nsh 0.4.0 `e626a8d`，Xcode 26，iOS 27）：
>   1. **终端画面对齐网页版**（`ios/term/term.js`）：Unicode 15 graphemes 宽度（`@xterm/addon-unicode-graphemes`）、`paint.js` 同步重绘不闪（`sized` + `atomic` + `SYNC_ON` + `fresh` 重印处理）、`text-style.js` 补 VS15（`⏺` 等字符）、手机自适应格子（`fit` / `term.fit`，键盘弹出不重算行数）、全屏程序滑动惯性交给 Mac（`term.coast`）与「回到最新」`↓` 按钮、8 KB / 30 ms credit 确认。
>   2. **键盘栏、无悬浮浮泡直输、白底红角小羊图标与圆润视觉**（`ios/App.tsx`、`ios/theme.json`、`ios/build-term.mjs`、`ios/term/term.js`）：`build-term.mjs` 同步 `~/.config/herdr-app/icons/` 全量 123 个 Agent/程序 SVG 图标并生成 `ios/src/prog-icons.ts`；全应用采用与网页版（`app/src/app.css`）一致的圆润黑白灰底色（`rounded-[20px]` 卡片、`rounded-full` 胶囊按钮与标签、底栏圆形 `＋`/`⌨` 与胶囊 `按住 说话`），状态语义色对齐 Chrome 四色（`ok: #34a853`、`warn: #fbbc04`、`bad: #ea4335`）；2026-11-24 去掉终端舞台上的 `.term-bubble` 悬浮框与 `held` 拦截——打字、IME 组合、剪贴板粘贴、插图与语音识别结果全部直接写入终端自己的输入行，录音倒计时直接显示在底部语音键上，临时上传进度或提示内联在顶栏副标题处（点按可消）；首页顶部由右上角原生 `headerRightSymbol: "gearshape"` 作为唯一设置入口，状态卡只干净展示小羊图标、连接状态与终端/通知数量（不重复放置右侧 `设置 >` 文字；仅在 `status === "error"` 时显示错误原因，重连成功后立即清除旧错误；多台 Mac 胶囊栏仅在已配对 ≥2 台电脑时展开）；终端页在 `WebView` 测出手机格子（`ready` + `fit`）后再发 `term.open`，保证首屏自适应手机宽度（页面在 `ready` 之前不发 `fit`，`ready` 本身带第一个格子；原生最多等 1.5 秒（`PAGE_READY_FALLBACK_MS`），页面一直不说 `ready` 才不带格子先开。真机上页面实际用了多久，看 `client.log` 里的 `term.ready`（`ms`、`fit`），用来校准 1.5 秒。以前是 250 ms，真机上页面要 300–450 ms，于是先按 Mac 尺寸开、马上又改成手机尺寸，程序整段重印两次。测法：`node ios/build-term.mjs && node dev/term-boot-smoke.mjs`）；宿主与网页版统一配备白底、红白黑三色立体剪纸风红角 Herdr 小羊图标（`ios/host/Sources/Assets.xcassets/AppIcon.appiconset/AppIcon.png`、`ios/assets/herdr-icon.png`、`app/static/icon-*.png`）。
>   3. **Swift 宿主能力与状态通知**（`ios/host/Sources/App.swift`、`ios/src/conn.ts`）：`voice.start / stop / cancel`（`AVAudioRecorder` 16 kHz 单声道 AAC `.m4a`，分块 `upload.put` + `voice.done` 调 Mac 火山极速版识别）、`qr.scan`（`AVCaptureSession` 原生扫码弹窗）、`notify.status / request / send / consumeTap`（基于 `UNUserNotificationCenter` 本地通知与 `beginBackgroundTask` 后台保活，无需付费 APNs 证书即可在 App 运行或切后台期间监听所有已配对 Mac 的终端状态变化 `blocked` / `done` / `error` / 退出并弹窗提醒，点通知自动切换到对应 Mac 并打开该终端）、`haptic`（轻触震动）；`nsh.json` 显式声明 `capabilities.host`（App 用到的每个 `host.call` / `host.post` 名都要在里面，`test/ios-host-grants.test.mjs` 检查）；监听 `lifecycle()` 在回前台时立即 `wake()` 重连并恢复 `term.fit`，切后台时释放终端尺寸主导权。
>   4. **多台 Mac 配对、切换与后台并行监听**（`ios/src/conn.ts` + `ios/App.tsx`）：`Storage["herdr-relay"]` 保存 `desktops: Saved[]`（兼容单台旧格式，跨 Mac 复用同一把设备密钥 `deviceSecret`）；首页顶部常驻圆角胶囊栏显示所有已配对电脑（带实时在线绿点）与「`＋ 配对新电脑`」胶囊入口；后台对非当前 Mac 维持轻量加密连接（`bgLinks`），实时同步各台电脑的在线状态与 agent 状态通知，设置页支持按台切换或单独移除。
>   5. **真机验证（2026-11-07）**：已通过 `ios/host/install.sh` 签名并装入真 iPhone（`com.roacherm.herdr`），真机配对上线（设备 `04ab271d Herdr iPhone`）并成功从原生 App 向本机终端发送消息。
>   6. **连接稳定与并发收敛（2026-11-20，nsh 0.4.0 `e626a8d`）**：
>      - **根治 43% `kick=bad-frame` 断线重连**：实测 `nsh 0.4.0` 原生全局 `WebSocket.send()` 的 Rust 出站通道上限仅 8 条，第 9 条同步抛 `Error: WebSocket outbound queue is full`；此前 `ready` 后同时刷出 `pendingLogs` + `terminals.list` + `term.open` + `board.get` 超过 8 条，且 `app/src/link.js` 在 `ws.send()` 前已调用 `cipher.seal()` 推进 `sendCounter++`，`flushPendingLogs()` 吞错导致 nonce 永久错位，下一帧即被 Mac `kick=bad-frame`。现通过 `ios/src/ws-queue.ts`（由 `ios/src/shim.ts` 接管 `globalThis.WebSocket`）改用 `websocket` 模块的 `WebSocketConnection.write()` 严格单帧 FIFO 串行发送（队列上限 `MAX_QUEUED_FRAMES = 512`，超限主动断开重连）；同时 `app/src/link.js` 对 `ws.send()` 加 `try/catch`，发送异常立即 `drop(..., { reason: 'send_error' })`，防止残留错位密码器。协议不变，新旧混用完全兼容。
>      - **消除冗余 RPC 与重连突发**：`ios/src/conn.ts` 抽纯 helper `coalesceAsync` 合并并发的 `refresh()`（`terminals.list`），同时在 `ready` 回调里将 `refresh()` 排在 `flushPendingLogs()` 之前；删去 `HomeScreen` / `TermScreen` 挂载时的重复 `wake()`（`conn.ts` 的全局 `lifecycle()` effect 已覆盖所有页面回前台唤醒）。测法：`test/ios-conn.test.mjs`、`test/link-steps.test.mjs`。
>   7. **T3 Code 风格重构与真·原生 Liquid Glass 质感升级（2026-11-24 / 2026-11-25，nsh 0.6.1，iOS 27）**：
>      - **视觉与材质体系**：对照实机 T3 Code iOS 26/27 截图，App 默认直接锁定纯 OLED 深色模式（`ios/nsh.json` `"appearance": "dark"` + `ios/App.tsx` 启动同步 `setColorScheme("dark")` 与 Swift 宿主 `ui.appearance` / `UIWindow.overrideUserInterfaceStyle = .dark`，确保白天系统浅色模式下首页、设置、系统键盘、文件选择器与纯黑终端完全一致；即使在设置页手动切回浅色，终端页的 Liquid Glass 仍通过 `term-glass-tint` 保持深色熏黑玻璃，绝不发白发灰）。深色画布 `#000000`（`ios/term/term.js` 同色无缝融合）+ `#141416` 微抬分组卡（`borderCurve: "continuous"`、`rounded-[22px]` + 苹果设置页内缩细分隔线 `RowDivider`）；高亮色对齐苹果系统蓝（`#007aff` / `#0a84ff`）。**关键修复（2026-11-25）**：在 iOS 26+/macOS 26+（`HAS_NATIVE_GLASS`）上去掉 `GlassCircle` / `GlassCapsule` / 玻璃 `Popover` 上的不透明灰底与手绘 1px 塑料边框，改用纯净 `glassEffect: "regular"` + `borderCurve: "continuous"`（旧系统回退 `backdropFilter: "blur(24px)"` + 半透底边），让原生 `UIGlassEffect` 折射与菲涅尔斜角高光完全呈现；设置页开关采用 51×31pt iOS 绿色（`bg-ok`）滑块开关（避免 `nsh/mobile` `Switch` 跟随纯白 `theme.primary` 在深色下白底白钮不可见），触觉反馈走 `Haptics.impact("light")`。全部颜色收口到 `ios/theme.json` 语义 token（TSX 零裸十六进制）。
>      - **信息架构与模块拆分**：`ios/src/ui/controls.tsx`（纯原生 Liquid Glass 圆钮/胶囊、2 字母项目色块徽章、筛选胶囊、原生 `nsh/mobile` `Switch` 与 `Sheet` 封装）、`ios/src/screens/PairScreen.tsx`（开屏扫码 + 玻璃粘贴胶囊 + 6 位核对码卡片）、`ios/src/screens/HomeShell.tsx`（底部悬浮 2-Tab 玻璃 Dock「会话 / 设置」+ 会话页右侧圆形新建按钮、顶部连接状态与筛选胶囊、设置页分组卡片 + 原生 `AlertDialog` 解绑确认）、`ios/src/screens/TermScreen.tsx`（无硬横线悬浮顶栏：左上圆形玻璃返回 + 双行标题 + 右上圆形玻璃「文件」按钮；底部合二为一为**单行一体化 Liquid Glass 胶囊** `[ + | 横向滑动快捷键（Esc ↑ ↓ ⏎ ⇧Tab ^C …） | 🎙 | ⌨ / ⌄ ]`：收起态 48pt、键盘弹起压紧到 42pt 且移除底部 `safeArea().bottom` 黑沟紧贴深色系统键盘，右下角变为实心 `⌄` 收起键；`<Input>` 隐藏直输终端零重复回显；点 `+` 弹出纯 Liquid Glass `<Popover>` 菜单「选择文件 / 照片图库 / 粘贴剪贴板」；点 `🎙` 收起键盘并原位切换为实时声波录音胶囊 `[ ✕ | 32 条 AVAudioRecorder 实时音量声波 0:01 | 蓝色圆形 ✓ ]`，由 Swift 宿主 `voice.meter` 80 ms 轮询驱动）、`ios/src/screens/FilesSheet.tsx`（72%/全屏可拖拽半屏文件抽屉 + 极简目录树 + 底部固定悬浮玻璃 `Search files` 搜索条）、`ios/src/screens/PreviewScreen.tsx`（无硬边框顶栏 + 只读代码/图片/音视频/QuickLook 预览）。
>      - **动效清单（Motion Inventory）**：
>        | 位置 | 触发 | 过渡 | 降动效行为 |
>        |---|---|---|---|
>        | `GlassCircle` / `FilterPill` / 主胶囊钮 / 蓝 `✓` 钮 | 按下 | `transition-transform duration-150 active:scale-95` | 遵循系统 Reduced Motion |
>        | `+` 附件玻璃 `Popover` | 弹出 / 收起 | `transition-all duration-150` + `popupStartingClass` / `popupEndingClass`（`opacity-0 scale-95`） | `nsh` 自动退化为即时切换 |
>        | `HomeShell` 底栏 Tab / 键盘圆形钮 | 状态切换 | `transition-colors` / `transition-all duration-150` | 遵循系统 Reduced Motion |
>        | 终端录音实时声波条（32 柱） | `voice.meter` 80 ms 采样 | 随真实音频分贝刷新柱高，停止/取消立即归零 | 静止态只显低对比圆点 |
>        | 设置页 `AppSwitch` | 开关切换 | `transition-colors` + `transition-transform duration-150`（51×31pt 苹果绿滑块） | 遵循系统 Reduced Motion |
>        | `BottomSheet`（`FilesSheet` 与各筛选抽屉） | 开关与拖拽停靠 | `nsh/base` `Sheet` 原生手势弹簧（`detents: [{ fraction: 0.72 }, "large"]`） | `nsh` 自动退化为即时切换 |
>        | `NavStack`（首页 ↔ 终端页 ↔ 文件预览） | 推入/返回与左缘滑返 | UIKit 原生导航转场 | 遵循系统 Reduced Motion |
>
> 2026-11-06 的方向（已被上面替代）见 [docs/native-app.html](docs/native-app.html)（I-004）：
> - 推送：设备一直「推送关」，因为手机页只在 Chrome 标签页里用（7 天 1790 条指标全是 `standalone: false`）。iOS 只给主屏幕 Web App 推送。先用主屏幕 Web App + 现有 Web Push（0 元）。
> - App：免费 Apple 账号不能推送、7 天失效，不做。要做就付费，做「薄壳」：WKWebView 跑现在的手机页，Swift 只管 APNs、锁屏按钮、Face ID、钥匙串。不再用 nsh 重写界面。
> - 下面是 2026-11-02 的评估和原型记录，留作参考。

nsh（Native Shell，https://nsh.dev ，Longbridge 开源，Apache-2.0）：用 Rust 或 TSX 写界面，iOS 上画的是 UIKit 原生控件，不是 WebView。TSX 在 QuickJS（一个小型 JS 引擎）里运行。

2026-11-02 查到的事实：
- 很新：仓库 2026-10-14 建立，最新版 v0.3.0（10-26），68 个未关的 issue。
- 有：`fetch`、全局 `WebSocket`、`crypto.getRandomValues`、`Storage`（键值存储）、`WebView`（和页面互发字符串）、`InputAccessoryView`（键盘上方的工具条）、`nsh package --target ios` 出签名 `.ipa`。
- 文档里没有：录音、扫码（相机）、APNs 推送、钥匙串。要用就得写一个 Swift 宿主 App（嵌入 `NshAppView`），在宿主里注册原生组件或桥接函数。`nsh package` 打出的独立 App 不注册任何原生组件。
- 没有终端组件：要么在 `WebView` 里继续跑 xterm.js，要么在 Swift 宿主里用 SwiftTerm（成熟的 Swift 终端库）做原生组件。

不用改的：中继、Mac 宿主、加密协议。`shared/e2e.js`（tweetnacl 是纯 JS）和 `app/src/link.js` 预计能在 QuickJS 里直接跑，未验证。
要改的：推送。PWA 用 Web Push；原生 App 用 APNs，Mac 宿主要加 APNs 发送（.p8 密钥 + HTTP/2），还要付费的 Apple 开发者账号。

| 工作 | 估计（我的工作日） |
|---|---|
| 0. 探路：装 nsh，在你的 iPhone 上跑 hello world；验证 QuickJS 里握手、WebSocket 连中继、WebView 里的 xterm.js | 1 |
| 1. 移植连接和协议 | 0.5 |
| 2. 原生页面：配对、终端列表、设置 | 1–1.5 |
| 3. 终端页：WebView + xterm.js（方案 A） / SwiftTerm 原生组件（方案 B） | 1 / 2–3 |
| 4. 发送框 + 键盘工具条 | 0.5–1 |
| 5. Swift 宿主：录音、扫码 | 1.5–2 |
| 6. 推送：App 端 APNs + Mac 端发送 | 1.5 |
| 7. 打包、签名、装到手机 | 0.5 |
| 合计 | 不带推送约 6–8，带推送约 8–11 |

估计是猜测，第 0 步做完再修正。

### 第 0 步结果（2026-11-02，nsh 0.3.0，只在本机 Mac 验证，没有打包上手机）

已验证：
- **连接代码原样能用。** PWA 的 `app/src/link.js` 和 `shared/e2e.js`（tweetnacl）在 nsh 的 QuickJS 里直接运行。QuickJS 有 `WebSocket`、`TextEncoder`、`atob/btoa`、`crypto.getRandomValues`、`crypto.subtle.digest`、`EventTarget`、`CustomEvent`；没有 `document`、`window`、`self`。只改了两处：`link.js` 里对 `document`/`window` 加了判空；`ios/src/shim.ts` 设 `globalThis.self = globalThis`，让 tweetnacl 找到随机数来源（不设的话它会去调 `require('crypto')`，打包就失败）。
- **QuickJS 直连中继**（`ios/probe/link.test.ts`）：配对、列终端、开流、打字往返、用同一把设备密钥重连，0.3 秒内完成。
- **整个 App**（`ios/App.test.tsx`）：配对（粘贴链接）→ 原生首页（按 Herdr 工作区分组、状态点、「+」新建）→ 终端页（WebView 里跑 xterm.js，连接留在原生一侧，只有一条连接）→ 发消息 → 返回 → 设置 → 取消配对。无界面运行和 iOS 模拟器（`nsh test --target ios`，真 UIKit 渲染、截图）都通过。

终端页的做法：`ios/build-term.mjs` 把 xterm.js、`term/term.js`、CSS 打成一个 HTML 字符串（约 346 KB），用 `<WebView html>` 显示，不需要网络。原生和页面之间用字符串互发 JSON：原生 → 页面 `size/out/reset`；页面 → 原生 `ready/ack/input`。信用（credit）仍然在 xterm 画完之后才回给 Mac。

遇到的问题：
- **nsh 0.3.0 的 `wss://` 坏了**（真机配对失败的原因）：原生宿主的全局 `WebSocket` 和 `websocket` 模块一连 TLS 就报 rustls 的 `Could not automatically determine the process-level CryptoProvider`。`https` 的 fetch 和不加密的 `ws://` 正常。上游 10-27 修复（`464e7be`），晚于 0.3.0 发布。现在用 `curl -fsSL https://nsh.dev/install.sh | sh -s -- --source` 装 main 分支（实测 `df6aa34`）：真实中继在 macOS、Mac Catalyst 和 iOS 模拟器上都通过。无界面测试用的是测试工具自己的网络实现，测不出这个问题，所以 `ios/probe/NetProbe.tsx` 要在真宿主里跑。
- main 分支和 0.3.0 的 API 有出入：Input 的 `onChange` 收到 `{ value }`；`numberOfLines` 写在 style 里；ref 类型从 `nsh/types` 导入（`WebViewRef`）；`websocket` 模块导出 `connect`。
- 系统导航栏右侧插槽（`headerRight`）里的按钮在模拟器里点不动，处理函数没有被调用。是 nsh 的问题还是测试代理的问题，没有分清。暂时把「设置」放到页面内容里。
- 文档和类型定义有出入：`hidesBottomBarWhenPushed` 文档里有，类型里没有。
- 逐字输入很长的文字在真 UIKit 上很慢（350 个字符超过 30 秒），测试里改用粘贴。

还没做：语音和扫码（需要 Swift 宿主）、APNs 推送、发图片（nsh 有 `Picker.pickImages`，预计不需要宿主）、回到前台时立即重连（nsh 没有找到 App 状态 API，原型目前靠 Link 自己的计时器）、slash 命令模式、真机。

修正后的估计：第 0 步 + 第 1 步 + 大部分第 2、3 步已经完成（原型能用）。剩下的：界面打磨和图片约 1.5 天，Swift 宿主（录音、扫码）1.5–2 天，推送 1.5 天，打包上真机 0.5 天。合计不带推送约 3.5–4 天，带推送约 5–5.5 天。

本地跑法：
```sh
npm run relay:dev                      # 本地中继
node dev/fake-desktop.mjs              # 临时 herdr-core + 假终端，打印配对链接
npm run ios:term                       # 生成 ios/src/term-html.ts
# 把链接写进 ios/probe/link.json（{"link":"…"}），然后：
cd ios && nsh test App.test.tsx                 # 无界面
cd ios && nsh test App.test.tsx --target ios    # iOS 模拟器，截图在 ios/shots/
cd ios && nsh test App.test.tsx --target macos  # macOS 原生宿主
npm run ios:dev                        # Mac 上的 iPhone 尺寸窗口（Catalyst），手动点
```

实测（2026-11-02，真 Key，2.0 标准版）：Mac 朗读一句 9.7 秒中文，1.4–1.9 秒返回。中文全对；火山原样输出「phones js」「NPM Test」，经过拼写还原后是「phones.js」「npm test」。

拼写还原：识别后，把结果里和热词只差大小写、或者只差空格/点/横线的地方，改回热词原样（只改整词，`testing` 不会被改）。只对 `SPELL` 表和你自己的词生效；`Node`、`push` 这类普通词只当提示、不强改。你的词写在 `~/.config/wayne-herdr-mods/voice-words.txt`，一行一个，`#` 开头是注释；终端所在文件夹名自动加入。

## 原生 App 的样子（2026-11-27）

用户先说界面「不够优雅」，和官方 Herdr、T3 Code 的手机版差得多；看了 Peek（`hyoban/peek`，MyGo 写的）之后说喜欢它；再看 iOS 26 备忘录的截图，说 Peek 就是这种 Liquid Glass 的样子。两版 HTML 原型（`.scratch/mygo-proto/` 扁平版、`.scratch/glass-proto/` 玻璃版，375 pt 宽）里选了玻璃版。没有换框架：原型里的每一处 NSH 都有对应的原生部件，换 MyGo 等于重写整个 App（见下）。

参考：`docs/design-refs/README.md`（10 个 App 的 App Store 截图和逐个说明：Herdr、T3 Code、Termius、Prompt 3、La Terminal、Secure ShellFish、Claude、ChatGPT、Linear、Things 3）。和用户已定的规则冲突时，用户的规则赢（首页按 Mac 的工作区分组、一次一台 Mac、✎ 在工作区上，见「原生 App 首页」）。

**规则（所有页面都照这个做）：**

1. **玻璃只给浮在内容上的东西**：标签栏、Mac 分段、终端页的返回 / 文件圆钮、键条、选字菜单、弹窗关闭键。分组、行、终端本身用不透明的底色。iOS 26 上玻璃是系统的（`glassEffect: "regular"`），更早的系统退回半透明加模糊。
2. **一组功能 = 一个胶囊，单个功能 = 一个圆钮**（备忘录的工具栏）：键条是一个胶囊，里面的键没有自己的底色，按下才有；语音、键盘各是一个圆钮。圆钮 44 pt（键盘收起时 50 pt）。
3. **颜色**：页面 `#1b1b1d`（不是纯黑，玻璃要有东西可透），分组 `#262628`，终端 `#141417`（更深更冷，进出终端一眼分开）。只有一种强调色：系统蓝（主色）。琥珀 = 需要你，红 = 出错，绿点 = Mac 在线；这些只出现在小记号上，不给文字和整块底色上色。色值全在 `ios/theme.json`，代码里不写色值。
4. **形状**：分组圆角 24 pt（`radius-container`），组内留 6 pt，按下的行圆角 14 pt（同心：24 − 6 − 4）；圆钮和胶囊是正圆 / 全圆角；`borderCurve: "continuous"`。
5. **字**：系统字体；等宽只给终端。会话行第一行 17 pt 粗体（`label`），第二行 15 pt（`body`）；分组标题 15 pt 半粗灰色，不大写、不加字距。
6. **系统的就用系统的**：标签栏（`TabBar`）、大标题（`headerLargeTitle`）、下拉刷新（`onRefresh`）、开关、提示框（`AlertDialog`）。
7. **震动只给有意义的时刻**：按键、长按选中、复制、粘贴、语音开始和结束、开关、换 Mac（系统的选择震动）。普通的导航点击（返回、开文件、进终端、换标签）不震。以前 43 处点按都震。
8. **界面上不出现内部编号**：终端页标题是程序名（和列表一样），副标题是「工作区 / 目录 · Mac」，不再显示 `t37`。
9. **「Start of history」只在真有历史时出现，出现 1.5 秒就淡出**（`app/src/history-more.js` `topLabel(st, above)`）：以前一个新开的 shell（屏幕上方没有任何历史）一直在提示符上盖着这行字。「Loading earlier…」一直显示到行来为止。

**没换 MyGo 的原因（2026-11-27 查的，MyGo v0.10.0）**：MyGo 在手机上的原生界面是它自己用 GPU 画的、仿各系统的样子（标签栏、导航、弹窗和选字菜单是系统的）；NSH 画的是 UIKit 控件本身。换过去要把 `ios/` 约 1 万行 TSX 和共用的 JS（加密、连接、终端会话）改写成 Go，终端照样是网页视图里的 xterm.js，Swift 宿主也照样要有。

**第 2 批：系统自己的复制粘贴、放大镜和转圈（2026-11-27，Swift 宿主 + 原生组件）。** NSH 没有这几样，由 Swift 宿主注册成原生组件或处理函数（`ios/host/Sources/NativeParts.swift`、`SelectionMenu.swift`），并在 `app.params` 里告诉 App 有哪些：`components: ["herdr.paste", "herdr.spinner"]`、`features: ["selection.paste", "selection.loupe"]`（`ios/src/ui/native.tsx` `hostHas` / `hostCan`）。旧宿主、`nsh run` 的开发宿主和无头测试里没有，App 照旧用自己画的（`⌘V` 键、`+` 菜单的 Paste clipboard、画的圆环）。

- **终端键条的粘贴键弹出系统的 Paste 气泡**（2026-11-28 改）：先试过系统的粘贴按钮 `UIPasteControl`（`herdr.paste`），模拟器里画得对，**真机上放在玻璃键条里只画出一个蓝色空方块**（底色改成不透明也一样，2026-11-28 用户截图）。推测是安全控件被上层玻璃效果判为遮挡，模拟器不查这个，没法在 Mac 上验证。现在键条最前面是一个普通的粘贴键（图标），按下后量出它在屏幕上的位置（nsh `measure()` 的 `pagePosition`），发 `selection.menu {show, paste: true, space: "app", rect}`，Swift 在键旁边弹出只有 Paste 的系统编辑菜单（`space: "app"`：坐标已是 App 的，不按终端网页换算）；点 Paste 走下面那条系统 `paste:` 命令，不弹「允许粘贴」。比系统按钮多点一下。宿主在 `features` 里报 `selection.paste-key` 才这样做，否则退回 `⌘V`。配对页的输入框旁仍用 `UIPasteControl`（不在玻璃里，未在真机上确认）。`+` 菜单在有粘贴键时不再有 Paste clipboard。
- **长按菜单有「粘贴」**，用的是系统标准的 `paste:` 命令：从 UIKit 建议的动作里取（找不到就自己建一个同样 action 的 `UICommand`），点了沿响应链到 `ShellController.paste(_:)`，在那里读剪贴板，同样不弹窗。只在菜单开着时（`pasteArmed`）接这个命令，不影响别的输入框。选中文字时菜单是 Copy / Paste / Select All（有链接再加 Open Link）；**长按空白处只有 Paste**（像空输入框那样），页面发 `selMenu {paste: true}`。粘贴的内容经 `selection.action {action:'paste', text | image}` 回到 `TermScreen.insertPasted`，和粘贴按钮走同一条路；页面收到 `paste` 就结束选区。
- **菜单位置修正**：页面给的坐标是网页自己的（左上角是终端区的左上角），以前直接当成整个 App 的坐标用，菜单会比选区高出一个顶栏。现在 Swift 找到终端的 `WKWebView`，用 `convert(_:to:)` 换算。
- **放大镜是系统的 `UITextLoupeSession`**（iOS 17+）：长按后拖动、拖选区手柄时，页面发 `loupe {phase: begin|move|end, x, y, caret}`（手指位置和正在动的那条边），Swift 开、移、关放大镜。手指抬起、选区结束都会发 `end`。
- **转圈是系统的 `UIActivityIndicatorView`**（`herdr.spinner`）：`components/ui/spinner.tsx` 在有这个组件的宿主里用它（按 `side` 缩放中号转圈，颜色用主题色）。系统的转圈自己处理减弱动态效果。
- **没换的：选区手柄仍是页面画的**。系统的手柄（`UITextSelectionDisplayInteraction`）要求被选的东西实现 `UITextInput`，终端是网页里画出来的字符格子，套上 `UITextInput` 等于在 Swift 里重写一遍选区；放大镜已经是系统的了。长按时长（380 ms）没改。
- 协议兼容：新页面 + 旧宿主——旧宿主的参数里没有这些，App 不发 `paste` 菜单和 `loupe`，照旧用自己的粘贴；旧页面 + 新宿主——不会发 `paste` / `loupe`，菜单多一个 Paste，照常工作。
- 测法：`node dev/term-touch-smoke.mjs`（页面：长按空白只要 Paste、长按词开放大镜、抬手关、Paste 结束选区；旧页面 4 项都挂）；模拟器上真 Swift 宿主的 XCUITest（`.scratch/b2/run.sh`，不入库，脚手架同 I-009）：系统粘贴按钮和菜单 Paste 拿到文字且不弹窗、App 自己读剪贴板拿不到（模拟器里是 `ERR_ACCESS_DENIED`）、长按空白只有 Paste、菜单贴着选区、拖动时放大镜会话是开着的、界面上有系统转圈（iOS 27.2 模拟器 iPhone 18 Pro Max，nsh 0.6.1）。
  - 粘贴键（2026-11-28）：同一套 XCUITest 里放一个在玻璃胶囊中的键，点后 Paste 出现在键下方 15 pt，粘到文字、不弹窗；键盘弹起（隐藏输入框是第一响应者）时同样只粘给终端一次，不会同时粘进输入框。

## 原生 App 首页（收件箱）（2026-11-27）

同一天改了五轮，最后用户在 HTML 原型（`.scratch/home-proto/`，三种画法 A/B/C）里选了 **A「设备 + 会话」**，并要求用 [shadcn-nsh](https://shadcn-nsh.aning.dev/) 的组件来做。之前的「所有 Mac 合成一张」被否：会话混在一起，设置里换 Mac 看不出变化。按状态分组（Needs you / Done / Working / Idle）和右上角的 ✎、设置页右上的外观/搜索也被否：「会话应该跟 Mac 上的工作区一起分组，✎ 只放在工作区上」「右上角这些图标不知道是干什么的」。范围按用户的说法：**一次只看一台 Mac，会话按那台 Mac 的工作区分组**。界面上的字全部用英文（用户 2026-11-27：「i only need english words」）；Mac 传来的数据（工作区名、agent 的提问、Mac 的名字）原样显示。

文件：`ios/src/screens/HomeShell.tsx`（两个标签页的外壳 + Sessions）、`ios/src/screens/SettingsScreen.tsx`（Settings 标签页）、`ios/src/inbox.ts`（按工作区分组、行的标题、空状态这些纯逻辑，`test/inbox.test.mjs` 直接测）、`ios/src/ui/list.tsx`（大标题、带标题的分组卡片、行）、`ios/src/ui/home.tsx`（会话行、Mac 卡片、底栏标签）。

- **布局**：系统的标签栏（nsh/mobile `TabBar`，iOS 26 上就是 Liquid Glass 的 `UITabBar`），两个标签 **Sessions / Settings**；标题是系统导航栏的大标题（`NavPage headerLargeTitle`，往上滑会收进导航栏）；两页右上角都不放图标。Sessions 页：大标题下是 Mac 分段（每台已配对 Mac 一段，按名字排序，选中时位置不变），再往下是选中那台 Mac 的会话。点另一段就换 Mac（`switchDesktop`，系统的选择震动），列表随之换成那台的。往下拉刷新列表（`Scroll onRefresh`；没连上时立刻检查连接 `wake()`）。
- **Mac 分段**（`MacSwitch`，包着 `ToggleGroup` / `Toggle`）：一个玻璃胶囊，每段是图标（名字里有 MacBook 用笔记本，否则用显示器）、短名字（去掉「XX 的」「XX’s」）、一个小点（绿 = 在线，灰 = 不在线）和橙色的待处理数。选中的一段浮起一层（`glass-active`），名字加粗。没选中的 Mac 的状态和数量来自后台连接（`bgLinks` / `lists`）。读屏标签：`ByronWayne’s Mac mini, online, 4 need you`。
- **按 Mac 上的工作区分组**，和 Herdr.app 一样：工作区按 Mac 布局里的顺序，组内终端按标签页、再按窗格的顺序（不按状态重排，状态靠右边的点）。没有活终端的工作区不显示；Mac 布局里找不到的终端放在最后一组 `Other`（它没有 ✎）。`inbox.ts` 的 `workspaces()`。
- **新建终端（✎）放在每个工作区的标题右边**：点了直接在那个工作区建终端（`term.new`），建好后进终端页。不再有顶栏的 ✎ 和选工作区的弹窗。
- **一行两行字**（`SessionRow`）：程序图标（22 pt，不加方框）· 第一行程序名加粗，目录和工作区名不同时接一个普通字重的 ` · 目录`（例如 `claude · tmp`）；第二行先是时间，再是 agent 说的话（和备忘录的「日期 + 摘要」一样；两段是两个 `Text`）· 最右一列固定宽度的状态记号。橙点 = 需要你，红点 = 出错，蓝点 = 完成，系统样式的转圈 = 工作中，空闲什么都不放。颜色只用在这个记号上：等你回答的那句话用正文色，不用橙色。不写文字胶囊；等什么写在整行的读屏标签里（`claude · tmp, Needs approval, 要运行 npm test 吗？`）。
- **Settings**：按用途分组，行前不放装饰图标：Connection（Current Mac、Paired Macs、Connected via）、Notifications（开关、Send test notification）、Display（Appearance）、Devices（Pair a Mac 用主色、Remove this Mac 用红色）。没有搜索：一共 8 行，一屏放得下。

**组件库：shadcn-nsh 0.10（Apple 主题）。** 用 `npx -y shadcn-nsh@0.10 init --theme apple` 和 `add` 复制进 `ios/`（0.10 对应 nsh 0.6.1，0.11 起要 nsh 0.7.1）：`ios/lib/ui/`（主题读取、`sectionSurface` / `listRow` / `plainRow` / `RowDivider`、lucide 的 `Icon`）、`ios/components/ui/`（`Item*`、`Avatar`、`Pressable`、`Spinner`、`Switch`、`Empty` 等）、`ios/themes/apple/`、`ios/nsh-ui.json`。`lucide` 装在 `ios/package.json`（不要装进根目录的 `package.json`：`add` 在 `ios/` 没有 `package.json` 时会往上找到根目录）。`@/` 别名在 `ios/nsh.json` 的 `resolve.alias` 和 `ios/tsconfig.json` 里。
- **颜色角色按 shadcn 的意思**：`primary` = 主色（iOS 蓝，深色 `#0a84ff`、浅色 `#007aff`），`accent` = 选中或按下的行用的浅底（`var(--muted)`）。以前我们的 `accent` 是蓝色、`primary` 是白/黑；这次对调后，原来的类名已全部改成新的意思（PairScreen/PreviewScreen 的白底黑字按钮改用 `bg-foreground text-background`）。
- **分工**：内容（分组、行、设置行、开关、空状态、转圈）用库里的部件和 `ui/home.tsx`；浮在内容上面的控件（Mac 分段、✎ 之外的圆钮、终端页的顶栏圆钮和键条、弹窗关闭键）用 `controls.tsx` 的 Liquid Glass；标签栏和导航栏用系统的。
- **库文件可以改，但改了要写在文件里**：`components/ui/spinner.tsx` 加了减弱动态效果时不画、`accessibilityLabel` 和 `testID="spinner"`。

- **转圈只有一个**：库里的 `Spinner`（`components/ui/spinner.tsx`，`animationName: "spin"`），Working 行、终端页的「Transcribing…」和「Reconnecting to …」都用它。以前终端页把 `spinner.svg` 当普通图标画，不会转，用户看到一个不动的四分之一圆（2026-11-27）。减弱动态效果时不画（旁边的字已经说明状态），不留一个停住的圆弧。`test/ios-spinner.test.mjs` 管住「没有屏幕用静态图画转圈，用到 `Spinner` 的都从库里来」。

**列表弹窗的高度（修 bug）。** 以前「新建终端」「选择工作区」「已配对电脑」用 `detents={[{ fraction: 0.52 }, "large"]}`：nsh 的弹窗面板一直和最大的档位一样高，停在小档位时只是往下放，面板下半截在屏幕外；列表以为自己放得下，不能滑。14 个工作区时最后 5 个够不到，往上拖也拖不出来（2026-11-27 iOS 27 模拟器复现：停在 agent-forge）。现在列表弹窗用 `fitDetent(行数, 行高)`：一个档位，高度 = 标题区 + 行数 × 行高 + 底部安全区，最多屏幕的 88%。面板就是看得到的那么高，放不下时列表自己滑。新加列表弹窗也用它，不要再给列表弹窗配「半屏 + 全屏」两档。文件弹窗本来就是一档 `large`，能滑到底（同一次验证：`~` 下 135 项滑到最后一项）。

动态效果：

| 变化 | 做法 | 减弱动态效果 |
|---|---|---|
| 按下一行 | 会话行：组内一块圆角灰底（`muted`）；设置行：`listRow` 变暗到主题的 `pressed-opacity` | 同样（只是颜色、透明度） |
| 选中另一台 Mac | 分段的底色 150 ms 过渡 + 系统的选择震动 | 同样（只是颜色） |
| 按下圆钮（返回、文件、语音、键盘） | 缩到 0.95，150 ms | 系统处理 |
| 按下工作区的 ✎ | 库的 `IconButton`：缩到 90% | 不缩 |
| 切换标签、往下拉刷新 | 系统的 `UITabBar`、`UIRefreshControl` | 系统处理 |
| Working、重连、Transcribing… | 库里的 `Spinner` 转圈（800 ms 一圈） | 不画，旁边的字说明 |
| 状态变了（点和第二行跟着换）、换 Mac 后整张列表换掉 | 不动画：状态一秒可能变好几次，动起来反而乱；行的位置不随状态变 | — |
| 弹窗开关 | nsh `Sheet` 自己的滑入滑出 | nsh 处理 |
| 首页 ↔ 终端页 | UIKit 原生导航（推入、左缘滑返）；两个标签页之间直接切换 | 系统处理 |

测法（要先 `npm run relay:dev`、`node dev/fake-desktop.mjs`；换 Mac 的测试再开一个 `FAKE_SESSION=relay-ui-2 FAKE_NAME='ByronWayne’s Mac mini' node dev/fake-desktop.mjs`，`FAKE_NAME` 是 Mac 显示的名字。`node dev/many-spaces.mjs <fake-desktop 的数据目录>` 给第一台加 12 个工作区，并把一条新配对链接写进 `ios/probe/link.json`；链接配过一次就失效，每个模拟器测试前都要重写，两台时写成 `{ "link": …, "link2": … }`）：
```sh
node --test test/inbox.test.mjs test/ios-spinner.test.mjs     # 纯逻辑：按工作区分组和 Mac 的顺序、Other、行的标题、空状态；转圈都是库里的 Spinner
cd ios && nsh test probe/home.test.tsx                       # 无界面：工作区顺序、组内顺序、点和读屏标签、✎ 在工作区上、没有状态分组
cd ios && nsh test probe/switch-mac.test.tsx --target ios     # 模拟器：配两台，点卡片换 Mac，列表只剩那台的行，卡片位置不变；点工作区的 ✎ 进新终端；深浅色截图 /tmp/shots-switch/
cd ios && nsh test probe/spinner.test.tsx --target ios        # 模拟器：转圈真的在转（两张截图不同，/tmp/shots-spin/），减弱动态效果时不画
cd ios && nsh test probe/sheets-scroll.test.tsx --target ios  # 模拟器：首页滑到最后一个工作区、Paired Macs 弹窗 + 深浅色截图，/tmp/shots/
cd ios && nsh test probe/shots.test.tsx --target ios          # 模拟器：配对页、首页、终端页、设置页截图，/tmp/shots/
cd ios && nsh test probe/files-scroll.test.tsx --target ios   # 模拟器：文件弹窗滑到最后一项
```
2026-11-27 结果（iOS 27.2 模拟器 iPhone 18 Pro Max，nsh 0.6.1，shadcn-nsh 0.10.0）：以上全过。假 Mac 没有 Herdr.app 维护布局，✎ 建出的终端在它那里落在 `Other`；真 Herdr.app 会把它放进对应工作区（未在真机上验证）。模拟器里点配对页的箭头键没反应（键盘挡着），测试里用 `submit("id:pair-link")`。还没换成英文的：Mac 端（`host/`）发给手机的报错，例如过期配对链接的提示；`ios/App.test.tsx` 在这次改动前就已经过不了（还在找旧首页的文字），没有修。

## 内置浏览器：nsh 探针（2026-11-06）

问题：能不能像 dsh 的 `browser-use-plugin`（0.1.1）那样，做一个人和 agent 共用的浏览器？dsh 的做法：Electron 界面里放一个 `<webview>`，agent 的 `browser_*` 工具经长轮询交给拥有它的渲染进程执行，人在侧栏看到每一步。

- Herdr.app 里面放不了：它的 mod 文档写明不能用 web view（herdr-app 0.1.13）；`Herdr` 程序不链接 WebKit，也不含 nsh。nsh 的 GPUI 后端能显示 web view，但要 Herdr 自己嵌入 nsh 的 `AppView`。
- 单独的 nsh 窗口可以。探针 `probe/nsh-browser/`（nsh 0.3.0 main `df6aa34`，`nsh test App.test.tsx --target macos`，真 AppKit 窗口 + WKWebView，联网）。做法：`injectedJavaScriptBeforeContentLoaded` 给每个页面装一个小助手，app 发 `{id, script}`，助手执行后用 `window.nsh.postMessage` 回结果。

| 问题 | 实测（开发宿主里，一次运行） |
|---|---|
| 来回一次多快 | `injectJavaScript`：50 次 p50 0.07 ms、p95 0.31 ms；`ref.postMessage`：p50 0.15 ms、p95 12 ms、最大 88 ms。200 KB 的结果 1 ms 回来。 |
| 读页面 | Wikipedia 首页 381 个可点元素，序列化约 5 KB，来回 17 ms；词条页 798 个、约 45 KB，页内 14 ms。 |
| 点击 | `el.click()` 和派发的 `pointerdown/mousedown/mouseup/click` 都是 `isTrusted: false`。普通链接、按钮、表单能用（在 Wikipedia 搜 `WebKit` 并提交，跳到了词条页）；检查 `isTrusted` 的网站不认。 |
| 打字 | 输入框和 `contenteditable` 里 `document.execCommand('insertText')` 产生的 `beforeinput`/`input` 是 `isTrusted: true`；用 value setter 加派发 `input` 是 `false`。 |
| 截图 | TSX 没有截图接口。`nsh test` 的窗口截图包含网页内容（`shots/window.png`），但那是测试工具专用。正式做要二选一：Rust 原生组件调 WKWebView `takeSnapshot`，或者 Mac 宿主对这个窗口 `screencapture -l <窗口号>`（要屏幕录制权限）。都没验证。 |

- 推测（未验证）：真点击要在 Rust 里给 WKWebView 发 `NSEvent`（nsh 测试工具 `nsh-platform-macos/src/synth.rs` 就是这样发系统输入的）。这需要自己写一个嵌入 nsh 的 Mac 宿主；`nsh package` 打出的独立 App 不注册原生组件。
- 注意：每个网站都能调用 `window.nsh.postMessage`，所以 app 收到的页面消息一律当不可信数据，只认带自己发出的 `id` 的回答。
- 探针只回答能不能做；还没决定做不做。对比 ego lite（Chromium，已装，`ego-browser` skill）：它有真点击和截图，但不能按 Herdr 的需要定制。

## 发图片与文件（已实现）

手机点「+」选择文件（`Picker.pickFiles`）、选照片（`Picker.pickImages`，最多 6 个），或粘贴剪贴板里的图片/文字。大图先在手机上缩到长边 2048px、JPEG 0.85。发送时每个文件分块 `upload.put` 传到 Mac，图片走 `image.put`、通用文件走 `file.put`（2026-11-25 新增），同样调用 herdr-core 的 `terminal.put`：文件落在这个终端自己的文件夹里（终端删掉时一起删），返回路径；`file.put` 严格清洗文件名（剥离路径分隔符与点开头，主名仅保留字母/数字/`_`/`-`，扩展名仅限 1–12 位 ASCII 字母数字）。单文件上限 8 MB（`terminal.put` 的上限）。协议兼容：旧手机 + 新宿主照常走 `image.put`；新手机 + 旧宿主在收到 `未知方法 file.put` 时给出明确提示（图片类型自动回退 `image.put`）。测法：`test/file-put.test.mjs`。

路径进程序的输入行：每张图一次 bracketed paste（`ESC[200~路径ESC[201~`，有空格的路径加引号），不另发空格；多张图之间隔 400 ms，最后一张后面不等（`app/src/live-line.js` `imageInput`，网页版和原生 App 共用）。实测（2026-11-07，Claude Code 2.1.316、Codex 0.163.0、agy 1.5.3，`node probe/image-paste.mjs`）：三者都把粘贴的图片路径变成附件，并自己补一个空格。以前 400 ms 后再发一个空格：Codex 里变成两个空格；agy 里是行首多一个空格；而且空格单独晚到，agy 会多一次整段重印（2026-11-07 线上日志，长对话约 825 KB；probe 只看输入行，没测重印）。空格和路径放进同一次写入也不行：Claude Code 里空格会跑到附件前面。在 shell 里粘贴路径，后面不再自动有空格。测法：`test/live-line.test.mjs`。

## 终端页布局

顶栏压缩（返回、标题）。底部：一排快捷键，下面是输入行：左边「+」加图，中间「按住 说话」，右边键盘。

### 键盘弹出和收起（`app/src/keyboard-fit.js`，2026-11-07 改）

iOS 的键盘盖在页面上，不缩小页面。所以键盘弹出时，终端页的高度跟着「可见区域」（`visualViewport`，浏览器报告的、没被键盘挡住的那部分屏幕）走。键盘收起时，页面交回 CSS（`inset: 0`，铺满屏幕）。

判断「键盘弹出」要同时满足两条：输入框有焦点；可见区域比窗口矮 120 px 以上（矮得更少是浏览器工具栏在伸缩）。

问题（2026-11-07 iPhone 上 Chrome 截图）：用键盘自己的收起键收起后，键盘下去了，页面还停在键盘弹出时的高度，中间空一大块黑。只有点输入行右边的键盘按钮才恢复。第一次修（`3557e3b`）以为只是事件没来：输入框有焦点时每 200 ms（`POLL_MS`）再读一次可见区域。真机上没用。

实测（2026-11-07，iPhone，iOS 27.0，Chrome，页面版本 `mw5rxepi`；手机的 `kbd` 记录，见「体验记录」）：

| 时刻 | 发生了什么 | 焦点 | 可见区域高 / 偏移 | 窗口滚动 | 页面上边 / 下边 |
|---|---|---|---|---|---|
| 10:19:01.7 | 键盘弹出 | 在 | 476 / 0 | 0 | 0 / 476 |
| 10:19:02.6–03.5 | iOS 慢慢滚动窗口，偏移跟着变 | 在 | 476 / 0→72 | 0→72 | 0 / 476 |
| 10:19:05.2 | 按键盘的收起键 | **还在** | **476 / 72（旧值，没有事件）** | **0** | 72 / 548（上下都空） |
| 10:19:10.2 | 点键盘按钮（失去焦点） | 没了 | 476 / 72 | 0 | 0 / 753 |
| 10:19:14.3 | 失去焦点后 75 ms 内 | 没了 | 753 / 0（新值来了） | 0 | 0 / 753 |

结论：收起键之后，iOS 读到的可见区域本身就是旧的，读多少次都一样；只有失去焦点后才更新。会变的是窗口：iOS 把它滚回 0。键盘在的时候，可见区域的偏移和窗口滚动永远相等（101 条记录里只有上面两次不等）。

做法：

- 输入框有焦点、按可见区域看键盘在、但偏移和窗口滚动差 20 px（`STALE_PX`）以上：而且隔一次轮询（200 ms）再读还是这样：说明可见区域的值是旧的，键盘其实已经收起。只差一次不算，可能是回弹或转屏（独立审查提出，真机没见过）。页面让输入框失去焦点，和点键盘按钮一样。失去焦点后 iOS 送来新值，页面回到全屏；再点终端就能弹出键盘（输入框有焦点时点终端不会弹键盘，这也是以前「只能按右边按钮」的原因）。
- 刚获得焦点的 600 ms（`SETTLE_MS`）内不判断：那时可见区域可能还停在上一次的位置（上表 10:19:11.7 那次，90 ms 后就对了）。
- 放大（双指缩放）时偏移也会离开窗口滚动，这时不判断。
- 窗口滚动事件、可见区域事件和每 200 ms 的轮询都会触发检查。
- 失去焦点时立即回到全屏，600 ms 后再查一次。

没覆盖的情况：键盘刚弹出、iOS 还没开始滚动窗口（偏移和滚动都是 0）时就按收起键，两个值相等，看不出来。实测每次弹出后 1 秒内都滚到 64–72。

诊断：手机每当这些值变化时记一条 `kbd`，每个终端页最多 300 条，免得挤掉别的记录（焦点、可见区域、窗口、滚动、页面上下边，只有数字），`~/.config/wayne-herdr-mods/metrics/` 里能看到。

测法：`test/keyboard-fit.test.mjs`。「the viewport stale (iOS 27)」一项用的是上表的数字，旧代码失败。

### 键盘栏的顺序（2026-11-05 改）

从手机上做 vibe coding 时，要打的字靠语音或键盘输入。键盘栏只做两件事：回答 agent 的问题，和打断 agent。所以顺序是：

```
 ┌ 一屏能看到（393 px 宽的手机上也是前 7 个）────┐  往右滑
 Esc  ←  ↑  ↓  →  ⏎  ⇧Tab  ^C  │  Tab 粘贴 换行 1 2 3 y n ^D ^R ^L
 └─ 打断 ┘└──── 回答菜单 ────┘ └ 模式 ┘
```

依据：手机两天的记录（`op` 里的 `key`，2026-11-04 到 11-05），共 53 次按键。⏎ 31 次，n 7 次（其中 5 次是同一秒里连按，那次键已经发出，只是网慢没看到变化），↓ 4 次，Esc 4 次，↑ 3 次，← → 各 2 次。粘贴、⇧Tab、^C、Tab、换行、1 2 3、y、^D ^R ^L 都是 0 次。旧的顺序把粘贴、⇧Tab、^C 放在最前面，← → 却要滑动才能看到。同期语音输入 76 次。

- **Esc 在最左**：打断正在跑的 agent（Claude Code、Codex、epi 都用 Esc），也用来取消问题。
- **← ↑ ↓ → ⏎ 挨在一起**：回答菜单就是「↓ ↓ ⏎」，手指一路往右按。
- **⇧Tab 留在一屏内**：数据是 0 次，但它是 Claude Code 切换计划模式唯一的入口。
- **^C 在一屏的边上**：在 Claude Code 里按两次会退出，放远一点不容易误按。
- 数据只有两天，以后按 `wayne-herdr-mods metrics` 报告页里的「键」统计再调整。

| 键 | 发什么 | 用途 |
|---|---|---|
| Esc、⇧Tab、^C | `ESC`、`ESC[Z`、`0x03` | 打断、Claude Code 切换模式、中断 |
| ← ↑ ↓ → | 程序开了应用光标模式（vim、less）发 `ESC O A`，否则 `ESC [ A` | 按住不动 0.38 秒后连发，每 70 ms 一次。手指横向滑动快捷键栏是滚动，不发键 |
| ⏎、Tab | `\r`、`\t` | |
| 粘贴 | 手机剪贴板里的文字，作为一次 bracketed paste（`ESC[200~ … ESC[201~`）；剪贴板里是图片（截图）就按「+」的路上传 | 和 Mac 上 ⌘V 一样，Claude Code 把长文字显示成 [Pasted text]。iOS 会先弹一个小的「粘贴」气泡，点一下才读 |
| 换行 | 一个粘贴的换行 | Claude Code / Codex 里换行，不发送 |
| 1 2 3 y n | 字符本身 | 回答菜单 |
| ^D、^R、^L | `0x04`、`0x12`、`0x0c` | 退出、搜历史、清屏 |

测法：`dev/keys-smoke.mjs`（终端里跑一个 raw 模式读取器，原样打印收到的字节）。

### 每个 agent 的快捷键（2026-11-06）

键盘栏在 `^C` 后面多两组键：这个终端里 agent 自己的快捷键，和 `^ ⌥ ⇧` 三个修饰键。

```
 Esc ← ↑ ↓ → ⏎ ⇧Tab ^C │ ^⏎ ^O ^T ^B ⌥P …（跟着 agent 变）│ ^ ⌥ ⇧ │ Tab 粘贴 换行 …
```

- **agent 的快捷键**（`app/src/agent-keys.js`）：按终端的图标（Herdr.app 给的 `icon`），不认识时按程序名。agent 退出变回 shell，这组键就没了。来源都是程序自己（2026-11-06）：
  - Claude Code 2.1.316：程序里的默认键表，例如 `ctrl+enter` 是 `chat:sendNow`（立即发送）。放了 ^⏎ ^O ^T ^B ⌥P ⌥T ^G ^S。
  - agy（Antigravity CLI）：程序里的更新说明和提示。⌥M（和「排队」设置相反地发送）、^O、^G、^R、⌥S、⇧⏎。
  - droid 1.5.0：程序里的提示。^N ^L ^O ^T ^R ^X ⇧⏎。
  - Codex 0.163.0 没放：它的提示是运行时拼的，从程序里读不准；用修饰键自己组合。
  - 读用户的配置：Claude Code 有 `~/.claude/keybindings.json`、agy 也有 `keybindings.json`，这台 Mac 上都没有，所以先不读。以后有人改了键再加。
- **修饰键**：点 `^`、`⌥`、`⇧`（可以多个），再点一个键栏的键（Esc、箭头、⏎、Tab、1 2 3 y n），或者在键盘上打一个英文字符，就发出组合键，例如 `^` 再 `⏎` 是 `ctrl+enter`，`⌥` 再打 `m` 是 `alt+m`。发一次就松开。中文输入法在拼字时不算。外接键盘的 Ctrl/Alt + ⏎ 也走这条路。
- **怎么发**：按名字发（`term.press {s, keys: ['ctrl+enter']}`），Mac 调 herdr-core 的 `terminal.keys`。herdr-core 按程序要的格式编码（`probe/keys.mjs`，hc 0.1.18，2026-11-06 实测）：

| 键 | 程序没要求（legacy） | modifyOtherKeys | kitty 键盘协议 |
|---|---|---|---|
| `ctrl+enter` | `ESC[27;5;13~` | `ESC[27;5;13~` | `ESC[13;5u` |
| `shift+enter` | `ESC[27;2;13~` | `ESC[27;2;13~` | `ESC[13;2u` |
| `alt+m` | `ESC m` | `ESC m` | `ESC[109;3u` |
| `ctrl+shift+p` | 报错（legacy 没有这个键） | 报错 | `ESC[112;6u` |

  手机自己发字节做不到这一点：程序在手机连上之前就切了键盘模式，手机看不到。
- 顺序：`term.press` 和打字走同一条队列（`host/phones.js` 的 `stream.inputs`），先发出去的字先到。名字不在白名单（`KEY_RE`）里的整条丢掉；herdr-core 报错（比如 legacy 下的 `ctrl+shift+p`）只记日志。
- 新旧混用：`ready` 里有 `keys: true` 的 Mac 才收 `term.press`。旧 Mac + 新手机：没有这个字段，手机不显示 agent 快捷键和修饰键，其它键照旧。新 Mac + 旧手机：旧手机不发 `term.press`，没有变化。
- 测法：`test/agent-keys.test.mjs`（每个 agent 的键都在白名单里、组合的名字）；`test/host.live.test.mjs`（`term.press` 排在前面打的字后面，坏名字丢掉）。

### 程序在问时，打的字先等着（2026-11-05 改）

程序报告 `blocked`（等你确认）时，手机打的字先不进终端。原因：菜单里一个字母就可能选中一项（Claude Code 的 1 / 2 / 3，y / n）。字等在发送框里，气泡说「等你回答后输入：…」，回答完再进去。

问题：Antigravity 的「Approve plan」也报告 `blocked`，但它不是菜单。它的回答方式是在自己的输入行里打字（或打 `/artifact`）。手机一直等，就卡死了：只能回 Mac 上处理。

现在的规则（`app/src/main.js` `hold()`）：

| 程序报告 | 光标 | 打的字 |
|---|---|---|
| 不是 `blocked` | — | 马上进去 |
| `blocked` | 显示（程序在自己的输入行等字） | 马上进去 |
| `blocked` | 隐藏（菜单；Claude Code 一直隐藏） | 等着。点气泡「点这里照样打字」就进去，直到这次提问结束 |

依据：2026-11-05 本机 19 个终端里，菜单和 Claude Code、epi 的界面都隐藏光标；Antigravity 的输入行、shell 都显示光标。这是观察，不是程序的约定，所以留了点气泡这条退路，什么情况都不会卡死。

测法：`dev/term-smoke.mjs` 里 `plan · agy`（`blocked`，光标显示，打字直接到）和 `plan · stuck`（`blocked`，光标隐藏，点气泡后到）。旧代码这 4 项失败。

### 在手机上回答程序的问题（2026-11-05）

程序问你时，在手机上用底部的键回答：↑↓ 换选项，←→ 换题（Claude Code 一次问好几题时），⏎ 选中，Esc 取消。

**试过又去掉的：程序在问时把这些键变蓝（0.1.7 加，2026-11-06 去掉）。** 蓝色跟着程序报告的 `blocked` 走，但 `blocked` 不一定是菜单：Antigravity 每写好一份计划（artifact）就报 `blocked kind=permission msg="Approve plan"`（2026-11-06 本机 t2w 实测，`asks/` 里 23:53、00:07、00:30 三份样本），屏幕上只是它的输入行和 agent 用文字列的 1. 2. 3.。用户以为手机「认出了一个提问」，其实手机只是在照搬报告。现在键盘栏永远一个样子，屏幕原样同步，怎么答由你看屏幕决定。按下的键仍亮一圈黄框，直到程序画出东西（网络慢时知道键发出去了）。测法：`dev/term-smoke.mjs` 的「no key turns blue」两项，旧代码失败。

**试过又去掉的：选项按钮面板。** 手机读屏幕上的菜单（标记 `❯ › →`、同列的选项、下面的按键提示），在终端下半部画成一排按钮，点一个按钮，手机替你按方向键和 ⏎。真机上它回答了 6 次，都成功了。但用户不要它：选项一长，面板就挡住、也滑不动；而且原来的终端样式就够用。2026-11-05 去掉。

**试过又去掉的：独立对话视图（`host/transcripts.js` + `app/src/conversation.js`）。** 2026-11-03 曾实现过读取 `~/.claude`、`~/.epi`、`~/.codex` JSONL 会话文件并在手机上渲染原生滚动列表的「对话视图」。在完成手机布局自动切换、长对话 `reprint()` 截断和 Mac 端惯性滑行后，直接看终端视图已经足够顺滑且信息完整，维护两套视图反而割裂，遂移除。

**Claude Code 普通屏幕模式实测（2026-11-03，Claude Code 2.1.316，`dev/classic-smoke.mjs`）。** 默认 `"tui": "fullscreen"` 使用备用屏幕（`ESC[?1049h`），手机拿不到回滚历史；设置环境变量 `CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1` 优先于 `"tui": "fullscreen"`，输出进入主屏幕历史（300+ 行），手机可直接原生滚动。注意启动时不要用 `env CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1 claude` 包一层，否则 `herdr-core` 会把程序名记成 `env`。代价是窗口改尺寸时 Ink 底部重画偶有重复行，是否开启由用户在 `~/.claude/settings.json` 自行决定。

**「方向键没用」的真正原因：网慢。** 用户说手机上的方向键不起作用。核对的结果：

- 真机记录（17:31）：按 ↓ 后 0.97 秒、按 → 后 0.96 秒，屏幕才变（`echo.net`）。键是到了的。
- 那天手机用 5G 时，直连的网络往返一直在 510–560 ms（`rtt.ice`），忙时整体往返到 1 秒；在 Wi-Fi 下是 7 ms。
- 在真的 Claude Code AskUserQuestion 上，用手机页面点底部的键（`puppeteer`，本机中继）：新版和 0.1.6 都是 ↑↓ 换选项、←→ 换题，全部有效。
- Claude Code 的菜单认 `ESC [ A`、`ESC O A` 和 j/k。只有菜单刚画出来的一瞬间，第一个键会被吞掉。

所以改的是反馈，不是按键：按下的键会一直亮着（黄框），直到程序画出新东西（最多 3 秒），见 `main.js` `pressed()`。网慢时，这样能看出键已经发出去了，不会以为没按上。

**提问样本**（`host/ask-samples.js`）：终端每次开始问（或换了一个问题），Mac 等 0.3 秒，把屏幕存一份到 `~/.config/wayne-herdr-mods/asks/`：`.bin` 是 herdr-core 画的原始字节，`.json` 是状态（app、kind、msg）和尺寸。最多 200 份，只在本机。`node dev/asks.mjs --show` 打出每份样本的屏幕。这次排查时，那个问题出现在 Mac 服务启动之前，所以没有样本，只能靠记录推断。以后再遇到答不了的问题，就有屏幕可查。

测法：`dev/term-smoke.mjs` 的 `ask · claude`（`dev/fake-menu.mjs`，一个会响应方向键、样子照 Claude Code 的假程序）。它用底部的键答两道题、Submit 和授权，并检查键按下后亮着、程序回话后熄灭。`test/host.live.test.mjs` 测存样本；关掉存样本时，这个测试失败。

### 手指滑动看历史（`app/src/touch-scroll.js`）

xterm 6 自己画滚动条，只认鼠标滚轮，手指拖动不会滚。所以终端区域自己处理竖向拖动：
- 先滚外层（终端比可用高度高时），再按行滚 xterm 的历史（`scrollLines`），手指走多远内容走多远；
- 全屏程序（vim、less、Claude Code 等，备用屏幕没有历史）：手指每走一行，马上发一个滚轮事件，由 xterm 按 Mac 上的方式转给程序。手机上不提前挪文字，只显示程序真实的重画；
- 松手后按速度惯性滑行，减速率和 iOS 原生滚动一样（每毫秒 0.998），全屏程序的滑行衰减得更快：每毫秒 0.998³ ≈ 0.994（时间常数 τ ≈ 166 ms，iOS 是 500 ms）。原因：滑行距离 = 初速 × τ，而程序一步滚约 3 行，内容走的距离是手指的 3 倍；τ 除以 3，内容滑行距离就和 iOS 列表一样。2.5 px/ms 的甩动：改前 85 步 = 255 行（约 5 屏）、1.4 秒，用户反馈「衰减太慢」；改后 29 步 = 87 行、0.45 秒。往返延迟约 250 ms，滑行第一帧重画到手机时已过半，用户很少需要去按停。另外下一步要隔 100 ms 以上时就停（`MAX_GAP_MS`）：末尾稀疏的步子是一下一下的跳。曲线只有一份：`shared/coast.js` 的 `coastSteps(v, cell)`，给出每一步在松手后第几毫秒发；
- 全屏程序的滑行由 Mac 来跑：手机松手时只发一条 `term.coast {s, d, v, cell}`（d = 一个滚轮报告，v = 速度 px/ms，cell = 行高 px），Mac（`host/phones.js`）按曲线用本地定时器一帧一步发给程序。Mac 收到这个终端的任何 `term.input`、`{stop: true}` 或流关闭，都会马上停。手指再按下时，手机发 stop。Mac 布局比手机高时，外层先在手机上滑到边，剩下的速度再交给 Mac（真机第一次测试就是这样漏掉的：探针 121 行，外层还能滚，滑行全留在手机上）。普通历史（`scrollLines`）的滑行还是在手机上跑；
- 打字或点 ↓ 回到最新时，先停掉滑行；
- 横向拖动交给浏览器（Mac 的列数比手机宽，左右滚）。

为什么这样做（2026-11-03 实测 Rex 手机 App，同一个探针程序记录收到的每个滚轮事件）：

| | Rex | 改之前的我们 |
|---|---|---|
| 每走多远发一步 | 约每行一步，不管程序一步滚几行 | 先单独发一步、等重画学出「一步滚几行」，再按这个比例发（探针一步滚 3 行 → 每 3 行一步） |
| 节奏 | 很均匀，约每帧（16 ms）一步 | 成团：两步一起到，再空 100–280 ms |
| 惯性 | 手机上算，甩一下继续发约 2 秒，间隔从 16 ms 平滑拉长到 250 ms | 约 1.2 秒，不均匀 |
| 文字提前移动 | 没有 | 先挪、等重画到了再弹回 |
| 同样的手势共发几步 | 204 | 46 |

两边的延迟差不多（Rex 走 Tailscale DERP 约 170–230 ms，我们走中继约 250 ms），所以顺不顺主要看发送方式：均匀、马上、不作假。

为什么滑行要让 Mac 跑：改成每行一步后，用户反馈「慢慢滑没问题，快速甩不丝滑」。探针记录显示手机每帧发的步子到 Mac 时成团（每 100 ms：19 2 2 2 4 26 6 3 …，一次最多 11 步，再空 200 ms）。当时手机走中继，中间经过手机上的 Clash 代理，代理把小包攒在一起发。网络抖动无法从手机这头消除，所以只发一条速度，步子在 Mac 本地按时间发，网络怎么抖都不影响节奏。

验证：`test/coast.test.mjs`（曲线：约 2 秒、先快后慢、有上限）；`dev/scroll-smoke.mjs`（模拟 iPhone 触摸，19/19，含比手机高的布局：外层先滑到边，再交给 Mac）：竖拖看到更早的行且不发任何东西给 Mac、横拖左右滚且不动历史、点按弹出键盘、全屏程序收到 `ESC[<64;…M` 滚轮报告、慢拖约每行一步且手指没松开时程序已经在动、手机上没有提前挪的文字、甩一下松手后还在滚且只发了一条 `term.coast`、打字和 ↓ 先回到最新。真机手感待验证。

### Slash 命令（`app/src/live-line.js`）

问题：输入框只在发送时才把文字交给终端，所以打 `/` 时 Claude Code、Codex 自己的命令菜单（边打边筛选）不会出现。
实测（2026-11-02，临时 herdr-core）：`terminal.send`（粘贴 + 回车）发完整的 `/help`（Claude Code）和 `/status`（Codex）都能执行，所以发送这一步没问题，缺的是菜单。

做法（v0.1.0 起）：不再单设「命令模式」。手机输入框只当键盘：每次改动都算出「退格到公共前缀，再补上新字」的按键，从终端流实时打进程序自己的输入行（`keystrokes()`）。所以 `/` 开头时菜单自然出现在上方的终端里；↑↓、Tab 用快捷键栏；发送 = 回车。把 `/` 删掉，打进终端的字也会退格删掉。2026-11-02 最早的实现 `app/src/live-command.js` 只对 `/` 开头的一行这样做，普通消息走 `terminal.send`；v0.1.0 合并进 `live-line.js` 后删除。

验证：`dev/slash-smoke.mjs`（模拟 iPhone + 真 Claude Code，8/8）：打 `/he` 出现 /help 菜单，发送后打开帮助，删掉 `/` 后 Claude Code 输入框为空，普通消息不受影响。

## 远程新建终端：probe 结果（2026-11-02，`probe/create.mjs`）

在 herdr-relay 工作区里建了两个临时标签页，每个跑一个 30 秒后退出的 shell。

| 做法 | 结果 |
|---|---|
| A `herdr-app do tab.new --space S --name … --argv […]` | 能用，从模拟 LaunchAgent 的环境（`env -i`、最小 PATH）也能连上窗口。名字生效。**会抢焦点**：Mac 窗口直接切到新标签页。程序退出 33 秒后标签页**还在**（原因没查清），probe 用 `tab.close` 关掉。 |
| B herdr-core `terminal.run`，带标签 `herdr.space=S` | 能用：Herdr.app 自动建了新标签页。**不抢焦点**。程序退出后标签页自己关了。缺点：标签页名字是默认的序号（「3」），记录里没有补上 `herdr.tab`。 |

probe 结束时 Mac 焦点停在 herdr-relay 工作区（因为 A 抢过焦点，关掉后落到同一工作区），已用 `pane.focus` 还原到 probe 前的窗格。

结论：用 B。第一条消息用程序自己的参数传（`claude "任务"`、`codex "任务"`，argv 数组，不经过 shell），工作目录用这个工作区第一个终端的当前目录。没验证：B 建好后再 `tab.rename` 会不会抢焦点。

## 远程新建终端（已实现）

首页每个工作区标题右边有「+」。点一下：在这个工作区新建一个标签页，里面是登录 shell（`$SHELL -l`，和 Herdr.app 自己开的一样：`TERM=xterm-256color`、`COLORTERM=truecolor`、`TERM_PROGRAM=ghostty`），目录是这个工作区第一个终端的当前目录。建好后手机直接进入这个终端。想跑什么自己输入。

做法：`term.new {space}` → herdr-core `terminal.run`，带标签 `herdr.space`，`keep: true`。手机不能指定程序和参数。

验证：全链路测试（标签、`-l`、keep、能打开、未知工作区被拒）；无头 iPhone：点「+」→ 新终端 → 输入 `pwd; echo NEW_TAB_$((20+22))` 得到 `/private/tmp`、`NEW_TAB_42`，返回首页多一行；真 Herdr.app：herdr-relay 工作区标签页 1 → 2，Mac 焦点没动，结束后关掉，回到 1。

## 手机端文件与低带宽视频预览（已实现）

手机在查看终端之余，常需要直接查看当前工作区里的代码、Markdown、截图、PDF/Office 文档以及录屏视频。由于连接可能走 Cloudflare 加密中继或蜂窝弱网，直接在链路上传输数十 MB 的原图或原始视频会阻塞终端打字回显（`term.input` / `term.out`）。

### 1. 只读工作区文件浏览与路径沙箱（`host/files.js`、`ios/App.tsx`）

- **三栏一比一映射**：
  1. **主页（`HomeScreen`）= Mac 左边栏（`my-tabs`）**：只展示工作区与终端列表，不放置任何文件夹按钮。
  2. **终端页（`TermScreen`）= Mac 中间对话框**：底部输入栏保持纯粹（`[+]`、`[按住 说话]`、`[⌨]`）；右上角紧凑顶栏挂载 `folder.svg` 文件树按钮。
  3. **文件树页（`FilesScreen`）**：严格按当前终端 `term:<address>` 的 `foreground?.cwd ?? cwd` 只读打开，**绝不混入其他 session 的目录**；顶栏下方只留紧凑的 `All` / `Changed` 切换、Git 状态标记（`M`/`A`/`D`/`U`）与内联展开目录树（`▾`/`▸` + 深度缩进）。
- **不再反向控制 Mac 侧栏（2026-11-24 移除 `files.panel` / `my-files.sync` / `phone-sync.json`）**：手机看文件纯只读，不再在 Mac 端自动开关 `panel` 或同步展开目录；预览页去掉所有「硬件压缩/转码」说明句、压缩前后体积对照卡与冗余标题，直接展示内容与单一操作按钮（播放 / 打开 / 复制 / 完整查看）。
  - **新旧端混用兼容**：旧版已装 iOS App 发出的 `files.panel` 均带 `.catch(() => {})`，新宿主白名单移除 `files.panel` 后返回 `未知方法 files.panel` 并被旧端静默忽略；`install` 同步清理 `~/.config/herdr-app/data/my-files/`。
- **路径沙箱**：`files.list` 与 `files.open` 对根目录和目标路径分别做 `fs.realpath`，校验目标严格位于当前工作区内部（阻断 `../` 越界与外部软链），并拒绝访问 `.git` 与 `.DS_Store`。

### 2. 按文件类型硬件预处理（Mac 端缓存于 `<dataDir>/cache/previews/`）

本机实测（macOS，`sips-316`、`/usr/bin/qlmanage`、`ffmpeg 9.0.2` Apple Silicon `h264_videotoolbox`，2026-11-07）：

| 类型 | 宿主预处理方式 | 实测耗时与体积变化 |
|---|---|---|
| 代码 / Markdown / 文本 | 直接读取前 `128 KB` UTF-8 文本（前 4 KB 含 `\0` 判为二进制） | `< 2 ms` |
| 大图片（PNG / HEIC / TIFF 等） | `/usr/bin/sips -Z 1440 -s format jpeg -s formatOptions 78` 缩至手机视网膜屏足够清晰的 1440px JPEG | 2880×1800 PNG `3.6 MB` → `145 KB`（省 96%，耗时 `51 ms`） |
| 文档（PDF / Office / iWork / HTML） | `/usr/bin/qlmanage -t -s 1600` 生成首屏缩略图 + 注册原文件 `rawPreviewId`（`<= 15 MB`）供手机系统 `QLPreviewController` 打开完整多页文档 | `67 KB` 缩略图（耗时 `178 ms`） |
| 视频（MP4 / MOV / WebM / MKV） | ① `ffmpeg` 抽 6 帧横向拼接成 `Filmstrip` 故事板长图（`~45 KB` JPEG，随 `files.open` 立即返回）；② `ffmpeg` `h264_videotoolbox` 硬件转码为 `480p@15fps` H.264 + 24kbps 单声道 AAC + `-movflags +faststart` MP4（若硬件编码不可用则自动回退 `libx264`） | 30 秒 1080p@30fps 原片 `29.16 MB` → 故事板 `45 KB`（`112 ms`）+ 480p 全片 `768 KB`（`25.6 KB/s`，省 97.4%，耗时 `779 ms`） |

### 3. 63 KB 对齐分片拉取与 iOS 原生预览（`files.slice` + `preview.*`）

- 为什么不用 WebRTC `MediaStreamTrack` 推视频流：我们的 WebRTC 仅配 STUN、无 TURN 中继，跨网段 UDP 不通时媒体轨直接不可用；而走 `files.slice` RPC 分片在局域网下自动跑在 WebRTC DataChannel（0.4 ms RTT）上，跨网段无缝回退 Cloudflare E2E 中继，且享受完整的端到端加密与本地缓存。
- 手机通过 `files.slice {previewId, offset, length: 64512}` 按需拉取（`64512 = 63 × 1024`，是 3 的倍数，base64 分片无 `=` 填充，可直接拼接或流式追加写入原生临时文件），不在同一时刻往 socket 塞入大包，保证终端按键永不排队。
- iOS 原生宿主（`ios/host/Sources/App.swift`）提供 `preview.reset`、`preview.append`、`preview.open`：视频/音频调用系统 `AVPlayerViewController`（支持拖动进度条、倍速、画中画），图片/PDF/Office 文档及大文本文件（`rawPreviewId`）调用系统 `QLPreviewController`（支持双指缩放、全文搜索、多页翻阅与系统分享）。
- **大文本内联保护与原生 QuickLook 双通道（2026-11-07）**：
  - `files.open` 对文本/Markdown/代码文件除了返回前 `128 KB` 文本外，同时注册原文件 `rawPreviewId`（`<= 15 MB`）。
  - `PreviewScreen` 内联 `<Text>` 仅渲染前 `24 KB` / `300` 行（单行上限 `600` 字符，不放进无宽度约束的横向 `<Scroll>`），避免 CoreText 在主线程排版超大单行或超长文本时触发 `NshLimits` 超时或 CALayer 纹理超限；同时提供「复制全文」与「用系统 QuickLook 查看完整文件」按钮。
- **闪退根因与导航栈不变量（2026-11-07 真机崩溃报告 `Herdr-2026-11-07-181536.ips` 实测定位）**：
  1. `NativeShell.xcframework`（0.1.3）的 `_nsh_app_set_error_handler`（偏移 `0x100201228`）存在 FFI use-after-free：设置 `app.onError` 时会在函数返回前立即调用 `ErrorHandlerBox` 的 drop 释放 32 字节闭包盒，却把悬垂指针留在 `[x22, #0x268]`，随后注册的第一个 `app.handle("haptic")` 复用同一块 32 字节堆内存，导致任何 JS 异常或 `callBudget` 超时触发 `MountSink::report_error` 时跳入 `haptic` 闭包并在 `NshHostReply.resolve(_:)+44` 发生 `EXC_BAD_ACCESS (0x10)`。修复：`ShellController.viewDidLoad()` 严禁设置 `app.onError`，并将 `app.limits` 提升为 `NshLimits(memoryMB: 512, stackKB: 8192, loadBudget: 30, callBudget: 30, maxNodes: 500_000)`；`FilesScreen` 退出清理统一使用 `nav.routes()`。
  2. **返回必回主页不变量（`openTerm`）**：`HomeScreen` 在 `NavStack` 栈底保持挂载，若前台激活消费通知或快速连点直接 `nav.push({ name: "term" })`，会产生 `[home, term(A), term(B)]` 导致从 `term(B)` 返回落到 `term(A)`。`openTerm(address)` 强制保持栈为 `[{ name: "home" }, { name: "term", address }]`，并由 `clearStreamListener(onStream)` 校验当前监听器引用，确保从任何终端页左滑返回永远直接回到主页。
  3. **端到端完整日志（`herdr-ios.log` + `client.log` + Mac 流诊断，2026-11-24 补齐黑块/同步链路）**：iOS 宿主 `AppLogger` 将启动、异常、预览文件字节数与 JS `log.write` 持久化到 `<Application Support>/herdr-ios.log`（2 MB 自动轮转），同时手机端 `clientLog` 通过 `client.log` 实时同步到 Mac 端 `~/Library/Logs/wayne-herdr-mods.log` 与 `~/.config/wayne-herdr-mods/ios-client.log`（记录路由栈变化、每次 `files.list` / `files.open` / `files.slice` 的原始大小、传输字节数与耗时、`rpc.term.open` 请求与返回尺寸、终端页 `term.ready` / `term.ready_timeout` / `term.away` / `term.fit_tx` / `term.size_ev` / `term.closed_ev` 与 WebView 渲染诊断 `term.open_view` / `term.size` / `term.sync_stuck`（`SYNC_ON` 超 250 ms 未解锁）/ `term.sync_done` / `term.frame`（含 `nonEmpty`、`alt`、`baseY`、`vpY`、`st`、`vpW/vpH`、`hostW/hostH`、`hasPaint`、`hasClear`、`writeMs`，绝不记录终端文字或按键内容）/ `term.fit_change` / `term.viewport` / `term.buffer_change`，以及 `link.connect` / `link.drop` / `link.wake` / `link.wake_ok` / `app.resume` 连接诊断；Mac 宿主同步记录 `[relay] online/offline`、`session.ready/close upMs=` 及 `stream.open` / `stream.out` / `stream.resize` / `stream.fit` / `stream.reprint.start|drop|end` / `stream.close`）。`clientLog` 与 `ios/src/metrics.ts` 判断连接用 `link.status`，不读 `status()` 信号：否则调用它的 `effect` 会订阅连接状态，一次重连让 `nav.routes` 连记 5 次（2026-11-07 修，`test/ios-conn.test.mjs`）。

验证：`test/files.test.mjs`（根目录收集、目录排序、`.git` 隐藏、`../` 与越界软链拦截、128 KB 文本截断与 `rawPreviewId` 分片读取、`sips` 图片压缩 + 分片重组、`ffmpeg` 6 帧故事板 + 480p MP4 转码与 `ftyp` 校验、文件大小日志断言）。
