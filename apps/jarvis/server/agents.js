import { generateText, tool } from 'ai'
import { z } from 'zod'
import { openCloud } from './cloud.js'
import { redact } from './guard.js'

/** Lets Jarvis put a question to another assistant. `installed` run on the PC, `cloud` through OpenCode. */
export function askAgentTool({ cloud = {}, installed = {}, askInstalled }) {
  const names = [...new Set([...Object.keys(installed), ...Object.keys(cloud)])]
  if (!names.length) return {}
  return {
    ask_agent: tool({
      description: `Ask another AI assistant and get its answer. ${
        Object.keys(installed).length ? `${Object.keys(installed).join(', ')} can also look at files on the PC when given a path. The others see` : 'It sees'
      } only the prompt, so include all context.`,
      inputSchema: z.object({ agent: z.enum(names), prompt: z.string().max(20_000) }),
      async execute({ agent, prompt }, { abortSignal }) {
        try {
          if (installed[agent]) return { agent, answer: await askInstalled(installed[agent], prompt, abortSignal) }
          const { text } = await generateText({
            model: openCloud(cloud[agent]),
            prompt: redact(prompt),
            maxOutputTokens: 4000,
            abortSignal,
            providerOptions: { openai: { store: false } },
          })
          return { agent, model: cloud[agent].name, answer: text }
        } catch (error) {
          console.error('[jarvis]', agent, error)
          return { agent, error: installed[agent] ? error.message : `${agent} did not answer. Check your OpenCode credit.` }
        }
      },
    }),
  }
}
