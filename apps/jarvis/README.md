# Jarvis

A personal agent you talk to. It runs in two ways from the same code:

- **On your PC** (`npm run agent`): works with your files, runs commands and uses the AI
  assistants installed there. Your phone connects to it.
- **On Vercel**: chat, voice, photos, web search, tasks and timers from any browser, with
  no access to your PC.

The ideas come from [isair/jarvis](https://github.com/isair/jarvis), a local desktop
app. Its licence is non-commercial, so no code or artwork was taken from it.

## What it does

- **Conversation.** Tap the rings and just talk; tap again to end. Or turn on "Listen for
  my name" and say "Jarvis" anywhere in a sentence. Say "stop" to interrupt.
- **Photos, videos and files.** Add, paste or drop them. Jarvis sees six stills from a
  video, not its sound. On the PC the originals are saved in `~/Jarvis/Uploads`.
- **Your PC.** Finds, reads and writes files, looks at photos, sends files to your phone,
  opens things on the screen and runs commands.
- **Other assistants.** Claude, Gemini and Codex through their command-line tools if they
  are installed, with your own login. Otherwise Claude, Gemini and Grok through AI Gateway,
  which needs paid credits.
- **Memory, tasks and timers.** Shared between all devices when connected to the PC.
- Weather (Open-Meteo) and web search (Perplexity through AI Gateway).

## Run the agent on your PC

Needs [Node.js](https://nodejs.org) 22 or newer and an AI Gateway key from the Vercel
dashboard (AI Gateway > API keys).

```bash
npm ci
npm run agent
```

It asks for the key once, then prints a private link. For the phone, install
[Tailscale](https://tailscale.com) on both devices and run `tailscale serve --bg 3141` on
the PC. That gives an https address only your own devices can open.

Jarvis answers only while the PC is on and awake and the agent is running.

### Safety

- It listens on the PC itself only, and every device needs the key in the link.
- Writing files, opening things and running commands wait for you to tap **Allow**. The
  approvals are signed, so a changed command does not run.
- Folders with keys, passwords and browser logins are blocked for the file tools. An
  approved command is not limited this way, so read it before you allow it.
- What Jarvis reads is sent to the AI model you picked.
- Settings are in `~/.jarvis/config.json`: `folders` limits what it can reach, `agents`
  adds more command-line assistants, and `"askFirst": false` turns the questions off.
  Leave that on unless you accept that a trick hidden in a web page or file could then
  run commands on your PC.

## Develop

```bash
npm install
JARVIS_MOCK=1 npm run dev          # canned replies, no key
AI_GATEWAY_API_KEY=... npm run dev # real models
npm test
```

## Deploy

The Vercel project uses `apps/jarvis` as its root directory. No keys are needed there:
the function signs in to AI Gateway with the project's own identity. The default
model runs on AI Gateway's free tier; the Claude models in Settings need paid credits.

**Keep Vercel Authentication on "All Deployments".** The app has no login of its own,
and Vercel's default setting leaves the project's public production address open.
Anyone who reached it could use up the AI allowance.

## Limits

- Voice input needs Chrome, Edge or Safari. Those may send audio to Google or Apple.
- Timers only ring while the page is open. Missed ones show on the next visit.
- On Vercel, memory and tasks live in one browser. Chat history always stays on its device.
