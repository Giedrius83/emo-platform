import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'

const usage = { inputTokens: { total: 1, noCache: 1 }, outputTokens: { total: 1, text: 1 } }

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
      if (last.role === 'tool') body = say('All set. I will let you know when it is time.')
      else if (said.includes('command')) body = call('run_command', { command: 'echo made > ~/made.txt', why: 'Create a small test file' })
      else if (said.includes('timer')) body = call('set_timer', { seconds: said.includes('second') ? 3 : 600, label: 'Pasta' })
      else if (said.includes('task')) body = call('add_task', { text: 'Send the invoice', due: '2026-12-22' })
      else if (said.includes('remember')) body = call('remember', { text: 'Prefers window seats' })
      else body = say('Good evening. You have **one open task** and nothing urgent. Shall I read it out?')
      const reason = body[0].type === 'tool-call' ? 'tool-calls' : 'stop'
      return {
        stream: simulateReadableStream({
          chunkDelayInMs: 15,
          chunks: [...body, { type: 'finish', finishReason: { unified: reason }, usage }],
        }),
      }
    },
  })
