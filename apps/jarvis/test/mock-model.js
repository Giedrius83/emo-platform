import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'

const usage = (output) => ({ inputTokens: { total: 1480, noCache: 1480 }, outputTokens: { total: output, text: output } })

/** Starts a timer when asked for one, otherwise chats. Enough to exercise the whole loop. */
export const mockModel = () =>
  new MockLanguageModelV4({
    doStream: async ({ prompt }) => {
      const last = prompt.at(-1)
      const said = JSON.stringify(last.content).toLowerCase()
      const call = (toolName, input) => [
        { type: 'tool-call', toolCallId: `c${Date.now()}${toolName}`, toolName, input: JSON.stringify(input) },
      ]
      const say = (text) => [
        { type: 'text-start', id: 't' },
        ...text.split(/(?<= )/).map((delta) => ({ type: 'text-delta', id: 't', delta })),
        { type: 'text-end', id: 't' },
      ]
      let body
      if (last.role === 'tool') body = say(said.includes('you are now the cloud') ? 'I have taken over. Here is the full answer.' : 'All set. I will let you know when it is time.')
      else if (said.includes('not sure')) body = call('hand_to_cloud', { reason: 'this needs deeper legal knowledge than I have' })
      else if (said.includes('command')) body = call('run_command', { command: 'echo made > ~/made.txt', why: 'Create a small test file' })
      else if (said.includes('timer')) body = call('set_timer', { seconds: said.includes('second') ? 3 : 600, label: 'Pasta' })
      else if (said.includes('task')) body = call('add_task', { text: 'Send the invoice', due: '2026-12-22' })
      else if (said.includes('remember')) body = call('remember', { text: 'Prefers window seats' })
      else body = say('Good evening. You have **one open task** and nothing urgent. Shall I read it out?')
      const reason = body[0].type === 'tool-call' ? 'tool-calls' : 'stop'
      return {
        stream: simulateReadableStream({
          chunkDelayInMs: 15,
          chunks: [...body, { type: 'finish', finishReason: { unified: reason }, usage: usage(body.length * 2) }],
        }),
      }
    },
  })

const local = (name, parameters, size, extra) => ({ id: `local:${name}`, name, parameters, size, tools: true, images: false, remote: false, ...extra })
const cloud = (id, name, price, extra) => ({ id: `cloud:opencode/${id}`, name, group: 'OpenCode', price, free: price[0] === 0, images: true, released: '', ...extra })

/** What /api/models answers when both sides are set up. */
export const mockList = {
  local: {
    status: 'ok',
    models: [
      local('gemma3:12b', '12B', '8.1 GB', { images: true, tools: false }),
      local('gpt-oss:20b', '20B', '13 GB'),
      local('qwen3:8b', '8B', '5.2 GB'),
    ],
  },
  cloud: {
    status: 'ok',
    models: [
      cloud('big-pickle', 'Big Pickle', [0, 0], { images: false }),
      cloud('glm-5.3-flash-free', 'GLM-5.3-Flash Free', [0, 0]),
      cloud('claude-haiku-5-5', 'Claude Haiku 5.5', [0.1, 0.5]),
      cloud('claude-sonnet-5-5', 'Claude Sonnet 5.5', [2, 10]),
      cloud('gemini-4-hydrogen', 'Gemini 4 Hydrogen', [1.5, 7.5]),
      cloud('gpt-6-luna', 'GPT-6 Luna', [0.1, 0.5]),
      cloud('gpt-6.1-sol', 'GPT-6.1 Sol', [2, 10]),
      cloud('grok-4.7', 'Grok 4.7', [2, 6]),
    ],
  },
}
