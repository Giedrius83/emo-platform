# J.A.R.V.I.S. hybrid HUD

A personal agent on a heads-up display, from your PC or your phone. It works with your files and
runs commands when you allow it. It thinks on your own PC first and uses the cloud when that helps:

- **Local**: any model you have in [Ollama](https://ollama.com). Shown in cyan.
- **Cloud**: any model you are signed in to in [OpenCode](https://opencode.ai). Shown in gold.

## Start it on Windows

1. Install [Node.js](https://nodejs.org) 22 or newer.
2. Install Ollama and get a model: `ollama pull qwen3:8b`
3. Install OpenCode and sign in: `npm install -g opencode-ai`, then `opencode auth login`
4. Double-click **Start Jarvis**. The first start takes a minute, then Jarvis opens in your browser.

You need Ollama or OpenCode, not both. Choose one local and one cloud model under the command line.

To start Jarvis whenever you sign in to Windows, run this once in the Jarvis folder:

```
npm run agent -- --autostart
```

`--no-autostart` turns that off again. On Mac and Linux, use `npm ci` and `npm run agent`.

### On your phone

Install [Tailscale](https://tailscale.com) on the PC and the phone, then run
`tailscale serve --bg 3141` on the PC. Open the https address it shows, with the `/?key=...`
ending from your own link. Only your own devices can reach it.

Jarvis answers only while the PC is on and awake.

## Where a request goes

`Auto` decides for each request, and the routing log says why. `Local` and `Cloud` always use that side.

| The request | Goes to |
| --- | --- |
| Everyday questions and quick commands | Local |
| Files on your PC, notes, anything private | Local |
| Code work across several files | Cloud |
| More text than the local model can hold | Cloud |
| The local model says it is not sure | Cloud, after you agree |
| Ollama is not running | Cloud |
| Offline lock is on | Local, always |

With **Cloud fallback** off, `Auto` never uses the cloud. The rules are in `server/router.js`.

## What stays private

- A file is private if you lock it in the file list, if it is in an Obsidian vault, if its name
  suggests it (bank, medical, passwords and so on), or if it contains `private: true` at the top or
  `#private`. You can lift this with the same lock button.
- Before a private file, password or key goes to a cloud model, Jarvis asks. You can keep it local,
  send it without the private parts, or send everything. That answer counts for one message.
- The PC enforces this, not only the page: without your OK, private files and earlier answers based
  on them are left out, and anything that looks like a password or key is blanked.
- This finds common kinds of passwords and keys, not every possible one.
- **Offline lock** refuses cloud models, web search, weather and other assistants. A command you
  allow can still use the internet.

## What it does

- **Conversation.** Press the microphone and just talk. Or turn on "Answer to my name" in Settings
  and say "Jarvis" anywhere in a sentence. Say "stop" to interrupt.
- **Files.** Browse and find files, and press + to add one to your next message. You can also paste
  or drop photos, videos and files; the originals are saved in `Jarvis\Uploads` in your user folder.
- **Your PC.** Reads and writes files, sends them to your phone, opens things and runs commands.
- **Other assistants.** "Ask Grok what it thinks" works for Claude, Gemini, Grok and GPT through
  OpenCode, and for the Claude, Gemini and Codex command-line tools if they are installed.
- **Memory, tasks and timers**, shared between your devices.

## The gauges

System readings are real when Jarvis runs on your PC. Power, temperature and total VRAM need an
NVIDIA card; other cards show load and VRAM in use. A missing sensor says so.

Body readings are **simulated** until something sends real ones:

```
curl -X POST http://localhost:3141/api/biometrics \
  -H "Authorization: Bearer YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"heartRate": 64, "systolic": 118, "diastolic": 76, "spo2": 98, "temperature": 36.7, "focus": 80}'
```

Send any of the six values. Each stays live for five minutes. They are not medical measurements.

## Settings

`.jarvis\config.json` in your user folder: `folders` limits what Jarvis can reach, `agents` adds
command-line assistants, and `ollamaContext` sets how much a local model keeps in mind.

| Variable | Use |
| --- | --- |
| `JARVIS_ROOT` | Folders Jarvis may use, separated by `;` on Windows and `:` elsewhere |
| `JARVIS_PORT` | Port, normally 3141 |
| `OLLAMA_HOST` | Ollama's address, normally `http://127.0.0.1:11434` |
| `OPENCODE_API_KEY` | Only for the copy on Vercel |

## Safety

- Jarvis listens on the PC itself only, and every device needs the key in the link.
- Writing files, opening things and running commands wait for you to press **Allow**. The
  approvals are signed, so a changed command does not run.
- Folders with keys, passwords and browser logins are blocked for the file tools. A command you
  allow is not limited this way, so read it first.
- `"askFirst": false` in the settings file turns those questions off. A trick hidden in a web page
  or file could then run commands on your PC.
- Some free cloud models may learn from what you send, so Jarvis never picks one for you.
- OpenCode logins with an API key work. Subscriptions you sign in to through a browser, such as
  GitHub Copilot, do not.

## The copy on Vercel

The same page for quick use from any browser, without your files or local models. System readings
are simulated there. It has one free model; add `OPENCODE_API_KEY` to use OpenCode's models.

Keep Vercel Authentication on "All Deployments". The page has no login of its own there, and
anyone who reached it could use up your credit.

## How it is built

React, TypeScript, Vite, Tailwind and Motion in `src`; a small Node server in `local`; code used by
both the PC and Vercel in `server`.

| Address | Use |
| --- | --- |
| `GET /api/system` | CPU, GPU, VRAM, power, network, watched files, switches |
| `GET /api/files`, `POST /api/files/read` | File list and content, inside the allowed folders |
| `PUT /api/files/mark` | Mark a file or folder private, or lift it |
| `POST /api/route` | Where a prompt would go, why, and what in it is private |
| `POST /api/chat` | The conversation, streamed |
| `WS /ws/biometrics`, `POST /api/biometrics` | Body readings out and in |

```
npm install
JARVIS_MOCK=1 npm run dev
npm test && npm run check
```

Voice input needs Chrome, Edge or Safari, which may send audio to Google, Microsoft or Apple.
Timers ring only while the page is open. The globe uses [Natural Earth](https://www.naturalearthdata.com)
map data, which is in the public domain.
