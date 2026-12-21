import assert from 'node:assert/strict'
import { test } from 'node:test'
import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { buildInstructions, createChatHandler, explainError, fitMessages, trimHistory } from '../server/chat.js'
import { cloudEntry, namedAgents, openCloud, sortCloud, toPublic } from '../server/cloud.js'
import { createHosted } from '../server/hosted.js'
import { searchWeb } from '../server/search.js'
import { getWeather } from '../server/weather.js'
import { isStop, nextSentences, parseAddress, pickLanguage, toSpeakable } from '../src/lib/speech.js'
import { dropPhotos } from '../src/lib/media.js'
import { defaultModel } from '../src/lib/models.js'
import { merge } from '../src/lib/pc.js'
import { clientTools, emptyState, formatLeft, loadState, takeFinished } from '../src/lib/store.js'

test('the name is found anywhere in a sentence', () => {
  for (const [said, command] of [
    ['Jarvis, what do you think?', 'what do you think?'],
    ['What do you think, Jarvis?', 'What do you think?'],
    ['hey jarvis set a timer', 'set a timer'],
    ['Hei Jarvis hva er klokka', 'hva er klokka'],
    ['Džarvis kiek valandų', 'kiek valandų'],
    ['Jarvis', ''],
    ['Jarvis?', ''],
    ['Jarvis, history of Arendal', 'history of Arendal'],
  ])
    assert.deepEqual(parseAddress(said), { addressed: true, command }, said)
  assert.equal(parseAddress('we could have a picnic').addressed, false)
  assert.equal(parseAddress('the jarvison building').addressed, false)
})

test('only a short stop phrase interrupts', () => {
  for (const s of ['stop', 'Jarvis, stop!', 'Stopp.', 'sustok']) assert.ok(isStop(s), s)
  assert.ok(!isStop('the bus stop is around the corner'))
})

test('speech starts at sentence ends and skips markdown', () => {
  const text = 'It is raining in Oslo. Take a coat'
  const first = nextSentences(text, 0, false)
  assert.equal(first.chunk, 'It is raining in Oslo. ')
  assert.equal(nextSentences(text, first.next, true).chunk, 'Take a coat')
  assert.equal(toSpeakable('## Hi\n- **bold** [link](https://a.b)'), 'Hi bold link')
})

test('language falls back sensibly', () => {
  assert.equal(pickLanguage('no'), 'nb-NO')
  assert.equal(pickLanguage('lt'), 'lt-LT')
  assert.equal(pickLanguage('ja-JP'), 'en-GB')
})

test('client tools change state and refuse unknown ids', () => {
  let { state, output } = clientTools.add_task(emptyState(), { text: 'Call mum' })
  ;({ state } = clientTools.complete_task(state, { id: output.id }))
  assert.equal(state.tasks[0].done, true)
  assert.throws(() => clientTools.forget(state, { id: 'nope' }))
  ;({ state } = clientTools.remember(state, { text: 'Likes tea' }))
  ;({ state } = clientTools.remember(state, { text: 'likes tea' }))
  assert.equal(state.memories.length, 1)
})

test('timers finish even when the page was closed', () => {
  const { state } = clientTools.set_timer(emptyState(), { seconds: 60, label: 'Eggs' }, 1000)
  const reloaded = loadState({ getItem: () => JSON.stringify(state) })
  assert.equal(takeFinished(reloaded, 60_999).finished.length, 0)
  const later = takeFinished(reloaded, 61_000)
  assert.equal(later.finished[0].label, 'Eggs')
  assert.equal(later.state.timers.length, 0)
  assert.equal(formatLeft(3_661_000), '1:01:01')
})

test('history starts at a user turn', () => {
  const msgs = ['user', 'assistant', 'user', 'assistant'].map((role, id) => ({ role, id }))
  assert.equal(trimHistory(msgs, 3)[0].id, 2)
  assert.equal(trimHistory(msgs, 1)[0].id, 2)
})

