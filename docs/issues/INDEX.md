---
title: wayne-herdr-mods Issue 与待定事项队列
description: 面向 Agent 自动开发、测试与修复的 6 态原子任务看板。
---

# Issue 队列

Agent 自动处理规则：只认领 `Ready` 栏的条目；修完用 `git commit --only -- <paths>` 提交，同步更新 [DESIGN.md](../../DESIGN.md)，将条目移入 `Done` 并删除对应的单张 `I-*.md` 卡片文件。

## 1. Ready（Agent 可直接认领）

| ID | 优先级 | 领域 | 标题 |
|---|---|---|---|

## 2. Needs Decision（等用户拍板）

| ID | 领域 | 需拍板问题 | 选项与推荐 |
|---|---|---|---|
| [I-002](I-002-phone-herdr-actions.md) | 手机与 Herdr 对齐 | 手机端写操作白名单范围（新建带任务的 Agent、关标签/结束终端、改 Mac 提示音） | 见卡片内 3 项拍板清单 |
| [I-003](I-003-mac-to-mac-via-tunnel.md) | 多设备同步 | 是否启动 `wayne-herdr-mods via` 让另一台 Mac 的 Herdr.app 经加密中继挂载本机工作区 | 需要跨 Mac 协同操作同一套终端时再启动 |

## 2.5 In Progress

| ID | 领域 | 标题 | 现状 |
|---|---|---|---|

## 3. External Blocked / Ops Approval（跨仓阻塞或需本机配置授权）

| ID | 类型 | 需授权操作 | 说明 |
|---|---|---|---|
| [I-001](I-001-clean-claude-tmp-residue.md) | `ops-approval` | 清理本机 `~/.claude.json` 与旧目录模型文件 | 删除测试遗留的 `/private/tmp/cc-classic` 记录及未使用的 `~/.local/share/herdr-relay/models/`（574 MB） |

## 4. Verifying（已提交，待真机核验）

| ID | 领域 | 标题 | Commit | 测试 |
|---|---|---|---|---|
| [I-006](I-006-ios-voice-release-before-start.md) | 语音 | 原生 App：`voice.start` 回来前松手，会录满 60 秒再输入 | `a30ac9a` | `test/voice-hold.test.mjs`、`nsh check`、`nsh test App.test.tsx`；待装到真机按一下 |

## 5. Done（最近已闭环，单卡已删）

| ID | 领域 | 标题 | Commit | 测试 | 日期 |
|---|---|---|---|---|---|
| I-009 | iOS 选区 | 长按只出现终端选区 + 系统菜单（复制 / 全选 / 打开链接），不再有 WebView 的 Copy/Translate（`nsh.json` 未授权 `selection.*`；拖动手柄可被 DOM 选中） | `1cb18ef` | `test/ios-host-grants.test.mjs`、`test/term-page-select.test.mjs`、iOS 27.2 模拟器 XCUITest 5/5、真机确认 | 2026-11-27 |
| I-008 | `herdr-app` / 宿主 | 观测面板：侧栏里把当前窗格的 agent、它的决定和子 agent 画成一张 git graph，数据全部来自 herdr-core（`records`、`parent`、标签） | `8062dea` | `test/board.test.mjs`、`test/board-layout.test.mjs`、`test/claude-hook.test.mjs`、`herdr-app check`；真窗口里的样子待用户看 | 2026-11-12 |
| I-007 | 安全 / 配对 | 配对确认中途重发 hello，宿主把新密钥加进信任表（SAS 被绕过）（原编号与下面的 I-004 重复，改为 I-007） | `9a91256` | `test/e2e.test.mjs` | 2026-11-09 |
| I-005 | 宿主流 | `Core.release()` 对没注册的通道不发 CLOSE，viewer 留在 herdr-core 里 | `5be9a9c` | `test/core-release.test.mjs`、`probe/release.mjs` | 2026-11-09 |
| I-004 | `ios` | nsh 原生 Herdr iOS App（免费账号，不上架） | `82a83dd` | `nsh test App.test.tsx` + 真机 iPhone | 2026-11-07 |
| I-000 | `herdr-app` | `my-files` 文件树/预览复制与 Markdown 半透明选区修复 | `50bfd18` | `herdr-app check` | 2026-11-05 |
