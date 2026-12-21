import { randomBytes } from 'node:crypto'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { cloudEntry, pickCloud, sortCloud } from '../server/cloud.js'
import { locate, start } from './run.js'

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer()
    probe.on('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })

/** Turn what OpenCode reports into the list shown in the app. */
export function readProviders(providers) {
  return sortCloud(
    providers
      // Copilot only works from inside the tools it is made for.
      .filter((p) => p.id !== 'github-copilot')
      .flatMap((p) =>
        Object.values(p.models).map((m) =>
          cloudEntry({
            provider: p.id,
            group: p.name,
            id: m.api.id,
            name: m.name,
            npm: m.api.npm,
            url: p.options?.baseURL ?? m.api.url,
            key: p.key,
            headers: { ...p.options?.headers, ...m.headers },
            tools: m.capabilities.toolcall && m.status !== 'deprecated',
            images: m.capabilities.input.image,
            text: m.capabilities.output.text,
            cost: m.cost,
            released: m.release_date,
          }),
        ),
      )
      .filter(Boolean),
  )
}

/**
 * Ask the installed OpenCode which models the user is signed in to. Its server runs only
 * for the few seconds this takes, behind a one-time password.
 */
async function askOpenCode(cwd) {
  const command = await locate('opencode', [path.join(homedir(), '.opencode', 'bin')])
  if (!command) return { status: 'missing', models: [] }
  const port = await freePort()
  const password = randomBytes(24).toString('base64url')
  const server = start(command, ['serve', '--hostname', '127.0.0.1', '--port', String(port)], {
    cwd,
    env: { OPENCODE_SERVER_PASSWORD: password, OPENCODE_SERVER_USERNAME: 'jarvis' },
  })
  try {
    const headers = { authorization: `Basic ${Buffer.from(`jarvis:${password}`).toString('base64')}` }
    for (const deadline = Date.now() + 40_000; Date.now() < deadline && server.running(); await wait(250)) {
      const res = await fetch(`http://127.0.0.1:${port}/config/providers`, { headers, signal: AbortSignal.timeout(20_000) }).catch(() => null)
      if (!res?.ok) continue
      const models = readProviders((await res.json()).providers)
      return { status: models.length ? 'ok' : 'signed-out', models }
    }
    return { status: 'failed', models: [] }
  } finally {
    server.stop()
  }
}

export function createCloudModels({ cwd, ask = askOpenCode }) {
  let latest = { status: 'loading', models: [] }
  let running
  const refresh = () =>
    (running ??= ask(cwd)
      .catch((error) => {
        console.error('[jarvis] OpenCode', error.message)
        return { status: 'failed', models: [] }
      })
      .then((found) => {
        // Keep a working list if a later look fails.
        if (found.status !== 'failed' || latest.status !== 'ok') latest = found
        return latest
      })
      .finally(() => (running = undefined)))
  return {
    refresh,
    list: () => latest,
    async pick(id) {
      if (latest.status !== 'ok') await refresh()
      const entry = latest.models.find((m) => m.id === id)
      return entry ? pickCloud(entry) : null
    },
  }
}
