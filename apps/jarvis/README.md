# Jarvis

A voice-first personal assistant in the browser. React and Vite on the front, one
Vercel Function (`api/chat.js`) on the back, models through Vercel AI Gateway.

The ideas come from [isair/jarvis](https://github.com/isair/jarvis), a local desktop
app. Its licence is non-commercial, so no code or artwork was taken from it.

## What it does

- **Hears its name anywhere in a sentence** when "Keep listening" is on, and uses the
  last two minutes of speech as context. After a spoken reply you can answer for eight
  seconds without the name. Say "stop" or tap the rings to interrupt.
- **Reads replies aloud as they stream.** Typed messages get silent replies by default.
- **Timers** that survive a reload, **tasks**, and a **memory** you can see and delete.
- **Weather** (Open-Meteo) and **web search** (Perplexity through AI Gateway).
- Works on a phone.

## Run it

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
- Memory, tasks and chats live in one browser and do not sync between devices.
