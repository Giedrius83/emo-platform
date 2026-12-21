import { useChat } from '@ai-sdk/react'
import { DefaultChatTransport, lastAssistantMessageIsCompleteWithApprovalResponses, lastAssistantMessageIsCompleteWithToolCalls } from 'ai'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { queuedPart, queuedPath } from '../../server/guard.js'
import { estimateTokens } from '../../server/router.js'
import { askRoute, hello, PcLink, setControls, upload } from './api.ts'
import { startLive, work } from './live.ts'
import { attach, dropPhotos, type Attachment } from './media.ts'
import { cloudModel, decideHere, localModel, NONE } from './models.ts'
import { isStop, Listener, nextSentences, parseAddress, pickLanguage, Speaker } from './speech.ts'
import { addLog, clientTools, loadChat, loadState, newId, saveChat, saveState, setTaskDone, takeFinished, updateLog, without } from './store.ts'
import type { Controls, Decision, ListName, Message, Models, Part, Pc, Settings, State, Tier, Timer } from './types.ts'

const FOLLOW_UP_MS = 8000
const ROOM_MS = 120_000

const MIC_ERRORS: Record<string, string> = {
  'not-allowed': 'The microphone is blocked. Allow it in your browser’s site settings, then try again.',
  'service-not-allowed': 'This browser does not allow speech recognition here. You can still type.',
  'audio-capture': 'No microphone was found.',
  network: 'Speech recognition needs an internet connection.',
  'language-not-supported': 'This browser cannot recognise that language. Choose another in Settings.',
}

export type Mood = 'idle' | 'listening' | 'thinking' | 'speaking'
export type Clearance = 'redact' | 'raw' | 'local' | null
export interface Ask {
  decision: Decision
  text: string
  handoff: boolean
  answer: (choice: Clearance) => void
}
interface Turn {
  model: string
  tier: Tier
  clearance: 'redact' | 'raw'
  log: string
  spoken: boolean
  room: string
  aloud: boolean
}

const partsOf = (m?: Message) => (m?.parts ?? []) as Part[]
export const messageText = (m: Message) =>
  partsOf(m)
    .filter((p) => p.type === 'text')
    .map((p) => p.text)
    .join('\n')

function chime() {
  try {
    const audio = new AudioContext()
    for (const [i, freq] of [660, 880, 990].entries()) {
      const osc = audio.createOscillator()
      const gain = audio.createGain()
      const at = audio.currentTime + i * 0.18
      osc.frequency.value = freq
      gain.gain.setValueAtTime(0.18, at)
      gain.gain.exponentialRampToValueAtTime(0.001, at + 0.5)
      osc.connect(gain).connect(audio.destination)
      osc.start(at)
      osc.stop(at + 0.5)
    }
    setTimeout(() => audio.close(), 1500)
  } catch {
    // No sound available; the banner still shows.
  }
}

