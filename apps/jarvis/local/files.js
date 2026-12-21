import { mkdir, open, opendir, readdir, realpath, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { privateName, privateText } from '../server/guard.js'

// Places that hold passwords, keys and logins. Never read or written, whatever is asked.
const PRIVATE = [
  /^\.(ssh|aws|azure|gnupg|kube|docker|jarvis|claude|gemini|codex|password-store|mozilla)$/i,
  /^\.(netrc|npmrc|pypirc|git-credentials|claude\.json|env(\..*)?)$/i,
  /^(id_(rsa|dsa|ecdsa|ed25519)|login data|cookies|keychains|user data|firefox|google-chrome|chromium|gcloud)$/i,
  /\.(pem|key|pfx|p12|kdbx|keystore)$/i,
]
const SKIP = new Set(['node_modules', '.git', 'AppData', 'Library', '.cache', '.npm', '.Trash', '$RECYCLE.BIN'])

const isInside = (root, target) => {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}
const isPrivate = (target) => target.split(/[\\/]/).some((part) => PRIVATE.some((re) => re.test(part)))

/** Names that are never shown: dot files, system folders and places with keys. */
export const hidden = (target) => target.split(/[\\/]/).some((part) => part.startsWith('.') || SKIP.has(part)) || isPrivate(target)

/** Follow links in the part of the path that exists, so a link cannot lead outside. */
async function realTarget(target) {
  try {
    return await realpath(target)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    const parent = path.dirname(target)
    if (parent === target) throw error
    return path.join(await realTarget(parent), path.basename(target))
  }
}

export function createFiles({ folders, home, marks = () => ({}) }) {
  async function resolve(input) {
    const wanted = path.resolve(home, input.replace(/^~(?=$|[\\/])/, home))
    const target = await realTarget(wanted)
    const roots = await Promise.all(folders.map((f) => realTarget(path.resolve(home, f))))
    if (!roots.some((root) => isInside(root, target))) throw new Error('That is outside the folders Jarvis may use.')
    if (isPrivate(wanted) || isPrivate(target)) throw new Error('That place holds passwords or keys, so it is off limits.')
    return target
  }

  const vaults = new Map()
  async function inVault(dir) {
    if (!vaults.has(dir)) {
      const parent = path.dirname(dir)
      const own = await stat(path.join(dir, '.obsidian')).catch(() => null)
      vaults.set(dir, Boolean(own) || (parent !== dir && (await inVault(parent))))
    }
    return vaults.get(dir)
  }

  /** Why a file must stay on this PC, or null. The user's own mark on it, or on the nearest folder, decides first. */
  async function privacy(file, text) {
    const own = marks()
    for (let at = file; ; at = path.dirname(at)) {
      if (at in own) return own[at] ? 'your mark' : null
      if (path.dirname(at) === at) break
    }
    const roots = await Promise.all(folders.map((f) => realTarget(path.resolve(home, f))))
    const root = roots.find((r) => isInside(r, file)) ?? ''
    return privateName(path.relative(root, file)) ?? ((await inVault(path.dirname(file))) ? 'being in your Obsidian vault' : text ? privateText(text) : null)
  }

  /** A folder for the file explorer, folders first. */
  async function browse(input) {
    const dir = await resolve(input)
    const entries = (await readdir(dir, { withFileTypes: true })).filter((e) => !hidden(e.name))
    const parent = path.dirname(dir)
    const rows = await Promise.all(
      entries.slice(0, 500).map(async (e) => {
        const full = path.join(dir, e.name)
        const info = await stat(full).catch(() => null)
        return info && { name: e.name, path: full, folder: info.isDirectory(), size: info.size, modified: info.mtimeMs, private: await privacy(full) }
      }),
    )
    return {
      path: dir,
      parent: await resolve(parent).then((p) => (p === dir ? null : p), () => null),
      total: entries.length,
      entries: rows.filter(Boolean).sort((a, b) => b.folder - a.folder || a.name.localeCompare(b.name)),
    }
  }

  async function list(input) {
    const dir = await resolve(input)
    const entries = await readdir(dir, { withFileTypes: true })
    const shown = entries.filter((e) => !e.name.startsWith('.') && !isPrivate(e.name)).slice(0, 200)
    return {
      folder: dir,
      total: entries.length,
      entries: await Promise.all(
        shown.map(async (e) => {
          if (e.isDirectory()) return `${e.name}/`
          const info = await stat(path.join(dir, e.name)).catch(() => null)
          return info ? `${e.name} (${info.size} bytes, ${info.mtime.toISOString().slice(0, 10)})` : e.name
        }),
      ),
    }
  }

  async function read(input, start = 0) {
    const file = await resolve(input)
    const handle = await open(file)
    try {
      const { size } = await handle.stat()
      const buffer = Buffer.alloc(Math.max(0, Math.min(40_000, size - start)))
      await handle.read(buffer, 0, buffer.length, start)
      if (buffer.includes(0)) return { file, size, error: 'This is not a text file.' }
      const end = start + buffer.length
      const text = buffer.toString('utf8')
      const reason = await privacy(file, text)
      return { file, size, text, ...(end < size && { nextStart: end }), ...(reason && { private: reason }) }
    } finally {
      await handle.close()
    }
  }

  /** Find files by name, stopping after a few seconds on a very large disk. */
  async function find(query, input = '~') {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const deadline = Date.now() + 8000
    const queue = [await resolve(input)]
    const found = []
    while (queue.length && found.length < 50 && Date.now() < deadline) {
      const dir = queue.shift()
      try {
        for await (const e of await opendir(dir)) {
          if (e.name.startsWith('.') || SKIP.has(e.name) || isPrivate(e.name)) continue
          const full = path.join(dir, e.name)
          if (words.every((w) => e.name.toLowerCase().includes(w))) found.push(full + (e.isDirectory() ? path.sep : ''))
          if (e.isDirectory()) queue.push(full)
        }
      } catch {
        // No permission for this folder; look in the others.
      }
    }
    return { found: found.slice(0, 50), complete: queue.length === 0 }
  }

  async function write(input, text) {
    const file = await resolve(input)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, text)
    return { file, bytes: Buffer.byteLength(text) }
  }

  return { resolve, privacy, browse, list, read, find, write }
}
