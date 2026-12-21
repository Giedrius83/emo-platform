import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { Readable } from 'node:stream'
import { defineConfig } from 'vite'

/** Serve the api folder from `npm run dev`. JARVIS_MOCK=1 answers with canned replies and needs no key. */
function devApi() {
  return {
    name: 'jarvis-dev-api',
    configureServer(server) {
      const serve = (route, answer) =>
        server.middlewares.use(route, async (req, res) => {
          try {
            const chunks = []
            for await (const chunk of req) chunks.push(chunk)
            const response = await answer(
              new Request(`http://${req.headers.host}${route}`, {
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
      const load = (file) => server.ssrLoadModule(file)
      const mock = process.env.JARVIS_MOCK
      serve('/api/models', async () =>
        mock ? Response.json((await load('/test/mock-model.js')).mockList) : (await load('/api/models.js')).GET(),
      )
      serve('/api/chat', async (request) => {
        if (!mock) return (await load('/api/chat.js')).POST(request)
        const { createChatHandler } = await load('/server/chat.js')
        const model = (await load('/test/mock-model.js')).mockModel()
        return createChatHandler({ pick: async () => ({ model }) })(request)
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), devApi()],
  server: { port: 5174 },
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
})
