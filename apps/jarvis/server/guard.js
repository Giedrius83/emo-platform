// What may leave the PC. Used by the page (to ask first) and by the server (to enforce it).

const PLAIN = /^(?:string|text|required|optional|null|none|true|false|undefined|process|env|your|the|a|an|not|incorrect|wrong|missing|invalid)\b|^[$<{[(*]|^process\./i

const luhn = (digits) => {
  let sum = 0
  for (const [i, d] of [...digits].reverse().entries()) sum += i % 2 ? (d * 2 > 9 ? d * 2 - 9 : d * 2) : +d
  return sum % 10 === 0
}

const PATTERNS = [
  { kind: 'private key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g },
  {
    kind: 'access token',
    re: /(?<![\w-])(?:sk-[\w-]{16,}|gh[pousr]_\w{30,}|github_pat_\w{40,}|glpat-[\w-]{20,}|xox[abprs]-[\w-]{10,}|AKIA[0-9A-Z]{16}|AIza[\w-]{35}|hf_\w{30,}|npm_\w{36}|vc[kp]_\w{20,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]{5,})/g,
  },
  { kind: 'login in an address', re: /(?<=[a-z][a-z\d+.-]*:\/\/)[^\s:/@"']+:[^\s/@"']+(?=@)/gi },
  {
    kind: 'password',
    re: /(?<=(?<![\p{L}\d])(?:password|passwd|passphrase|passord|slaptažodis|pwd|secret|api[_ -]?key|access[_ -]?token|auth[_ -]?token|client[_ -]?secret|secret[_ -]?key)\\?["']?\s{0,3}(?:[:=]|is|er|yra)\s{0,3}\\?["']?)[^\s"',;\\]{4,}/giu,
    ok: (value, before) => !PLAIN.test(value) && (/[:=]\s*\\?["']?$/.test(before) || /[\d!@#$%^&*]/.test(value)),
  },
  {
    kind: 'card number',
    re: /(?<![\d.-])\d(?:[ -]?\d){12,18}(?![\d.-])/g,
    ok: (value) => /^[3-6]/.test(value) && luhn(value.replace(/\D/g, '')),
  },
]

/** Replace anything that looks like a credential. `allow` holds values the user agreed to send. */
export function redact(text, { allow, found } = {}) {
  let out = text
  for (const { kind, re, ok } of PATTERNS)
    out = out.replace(re, (value, ...rest) => {
      const at = rest.find((x) => typeof x === 'number')
      if (allow?.has(value) || (ok && !ok(value, out.slice(Math.max(0, at - 12), at)))) return value
      found?.push({ kind, value })
      return `[${kind} removed]`
    })
  return out
}

export function findSecrets(text) {
  const found = []
  redact(text, { found })
  return found
}

const KEEP = new Set(['data', 'url', 'toolCallId', 'toolName', 'type', 'role', 'mediaType', 'providerOptions'])

/** The same for every string inside a prompt, tool results included. Photo data and ids stay as they are. */
export function redactDeep(value, options) {
  if (typeof value === 'string') return redact(value, options)
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, options))
  if (!value || Object.getPrototypeOf(value) !== Object.prototype) return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, KEEP.has(k) && typeof v === 'string' ? v : redactDeep(v, options)]))
}

/** The last stop before a cloud model: whatever part of the app added it, a credential is taken out here. */
export const redactor = (allow) => ({
  specificationVersion: 'v4',
  transformParams: async ({ params }) => ({ ...params, prompt: redactDeep(params.prompt, { allow }) }),
})

const PRIVATE_NAME = /(?<!\p{L})(?:private|privat|personal|confidential|secrets?|passwords?|passord|slaptažod\p{L}*|credentials?|medical|health|diary|journal|payslips?|salary|bank|tax(?:es)?|passport|recovery[ _-]?codes?|seed[ _-]?phrase)(?!\p{L})/iu

/** Why a name suggests private content, or null. */
export const privateName = (path) => (path.split(/[\\/]/).some((part) => PRIVATE_NAME.test(part)) ? 'its name' : null)

/** A note can mark itself: `private: true` at the top, or a #private tag. */
export const privateText = (text) =>
  /^---\r?\n(?:(?!---)[^\n]*\n)*?private:\s*(?:true|yes)\s*$/im.test(text.slice(0, 3000)) || /(?:^|\s)#private(?![\w/-])/i.test(text)
    ? 'its own “private” mark'
    : null

const QUEUED = /^\[file on PC: ([^\]\n]+)\]$/
/** A text part that stands for a file on the PC. Its content is read there and never passes through the browser. */
export const queuedPath = (part) => (part?.type === 'text' && QUEUED.exec(part.text)?.[1]) || null
export const queuedPart = (path) => ({ type: 'text', text: `[file on PC: ${path}]` })

const usedPrivate = (m) => m.metadata?.private || m.parts.some((p) => p.output?.private)

/** Take what is private out of the history before it goes to a cloud model. */
export function withhold(messages) {
  let kept = 0
  const result = messages.map((m) => {
    if (m.role === 'user') {
      const parts = m.parts.map((p) => {
        if (p.type !== 'text' || !/^\[file: /.test(p.text) || !privateText(p.text)) return p
        kept++
        return { type: 'text', text: `${p.text.split('\n')[0]}\n[Marked private. Its content was kept on the PC.]` }
      })
      return { ...m, parts }
    }
    if (usedPrivate(m)) {
      kept++
      const open = m.parts.filter((p) => p.state === 'approval-responded' || p.type === 'tool-hand_to_cloud')
      return { ...m, parts: [{ type: 'text', text: '[This answer used private files, so it was kept on the PC.]' }, ...open] }
    }
    // `local` stays on an answer that the local model began and a cloud model finished.
    if (m.metadata?.tier === 'cloud' && !m.metadata.local) return m
    // Nobody can tell what a command printed, so output meant for the local model stays with it.
    const parts = m.parts.map((p) => {
      if (p.type !== 'tool-run_command' || p.state !== 'output-available') return p
      kept++
      return { ...p, output: { withheld: 'This output was kept on the PC.' } }
    })
    return { ...m, parts }
  })
  return { messages: result, kept }
}

export const holdsPrivate = (messages) => messages.some((m) => (m.role === 'user' ? m.parts.some((p) => p.type === 'text' && /^\[file: /.test(p.text) && privateText(p.text)) : usedPrivate(m)))
