import type { Controls, Decision, Pc, State } from './types.ts'

const LISTS = ['memories', 'tasks', 'timers'] as const
type Shared = Pick<State, (typeof LISTS)[number]>
type Item = { id: string }
const pick = (state: Partial<Shared>): Shared => ({ memories: state.memories ?? [], tasks: state.tasks ?? [], timers: state.timers ?? [] })
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Replay what changed on this device since `base` on top of what another device saved. */
export function merge(base: Partial<Shared>, local: Partial<Shared>, remote: Partial<Shared>): Shared {
  const result: Record<string, Item[]> = {}
  for (const list of LISTS) {
    const items = (from: Partial<Shared>) => (from[list] ?? []) as Item[]
    const before = new Map(items(base).map((x) => [x.id, x]))
    const mine = new Map(items(local).map((x) => [x.id, x]))
    const theirs = new Set(items(remote).map((x) => x.id))
    const kept = items(remote)
      .filter((x) => !(before.has(x.id) && !mine.has(x.id)))
      .map((x) => (mine.has(x.id) && !same(mine.get(x.id), before.get(x.id)) ? mine.get(x.id)! : x))
    const added = [...mine.values()].filter((x) => !before.has(x.id) && !theirs.has(x.id))
    result[list] = [...kept, ...added]
  }
  return result as unknown as Shared
}

interface Link {
  getState: () => State
  onData: (data: Shared) => void
  onConnection: (online: boolean) => void
}

/** Keeps this device's memory, tasks and timers in step with the copy on the PC. */
export class PcLink {
  link: Link
  rev: number | null = null
  base = pick({})
  busy = false
  again = false
  timer?: ReturnType<typeof setInterval>

  constructor(link: Link) {
    this.link = link
  }

  start() {
    this.sync()
    this.timer = setInterval(() => this.sync(), 4000)
  }

  stop() {
    clearInterval(this.timer)
  }

  async sync(): Promise<void> {
    if (this.busy) return void (this.again = true)
    this.busy = true
    try {
      const remote = await (await this.request('GET')).json()
      if (remote.rev !== this.rev) this.take(remote)
      const local = pick(this.link.getState())
      if (!same(local, this.base)) {
        const res = await this.request('PUT', { rev: this.rev, data: local })
        if (res.status === 409) this.take(await res.json())
        else {
          this.rev = (await res.json()).rev
          this.base = local
        }
      }
      this.link.onConnection(true)
    } catch {
      this.link.onConnection(false)
    }
    this.busy = false
    if (this.again) {
      this.again = false
      this.sync()
    }
  }

  take({ rev, data }: { rev: number; data: Partial<Shared> | null }) {
    const remote = pick(data ?? {})
    const merged = merge(this.base, pick(this.link.getState()), remote)
    this.rev = rev
    this.base = remote
    this.link.onData(merged)
  }

  async request(method: string, body?: unknown) {
    const res = await fetch('/api/memory', { method, body: body && JSON.stringify(body) } as RequestInit)
    if (!res.ok && res.status !== 409) throw new Error(`The PC answered ${res.status}`)
    return res
  }
}

async function json<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(url, { method, body: body === undefined ? undefined : JSON.stringify(body) })
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? 'Your PC did not answer.')
  return res.json()
}

/** Null when this page is not served by the agent on the PC. */
export async function hello(): Promise<Omit<Pc, 'online'> | null> {
  try {
    const res = await fetch('/api/hello')
    if (!res.ok || !res.headers.get('content-type')?.includes('json')) return null
    return await res.json()
  } catch {
    return null
  }
}

export async function upload(file: File): Promise<string> {
  const res = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, { method: 'POST', body: file })
  if (!res.ok) throw new Error(`${file.name} could not be saved on your PC.`)
  return (await res.json()).file
}

export interface Entry {
  name: string
  path: string
  folder: boolean
  size?: number
  modified?: number
  private: string | null
}
export interface Folder {
  path: string
  parent: string | null
  total: number
  entries: Entry[]
}

export const setControls = (patch: Partial<Controls>) => json<Controls>('/api/controls', 'PUT', patch)
export const browse = (path: string) => json<Folder>(`/api/files?path=${encodeURIComponent(path)}`)
export const findFiles = (words: string) => json<{ entries: Entry[]; complete: boolean }>(`/api/files?find=${encodeURIComponent(words)}`)
export const readFile = (path: string) => json<{ file: string; size: number; text?: string; error?: string; nextStart?: number; private?: string }>('/api/files/read', 'POST', { path })
export const markFile = (path: string, isPrivate: boolean) => json<{ private: string | null }>('/api/files/mark', 'PUT', { path, private: isPrivate })
export const askRoute = (body: object) => json<Decision>('/api/route', 'POST', body)