test('weather is summarised', async () => {
  const replies = [
    { results: [{ name: 'Arendal', country: 'Norway', latitude: 58.4, longitude: 8.7 }] },
    {
      current: { temperature_2m: 3, apparent_temperature: 0, weather_code: 61, wind_speed_10m: 5 },
      daily: {
        time: ['2026-12-21'],
        weather_code: [71],
        temperature_2m_max: [4],
        temperature_2m_min: [-1],
        precipitation_probability_max: [80],
      },
    },
  ]
  const w = await getWeather('Arendal', async () => Response.json(replies.shift()))
  assert.equal(w.now.condition, 'rain')
  assert.equal(w.days[0].condition, 'snow')
  assert.ok((await getWeather('Xyz', async () => Response.json({}))).error)
})

const context = { now: 'Monday 10:00', timeZone: 'Europe/Oslo', language: 'en-GB' }
const user = { id: '1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] }
const post = (body, headers = {}) =>
  new Request('https://jarvis.test/api/chat', { method: 'POST', body: JSON.stringify(body), headers })

function mock() {
  const usage = { inputTokens: { total: 1, noCache: 1 }, outputTokens: { total: 1, text: 1 } }
  return new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({
        chunks: [
          { type: 'text-start', id: 't' },
          { type: 'text-delta', id: 't', delta: 'Good morning.' },
          { type: 'text-end', id: 't' },
          { type: 'finish', finishReason: { unified: 'stop' }, usage },
        ],
      }),
    }),
  })
}

test('the endpoint streams a reply and passes the user data on', async () => {
  const model = mock()
  const res = await createChatHandler({ pick: async () => ({ model }) })(
    post({ messages: [user], context: { ...context, memories: [{ id: 'a', text: 'Likes tea' }] } }),
  )
  assert.equal(res.status, 200)
  assert.match(await res.text(), /Good morning\./)
  assert.match(JSON.stringify(model.doStreamCalls[0].prompt), /Likes tea/)
})

test('the endpoint rejects bad, oversized and cross-site requests', async () => {
  const handler = createChatHandler({ pick: async (id) => (id === '' ? { model: mock() } : null) })
  assert.equal((await handler(post({ messages: [] }))).status, 400)
  assert.equal((await handler(post({ messages: [user], context, model: 'other/expensive' }))).status, 400)
  assert.equal((await handler(post({ messages: ['x'.repeat(5_000_000)], context }))).status, 413)
  const evil = post({ messages: [user], context }, { origin: 'https://evil.test', host: 'jarvis.test' })
  assert.equal((await handler(evil)).status, 403)
})

test('errors are explained without internals', () => {
  assert.match(explainError({ statusCode: 402, message: 'x' }), /credit/)
  const noMoney = { statusCode: 401, message: 'Unauthorized', responseBody: '{"error":{"type":"CreditsError","message":"Insufficient balance"}}' }
  assert.match(explainError(noMoney), /needs credit/)
  assert.match(explainError({ statusCode: 401, message: 'Invalid API key' }), /Sign in to OpenCode/)
  assert.doesNotMatch(explainError(new Error('secret-host')), /secret-host/)
})

test('spoken replies are asked to be short', () => {
  const base = { ...context, memories: [], tasks: [], timers: [], room: '' }
  assert.match(buildInstructions({ ...base, spoken: true }), /read aloud/)
  assert.doesNotMatch(buildInstructions({ ...base, spoken: false }), /read aloud/)
})

test('changes from two devices are both kept', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => ({ id, text: id, done: false }))
  const merged = merge({ tasks: [a, b] }, { tasks: [{ ...a, done: true }, c] }, { tasks: [a, b, d] })
  assert.deepEqual(merged.tasks, [{ ...a, done: true }, d, c])
})

test('only inline photos are accepted, and old ones are dropped', () => {
  const photo = { type: 'file', url: 'data:image/jpeg;base64,AAAA' }
  const msg = (...parts) => ({ role: 'user', parts })
  assert.equal(fitMessages([msg(photo, { type: 'file', url: 'http://10.0.0.1/' })], 'x')[0].parts.length, 1)
  assert.deepEqual(dropPhotos([msg(photo), msg(photo), msg(photo)], 2).map((m) => m.parts.length), [0, 1, 1])
})

test('history is fitted to the model that answers now', () => {
  const reply = (model) => ({ role: 'assistant', metadata: { model }, parts: [{ type: 'reasoning', text: 'hm' }, { type: 'text', text: 'Hi', providerMetadata: { openai: { itemId: 'm1' } } }] })
  assert.deepEqual(fitMessages([reply('b')], 'a')[0].parts, [{ type: 'text', text: 'Hi' }])
  assert.equal(fitMessages([reply('a')], 'a')[0].parts.length, 2)
  const [blind] = fitMessages([{ role: 'user', parts: [{ type: 'file', url: 'data:image/png;base64,AA' }] }], 'a', false)
  assert.match(blind.parts[0].text, /cannot see photos/)
})

