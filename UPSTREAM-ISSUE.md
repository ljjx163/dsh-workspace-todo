# 上游 issue 草稿（可直接贴到 GitHub）

两份，互相独立，可以分别提。

---

## 草稿 1：给插件一个「跳到第 N 轮」的公开能力

**标题**：`[Feature] Expose turn navigation to plugins (reveal a turn by number after paging history in)`

**正文**：

### 背景

我写了一个右侧栏插件，把「对话里的待办」连同**来源轮次**一起存下来，点一下跳回那一轮。轮次本身没有障碍——`turnOutline` 投影给了 `turn` 和 `seq`，会话作用域的插件座位能直接读到。

障碍在「跳过去」这一步。

### 现状

- `ChatViewInjected` 里有跳转加载器：`loadThrough: (seq: SessionSeq) => Promise<void>`，注释写的是 "Jump loader: page history back through seq; resolves when the window covers it"
  （`packages/client/ui-chat/src/client/contract/slots.ts:354`）。
- 内部还有 `navigateToTurn`（`packages/client/ui-chat/src/client/chat/use-chat-navigation.ts:92`，由 `use-chat-scroll.ts:201` 暴露给 `ChatView`）。
- 但这两者都只通过 `conversation.view` 座位的 injected props 给到 ChatView 自己：`conversation.chat.node` 的注入面只有 `turnData / disclosure / groupAction`（`slots.ts:215-221`），`conversation.chat.flow` 只有 `keyedHooks`。
- transcript 只反映**已加载窗口**（`packages/client/ui-chat/README.md:224`：「transcript 只反映已加载的 Session 窗口……轮次导航比窗口更宽」）。

结果：插件拿不到翻页能力，只能对**已加载窗口内**的轮次做定位；更早的轮次除了报「未加载」之外无路可走。

### 我们现在怎么凑合

用宿主行标记做 DOM 定位：`[data-chat-turn="N"]`（每行都有）、`data-turn-tail`、`data-turn-process`。能跑，但这是内部标记、非公开契约，且**无法让未加载的轮次出现**。

### 建议

在 session 作用域开放一个最小只读能力，二选一：

1. `ctx.conversation.reveal(sessionId, { turn })` / `reveal(sessionId, { seq })` —— 内部直接复用 `navigateToTurn` + `loadThrough`，不需要新逻辑；返回 `{ reached: boolean }`。
2. 或者在右栏 tab 的 `openTab(kind, { params: { turn } })` 里支持一个 `turn` 定位参数，由 `sidebar.chat.conversation` 座位消费。

语义建议：目标轮未加载时先按 `seq` 分页、加载完再定位；不要静默失败。

### 影响面

纯只读、无新 Session 事件、无模型侧影响（"Model Experience: None"）。对现有座位是新增，不改行为。

---

## 草稿 2：文本交互请求缺少来源定位

**标题**：`[Feature] TextInteractionRequest should carry the source node/turn, not only text`

**正文**：

### 背景

想做一个「划一句话 → 记为待办，并挂在它所在的那一轮」的插件。官方的 `conversation.chat.text-interaction` 座位看起来正是为这种手势准备的，但请求对象里没有任何来源定位。

### 现状

`TextInteractionRequest`（`packages/client/ui-conversation/src/client/contract/text-interaction.ts:17-21`）只有：

- `trigger`、`hasSelection`、`readText()`、`preventDefault()`、`sessionId`、`open()`

契约注释本身也写明了：「Synchronous browser gesture; reading text does not imply source-data offsets.」（同文件 `:7`）

也就是说：插件知道「用户划了一段字、内容是什么」，但不知道这段字来自哪条消息、哪一轮、哪个节点。

### 另一个相关事实

`data-text-interaction-source` 只挂在两处：用户消息气泡（`ui-chat/src/client/chat/UserContent.tsx:47`）和思考内容（`ReasoningRow.tsx:79`）。**助手正文没有挂**，所以助手回复里的划线根本不会进入这个座位——而「需要人类确认的事项」恰恰大多出现在助手回复里。

### 建议

1. 给 `TextInteractionRequest`（以及 `TextInteractionSurface`）增加一个来源描述，例如：
   ```ts
   readonly anchor: { nodeKey: string; turn: number; seq: SessionSeq } | null
   ```
   实现上宿主已知 `data-chat-turn` / `data-chat-node-key`，取最近祖先即可，成本很低。
2. 一并考虑让助手正文也成为 text-interaction source（或明确文档说明「只支持用户消息与思考」），否则这个座位对「引用助手结论」类插件不可用。

### 影响面

新增字段，不改变现有消费者（`quote`）的行为；无模型侧影响。

---

## 附：这次自测的环境

- DSH `0.2.2-rc.5`，desktop profile
- 右栏 tab 类型注册、`turnOutline` 读取、已加载轮次定位、结案/视图切换：均实测通过
