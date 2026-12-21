# Jarvis

A personal agent you talk to, from your PC or your phone. It works with your files, runs
commands when you allow it, and thinks with the model you choose:

- **On this PC**: any model you have in [Ollama](https://ollama.com).
- **Cloud**: any model you are signed in to in [OpenCode](https://opencode.ai).

## Start it on Windows

1. Install [Node.js](https://nodejs.org) 22 or newer.
2. Install Ollama and get a model: `ollama pull qwen3:8b`
3. Install OpenCode and sign in: `npm install -g opencode-ai`, then `opencode auth login`
4. Double-click **Start Jarvis**. The first start takes a minute, then Jarvis opens in your browser.

You need Ollama or OpenCode, not both. Pick the model in the message box, at any time.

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

## What it does

- **Conversation.** Press the voice button and just talk. Or turn on "Answer to my name" in
  Settings and say "Jarvis" anywhere in a sentence. Say "stop" to interrupt.
- **Photos, videos and files.** Add, paste or drop them. The originals are saved in
  `Jarvis\Uploads` in your user folder. Jarvis sees six stills from a video, not its sound.
- **Your PC.** Finds, reads and writes files, looks at photos, sends files to your phone, opens
  things on the screen and runs commands.
- **Other assistants.** "Ask Grok what it thinks" works for Claude, Gemini, Grok and GPT through
  OpenCode, and for the Claude, Gemini and Codex command-line tools if they are installed.
- **Memory, tasks and timers**, shared between your devices.
- **Weather** (Open-Meteo) and **web search** (Exa).

## Choosing a model

- Models marked "Chat only, no tools" can talk but cannot do anything on your PC.
- Photos need a model marked "Sees photos".
- Small local models make more mistakes with tools than large ones.
- Some free cloud models may learn from what you send, so Jarvis never picks one for you.
- OpenCode logins with an API key work. Subscriptions you sign in to through a browser, such as
  GitHub Copilot, do not.

## Safety

- Jarvis listens on the PC itself only, and every device needs the key in the link.
- Writing files, opening things and running commands wait for you to press **Allow**. The
  approvals are signed, so a changed command does not run.
- Folders with keys, passwords and browser logins are blocked for the file tools. A command you
  allow is not limited this way, so read it first.
- Local models keep what you say on the PC. Cloud models and web searches send it out.
- Your OpenCode keys are read when Jarvis starts, kept in memory and never sent to the browser.
- Settings are in `.jarvis\config.json` in your user folder: `folders` limits what Jarvis can
  reach, `agents` adds command-line assistants, `ollamaContext` sets how much a local model keeps
  in mind, and `"askFirst": false` turns the questions off. Leave that on unless you accept that a
  trick hidden in a web page or file could then run commands on your PC.

## The copy on Vercel

The same app runs on Vercel for quick use from any browser, without your files or local models.
It has one free model. Add `OPENCODE_API_KEY` to the project to use OpenCode's models there too.

Keep Vercel Authentication on "All Deployments". The app has no login of its own there, and
anyone who reached it could use up your credit.

## Develop

```
npm install
JARVIS_MOCK=1 npm run dev
npm test
```

Voice input needs Chrome, Edge or Safari, which may send audio to Google, Microsoft or Apple.
Timers ring only while the page is open.

The idea comes from [isair/jarvis](https://github.com/isair/jarvis). Its licence is
non-commercial, so no code or artwork was taken from it.
