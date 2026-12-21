import { createHash, timingSafeEqual } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, readFile, rm, stat } from 'node:fs/promises'
import { createServer } from 'node:http'
import { hostname } from 'node:os'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { fileURLToPath } from 'node:url'
import { createChatHandler } from '../server/chat.js'
import { namedAgents, toPublic } from '../server/cloud.js'
import { findSecrets } from '../server/guard.js'
import { decide, estimateTokens } from '../server/router.js'
import { createBiometrics } from './biometrics.js'
import { DATA_DIR, HOME, readJson, UPLOADS, writeJson } from './config.js'
import { loadControls } from './controls.js'
import { createFiles } from './files.js'
import { createLocalModels } from './ollama.js'
import { createCloudModels } from './opencode.js'
import { createExpander } from './queue.js'
import { findAgents } from './run.js'
import { createSystem } from './system.js'
import { createLocalTools, localInstructions, needsOk } from './tools.js'
import { watchFiles } from './watch.js'

const DIST = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const MAX_UPLOAD = 4 * 1024 ** 3
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
}

const digest = (value) => createHash('sha256').update(value).digest()
const matches = (a, b) => timingSafeEqual(digest(a), digest(b))

async function readBody(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw Object.assign(new Error('Too large.'), { status: 413 })
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

const denied = (status, message) => Object.assign(new Error(message), { status })

export async function createAgentServer(config, { local, cloud } = {}) {
  const controls = await loadControls()
  const { state } = controls
  const files = createFiles({ folders: config.folders, home: HOME, marks: () => state.marks })
  const system = createSystem()
  const biometrics = createBiometrics()
  const watcher = watchFiles(config.folders.map((f) => path.resolve(HOME, f)))
  const agents = await findAgents(config.agents)
  await mkdir(DATA_DIR, { recursive: true, mode: 0o700 })
  local ??= createLocalModels({ context: config.ollamaContext })
  cloud ??= createCloudModels({ cwd: DATA_DIR })
  // This takes a few seconds, so it must not hold up the start.
  cloud.refresh()
  const needFiles = () => {
    if (!state.filesAccess) throw denied(403, 'Access to files is switched off.')
  }

  /** Both lists as the page shows them. Ollama's own cloud models belong with the cloud, since they leave the PC. */
  async function lists(refresh) {
    const [here, away] = await Promise.all([local.list(), refresh ? cloud.refresh() : cloud.list()])
    const remote = here.models.filter((m) => m.remote).map((m) => ({ ...m, group: 'Ollama cloud', price: null, free: false }))
    const models = here.models.filter((m) => !m.remote)
    return {
      local: { status: here.status === 'ok' && !models.length ? 'empty' : here.status, models },
      cloud: { status: remote.length && away.status !== 'loading' ? 'ok' : away.status, models: [...away.models.map(toPublic), ...remote] },
    }
  }

  const chat = createChatHandler({
    pick: (id) => (id.startsWith('local:') ? local.pick(id) : cloud.pick(id)),
    controls: () => ({ offline: state.offline, handover: state.fallback }),
    expand: createExpander(files, () => state.filesAccess),
    extraTools: (run) => {
      const all = createLocalTools({ files, home: HOME, agents: state.filesAccess ? agents : {}, cloud: namedAgents(cloud.list().models), run })
      if (state.filesAccess) return all
      return all.ask_agent ? { ask_agent: all.ask_agent } : {}
    },
    approval: needsOk(config.askFirst),
    approvalSecret: config.approvalSecret,
    instructions: localInstructions(HOME, UPLOADS),
    steps: 20,
  })
  // The cookie is derived from the key, so changing the key signs every device out.
  const cookie = digest(`cookie:${config.key}`).toString('base64url')
  const memory = await readJson('memory.json', { rev: 0, data: null })

  const json = (res, status, value) =>
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value))

  const routes = {
    'GET /api/hello': (req, res) => json(res, 200, { pc: hostname(), agents: Object.keys(agents) }),

    'GET /api/models': async (req, res, url) => json(res, 200, await lists(url.searchParams.has('refresh'))),

    async 'GET /api/system'(req, res) {
      const [readings, loaded] = await Promise.all([system.read(), local.loaded?.() ?? []])
      const { status, models } = cloud.list()
      json(res, 200, { ...readings, at: Date.now(), files: watcher.status(), loaded, cloud: { status, count: models.length }, controls: controls.shown() })
    },

    async 'PUT /api/controls'(req, res) {
      await controls.set(JSON.parse(await readBody(req, 10_000)))
      json(res, 200, controls.shown())
    },

    async 'GET /api/files'(req, res, url) {
      needFiles()
      const query = url.searchParams.get('find')
      if (!query) return json(res, 200, { roots: config.folders, ...(await files.browse(url.searchParams.get('path') || config.folders[0])) })
      const { found, complete } = await files.find(query, url.searchParams.get('path') || config.folders[0])
      const entries = await Promise.all(
        found.map(async (f) => {
          const full = f.replace(/[\\/]$/, '')
          return { name: path.basename(full), path: full, folder: full !== f, private: await files.privacy(full) }
        }),
      )
      json(res, 200, { entries, complete })
    },
    async 'POST /api/files/read'(req, res) {
      needFiles()
      const { path: wanted, start = 0 } = JSON.parse(await readBody(req, 10_000))
      if (typeof wanted !== 'string' || !Number.isSafeInteger(start) || start < 0) throw denied(400, 'Name a file.')
      json(res, 200, await files.read(wanted, start))
    },
    async 'PUT /api/files/mark'(req, res) {
      needFiles()
      const { path: wanted, private: isPrivate } = JSON.parse(await readBody(req, 10_000))
      const file = await files.resolve(String(wanted))
      await controls.mark(file, isPrivate)
      json(res, 200, { path: file, private: await files.privacy(file) })
    },

    /** Say where a prompt would go and what in it is private. Nothing is sent anywhere. */
    async 'POST /api/route'(req, res) {
      const { text = '', files: wanted = [], tokens = 0, route = 'auto', localModel = '', cloudModel = '' } = JSON.parse(await readBody(req, 5_000_000))
      const sensitive = findSecrets(String(text)).map((s) => ({ what: s.kind, where: 'your message' }))
      const queued = []
      let size = Number(tokens) || estimateTokens(String(text).length)
      for (const item of state.filesAccess ? wanted.slice(0, 20) : []) {
        const read = await files.read(String(item)).catch(() => null)
        if (!read) continue
        const reason = read.private ?? (await files.privacy(read.file))
        const name = path.basename(read.file)
        queued.push({ path: read.file, private: reason })
        size += estimateTokens(read.text?.length ?? 0)
        if (reason) sensitive.push({ what: 'private file', where: name, why: reason })
        for (const s of findSecrets(read.text ?? '')) sensitive.push({ what: s.kind, where: name })
      }
      const { local: here, cloud: away } = await lists()
      const own = here.models.find((m) => m.id === localModel) ?? here.models.find((m) => m.tools) ?? here.models[0]
      const other = away.models.find((m) => m.id === cloudModel)
      const why = here.status === 'off' ? 'Ollama is not running' : 'no local model is installed'
      const decision = decide({
        text: String(text),
        tokens: size,
        files: queued,
        secrets: sensitive.filter((s) => s.what !== 'private file').length,
        route,
        offline: state.offline,
        fallback: state.fallback,
        local: { ready: Boolean(own), context: own?.context, why },
        cloud: { ready: Boolean(other) },
      })
      json(res, 200, { ...decision, model: { local: own?.id, cloud: other?.id }[decision.target] ?? null, localReady: Boolean(own), found: sensitive })
    },

    async 'POST /api/biometrics'(req, res) {
      const taken = biometrics.push(JSON.parse(await readBody(req, 10_000)))
      json(res, taken.length ? 200 : 400, taken.length ? { taken } : { error: 'No usable values.' })
    },

    'GET /api/memory': (req, res) => json(res, 200, memory),
    async 'PUT /api/memory'(req, res) {
      const { rev, data } = JSON.parse(await readBody(req, 2_000_000))
      // Another device saved first: send its version back instead of overwriting it.
      if (rev !== memory.rev) return json(res, 409, memory)
      Object.assign(memory, { rev: memory.rev + 1, data })
      await writeJson('memory.json', memory)
      json(res, 200, { rev: memory.rev })
    },

    async 'POST /api/upload'(req, res, url) {
      const name = path.basename(url.searchParams.get('name') ?? '').replace(/[^\p{L}\p{N}._ ()-]/gu, '_').slice(-120)
      const stamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')
      const file = path.join(UPLOADS, `${stamp} ${name.replace(/^\.+/, '') || 'file'}`)
      await mkdir(UPLOADS, { recursive: true })
      let size = 0
      const limit = new Transform({
        transform(chunk, _, done) {
          size += chunk.length
          done(size > MAX_UPLOAD ? Object.assign(new Error('Files can be up to 4 GB.'), { status: 413 }) : null, chunk)
        },
      })
      try {
        await pipeline(req, limit, createWriteStream(file, { flags: 'wx' }))
      } catch (error) {
        if (error.code !== 'EEXIST') await rm(file, { force: true })
        throw error
      }
      json(res, 200, { file, size })
    },

    async 'GET /api/file'(req, res, url) {
      needFiles()
      const file = await files.resolve(url.searchParams.get('path') ?? '')
      const info = await stat(file)
      if (!info.isFile()) return json(res, 404, { error: 'Not a file.' })
      res.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-length': info.size,
        'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`,
      })
      await pipeline(createReadStream(file), res)
    },

    async 'POST /api/chat'(req, res) {
      const abort = new AbortController()
      res.on('close', () => abort.abort())
      const response = await chat(
        new Request(`http://${req.headers.host}/api/chat`, {
          method: 'POST',
          headers: req.headers,
          body: await readBody(req, 5_000_000),
          signal: abort.signal,
        }),
      )
      res.writeHead(response.status, Object.fromEntries(response.headers))
      await pipeline(Readable.fromWeb(response.body), res)
    },
  }

  async function serveApp(res, pathname) {
    const file = path.join(DIST, pathname === '/' ? 'index.html' : path.normalize(pathname))
    if (!file.startsWith(DIST + path.sep)) return json(res, 404, { error: 'Not found.' })
    const body = await readFile(file)
    res
      .writeHead(200, {
        'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
        'cache-control': pathname.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache',
      })
      .end(body)
  }

  const signedIn = (req) => matches(/(?:^|;\s*)jarvis=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? '', cookie)
  // A page on another site must not be able to act with the cookie.
  const foreign = ({ headers: { origin, host } }) => Boolean(origin) && (!URL.canParse(origin) || new URL(origin).host !== host)

  const server = createServer(async (req, res) => {
    res.setHeader('x-content-type-options', 'nosniff')
    res.setHeader('x-frame-options', 'DENY')
    res.setHeader('referrer-policy', 'no-referrer')
    try {
      const url = new URL(req.url, 'http://localhost')
      const key = url.searchParams.get('key')
      if (key && url.pathname === '/') {
        if (!matches(key, config.key)) return res.writeHead(403).end('That key is not right.')
        res.setHeader('set-cookie', `jarvis=${cookie}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`)
        return res.writeHead(303, { location: '/' }).end()
      }
      // A watch or its app cannot sign in with the link, so it may show the key itself, for this one address.
      const wearable = url.pathname === '/api/biometrics' && matches(req.headers.authorization ?? '', `Bearer ${config.key}`)
      if (!wearable && !signedIn(req))
        return res
          .writeHead(401, { 'content-type': 'text/plain; charset=utf-8' })
          .end('Open Jarvis with the full link shown on your PC. It contains your key.')
      if (foreign(req)) return json(res, 403, { error: 'Cross-site requests are not allowed.' })

      const route = routes[`${req.method} ${url.pathname}`]
      if (route) return await route(req, res, url)
      if (req.method === 'GET' && !url.pathname.startsWith('/api/')) return await serveApp(res, decodeURIComponent(url.pathname))
      json(res, 404, { error: 'Not found.' })
    } catch (error) {
      if (res.headersSent) return res.destroy()
      const status = error.status ?? (error.code === 'ENOENT' ? 404 : 400)
      json(res, status, { error: error.code || error instanceof SyntaxError ? 'That did not work.' : error.message })
    }
  })

  server.on('upgrade', (req, socket, head) => {
    socket.on('error', () => socket.destroy())
    if (new URL(req.url, 'http://localhost').pathname !== '/ws/biometrics' || !signedIn(req) || foreign(req)) return socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
    biometrics.connect(req, socket, head)
  })
  server.on('close', () => {
    system.stop()
    watcher.stop()
    biometrics.close()
  })
  return server
}
