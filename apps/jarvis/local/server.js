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
import { DATA_DIR, HOME, readJson, UPLOADS, writeJson } from './config.js'
import { createFiles } from './files.js'
import { createLocalModels } from './ollama.js'
import { createCloudModels } from './opencode.js'
import { findAgents } from './run.js'
import { createLocalTools, localInstructions, NEEDS_OK } from './tools.js'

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

export async function createAgentServer(config, { local, cloud } = {}) {
  const files = createFiles({ folders: config.folders, home: HOME })
  const agents = await findAgents(config.agents)
  await mkdir(DATA_DIR, { recursive: true, mode: 0o700 })
  local ??= createLocalModels({ context: config.ollamaContext })
  cloud ??= createCloudModels({ cwd: DATA_DIR })
  // This takes a few seconds, so it must not hold up the start.
  cloud.refresh()
  const chat = createChatHandler({
    pick: (id) => (id.startsWith('local:') ? local.pick(id) : cloud.pick(id)),
    extraTools: () => createLocalTools({ files, home: HOME, agents, cloud: namedAgents(cloud.list().models) }),
    approval: config.askFirst ? NEEDS_OK : undefined,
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

    async 'GET /api/models'(req, res, url) {
      const wanted = url.searchParams.has('refresh') ? cloud.refresh() : cloud.list()
      const [here, away] = await Promise.all([local.list(), wanted])
      json(res, 200, { local: here, cloud: { ...away, models: away.models.map(toPublic) } })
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

  return createServer(async (req, res) => {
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
      const sent = /(?:^|;\s*)jarvis=([^;]+)/.exec(req.headers.cookie ?? '')?.[1] ?? ''
      if (!matches(sent, cookie))
        return res
          .writeHead(401, { 'content-type': 'text/plain; charset=utf-8' })
          .end('Open Jarvis with the full link shown on your PC. It contains your key.')

      // A page on another site must not be able to act with this cookie.
      const { origin, host } = req.headers
      if (origin && (!URL.canParse(origin) || new URL(origin).host !== host))
        return json(res, 403, { error: 'Cross-site requests are not allowed.' })

      const route = routes[`${req.method} ${url.pathname}`]
      if (route) return await route(req, res, url)
      if (req.method === 'GET' && !url.pathname.startsWith('/api/')) return await serveApp(res, decodeURIComponent(url.pathname))
      json(res, 404, { error: 'Not found.' })
    } catch (error) {
      if (res.headersSent) return res.destroy()
      const status = error.status ?? (error.code === 'ENOENT' ? 404 : 400)
      json(res, status, { error: error.code ? 'That did not work.' : error.message })
    }
  })
}
