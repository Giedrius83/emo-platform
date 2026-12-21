import { useChat } from '@ai-sdk/react'
import {
  DefaultChatTransport,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  lastAssistantMessageIsCompleteWithToolCalls,
} from 'ai'
import { useCallback, useEffect, useRef, useState } from 'react'
import Conversation from './components/Conversation.jsx'
import Panel from './components/Panel.jsx'
import Voice from './components/Voice.jsx'
import { attach, dropPhotos } from './lib/media.js'
import { PcLink } from './lib/pc.js'
import { isStop, Listener, nextSentences, parseAddress, pickLanguage, Speaker } from './lib/speech.js'
import {
  clientTools,
  loadChat,
  loadState,
  saveChat,
  saveState,
  setTaskDone,
  takeFinished,
  without,
} from './lib/store.js'

const FOLLOW_UP_MS = 8000
const ROOM_MS = 120_000

const MIC_ERRORS = {
  'not-allowed': 'The microphone is blocked. Allow it in your browser’s site settings, then try again.',
  'service-not-allowed': 'This browser does not allow speech recognition here. You can still type.',
  'audio-capture': 'No microphone was found.',
  network: 'Speech recognition needs an internet connection.',
  'language-not-supported': 'This browser cannot recognise that language. Pick another in Settings.',
}

const messageText = (m) =>
  m.parts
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

