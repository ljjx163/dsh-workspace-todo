# dsh-workspace-todo-spike

一个验证版插件：在**右侧栏**开一个「待办」标签页，待办带**第几轮对话**，并且能跳回那一轮。

这不是成品，只用来证伪三件事：

1. 第三方 bundle 能不能注册右侧栏 tab 类型 + 面板（而不是只挂左栏图标位）；
2. 在这个位置能不能读到 `turnOutline` 投影，从而拿到稳定的 `turn` / `seq`；
3. 已加载的那一轮能不能靠宿主行标记定位并高亮，没加载的那一轮能不能如实报告失败。

## v2（2026-11-26 下午，按首轮实测反馈改）

首轮实测暴露了两个体验问题，v2 对应改了：

1. **看不到已结案** → 头部改成三视图页签：`未结案 N` / `已结案 N` / `全部 N`，随时切换，不再依赖底部小开关。
2. **只能记最新一轮** → 「记下这一轮」改为取**视线中间那一轮**（`[data-chat-turn]` 行到视口中线的距离最近者），取不到才回退到 `turnOutline` 的最新一轮。
3. **新增划线记待办**：在对话里划一段文字，右侧面板顶部出现一张卡片，显示选中的文字和「第 N 轮」，点「记为待办」即保存。轮次取选区起始节点所属的 `[data-chat-turn]` 行。
4. 每行新增「删除」。

划线功能的实现路径与直觉不同，值得记一笔：官方的 `conversation.chat.text-interaction` 座位只承认挂了 `data-text-interaction-source` 的元素，而全仓只有**用户气泡**（`UserContent.tsx`）和**思考内容**（`ReasoningRow.tsx`）挂了它；助手正文没有。所以选区走的是自己的 `selectionchange` 监听 + `[data-chat-turn]` 祖先定位，而不是官方交互座位。

## v3（同日第二轮）：把「别忘了」放到必经之路

v2 实测通过后加的两处常驻提示。面板仍然只是账本，真正阻止遗忘的是这两处：

- **输入框下方一行**：`还有 N 项待办未结案 · 查看`——用户每发一条消息都会路过（`conversation.input.dock`）。
- **会话标题旁的安静徽标**：`待办 N`——输入框不在视野时也能看到（`conversation.session.header.actions`）。
- 点任意一处都把右栏的「待办」页签叫出来（`ctx.sidebarRight.openTab`）。
- 两处都只在 `N > 0` 时渲染，不占常驻空间。

## v4（同日第三轮）：修「关掉待办页签后，输入框那行变丑」

现象：手动关掉右栏的待办页签后，输入框下方那行变成左对齐、字号变大。

原因：`<style>` 是渲染在**面板组件内部**的，页签一关、面板卸载，样式表跟着消失，剩下两个组件只有 class 名、没有规则，于是退回浏览器默认（16px、左对齐）。

修法：输入框提示与会话标题徽标改为**内联样式**，不再依赖任何样式表，页签开着关着都长一样。

## v5：同一轮可以有多条待办 + 轮次内序号

原来去重条件过粗：`(sessionId, turn, status=open)` 全等就拦，导致同一轮只能留一条未结案。

改为按**内容**去重：`(sessionId, turn, status=open, title)`。于是：

- 同一轮用「记下这一轮」重复点，仍会被拦（标题都是该轮 prompt，内容一样）；
- 同一轮划不同的句子，可以存成多条；
- 序号在**渲染时**按创建时间算，不落库——删掉一条，其余自动重排，历史数据也不需要迁移。

显示规则：一轮只有一条时是 `第 3 轮`；同一轮有多条时变成 `第 3 轮 #1`、`第 3 轮 #2`。序号按 `(sessionId, turn)` 分组，因为轮次号是**会话内**的编号。

## v6：附件改成「手动贴路径」

原本打算自动挂载（读 `workspaceChanges.summary(sessionId, seq)` 的当轮改动文件）。改掉的理由很实在：这个工作区一轮会产出大量经验文件与摘要，自动识别猜不准用户要哪一个，反而变成噪声。

现在的做法：

- 每条待办下面有「＋ 路径」，粘一个本地路径、回车即存；可存多个，逐个可删。
- 存的是**绝对路径**：输入相对路径时按当前会话的 `cwd` 解析后保存，之后挪动会话也不影响。
- 点路径 → 在**右栏的文件预览**里打开，地址是 `dsh-resource://file/absolute/<path>`（`dsh-util-workspace-path/src/file-address.ts:14-20` 的语法，插件里手写构造，因为客户端 bundle 不能 require Harness 包）。
- 预览打不开就自动复制路径到剪贴板，并在面板上提示——不静默失败。
- 不校验文件是否存在（浏览器看不到宿主文件系统），路径错了就是打不开。

## v7：附件改用「会话地址优先」打开

第一版只拼了 `dsh-resource://file/absolute/<path>`，点上去没反应——预览很可能只对**会话作用域**的地址解析路径（`file/session/<id>/<相对路径>`），纯绝对地址不在它的 claim 范围内。

