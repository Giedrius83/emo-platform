import { useCallback, useEffect, useMemo, useState } from 'react'

const NONE = { local: { status: 'loading', models: [] }, cloud: { status: 'loading', models: [] } }

/** Until the user chooses: a model on this PC, or the free one on Vercel. Other cloud models are never picked for them. */
export function defaultModel({ local, cloud }) {
  const here = local.models.filter((m) => !m.remote)
  return here.find((m) => m.tools) ?? here[0] ?? cloud.models.find((m) => m.id === 'vercel:free') ?? null
}

export const findModel = (lists, id) => [...lists.local.models, ...lists.cloud.models].find((m) => m.id === id)

export function useModels(chosen) {
  const [lists, setLists] = useState(NONE)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async (refresh = false) => {
    setLoading(true)
    try {
      const res = await fetch(`/api/models${refresh ? '?refresh' : ''}`)
      if (res.ok) setLists(await res.json())
    } catch {
      // Offline: keep the last list.
    }
    setLoading(false)
  }, [])

  useEffect(() => void load(), [load])
  // OpenCode needs a few seconds after the agent starts.
  useEffect(() => {
    if (lists === NONE || lists.cloud.status !== 'loading') return
    const id = setTimeout(load, 1500)
    return () => clearTimeout(id)
  }, [lists, load])

  // Do not replace the user's choice while its list is still on the way.
  const model = useMemo(() => {
    const own = findModel(lists, chosen)
    if (own || (chosen.startsWith('cloud:') && lists.cloud.status === 'loading')) return own ?? null
    return defaultModel(lists)
  }, [lists, chosen])
  return { lists, model, loading: loading || lists.cloud.status === 'loading', load }
}
