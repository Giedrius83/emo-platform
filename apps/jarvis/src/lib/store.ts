import { dropPhotos } from './media.ts'
import type { ListName, LogEntry, Message, State, Timer } from './types.ts'

// Personal data lives in this browser and, once connected, on the user's PC. A cloud server only sees
// what one request needs.

export const LIMITS = { memories: 200, tasks: 200, timers: 50 }
const LOG_KEPT = 200

export const emptyState = (): State => ({
  memories: [],
  tasks: [],
  timers: [],
  settings: { route: 'auto', localModel: '', cloudModel: '', language: '', speak: 'voice', alwaysListen: false },
  controls: { filesAccess: true, offline: false, fallback: true },
  log: [],
})

const STATE_KEY = 'jarvis.hud.state'
const CHAT_KEY = 'jarvis.hud.chat'
type Read = Pick<Storage, 'getItem'>
type Write = Pick<Storage, 'setItem'>

export function loadState(storage: Read): State {
  const base = emptyState()
  try {
    const saved = JSON.parse(storage.getItem(STATE_KEY) ?? '{}')
    return {
      ...base,
      ...saved,
      settings: { ...base.settings, ...saved.settings },
      controls: { ...base.controls, ...saved.controls },
      // A reply that was cut off by a reload will not finish any more.
      log: (saved.log ?? []).map((e: LogEntry) => (e.status === 'running' ? { ...e, status: 'stopped' } : e)),
    }
  } catch {
    return base
  }
}

export function loadChat(storage: Read): Message[] {
  try {
    const saved = JSON.parse(storage.getItem(CHAT_KEY) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

const save = (storage: Write, key: string, value: unknown) => {
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    // Private browsing or a full disk: carry on without saving.
  }
}
export const saveState = (storage: Write, state: State) => save(storage, STATE_KEY, state)
// Photos would soon fill the browser's few megabytes, so only their notes are kept.
export const saveChat = (storage: Write, messages: Message[]) => save(storage, CHAT_KEY, dropPhotos(messages.slice(-60), 0))

export const newId = () => Math.random().toString(36).slice(2, 8)

const add = (state: State, list: ListName, item: { id: string }): State => {
  if (state[list].length >= LIMITS[list]) throw new Error(`The ${list} list is full.`)
  return { ...state, [list]: [...state[list], item] }
}

function mustFind<L extends ListName>(state: State, list: L, id: string): State[L][number] {
  const item = (state[list] as State[L][number][]).find((x) => x.id === id)
  if (!item) throw new Error(`Nothing in ${list} has the id "${id}".`)
  return item
}

export const without = (state: State, list: ListName, id: string): State => ({
  ...state,
  [list]: (state[list] as { id: string }[]).filter((x) => x.id !== id),
})

export const setTaskDone = (state: State, id: string, done: boolean): State => ({
  ...state,
  tasks: state.tasks.map((t) => (t.id === id ? { ...t, done } : t)),
})

export const addLog = (state: State, entry: LogEntry): State => ({ ...state, log: [...state.log, entry].slice(-LOG_KEPT) })
export const updateLog = (state: State, id: string, patch: Partial<LogEntry>): State => ({
  ...state,
  log: state.log.map((e) => (e.id === id ? { ...e, ...patch } : e)),
})

type ClientTool = (state: State, input: any, now: number) => { state: State; output: Record<string, unknown> }

/** Tools the model calls but the browser runs. Each returns the next state and the tool's result. */
export const clientTools: Record<string, ClientTool> = {
  remember(state, { text }) {
    const same = state.memories.find((m) => m.text.toLowerCase() === text.toLowerCase())
    if (same) return { state, output: { saved: true, id: same.id } }
    const item = { id: newId(), text }
    return { state: add(state, 'memories', item), output: { saved: true, id: item.id } }
  },
  forget(state, { id }) {
    const item = mustFind(state, 'memories', id)
    return { state: without(state, 'memories', id), output: { forgotten: item.text } }
  },
  add_task(state, { text, due }) {
    const item = { id: newId(), text, due: due ?? null, done: false }
    return { state: add(state, 'tasks', item), output: { added: true, id: item.id } }
  },
  complete_task(state, { id }) {
    const item = mustFind(state, 'tasks', id)
    return { state: setTaskDone(state, id, true), output: { completed: item.text } }
  },
  set_timer(state, { seconds, label }, now) {
    const item = { id: newId(), label, endsAt: now + seconds * 1000 }
    return { state: add(state, 'timers', item), output: { started: true, id: item.id, seconds } }
  },
  cancel_timer(state, { id }) {
    const item = mustFind(state, 'timers', id)
    return { state: without(state, 'timers', id), output: { cancelled: item.label } }
  },
}

/** Split off timers that have finished. Works after a reload too, since timers store an end time. */
export function takeFinished(state: State, now: number): { state: State; finished: Timer[] } {
  const finished = state.timers.filter((t) => t.endsAt <= now)
  if (!finished.length) return { state, finished }
  return { state: { ...state, timers: state.timers.filter((t) => t.endsAt > now) }, finished }
}

export function formatLeft(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}
