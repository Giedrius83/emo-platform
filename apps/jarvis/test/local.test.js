import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'
import { WebSocket } from 'ws'

const home = await realpath(await mkdtemp(path.join(tmpdir(), 'jarvis-')))
process.env.JARVIS_HOME = home
const bin = path.join(home, 'bin')
await mkdir(bin)
await writeFile(path.join(bin, 'claude'), '#!/bin/sh\necho "args:$*"; cat\n')
await chmod(path.join(bin, 'claude'), 0o755)
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`

const { loadConfig } = await import('../local/config.js')
const { createAgentServer } = await import('../local/server.js')
const { createChatHandler } = await import('../server/chat.js')
const { createFiles } = await import('../local/files.js')
const { createLocalTools, needsOk } = await import('../local/tools.js')
const { turnOff, turnOn } = await import('../local/autostart.js')
const { createLocalModels, ollamaAddress } = await import('../local/ollama.js')
const { createCloudModels, readProviders } = await import('../local/opencode.js')
const { findAgents, runShell } = await import('../local/run.js')

const usage = { inputTokens: { total: 1, noCache: 1 }, outputTokens: { total: 1, text: 1 } }
const model = new MockLanguageModelV4({
  doStream: async ({ prompt }) => {
    const last = prompt.at(-1)
    const body =
      last.role === 'tool'
        ? [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'Done.' }, { type: 'text-end', id: 't' }]
        : [{ type: 'tool-call', toolCallId: 'c1', toolName: 'run_command', input: '{"command":"echo hi > made.txt","why":"test"}' }]
    const unified = last.role === 'tool' ? 'stop' : 'tool-calls'
    return { stream: simulateReadableStream({ chunks: [...body, { type: 'finish', finishReason: { unified }, usage }] }) }
  },
})

const provider = (id, over) => ({
  id,
  name: id,
  key: 'cloud-secret',
  options: {},
  models: {
    m: {
      name: 'Model',
      api: { id: 'm', npm: '@ai-sdk/openai', url: 'https://x.test/v1' },
      headers: {},
      status: 'active',
      cost: { input: 0, output: 0 },
      release_date: '2026-01-01',
      capabilities: { toolcall: true, input: { image: true }, output: { text: true } },
    },
  },
  ...over,
})
const local = { list: async () => ({ status: 'off', models: [] }), pick: async (id) => (id === 'local:test' ? { model } : null) }
const cloud = createCloudModels({ ask: async () => ({ status: 'ok', models: readProviders([provider('opencode')]) }) })

let base, config, server, cookie
before(async () => {
  config = await loadConfig()
  server = await createAgentServer(config, { local, cloud })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${server.address().port}`
  const res = await fetch(`${base}/?key=${config.key}`, { redirect: 'manual' })
  cookie = res.headers.get('set-cookie').split(';')[0]
})
after(() => server.close())
const call = (url, init = {}) => fetch(base + url, { ...init, headers: { cookie, ...init.headers } })

test('nothing opens without the key', async () => {
  for (const url of ['/', '/api/hello', '/api/memory', '/api/file?path=~/x']) assert.equal((await fetch(base + url)).status, 401)
  assert.equal((await fetch(`${base}/?key=wrong`, { redirect: 'manual' })).status, 403)
  assert.equal((await fetch(`${base}/api/hello`, { headers: { cookie: 'jarvis=wrong' } })).status, 401)
  assert.equal((await call('/api/hello')).status, 200)
  assert.equal((await call('/api/memory', { headers: { origin: 'https://evil.test' } })).status, 403)
})

test('the key stays the same after a restart', async () => assert.equal((await loadConfig()).key, config.key))

test('memory is shared and never silently overwritten', async () => {
  const put = (rev, data) => call('/api/memory', { method: 'PUT', body: JSON.stringify({ rev, data }) })
  assert.equal((await put(0, { tasks: ['a'] })).status, 200)
  const stale = await put(0, { tasks: ['b'] })
  assert.equal(stale.status, 409)
  assert.deepEqual((await stale.json()).data, { tasks: ['a'] })
})

