import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { loadConfig, writeJson } from './config.js'
import { createAgentServer } from './server.js'

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const config = await loadConfig()

if (!process.env.AI_GATEWAY_API_KEY && !config.gatewayKey && process.stdin.isTTY) {
  console.log('\nJarvis thinks through Vercel AI Gateway. Create a key in your Vercel dashboard: AI Gateway > API keys.')
  const ask = createInterface({ input: process.stdin, output: process.stdout })
  config.gatewayKey = (await ask.question('Paste the key here: ')).trim()
  ask.close()
  if (config.gatewayKey) await writeJson('config.json', config)
}
process.env.AI_GATEWAY_API_KEY ||= config.gatewayKey ?? ''
if (!process.env.AI_GATEWAY_API_KEY) console.warn('\nNo AI Gateway key yet, so Jarvis cannot answer. Start again to add one.')

if (!existsSync(path.join(APP, 'dist', 'index.html')))
  execFileSync(process.execPath, [path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: APP, stdio: 'inherit' })

const server = await createAgentServer(config)
server.on('error', (error) => {
  console.error(error.code === 'EADDRINUSE' ? `Jarvis is already running on port ${config.port}.` : error)
  process.exit(1)
})
// Only this PC can connect. A private network such as Tailscale brings in the phone.
server.listen(config.port, '127.0.0.1', () => {
  console.log(`
Jarvis is running.

  On this PC:     http://localhost:${config.port}/?key=${config.key}
  On your phone:  install Tailscale on both, run "tailscale serve --bg ${config.port}" here,
                  then open the https address it shows with  /?key=${config.key}  at the end.

Keep that key private: it gives access to your files.
`)
})
