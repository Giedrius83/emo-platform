import { existsSync, watch } from 'node:fs'
import { platform } from 'node:os'
import path from 'node:path'
import { hidden } from './files.js'

/** Notices changed files in the folders Jarvis may use. Only names are kept, and only the newest few. */
export function watchFiles(folders) {
  const recent = []
  const watchers = []
  // Windows and macOS watch a whole tree cheaply. On Linux that would open every folder, so only the usual ones are watched.
  const recursive = platform() !== 'linux'
  const places = recursive ? folders : folders.flatMap((f) => [f, ...['Documents', 'Desktop', 'Downloads', 'Jarvis/Uploads'].map((d) => path.join(f, d))]).filter(existsSync)
  let changes = 0
  for (const place of places) {
    try {
      const watcher = watch(place, { recursive, persistent: false }, (_, name) => {
        if (!name || hidden(name)) return
        const file = path.join(place, name)
        const old = recent.findIndex((r) => r.path === file)
        if (old >= 0) recent.splice(old, 1)
        else changes++
        recent.unshift({ path: file, name: path.basename(file), at: Date.now() })
        recent.length = Math.min(recent.length, 12)
      })
      watcher.on('error', () => watcher.close())
      watchers.push(watcher)
    } catch {
      // This folder cannot be watched; the others still can.
    }
  }
  return {
    status: () => ({ watching: watchers.length > 0, folders: folders.length, changes, recent }),
    stop: () => watchers.forEach((w) => w.close()),
  }
}
