import { createOllama } from 'ollama-ai-provider-v2'

/** Follows OLLAMA_HOST, which people often set to 0.0.0.0 so other devices can connect. */
export function ollamaAddress(host = process.env.OLLAMA_HOST) {
  if (!host) return 'http://127.0.0.1:11434'
  const url = new URL(/^https?:\/\//.test(host) ? host : `http://${host}`)
  if (url.hostname === '0.0.0.0') url.hostname = '127.0.0.1'
  if (!url.port && url.protocol === 'http:') url.port = '11434'
  return url.origin
}

const size = (bytes) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`)

export function createLocalModels({ address = ollamaAddress(), context = 16_384 } = {}) {
  const provider = createOllama({ baseURL: `${address}/api` })
  const details = new Map()

  async function describe({ name, digest, size: bytes, remote_host }) {
    const known = details.get(digest ?? name)
    if (known) return { ...known, id: `local:${name}`, name }
    const res = await fetch(`${address}/api/show`, { method: 'POST', body: JSON.stringify({ model: name }), signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    const { capabilities = ['completion'], model_info = {}, details: about = {} } = await res.json()
    const longest = Object.entries(model_info).find(([k]) => k.endsWith('.context_length'))?.[1]
    const entry = {
      id: `local:${name}`,
      name,
      // Ollama lists models that run on its own servers next to the ones on this PC.
      remote: Boolean(remote_host) || /[:-]cloud$/.test(name),
      size: bytes ? size(bytes) : '',
      parameters: about.parameter_size ?? '',
      chat: capabilities.includes('completion'),
      tools: capabilities.includes('tools'),
      images: capabilities.includes('vision'),
      context: Math.min(context, longest ?? context),
    }
    details.set(digest ?? name, entry)
    return entry
  }

  async function list() {
    let models
    try {
      const res = await fetch(`${address}/api/tags`, { signal: AbortSignal.timeout(2500) })
      ;({ models } = await res.json())
    } catch {
      return { status: 'off', models: [] }
    }
    const found = await Promise.all((models ?? []).map((m) => describe(m).catch(() => null)))
    const usable = found.filter((m) => m?.chat).sort((a, b) => b.tools - a.tools || a.name.localeCompare(b.name))
    return { status: usable.length ? 'ok' : 'empty', models: usable }
  }

  /** Models in memory right now, for the status strip. */
  async function loaded() {
    try {
      const res = await fetch(`${address}/api/ps`, { signal: AbortSignal.timeout(1500) })
      const { models = [] } = await res.json()
      return models.map((m) => ({ name: m.name, size: size(m.size ?? 0), onGpu: m.size ? Math.round((100 * (m.size_vram ?? 0)) / m.size) : 0 }))
    } catch {
      return []
    }
  }

  return {
    list,
    loaded,
    async pick(id) {
      const { status, models } = await list()
      if (status === 'off') throw Object.assign(new Error('Ollama is not running on your PC. Start it and try again.'), { status: 503 })
      const entry = models.find((m) => m.id === id)
      if (!entry) return null
      return {
        model: provider(entry.name),
        tools: entry.tools,
        images: entry.images,
        // Ollama can pass a prompt on to its own servers. That counts as leaving the PC.
        cloud: entry.remote,
        context: entry.context,
        // Ollama's usual 4,096 tokens would cut off the instructions and tools.
        options: { ollama: { options: { num_ctx: entry.context } } },
      }
    },
  }
}
