export const LANGUAGES: [string, string][] = [
  ['en-GB', 'English (UK)'],
  ['en-US', 'English (US)'],
  ['nb-NO', 'Norsk'],
  ['lt-LT', 'Lietuvių'],
  ['sv-SE', 'Svenska'],
  ['da-DK', 'Dansk'],
  ['de-DE', 'Deutsch'],
  ['pl-PL', 'Polski'],
  ['fr-FR', 'Français'],
  ['es-ES', 'Español'],
]

export function pickLanguage(browserLanguage = 'en-GB') {
  const base = browserLanguage.slice(0, 2).toLowerCase()
  const wanted = base === 'no' || base === 'nn' ? 'nb' : base
  return (
    LANGUAGES.find(([code]) => code === browserLanguage)?.[0] ??
    LANGUAGES.find(([code]) => code.startsWith(wanted))?.[0] ??
    'en-GB'
  )
}

// Spellings that recognisers produce for the name in the languages above.
const NAME = /(?<!\p{L})(?:jarvi[sz]?s?|j[aä]rvis|dž?arvis|džiarvis|yarvis|tsjarvis)(?!\p{L})/iu
const EDGE = /^[\s,.!?;:–-]+|[\s,;:–-]+$/gu

/**
 * Find the name anywhere in a sentence, so "what do you think, Jarvis?" works
 * as well as "Jarvis, what do you think?".
 */
export function parseAddress(transcript: string) {
  const match = NAME.exec(transcript)
  if (!match) return { addressed: false, command: transcript.trim() }
  const rest = `${transcript.slice(0, match.index).trimEnd()} ${transcript.slice(match.index + match[0].length)}`
  const command = rest.replace(/^\s*(?:hey|hi|ok|okay|hei|ei|labas)[\s,]*(?=$|\S)/iu, '').replace(/,\s*(?=[?!.])/g, '')
  return { addressed: true, command: command.replace(/\s+/g, ' ').replace(EDGE, '').replace(/^[?!.]+$/, '') }
}

const STOP = /^(?:stop|stopp|stop it|be quiet|quiet|cancel|stille|vær stille|avbryt|stok|sustok|gana|tyliai|tyst|halt|ruhe|cicho|arrête|para)$/iu

/** Only short utterances count, so Jarvis's own voice in the mic does not cut it off. */
export function isStop(transcript: string) {
  return STOP.test(parseAddress(transcript).command.replace(/[.!?,]/g, '').trim())
}

/** Drop markdown so it is not read out. */
export function toSpeakable(text: string) {
  return text
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^\s*(?:#{1,6}|[-*+]|>)\s+/gm, '')
    .replace(/[*_`~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Complete sentences in `text` from `from`, so speech can start before the reply ends. */
export function nextSentences(text: string, from: number, final: boolean) {
  const rest = text.slice(from)
  if (final) return { chunk: rest, next: text.length }
  let end = 0
  for (const m of rest.matchAll(/[.!?…]["')\]]*\s+|\n+/g)) {
    // "3. " or "kl. " style fragments are too short to be a sentence.
    if (m.index - end >= 12 || m[0].startsWith('\n')) end = m.index + m[0].length
  }
  return { chunk: rest.slice(0, end), next: from + end }
}

export class Speaker {
  onChange: (active: boolean, finished?: boolean) => void
  supported: boolean
  pending: number
  run: number
  unlocked = false

  constructor(onChange: Speaker['onChange']) {
    this.onChange = onChange
    this.supported = typeof window !== 'undefined' && 'speechSynthesis' in window
    this.pending = 0
    this.run = 0
  }

  /** Phones only allow speech after a tap, so a tap plays an empty phrase once. */
  unlock() {
    if (!this.supported || this.unlocked) return
    this.unlocked = true
    speechSynthesis.speak(new SpeechSynthesisUtterance(''))
  }

  say(text: string, language: string) {
    const clean = toSpeakable(text)
    if (!this.supported || !clean) return
    const utterance = new SpeechSynthesisUtterance(clean)
    utterance.lang = language
    const voices = speechSynthesis.getVoices().filter((v) => v.lang.replace('_', '-').startsWith(language.slice(0, 2)))
    const voice =
      voices.find((v) => v.lang.replace('_', '-') === language && /natural|enhanced|premium|google/i.test(v.name)) ??
      voices.find((v) => v.lang.replace('_', '-') === language) ??
      voices[0]
    if (voice) utterance.voice = voice
    const run = this.run
    const done = () => {
      if (run !== this.run) return
      this.pending -= 1
      if (this.pending === 0) this.onChange(false, true)
    }
    utterance.onend = done
    utterance.onerror = done
    this.pending += 1
    this.onChange(true)
    speechSynthesis.speak(utterance)
  }

  stop() {
    if (!this.supported) return
    this.run += 1
    this.pending = 0
    speechSynthesis.cancel()
    this.onChange(false)
  }
}

// TypeScript does not know this browser feature yet.
const Recognition: any =
  typeof window === 'undefined' ? undefined : ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition)

interface Hears {
  onInterim: (text: string) => void
  onFinal: (text: string) => void
  onError: (code: string) => void
  onActive: (active: boolean) => void
}

/** Keeps the browser's recogniser running; browsers end it by themselves after a pause. */
export class Listener {
  static supported = Boolean(Recognition)

  to: Hears
  wanted = false
  rec: any = null
  timer?: ReturnType<typeof setTimeout>

  constructor(to: Hears) {
    this.to = to
  }

  start(language: string) {
    this.stop()
    this.wanted = true
    const rec = new Recognition()
    this.rec = rec
    rec.lang = language
    rec.continuous = true
    rec.interimResults = true
    rec.onstart = () => this.to.onActive(true)
    rec.onresult = (event: any) => {
      let interim = ''
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i]
        if (result.isFinal) this.to.onFinal(result[0].transcript.trim())
        else interim += result[0].transcript
      }
      this.to.onInterim(interim.trim())
    }
    rec.onerror = (event: any) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return
      this.wanted = false
      this.to.onError(event.error)
    }
    rec.onend = () => {
      if (this.rec !== rec) return
      if (this.wanted) {
        this.timer = setTimeout(() => {
          try {
            rec.start()
          } catch {
            this.to.onActive(false)
          }
        }, 300)
        return
      }
      this.to.onActive(false)
    }
    rec.start()
  }

  stop() {
    this.wanted = false
    clearTimeout(this.timer)
    const rec = this.rec
    this.rec = null
    rec?.abort()
    this.to.onActive(false)
  }
}