export default function App() {
  const [state, setState] = useState(() => loadState(localStorage))
  const stateRef = useRef(state)
  const linkRef = useRef(null)
  // The ref changes at once, so a tool result and the request that follows it agree.
  const update = useCallback((next) => {
    stateRef.current = typeof next === 'function' ? next(stateRef.current) : next
    saveState(localStorage, stateRef.current)
    setState(stateRef.current)
    linkRef.current?.sync()
  }, [])

  const language = state.settings.language || pickLanguage(navigator.language)
  const [now, setNow] = useState(Date.now)
  const [input, setInput] = useState('')
  const [interim, setInterim] = useState('')
  const [listening, setListening] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [notice, setNotice] = useState('')
  const [rung, setRung] = useState([])
  const [panelOpen, setPanelOpen] = useState(false)
  const [talking, setTalking] = useState(false)
  const [attachments, setAttachments] = useState([])
  const [attaching, setAttaching] = useState(false)
  const [pc, setPc] = useState(null)
  const fileInput = useRef(null)

  // When the PC agent serves this page, memory lives there and every device shares it.
  useEffect(() => {
    let link
    let gone = false
    PcLink.hello().then((found) => {
      if (!found || gone) return
      setPc({ ...found, online: true })
      link = new PcLink({
        getState: () => stateRef.current,
        onData: (data) => {
          stateRef.current = { ...stateRef.current, ...data }
          saveState(localStorage, stateRef.current)
          setState(stateRef.current)
        },
        onConnection: (online) => setPc((p) => (p.online === online ? p : { ...p, online })),
      })
      linkRef.current = link
      link.start()
    })
    return () => {
      gone = true
      link?.stop()
    }
  }, [])

  const turn = useRef({ spoken: false, room: '', aloud: false })
  const spokenUpTo = useRef({ id: null, at: 0 })
  const room = useRef([])
  const followUntil = useRef(0)
  const deafUntil = useRef(0)
  const micMode = useRef('off')

  const [initialMessages] = useState(() => loadChat(localStorage))
  const [transport] = useState(
    () =>
      new DefaultChatTransport({
        api: '/api/chat',
        prepareSendMessagesRequest: ({ id, messages, body }) => ({
          body: { ...body, id, messages: dropPhotos(messages.slice(-30)) },
        }),
        body: () => {
          const { memories, tasks, timers, settings } = stateRef.current
          const lang = settings.language || pickLanguage(navigator.language)
          return {
            model: settings.model,
            context: {
              memories,
              tasks,
              timers,
              language: lang,
              spoken: turn.current.spoken,
              room: turn.current.room,
              now: new Date().toLocaleString('en-GB', { dateStyle: 'full', timeStyle: 'short' }),
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            },
          }
        },
      }),
  )

  const { messages, sendMessage, addToolOutput, addToolApprovalResponse, setMessages, regenerate, stop, status, error, clearError } = useChat({
    messages: initialMessages,
    transport,
    sendAutomaticallyWhen: (chat) =>
      lastAssistantMessageIsCompleteWithToolCalls(chat) || lastAssistantMessageIsCompleteWithApprovalResponses(chat),
    onToolCall({ toolCall }) {
      const run = clientTools[toolCall.toolName]
      if (toolCall.dynamic || !run) return
      const result = { tool: toolCall.toolName, toolCallId: toolCall.toolCallId }
      try {
        const { state: next, output } = run(stateRef.current, toolCall.input, Date.now())
        update(next)
        addToolOutput({ ...result, output })
      } catch (err) {
        addToolOutput({ ...result, state: 'output-error', errorText: err.message })
      }
    },
  })
  const busy = status === 'submitted' || status === 'streaming'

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
  const speakingRef = useRef(false)

  const interrupt = () => {
    turn.current.aloud = false
    speaker.stop()
    if (busy) stop()
  }

  const send = (text, { spoken = false, room: overheard = '' } = {}) => {
    const clean = text.trim()
    if (!clean && !attachments.length) return
    interrupt()
    clearError()
    setNotice('')
    const { speak } = stateRef.current.settings
    turn.current = { spoken, room: overheard, aloud: speak === 'always' || (speak === 'voice' && spoken) }
    if ('Notification' in window && Notification.permission === 'default' && /timer|remind|minutt|laikmat/i.test(clean))
      Notification.requestPermission()
    const parts = attachments.flatMap((a) => a.parts)
    sendMessage({ parts: clean ? [...parts, { type: 'text', text: clean }] : parts })
    setAttachments([])
  }

  const addFiles = async (list) => {
    const chosen = [...list].slice(0, 8 - attachments.length)
    if (!chosen.length) return
    setAttaching(true)
    setNotice('')
    for (const file of chosen) {
      try {
        const attachment = await attach(file, pc && PcLink.upload)
        setAttachments((a) => [...a, attachment])
      } catch (err) {
        setNotice(err.message)
      }
    }
    setAttaching(false)
  }

  // Draw attention when Jarvis is waiting for an OK.
  const waitingForOk =
    !busy && messages.at(-1)?.parts.some((p) => p.state === 'approval-requested' && !p.approval?.isAutomatic)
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

  const onFinal = (said) => {
    if (!said) return
    if (speakingRef.current || busy) {
      if (isStop(said)) interrupt()
      return
    }
    if (micMode.current === 'talk') return Date.now() >= deafUntil.current && send(said, { spoken: true })
    if (Date.now() < deafUntil.current) return

    const { addressed, command } = parseAddress(said)
    if (isStop(said)) return
    if (command && (addressed || Date.now() < followUntil.current)) {
      const recent = room.current.filter((r) => r.at > Date.now() - ROOM_MS)
      followUntil.current = 0
      return send(command, { spoken: true, room: recent.map((r) => r.text).join('\n').slice(-4000) })
    }
    if (addressed) {
      followUntil.current = Date.now() + FOLLOW_UP_MS
      setNotice('Yes?')
      return
    }
    room.current = [...room.current.filter((r) => r.at > Date.now() - ROOM_MS), { at: Date.now(), text: said }]
  }
  const handlers = useRef({})
  handlers.current = { onFinal }

  const [listener] = useState(
    () =>
      new Listener({
        onInterim: setInterim,
        onFinal: (said) => handlers.current.onFinal(said),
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

  const { alwaysListen } = state.settings
  useEffect(() => {
    micMode.current = talking ? 'talk' : alwaysListen ? 'name' : 'off'
    if (micMode.current === 'off' || !Listener.supported) return
    listener.start(language, { continuous: true })
    return () => listener.stop()
  }, [talking, alwaysListen, language, listener])

  const talk = () => {
    speaker.unlock()
    if (speaking || busy) return interrupt()
    setNotice('')
    setTalking((t) => !t)
  }

  // Timers
  useEffect(() => {
    const tick = () => {
      setNow(Date.now())
      const { state: next, finished } = takeFinished(stateRef.current, Date.now())
      if (!finished.length) return
      update(next)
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

  const mood = speaking ? 'speaking' : busy ? 'thinking' : listening ? 'listening' : 'idle'
  const caption =
    notice ||
    interim ||
    {
      speaking: 'Speaking. Tap to stop',
      thinking: 'Thinking. Tap to stop',
      listening: talking ? 'Listening. Just talk, and tap to end' : 'Say “Jarvis” anywhere in a sentence',
      idle: Listener.supported ? 'Tap to talk' : 'Voice input needs Chrome, Edge or Safari. You can type below.',
    }[mood]

  const newChat = () => {
    interrupt()
    clearError()
    setMessages([])
  }

  const actions = {
    remove: (list, id) => update((s) => without(s, list, id)),
    toggleTask: (id, done) => update((s) => setTaskDone(s, id, done)),
    addTask: (text) => {
      try {
        update((s) => clientTools.add_task(s, { text }).state)
      } catch (err) {
        setNotice(err.message)
      }
    },
    setSettings: (patch) => update((s) => ({ ...s, settings: { ...s.settings, ...patch } })),
  }

  return (
    <div className="app">
      <header className="presence">
        <button
          className="voice"
          onClick={talk}
          disabled={!Listener.supported && mood === 'idle'}
          aria-label={speaking || busy ? 'Stop Jarvis' : talking ? 'End the conversation' : 'Talk to Jarvis'}
        >
          <Voice mood={mood} />
        </button>
        <p className="caption" role="status">
          {caption}
        </p>
        <div className="controls">
          {Listener.supported && (
            <label className="switch">
              <input
                type="checkbox"
                checked={alwaysListen}
                onChange={(e) => {
                  speaker.unlock()
                  setNotice('')
                  actions.setSettings({ alwaysListen: e.target.checked })
                }}
              />
              Listen for my name
            </label>
          )}
          <button onClick={newChat} disabled={messages.length === 0}>
            New chat
          </button>
          <button
            className="panel-toggle"
            onClick={() => setPanelOpen((o) => !o)}
            aria-expanded={panelOpen}
            aria-controls="panel"
          >
            {panelOpen ? 'Close' : 'My things'}
          </button>
        </div>
      </header>

      <main
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          addFiles(e.dataTransfer.files)
        }}
      >
        {rung.length > 0 && (
          <div className="rung" role="alert">
            <p>Time’s up: {rung.map((t) => t.label).join(', ')}</p>
            <button onClick={() => setRung([])}>Dismiss</button>
          </div>
        )}
        <Conversation
          messages={messages}
          waiting={status === 'submitted'}
          error={error && (error.message || 'Something went wrong.')}
          onRetry={() => {
            clearError()
            regenerate()
          }}
          onStarter={send}
          onAnswer={(id, approved) => addToolApprovalResponse({ id, approved })}
        />
        {(attachments.length > 0 || attaching) && (
          <ul className="attachments" aria-label="Attached files">
            {attachments.map((a) => (
              <li key={a.id}>
                {a.preview && <img src={a.preview} alt="" />}
                <span>{a.name}</span>
                <button
                  className="remove"
                  onClick={() => setAttachments((all) => all.filter((x) => x.id !== a.id))}
                  aria-label={`Remove ${a.name}`}
                >
                  Remove
                </button>
              </li>
            ))}
            {attaching && <li>Preparing…</li>}
          </ul>
        )}
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault()
            if (attaching || (!input.trim() && !attachments.length)) return
            speaker.unlock()
            send(input)
            setInput('')
          }}
        >
          <input
            ref={fileInput}
            type="file"
            multiple
            hidden
            accept={pc ? undefined : 'image/*,video/*,text/*,.md,.csv,.json'}
            onChange={(e) => {
              addFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <button type="button" onClick={() => fileInput.current.click()} aria-label="Add photos, videos or files">
            Add
          </button>
          <input
            value={input}
            onPaste={(e) => {
              if (!e.clipboardData.files.length) return
              e.preventDefault()
              addFiles(e.clipboardData.files)
            }}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Message Jarvis"
            aria-label="Message Jarvis"
            maxLength={8000}
          />
          <button type="submit" className="primary" disabled={attaching || (!input.trim() && !attachments.length)}>
            Send
          </button>
        </form>
      </main>

      <Panel pc={pc} state={state} now={now} language={language} actions={actions} open={panelOpen} />
    </div>
  )
}