const entry = (over) =>
  cloudEntry({ provider: 'opencode', group: 'OpenCode', id: 'm', name: 'M', npm: '@ai-sdk/openai', url: 'https://x.test/v1', key: 'secret', tools: true, cost: { input: 1, output: 2 }, released: '2026-01-01', ...over })

test('cloud models are filtered, sorted and shown without their key', () => {
  assert.equal(entry({ key: undefined }), null)
  assert.equal(entry({ tools: false }), null)
  assert.equal(entry({ npm: 'something-else' }), null)
  assert.equal(entry({ npm: '@ai-sdk/openai-compatible', url: 'http://localhost:11434/v1' }), null)
  assert.equal(entry({ provider: 'groq', npm: '@ai-sdk/groq', url: '' }).access.url, 'https://api.groq.com/openai/v1')
  assert.doesNotMatch(JSON.stringify(toPublic(entry())), /secret/)
  const list = sortCloud([entry({ provider: 'abc', group: 'Abc' }), entry({ id: 'old' }), entry({ id: 'new', released: '2026-09-01' })])
  assert.deepEqual(list.map((m) => m.id), ['cloud:opencode/new', 'cloud:opencode/old', 'cloud:abc/m'])
  const agents = namedAgents([entry({ id: 'grok-4.5' }), entry({ id: 'grok-4.7', released: '2026-09-01' }), entry({ id: 'grok-build-0.1', released: '2026-10-01' })])
  assert.equal(agents.grok.access.model, 'grok-4.7')
  for (const npm of ['@ai-sdk/openai', '@ai-sdk/anthropic', '@ai-sdk/google', '@ai-sdk/openai-compatible'])
    assert.equal(openCloud(entry({ npm })).modelId, 'm')
})

test('the first model is one on this PC that can use tools', () => {
  const lists = (local, cloud) => ({ local: { models: local }, cloud: { models: cloud } })
  const cloud = [{ id: 'cloud:free', free: true }, { id: 'vercel:free', free: true }]
  assert.equal(defaultModel(lists([{ id: 'chat', tools: false }, { id: 'away', tools: true, remote: true }, { id: 'good', tools: true }], cloud)).id, 'good')
  assert.equal(defaultModel(lists([{ id: 'chat', tools: false }], cloud.slice(0, 1))).id, 'chat')
  assert.equal(defaultModel(lists([], cloud)).id, 'vercel:free')
  assert.equal(defaultModel(lists([], cloud.slice(0, 1))), null)
  assert.equal(defaultModel(lists([], [])), null)
})

test('the hosted copy offers OpenCode models only with a key', async () => {
  const get = async () => Response.json({ opencode: { name: 'OpenCode', npm: '@ai-sdk/openai-compatible', api: 'https://x.test/v1', models: { a: { id: 'a', name: 'A', tool_call: true, modalities: { input: ['text'], output: ['text'] }, cost: { input: 0, output: 0 } } } } })
  assert.deepEqual((await createHosted({ key: '', get }).list()).cloud.models.map((m) => m.id), ['vercel:free'])
  const hosted = createHosted({ key: 'secret', get })
  const list = await hosted.list()
  assert.deepEqual(list.cloud.models.map((m) => m.id), ['cloud:opencode/a', 'vercel:free'])
  assert.doesNotMatch(JSON.stringify(list), /secret/)
  assert.ok((await hosted.pick('cloud:opencode/a')).model)
  assert.equal(await hosted.pick('nope'), null)
})

test('web search reads both kinds of answer and survives failure', async () => {
  const message = JSON.stringify({ result: { content: [{ type: 'text', text: 'Snow tomorrow' }] } })
  for (const body of [message, `event: message\ndata: ${message}\n\n`])
    assert.equal((await searchWeb('x', { fetch: async () => new Response(body) })).results, 'Snow tomorrow')
  assert.ok((await searchWeb('x', { fetch: async () => new Response('no', { status: 500 }) })).error)
})