现在按宿主自己的 `fileAddressFor` 规则来：

- 路径在**当前会话目录之内** → `dsh-resource://file/session/<sessionId>/<相对路径>`（和对话里点文件链接用的是同一种地址）；
- 否则 → `dsh-resource://file/absolute/<path>`；
- 两种都被拒 → 复制路径到剪贴板并在面板提示。

失败时控制台会打 `[workspace-todo] … address refused`，把那一行发我就能定位是 claim 拒绝还是路径写错。

**已验证（2026-11-27）**：点 📎 图标、或点它后面的文件名，都能打开右栏文件预览并正常显示。

## 装到第二台电脑

数据不跟随（`localStorage` 是本机的），但插件本体三种搬法：

**A. 直接拷目录（最快，不上 GitHub）**

把 `dsh-workspace-todo-spike/` 整个目录拷过去，在第二台机器上：

```powershell
dsh plugin --profile desktop add "D:\path\to\dsh-workspace-todo-spike"
```

注意这是 **link 安装**：目录位置不能挪，挪了要重装。

**B. GitHub 私有仓库（当前已启用）**

仓库：<https://github.com/ljjx163/dsh-workspace-todo-spike>（私有，仅此插件使用）

本目录**已经是这个仓库的工作副本**，所以日常更新不需要再拷到别处：

```powershell
cd "D:\Obsidian-Vault\DSH构建\插件\dsh-workspace-todo-spike"
git add -A
git commit -m "说明这次改了什么"
git push
```

第二台机器：

```powershell
dsh plugin --profile desktop add https://github.com/ljjx163/dsh-workspace-todo-spike.git
```

- 私有仓库需要那台机器上的 git 凭据（GitHub Desktop / `gh auth login` / 凭据管理器任一）；
- 默认装默认分支；要钉版本就写 `...git#<commit-sha>`；
- 以后更新：推上去之后，在第二台机器重跑同一条 `add` 命令。
- 本包没有构建步骤（纯 JS），所以装的时候不需要 toolchain，也不会弹 `allowBuilds`。

**C. 发 npm（想让别人也能一条命令装时才需要）**

去掉 `package.json` 的 `"private": true`，`npm publish`，然后 `dsh plugin --profile desktop add dsh-workspace-todo-spike`。

**版本提醒**：这个插件用的是 0.2.2-rc.5 上确认过的右栏 tab API 与 `turnOutline` 投影，第二台机器的 DSH 版本尽量对齐；差一个大版本要重新验一遍。

## 怎么用

1. 插件装好后**刷新页面**（客户端模块改动必须重载）。
2. 在任意会话里打开右侧栏（会话标题栏右侧的展开按钮），引导页里会多一张「待办」卡片。
3. 三种记法：「记下这一轮」（视线中心）、在对话里划线后用面板顶部卡片、或滚动到目标轮次再点。
4. 点「跳到该轮」——切会话（如果待办来自别的会话）+ 定位 + 短暂高亮。
5. 点「结案」，或用页签切到「已结案 / 全部」查看。

## 验证结果（2026-11-26，DSH 0.2.2-rc.5 / desktop profile）

用户在运行中的 GUI 上实测，下列五步全部通过：

| 步骤 | 结果 |
|---|---|
| 打开右侧栏，引导页出现「待办」卡片 | ✅ 第三方 bundle 的 tab 类型注册生效 |
| 面板正常渲染（非空白、非崩溃） | ✅ body 座位按 type id 分发正确 |
| 「记下当前轮次」取到 `turnOutline` 的最近一轮 | ✅ 会话座位能读到投影，`turn` / `seq` 可用 |
| 「跳到该轮」滚动定位 + 短暂高亮 | ✅ 已加载窗口内的轮次可定位 |
| 「结案」后默认隐藏，可切换显示 | ✅ |

仍未验证：**未加载的老轮次**跳转（预期失败并提示）、跨会话跳转、深色模式观感。

## 数据

`localStorage` 的 `dsh.workspace-todo-spike.v1`，按会话 `cwd` 归一化后分组。

**这是验证版的临时做法**：正式设计里应落在 Host 的 storage domain 上（一条记录一个 todo，带 `workspacePath` / `sessionId` / `turn` / `seq` / `status` / `attachments`），而不是浏览器本地。

## 已知限制

- 只能跳**已加载窗口**里的轮次；更早的轮次需要 Chat 内部的 `loadThrough(seq)`，插件拿不到。
- 定位与划线都依赖宿主的内部标记（`data-chat-turn` / `data-turn-tail` / `data-turn-process`），不是公开契约，换版本可能失效。
- 面板按会话开（右栏的布局状态本来就是 per-session），尚无「全部工作区」入口。
- 无到期提醒、无附件、无导出；存储仍是浏览器本地（重启不丢，但不跨机）。
- 徽标与输入框提示只统计**当前工作区**（键是会话 `cwd`），不跨工作区汇总。
- 「记下这一轮」按 DOM 行的高低判断视线，分组折叠时可能取到折叠块所属的轮次。
