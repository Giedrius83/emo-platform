import { generateText } from 'ai'

/** Other assistants, reached as models through AI Gateway. They need paid credits. */
export const REMOTE_AGENTS = {
  claude: 'anthropic/claude-sonnet-5.6',
  gemini: 'google/gemini-3.7-flash',
  grok: 'spacexai/grok-4.5',
}

export async function askModel(agent, prompt, abortSignal, model = REMOTE_AGENTS[agent]) {
  try {
    const { text } = await generateText({ model, prompt, maxOutputTokens: 3000, abortSignal })
    return { agent, answer: text }
  } catch (error) {
    console.error('[jarvis]', agent, error)
    return { agent, error: `${agent} did not answer. Asking it this way needs paid AI Gateway credits.` }
  }
}
