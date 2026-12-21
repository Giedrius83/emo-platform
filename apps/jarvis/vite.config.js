import react from '@vitejs/plugin-react'
import { Readable } from 'node:stream'
import { defineConfig } from 'vite'

/**
 * Serve api/chat.js from `npm run dev`, so one command runs everything.
 * JARVIS_MOCK=1 answers with a canned reply and needs no AI Gateway key.
 */
function devApi() {
  return {
    name: 'jarvis-dev-api',
    configureServer(server) {
      server.middlewares.use('/api/chat', async (req, res) => {
        try {
          const { createChatHandler } = await server.ssrLoadModule('/server/chat.js')
          const model = process.env.JARVIS_MOCK
            ? (await server.ssrLoadModule('/test/mock-model.js')).mockModel()
            : undefined
          const chunks = []
          for await (const chunk of req) chunks.push(chunk)
          const response = await createChatHandler({ model })(
            new Request(`http://${req.headers.host}/api/chat`, {
              method: req.method,
              headers: req.headers,
              body: req.method === 'POST' ? Buffer.concat(chunks) : undefined,
            }),
          )
          res.writeHead(response.status, Object.fromEntries(response.headers))
          Readable.fromWeb(response.body).pipe(res)
        } catch (error) {
          server.config.logger.error(String(error?.stack ?? error))
          res.writeHead(500).end('The local API failed. See the terminal.')
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), devApi()],
  server: { port: 5174 },
  build: { target: 'es2022', chunkSizeWarningLimit: 800 },
})
