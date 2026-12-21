import { dropPhotos } from './media.js'

// Everything personal lives here, in this browser, and on the user's PC once it is
// connected. The cloud server only sees it for the length of one request.

export const LIMITS = { memories: 200, tasks: 200, timers: 50 }

export const DEFAULT_SETTINGS = { model: '', language: '', speak: 'voice', theme: 'auto', alwaysListen: false }

export const emptyState = () => ({ memories: [], tasks: [], timers: [], settings: { ...DEFAULT_SETTINGS } })

const STATE_KEY = 'jarvis.state'
const CHAT_KEY = 'jarvis.chat'

export function loadState(storage) {
  try {
    const saved = JSON.parse(storage.getItem(STATE_KEY)) ?? {}
    const base = emptyState()
    return { ...base, ...saved, settings: { ...base.settings, ...saved.settings } }
  } catch {
    return emptyState()
  }
}

export function loadChat(storage) {
  try {
    const saved = JSON.parse(storage.getItem(CHAT_KEY))
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

const save = (storage, key, value) => {
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {
    // Private browsing or a full disk: carry on without saving.
  }
}
export const saveState = (storage, state) => save(storage, STATE_KEY, state)
// Photos would soon fill the browser's few megabytes, so only their notes are kept.
export const saveChat = (storage, messages) => save(storage, CHAT_KEY, dropPhotos(messages.slice(-60), 0))

const newId = () => Math.random().toString(36).slice(2, 8)

const add = (state, list, item) => {
  if (state[list].length >= LIMITS[list]) throw new Error(`The ${list} list is full.`)
  return { ...state, [list]: [...state[list], item] }
}

const mustFind = (state, list, id) => {
  const item = state[list].find((x) => x.id === id)
  if (!item) throw new Error(`Nothing in ${list} has the id "${id}".`)
  return item
}

export const without = (state, list, id) => ({ ...state, [list]: state[list].filter((x) => x.id !== id) })

export const setTaskDone = (state, id, done) => ({
  ...state,
  tasks: state.tasks.map((t) => (t.id === id ? { ...t, done } : t)),
})

/** Tools the model calls but the browser runs. Returns the next state and the tool's result. */
export const clientTools = {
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
export function takeFinished(state, now) {
  const finished = state.timers.filter((t) => t.endsAt <= now)
  if (!finished.length) return { state, finished }
  return { state: { ...state, timers: state.timers.filter((t) => t.endsAt > now) }, finished }
}

export function formatLeft(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const [h, m, sec] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
  const pad = (n) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}
