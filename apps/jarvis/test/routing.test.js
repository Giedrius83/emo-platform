import assert from 'node:assert/strict'
import { test } from 'node:test'
import { findSecrets, privateName, privateText, redact, redactDeep, withhold } from '../server/guard.js'
import { decide, isHeavyCode } from '../server/router.js'
import { createBody, createMachine, VITALS } from '../server/telemetry.js'
import { readNvidia } from '../local/system.js'

const local = { ready: true, context: 16_384 }
const cloud = { ready: true }
const go = (over) => decide({ text: 'hello', local, cloud, ...over })

test('local is the default and cloud needs a reason', () => {
  assert.deepEqual([go().target, go().rule], ['local', 'default'])
  assert.equal(go({ text: 'Summarise my Obsidian notes from May' }).rule, 'files')
  assert.equal(go({ text: 'Refactor the auth code across multiple files' }).target, 'cloud')
  assert.equal(go({ text: 'Build a full-stack app in React from scratch' }).rule, 'code')
  assert.equal(go({ tokens: 14_000 }).rule, 'context')
  assert.equal(go({ route: 'cloud' }).target, 'cloud')
  assert.equal(go({ route: 'local', tokens: 99_999 }).target, 'local')
  for (const text of ['Write an email to my landlord', 'What is a function?', 'Build me a workout plan', 'open the browser']) assert.equal(isHeavyCode(text), false, text)
})

test('private data and the offline lock keep a prompt on the PC', () => {
  const files = [{ path: 'a.ts', private: 'your mark' }]
  assert.deepEqual([go({ text: 'Refactor the whole codebase', files }).target, go({ files }).rule], ['local', 'private'])
  assert.equal(go({ secrets: 1, tokens: 99_999 }).target, 'local')
  assert.equal(go({ route: 'cloud', offline: true }).target, 'local')
  assert.equal(go({ offline: true, local: { ready: false } }).target, 'none')
  assert.equal(go({ fallback: false, tokens: 99_999 }).rule, 'noCloud')
  assert.equal(go({ fallback: false, local: { ready: false } }).target, 'none')
  const forced = go({ local: { ready: false }, files })
  assert.deepEqual([forced.target, forced.sensitive], ['cloud', true])
})

test('credentials are found and ordinary text is left alone', () => {
  for (const text of [
    'password: hunter2!',
    'DB_PASSWORD=correcthorse',
    '{"apiKey":"abcd1234"}',
    '{\\"api_key\\":\\"abcd1234\\"}',
    'my password is Tr0ub4dor',
    'passordet mitt? passord: sommer2026',
    'sk-proj-abcdefghijklmnop1234',
    'postgres://bob:s3cret@db.test/x',
    '-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----',
    'card 4111 1111 1111 1111',
  ])
    assert.ok(findSecrets(text).length, text)
  for (const text of ['The password is required', 'password: string', 'token count: 4000', 'call +47 900 00 000', 'secret = process.env.SECRET', 'https://example.com/a:b@c', 'order 1234567890123456'])
    assert.deepEqual(findSecrets(text), [], text)
  assert.equal(redact('password: hunter2! ok'), 'password: [password removed] ok')
  assert.equal(redact(redact('password: hunter2!')), 'password: [password removed]')
  assert.equal(redact('password: hunter2!', { allow: new Set(['hunter2!']) }), 'password: hunter2!')
  assert.deepEqual(redactDeep({ type: 'x', a: [{ text: 'pwd=abc123' }], data: 'pwd=abc123' }), { type: 'x', a: [{ text: 'pwd=[password removed]' }], data: 'pwd=abc123' })
})

test('private names and marks are recognised', () => {
  assert.ok(privateName('Documents/Bank statements/a.pdf'))
  assert.equal(privateName('Documents/embankment.txt'), null)
  assert.ok(privateText('---\ntitle: x\nprivate: true\n---\nhi'))
  assert.ok(privateText('note #private'))
  assert.equal(privateText('a #privateer and private: true'), null)
})

test('answers built on private files are taken out of the history', () => {
  const { messages, kept } = withhold([
    { role: 'user', parts: [{ type: 'text', text: 'hi' }] },
    { role: 'assistant', metadata: { private: true }, parts: [{ type: 'text', text: 'diagnosis' }] },
    { role: 'assistant', metadata: { tier: 'local' }, parts: [{ type: 'tool-run_command', state: 'output-available', output: { output: 'raw' } }] },
    { role: 'assistant', metadata: { tier: 'cloud' }, parts: [{ type: 'text', text: 'fine' }] },
  ])
  assert.equal(kept, 2)
  assert.doesNotMatch(JSON.stringify(messages), /diagnosis|"raw"/)
  assert.match(JSON.stringify(messages), /fine/)
})

test('simulated readings stay believable', () => {
  const body = createBody()
  const machine = createMachine()
  for (let i = 0; i < 2000; i++) {
    const v = body()
    assert.ok(VITALS.every((k) => Number.isFinite(v[k])) && v.systolic > v.diastolic && v.spo2 <= 100)
    const m = machine(i % 2 === 0)
    assert.ok(m.cpu.load >= 0 && m.cpu.load <= 100 && m.gpu.memoryUsed < m.gpu.memoryTotal)
  }
})

test('nvidia-smi output is read, with missing sensors as null', () => {
  assert.deepEqual(readNvidia('NVIDIA GeForce RTX 4070, 12, 2048, 12282, 47, 33.10, [N/A]\n'), { name: 'NVIDIA GeForce RTX 4070', load: 12, memoryUsed: 2, memoryTotal: 12, temperature: 47, power: 33.1, powerLimit: null })
  assert.equal(readNvidia(''), null)
})
