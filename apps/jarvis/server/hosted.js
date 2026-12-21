import { gateway } from 'ai'
import { askAgentTool } from './agents.js'
import { cloudEntry, namedAgents, pickCloud, sortCloud, toPublic } from './cloud.js'

const FREE = { id: 'vercel:free', name: 'GPT-5.4 nano', group: 'Vercel', images: true, free: true, price: null, released: '' }
const CATALOGUE = 'https://models.opencode.ai/api.json'
const HOUR = 3_600_000

/** The same list OpenCode itself downloads, narrowed to OpenCode's own service. */
export function readCatalogue({ opencode }, key) {
  return sortCloud(
    Object.values(opencode.models)
      .map((m) =>
        cloudEntry({
          provider: 'opencode',
          group: opencode.name,
          id: m.id,
          name: m.name,
          npm: m.provider?.npm ?? opencode.npm,
          url: m.provider?.api ?? opencode.api,
          key,
          tools: m.tool_call && m.status !== 'deprecated',
          images: m.modalities?.input?.includes('image'),
          text: m.modalities?.output?.includes('text') ?? true,
          cost: m.cost,
          released: m.release_date,
        }),
      )
      .filter(Boolean),
  )
}

/** Models for the copy on Vercel: OpenCode when OPENCODE_API_KEY is set, and one free model either way. */
export function createHosted({ key = process.env.OPENCODE_API_KEY, get = fetch } = {}) {
  let saved = { at: 0, models: [] }
  async function entries() {
    if (!key || Date.now() - saved.at < HOUR) return saved.models
    try {
      const res = await get(CATALOGUE, { signal: AbortSignal.timeout(10_000) })
      saved = { at: Date.now(), models: readCatalogue(await res.json(), key) }
    } catch (error) {
      console.error('[jarvis] catalogue', error)
    }
    return saved.models
  }
  return {
    list: async () => ({
      local: { status: 'away', models: [] },
      cloud: { status: key ? 'ok' : 'no-key', models: [...(await entries()).map(toPublic), FREE] },
    }),
    async pick(id) {
      if (id === FREE.id)
        return {
          model: gateway('openai/gpt-5.4-nano'),
          cloud: true,
          images: true,
          maxOutputTokens: 2000,
          extraTools: { web_search: gateway.tools.perplexitySearch({ maxResults: 5, maxTokensPerPage: 512 }) },
        }
      const entry = (await entries()).find((m) => m.id === id)
      return entry ? pickCloud(entry) : null
    },
    extraTools: async () => askAgentTool({ cloud: namedAgents(await entries()) }),
  }
}
