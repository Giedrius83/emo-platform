import type { UIMessage } from 'ai'

export type Tier = 'local' | 'cloud'
export type Route = 'auto' | Tier

export interface Model {
  id: string
  name: string
  group?: string
  images: boolean
  tools?: boolean
  size?: string
  parameters?: string
  context?: number
  free?: boolean
  price?: [number, number] | null
}
export interface ModelSide {
  status: string
  models: Model[]
}
export interface Models {
  local: ModelSide
  cloud: ModelSide
}

export interface Meta {
  model?: string
  tier?: Tier
  local?: boolean
  private?: boolean
  usage?: { input: number; output: number }
  ms?: number
  firstMs?: number | null
}
export type Message = UIMessage<Meta>

export interface Part {
  type: string
  text?: string
  state?: string
  url?: string
  filename?: string
  toolCallId?: string
  input?: any
  output?: any
  approval?: { id: string; approved?: boolean; isAutomatic?: boolean }
}

export interface Finding {
  what: string
  where: string
  why?: string
}
export interface Decision {
  target: Tier | 'none'
  rule: string
  reason: string
  model: string | null
  localReady: boolean
  found: Finding[]
}

export interface LogEntry {
  id: string
  at: number
  text: string
  tier: Tier
  rule: string
  reason: string
  model: string
  status: 'running' | 'done' | 'failed' | 'stopped'
  input?: number
  output?: number
  ms?: number
  firstMs?: number | null
}

export interface Controls {
  filesAccess: boolean
  offline: boolean
  fallback: boolean
}

export interface Settings {
  route: Route
  localModel: string
  cloudModel: string
  language: string
  speak: 'voice' | 'always' | 'never'
  alwaysListen: boolean
}

export interface Task {
  id: string
  text: string
  done: boolean
  due?: string | null
}
export interface Timer {
  id: string
  label: string
  endsAt: number
}
export interface Memory {
  id: string
  text: string
}
export interface State {
  memories: Memory[]
  tasks: Task[]
  timers: Timer[]
  settings: Settings
  controls: Controls
  log: LogEntry[]
}
export type ListName = 'memories' | 'tasks' | 'timers'

export interface Pc {
  pc: string
  agents: string[]
  online: boolean
}