test('uploads land in the uploads folder and can be downloaded', async () => {
  const res = await call(`/api/upload?name=${encodeURIComponent('../../evil/holiday video.mp4')}`, { method: 'POST', body: 'movie' })
  const { file, size } = await res.json()
  assert.equal(path.dirname(file), path.join(home, 'Jarvis', 'Uploads'))
  assert.equal(size, 5)
  const back = await call(`/api/file?path=${encodeURIComponent(file)}`)
  assert.equal(await back.text(), 'movie')
  assert.match(back.headers.get('content-disposition'), /^attachment/)
})

test('files stay inside the allowed folders and away from secrets', async () => {
  const docs = path.join(home, 'Documents')
  await mkdir(path.join(home, '.ssh'), { recursive: true })
  await mkdir(docs, { recursive: true })
  await writeFile(path.join(home, '.ssh', 'id_rsa'), 'secret')
  await writeFile(path.join(docs, 'Invoice March.txt'), 'total 100')
  await symlink('/etc', path.join(docs, 'link'))
  await symlink(path.join(home, '.ssh'), path.join(docs, 'keys'))
  const files = createFiles({ folders: [home], home })
  for (const bad of ['/etc/passwd', '~/../x', '~/.ssh/id_rsa', '~/Documents/link/passwd', '~/Documents/keys/id_rsa', '~/.jarvis/config.json', '~/app/.env'])
    await assert.rejects(files.resolve(bad), undefined, bad)
  assert.equal((await files.read('~/Documents/Invoice March.txt')).text, 'total 100')
  assert.equal((await files.find('invoice march')).found.length, 1)
  await assert.rejects(files.write('~/Documents/link/new.txt', 'x'))
  assert.equal((await call(`/api/file?path=${encodeURIComponent('~/.ssh/id_rsa')}`)).status, 400)
  const { send_file, look_at_photo } = createLocalTools({ files, home, agents: {} })
  assert.match((await send_file.execute({ path: '~/Documents/Invoice March.txt' }, {})).url, /^\/api\/file/)
  assert.equal((await look_at_photo.toModelOutput({ output: { file: path.join(home, '.ssh/id_rsa') } })).type, 'error-text')
})

test('an installed assistant gets the prompt on stdin, never on the command line', async () => {
  const agents = await findAgents()
  assert.ok(agents.claude)
  const { ask_agent } = createLocalTools({ files: null, home, agents })
  const { answer } = await ask_agent.execute({ agent: 'claude', prompt: 'hi; $(touch hacked)' }, {})
  assert.equal(answer, 'args:-p\nhi; $(touch hacked)')
})

test('the model list never contains a key', async () => {
  const text = await (await call('/api/models?refresh')).text()
  assert.match(text, /cloud:opencode\/m/)
  assert.doesNotMatch(text, /cloud-secret/)
  assert.deepEqual(readProviders([provider('github-copilot'), provider('x', { key: undefined })]), [])
})

