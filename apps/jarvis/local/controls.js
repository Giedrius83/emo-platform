import { readJson, writeJson } from './config.js'

const DEFAULTS = { filesAccess: true, offline: false, fallback: true, marks: {} }

/** The switches on the dashboard. They live on the PC, so every device shows and obeys the same ones. */
export async function loadControls() {
  const state = { ...DEFAULTS, ...(await readJson('controls.json', {})) }
  const save = () => writeJson('controls.json', state)
  return {
    state,
    shown: () => ({ filesAccess: state.filesAccess, offline: state.offline, fallback: state.fallback }),
    async set(patch) {
      for (const key of ['filesAccess', 'offline', 'fallback']) if (typeof patch[key] === 'boolean') state[key] = patch[key]
      await save()
    },
    async mark(file, isPrivate) {
      state.marks = { ...state.marks, [file]: Boolean(isPrivate) }
      await save()
    },
  }
}
