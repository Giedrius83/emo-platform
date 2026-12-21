import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'

export const HOME = process.env.JARVIS_HOME ?? homedir()
export const DATA_DIR = path.join(HOME, '.jarvis')
export const UPLOADS = path.join(HOME, 'Jarvis', 'Uploads')

export async function readJson(name, fallback) {
  try {
    return JSON.parse(await readFile(path.join(DATA_DIR, name), 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return fallback
    throw new Error(`${path.join(DATA_DIR, name)} could not be read: ${error.message}`)
  }
}

/** Write to a temporary file first, so a crash never leaves half a file. */
export async function writeJson(name, value) {
  await mkdir(DATA_DIR, { recursive: true, mode: 0o700 })
  const file = path.join(DATA_DIR, name)
  const temp = `${file}.${randomBytes(4).toString('hex')}`
  await writeFile(temp, JSON.stringify(value, null, 2), { mode: 0o600 })
  await rename(temp, file)
}

export async function loadConfig() {
  const saved = await readJson('config.json', {})
  const { gatewayKey, ...kept } = saved
  const config = {
    // Opens Jarvis from a new device. Treat it like a password.
    key: randomBytes(24).toString('base64url'),
    approvalSecret: randomBytes(32).toString('base64url'),
    port: 3141,
    // Folders Jarvis may read and write.
    folders: [HOME],
    // Set to false to let Jarvis change files and run commands without asking.
    askFirst: true,
    // More assistants: { "name": { "command": "...", "args": [] } }. The prompt arrives on stdin.
    agents: {},
    // How much text a local model keeps in mind. More needs more memory.
    ollamaContext: 16_384,
    ...kept,
  }
  await writeJson('config.json', config)
  // Settings from the environment win for this run and are not saved.
  if (process.env.JARVIS_ROOT) config.folders = process.env.JARVIS_ROOT.split(path.delimiter).filter(Boolean)
  if (process.env.JARVIS_PORT) config.port = Number(process.env.JARVIS_PORT)
  return config
}