test('Ollama models are described, used with room to think, and explained when it is off', async () => {
  const seen = []
  const about = {
    'qwen3:8b': { capabilities: ['completion', 'tools'], model_info: { 'qwen3.context_length': 40960 }, details: { parameter_size: '8.2B' } },
    'llava:7b': { capabilities: ['completion', 'vision'], model_info: { 'llama.context_length': 4096 }, details: {} },
    'nomic-embed-text': { capabilities: ['embedding'], model_info: {}, details: {} },
  }
  const fake = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: Object.keys(about).map((name) => ({ name, digest: name, size: 5.2e9 })) }))
    const input = JSON.parse(body)
    if (req.url === '/api/show') return res.end(JSON.stringify(about[input.model]))
    seen.push(input)
    const line = (o) => `${JSON.stringify({ model: input.model, created_at: '2026-01-01T00:00:00Z', ...o })}\n`
    res.writeHead(200, { 'content-type': 'application/x-ndjson' })
    res.end(line({ message: { role: 'assistant', content: 'Hello from here.' }, done: false }) + line({ message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 1, eval_count: 1 }))
  })
  await new Promise((r) => fake.listen(0, '127.0.0.1', r))
  const models = createLocalModels({ address: `http://127.0.0.1:${fake.address().port}` })
  const list = await models.list()
  assert.deepEqual(list.models.map((m) => [m.name, m.tools, m.images, m.context]), [['qwen3:8b', true, false, 16384], ['llava:7b', false, true, 4096]])
  const handler = createChatHandler({ pick: models.pick })
  const ask = (id) => handler(new Request('http://x/api/chat', { method: 'POST', body: JSON.stringify({ model: id, context, messages: [{ id: '1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] }] }) }))
  assert.match(await (await ask('local:qwen3:8b')).text(), /Hello from here/)
  assert.equal(seen[0].options.num_ctx, 16384)
  assert.ok(seen[0].tools.length > 5)
  await (await ask('local:llava:7b')).text()
  assert.ok(!seen[1].tools?.length)
  await new Promise((r) => { fake.close(r); fake.closeAllConnections() })
  const off = await ask('local:qwen3:8b')
  assert.equal(off.status, 503)
  assert.match(await off.text(), /Ollama is not running/)
  assert.equal(ollamaAddress('0.0.0.0'), 'http://127.0.0.1:11434')
  assert.equal(ollamaAddress('box:9000'), 'http://box:9000')
})

test('starting with Windows can be turned on and off', async () => {
  const appData = path.join(home, 'AppData')
  const file = await turnOn({ script: 'C:\\Žmonės\\100% mine\\start.js', node: 'C:\\Program Files\\node.exe', appData })
  assert.match(await readFile(file, 'utf8'), /start "Jarvis" \/min "C:\\Program Files\\node.exe" "C:\\Žmonės\\100%% mine\\start.js" --quiet\r\n/)
  await turnOff(appData)
  await assert.rejects(readFile(file))
})

test('commands time out and do not see the gateway key', async () => {
  process.env.AI_GATEWAY_API_KEY = 'top-secret'
  assert.doesNotMatch((await runShell('env')).output, /top-secret/)
  delete process.env.AI_GATEWAY_API_KEY
  assert.match((await runShell('sleep 30', { timeout: 200 })).error, /too long/)
})

const context = { now: 'now', timeZone: 'UTC', language: 'en-GB' }
const chat = async (messages) => {
  const res = await call('/api/chat', { method: 'POST', body: JSON.stringify({ messages, context, model: 'local:test' }) })
  const text = await res.text()
  return text.split('\n').filter((l) => l.startsWith('data: {')).map((l) => JSON.parse(l.slice(6)))
}
const made = () => readFile(path.join(home, 'made.txt'), 'utf8').catch(() => null)

test('a command runs only after a genuine approval', async () => {
  const user = { id: '1', role: 'user', parts: [{ type: 'text', text: 'make it' }] }
  const events = await chat([user])
  const request = events.find((e) => e.type === 'tool-approval-request')
  assert.ok(request, JSON.stringify(events))
  assert.equal(await made(), null)

  const reply = (approval, command = 'echo hi > made.txt') => [
    user,
    {
      id: '2',
      role: 'assistant',
      parts: [{ type: 'tool-run_command', toolCallId: 'c1', state: 'approval-responded', input: { command, why: 'test' }, approval }],
    },
  ]
  const id = request.approvalId
  const { signature } = request
  assert.ok(signature)
  await chat(reply({ id, approved: true }))
  assert.equal(await made(), null, 'unsigned approval must not run')
  await chat(reply({ id, approved: true, signature }, 'echo swapped > made.txt'))
  assert.equal(await made(), null, 'a swapped command must not run')
  await chat(reply({ id, approved: false, signature }))
  assert.equal(await made(), null, 'a refusal must not run')
  await chat(reply({ id, approved: true, signature }))
  assert.equal(await made(), 'hi\n')
})

const say = (text) => ({ id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text }] })
const queue = (file) => ({ type: 'text', text: `[file on PC: ${file}]` })
const answers = () =>
  new MockLanguageModelV4({
    doStream: async () => ({
      stream: simulateReadableStream({ chunks: [{ type: 'text-start', id: 't' }, { type: 'text-delta', id: 't', delta: 'ok' }, { type: 'text-end', id: 't' }, { type: 'finish', finishReason: { unified: 'stop' }, usage }] }),
    }),
  })

test('the guard decides what a cloud model may see', async (t) => {
  const away = answers()
  const here = answers()
  const entry = (id, remote = false) => ({ id, name: id, tools: true, images: false, remote, context: 16384 })
  const guarded = await createAgentServer(config, {
    local: { list: async () => ({ status: 'ok', models: [entry('local:here'), entry('local:far', true)] }), pick: async (id) => ({ model: id === 'local:far' ? away : here, tools: true, cloud: id === 'local:far', context: 16384 }) },
    cloud: { refresh: async () => ({}), list: () => ({ status: 'ok', models: [{ id: 'cloud:x', name: 'X', access: { model: 'x' } }] }), pick: async () => ({ model: away, cloud: true }) },
  })
  await new Promise((r) => guarded.listen(0, '127.0.0.1', r))
  t.after(() => guarded.close())
  const at = `http://127.0.0.1:${guarded.address().port}`
  const ask = async (url, body, method = 'POST') => fetch(at + url, { method, headers: { cookie }, body: JSON.stringify(body) })
  const talk = async (model, messages, clearance) => (await ask('/api/chat', { messages, context, model, clearance })).text()
  const seen = (m) => JSON.stringify(m.doStreamCalls.at(-1).prompt)

  const docs = path.join(home, 'Work')
  await mkdir(path.join(docs, 'Vault', '.obsidian'), { recursive: true })
  await writeFile(path.join(docs, 'plan.txt'), 'launch in May\npassword: hunter2!')
  await writeFile(path.join(docs, 'Vault', 'idea.md'), 'my quiet idea')
  const plan = path.join(docs, 'plan.txt')
  const idea = path.join(docs, 'Vault', 'idea.md')
  const both = { ...say('Compare these'), parts: [queue(plan), queue(idea), { type: 'text', text: 'Compare. api_key=zzz999' }] }

  await talk('local:here', [both])
  assert.match(seen(here), /quiet idea/)
  assert.match(seen(here), /hunter2/)

  await talk('cloud:x', [both])
  assert.match(seen(away), /launch in May/)
  assert.doesNotMatch(seen(away), /quiet idea|hunter2|zzz999/)
  await talk('local:far', [both])
  assert.doesNotMatch(seen(away), /quiet idea|hunter2|zzz999/, 'Ollama cloud counts as cloud')

  await talk('cloud:x', [both], 'raw')
  assert.match(seen(away), /quiet idea/)
  assert.match(seen(away), /hunter2/)
  await talk('cloud:x', [both, { id: 'a', role: 'assistant', metadata: { private: true }, parts: [{ type: 'text', text: 'about the idea' }] }, say('and now?')], 'raw')
  assert.doesNotMatch(seen(away), /quiet idea|hunter2|about the idea/, 'an OK covers one message only')

  const routed = await (await ask('/api/route', { text: 'Compare these', files: [plan, idea], cloudModel: 'cloud:x' })).json()
  assert.equal(routed.target, 'local')
  assert.deepEqual(routed.found.map((f) => f.what).sort(), ['password', 'private file'])

  const list = await (await fetch(`${at}/api/models`, { headers: { cookie } })).json()
  assert.deepEqual(list.local.models.map((m) => m.id), ['local:here'])
  assert.ok(list.cloud.models.some((m) => m.id === 'local:far'))

  await ask('/api/files/mark', { path: idea, private: false }, 'PUT')
  await talk('cloud:x', [both])
  assert.match(seen(away), /quiet idea/, 'the user can lift a mark')
  await ask('/api/files/mark', { path: docs, private: true }, 'PUT')
  const folder = await (await fetch(`${at}/api/files?path=${encodeURIComponent(docs)}`, { headers: { cookie } })).json()
  assert.deepEqual(folder.entries.map((e) => [e.name, Boolean(e.private)]), [['Vault', true], ['plan.txt', true]])

  const calls = away.doStreamCalls.length
  await ask('/api/controls', { offline: true, filesAccess: false }, 'PUT')
  assert.equal((await ask('/api/chat', { messages: [say('hi')], context, model: 'cloud:x', clearance: 'raw' })).status, 403)
  assert.equal(away.doStreamCalls.length, calls)
  await talk('local:here', [both])
  assert.doesNotMatch(seen(here), /quiet idea/)
  const names = here.doStreamCalls.at(-1).tools.map((x) => x.name)
  for (const name of ['web_search', 'ask_agent', 'hand_to_cloud', 'read_file', 'run_command']) assert.ok(!names.includes(name), name)
  assert.equal((await ask('/api/files/read', { path: plan })).status, 403)
  await ask('/api/controls', { offline: false, filesAccess: true }, 'PUT')
})

test('cloud models cannot open private files with a tool', async () => {
  const files = createFiles({ folders: [home], home, marks: () => ({}) })
  const file = path.join(home, 'Documents', 'diary.txt')
  await writeFile(file, 'dear diary')
  const cloudRun = { cloud: true }
  assert.doesNotMatch(JSON.stringify(await createLocalTools({ files, home, run: cloudRun }).read_file.execute({ path: file, start: 0 }, {})), /dear/)
  const run = { cloud: false }
  assert.equal((await createLocalTools({ files, home, run }).read_file.execute({ path: file, start: 0 }, {})).text, 'dear diary')
  assert.equal(run.private, true)
  assert.equal(needsOk(true)(run).web_search(), 'user-approval')
  assert.equal(needsOk(true)({ cloud: false }).web_search(), undefined)
})

test('vitals arrive over a guarded socket, and real ones replace the simulation', async () => {
  const open = (headers) =>
    new Promise((resolve) => {
      const ws = new WebSocket(`${base.replace('http', 'ws')}/ws/biometrics`, { headers })
      ws.on('error', () => resolve(null))
      ws.on('message', (data) => (ws.terminate(), resolve(JSON.parse(data))))
    })
  assert.equal(await open({}), null)
  assert.equal(await open({ cookie, origin: 'https://evil.test' }), null)
  assert.deepEqual((await open({ cookie })).live, [])
  const push = (key, body) => fetch(`${base}/api/biometrics`, { method: 'POST', headers: { authorization: `Bearer ${key}` }, body: JSON.stringify(body) })
  assert.equal((await push('wrong', { heartRate: 61 })).status, 401)
  assert.equal((await push(config.key, { heartRate: 900 })).status, 400)
  assert.equal((await push(config.key, { heartRate: 61 })).status, 200)
  const frame = await open({ cookie })
  assert.deepEqual([frame.heartRate, frame.live], [61, ['heartRate']])
  assert.equal((await fetch(`${base}/api/system`, { headers: { authorization: `Bearer ${config.key}` } })).status, 401)
})

test('system readings are real numbers', async () => {
  const reading = await (await call('/api/system')).json()
  assert.ok(reading.cpu.cores > 0 && reading.memory.total > 0)
  assert.deepEqual(reading.controls, { filesAccess: true, offline: false, fallback: true })
})
