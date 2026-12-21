import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'

// OpenCode's catalogue names the AI SDK package that speaks each model's dialect.
const DIALECTS = {
  '@ai-sdk/anthropic': (o, id) => createAnthropic(o)(id),
  '@ai-sdk/google': (o, id) => createGoogleGenerativeAI(o)(id),
  '@ai-sdk/openai': (o, id) => createOpenAI(o).responses(id),
  '@ai-sdk/openai-compatible': (o, id) => createOpenAICompatible({ ...o, name: 'cloud', includeUsage: true })(id),
}
// These services also accept the plain OpenAI format.
const COMPATIBLE = {
  '@ai-sdk/mistral': 'https://api.mistral.ai/v1',
  '@ai-sdk/xai': 'https://api.x.ai/v1',
  '@ai-sdk/groq': 'https://api.groq.com/openai/v1',
  '@openrouter/ai-sdk-provider': 'https://openrouter.ai/api/v1',
}

/** One model in the list, or null when Jarvis cannot use it. `access` never leaves the server. */
export function cloudEntry({ provider, group, id, name, npm, url, key, headers, tools, images, text = true, cost, released }) {
  if (!DIALECTS[npm]) {
    if (!COMPATIBLE[npm]) return null
    url ||= COMPATIBLE[npm]
    npm = '@ai-sdk/openai-compatible'
  }
  // A model without tools could only chat, and one on this PC belongs in the other list.
  if (!key || !tools || !text || (npm === '@ai-sdk/openai-compatible' && !url)) return null
  if (url && /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(url)) return null
  return {
    id: `cloud:${provider}/${id}`,
    name,
    group,
    images: Boolean(images),
    free: cost?.input === 0 && cost?.output === 0,
    price: cost ? [cost.input, cost.output] : null,
    released: released ?? '',
    access: { npm, url: url || undefined, key, headers, model: id },
  }
}

/** OpenCode's own service first, then newest first. */
export const sortCloud = (entries) =>
  entries.sort(
    (a, b) =>
      b.id.startsWith('cloud:opencode/') - a.id.startsWith('cloud:opencode/') ||
      a.group.localeCompare(b.group) ||
      b.released.localeCompare(a.released) ||
      a.name.localeCompare(b.name),
  )

export const toPublic = ({ access, ...entry }) => entry

export function openCloud({ access }) {
  const { npm, url, key, headers, model } = access
  return DIALECTS[npm]({ baseURL: url, apiKey: key, headers }, model)
}

export const pickCloud = (entry) => ({
  model: openCloud(entry),
  images: entry.images,
  cloud: true,
  // Nothing is kept on the provider's side, so every request carries what it needs.
  options: { openai: { store: false } },
})

const FAMILIES = { claude: /^claude-sonnet/, gemini: /^gemini-.*flash(?!-lite)/, grok: /^grok-\d/, gpt: /^gpt-[\d.]+(-sol)?$/ }

/** The newest everyday model of each well-known assistant, for "ask Grok what it thinks". */
export function namedAgents(entries) {
  const found = {}
  for (const [name, pattern] of Object.entries(FAMILIES)) {
    const match = entries
      .filter((e) => pattern.test(e.access.model.split('/').at(-1)))
      .sort((a, b) => b.released.localeCompare(a.released))[0]
    if (match) found[name] = match
  }
  return found
}
