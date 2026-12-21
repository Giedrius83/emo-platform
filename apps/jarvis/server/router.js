// Decides where a prompt goes. No network, no state: the same input always gives the same answer.

const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rs|go|java|kt|cs|cpp|c|h|rb|php|swift|vue|svelte|sql|css|html)$/i
const MAKE = /\b(?:build|create|implement|write|generate|scaffold|refactor|rewrite|migrate|port|convert|design)\b/i
const CODE = /\b(?:code|app|application|website|web ?page|script|program|function|class|module|component|api|endpoint|backend|frontend|database schema|unit tests?|test suite|codebase|repo(?:sitory)?|react|python|typescript|javascript|rust|sql)\b/i
const WIDE = /\b(?:(?:multiple|several|many|all|across|every) (?:the |my )?(?:files|modules|components|services)|whole (?:project|app|codebase|repo)|entire (?:project|app|codebase|repo)|codebase|full[- ]stack|end[- ]to[- ]end|from scratch|refactor|migrate)\b/i
const ON_PC = /\b(?:my (?:files?|folders?|notes?|documents?|desktop|downloads?|pc|computer|disk|vault|photos?)|obsidian|on (?:my|this) (?:pc|computer|machine)|local files?)\b|(?:^|\s)(?:~[\\/]|[a-z]:\\|\/(?:home|users)\/)/i

export const estimateTokens = (chars) => Math.ceil(chars / 3.8)

export function isHeavyCode(text, files = []) {
  const codeFiles = files.filter((f) => CODE_FILE.test(f.path)).length
  if (codeFiles >= 3 && MAKE.test(text)) return true
  if (!MAKE.test(text) || !CODE.test(text)) return false
  return WIDE.test(text) || codeFiles >= 2 || text.length > 1200
}

export const RULES = {
  offline: 'Offline lock',
  manual: 'Your choice',
  private: 'Private data',
  files: 'Local files',
  code: 'Heavy code',
  context: 'Too long for local',
  noLocal: 'Local not available',
  noCloud: 'Cloud not available',
  default: 'Local first',
  handoff: 'Handed over by local',
  none: 'No model ready',
}

/**
 * @param {{ text: string, tokens?: number, files?: { path: string, private?: string | null }[], secrets?: number,
 *   route?: 'auto' | 'local' | 'cloud', offline?: boolean, fallback?: boolean,
 *   local: { ready: boolean, context?: number, why?: string }, cloud: { ready: boolean } }} input
 * @returns {{ target: 'local' | 'cloud' | 'none', rule: keyof typeof RULES, reason: string, sensitive: boolean }}
 */
export function decide({ text, tokens = estimateTokens(text.length), files = [], secrets = 0, route = 'auto', offline = false, fallback = true, local, cloud }) {
  const hidden = files.filter((f) => f.private)
  const sensitive = hidden.length > 0 || secrets > 0
  const to = (target, rule, reason) => ({ target, rule, reason, sensitive })
  const away = local.why ?? 'Ollama is not ready'

  if (offline) return local.ready ? to('local', 'offline', 'The offline lock is on, so nothing leaves the PC.') : to('none', 'none', `The offline lock is on and ${away}.`)
  if (route === 'local') return local.ready ? to('local', 'manual', 'You chose the local model.') : to('none', 'none', `You chose local, but ${away}.`)
  if (route === 'cloud') return cloud.ready ? to('cloud', 'manual', 'You chose the cloud model.') : to('none', 'none', 'You chose cloud, but no cloud model is selected.')

  const canCloud = cloud.ready && fallback
  if (!local.ready) {
    if (canCloud) return to('cloud', 'noLocal', `${away[0].toUpperCase()}${away.slice(1)}, so the cloud model answers.`)
    return to('none', 'none', cloud.ready ? `${away[0].toUpperCase()}${away.slice(1)}, and cloud fallback is off.` : `${away[0].toUpperCase()}${away.slice(1)}, and no cloud model is selected.`)
  }
  if (hidden.length) return to('local', 'private', `${hidden.length === 1 ? 'A queued file is' : `${hidden.length} queued files are`} private.`)
  if (secrets) return to('local', 'private', 'The message seems to contain a password or key.')

  const heavy = isHeavyCode(text, files)
  const long = local.context && tokens > local.context * 0.7
  if (heavy || long) {
    const rule = heavy ? 'code' : 'context'
    const reason = heavy ? 'This is code work across several files.' : `About ${tokens.toLocaleString('en')} tokens is more than the local model can hold.`
    if (canCloud) return to('cloud', rule, reason)
    return to('local', 'noCloud', `${reason} ${cloud.ready ? 'Cloud fallback is off' : 'No cloud model is selected'}, so it stays local.`)
  }
  if (files.length || ON_PC.test(text)) return to('local', 'files', 'It is about files on your PC.')
  return to('local', 'default', 'Everyday request, so the local model answers.')
}
