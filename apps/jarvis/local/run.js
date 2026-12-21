import { spawn } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import path from 'node:path'
import { createInterface } from 'node:readline'

const WINDOWS = process.platform === 'win32'
const LIMIT = 20_000

function launch(command, args, { cwd, shell = false, env = {} }) {
  // The user's keys for Jarvis itself are not for programs it starts.
  const { AI_GATEWAY_API_KEY, OPENCODE_API_KEY, ...inherited } = process.env
  const child = spawn(command, args, { cwd, shell, env: { ...inherited, ...env }, windowsHide: true, detached: !WINDOWS })
  const kill = () => {
    if (WINDOWS) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
    else
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch {
        // Already gone.
      }
  }
  return { child, kill }
}

/** Start a program that keeps running until `stop` is called. */
export function start(command, args, options = {}) {
  // Windows can only start .cmd files through its shell, which needs the path in quotes.
  const { child, kill } = launch(WINDOWS ? `"${command}"` : command, args, { ...options, shell: WINDOWS })
  let running = true
  const ended = () => (running = false)
  child.on('error', ended).on('exit', ended)
  if (options.onLine) createInterface({ input: child.stdout }).on('line', options.onLine)
  else child.stdout.resume()
  child.stderr.resume()
  return { running: () => running, stop: () => running && kill() }
}

/** Run a program to its end and collect what it printed. The whole process tree dies on timeout. */
export function run(command, args, { input = '', cwd, timeout = 120_000, shell = false, signal } = {}) {
  return new Promise((resolve) => {
    let output = ''
    let timedOut = false
    let settled = false
    const { child, kill } = launch(command, args, { cwd, shell })
    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, timeout)
    signal?.addEventListener('abort', kill, { once: true })
    const finish = (extra) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', kill)
      resolve({ output: output.length > LIMIT ? `…${output.slice(-LIMIT)}` : output, ...extra })
    }
    const collect = (chunk) => {
      output = (output + chunk).slice(-LIMIT * 2)
    }
    child.stdout.setEncoding('utf8').on('data', collect)
    child.stderr.setEncoding('utf8').on('data', collect)
    child.stdin.on('error', () => {})
    child.stdin.end(input)
    child.on('error', (error) => finish({ exitCode: null, error: error.message }))
    child.on('close', (exitCode) => finish({ exitCode, ...(timedOut && { error: 'Stopped: it took too long.' }) }))
  })
}

export const runShell = (command, options) =>
  WINDOWS
    ? run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], options)
    : run('/bin/sh', ['-c', command], options)

/** Find a program on the PATH or in one of the extra folders. */
export async function locate(command, extra = []) {
  const names = WINDOWS ? ['.exe', '.cmd', '.bat'].map((ext) => command + ext) : [command]
  for (const dir of [...(process.env.PATH ?? '').split(path.delimiter), ...extra])
    for (const name of names)
      try {
        const file = path.join(dir, name)
        await access(file, constants.X_OK)
        return file
      } catch {
        // Not in this folder.
      }
  return null
}

// The prompt goes in on stdin and never on the command line, so nothing in it can run.
const KNOWN = {
  claude: { command: 'claude', args: ['-p'] },
  gemini: { command: 'gemini', args: [] },
  codex: { command: 'codex', args: ['exec', '--skip-git-repo-check', '-'] },
}

/** Assistants installed on this PC, using the user's own logins and subscriptions. */
export async function findAgents(custom = {}) {
  const all = Object.entries({ ...KNOWN, ...custom })
  const present = await Promise.all(all.map(([, a]) => locate(a.command)))
  return Object.fromEntries(all.filter((_, i) => present[i]))
}

export async function askInstalled(agent, prompt, options) {
  const settings = { input: prompt, timeout: 300_000, shell: WINDOWS, ...options }
  const { output, exitCode, error } = await run(agent.command, agent.args ?? [], settings)
  if (exitCode !== 0) throw new Error(error ?? `${agent.command} failed: ${output.slice(-1000)}`)
  return output.trim()
}

export function openOnPc(target) {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [target]]
      : WINDOWS
        ? ['rundll32.exe', ['url.dll,FileProtocolHandler', target]]
        : ['xdg-open', [target]]
  return run(command, args, { timeout: 10_000 })
}
