# dsh-workspace-todo

**Select it, keep it, jump back to it** — a pinned board for the things a long DSH conversation would otherwise lose.

Todos in the right Sidebar where every item remembers the conversation turn it came from, and one click takes you back.

> A personal tool at 0.x · verified on DSH `0.2.2-rc.5` · plain JavaScript, no build step
>
> [中文](README.md)

---

## You may have run into this

- One conversation raises several things at once: some from you, some from DSH, and a few that have to be handled outside DSH.
- By the time you finish one of them, several turns have gone by — and the rest have sunk.
- Scrolling back usually works, but only **if you remember that it happened**. That is the real cost.

If that sounds familiar, this plugin does one thing: it takes the *thing* out of the conversation and keeps it as a **place you can return to**.

## What it solves

Most todo tools fail at the same point: the thought shows up while you are working, not while you are in the tool.

So the goal here is not another checklist. It is recording at the moment it happens:

- select a sentence in the conversation and it becomes a todo — no window switching, no retyping;
- each item carries `(session, turn, event seq)` from the host's `turnOutline` projection;
- jumping scrolls to that turn and highlights it when it is inside the loaded window, and says so plainly when it is not.

## What it does

| Capability | Detail |
|---|---|
| A board in the right Sidebar | One `待办 / Todos` tab with `open / closed / all` views, **newest first** |
| Select anywhere | Your messages, DSH replies, and expanded reasoning — anything selectable in the delivery unit |
| Full context on each item | The selected text, its turn, its conversation, the time it was recorded, plus optional file paths |
| Turn ordinals | Several todos per turn, shown as `turn 3 #1`, `turn 3 #2`; deleting one renumbers the rest |
| Jump back | Works across sessions; an unloaded turn reports itself honestly |
| Attachments by hand | Paste a local file path; clicking opens it in the right-side file preview, or copies the path |
| Always-visible count | A line under the composer and a badge beside the session title, both opening the panel |

## Install

### One command

```powershell
dsh plugin --profile desktop add https://github.com/ljjx163/dsh-workspace-todo.git
```

Refresh the window afterwards — client code only reloads on a page load.

### From Discover

1. **Settings → Plugins → Discover → Add index source**
2. Paste `https://cdn.jsdelivr.net/gh/ljjx163/dsh-workspace-todo@main/index.json`
   (fallback: `https://raw.githubusercontent.com/ljjx163/dsh-workspace-todo/main/index.json`)
3. Search for "Workspace todos" and install.

## Usage

1. Open the right Sidebar (the expand button at the right of the session title); the guide has a `待办` card.
2. Add an item:
   - select a sentence in the conversation; a card appears with its turn, then click **Add as todo**, or
   - scroll to the turn and click **Record this turn**.
3. Each row's secondary line names the **conversation** it belongs to and **when it was recorded**; **Jump to turn** goes back to the source.
4. Close an item to hide it; the closed view brings it back.

## Data and privacy

- Stored in browser `localStorage` under `dsh.workspace-todo-spike.v1` (name predates the rename; kept so existing data survives).
- Grouped by the session's normalized `cwd`, so todos follow the workspace. Conversation titles are resolved live from the session list, not stored.
- The plugin makes **no network requests**: no telemetry, no account, no sync.
- Uninstalling keeps the data; delete that key to clear it.
- Attachments are path strings; file contents are never read or uploaded.

## Known limitations

- **Only turns inside the loaded window can be jumped to.** Older turns need the Chat's internal `loadThrough(seq)`, which is not exposed to plugins; see [UPSTREAM-ISSUE.md](UPSTREAM-ISSUE.md).
- Locating a turn and identifying a selection rely on the host's **internal DOM markers** (`data-chat-turn`, `data-turn-tail`). They are not a public contract, so a DSH upgrade may break them; the failure mode is "cannot jump / cannot tell the turn", never data loss.
- The panel is per session (the right column's layout is per session), with no cross-workspace view yet.
- "Record this turn" uses the viewport centre, so a collapsed turn can resolve to the turn that owns the collapse block.
- A deleted or untitled conversation falls back to `会话 <first six chars of id>`.
- No reminders, export, or cross-device sync.

## Compatibility

| DSH | Status |
|---|---|
| `0.2.2-rc.5` | verified |
| other `0.2.x` | untested, expected to work (`engines.dsh` allows it) |

`engines.dsh` is `>=0.2.2-rc.5 <0.3.0-0` and is checked before installation. No API stability is promised during 0.x.

## Layout

```
client.js          # everything: tab type, panel, jump, attachments
index.js           # host half (empty)
cordis.patch.yml   # inserts the workspace-todo row
locale/            # titles and descriptions for the plugin list and detail page
docs/              # detail-page preview
index.json         # self-hosted plugin index (format 1)
```

The client bundle is a hand-written `window.__ModuleLoader__.load({ id, factory })`; there is no bundler, so a page refresh picks up edits.

## Development note

Built inside DeepSeek Harness together with an AI: the requirements, trade-offs and testing are the author's, the code was generated by the AI and verified by the author. [UPSTREAM-ISSUE.md](UPSTREAM-ISSUE.md) records the two host limitations that shaped the design.

## License

[MIT](LICENSE)
