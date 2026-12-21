import type { Controls, Decision, Model, Models, Settings } from './types.ts'
import { findSecrets } from '../../server/guard.js'
import { decide, estimateTokens } from '../../server/router.js'

export const NONE: Models = { local: { status: 'loading', models: [] }, cloud: { status: 'loading', models: [] } }

/** The local model in use: the chosen one, else the first that can use tools. */
export const localModel = ({ local }: Models, id: string): Model | null =>
  local.models.find((m) => m.id === id) ?? local.models.find((m) => m.tools) ?? local.models[0] ?? null

/** Cloud models may cost money or learn from what they read, so only Vercel's own free one is ever preselected. */
export const cloudModel = ({ cloud }: Models, id: string): Model | null =>
  cloud.models.find((m) => m.id === id) ?? cloud.models.find((m) => m.id === 'vercel:free') ?? null

export const nameOf = (lists: Models, id?: string) => [...lists.local.models, ...lists.cloud.models].find((m) => m.id === id)?.name ?? id?.replace(/^\w+:/, '') ?? ''

/** The same decision the PC makes, for the copy that runs without one. */
export function decideHere(text: string, tokens: number, lists: Models, settings: Settings, controls: Controls): Decision {
  const here = localModel(lists, settings.localModel)
  const away = cloudModel(lists, settings.cloudModel)
  const found = findSecrets(text).map((s: { kind: string }) => ({ what: s.kind, where: 'your message' }))
  const decision = decide({
    text,
    tokens: tokens || estimateTokens(text.length),
    secrets: found.length,
    route: settings.route,
    offline: controls.offline,
    fallback: controls.fallback,
    local: { ready: Boolean(here), why: 'your PC is not connected' },
    cloud: { ready: Boolean(away) },
  })
  return { ...decision, model: { local: here?.id, cloud: away?.id, none: null }[decision.target] ?? null, localReady: Boolean(here), found }
}