export function useAgent() {
  const [state, setState] = useState(() => loadState(localStorage))
  const stateRef = useRef(state)
  const linkRef = useRef<PcLink | null>(null)
  // The ref changes at once, so a tool result and the request that follows it agree.
  const update = useCallback((next: (s: State) => State) => {
    stateRef.current = next(stateRef.current)
    saveState(localStorage, stateRef.current)
    setState(stateRef.current)
    linkRef.current?.sync()
  }, [])

  const { settings, controls } = state
  const language = settings.language || pickLanguage(navigator.language)
  const [now, setNow] = useState(Date.now)
  const [interim, setInterim] = useState('')
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [talking, setTalking] = useState(false)
  const [notice, setNotice] = useState('')
  const [rung, setRung] = useState<Timer[]>([])
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [attaching, setAttaching] = useState(false)
  const [queue, setQueue] = useState<string[]>([])
  const [routing, setRouting] = useState(false)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [pc, setPc] = useState<Pc | null>(null)
  const pcRef = useRef(pc)
  pcRef.current = pc

  // ---- Models
  const [models, setModels] = useState<Models>(NONE)
  const modelsRef = useRef(models)
  modelsRef.current = models
  const [loadingModels, setLoadingModels] = useState(true)
  const loadModels = useCallback(async (refresh = false) => {
    setLoadingModels(true)
    try {
      const res = await fetch(`/api/models${refresh ? '?refresh' : ''}`)
      if (res.ok) setModels(await res.json())
    } catch {
      // Offline: keep the last list.
    }
    setLoadingModels(false)
  }, [])
  useEffect(() => void loadModels(), [loadModels])
  // OpenCode needs a few seconds after the agent starts.
  useEffect(() => {
    if (models === NONE || models.cloud.status !== 'loading') return
    const id = setTimeout(loadModels, 1500)
    return () => clearTimeout(id)
  }, [models, loadModels])
  const local = useMemo(() => localModel(models, settings.localModel), [models, settings.localModel])
  const cloud = useMemo(() => cloudModel(models, settings.cloudModel), [models, settings.cloudModel])

  // ---- The PC: shared memory, switches and readings
  useEffect(() => {
    let stopLive: (() => void) | undefined
    let gone = false
    hello().then((found) => {
      if (gone) return
      stopLive = startLive(Boolean(found), (next) => {
        if (JSON.stringify(next) !== JSON.stringify(stateRef.current.controls)) update((s) => ({ ...s, controls: next }))
      })
      if (!found) return
      setPc({ ...found, online: true })
      const link = new PcLink({
        getState: () => stateRef.current,
        onData: (data) => {
          stateRef.current = { ...stateRef.current, ...data }
          saveState(localStorage, stateRef.current)
          setState(stateRef.current)
        },
        onConnection: (online) => setPc((p) => (!p || p.online === online ? p : { ...p, online })),
      })
      linkRef.current = link
      link.start()
    })
    return () => {
      gone = true
      stopLive?.()
      linkRef.current?.stop()
    }
  }, [update])

  // ---- The conversation
  const turn = useRef<Turn>({ model: '', tier: 'local', clearance: 'redact', log: '', spoken: false, room: '', aloud: false })
  const [initialMessages] = useState(() => loadChat(localStorage))
  const [transport] = useState(
    () =>
      new DefaultChatTransport<Message>({
        api: '/api/chat',
        prepareSendMessagesRequest: ({ id, messages, body }) => ({
          // After a reload the turn goes on with the model that began it.
          body: { ...body, model: turn.current.model || messages.at(-1)?.metadata?.model || '', id, messages: dropPhotos(messages.slice(-30)) },
        }),
        body: () => {
          const { memories, tasks, timers, settings: set } = stateRef.current
          return {
            clearance: turn.current.clearance,
            context: {
              memories,
              tasks,
              timers,
              language: set.language || pickLanguage(navigator.language),
              spoken: turn.current.spoken,
              room: turn.current.room,
              now: new Date().toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' }),
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            },
          }
        },
      }),
  )

  const chat = useChat<Message>({
    messages: initialMessages,
    transport,
    sendAutomaticallyWhen: (c) => lastAssistantMessageIsCompleteWithToolCalls(c) || lastAssistantMessageIsCompleteWithApprovalResponses(c),
    onToolCall({ toolCall }) {
      const run = clientTools[toolCall.toolName]
      if (toolCall.dynamic || !run) return
      const result = { tool: toolCall.toolName as never, toolCallId: toolCall.toolCallId }
      try {
        const { state: next, output } = run(stateRef.current, toolCall.input, Date.now())
        update(() => next)
        chat.addToolOutput({ ...result, output: output as never })
      } catch (error) {
        chat.addToolOutput({ ...result, state: 'output-error', errorText: (error as Error).message })
      }
    },
    onFinish({ message, isAbort, isError }) {
      const { log } = turn.current
      const { usage, ms, firstMs } = message.metadata ?? {}
      update((s) => {
        const old = s.log.find((e) => e.id === log)
        if (!old) return s
        // One request can take several rounds when a tool waits for an OK, so add them up.
        return updateLog(s, log, {
          status: isError ? 'failed' : isAbort ? 'stopped' : 'done',
          ...(usage && !isAbort && !isError && { input: (old.input ?? 0) + usage.input, output: (old.output ?? 0) + usage.output, ms: (old.ms ?? 0) + (ms ?? 0), firstMs: old.firstMs ?? firstMs }),
        })
      })
    },
  })
  const { messages, status, error } = chat
  const busy = status === 'submitted' || status === 'streaming'
  work.active = busy

  const speakingRef = useRef(false)
  const spokenUpTo = useRef<{ id: string | null; at: number }>({ id: null, at: 0 })
  const room = useRef<{ at: number; text: string }[]>([])
  const followUntil = useRef(0)
  const deafUntil = useRef(0)
  const micMode = useRef<'off' | 'talk' | 'name'>('off')
  const [speaker] = useState(
    () =>
      new Speaker((active, finished) => {
        setSpeaking(active)
        speakingRef.current = active
        if (!active) deafUntil.current = Date.now() + 700
        // Only a reply that was heard to the end invites a follow-up without the name.
        followUntil.current = finished ? Date.now() + FOLLOW_UP_MS : 0
      }),
  )

  const interrupt = () => {
    turn.current.aloud = false
    speaker.stop()
    if (busy) chat.stop()
  }

  /** Ask where this goes. Nothing leaves the device or the PC while deciding. */
  const route = (text: string, files: string[], tokens: number, forced?: 'cloud'): Promise<Decision> => {
    const set = forced ? { ...settings, route: forced } : settings
    if (!pcRef.current) return Promise.resolve(decideHere(text, tokens, modelsRef.current, set, controls))
    return askRoute({ text, files, tokens, route: set.route, localModel: local?.id, cloudModel: cloud?.id })
  }
  const confirm = (decision: Decision, text: string, handoff = false) =>
    new Promise<Clearance>((resolve) => {
      chime()
      setAsk({
        decision,
        text,
        handoff,
        answer: (choice) => {
          setAsk(null)
          resolve(choice)
        },
      })
    })

  const begin = (decision: Decision, text: string, clearance: 'redact' | 'raw') => {
    const tier = decision.target as Tier
    const id = newId()
    turn.current = { ...turn.current, model: decision.model!, tier, clearance, log: id }
    update((s) => addLog(s, { id, at: Date.now(), text: text.slice(0, 140), tier, rule: decision.rule, reason: decision.reason, model: decision.model!, status: 'running' }))
  }

  /** Returns false when nothing was sent, so the typed text can stay where it is. */
  const send = async (raw: string, { spoken = false, room: overheard = '' } = {}): Promise<boolean> => {
    const text = raw.trim()
    if ((!text && !attachments.length && !queue.length) || routing) return false
    interrupt()
    chat.clearError()
    setNotice('')
    setRouting(true)
    try {
      const attached = attachments.flatMap((a) => a.parts)
      const said = [...attached.map((p) => (p.type === 'text' ? p.text : '')), text].filter(Boolean).join('\n')
      const past = messages.slice(-30).reduce((n, m) => n + messageText(m).length, 0)
      let decision = await route(said, queue, estimateTokens(past + said.length))
      if (decision.target === 'none') {
        setNotice(decision.reason)
        return false
      }
      let clearance: 'redact' | 'raw' = 'redact'
      if (decision.target === 'cloud' && decision.found.length) {
        const choice = await confirm(decision, text)
        if (!choice) return false
        if (choice === 'local') decision = { ...decision, target: 'local', rule: 'manual', reason: 'You kept it on the PC.', model: local?.id ?? null }
        else clearance = choice
      }
      begin(decision, text || attachments.map((a) => a.name).join(', ') || queue.join(', '), clearance)
      const { speak } = stateRef.current.settings
      Object.assign(turn.current, { spoken, room: overheard, aloud: speak === 'always' || (speak === 'voice' && spoken) })
      if ('Notification' in window && Notification.permission === 'default' && /timer|remind|minutt|laikmat/i.test(text)) Notification.requestPermission()
      const parts = [...attached, ...queue.map(queuedPart), ...(text ? [{ type: 'text', text }] : [])]
      chat.sendMessage({ parts: parts as Message['parts'] })
      setAttachments([])
      setQueue([])
      return true
    } catch (err) {
      setNotice((err as Error).message)
      return false
    } finally {
      setRouting(false)
    }
  }

  /** The local model offered to hand its work to the cloud. */
  const answerHandoff = async (part: Part, accept: boolean) => {
    const result = { tool: 'hand_to_cloud' as never, toolCallId: part.toolCallId! }
    if (!accept) return void chat.addToolOutput({ ...result, output: { accepted: false, note: 'The user wants you to answer as well as you can.' } as never })
    const at = messages.findLastIndex((m) => m.role === 'user')
    const asked = messages[at]
    const text = messageText(asked)
    const files = partsOf(asked).map(queuedPath).filter(Boolean) as string[]
    try {
      const decision = await route(text, files, 0, 'cloud')
      if (decision.target !== 'cloud') return setNotice(decision.reason)
      if (messages.slice(at).some((m) => m.metadata?.private) && !decision.found.length)
        decision.found.push({ what: 'private file', where: 'what the local model read for this' })
      let clearance: 'redact' | 'raw' = 'redact'
      if (decision.found.length) {
        const choice = await confirm(decision, text, true)
        if (!choice) return
        if (choice === 'local') return void answerHandoff(part, false)
        clearance = choice
      }
      update((s) => updateLog(s, turn.current.log, { status: 'done' }))
      begin({ ...decision, rule: 'handoff', reason: part.input?.reason ?? 'The local model asked for help.' }, text, clearance)
      chat.addToolOutput({ ...result, output: { accepted: true, note: 'The user agreed. You are now the cloud model: do the work.' } as never })
    } catch (err) {
      setNotice((err as Error).message)
    }
  }

  const addFiles = async (list: Iterable<File>) => {
    const chosen = [...list].slice(0, 8 - attachments.length)
    if (!chosen.length) return
    setAttaching(true)
    setNotice('')
    for (const file of chosen) {
      try {
        const attachment = await attach(file, pcRef.current && upload)
        setAttachments((a) => [...a, attachment])
      } catch (err) {
        setNotice((err as Error).message)
      }
    }
    setAttaching(false)
  }

  // Draw attention when Jarvis is waiting for an answer.
  const waitingForOk =
    !busy && partsOf(messages.at(-1)).some((p) => (p.state === 'approval-requested' && !p.approval?.isAutomatic) || (p.type === 'tool-hand_to_cloud' && p.state === 'input-available'))
  useEffect(() => {
    if (waitingForOk) chime()
  }, [waitingForOk])

  // Read replies aloud sentence by sentence while they stream in.
  useEffect(() => {
    const last = messages.at(-1)
    if (last?.role !== 'assistant') return
    const text = messageText(last)
    if (spokenUpTo.current.id !== last.id) spokenUpTo.current = { id: last.id, at: 0 }
    if (!turn.current.aloud) {
      spokenUpTo.current.at = text.length
      return
    }
    const { chunk, next } = nextSentences(text, spokenUpTo.current.at, !busy)
    spokenUpTo.current.at = next
    speaker.say(chunk, language)
  }, [messages, busy, language, speaker])

  useEffect(() => {
    if (!busy) saveChat(localStorage, messages)
  }, [messages, busy])

  // ---- Voice
  const onFinal = (said: string) => {
    if (!said || routing || ask) return
    if (speakingRef.current || busy) {
      if (isStop(said)) interrupt()
      return
    }
    if (micMode.current === 'talk') {
      if (Date.now() >= deafUntil.current) send(said, { spoken: true })
      return
    }
    if (Date.now() < deafUntil.current) return

    const { addressed, command } = parseAddress(said)
    if (isStop(said)) return
    if (command && (addressed || Date.now() < followUntil.current)) {
      const recent = room.current.filter((r) => r.at > Date.now() - ROOM_MS)
      followUntil.current = 0
      return void send(command, { spoken: true, room: recent.map((r) => r.text).join('\n').slice(-4000) })
    }
    if (addressed) {
      followUntil.current = Date.now() + FOLLOW_UP_MS
      setNotice('Yes?')
      return
    }
    room.current = [...room.current.filter((r) => r.at > Date.now() - ROOM_MS), { at: Date.now(), text: said }]
  }
  const onFinalRef = useRef(onFinal)
  onFinalRef.current = onFinal

  const [listener] = useState(
    () =>
      new Listener({
        onInterim: setInterim,
        onFinal: (said) => onFinalRef.current(said),
        onError: (code) => {
          setNotice(MIC_ERRORS[code] ?? 'Listening stopped unexpectedly. Try again.')
          setTalking(false)
          update((s) => ({ ...s, settings: { ...s.settings, alwaysListen: false } }))
        },
        onActive: (active) => {
          setListening(active)
          if (!active) setInterim('')
        },
      }),
  )

  const { alwaysListen } = settings
  useEffect(() => {
    micMode.current = talking ? 'talk' : alwaysListen ? 'name' : 'off'
    if (micMode.current === 'off' || !Listener.supported) return
    listener.start(language)
    return () => listener.stop()
  }, [talking, alwaysListen, language, listener])

  const talk = () => {
    speaker.unlock()
    if (speaking || busy) return interrupt()
    setNotice('')
    setTalking((t) => !t)
  }

  // ---- Timers
  useEffect(() => {
    const tick = () => {
      setNow(Date.now())
      const { finished } = takeFinished(stateRef.current, Date.now())
      if (!finished.length) return
      update((s) => takeFinished(s, Date.now()).state)
      setRung((r) => [...r, ...finished])
      chime()
      for (const t of finished) {
        if (stateRef.current.settings.speak !== 'never') speaker.say(`${t.label}.`, language)
        if ('Notification' in window && Notification.permission === 'granted') {
          try {
            new Notification('Time’s up', { body: t.label, icon: '/icon.svg' })
          } catch {
            // Android only allows notifications from a service worker.
          }
        }
      }
    }
    tick()
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [language, speaker, update])

  const mood: Mood = speaking ? 'speaking' : busy || routing ? 'thinking' : listening ? 'listening' : 'idle'

  return {
    state,
    now,
    pc,
    language,
    models,
    local,
    cloud,
    loadingModels,
    loadModels,
    messages,
    waiting: status === 'submitted',
    busy,
    routing,
    error: error && (error.message || 'Something went wrong.'),
    ask,
    mood,
    tier: busy ? turn.current.tier : null,
    interim,
    talking,
    notice,
    rung,
    attachments,
    attaching,
    queue,
    canListen: Listener.supported,
    send,
    interrupt,
    talk,
    addFiles,
    answerHandoff,
    answerApproval: (id: string, approved: boolean) => chat.addToolApprovalResponse({ id, approved }),
    retry() {
      chat.clearError()
      chat.regenerate()
    },
    detach: (id: string) => setAttachments((all) => all.filter((x) => x.id !== id)),
    toggleQueued: (path: string) => setQueue((q) => (q.includes(path) ? q.filter((x) => x !== path) : [...q, path].slice(-12))),
    dismissTimers: () => setRung([]),
    dismissNotice: () => setNotice(''),
    newChat() {
      interrupt()
      chat.clearError()
      chat.setMessages([])
    },
    remove: (list: ListName, id: string) => update((s) => without(s, list, id)),
    toggleTask: (id: string, done: boolean) => update((s) => setTaskDone(s, id, done)),
    addTask(text: string) {
      try {
        update((s) => clientTools.add_task(s, { text }, 0).state)
      } catch (err) {
        setNotice((err as Error).message)
      }
    },
    clearLog: () => update((s) => ({ ...s, log: [] })),
    set(patch: Partial<Settings>) {
      if (patch.alwaysListen) speaker.unlock()
      setNotice('')
      update((s) => ({ ...s, settings: { ...s.settings, ...patch } }))
    },
    setControl(patch: Partial<Controls>) {
      const before = stateRef.current.controls
      update((s) => ({ ...s, controls: { ...s.controls, ...patch } }))
      if (patch.filesAccess === false) setQueue([])
      if (patch.offline && busy && turn.current.tier === 'cloud') chat.stop()
      if (!pcRef.current) return
      // The PC enforces the switches, so show the old position if it did not take the new one.
      setControls(patch).catch(() => {
        update((s) => ({ ...s, controls: before }))
        setNotice('Your PC did not answer, so the switch was not changed.')
      })
    },
  }
}
export type Agent = ReturnType<typeof useAgent>
