import assert from 'node:assert/strict'
import { chmod, mkdir, mkdtemp, readFile, realpath, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { simulateReadableStream } from 'ai'
import { MockLanguageModelV4 } from 'ai/test'

const home = await realpath(await mkdtemp(path.join(tmpdir(), 'jarvis-')))
process.env.JARVIS_HOME = home
const bin = path.join(home, 'bin')
await mkdir(bin)
await writeFile(path.join(bin, 'claude'), '#!/bin/sh\necho "args:$*"; cat\n')
await chmod(path.join(bin, 'claude'), 0o755)
process.env.PATH = `${bin}${path.delimiter}${process.env.PATH}`

const { loadConfig } = await import('../local/config.js')
const { createAgentServer } = await import('../local/server.js')
const { createFiles } = await import('../local/files.js')
const { createLocalTools } = await import('../local/tools.js')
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

let base, config, server, cookie
before(async () => {
  config = await loadConfig()
  server = await createAgentServer(config, { model })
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

test('commands time out and do not see the gateway key', async () => {
  process.env.AI_GATEWAY_API_KEY = 'top-secret'
  assert.doesNotMatch((await runShell('env')).output, /top-secret/)
  delete process.env.AI_GATEWAY_API_KEY
  assert.match((await runShell('sleep 30', { timeout: 200 })).error, /too long/)
})

const context = { now: 'now', timeZone: 'UTC', language: 'en-GB' }
const chat = async (messages) => {
  const res = await call('/api/chat', { method: 'POST', body: JSON.stringify({ messages, context }) })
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
