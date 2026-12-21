const LISTS = ['memories', 'tasks', 'timers']
const pick = (state) => Object.fromEntries(LISTS.map((list) => [list, state[list] ?? []]))
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** Replay what changed on this device since `base` on top of what another device saved. */
export function merge(base, local, remote) {
  const result = {}
  for (const list of LISTS) {
    const before = new Map((base[list] ?? []).map((x) => [x.id, x]))
    const mine = new Map((local[list] ?? []).map((x) => [x.id, x]))
    const theirs = new Set((remote[list] ?? []).map((x) => x.id))
    const kept = (remote[list] ?? [])
      .filter((x) => !(before.has(x.id) && !mine.has(x.id)))
      .map((x) => (mine.has(x.id) && !same(mine.get(x.id), before.get(x.id)) ? mine.get(x.id) : x))
    const added = [...mine.values()].filter((x) => !before.has(x.id) && !theirs.has(x.id))
    result[list] = [...kept, ...added]
  }
  return result
}

/** Keeps this device's memory, tasks and timers in step with the copy on the PC. */
export class PcLink {
  constructor({ getState, onData, onConnection }) {
    Object.assign(this, { getState, onData, onConnection })
    this.rev = null
    this.base = pick({})
  }

  /** Null when this page is not served by the PC agent. */
  static async hello() {
    try {
      const res = await fetch('/api/hello')
      if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null
      return await res.json()
    } catch {
      return null
    }
  }

  start() {
    this.sync()
    this.timer = setInterval(() => this.sync(), 4000)
  }

  stop() {
    clearInterval(this.timer)
  }

  async sync() {
    if (this.busy) return void (this.again = true)
    this.busy = true
    try {
      const remote = await (await this.request('GET')).json()
      if (remote.rev !== this.rev) this.take(remote)
      const local = pick(this.getState())
      if (!same(local, this.base)) {
        const res = await this.request('PUT', { rev: this.rev, data: local })
        if (res.status === 409) this.take(await res.json())
        else {
          this.rev = (await res.json()).rev
          this.base = local
        }
      }
      this.onConnection(true)
    } catch {
      this.onConnection(false)
    }
    this.busy = false
    if (this.again) {
      this.again = false
      this.sync()
    }
  }

  take({ rev, data }) {
    const remote = pick(data ?? {})
    const merged = merge(this.base, pick(this.getState()), remote)
    this.rev = rev
    this.base = remote
    this.onData(merged)
  }

  async request(method, body) {
    const res = await fetch('/api/memory', { method, body: body && JSON.stringify(body) })
    if (!res.ok && res.status !== 409) throw new Error(`The PC answered ${res.status}`)
    return res
  }

  static async upload(file) {
    const res = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file })
    if (!res.ok) throw new Error(`${file.name} could not be saved on your PC.`)
    return (await res.json()).file
  }
}
