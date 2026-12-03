/**
 * Spike v2: a workspace todo panel inside the right Sidebar.
 *
 * v2 changes, driven by the first run:
 *   - three views (未结案 / 已结案 / 全部) instead of one hidden toggle;
 *   - capture the turn that is actually in view, not only the latest one;
 *   - capture from a text selection: the turn comes from the chat row that
 *     hosts the selection (`data-chat-turn`), the text becomes the title.
 *
 * Storage is browser localStorage: a spike stand-in for a Host storage domain.
 */
window.__ModuleLoader__.load({
  id: 'dsh-workspace-todo',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useState, useSyncExternalStore } = React

    const PLUGIN_ID = 'dsh-workspace-todo-spike'
    const TAB_KIND = 'workspace-todo'
    const STORAGE_KEY = 'dsh.workspace-todo-spike.v1'
    const REVEAL_TIMEOUT_MS = 5000

    /* ---------------------------------------------------------------- store */

    const listeners = new Set()
    let snapshot = null

    function normalizePath(value) {
      const text = value === undefined || value === null ? '' : String(value)
      return text.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    }

    function load() {
      if (snapshot !== null) return snapshot
      let next = []
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY)
        const parsed = raw === null ? [] : JSON.parse(raw)
        if (Array.isArray(parsed)) next = parsed.filter(item => item !== null && typeof item === 'object')
      } catch (error) {
        next = []
      }
      snapshot = next
      return snapshot
    }

    function commit(next) {
      snapshot = next
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      } catch (error) {
        /* private mode: keep the in-memory copy */
      }
      for (const listener of [...listeners]) {
        try {
          listener()
        } catch (error) {
          /* a broken subscriber must not break the writer */
        }
      }
    }

    function subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }

    function useTodos() {
      return useSyncExternalStore(subscribe, load, load)
    }

    /* -------------------------------------------------------------- helpers */

    const noopSelector = () => undefined
    const noopProjection = () => undefined

    function turnCount(outline) {
      if (!Array.isArray(outline)) return 0
      let count = 0
      for (const entry of outline) {
        if (entry !== null && typeof entry === 'object' && typeof entry.turn === 'number') count += 1
      }
      return count
    }

    function entryOfTurn(outline, turn) {
      if (!Array.isArray(outline) || typeof turn !== 'number') return null
      for (const entry of outline) {
        if (entry !== null && typeof entry === 'object' && entry.turn === turn
          && typeof entry.seq === 'number') return entry
      }
      return null
    }

    function latestTurnEntry(outline) {
      if (!Array.isArray(outline)) return null
      for (let index = outline.length - 1; index >= 0; index -= 1) {
        const entry = outline[index]
        if (entry !== null && typeof entry === 'object'
          && typeof entry.turn === 'number' && typeof entry.seq === 'number') return entry
      }
      return null
    }

    function sleep(ms) {
      return new Promise(resolve => {
        window.setTimeout(resolve, ms)
      })
    }

    function pulse(element) {
      if (typeof element.animate !== 'function') return
      try {
        element.animate(
          [
            { boxShadow: 'inset 0 0 0 2px var(--dsw-alias-brand-primary)' },
            { boxShadow: 'inset 0 0 0 2px rgba(0, 0, 0, 0)' },
          ],
          { duration: 1600, easing: 'ease-out' },
        )
      } catch (error) {
        /* cosmetic only */
      }
    }

    /**
     * Reveal one turn through the host's own row markers.
     *
     * `data-chat-turn` is on every Chat row, so it covers a turn whose tail row
     * has not rendered yet; the tail and process markers are fallbacks.
     * These attributes are host internals, not a published contract.
     */
    async function revealTurn(turn) {
      const selector = '[data-chat-turn="' + turn + '"], [data-turn-tail="' + turn
        + '"], [data-turn-process="' + turn + '"]'
      const deadline = Date.now() + REVEAL_TIMEOUT_MS
      for (;;) {
        const element = document.querySelector(selector)
        if (element !== null) {
          try {
            element.scrollIntoView({ block: 'center', behavior: 'smooth' })
          } catch (error) {
            element.scrollIntoView()
          }
          pulse(element)
          return true
        }
        if (Date.now() > deadline) return false
        await sleep(120)
      }
    }

    function rowTurn(element) {
      if (element === null || typeof element.closest !== 'function') return null
      const row = element.closest('[data-chat-turn]')
      if (row === null) return null
      const value = Number(row.getAttribute('data-chat-turn'))
      return Number.isFinite(value) ? value : null
    }

    /** The turn the reader is looking at: the row nearest the viewport's middle. */
    function turnInView() {
      const rows = document.querySelectorAll('[data-chat-turn]')
      if (rows.length === 0) return null
      const middle = window.innerHeight / 2
      let best = null
      let bestDistance = Number.POSITIVE_INFINITY
      for (const row of rows) {
        const rect = row.getBoundingClientRect()
        if (rect.height <= 0 || rect.bottom < 0 || rect.top > window.innerHeight) continue
        const distance = Math.abs((rect.top + rect.bottom) / 2 - middle)
        if (distance < bestDistance) {
          bestDistance = distance
          best = Number(row.getAttribute('data-chat-turn'))
        }
      }
      return Number.isFinite(best) ? best : null
    }

    /** A non-collapsed selection inside a chat row, with the turn that hosts it. */
    function selectionCandidate() {
      const selection = document.getSelection()
      if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null
      const text = selection.toString().replace(/\s+/g, ' ').trim()
      if (text.length < 2) return null
      const range = selection.getRangeAt(0)
      const container = range.startContainer
      const element = container === null
        ? null
        : (container.nodeType === 1 ? container : container.parentElement)
      if (element === null) return null
      if (element.closest('[data-composer-seat], [contenteditable="true"], input, textarea') !== null) return null
      const turn = rowTurn(element)
      if (turn === null) return null
      return { text: text.slice(0, 600), turn }
    }

    function shortTitle(text, limit) {
      const flat = String(text === undefined || text === null ? '' : text).replace(/\s+/g, ' ').trim()
      return flat.length <= limit ? flat : flat.slice(0, limit - 1) + '…'
    }

    /** `12-01 14:30`, with the year only when it is not the current one. */
    function formatWhen(value) {
      if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return ''
      const at = new Date(value)
      const pad = number => (number < 10 ? '0' + number : String(number))
      const month = pad(at.getMonth() + 1) + '-' + pad(at.getDate())
      const clock = pad(at.getHours()) + ':' + pad(at.getMinutes())
      const year = at.getFullYear() === new Date().getFullYear() ? '' : at.getFullYear() + '-'
      return year + month + ' ' + clock
    }

    /* ------------------------------------------------------------- styling */

    const STYLES = [
      '.dshTodoSpike{display:flex;flex-direction:column;height:100%;min-height:0;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);}',
      '.dshTodoSpike-head{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);}',
      '.dshTodoSpike-headRow{display:flex;align-items:center;gap:8px;}',
      '.dshTodoSpike-title{font-weight:600;}',
      '.dshTodoSpike-count{color:var(--dsw-alias-label-secondary);font-size:12px;}',
      '.dshTodoSpike-add{margin-left:auto;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);border-radius:8px;padding:4px 10px;font-size:12px;cursor:pointer;}',
      '.dshTodoSpike-add:hover{background:var(--dsw-alias-bg-layer-2);}',
      '.dshTodoSpike-add:disabled{opacity:.5;cursor:default;}',
      '.dshTodoSpike-views{display:flex;gap:4px;}',
      '.dshTodoSpike-view{border:none;background:transparent;color:var(--dsw-alias-label-secondary);border-radius:6px;padding:2px 8px;font-size:12px;cursor:pointer;}',
      '.dshTodoSpike-view[data-active]{background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-weight:600;}',
      '.dshTodoSpike-notice{margin:8px 12px 0;padding:6px 8px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:12px;}',
      '.dshTodoSpike-picked{margin:8px 12px 0;padding:8px;border:1px solid var(--dsw-alias-brand-primary);border-radius:10px;background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:6px;}',
      '.dshTodoSpike-pickedText{font-size:12px;color:var(--dsw-alias-label-primary);overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;}',
      '.dshTodoSpike-pickedRow{display:flex;align-items:center;gap:6px;}',
      '.dshTodoSpike-pickedTurn{color:var(--dsw-alias-label-secondary);font-size:11px;}',
      '.dshTodoSpike-list{flex:1;min-height:0;overflow:auto;padding:8px;display:flex;flex-direction:column;gap:6px;}',
      '.dshTodoSpike-empty{padding:16px 12px;color:var(--dsw-alias-label-secondary);font-size:12px;}',
      '.dshTodoSpike-row{display:flex;gap:8px;padding:8px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);}',
      '.dshTodoSpike-row[data-done]{opacity:.6;}',
      '.dshTodoSpike-turn{flex:none;align-self:flex-start;padding:1px 6px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:11px;white-space:nowrap;}',
      '.dshTodoSpike-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px;}',
      '.dshTodoSpike-text{overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;}',
      '.dshTodoSpike-meta{color:var(--dsw-alias-label-secondary);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.dshTodoSpike-actions{flex:none;display:flex;flex-direction:column;gap:4px;align-items:stretch;}',
      '.dshTodoSpike-btn{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);border-radius:6px;padding:2px 8px;font-size:11px;cursor:pointer;white-space:nowrap;}',
      '.dshTodoSpike-btn:hover{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);}',
      '.dshTodoSpike-btn:disabled{opacity:.45;cursor:default;}',
      '.dshTodoSpike-btn[data-primary]{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);}',
      '.dshTodoSpike-foot{display:flex;align-items:center;gap:8px;padding:8px 12px;border-top:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary);font-size:11px;}',
      '.dshTodoSpike-attachBox{display:flex;flex-direction:column;gap:2px;margin-top:2px;}',
      '.dshTodoSpike-attachRow{display:flex;align-items:center;gap:4px;min-width:0;}',
      '.dshTodoSpike-attachPath{border:none;background:none;padding:0;margin:0;font-size:11px;color:var(--dsw-alias-brand-primary);cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;}',
      '.dshTodoSpike-attachX{border:none;background:none;padding:0 2px;margin:0;font-size:11px;color:var(--dsw-alias-label-secondary);cursor:pointer;}',
      '.dshTodoSpike-attachAdd{align-self:flex-start;border:none;background:none;padding:0;margin-top:2px;font-size:11px;color:var(--dsw-alias-label-secondary);cursor:pointer;}',
      '.dshTodoSpike-input{flex:1;min-width:0;font-size:11px;padding:2px 6px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);}',
    ].join('')

    /* ------------------------------------------------------------ behaviour */

    function useWorkspaceTodos(props) {
      const sessionId = props.sessionId
      const useProjection = typeof props.useProjection === 'function' ? props.useProjection : noopProjection
      const useSessions = typeof props.useSessions === 'function' ? props.useSessions : noopSelector
      const list = useSessions(state => (state === undefined || state === null ? undefined : state.byId))
      const row = list === undefined || list[sessionId] === undefined ? undefined : list[sessionId]
      const cwd = row === undefined ? undefined : row.cwd
      const outline = useProjection('turnOutline')
      const todos = useTodos()
      const workspace = normalizePath(cwd)
      const mine = useMemo(
        () => todos.filter(item => normalizePath(item.cwd) === workspace),
        [todos, workspace],
      )
      return { sessionId, cwd, list, outline, todos, mine, workspace }
    }

    function TodoTitle(props) {
      const state = useWorkspaceTodos(props)
      const open = state.mine.filter(item => item.status === 'open').length
      return h('span', null, open > 0 ? '待办 · ' + open : '待办')
    }

    function useOpenCount(props) {
      const state = useWorkspaceTodos(props)
      return state.mine.filter(item => item.status === 'open').length
    }

    /**
     * The line under the composer.
     *
     * This is the anti-forgetting surface, not the panel: the user passes it on
     * every message, so an open item cannot go quiet for a week unnoticed.
     *
     * Styling is inline on purpose: this seat outlives the todo tab, and a
     * stylesheet rendered inside the tab body disappears when that tab closes.
     */
    function TodoDock(props) {
      const count = useOpenCount(props)
      const openTodos = props.openTodos
      if (count === 0) return null
      return h('div', {
        style: {
          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          padding: '2px 0', fontSize: 12, lineHeight: 1.5,
          color: 'var(--dsw-alias-label-secondary)',
        },
      },
      h('span', null, '还有 ' + count + ' 项待办未结案'),
      typeof openTodos === 'function'
        ? h('button', {
          type: 'button',
          style: {
            border: 'none', background: 'none', padding: 0, margin: 0, fontSize: 12,
            color: 'var(--dsw-alias-brand-primary)', cursor: 'pointer',
          },
          onClick: () => openTodos(),
        }, '查看')
        : null,
      )
    }

    /**
     * A quiet count beside the Session title, for when the composer is out of sight.
     * Inline styling for the same reason as the dock: it must not depend on the tab.
     */
    function TodoBadge(props) {
      const count = useOpenCount(props)
      const openTodos = props.openTodos
      if (count === 0) return null
      return h('button', {
        type: 'button',
        title: '本工作区还有 ' + count + ' 项待办未结案',
        style: {
          border: '1px solid var(--dsw-alias-border-l2)',
          background: 'var(--dsw-alias-bg-layer-1)',
          color: 'var(--dsw-alias-label-secondary)',
          borderRadius: 999, padding: '2px 10px', fontSize: 12,
          cursor: 'pointer', whiteSpace: 'nowrap', lineHeight: 1.5,
        },
        onClick: () => {
          if (typeof openTodos === 'function') openTodos()
        },
      }, '待办 ' + count)
    }

    function TodoPanel(props) {
      const state = useWorkspaceTodos(props)
      const openSession = props.openSession
      const openPath = props.openPath
      const [view, setView] = useState('open')
      const [notice, setNotice] = useState(null)
      const [busyId, setBusyId] = useState(null)
      const [picked, setPicked] = useState(null)
      const [attachFor, setAttachFor] = useState(null)
      const [attachDraft, setAttachDraft] = useState('')

      const open = state.mine.filter(item => item.status === 'open')
      const done = state.mine.filter(item => item.status !== 'open')
      const turns = turnCount(state.outline)
      const latest = latestTurnEntry(state.outline)

      // Keep a selection alive across the click on this panel: a select-then-click
      // clears the browser selection, so the candidate is cached, not re-read.
      useEffect(() => {
        let frame = null
        const update = () => {
          if (frame !== null) return
          frame = window.requestAnimationFrame(() => {
            frame = null
            const candidate = selectionCandidate()
            if (candidate !== null) setPicked(candidate)
          })
        }
        document.addEventListener('selectionchange', update)
        return () => {
          document.removeEventListener('selectionchange', update)
          if (frame !== null) window.cancelAnimationFrame(frame)
        }
      }, [])

      const addTurn = useCallback((entry, title, quote) => {
        if (entry === null) {
          setNotice('还读不到轮次信息：turnOutline 尚未就绪')
          return
        }
        if (state.workspace === '') {
          setNotice('读不到当前会话的工作区路径')
          return
        }
        const list = load()
        const duplicate = list.some(item => item.sessionId === state.sessionId
          && item.turn === entry.turn && item.status === 'open' && item.title === title)
        if (duplicate) {
          setNotice('这一轮已经有一条相同内容的待办了')
          return
        }
        const sameTurn = list.filter(item => item.sessionId === state.sessionId
          && item.turn === entry.turn).length
        commit(list.concat({
          id: String(Date.now()) + '-' + Math.random().toString(36).slice(2, 8),
          cwd: state.workspace,
          cwdLabel: state.cwd,
          sessionId: state.sessionId,
          turn: entry.turn,
          seq: entry.seq,
          title,
          quote: quote === undefined ? '' : quote,
          status: 'open',
          createdAt: Date.now(),
        }))
        setNotice('已记下第 ' + entry.turn + ' 轮 · 本轮第 ' + (sameTurn + 1) + ' 条')
        setView('open')
      }, [state.sessionId, state.workspace, state.cwd])

      const addVisible = useCallback(() => {
        const inView = turnInView()
        const entry = inView === null ? latest : (entryOfTurn(state.outline, inView) ?? latest)
        if (entry === null) {
          setNotice('还读不到轮次信息：turnOutline 尚未就绪')
          return
        }
        const prompt = typeof entry.prompt === 'string' ? entry.prompt.trim() : ''
        addTurn(entry, prompt !== '' ? prompt : '第 ' + entry.turn + ' 轮', '')
      }, [state.outline, latest, addTurn])

      const addPicked = useCallback(() => {
        if (picked === null) return
        const entry = entryOfTurn(state.outline, picked.turn)
        if (entry === null) {
          setNotice('第 ' + picked.turn + ' 轮不在轮次索引里，先记下最近的轮次再改')
          return
        }
        addTurn(entry, shortTitle(picked.text, 60), picked.text)
        setPicked(null)
        try {
          document.getSelection()?.removeAllRanges()
        } catch (error) {
          /* selection API is best effort */
        }
      }, [picked, state.outline, addTurn])

      const jump = useCallback(async item => {
        setBusyId(item.id)
        setNotice(null)
        try {
          if (item.sessionId !== state.sessionId && typeof openSession === 'function') {
            openSession(item.sessionId)
            await sleep(250)
          }
          const reached = await revealTurn(item.turn)
          if (!reached) {
            setNotice('第 ' + item.turn + ' 轮在更早的历史里，当前窗口还没加载到它')
          }
        } catch (error) {
          setNotice('跳转失败：' + (error && error.message ? error.message : String(error)))
        } finally {
          setBusyId(null)
        }
      }, [state.sessionId, openSession])

      const setStatus = useCallback((item, status) => {
        commit(load().map(row => (row.id === item.id
          ? { ...row, status, closedAt: status === 'open' ? undefined : Date.now() }
          : row)))
      }, [])

      const removeItem = useCallback(item => {
        commit(load().filter(row => row.id !== item.id))
      }, [])

      /* --------------------------------------------------------- attachments */

      const attachmentsOf = item => (Array.isArray(item.attachments) ? item.attachments : [])

      /** Relative paths are stored resolved against the Session's directory, so a saved path stays valid. */
      const resolvePath = value => {
        const raw = String(value === undefined || value === null ? '' : value).trim()
        if (raw === '') return ''
        if (/^[A-Za-z]:[\\/]/.test(raw) || raw.startsWith('/') || raw.startsWith('\\\\')) return raw
        if (state.cwd === undefined || state.cwd === null) return raw
        return String(state.cwd).replace(/[\\/]+$/, '') + '/' + raw.replace(/^[\\/]+/, '')
      }

      const addPath = useCallback(item => {
        const path = resolvePath(attachDraft)
        if (path === '') return
        commit(load().map(row => (row.id === item.id
          ? {
            ...row,
            attachments: (Array.isArray(row.attachments) ? row.attachments : []).concat({ path }),
          }
          : row)))
        setAttachDraft('')
        setAttachFor(null)
      }, [attachDraft, state.cwd])

      const removePath = useCallback((item, index) => {
        commit(load().map(row => (row.id === item.id
          ? {
            ...row,
            attachments: (Array.isArray(row.attachments) ? row.attachments : [])
              .filter((entry, at) => at !== index),
          }
          : row)))
      }, [])

      /** Open the path in the right column's file preview; fall back to copying it. */
      const openAttachment = useCallback(path => {
        let result = 'failed'
        if (typeof openPath === 'function') {
          try {
            result = openPath(path, state.cwd)
          } catch (error) {
            console.warn('[workspace-todo] openPath threw', error)
            result = 'failed'
          }
        }
        if (result === 'session') return
        if (result === 'absolute') {
          setNotice('已用绝对路径打开（该文件不在这个会话的目录下）')
          return
        }
        try {
          void navigator.clipboard.writeText(path)
          setNotice('预览打不开，路径已复制：' + path)
        } catch (error) {
          setNotice('预览打不开：' + path)
        }
      }, [openPath, state.cwd])

      const shortPath = value => {
        const parts = String(value).replace(/\\/g, '/').split('/').filter(part => part !== '')
        return parts.length <= 2 ? parts.join('/') : parts.slice(-2).join('/')
      }

      const attachmentBlock = item => {
        const paths = attachmentsOf(item)
        const editing = attachFor === item.id
        const rows = paths.map((entry, index) => h('div', { key: 'a' + index, className: 'dshTodoSpike-attachRow' },
          h('button', {
            type: 'button',
            className: 'dshTodoSpike-attachPath',
            title: entry.path,
            onClick: () => openAttachment(entry.path),
          }, '📎 ' + shortPath(entry.path)),
          h('button', {
            type: 'button',
            className: 'dshTodoSpike-attachX',
            title: '移除这个路径',
            onClick: () => removePath(item, index),
          }, '×'),
        ))
        const editor = editing
          ? h('div', { className: 'dshTodoSpike-attachRow' },
            h('input', {
              className: 'dshTodoSpike-input',
              value: attachDraft,
              autoFocus: true,
              placeholder: '粘贴本地路径，回车加入',
              onChange: event => setAttachDraft(event.target.value),
              onKeyDown: event => {
                if (event.key === 'Enter') addPath(item)
                if (event.key === 'Escape') { setAttachFor(null); setAttachDraft('') }
              },
            }),
            h('button', {
              type: 'button', className: 'dshTodoSpike-btn',
              onClick: () => addPath(item),
            }, '加入'),
          )
          : h('button', {
            type: 'button',
            className: 'dshTodoSpike-attachAdd',
            onClick: () => { setAttachFor(item.id); setAttachDraft('') },
          }, paths.length === 0 ? '＋ 路径' : '＋')
        if (paths.length === 0 && !editing) return editor
        return h('div', { className: 'dshTodoSpike-attachBox' }, rows.concat([editor]))
      }


      // Per-turn ordinal, computed at render rather than stored: deleting one
      // renumbers the rest instead of leaving a hole, and no migration is
      // needed for todos recorded before numbering existed.
      const ordinals = useMemo(() => {
        const groups = new Map()
        const sorted = [...state.mine].sort((left, right) => (left.createdAt || 0) - (right.createdAt || 0))
        for (const item of sorted) {
          const key = String(item.sessionId) + ':' + String(item.turn)
          const bucket = groups.get(key)
          if (bucket === undefined) groups.set(key, [item])
          else bucket.push(item)
        }
        const table = new Map()
        for (const bucket of groups.values()) {
          bucket.forEach((item, index) => table.set(item.id, { ordinal: index + 1, total: bucket.length }))
        }
        return table
      }, [state.mine])

      const turnLabel = item => {
        const ord = ordinals.get(item.id)
        const base = '第 ' + item.turn + ' 轮'
        return ord !== undefined && ord.total > 1 ? base + ' #' + ord.ordinal : base
      }

      /** Which conversation the item came from: its durable title, else a short id. */
      const sessionLabel = item => {
        const row = state.list === undefined ? undefined : state.list[item.sessionId]
        const title = row === undefined || row === null ? undefined : row.title
        if (typeof title === 'string' && title !== '') return title
        return '会话 ' + String(item.sessionId).slice(0, 6)
      }

      // Newest first. The stored array is creation order, which is why an
      // explicit sort is needed rather than relying on insertion order.
      const byNewest = (left, right) => (right.createdAt || 0) - (left.createdAt || 0)
      const visible = (view === 'open' ? open : (view === 'done' ? done : open.concat(done)))
        .slice()
        .sort(byNewest)

      const header = h('div', { className: 'dshTodoSpike-head' },
        h('div', { className: 'dshTodoSpike-headRow' },
          h('span', { className: 'dshTodoSpike-title' }, '待办'),
          h('span', { className: 'dshTodoSpike-count' }, open.length + ' 项未结案'),
          h('button', {
            type: 'button',
            className: 'dshTodoSpike-add',
            onClick: addVisible,
            title: '记下视线中间这一轮（对不上时取最近一轮）',
          }, '记下这一轮'),
        ),
        h('div', { className: 'dshTodoSpike-views' },
          h('button', {
            type: 'button', className: 'dshTodoSpike-view',
            'data-active': view === 'open' ? '' : undefined,
            onClick: () => setView('open'),
          }, '未结案 ' + open.length),
          h('button', {
            type: 'button', className: 'dshTodoSpike-view',
            'data-active': view === 'done' ? '' : undefined,
            onClick: () => setView('done'),
          }, '已结案 ' + done.length),
          h('button', {
            type: 'button', className: 'dshTodoSpike-view',
            'data-active': view === 'all' ? '' : undefined,
            onClick: () => setView('all'),
          }, '全部 ' + state.mine.length),
        ),
      )

      const pickedCard = picked === null ? null : h('div', { className: 'dshTodoSpike-picked' },
        h('span', { className: 'dshTodoSpike-pickedText' }, picked.text),
        h('div', { className: 'dshTodoSpike-pickedRow' },
          h('span', { className: 'dshTodoSpike-pickedTurn' }, '第 ' + picked.turn + ' 轮'),
          h('button', {
            type: 'button', className: 'dshTodoSpike-btn', 'data-primary': '',
            onClick: addPicked,
          }, '记为待办'),
          h('button', {
            type: 'button', className: 'dshTodoSpike-btn',
            onClick: () => setPicked(null),
          }, '清除'),
        ),
      )

      const rows = visible.map(item => h('div', {
        key: item.id,
        className: 'dshTodoSpike-row',
        'data-done': item.status === 'open' ? undefined : '',
      },
      h('span', { className: 'dshTodoSpike-turn' }, turnLabel(item)),
      h('div', { className: 'dshTodoSpike-body' },
        h('span', { className: 'dshTodoSpike-text' }, item.title),
        h('span', {
          className: 'dshTodoSpike-meta',
          title: sessionLabel(item) + (formatWhen(item.createdAt) === '' ? '' : ' · ' + formatWhen(item.createdAt)),
        }, [sessionLabel(item), formatWhen(item.createdAt)].filter(part => part !== '').join(' · ')),
        attachmentBlock(item),
      ),
      h('div', { className: 'dshTodoSpike-actions' },
        h('button', {
          type: 'button',
          className: 'dshTodoSpike-btn',
          onClick: () => { void jump(item) },
          disabled: busyId !== null,
          title: '回到第 ' + item.turn + ' 轮',
        }, busyId === item.id ? '定位中…' : '跳到该轮'),
        h('button', {
          type: 'button',
          className: 'dshTodoSpike-btn',
          onClick: () => setStatus(item, item.status === 'open' ? 'done' : 'open'),
        }, item.status === 'open' ? '结案' : '重开'),
        h('button', {
          type: 'button',
          className: 'dshTodoSpike-btn',
          onClick: () => removeItem(item),
          title: '从列表删除这条（不可恢复）',
        }, '删除'),
      )))

      const emptyText = view === 'open'
        ? '没有未结案的待办。点右上角「记下这一轮」，或在对话里划一段文字。'
        : (view === 'done' ? '还没有已结案的待办。' : '这个工作区还没有任何待办。')

      const body = visible.length === 0
        ? h('div', { className: 'dshTodoSpike-empty' }, emptyText)
        : h('div', { className: 'dshTodoSpike-list' }, rows)

      const footer = h('div', { className: 'dshTodoSpike-foot' },
        h('span', null, '本工作区 · ' + turns + ' 轮已读到'),
      )

      return h('div', { className: 'dshTodoSpike' },
        h('style', null, STYLES),
        header,
        pickedCard,
        notice === null ? null : h('div', { className: 'dshTodoSpike-notice' }, notice),
        body,
        footer,
      )
    }

    /* ------------------------------------------------------------- install */

    return {
      inject: ['slots', 'sidebarRightTabs', 'sidebarRight', 'uiWorkspace'],
      apply(ctx) {
        /** Bring the todo tab up in the right column, wherever the click came from. */
        const openPanel = () => {
          try {
            ctx.sidebarRight.openTab(TAB_KIND)
          } catch (error) {
            /* the column may be unavailable while the frame is settling */
          }
        }

        /**
         * `dsh-resource://file/…` address grammar, mirrored from
         * dsh-util-workspace-path/src/file-address.ts:41-81 — a client bundle may
         * not require a Harness Client package, so the two builders live here.
         *
         * A file inside the Session directory is addressed through the Session
         * (`file/session/<id>/<relative>`), which is the form the chat's own file
         * links use and the only one the preview can resolve against a workspace.
         * Anything else falls back to `file/absolute/<path>`.
         */
        const encodeSegment = value => encodeURIComponent(value).replace(/%3A/gi, ':')
        const encodePath = value => value.split('/').map(encodeSegment).join('/')
        const sessionAddress = (sessionId, relative) => 'dsh-resource://file/session/'
          + encodeSegment(sessionId) + '/'
          + encodePath(relative.replace(/\\/g, '/').replace(/^(?:\.\/)+/, ''))
        const absoluteAddress = value => {
          const normalized = value.replace(/\\/g, '/')
          const unc = normalized.startsWith('//')
          return 'dsh-resource://file/absolute/' + (unc ? '/' : '')
            + encodePath(normalized.replace(/^\/+/, ''))
        }
        const addressFor = (sessionId, cwd, value) => {
          const target = String(value).replace(/\\/g, '/')
          const root = cwd === undefined || cwd === null
            ? ''
            : String(cwd).replace(/\\/g, '/').replace(/\/+$/, '')
          if (root !== '' && target.toLowerCase().startsWith(root.toLowerCase() + '/')) {
            return sessionAddress(sessionId, target.slice(root.length + 1))
          }
          return absoluteAddress(target)
        }

        /** @returns 'session' | 'absolute' | 'failed' — which form the preview accepted. */
        const openFilePreview = (sessionId, cwd, value) => {
          const inWorkspace = addressFor(sessionId, cwd, value)
          try {
            ctx.sidebarRight.openResource(inWorkspace)
            return inWorkspace.startsWith('dsh-resource://file/session/') ? 'session' : 'absolute'
          } catch (error) {
            console.warn('[workspace-todo] session address refused', inWorkspace, error)
          }
          try {
            ctx.sidebarRight.openResource(absoluteAddress(String(value)))
            return 'absolute'
          } catch (error) {
            console.warn('[workspace-todo] absolute address refused', value, error)
            return 'failed'
          }
        }

        ctx.effect(() => ctx.sidebarRightTabs.register({
          id: PLUGIN_ID,
          kind: TAB_KIND,
          keepMounted: true,
          title: () => '待办',
          guide: [{
            id: 'todos',
            order: 40,
            title: () => '待办',
            description: () => '本工作区待确认的事项，带轮次',
          }],
        }), 'workspace-todo-spike.tab-type')

        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab',
          key: PLUGIN_ID,
          inject: sessionId => ({
            openSession: id => ctx.uiWorkspace.openSession(id),
            openPath: (value, cwd) => openFilePreview(sessionId, cwd, value),
          }),
        }, TodoPanel)), 'workspace-todo-spike.body')

        ctx.effect(() => ctx.slots.inject('sidebar.right.pane.tab.title', () => ctx.slots.register({
          name: 'sidebar.right.pane.tab.title',
          key: PLUGIN_ID,
        }, TodoTitle)), 'workspace-todo-spike.title')

        ctx.effect(() => ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'workspace-todo-dock',
          order: 30,
          inject: () => ({ openTodos: openPanel }),
        }, TodoDock)), 'workspace-todo-spike.dock')

        ctx.effect(() => ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'workspace-todo-badge',
          order: 30,
          inject: () => ({ openTodos: openPanel }),
        }, TodoBadge)), 'workspace-todo-spike.badge')
      },
    }
  },
})
