import { execFileSync } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { turnOff, turnOn } from './autostart.js'
import { loadConfig } from './config.js'
import { openOnPc } from './run.js'
import { createAgentServer } from './server.js'

const SCRIPT = fileURLToPath(import.meta.url)
const APP = path.join(path.dirname(SCRIPT), '..')
const flags = new Set(process.argv.slice(2))

if (flags.has('--autostart') || flags.has('--no-autostart')) {
  if (process.platform !== 'win32') {
    console.error('Starting with the computer is only set up for Windows so far.')
    process.exit(1)
  }
  if (flags.has('--autostart')) console.log(`Jarvis will start when you sign in to Windows.\n${await turnOn({ script: SCRIPT })}`)
  else {
    await turnOff()
    console.log('Jarvis will no longer start with Windows.')
  }
  process.exit(0)
}

const config = await loadConfig()

// Build the page the first time, and again after an update.
const changed = (file) => statSync(path.join(APP, file), { throwIfNoEntry: false })?.mtimeMs ?? 0
const sources = ['index.html', 'package.json', ...readdirSync(path.join(APP, 'src'), { recursive: true }).map((f) => path.join('src', f))]
if (Math.max(...sources.map(changed)) > changed('dist/index.html'))
  execFileSync(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: APP, stdio: 'inherit' })

const link = `http://localhost:${config.port}/?key=${config.key}`
const show = () => !flags.has('--quiet') && openOnPc(link)

const server = await createAgentServer(config)
server.on('error', async (error) => {
  if (error.code !== 'EADDRINUSE') console.error(error)
  else {
    console.log(`Something is already using port ${config.port}, most likely Jarvis itself. Opening it.`)
    await show()
  }
  process.exit(error.code === 'EADDRINUSE' ? 0 : 1)
})
// Only this PC can connect. A private network such as Tailscale brings in the phone.
server.listen(config.port, '127.0.0.1', () => {
  console.log(`
Jarvis is running. Leave this window open; you can minimise it.

  On this PC:     ${link}
  On your phone:  install Tailscale on both, run "tailscale serve --bg ${config.port}" here,
                  then open the https address it shows with  /?key=${config.key}  at the end.

Keep that key private: it gives access to your files.
`)
  show()
})
